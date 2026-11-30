import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { sendPushNotification } from "@/lib/push-notifications"
import { requireActiveSubscription } from "@/lib/subscription-guard"

export const dynamic = "force-dynamic"

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const canApprove = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)
  if (!canApprove) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const { id } = await params
  const body = await req.json() as { note?: string; reject?: boolean }

  const existing = await prisma.assignment.findFirst({
    where: { id, orgId: session.organizationId },
  })
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  if (!existing.approvalRequired) {
    return NextResponse.json({ error: "Approval not required for this assignment" }, { status: 400 })
  }
  if (existing.status !== "completed") {
    return NextResponse.json({ error: "Assignment must be completed before approval" }, { status: 400 })
  }

  const now = new Date()

  if (body.reject) {
    // Reject: revert to in_progress so assignee can redo
    const updated = await prisma.assignment.update({
      where: { id },
      data: {
        status:      "in_progress" as never,
        completedAt: null,
        approvedAt:  null,
      },
    })

    await prisma.assignmentStatusHistory.create({
      data: {
        assignmentId: id,
        fromStatus:   "completed" as never,
        toStatus:     "in_progress" as never,
        changedById:  session.userId,
        note:         body.note ?? "Completion rejected — revision required",
      },
    })

    await prisma.notification.create({
      data: {
        userId:         existing.assigneeId,
        organizationId: session.organizationId,
        type:           "ASSIGNMENT_REJECTED",
        title:          "Assignment Returned",
        message:        `${session.name} returned: ${existing.title}${body.note ? ` — ${body.note}` : ""}`,
      },
    })

    sendPushNotification(existing.assigneeId, "Assignment Returned", `${session.name}: ${existing.title}`, {
      type:         "ASSIGNMENT_REJECTED",
      assignmentId: id,
    }).catch(() => {})

    return NextResponse.json({ assignment: updated })
  }

  // Approve
  const updated = await prisma.assignment.update({
    where: { id },
    data: { approvedAt: now, approvedById: session.userId },
  })

  await prisma.assignmentStatusHistory.create({
    data: {
      assignmentId: id,
      fromStatus:   "completed" as never,
      toStatus:     "completed" as never,
      changedById:  session.userId,
      note:         body.note ?? "Completion approved",
    },
  })

  await prisma.notification.create({
    data: {
      userId:         existing.assigneeId,
      organizationId: session.organizationId,
      type:           "ASSIGNMENT_APPROVED",
      title:          "Assignment Approved",
      message:        `${session.name} approved your completion of: ${existing.title}`,
    },
  })

  sendPushNotification(existing.assigneeId, "Assignment Approved", `${session.name}: ${existing.title}`, {
    type:         "ASSIGNMENT_APPROVED",
    assignmentId: id,
  }).catch(() => {})

  return NextResponse.json({ assignment: updated })
}
