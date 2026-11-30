import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { requireActiveSubscription } from "@/lib/subscription-guard"

export const dynamic = "force-dynamic"

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params

  const assignment = await prisma.assignment.findFirst({
    where: { id, orgId: session.organizationId },
    select: { id: true },
  })
  if (!assignment) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const subtasks = await prisma.assignmentSubtask.findMany({
    where: { assignmentId: id },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { completedBy: { select: { id: true, name: true } } },
  })

  return NextResponse.json({ subtasks })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const body = await req.json() as { title: string; sortOrder?: number }

  if (!body.title?.trim()) return NextResponse.json({ error: "Title required" }, { status: 400 })

  const assignment = await prisma.assignment.findFirst({
    where: { id, orgId: session.organizationId },
    select: { id: true, assigneeId: true },
  })
  if (!assignment) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const isAssignee = assignment.assigneeId === session.userId
  const isManager  = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)
  if (!isAssignee && !isManager) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const maxOrder = await prisma.assignmentSubtask.aggregate({
    where: { assignmentId: id },
    _max: { sortOrder: true },
  })

  const subtask = await prisma.assignmentSubtask.create({
    data: {
      assignmentId: id,
      title:        body.title.trim(),
      sortOrder:    body.sortOrder ?? (maxOrder._max.sortOrder ?? 0) + 1,
    },
  })

  return NextResponse.json({ subtask }, { status: 201 })
}
