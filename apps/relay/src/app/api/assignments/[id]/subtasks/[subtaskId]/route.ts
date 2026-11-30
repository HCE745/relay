import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { requireActiveSubscription } from "@/lib/subscription-guard"

export const dynamic = "force-dynamic"

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string; subtaskId: string }> }) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id, subtaskId } = await params
  const body = await req.json() as { completed?: boolean; title?: string }

  const assignment = await prisma.assignment.findFirst({
    where: { id, orgId: session.organizationId },
    select: { assigneeId: true },
  })
  if (!assignment) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const isAssignee = assignment.assigneeId === session.userId
  const isManager  = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)
  if (!isAssignee && !isManager) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const subtask = await prisma.assignmentSubtask.findFirst({
    where: { id: subtaskId, assignmentId: id },
  })
  if (!subtask) return NextResponse.json({ error: "Subtask not found" }, { status: 404 })

  const updated = await prisma.assignmentSubtask.update({
    where: { id: subtaskId },
    data: {
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.completed === true  ? { completedAt: new Date(), completedById: session.userId } : {}),
      ...(body.completed === false ? { completedAt: null, completedById: null } : {}),
    },
    include: { completedBy: { select: { id: true, name: true } } },
  })

  return NextResponse.json({ subtask: updated })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string; subtaskId: string }> }) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const canDelete = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)
  if (!canDelete) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const { id, subtaskId } = await params

  const assignment = await prisma.assignment.findFirst({
    where: { id, orgId: session.organizationId },
    select: { id: true },
  })
  if (!assignment) return NextResponse.json({ error: "Not found" }, { status: 404 })

  await prisma.assignmentSubtask.deleteMany({ where: { id: subtaskId, assignmentId: id } })
  return NextResponse.json({ ok: true })
}
