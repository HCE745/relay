import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { requireActiveSubscription } from "@/lib/subscription-guard"

export const dynamic = "force-dynamic"

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params

  const existing = await prisma.assignment.findFirst({
    where: { id, orgId: session.organizationId },
  })
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  // Only the assignee or managers can acknowledge
  const isAssignee = existing.assigneeId === session.userId
  const isManager  = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)
  if (!isAssignee && !isManager) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  if (existing.acknowledgedAt) {
    return NextResponse.json({ error: "Already acknowledged" }, { status: 409 })
  }

  const now = new Date()
  const updated = await prisma.assignment.update({
    where: { id },
    data: {
      acknowledgedAt: now,
      status: existing.status === "pending" ? "acknowledged" : existing.status,
    },
  })

  await prisma.assignmentStatusHistory.create({
    data: {
      assignmentId: id,
      fromStatus:   existing.status as never,
      toStatus:     "acknowledged" as never,
      changedById:  session.userId,
      note:         "Assignment acknowledged",
    },
  })

  // Notify assigner
  if (existing.assignedById !== session.userId) {
    await prisma.notification.create({
      data: {
        userId:         existing.assignedById,
        organizationId: session.organizationId,
        type:           "ASSIGNMENT_ACKNOWLEDGED",
        title:          "Assignment Acknowledged",
        message:        `${session.name} acknowledged: ${existing.title}`,
      },
    })
  }

  return NextResponse.json({ assignment: updated })
}
