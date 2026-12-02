"use client"

import { formatDistanceToNow, format } from "date-fns"
import {
  CheckCircle2, AlertTriangle, ArrowUpCircle, UserCheck, MessageSquare,
  Lock, FileSearch, Shield, RefreshCw, Circle, ClipboardList,
} from "lucide-react"

interface AuditEvent {
  id: string
  eventType: string
  actorName: string | null
  actorType: string
  description: string
  previousValue: string | null
  newValue: string | null
  createdAt: string | Date
}

interface HistoryEntry {
  id: string
  field: string
  oldValue: string | null
  newValue: string | null
  createdAt: string | Date
}

interface TimelineEntry {
  id: string
  ts: Date
  kind: "audit" | "history"
  label: string
  description: string
  eventType?: string
  actor?: string | null
  prev?: string | null
  next?: string | null
}

function auditEventLabel(eventType: string): string {
  const map: Record<string, string> = {
    CREATED: "Incident submitted", STATUS_CHANGED: "Status changed", PRIORITY_CHANGED: "Priority changed",
    ASSIGNED: "Assigned", UNASSIGNED: "Unassigned", ESCALATED: "Escalated", ACKNOWLEDGED: "Acknowledged",
    NOTIFICATION_SENT: "Notification sent", COMMENT_ADDED: "Comment added",
    INTERNAL_NOTE_ADDED: "Internal note added", ATTACHMENT_ADDED: "Attachment added",
    SOP_LINKED: "SOP linked", ROUTED: "Routing applied", INVESTIGATION_UPDATED: "Investigation updated",
    CORRECTIVE_ACTION_CREATED: "Corrective action created", CORRECTIVE_ACTION_COMPLETED: "Corrective action completed",
    RESOLVED: "Resolved", RESOLUTION_VERIFIED: "Resolution verified", REOPENED: "Reopened",
    FIELD_CHANGED: "Field updated", SYSTEM_EVENT: "System event",
  }
  return map[eventType] ?? eventType
}

function iconForType(eventType: string) {
  switch (eventType) {
    case "CREATED":               return <Circle className="w-3.5 h-3.5 text-blue-500" />
    case "STATUS_CHANGED":        return <RefreshCw className="w-3.5 h-3.5 text-gray-500" />
    case "RESOLVED":              return <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
    case "RESOLUTION_VERIFIED":   return <Shield className="w-3.5 h-3.5 text-green-600" />
    case "REOPENED":              return <RefreshCw className="w-3.5 h-3.5 text-orange-500" />
    case "ESCALATED":             return <ArrowUpCircle className="w-3.5 h-3.5 text-red-500" />
    case "ACKNOWLEDGED":          return <UserCheck className="w-3.5 h-3.5 text-blue-500" />
    case "ASSIGNED":
    case "ROUTED":
    case "UNASSIGNED":            return <UserCheck className="w-3.5 h-3.5 text-purple-500" />
    case "COMMENT_ADDED":         return <MessageSquare className="w-3.5 h-3.5 text-gray-400" />
    case "INTERNAL_NOTE_ADDED":   return <Lock className="w-3.5 h-3.5 text-amber-500" />
    case "INVESTIGATION_UPDATED": return <FileSearch className="w-3.5 h-3.5 text-indigo-500" />
    case "PRIORITY_CHANGED":      return <AlertTriangle className="w-3.5 h-3.5 text-orange-400" />
    default:                      return <ClipboardList className="w-3.5 h-3.5 text-gray-400" />
  }
}

function colorForType(eventType: string): string {
  switch (eventType) {
    case "CREATED":               return "border-blue-300"
    case "RESOLVED":
    case "RESOLUTION_VERIFIED":   return "border-green-400"
    case "REOPENED":
    case "ESCALATED":             return "border-red-400"
    case "ACKNOWLEDGED":          return "border-blue-300"
    case "INVESTIGATION_UPDATED": return "border-indigo-300"
    case "PRIORITY_CHANGED":      return "border-orange-300"
    default:                      return "border-gray-200"
  }
}

export function AuditTimeline({
  auditEvents,
  history,
}: {
  auditEvents: AuditEvent[]
  history: HistoryEntry[]
}) {
  // Build merged timeline from audit events (structured) + history fallback
  const auditIds = new Set(auditEvents.map(e => e.eventType))
  const historyEventsToShow = history.filter(h => {
    // Show history entries not already represented by audit events (for older issues)
    if (auditEvents.length > 0) return false
    return true
  })

  const timeline: TimelineEntry[] = [
    ...auditEvents.map(e => ({
      id: e.id,
      ts: new Date(e.createdAt),
      kind: "audit" as const,
      label: auditEventLabel(e.eventType),
      description: e.description,
      eventType: e.eventType,
      actor: e.actorName,
      prev: e.previousValue,
      next: e.newValue,
    })),
    ...historyEventsToShow.map(h => ({
      id: h.id,
      ts: new Date(h.createdAt),
      kind: "history" as const,
      label: h.field.replace(/([A-Z])/g, " $1").replace(/^./, s => s.toUpperCase()),
      description: `${h.oldValue ?? "—"} → ${h.newValue ?? "—"}`,
      prev: h.oldValue,
      next: h.newValue,
    })),
  ].sort((a, b) => a.ts.getTime() - b.ts.getTime())

  if (timeline.length === 0) {
    return <p className="text-xs text-gray-400 py-2">No audit events yet. Events are recorded as the incident progresses.</p>
  }

  return (
    <div className="space-y-1">
      {timeline.map((entry, i) => (
        <div key={entry.id} className={`flex gap-2 text-xs py-1.5 pl-2 border-l-2 ${colorForType(entry.eventType ?? "")}`}>
          <div className="mt-0.5 shrink-0">
            {entry.eventType ? iconForType(entry.eventType) : <ClipboardList className="w-3.5 h-3.5 text-gray-400" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="font-medium text-gray-800">{entry.label}</span>
              {entry.actor && <span className="text-gray-400">· {entry.actor}</span>}
            </div>
            <div className="text-gray-500 mt-0.5">{entry.description}</div>
            <div className="text-gray-400 mt-0.5" title={format(entry.ts, "PPpp")}>
              {formatDistanceToNow(entry.ts, { addSuffix: true })}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
