/**
 * Issue audit event helpers.
 * All writes are append-only. Never call update or delete on IssueAuditEvent.
 */

import { prisma } from "@/lib/prisma"

export type AuditEventType =
  | "CREATED"
  | "STATUS_CHANGED"
  | "PRIORITY_CHANGED"
  | "ASSIGNED"
  | "UNASSIGNED"
  | "ESCALATED"
  | "ACKNOWLEDGED"
  | "NOTIFICATION_SENT"
  | "COMMENT_ADDED"
  | "INTERNAL_NOTE_ADDED"
  | "ATTACHMENT_ADDED"
  | "SOP_LINKED"
  | "ROUTED"
  | "INVESTIGATION_UPDATED"
  | "CORRECTIVE_ACTION_CREATED"
  | "CORRECTIVE_ACTION_COMPLETED"
  | "RESOLVED"
  | "RESOLUTION_VERIFIED"
  | "REOPENED"
  | "FIELD_CHANGED"
  | "SYSTEM_EVENT"

export type AuditActorType = "HUMAN" | "SYSTEM" | "ANONYMOUS"

export interface AuditEventInput {
  issueId:       string
  organizationId: string
  eventType:     AuditEventType
  actorId?:      string | null
  actorName?:    string | null
  actorType?:    AuditActorType
  description:   string
  previousValue?: string | null
  newValue?:     string | null
  metadata?:     Record<string, unknown> | null
  createdAt?:    Date
}

export async function writeAuditEvent(event: AuditEventInput): Promise<void> {
  await prisma.issueAuditEvent.create({
    data: {
      id:             `iae_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      issueId:        event.issueId,
      organizationId: event.organizationId,
      eventType:      event.eventType,
      actorId:        event.actorId ?? null,
      actorName:      event.actorName ?? null,
      actorType:      event.actorType ?? "HUMAN",
      description:    event.description,
      previousValue:  event.previousValue ?? null,
      newValue:       event.newValue       ?? null,
      metadata:       (event.metadata ?? undefined) as object | undefined,
      ...(event.createdAt ? { createdAt: event.createdAt } : {}),
    },
  })
}

/** Write multiple audit events in a single transaction. */
export async function writeAuditEvents(events: AuditEventInput[]): Promise<void> {
  if (events.length === 0) return
  await prisma.issueAuditEvent.createMany({
    data: events.map(e => ({
      id:             `iae_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      issueId:        e.issueId,
      organizationId: e.organizationId,
      eventType:      e.eventType,
      actorId:        e.actorId ?? null,
      actorName:      e.actorName ?? null,
      actorType:      e.actorType ?? "HUMAN",
      description:    e.description,
      previousValue:  e.previousValue ?? null,
      newValue:       e.newValue       ?? null,
      metadata:       (e.metadata ?? undefined) as object | undefined,
      ...(e.createdAt ? { createdAt: e.createdAt } : {}),
    })),
  })
}

/** Human-readable labels for event types. */
export function auditEventLabel(eventType: string): string {
  const map: Record<string, string> = {
    CREATED:                    "Incident submitted",
    STATUS_CHANGED:             "Status changed",
    PRIORITY_CHANGED:           "Priority changed",
    ASSIGNED:                   "Assigned",
    UNASSIGNED:                 "Unassigned",
    ESCALATED:                  "Escalated",
    ACKNOWLEDGED:               "Acknowledged",
    NOTIFICATION_SENT:          "Notification sent",
    COMMENT_ADDED:              "Comment added",
    INTERNAL_NOTE_ADDED:        "Internal note added",
    ATTACHMENT_ADDED:           "Attachment added",
    SOP_LINKED:                 "SOP linked",
    ROUTED:                     "Routing applied",
    INVESTIGATION_UPDATED:      "Investigation updated",
    CORRECTIVE_ACTION_CREATED:  "Corrective action created",
    CORRECTIVE_ACTION_COMPLETED:"Corrective action completed",
    RESOLVED:                   "Resolved",
    RESOLUTION_VERIFIED:        "Resolution verified",
    REOPENED:                   "Reopened",
    FIELD_CHANGED:              "Field updated",
    SYSTEM_EVENT:               "System event",
  }
  return map[eventType] ?? eventType
}

/** Readable label for status values. */
export function statusLabel(s: string | null | undefined): string {
  const map: Record<string, string> = {
    OPEN: "Open", IN_PROGRESS: "In Progress", RESOLVED: "Resolved", CLOSED: "Closed",
  }
  return s ? (map[s] ?? s) : "—"
}

/** Readable label for priority values. */
export function priorityLabel(p: string | null | undefined): string {
  const map: Record<string, string> = {
    LOW: "Low", MEDIUM: "Medium", HIGH: "High", CRITICAL: "Critical",
  }
  return p ? (map[p] ?? p) : "—"
}

/** Compute response metrics from a merged timeline. Used for both UI and PDF. */
export function computeResponseMetrics(params: {
  createdAt:       Date
  acknowledgedAt?: Date | null
  assignedAt?:     Date | null   // from first ASSIGNED audit event
  escalatedAt?:    Date | null   // from first ESCALATED audit event or issue.lastEscalatedAt
  resolvedAt?:     Date | null
  verifiedAt?:     Date | null
  escalationCount: number
  ownershipChanges: number
  overdueActions:  number
}): Record<string, string | number | null> {
  const ms = (a: Date, b: Date | null | undefined) => b ? b.getTime() - a.getTime() : null
  const fmtMs = (n: number | null): string | null => {
    if (n === null) return null
    if (n < 0) return "—"
    const s = Math.round(n / 1000)
    if (s < 60)    return `${s}s`
    if (s < 3600)  return `${Math.floor(s / 60)}m ${s % 60}s`
    if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
    return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`
  }

  const now = new Date()
  const ackMs  = ms(params.createdAt, params.acknowledgedAt)
  const asgMs  = ms(params.createdAt, params.assignedAt)
  const escMs  = ms(params.createdAt, params.escalatedAt)
  const resMs  = ms(params.createdAt, params.resolvedAt)
  const verMs  = ms(params.createdAt, params.verifiedAt)
  const openMs = params.resolvedAt
    ? ms(params.createdAt, params.resolvedAt)
    : ms(params.createdAt, now)

  return {
    timeToAcknowledgment:  fmtMs(ackMs),
    timeToAssignment:      fmtMs(asgMs),
    timeToEscalation:      fmtMs(escMs),
    timeToResolution:      fmtMs(resMs),
    timeToVerification:    fmtMs(verMs),
    totalOpenDuration:     fmtMs(openMs),
    escalationCount:       params.escalationCount,
    ownershipChanges:      params.ownershipChanges,
    overdueActions:        params.overdueActions,
    isResolved:            params.resolvedAt != null ? 1 : 0,
    isVerified:            params.verifiedAt != null ? 1 : 0,
  }
}
