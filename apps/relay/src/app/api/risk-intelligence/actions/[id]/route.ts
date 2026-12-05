/**
 * GET   /api/risk-intelligence/actions/[id]  — single action detail
 * PATCH /api/risk-intelligence/actions/[id]  — update action (authorize, reject, dismiss,
 *                                               submit for auth, request investigation, edit)
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import {
  submitForAuthorization,
  authorizeAction,
  rejectAction,
  dismissAction,
  requestInvestigation,
} from "@/lib/risk-intelligence/action-service"
import {
  notifyActionAwaitingAuth,
  notifyActionAssigned,
} from "@/lib/risk-intelligence/risk-notifications"

export const dynamic = "force-dynamic"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params

  const action = await prisma.riskPreventiveAction.findFirst({
    where: { id, organizationId: session.organizationId },
    include: {
      finding: {
        select: {
          id: true, domain: true, title: true, severity: true, status: true,
          description: true,
        },
      },
      additionalFindings: {
        include: {
          finding: {
            select: { id: true, domain: true, title: true, severity: true },
          },
        },
      },
      effectivenessRecord: true,
    },
  })

  if (!action) return NextResponse.json({ error: "Not found" }, { status: 404 })

  // Fetch the linked assignment if present
  let assignment = null
  if (action.assignmentId) {
    assignment = await prisma.assignment.findFirst({
      where:  { id: action.assignmentId, orgId: session.organizationId },
      select: {
        id: true, title: true, status: true, priority: true,
        dueDate: true, completedAt: true,
        assignee: { select: { id: true, name: true } },
      },
    })
  }

  return NextResponse.json({ action, assignment })
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const { op } = body as { op?: string }

  try {
    switch (op) {
      case "submit_for_auth": {
        // Any ADMIN or MANAGER can submit
        if (!["ADMIN", "MANAGER"].includes(session.role)) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        const updated = await submitForAuthorization(session, id)
        // Fire-and-forget: notify managers
        void notifyActionAwaitingAuth(session.organizationId, id, updated.title).catch(() => {})
        return NextResponse.json({ action: updated })
      }

      case "authorize": {
        if (!["ADMIN", "MANAGER"].includes(session.role)) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        const { authorizationNote, assigneeUserId, dueDate, successCriteria, monitoringPeriodDays } =
          body as {
            authorizationNote?: string
            assigneeUserId?: string
            dueDate?: string
            successCriteria?: string
            monitoringPeriodDays?: number
          }
        const updated = await authorizeAction(session, id, {
          authorizationNote,
          assigneeUserId,
          dueDate: dueDate ? new Date(dueDate) : undefined,
          successCriteria,
          monitoringPeriodDays,
        })
        if (assigneeUserId) {
          void notifyActionAssigned(session.organizationId, id, updated.title, assigneeUserId).catch(() => {})
        }
        return NextResponse.json({ action: updated })
      }

      case "reject": {
        if (!["ADMIN", "MANAGER"].includes(session.role)) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        const { authorizationNote } = body as { authorizationNote?: string }
        const updated = await rejectAction(session, id, authorizationNote)
        return NextResponse.json({ action: updated })
      }

      case "dismiss": {
        if (!["ADMIN", "MANAGER"].includes(session.role)) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        const { dismissalReason } = body as { dismissalReason?: string }
        if (!dismissalReason) {
          return NextResponse.json({ error: "dismissalReason is required" }, { status: 400 })
        }
        const updated = await dismissAction(session, id, { dismissalReason })
        return NextResponse.json({ action: updated })
      }

      case "request_investigation": {
        if (!["ADMIN", "MANAGER"].includes(session.role)) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        const { investigationNote } = body as { investigationNote?: string }
        if (!investigationNote) {
          return NextResponse.json({ error: "investigationNote is required" }, { status: 400 })
        }
        const updated = await requestInvestigation(session, id, investigationNote)
        return NextResponse.json({ action: updated })
      }

      case "update": {
        // Generic field update (title, description, priority, dueDate, successCriteria)
        if (!["ADMIN", "MANAGER"].includes(session.role)) {
          return NextResponse.json({ error: "Forbidden" }, { status: 403 })
        }
        const { title, description, priority, dueDate, successCriteria, monitoringPeriodDays } =
          body as {
            title?: string
            description?: string
            priority?: string
            dueDate?: string
            successCriteria?: string
            monitoringPeriodDays?: number
          }

        const existing = await prisma.riskPreventiveAction.findFirst({
          where: { id, organizationId: session.organizationId },
          select: { id: true },
        })
        if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

        const updated = await prisma.riskPreventiveAction.update({
          where: { id },
          data: {
            ...(title !== undefined && { title }),
            ...(description !== undefined && { description }),
            ...(priority !== undefined && { priority }),
            ...(dueDate !== undefined && { dueDate: new Date(dueDate) }),
            ...(successCriteria !== undefined && { successCriteria }),
            ...(monitoringPeriodDays !== undefined && { monitoringPeriodDays }),
          },
        })
        return NextResponse.json({ action: updated })
      }

      default:
        return NextResponse.json(
          { error: `Unknown op: ${op ?? "(none)"}` },
          { status: 400 },
        )
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}
