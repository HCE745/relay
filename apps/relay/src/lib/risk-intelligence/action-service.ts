import { prisma } from "@/lib/prisma"
import type { SessionPayload } from "@/lib/session"
import type { ActionStatus, ActionPriority, ActionSource } from "./types"

export interface CreateActionInput {
  findingId: string
  title: string
  description?: string
  priority?: ActionPriority
  source?: ActionSource
  aiRecommendation?: Record<string, unknown>
  dueDate?: Date
  successCriteria?: string
  monitoringPeriodDays?: number
}

export interface AuthorizeActionInput {
  authorizationNote?: string
  assigneeUserId?: string
  dueDate?: Date
  successCriteria?: string
  monitoringPeriodDays?: number
}

export interface DismissActionInput {
  dismissalReason: string
}

export interface LinkAssignmentInput {
  assigneeId: string   // Relay user id for the Assignment.assigneeId
  title?: string       // override action title for the assignment
  description?: string
  dueDate?: Date
  priority?: "low" | "medium" | "high" | "critical"
  requiresCompletionNote?: boolean
  requiresCompletionPhoto?: boolean
  approvalRequired?: boolean
}

// ── Create ──────────────────────────────────────────────────────────────────

export async function createAction(
  session: SessionPayload,
  input: CreateActionInput,
) {
  const finding = await prisma.riskFinding.findFirst({
    where: { id: input.findingId, organizationId: session.organizationId },
    select: { id: true, organizationId: true },
  })
  if (!finding) throw new Error("Finding not found")

  const action = await prisma.riskPreventiveAction.create({
    data: {
      organizationId:      session.organizationId,
      findingId:           input.findingId,
      title:               input.title,
      description:         input.description,
      priority:            input.priority ?? "MEDIUM",
      source:              input.source ?? "MANUAL",
      aiRecommendation:    (input.aiRecommendation ?? undefined) as object | undefined,
      status:              "PROPOSED",
      proposedById:        session.userId,
      dueDate:             input.dueDate,
      successCriteria:     input.successCriteria,
      monitoringPeriodDays: input.monitoringPeriodDays,
    },
  })

  // Seed the join table with this primary finding
  await prisma.riskActionFinding.create({
    data: {
      id:             generateId(),
      actionId:       action.id,
      findingId:      input.findingId,
      organizationId: session.organizationId,
      isPrimary:      true,
    },
  })

  return action
}

// ── Submit for authorization ─────────────────────────────────────────────────

export async function submitForAuthorization(
  session: SessionPayload,
  actionId: string,
) {
  const action = await getOwnedAction(actionId, session.organizationId)
  if (action.status !== "PROPOSED") {
    throw new Error(`Cannot submit action with status ${action.status} for authorization`)
  }
  return prisma.riskPreventiveAction.update({
    where: { id: actionId },
    data:  { status: "AWAITING_AUTH" },
  })
}

// ── Authorize ─────────────────────────────────────────────────────────────────

export async function authorizeAction(
  session: SessionPayload,
  actionId: string,
  input: AuthorizeActionInput,
) {
  const action = await getOwnedAction(actionId, session.organizationId)
  if (!["PROPOSED", "AWAITING_AUTH"].includes(action.status)) {
    throw new Error(`Cannot authorize action with status ${action.status}`)
  }

  const updated = await prisma.riskPreventiveAction.update({
    where: { id: actionId },
    data: {
      status:              "APPROVED",
      authorizedById:      session.userId,
      authorizedAt:        new Date(),
      authorizationNote:   input.authorizationNote,
      assigneeUserId:      input.assigneeUserId ?? action.assigneeUserId,
      dueDate:             input.dueDate ?? action.dueDate,
      successCriteria:     input.successCriteria ?? action.successCriteria,
      monitoringPeriodDays: input.monitoringPeriodDays ?? action.monitoringPeriodDays,
    },
  })

  // Create the effectiveness record placeholder
  await prisma.riskEffectivenessRecord.upsert({
    where: { actionId },
    create: {
      id:                    generateId(),
      organizationId:        session.organizationId,
      actionId,
      findingId:             action.findingId,
      monitoringStatus:      "NOT_YET_IMPLEMENTED",
      authorizedIntervention: `${action.title}${input.authorizationNote ? ` — ${input.authorizationNote}` : ""}`,
      monitoringPeriodDays:  input.monitoringPeriodDays ?? action.monitoringPeriodDays ?? 30,
      successCriteria:       input.successCriteria ?? action.successCriteria,
    },
    update: {}, // already exists — leave it alone
  })

  return updated
}

// ── Reject ────────────────────────────────────────────────────────────────────

export async function rejectAction(
  session: SessionPayload,
  actionId: string,
  authorizationNote?: string,
) {
  const action = await getOwnedAction(actionId, session.organizationId)
  if (!["PROPOSED", "AWAITING_AUTH"].includes(action.status)) {
    throw new Error(`Cannot reject action with status ${action.status}`)
  }
  return prisma.riskPreventiveAction.update({
    where: { id: actionId },
    data: {
      status:            "REJECTED",
      authorizedById:    session.userId,
      authorizedAt:      new Date(),
      authorizationNote,
    },
  })
}

// ── Dismiss ───────────────────────────────────────────────────────────────────

export async function dismissAction(
  session: SessionPayload,
  actionId: string,
  input: DismissActionInput,
) {
  const action = await getOwnedAction(actionId, session.organizationId)
  if (["COMPLETED", "DISMISSED"].includes(action.status)) {
    throw new Error(`Cannot dismiss action with status ${action.status}`)
  }
  return prisma.riskPreventiveAction.update({
    where: { id: actionId },
    data: {
      status:         "DISMISSED",
      dismissedById:  session.userId,
      dismissedAt:    new Date(),
      dismissalReason: input.dismissalReason,
    },
  })
}

// ── Request investigation ─────────────────────────────────────────────────────

export async function requestInvestigation(
  session: SessionPayload,
  actionId: string,
  investigationNote: string,
) {
  const action = await getOwnedAction(actionId, session.organizationId)
  return prisma.riskPreventiveAction.update({
    where: { id: actionId },
    data: {
      investigationRequested: true,
      investigationNote,
    },
  })
}

// ── Link or create an Assignment ──────────────────────────────────────────────

export async function linkOrCreateAssignment(
  session: SessionPayload,
  actionId: string,
  input: LinkAssignmentInput,
): Promise<{ assignmentId: string; created: boolean }> {
  const action = await getOwnedAction(actionId, session.organizationId)

  if (!["APPROVED", "IN_PROGRESS"].includes(action.status)) {
    throw new Error(`Cannot create assignment for action with status ${action.status}`)
  }

  // Prevent duplicate: if action already has an assignment, return it
  if (action.assignmentId) {
    const existing = await prisma.assignment.findFirst({
      where: { id: action.assignmentId, orgId: session.organizationId },
      select: { id: true },
    })
    if (existing) return { assignmentId: existing.id, created: false }
  }

  // Also check for any assignment already pointing back at this action
  const existingLink = await prisma.assignment.findFirst({
    where: { linkedRiskActionId: actionId, orgId: session.organizationId },
    select: { id: true },
  })
  if (existingLink) {
    // Sync the action's assignmentId pointer if it was missing
    await prisma.riskPreventiveAction.update({
      where: { id: actionId },
      data:  { assignmentId: existingLink.id, status: "IN_PROGRESS" },
    })
    return { assignmentId: existingLink.id, created: false }
  }

  // Create a new Assignment
  const priorityMap: Record<ActionPriority, "low" | "medium" | "high" | "critical"> = {
    CRITICAL: "critical",
    HIGH:     "high",
    MEDIUM:   "medium",
    LOW:      "low",
  }

  const assignment = await prisma.assignment.create({
    data: {
      orgId:              session.organizationId,
      title:              input.title ?? action.title,
      description:        input.description ?? action.description ?? undefined,
      status:             "pending",
      priority:           input.priority ?? priorityMap[action.priority as ActionPriority] ?? "medium",
      assigneeId:         input.assigneeId,
      assignedById:       session.userId,
      dueDate:            input.dueDate ?? action.dueDate ?? undefined,
      linkedRiskActionId: actionId,
      requiresCompletionNote:  input.requiresCompletionNote ?? false,
      requiresCompletionPhoto: input.requiresCompletionPhoto ?? false,
      approvalRequired:        input.approvalRequired ?? false,
    },
  })

  // Update action to point at the new assignment and mark in-progress
  await prisma.riskPreventiveAction.update({
    where: { id: actionId },
    data: {
      assignmentId:  assignment.id,
      assigneeUserId: input.assigneeId,
      status:        "IN_PROGRESS",
    },
  })

  // Update effectiveness record if present
  await prisma.riskEffectivenessRecord.updateMany({
    where: { actionId },
    data:  { monitoringStatus: "NOT_YET_IMPLEMENTED" },
  })

  return { assignmentId: assignment.id, created: true }
}

// ── Link an existing Assignment ───────────────────────────────────────────────

export async function linkExistingAssignment(
  session: SessionPayload,
  actionId: string,
  assignmentId: string,
) {
  const action = await getOwnedAction(actionId, session.organizationId)
  if (!["APPROVED", "IN_PROGRESS"].includes(action.status)) {
    throw new Error(`Cannot link assignment to action with status ${action.status}`)
  }

  // Prevent linking an assignment already claimed by another action
  const existing = await prisma.assignment.findFirst({
    where: {
      id:    assignmentId,
      orgId: session.organizationId,
      linkedRiskActionId: { not: null },
    },
    select: { linkedRiskActionId: true },
  })
  if (existing && existing.linkedRiskActionId !== actionId) {
    throw new Error("That assignment is already linked to a different risk action")
  }

  await prisma.assignment.update({
    where: { id: assignmentId },
    data:  { linkedRiskActionId: actionId },
  })

  await prisma.riskPreventiveAction.update({
    where: { id: actionId },
    data: {
      assignmentId,
      status: "IN_PROGRESS",
    },
  })

  return { assignmentId, created: false }
}

// ── Add a secondary finding link ─────────────────────────────────────────────

export async function linkAdditionalFinding(
  session: SessionPayload,
  actionId: string,
  findingId: string,
) {
  const [action, finding] = await Promise.all([
    getOwnedAction(actionId, session.organizationId),
    prisma.riskFinding.findFirst({
      where: { id: findingId, organizationId: session.organizationId },
      select: { id: true },
    }),
  ])
  if (!finding) throw new Error("Finding not found")

  await prisma.riskActionFinding.upsert({
    where:  { actionId_findingId: { actionId, findingId } },
    create: {
      id:             generateId(),
      actionId,
      findingId,
      organizationId: session.organizationId,
      isPrimary:      action.findingId === findingId,
      linkedById:     session.userId,
    },
    update: {},
  })
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function getOwnedAction(actionId: string, organizationId: string) {
  const action = await prisma.riskPreventiveAction.findFirst({
    where: { id: actionId, organizationId },
  })
  if (!action) throw new Error("Action not found")
  return action
}

function generateId(): string {
  // Uses crypto.randomUUID when available; falls back to a cuid-compatible pattern.
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `cuid_${Date.now()}_${Math.random().toString(36).slice(2)}`
}
