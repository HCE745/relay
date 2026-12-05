"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ChevronLeft, AlertTriangle, Info, Clock, CheckCircle2, ExternalLink, RotateCcw } from "lucide-react"
import { DOMAIN_LABELS, type RiskDomain, ACTION_STATUS_LABELS, EFFECTIVENESS_STATUS_LABELS } from "@/lib/risk-intelligence/types"

type Evidence   = { id: string; entityType: string; entityId: string; relevanceNote: string | null; capturedAt: string }
type EffRecord  = {
  id: string; monitoringStatus: string; monitoringPeriodEndsAt: string | null
  implementationDate: string | null; observedImprovement: string | null
  recurrenceNote: string | null; successCriteria: string | null
}
type Assignment = {
  id: string; title: string; status: string; dueDate: string | null; completedAt: string | null
  assignee: { id: string; name: string } | null
}
type Action     = {
  id: string; title: string; status: string; priority: string; source: string
  createdAt: string; dueDate: string | null; completedAt: string | null
  authorizedAt: string | null; assignmentId: string | null; dismissalReason: string | null
  successCriteria: string | null; effectivenessRecord: EffRecord | null; assignment: Assignment | null
}
type HistoryEvt = { id: string; fromStatus: string; toStatus: string; actorName: string | null; actorType: string; note: string | null; createdAt: string }

type Finding = {
  id: string; domain: string; subdomain: string | null; title: string; description: string
  severity: string; status: string; dataSufficient: boolean; dataPointCount: number; confidenceScore: number
  regulatoryRef: string | null; regulatoryNote: string | null; rawSignals: Record<string, unknown>
  firstDetectedAt: string; lastReaffirmedAt: string; staleSince: string | null; resolvedAt: string | null
  formulaVersion: number; evidence: Evidence[]; actions: Action[]; historyEvents: HistoryEvt[]
}

const SEV_COLORS: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-800 border-red-200",
  HIGH:     "bg-orange-100 text-orange-800 border-orange-200",
  MEDIUM:   "bg-yellow-100 text-yellow-800 border-yellow-200",
  LOW:      "bg-blue-100 text-blue-800 border-blue-200",
}

const ALLOWED_NEXT: Record<string, string[]> = {
  OPEN:            ["ACKNOWLEDGED", "IN_REMEDIATION", "FALSE_POSITIVE", "RESOLVED"],
  ACKNOWLEDGED:    ["IN_REMEDIATION", "FALSE_POSITIVE", "RESOLVED"],
  IN_REMEDIATION:  ["RESOLVED", "FALSE_POSITIVE"],
  STALE:           ["OPEN", "RESOLVED", "FALSE_POSITIVE"],
  RESOLVED:        [],
  FALSE_POSITIVE:  [],
}

export function FindingDetailClient({ finding, isManagerOrAbove }: { finding: Finding; isManagerOrAbove: boolean }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [note, setNote]     = useState("")
  const [error, setError]   = useState<string | null>(null)

  const handleStatusChange = async (status: string) => {
    setError(null)
    const res = await fetch("/api/risk-intelligence/findings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: finding.id, status, note: note.trim() || undefined }),
    })
    if (!res.ok) {
      const data = await res.json() as { error: string }
      setError(data.error)
      return
    }
    startTransition(() => router.refresh())
  }

  const domainLabel   = DOMAIN_LABELS[finding.domain as RiskDomain] ?? finding.domain
  const allowedNext   = ALLOWED_NEXT[finding.status] ?? []
  const isCritical    = finding.severity === "CRITICAL"
  const daysSince     = Math.floor((Date.now() - new Date(finding.firstDetectedAt).getTime()) / 86400000)

  return (
    <div className="py-6 max-w-3xl space-y-6">
      <div className="flex items-center gap-2">
        <Link href="/risk-intelligence/register" className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1">
          <ChevronLeft className="w-4 h-4" /> Risk Register
        </Link>
      </div>

      {/* Header */}
      <div>
        <div className="flex items-center gap-2 flex-wrap mb-2">
          <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${SEV_COLORS[finding.severity] ?? SEV_COLORS.LOW}`}>
            {finding.severity}
          </span>
          <span className="text-xs text-gray-500">{domainLabel}</span>
          <span className="text-xs text-gray-400">{finding.status.replace("_", " ")}</span>
          {finding.status === "STALE" && (
            <span className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
              STALE — not detected in latest run. Not the same as resolved.
            </span>
          )}
        </div>
        <h1 className="text-xl font-bold text-gray-900 leading-snug">{finding.title}</h1>
        <div className="flex items-center gap-4 mt-2 text-xs text-gray-500">
          <span>First detected {daysSince}d ago ({new Date(finding.firstDetectedAt).toLocaleDateString()})</span>
          <span>Last confirmed {new Date(finding.lastReaffirmedAt).toLocaleDateString()}</span>
          <span>{finding.dataPointCount} data points · {Math.round(finding.confidenceScore * 100)}% confidence</span>
          <span>Formula v{finding.formulaVersion}</span>
        </div>
      </div>

      {/* Description */}
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Finding Description</h2>
        <p className="text-sm text-gray-800 leading-relaxed">{finding.description}</p>
      </div>

      {/* Regulatory ref */}
      {finding.regulatoryRef && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-1">
            <Info className="w-4 h-4 text-blue-600" />
            <span className="text-xs font-semibold text-blue-700">Regulatory Reference — {finding.regulatoryRef}</span>
          </div>
          <p className="text-xs text-blue-700 leading-relaxed">{finding.regulatoryNote}</p>
        </div>
      )}

      {/* Raw signals */}
      <div className="bg-gray-50 border border-gray-200 rounded-xl p-4">
        <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Statistical Signals</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {Object.entries(finding.rawSignals).map(([k, v]) => (
            <div key={k} className="bg-white border border-gray-200 rounded px-3 py-2">
              <p className="text-xs text-gray-500">{k.replace(/([A-Z])/g, " $1").trim()}</p>
              <p className="text-sm font-medium text-gray-900">{String(v)}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Evidence chain */}
      {finding.evidence.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Evidence Chain ({finding.evidence.length} items)</h2>
          <div className="space-y-1">
            {finding.evidence.map(e => (
              <div key={e.id} className="flex items-center gap-3 text-xs text-gray-700 bg-gray-50 rounded px-3 py-2">
                <span className="font-medium text-gray-500">{e.entityType}</span>
                <span className="font-mono text-gray-600">{e.entityId.slice(0, 8)}…</span>
                {e.relevanceNote && <span className="text-gray-400">· {e.relevanceNote}</span>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Preventative Actions — with intervention history, assignment links, monitoring */}
      {finding.actions.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
            Preventative Actions ({finding.actions.length})
          </h2>
          <div className="space-y-3">
            {finding.actions.map(a => {
              const statusLabel = ACTION_STATUS_LABELS[a.status as keyof typeof ACTION_STATUS_LABELS] ?? a.status
              const isActive    = ["AWAITING_AUTH", "APPROVED", "IN_PROGRESS"].includes(a.status)
              const isCompleted = a.status === "COMPLETED"
              const isDismissed = ["DISMISSED", "REJECTED", "DEFERRED"].includes(a.status)
              const effStatus   = a.effectivenessRecord?.monitoringStatus
              const effLabel    = effStatus ? (EFFECTIVENESS_STATUS_LABELS[effStatus as keyof typeof EFFECTIVENESS_STATUS_LABELS] ?? effStatus) : null
              const effColor    = {
                IMPROVEMENT_OBSERVED:      "text-emerald-600",
                RECURRENCE_DETECTED:       "text-red-600",
                NO_MEANINGFUL_IMPROVEMENT: "text-orange-600",
                UNDER_MONITORING:          "text-indigo-600",
                AWAITING_VERIFICATION:     "text-amber-600",
              }[effStatus ?? ""] ?? "text-gray-500"

              return (
                <div key={a.id} className={`border rounded-lg p-3 ${isDismissed ? "opacity-60 bg-gray-50" : "bg-white border-gray-200"}`}>
                  {/* Title + status */}
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900">{a.title}</p>
                    </div>
                    <span className={`text-xs font-medium flex-shrink-0 ${
                      isActive    ? "text-indigo-600" :
                      isCompleted ? "text-emerald-600" :
                      isDismissed ? "text-gray-400" :
                      "text-gray-600"
                    }`}>
                      {statusLabel}
                    </span>
                  </div>

                  {/* Meta row */}
                  <div className="flex items-center gap-3 text-xs text-gray-400 flex-wrap mb-2">
                    {a.source === "AI" && <span className="bg-purple-50 text-purple-700 px-1.5 py-0.5 rounded">AI</span>}
                    <span className="font-medium text-gray-500">{a.priority}</span>
                    {a.authorizedAt && <span>Authorized {new Date(a.authorizedAt).toLocaleDateString()}</span>}
                    {a.dueDate && <span>Due {new Date(a.dueDate).toLocaleDateString()}</span>}
                    {a.completedAt && <span>Completed {new Date(a.completedAt).toLocaleDateString()}</span>}
                  </div>

                  {/* Linked Assignment */}
                  {a.assignment && (
                    <div className="bg-indigo-50 border border-indigo-100 rounded px-3 py-2 mb-2">
                      <p className="text-xs font-semibold text-indigo-700 mb-1 flex items-center gap-1">
                        <ExternalLink className="w-3 h-3" />Assignment
                      </p>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-indigo-800">{a.assignment.title}</span>
                        <span className="text-xs text-indigo-600 font-medium">{a.assignment.status.replace("_", " ")}</span>
                      </div>
                      {a.assignment.assignee && (
                        <p className="text-xs text-indigo-500 mt-0.5">→ {a.assignment.assignee.name}</p>
                      )}
                    </div>
                  )}

                  {/* Effectiveness monitoring */}
                  {a.effectivenessRecord && effStatus !== "NOT_YET_IMPLEMENTED" && (
                    <div className="bg-gray-50 border border-gray-200 rounded px-3 py-2 mb-2">
                      <p className="text-xs font-semibold text-gray-500 mb-1">Effectiveness Monitoring</p>
                      <p className={`text-xs font-medium ${effColor}`}>{effLabel}</p>
                      {a.effectivenessRecord.observedImprovement && (
                        <p className="text-xs text-gray-600 mt-1">{a.effectivenessRecord.observedImprovement}</p>
                      )}
                      {a.effectivenessRecord.recurrenceNote && (
                        <div className="flex items-start gap-1 mt-1">
                          <RotateCcw className="w-3 h-3 text-red-500 mt-0.5 flex-shrink-0" />
                          <p className="text-xs text-red-600">{a.effectivenessRecord.recurrenceNote}</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Dismissal reason */}
                  {a.dismissalReason && (
                    <p className="text-xs text-gray-400 italic">{a.dismissalReason}</p>
                  )}

                  {/* Link to actions management */}
                  <Link
                    href="/risk-intelligence/actions"
                    className="text-xs text-indigo-500 hover:text-indigo-700 mt-1 inline-block"
                  >
                    View in Actions →
                  </Link>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Status management */}
      {isManagerOrAbove && allowedNext.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Management Review</h2>

          {isCritical && (
            <div className="flex items-start gap-2 mb-3 bg-red-50 border border-red-200 rounded p-3">
              <AlertTriangle className="w-4 h-4 text-red-600 mt-0.5 flex-shrink-0" />
              <p className="text-xs text-red-800">
                <strong>Critical finding:</strong> This finding cannot be automatically closed. Resolution requires documented evidence
                that the risk has been verified as resolved. A note is required.
              </p>
            </div>
          )}

          <div className="space-y-3">
            <textarea
              value={note} onChange={e => setNote(e.target.value)}
              placeholder={isCritical ? "Resolution note required for CRITICAL findings…" : "Optional note…"}
              className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-300"
              rows={3}
            />
            {error && <p className="text-xs text-red-600">{error}</p>}
            <div className="flex gap-2 flex-wrap">
              {allowedNext.map(s => (
                <button key={s} onClick={() => handleStatusChange(s)} disabled={pending}
                  className={`text-xs px-3 py-1.5 rounded border font-medium transition-colors disabled:opacity-60 ${
                    s === "RESOLVED"      ? "bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200" :
                    s === "FALSE_POSITIVE" ? "bg-gray-50 hover:bg-gray-100 text-gray-600 border-gray-200" :
                    s === "ACKNOWLEDGED"  ? "bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200" :
                    s === "IN_REMEDIATION" ? "bg-purple-50 hover:bg-purple-100 text-purple-700 border-purple-200" :
                    "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200"
                  }`}>
                  → {s.replace("_", " ")}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* History */}
      {finding.historyEvents.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Status History</h2>
          <div className="space-y-2">
            {finding.historyEvents.map(h => (
              <div key={h.id} className="flex items-start gap-3 text-xs">
                <span className="text-gray-400 w-32 flex-shrink-0">{new Date(h.createdAt).toLocaleDateString()}</span>
                <div className="flex-1">
                  <span className="font-medium text-gray-700">{h.fromStatus} → {h.toStatus}</span>
                  {h.actorName && <span className="text-gray-500 ml-2">by {h.actorName}</span>}
                  <span className="text-gray-400 ml-1">({h.actorType})</span>
                  {h.note && <p className="text-gray-600 mt-0.5">{h.note}</p>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
