/**
 * POST /api/risk-intelligence/actions/[id]/assignment
 * Links an existing Assignment or creates a new one from this action.
 * body: { mode: "create" | "link", ...fields }
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { linkOrCreateAssignment, linkExistingAssignment } from "@/lib/risk-intelligence/action-service"
import { notifyActionAssigned } from "@/lib/risk-intelligence/risk-notifications"

export const dynamic = "force-dynamic"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!["ADMIN", "MANAGER"].includes(session.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const org = await prisma.organization.findUnique({
    where:  { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  const { id: actionId } = await params
  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const { mode } = body as { mode?: string }

  try {
    if (mode === "link") {
      const { assignmentId } = body as { assignmentId?: string }
      if (!assignmentId) {
        return NextResponse.json({ error: "assignmentId is required for mode=link" }, { status: 400 })
      }
      const result = await linkExistingAssignment(session, actionId, assignmentId)
      return NextResponse.json(result)
    }

    if (!mode || mode === "create") {
      const {
        assigneeId,
        title,
        description,
        dueDate,
        priority,
        requiresCompletionNote,
        requiresCompletionPhoto,
        approvalRequired,
      } = body as {
        assigneeId?: string
        title?: string
        description?: string
        dueDate?: string
        priority?: "low" | "medium" | "high" | "critical"
        requiresCompletionNote?: boolean
        requiresCompletionPhoto?: boolean
        approvalRequired?: boolean
      }

      if (!assigneeId) {
        return NextResponse.json({ error: "assigneeId is required" }, { status: 400 })
      }

      const result = await linkOrCreateAssignment(session, actionId, {
        assigneeId,
        title,
        description,
        dueDate: dueDate ? new Date(dueDate) : undefined,
        priority,
        requiresCompletionNote,
        requiresCompletionPhoto,
        approvalRequired,
      })

      if (result.created) {
        void notifyActionAssigned(
          session.organizationId,
          actionId,
          title ?? "(Risk Action)",
          assigneeId,
        ).catch(() => {})
      }

      return NextResponse.json(result, { status: result.created ? 201 : 200 })
    }

    return NextResponse.json({ error: `Unknown mode: ${mode}` }, { status: 400 })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}
