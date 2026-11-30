import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { requireActiveSubscription } from "@/lib/subscription-guard"

export const dynamic = "force-dynamic"

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params

  const template = await prisma.assignmentTemplate.findFirst({
    where: { id, orgId: session.organizationId },
  })
  if (!template) return NextResponse.json({ error: "Not found" }, { status: 404 })

  return NextResponse.json({ template })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const canManage = ["ADMIN", "MANAGER"].includes(session.role)
  if (!canManage) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const { id } = await params
  const body = await req.json() as Record<string, unknown>

  const existing = await prisma.assignmentTemplate.findFirst({
    where: { id, orgId: session.organizationId },
  })
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const updated = await prisma.assignmentTemplate.update({
    where: { id },
    data: {
      title:                   body.title               as string | undefined,
      description:             body.description         as string | undefined,
      priority:                body.priority            as never  | undefined,
      defaultAssigneeId:       body.defaultAssigneeId   as string | undefined,
      instructions:            body.instructions        as string | undefined,
      subtasks:                body.subtasks            as never  | undefined,
      requiresCompletionNote:  body.requiresCompletionNote  as boolean | undefined,
      requiresCompletionPhoto: body.requiresCompletionPhoto as boolean | undefined,
      approvalRequired:        body.approvalRequired    as boolean | undefined,
      isActive:                body.isActive            as boolean | undefined,
    },
  })

  return NextResponse.json({ template: updated })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const canDelete = ["ADMIN", "MANAGER"].includes(session.role)
  if (!canDelete) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const { id } = await params
  // Soft-delete — deactivate rather than destroy so linked assignments keep their history
  await prisma.assignmentTemplate.updateMany({
    where: { id, orgId: session.organizationId },
    data:  { isActive: false },
  })

  return NextResponse.json({ ok: true })
}
