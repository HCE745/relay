import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { sendPushNotification } from "@/lib/push-notifications"
import { requireActiveSubscription } from "@/lib/subscription-guard"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const status       = searchParams.get("status")       ?? undefined
  const assigneeId   = searchParams.get("assigneeId")   ?? undefined
  const priority     = searchParams.get("priority")     ?? undefined
  const mine         = searchParams.get("mine") === "true"
  const departmentId = searchParams.get("departmentId") ?? undefined
  const overdue      = searchParams.get("overdue") === "true"
  const needsApproval = searchParams.get("needsApproval") === "true"

  const now = new Date()

  const assignments = await prisma.assignment.findMany({
    where: {
      orgId: session.organizationId,
      ...(status       ? { status:     status as never }   : {}),
      ...(priority     ? { priority:   priority as never } : {}),
      ...(assigneeId   ? { assigneeId }                    : {}),
      ...(mine         ? { assigneeId: session.userId }    : {}),
      ...(departmentId ? {
        assignee: {
          departmentId,
        },
      } : {}),
      ...(overdue ? {
        dueDate: { lt: now },
        status:  { notIn: ["completed", "cancelled"] as never[] },
      } : {}),
      ...(needsApproval ? {
        approvalRequired: true,
        status:           "completed" as never,
        approvedAt:       null,
      } : {}),
    },
    include: {
      assignee:    { select: { id: true, name: true, role: true } },
      assignedBy:  { select: { id: true, name: true } },
      linkedIssue: { select: { id: true, title: true, status: true } },
      linkedAsset: { select: { id: true, name: true } },
      _count:      { select: { comments: true, subtasks: true } },
      subtasks:    { select: { id: true, completedAt: true }, orderBy: { sortOrder: "asc" } },
    },
    orderBy: [{ priority: "desc" }, { dueDate: "asc" }, { createdAt: "desc" }],
  })

  return NextResponse.json({ assignments })
}

export async function POST(req: NextRequest) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const canCreate = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)
  if (!canCreate) return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 })

  const body = await req.json() as {
    title:                   string
    description?:            string
    priority?:               string
    assigneeId:              string
    startDate?:              string
    dueDate?:                string
    linkedIssueId?:          string
    linkedAssetId?:          string
    linkedVendorId?:         string
    linkedSopId?:            string
    templateId?:             string
    recurrenceId?:           string
    notes?:                  string
    participantIds?:         string[]
    requiresCompletionNote?:  boolean
    requiresCompletionPhoto?: boolean
    approvalRequired?:        boolean
    subtasks?:               { title: string }[]
  }

  if (!body.title?.trim()) return NextResponse.json({ error: "Title required" }, { status: 400 })
  if (!body.assigneeId)    return NextResponse.json({ error: "Assignee required" }, { status: 400 })

  // Validate assignee belongs to org
  const assigneeMember = await prisma.user.findFirst({
    where: { id: body.assigneeId, organizationId: session.organizationId, isActive: true },
    select: { id: true },
  })
  if (!assigneeMember) return NextResponse.json({ error: "Assignee not found in organization" }, { status: 400 })

  const assignment = await prisma.assignment.create({
    data: {
      orgId:                   session.organizationId,
      title:                   body.title.trim(),
      description:             body.description,
      priority:                (body.priority as never) ?? "medium",
      assigneeId:              body.assigneeId,
      assignedById:            session.userId,
      startDate:               body.startDate  ? new Date(body.startDate)  : undefined,
      dueDate:                 body.dueDate    ? new Date(body.dueDate)    : undefined,
      linkedIssueId:           body.linkedIssueId  ?? undefined,
      linkedAssetId:           body.linkedAssetId  ?? undefined,
      linkedVendorId:          body.linkedVendorId ?? undefined,
      linkedSopId:             body.linkedSopId    ?? undefined,
      templateId:              body.templateId     ?? undefined,
      recurrenceId:            body.recurrenceId   ?? undefined,
      notes:                   body.notes,
      requiresCompletionNote:  body.requiresCompletionNote  ?? false,
      requiresCompletionPhoto: body.requiresCompletionPhoto ?? false,
      approvalRequired:        body.approvalRequired        ?? false,
    },
    include: {
      assignee:   { select: { id: true, name: true } },
      assignedBy: { select: { id: true, name: true } },
    },
  })

  // Status history entry
  await prisma.assignmentStatusHistory.create({
    data: {
      assignmentId: assignment.id,
      toStatus:     "pending",
      changedById:  session.userId,
      note:         "Assignment created",
    },
  })

  // Create subtasks if provided
  if (body.subtasks?.length) {
    await prisma.assignmentSubtask.createMany({
      data: body.subtasks.map((s, i) => ({
        assignmentId: assignment.id,
        title:        s.title.trim(),
        sortOrder:    i,
      })),
    })
  }

  // Add additional participants (beyond the primary assignee)
  const extraParticipants = (body.participantIds ?? []).filter(pid => pid !== body.assigneeId)
  if (extraParticipants.length) {
    await prisma.assignmentParticipant.createMany({
      data: extraParticipants.map(userId => ({
        assignmentId: assignment.id,
        userId,
        role:         "participant" as never,
      })),
      skipDuplicates: true,
    })
  }

  // In-app notification for assignee
  await prisma.notification.create({
    data: {
      userId:         body.assigneeId,
      organizationId: session.organizationId,
      type:           "ASSIGNMENT_CREATED",
      title:          "New Assignment",
      message:        `${session.name} assigned you: ${body.title}`,
    },
  })

  // Push notification
  sendPushNotification(body.assigneeId, "New Assignment", `${session.name}: ${body.title}`, {
    type:         "ASSIGNMENT_CREATED",
    assignmentId: assignment.id,
  }).catch(() => {})

  return NextResponse.json({ assignment }, { status: 201 })
}
