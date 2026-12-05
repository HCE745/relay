"use client"

import { useState, useMemo } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  CheckCircle2, Clock, XCircle, Circle, AlertTriangle,
  ShieldAlert, Eye, RotateCcw, ChevronRight, Plus,
  Loader2, ExternalLink, User, Calendar, Flag
} from "lucide-react"
import { DOMAIN_LABELS } from "@/lib/risk-intelligence/types"
import type { RiskDomain } from "@/lib/risk-intelligence/types"

// ── Types ────────────────────────────────────────────────────────────────────

type EffRecord = {
  id: string
  monitoringStatus: string
  monitoringPeriodEndsAt: string | null
  implementationDate: string | null
  observedImprovement: string | null
  recurrenceNote: string | null
}

type Action = {
  id: string
  title: string
  description: string | null
  status: string
  priority: string
  source: string
  dueDate: string | null
  completedAt: string | null
  authorizedAt: string | null
  createdAt: string
  assigneeUserId: string | null
  assignmentId: string | null
  dismissalReason: string | null
  investigationRequested: boolean
  investigationNote: string | null
  successCriteria: string | null
  monitoringPeriodDays: number | null
  aiRecommendation: Record<string, unknown> | null
  finding: {
    id: string
    title: string
    severity: string
    domain: string
    status: string
  }
  effectivenessRecord: EffRecord | null
}

type User = { id: string; name: string; role: string }

interface TabCounts {
  awaitingAuth: number
  proposed: number
  active: number
  overdue: number
  awaitingVerification: number
  monitoring: number
  completed: number
  dismissed: number
}

interface Props {
  actions: Action[]
  users: User[]
  isManager: boolean
  tabCounts: TabCounts
}

// ── Constants ─────────────────────────────────────────────────────────────────

const STATUS_STYLE: Record<string, { label: string; cls: string; icon: React.ElementType }> = {
  PROPOSED:      { label: "Proposed",           cls: "text-gray-500",   icon: Circle },
  AWAITING_AUTH: { label: "Awaiting Auth",       cls: "text-amber-600",  icon: ShieldAlert },
  APPROVED:      { label: "Approved",            cls: "text-blue-600",   icon: Clock },
  IN_PROGRESS:   { label: "In Progress",         cls: "text-indigo-600", icon: Clock },
  COMPLETED:     { label: "Completed",           cls: "text-emerald-600",icon: CheckCircle2 },
  DEFERRED:      { label: "Deferred",            cls: "text-yellow-600", icon: Clock },
  REJECTED:      { label: "Rejected",            cls: "text-red-600",    icon: XCircle },
  DISMISSED:     { label: "Dismissed",           cls: "text-gray-400",   icon: XCircle },
}

const PRIORITY_STYLE: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-700",
  HIGH:     "bg-orange-100 text-orange-700",
  MEDIUM:   "bg-yellow-100 text-yellow-700",
  LOW:      "bg-gray-100 text-gray-600",
}

const SEVERITY_DOT: Record<string, string> = {
  CRITICAL: "bg-red-500",
  HIGH:     "bg-orange-400",
  MEDIUM:   "bg-yellow-400",
  LOW:      "bg-gray-300",
  INFO:     "bg-blue-300",
}

const EFF_STYLE: Record<string, string> = {
  NOT_YET_IMPLEMENTED:       "text-gray-500",
  IMPLEMENTATION_COMPLETED:  "text-blue-600",
  AWAITING_VERIFICATION:     "text-amber-600",
  UNDER_MONITORING:          "text-indigo-600",
  IMPROVEMENT_OBSERVED:      "text-emerald-600",
  NO_MEANINGFUL_IMPROVEMENT: "text-orange-600",
  RECURRENCE_DETECTED:       "text-red-600",
  INSUFFICIENT_EVIDENCE:     "text-gray-500",
}

// ── Tabs ──────────────────────────────────────────────────────────────────────

type Tab =
  | "awaiting_auth"
  | "proposed"
  | "active"
  | "overdue"
  | "awaiting_verification"
  | "monitoring"
  | "completed"
  | "dismissed"

const TAB_DEFS: { key: Tab; label: string; countKey: keyof TabCounts }[] = [
  { key: "awaiting_auth",       label: "Awaiting Auth",       countKey: "awaitingAuth" },
  { key: "proposed",            label: "Proposed",            countKey: "proposed" },
  { key: "active",              label: "Active",              countKey: "active" },
  { key: "overdue",             label: "Overdue",             countKey: "overdue" },
  { key: "awaiting_verification", label: "Verification",       countKey: "awaitingVerification" },
  { key: "monitoring",          label: "Monitoring",          countKey: "monitoring" },
  { key: "completed",           label: "Completed",           countKey: "completed" },
  { key: "dismissed",           label: "Dismissed",           countKey: "dismissed" },
]

function matchesTab(a: Action, tab: Tab, now: Date): boolean {
  const isOverdue = a.dueDate && new Date(a.dueDate) < now && !["COMPLETED", "DISMISSED", "REJECTED"].includes(a.status)
  switch (tab) {
    case "awaiting_auth":       return a.status === "AWAITING_AUTH"
    case "proposed":            return a.status === "PROPOSED"
    case "active":              return ["APPROVED", "IN_PROGRESS"].includes(a.status) && !isOverdue
    case "overdue":             return !!isOverdue
    case "awaiting_verification":
      return a.effectivenessRecord?.monitoringStatus === "AWAITING_VERIFICATION"
    case "monitoring":
      return ["UNDER_MONITORING", "IMPLEMENTATION_COMPLETED"].includes(
        a.effectivenessRecord?.monitoringStatus ?? ""
      )
    case "completed":           return a.status === "COMPLETED"
    case "dismissed":           return ["DISMISSED", "REJECTED", "DEFERRED"].includes(a.status)
    default:                    return false
  }
}

// ── Main component ────────────────────────────────────────────────────────────

export function ActionsClient({ actions, users, isManager, tabCounts }: Props) {
  const router = useRouter()
  const [tab, setTab]           = useState<Tab>(tabCounts.awaitingAuth > 0 ? "awaiting_auth" : "active")
  const [search, setSearch]     = useState("")
  const [expanded, setExpanded] = useState<string | null>(null)
  const [loading, setLoading]   = useState<string | null>(null)   // action id being operated on
  const [modalAction, setModalAction] = useState<Action | null>(null)
  const [modalMode, setModalMode]     = useState<"authorize" | "dismiss" | "reject" | "assign" | null>(null)
  const now = new Date()

  // Filter actions for current tab
  const tabActions = useMemo(() => {
    const base = actions.filter(a => matchesTab(a, tab, now))
    if (!search.trim()) return base
    const q = search.toLowerCase()
    return base.filter(a =>
      a.title.toLowerCase().includes(q) ||
      a.finding.title.toLowerCase().includes(q) ||
      a.description?.toLowerCase().includes(q)
    )
  }, [actions, tab, search, now])

  // ── PATCH helper ──────────────────────────────────────────────────────────

  async function patchAction(actionId: string, body: Record<string, unknown>) {
    setLoading(actionId)
    try {
      const res = await fetch(`/api/risk-intelligence/actions/${actionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        alert(j.error ?? "Request failed")
        return false
      }
      router.refresh()
      return true
    } finally {
      setLoading(null)
    }
  }

  // ── Render action row ─────────────────────────────────────────────────────

  function renderAction(a: Action) {
    const info      = STATUS_STYLE[a.status] ?? STATUS_STYLE.PROPOSED
    const Icon      = info.icon
    const isOver    = a.dueDate && new Date(a.dueDate) < now && !["COMPLETED", "DISMISSED", "REJECTED"].includes(a.status)
    const isExpanded = expanded === a.id
    const isLoading = loading === a.id

    return (
      <div key={a.id} className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        {/* Row header */}
        <button
          className="w-full text-left px-4 py-3 hover:bg-gray-50 transition-colors"
          onClick={() => setExpanded(isExpanded ? null : a.id)}
        >
          <div className="flex items-start gap-3">
            {/* Priority indicator */}
            <span className={`mt-0.5 inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold flex-shrink-0 ${PRIORITY_STYLE[a.priority] ?? PRIORITY_STYLE.MEDIUM}`}>
              {a.priority[0]}
            </span>

            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-medium text-gray-900 leading-snug">{a.title}</p>
                <ChevronRight className={`w-4 h-4 text-gray-400 flex-shrink-0 mt-0.5 transition-transform ${isExpanded ? "rotate-90" : ""}`} />
              </div>

              <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                {/* Status */}
                <span className={`text-xs font-medium flex items-center gap-1 ${info.cls}`}>
                  <Icon className="w-3 h-3" />{info.label}
                </span>

                {/* Source badge */}
                {a.source === "AI" && (
                  <span className="text-xs bg-purple-50 text-purple-700 px-1.5 py-0.5 rounded">AI</span>
                )}

                {/* Due date */}
                {a.dueDate && (
                  <span className={`text-xs flex items-center gap-1 ${isOver ? "text-red-600 font-medium" : "text-gray-400"}`}>
                    <Calendar className="w-3 h-3" />
                    {isOver ? "Overdue · " : "Due "}
                    {new Date(a.dueDate).toLocaleDateString()}
                  </span>
                )}

                {/* Finding link */}
                <span className="text-xs text-gray-400 flex items-center gap-1">
                  <span className={`w-1.5 h-1.5 rounded-full inline-block ${SEVERITY_DOT[a.finding.severity] ?? "bg-gray-300"}`} />
                  {DOMAIN_LABELS[a.finding.domain as RiskDomain] ?? a.finding.domain}
                </span>

                {/* Investigation flag */}
                {a.investigationRequested && (
                  <span className="text-xs text-amber-600 flex items-center gap-1">
                    <Flag className="w-3 h-3" />Investigation requested
                  </span>
                )}

                {/* Effectiveness status */}
                {a.effectivenessRecord && (
                  <span className={`text-xs ${EFF_STYLE[a.effectivenessRecord.monitoringStatus] ?? "text-gray-400"}`}>
                    {a.effectivenessRecord.monitoringStatus.replace(/_/g, " ").toLowerCase().replace(/^./, s => s.toUpperCase())}
                  </span>
                )}
              </div>
            </div>
          </div>
        </button>

        {/* Expanded detail panel */}
        {isExpanded && (
          <div className="border-t border-gray-100 px-4 py-4 bg-gray-50 space-y-4">
            {/* Description */}
            {a.description && (
              <p className="text-sm text-gray-700">{a.description}</p>
            )}

            {/* AI rationale */}
            {a.aiRecommendation && typeof a.aiRecommendation === "object" && Boolean((a.aiRecommendation as Record<string, unknown>).rationale) && (
              <div className="bg-purple-50 border border-purple-100 rounded-lg p-3">
                <p className="text-xs font-semibold text-purple-700 mb-1">AI Recommendation</p>
                <p className="text-xs text-purple-800">{String((a.aiRecommendation as Record<string, unknown>).rationale)}</p>
                {"confidence" in (a.aiRecommendation as object) && (
                  <p className="text-xs text-purple-500 mt-1">
                    Confidence: {Math.round(Number((a.aiRecommendation as Record<string, unknown>).confidence) * 100)}%
                  </p>
                )}
              </div>
            )}

            {/* Investigation note */}
            {a.investigationNote && (
              <div className="bg-amber-50 border border-amber-100 rounded-lg p-3">
                <p className="text-xs font-semibold text-amber-700 mb-1">Investigation Note</p>
                <p className="text-xs text-amber-800">{a.investigationNote}</p>
              </div>
            )}

            {/* Success criteria */}
            {a.successCriteria && (
              <div>
                <p className="text-xs font-semibold text-gray-500 mb-1">Success Criteria</p>
                <p className="text-xs text-gray-700">{a.successCriteria}</p>
              </div>
            )}

            {/* Effectiveness record */}
            {a.effectivenessRecord && (
              <div className="bg-white border border-gray-200 rounded-lg p-3 space-y-1">
                <p className="text-xs font-semibold text-gray-600">Effectiveness Monitoring</p>
                <p className={`text-xs font-medium ${EFF_STYLE[a.effectivenessRecord.monitoringStatus]}`}>
                  {a.effectivenessRecord.monitoringStatus.replace(/_/g, " ")}
                </p>
                {a.effectivenessRecord.observedImprovement && (
                  <p className="text-xs text-gray-600">{a.effectivenessRecord.observedImprovement}</p>
                )}
                {a.effectivenessRecord.recurrenceNote && (
                  <p className="text-xs text-red-600">{a.effectivenessRecord.recurrenceNote}</p>
                )}
              </div>
            )}

            {/* Dismissal reason */}
            {a.dismissalReason && (
              <div className="bg-gray-100 rounded-lg p-3">
                <p className="text-xs font-semibold text-gray-500 mb-1">Dismissal Reason</p>
                <p className="text-xs text-gray-600">{a.dismissalReason}</p>
              </div>
            )}

            {/* Finding reference */}
            <div className="flex items-center gap-2">
              <Link
                href={`/risk-intelligence/register/${a.finding.id}`}
                className="text-xs text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" />
                View finding: {a.finding.title.slice(0, 70)}{a.finding.title.length > 70 ? "…" : ""}
              </Link>
            </div>

            {/* Action buttons */}
            {isManager && (
              <div className="flex items-center gap-2 flex-wrap pt-1">
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-gray-400" />
                ) : (
                  <>
                    {a.status === "PROPOSED" && (
                      <button
                        className="text-xs bg-amber-600 text-white px-3 py-1.5 rounded-lg hover:bg-amber-700"
                        onClick={() => patchAction(a.id, { op: "submit_for_auth" })}
                      >
                        Submit for Authorization
                      </button>
                    )}
                    {["PROPOSED", "AWAITING_AUTH"].includes(a.status) && (
                      <>
                        <button
                          className="text-xs bg-blue-600 text-white px-3 py-1.5 rounded-lg hover:bg-blue-700"
                          onClick={() => { setModalAction(a); setModalMode("authorize") }}
                        >
                          Authorize
                        </button>
                        <button
                          className="text-xs bg-white border border-gray-200 text-gray-600 px-3 py-1.5 rounded-lg hover:bg-gray-50"
                          onClick={() => { setModalAction(a); setModalMode("reject") }}
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {["APPROVED"].includes(a.status) && (
                      <button
                        className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-lg hover:bg-indigo-700"
                        onClick={() => { setModalAction(a); setModalMode("assign") }}
                      >
                        Create Assignment
                      </button>
                    )}
                    {!["COMPLETED", "DISMISSED", "REJECTED"].includes(a.status) && (
                      <button
                        className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1.5"
                        onClick={() => { setModalAction(a); setModalMode("dismiss") }}
                      >
                        Dismiss
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="py-6 space-y-5">
      {/* Page header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-gray-900">Preventative Actions</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Track interventions from creation through authorization, execution, and effectiveness monitoring.
          </p>
        </div>
        {isManager && (
          <Link
            href="/risk-intelligence/register"
            className="inline-flex items-center gap-1.5 text-sm bg-indigo-600 text-white px-3 py-1.5 rounded-lg hover:bg-indigo-700 flex-shrink-0"
          >
            <Plus className="w-4 h-4" />New Action
          </Link>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto pb-1 -mx-1 px-1">
        {TAB_DEFS.map(t => {
          const count = tabCounts[t.countKey]
          const isActive = tab === t.key
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex-shrink-0 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors ${
                isActive
                  ? "bg-indigo-600 text-white"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {t.label}
              {count > 0 && (
                <span className={`ml-1.5 text-xs font-semibold ${
                  isActive ? "text-indigo-200" : (
                    t.key === "awaiting_auth" || t.key === "overdue" ? "text-red-600" : "text-gray-400"
                  )
                }`}>
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Search */}
      <input
        type="text"
        placeholder="Search actions…"
        value={search}
        onChange={e => setSearch(e.target.value)}
        className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
      />

      {/* Actions list */}
      {tabActions.length === 0 ? (
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-10 text-center">
          <p className="text-sm text-gray-500">
            {search ? "No actions match your search." : "No actions in this category."}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {tabActions.map(renderAction)}
        </div>
      )}

      {/* Modals */}
      {modalAction && modalMode && (
        <ActionModal
          action={modalAction}
          mode={modalMode}
          users={users}
          onClose={() => { setModalAction(null); setModalMode(null) }}
          onSubmit={async (body) => {
            const ok = await patchAction(modalAction.id, body)
            if (ok) { setModalAction(null); setModalMode(null) }
          }}
          onAssign={async (assigneeId, opts) => {
            setLoading(modalAction.id)
            try {
              const res = await fetch(`/api/risk-intelligence/actions/${modalAction.id}/assignment`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ mode: "create", assigneeId, ...opts }),
              })
              if (!res.ok) {
                const j = await res.json().catch(() => ({}))
                alert(j.error ?? "Failed to create assignment")
                return
              }
              router.refresh()
              setModalAction(null); setModalMode(null)
            } finally {
              setLoading(null)
            }
          }}
        />
      )}
    </div>
  )
}

// ── Modal ─────────────────────────────────────────────────────────────────────

interface ModalProps {
  action: Action
  mode: "authorize" | "dismiss" | "reject" | "assign"
  users: User[]
  onClose: () => void
  onSubmit: (body: Record<string, unknown>) => Promise<void>
  onAssign: (assigneeId: string, opts: Record<string, unknown>) => Promise<void>
}

function ActionModal({ action, mode, users, onClose, onSubmit, onAssign }: ModalProps) {
  const [note, setNote]           = useState("")
  const [reason, setReason]       = useState("")
  const [assigneeId, setAssigneeId] = useState(action.assigneeUserId ?? "")
  const [dueDate, setDueDate]     = useState(action.dueDate ? action.dueDate.slice(0, 10) : "")
  const [submitting, setSubmitting] = useState(false)

  const title = {
    authorize: "Authorize Action",
    dismiss:   "Dismiss Action",
    reject:    "Reject Action",
    assign:    "Create Assignment",
  }[mode]

  async function handleSubmit() {
    setSubmitting(true)
    try {
      if (mode === "authorize") {
        await onSubmit({
          op: "authorize",
          authorizationNote: note || undefined,
          assigneeUserId: assigneeId || undefined,
          dueDate: dueDate || undefined,
        })
      } else if (mode === "dismiss") {
        if (!reason.trim()) { alert("Please provide a dismissal reason."); return }
        await onSubmit({ op: "dismiss", dismissalReason: reason })
      } else if (mode === "reject") {
        await onSubmit({ op: "reject", authorizationNote: note || undefined })
      } else if (mode === "assign") {
        if (!assigneeId) { alert("Please select an assignee."); return }
        await onAssign(assigneeId, { dueDate: dueDate || undefined })
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md mx-4 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
        </div>

        <p className="text-sm text-gray-600 font-medium">{action.title}</p>

        {(mode === "authorize" || mode === "assign") && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Assign to</label>
            <select
              value={assigneeId}
              onChange={e => setAssigneeId(e.target.value)}
              className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">— select user —</option>
              {users.map(u => (
                <option key={u.id} value={u.id}>{u.name} ({u.role.toLowerCase()})</option>
              ))}
            </select>
          </div>
        )}

        {(mode === "authorize" || mode === "assign") && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Due date</label>
            <input
              type="date"
              value={dueDate}
              onChange={e => setDueDate(e.target.value)}
              className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        )}

        {mode === "authorize" && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">Authorization note (optional)</label>
            <textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={3}
              placeholder="Notes on why this action was authorized…"
              className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
          </div>
        )}

        {(mode === "dismiss" || mode === "reject") && (
          <div>
            <label className="block text-xs font-semibold text-gray-500 mb-1">
              {mode === "dismiss" ? "Dismissal reason (required)" : "Rejection note (optional)"}
            </label>
            <textarea
              value={mode === "dismiss" ? reason : note}
              onChange={e => mode === "dismiss" ? setReason(e.target.value) : setNote(e.target.value)}
              rows={3}
              placeholder={mode === "dismiss"
                ? "Document why this action was dismissed…"
                : "Notes on the rejection decision…"
              }
              className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            onClick={onClose}
            className="text-sm text-gray-600 px-4 py-2 rounded-lg border border-gray-200 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className={`text-sm text-white px-4 py-2 rounded-lg flex items-center gap-2 disabled:opacity-60 ${
              mode === "dismiss" || mode === "reject"
                ? "bg-red-600 hover:bg-red-700"
                : "bg-indigo-600 hover:bg-indigo-700"
            }`}
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {title}
          </button>
        </div>
      </div>
    </div>
  )
}
