// Cron: assistance-escalation
//
// Finds unanswered AssistanceRequests past a configurable SLA window
// and escalates them to supervisors + admins.
// Safety requests use a tighter window (5 min default).
// Stamps escalationSentAt to prevent duplicates.

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { sendPushNotification } from "@/lib/push-notifications"

export const dynamic = "force-dynamic"

const DEFAULT_ESCALATION_MINUTES = 15
const SAFETY_ESCALATION_MINUTES  = 5

export async function POST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const now = new Date()
  let escalated = 0

  // Safety requests escalate faster
  const safetyCutoff  = new Date(now.getTime() - SAFETY_ESCALATION_MINUTES  * 60 * 1000)
  const defaultCutoff = new Date(now.getTime() - DEFAULT_ESCALATION_MINUTES * 60 * 1000)

  const unacknowledged = await prisma.assistanceRequest.findMany({
    where: {
      status:          "pending",
      escalationSentAt: null,
      OR: [
        { category: "safety",   createdAt: { lte: safetyCutoff  } },
        { category: { not: "safety" }, createdAt: { lte: defaultCutoff } },
      ],
    },
    include: {
      requestedBy: { select: { name: true } },
      location:    { select: { name: true } },
    },
    take: 50,
  })

  for (const r of unacknowledged) {
    const ageMinutes = Math.round((now.getTime() - r.createdAt.getTime()) / 60000)
    const catLabel   = formatCategory(r.category)
    const title      = r.category === "safety"
      ? `[SAFETY] Unanswered assistance request (${ageMinutes}m)`
      : `Unanswered ${catLabel} request (${ageMinutes}m)`
    const message = `${r.requestedBy?.name} has been waiting ${ageMinutes} minutes for ${catLabel} assistance${r.location ? ` at ${r.location.name}` : ""}`

    // Stamp BEFORE notifications to prevent double-send if cron overlaps
    await prisma.assistanceRequest.update({
      where: { id: r.id },
      data:  { escalationSentAt: now },
    })

    const supervisors = await prisma.user.findMany({
      where: {
        organizationId: r.orgId,
        isActive:       true,
        role:           { in: ["ADMIN", "MANAGER", "SUPERVISOR"] },
        id:             { not: r.requestedById },
      },
      select: { id: true },
      take: 5,
    })

    if (!supervisors.length) continue

    await prisma.notification.createMany({
      data: supervisors.map(u => ({
        userId:         u.id,
        organizationId: r.orgId,
        type:           "ASSISTANCE_ESCALATED",
        title,
        message,
      })),
      skipDuplicates: true,
    })

    for (const u of supervisors) {
      sendPushNotification(u.id, title, message, {
        type:               "ASSISTANCE_ESCALATED",
        assistanceRequestId: r.id,
      }).catch(() => {})
    }

    escalated++
  }

  return NextResponse.json({ ok: true, escalated })
}

function formatCategory(cat: string): string {
  const labels: Record<string, string> = {
    maintenance: "Maintenance", quality: "Quality", materials: "Materials",
    supervisor: "Supervisor", safety: "Safety", it: "IT", other: "General",
  }
  return labels[cat] ?? cat
}
