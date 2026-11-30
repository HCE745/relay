import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { requireActiveSubscription } from "@/lib/subscription-guard"

export const dynamic = "force-dynamic"

export async function GET(_req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const templates = await prisma.assignmentTemplate.findMany({
    where: { orgId: session.organizationId, isActive: true },
    orderBy: { title: "asc" },
  })

  return NextResponse.json({ templates })
}

export async function POST(req: NextRequest) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const canManage = ["ADMIN", "MANAGER"].includes(session.role)
  if (!canManage) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const body = await req.json() as {
    title:                   string
    description?:            string
    priority?:               string
    defaultAssigneeId?:      string
    instructions?:           string
    subtasks?:               { title: string }[]
    requiresCompletionNote?:  boolean
    requiresCompletionPhoto?: boolean
    approvalRequired?:        boolean
  }

  if (!body.title?.trim()) return NextResponse.json({ error: "Title required" }, { status: 400 })

  const template = await prisma.assignmentTemplate.create({
    data: {
      orgId:                   session.organizationId,
      title:                   body.title.trim(),
      description:             body.description,
      priority:                (body.priority as never) ?? "medium",
      defaultAssigneeId:       body.defaultAssigneeId ?? undefined,
      instructions:            body.instructions,
      subtasks:                body.subtasks ?? [],
      requiresCompletionNote:  body.requiresCompletionNote  ?? false,
      requiresCompletionPhoto: body.requiresCompletionPhoto ?? false,
      approvalRequired:        body.approvalRequired        ?? false,
      createdById:             session.userId,
    },
  })

  return NextResponse.json({ template }, { status: 201 })
}
