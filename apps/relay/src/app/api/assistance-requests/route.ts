import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { sendPushNotification } from "@/lib/push-notifications"
import { requireActiveSubscription } from "@/lib/subscription-guard"

export const dynamic = "force-dynamic"

const ASSISTANCE_CATEGORIES = [
  "maintenance", "quality", "materials", "supervisor", "safety", "it", "other",
] as const

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const status   = searchParams.get("status")   ?? undefined
  const category = searchParams.get("category") ?? undefined
  const mine     = searchParams.get("mine") === "true"
  const open     = searchParams.get("open") === "true"

  const requests = await prisma.assistanceRequest.findMany({
    where: {
      orgId: session.organizationId,
      ...(status   ? { status:   status as never }   : {}),
      ...(category ? { category: category as never } : {}),
      ...(mine     ? { requestedById: session.userId } : {}),
      ...(open     ? { status: { notIn: ["resolved", "cancelled"] as never[] } } : {}),
    },
    include: {
      requestedBy: { select: { id: true, name: true } },
      responder:   { select: { id: true, name: true } },
      location:    { select: { id: true, name: true } },
      department:  { select: { id: true, name: true } },
      asset:       { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  })

  return NextResponse.json({ requests })
}

export async function POST(req: NextRequest) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const body = await req.json() as {
    category:        string
    customCategory?: string
    locationId?:     string
    departmentId?:   string
    assetId?:        string
    workstation?:    string
    employeeNote?:   string
  }

  if (!body.category) return NextResponse.json({ error: "Category required" }, { status: 400 })
  if (!ASSISTANCE_CATEGORIES.includes(body.category as never)) {
    return NextResponse.json({ error: "Invalid category" }, { status: 400 })
  }

  const request = await prisma.assistanceRequest.create({
    data: {
      orgId:          session.organizationId,
      requestedById:  session.userId,
      category:       body.category as never,
      customCategory: body.customCategory,
      locationId:     body.locationId   ?? undefined,
      departmentId:   body.departmentId ?? undefined,
      assetId:        body.assetId      ?? undefined,
      workstation:    body.workstation,
      employeeNote:   body.employeeNote,
    },
    include: {
      requestedBy: { select: { id: true, name: true } },
      location:    { select: { id: true, name: true } },
      department:  { select: { id: true, name: true } },
    },
  })

  // Auto-route: find responders for this category/department/location
  const responders = await resolveAssistanceResponders({
    organizationId: session.organizationId,
    category:       body.category,
    departmentId:   body.departmentId,
    locationId:     body.locationId,
  })

  if (responders.length > 0) {
    const categoryLabel = formatCategory(body.category)
    const locationLabel = request.location?.name ?? ""
    const message = `${session.name} needs ${categoryLabel} assistance${locationLabel ? ` at ${locationLabel}` : ""}${body.workstation ? ` — ${body.workstation}` : ""}`

    await prisma.notification.createMany({
      data: responders.map(u => ({
        userId:         u.id,
        organizationId: session.organizationId,
        type:           "ASSISTANCE_REQUESTED",
        title:          `${categoryLabel} Assistance Needed`,
        message,
      })),
      skipDuplicates: true,
    })

    for (const u of responders) {
      sendPushNotification(u.id, `${categoryLabel} Assistance Needed`, message, {
        type:               "ASSISTANCE_REQUESTED",
        assistanceRequestId: request.id,
      }).catch(() => {})
    }
  }

  return NextResponse.json({ request }, { status: 201 })
}

function formatCategory(cat: string): string {
  const labels: Record<string, string> = {
    maintenance: "Maintenance",
    quality:     "Quality",
    materials:   "Materials",
    supervisor:  "Supervisor",
    safety:      "Safety",
    it:          "IT",
    other:       "General",
  }
  return labels[cat] ?? cat
}

async function resolveAssistanceResponders(ctx: {
  organizationId: string
  category:       string
  departmentId?:  string
  locationId?:    string
}) {
  // Check routing rules first (category match)
  const rule = await prisma.routingRule.findFirst({
    where: {
      organizationId: ctx.organizationId,
      isActive:       true,
      condCategory:   ctx.category.toUpperCase(),
    },
    include: { assignToUser: { select: { id: true, name: true, isActive: true } } },
    orderBy: { createdAt: "desc" },
  })

  if (rule?.assignToUserId && rule.assignToUser?.isActive) {
    return [rule.assignToUser]
  }

  if (rule?.assignToRole) {
    const user = await prisma.user.findFirst({
      where: { organizationId: ctx.organizationId, role: rule.assignToRole, isActive: true },
      select: { id: true, name: true },
    })
    if (user) return [user]
  }

  // Fall back to supervisors and admins in the same department/location
  const fallback = await prisma.user.findMany({
    where: {
      organizationId: ctx.organizationId,
      isActive:       true,
      role:           { in: ["ADMIN", "MANAGER", "SUPERVISOR"] },
      ...(ctx.departmentId ? { departmentId: ctx.departmentId } : {}),
    },
    select: { id: true, name: true },
    take:   3,
  })

  return fallback
}
