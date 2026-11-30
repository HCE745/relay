"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { cn } from "@/lib/utils"
import {
  Clock, CheckCircle2, AlertTriangle, ClipboardCheck, XCircle,
  ExternalLink, MessageSquare, Send, Lock, CheckSquare, Square,
  ThumbsUp, ThumbsDown, Bell, Users,
} from "lucide-react"

type Status   = "pending" | "acknowledged" | "in_progress" | "completed" | "cancelled"
type Priority = "low" | "medium" | "high" | "critical"

interface User    { id: string; name: string; role?: string }
interface Comment { id: string; content: string; photoUrl?: string | null; createdAt: Date | string; author: User }
interface StatusEntry { id: string; fromStatus?: string | null; toStatus: string; note?: string | null; createdAt: Date | string; changedBy: User }
interface Subtask {
  id: string; title: string; sortOrder: number
  completedAt?: Date | string | null
  completedBy?: { id: string; name: string } | null
}
interface Participant { id: string; userId: string; role: string; user?: User }

interface Assignment {
  id: string; title: string; description?: string | null; status: Status; priority: Priority
  notes?: string | null
  startDate?:   Date | null
  dueDate?:     Date | null
  completedAt?: Date | null
  createdAt:    Date | string
  acknowledgedAt?:         Date | null
  approvalRequired?:       boolean
  approvedAt?:             Date | null
  requiresCompletionNote?: boolean
  requiresCompletionPhoto?: boolean
  assignee:   User
  assignedBy: User
  linkedIssue?:  { id: string; title: string; status: string } | null
  linkedAsset?:  { id: string; name: string } | null
  linkedVendor?: { id: string; name: string } | null
  linkedSop?:    { id: string; title: string } | null
  comments:      Comment[]
  statusHistory: StatusEntry[]
  subtasks?:     Subtask[]
  participants?: Participant[]
}

const PRIORITY_COLOR: Record<string, string> = {
  critical: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  high:     "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
  medium:   "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  low:      "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
}

const STATUS_TRANSITIONS: Record<Status, Status[]> = {
  pending:      ["in_progress", "cancelled"],
  acknowledged: ["in_progress", "cancelled"],
  in_progress:  ["completed", "cancelled"],
  completed:    [],
  cancelled:    [],
}

const STATUS_ICON: Record<Status, React.ElementType> = {
  pending:      Clock,
  acknowledged: ClipboardCheck,
  in_progress:  AlertTriangle,
  completed:    CheckCircle2,
  cancelled:    XCircle,
}

const STATUS_COLOR: Record<Status, string> = {
  pending:      "text-gray-500",
  acknowledged: "text-blue-600 dark:text-blue-400",
  in_progress:  "text-yellow-600 dark:text-yellow-400",
  completed:    "text-green-600 dark:text-green-400",
  cancelled:    "text-gray-400",
}

function formatTs(d: Date | string) { return new Date(d).toLocaleString() }

function LockedFeature({ feature, plan }: { feature: string; plan: string }) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-5 flex items-center gap-3 text-sm text-gray-500">
      <Lock className="w-4 h-4 flex-shrink-0" />
      <span>{feature} requires the <Link href="/settings/billing" className="text-blue-600 hover:underline">{plan} plan</Link>.</span>
    </div>
  )
}

export function AssignmentDetailClient({
  assignment: initial,
  userId,
  isAssignee,
  isManager,
  wcComments = true,
  wcHistory  = true,
}: {
  assignment: Assignment
  userId:     string
  isAssignee: boolean
  isManager:  boolean
  wcComments?: boolean
  wcHistory?:  boolean
}) {
  const router = useRouter()
  const [assignment, setAssignment]     = useState(initial)
  const [subtasks, setSubtasks]         = useState<Subtask[]>(initial.subtasks ?? [])
  const [comment, setComment]           = useState("")
  const [posting, setPosting]           = useState(false)
  const [transitioning, setTransitioning] = useState(false)
  const [approving, setApproving]       = useState(false)
  const [acknowledging, setAcknowledging] = useState(false)
  const [approvalNote, setApprovalNote] = useState("")
  const [showApproveModal, setShowApproveModal] = useState(false)
  const [completionNote, setCompletionNote] = useState("")

  const StatusIcon    = STATUS_ICON[assignment.status]
  const transitions   = STATUS_TRANSITIONS[assignment.status]
  const canTransition = isAssignee || isManager
  const isOverdue     = !!(assignment.dueDate && new Date(assignment.dueDate) < new Date() && assignment.status !== "completed")
  const subtaskDone   = subtasks.filter(s => s.completedAt).length
  const subtaskTotal  = subtasks.length
  const allSubtasksDone = subtaskTotal === 0 || subtaskDone === subtaskTotal

  async function changeStatus(toStatus: Status) {
    if (transitioning) return

    // Enforce completion requirements before marking complete
    if (toStatus === "completed") {
      if (assignment.requiresCompletionNote && !completionNote.trim()) {
        alert("A completion note is required before marking this assignment complete.")
        return
      }
      if (!allSubtasksDone) {
        const confirmed = window.confirm(`${subtaskDone}/${subtaskTotal} subtasks are done. Mark complete anyway?`)
        if (!confirmed) return
      }
    }

    setTransitioning(true)
    try {
      const res = await fetch(`/api/assignments/${assignment.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status:     toStatus,
          statusNote: toStatus === "completed" ? completionNote || undefined : undefined,
          notes:      toStatus === "completed" && completionNote ? completionNote : undefined,
        }),
      })
      if (res.ok) {
        const { assignment: updated } = await res.json() as { assignment: Assignment }
        setAssignment(p => ({ ...p, ...updated }))
        router.refresh()
      }
    } finally {
      setTransitioning(false)
    }
  }

  async function acknowledge() {
    if (acknowledging) return
    setAcknowledging(true)
    try {
      const res = await fetch(`/api/assignments/${assignment.id}/acknowledge`, { method: "POST" })
      if (res.ok) {
        setAssignment(p => ({ ...p, acknowledgedAt: new Date(), status: p.status === "pending" ? "acknowledged" : p.status }))
        router.refresh()
      }
    } finally {
      setAcknowledging(false)
    }
  }

  async function submitApproval(reject: boolean) {
    if (approving) return
    setApproving(true)
    try {
      const res = await fetch(`/api/assignments/${assignment.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reject, note: approvalNote || undefined }),
      })
      if (res.ok) {
        const { assignment: updated } = await res.json() as { assignment: Assignment }
        setAssignment(p => ({ ...p, ...updated }))
        setShowApproveModal(false)
        setApprovalNote("")
        router.refresh()
      }
    } finally {
      setApproving(false)
    }
  }

  async function toggleSubtask(s: Subtask) {
    const completed = !s.completedAt
    const res = await fetch(`/api/assignments/${assignment.id}/subtasks/${s.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ completed }),
    })
    if (res.ok) {
      const { subtask: updated } = await res.json() as { subtask: Subtask }
      setSubtasks(prev => prev.map(t => t.id === s.id ? updated : t))
    }
  }

  async function postComment(e: React.FormEvent) {
    e.preventDefault()
    if (!comment.trim() || posting) return
    setPosting(true)
    try {
      const res = await fetch(`/api/assignments/${assignment.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: comment }),
      })
      if (res.ok) {
        const { comment: c } = await res.json() as { comment: Comment }
        setAssignment(p => ({ ...p, comments: [...p.comments, c] }))
        setComment("")
      }
    } finally {
      setPosting(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header card */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-6">
        <div className="flex items-start gap-3 mb-4">
          <StatusIcon className={cn("w-6 h-6 mt-0.5 flex-shrink-0", STATUS_COLOR[assignment.status])} />
          <div className="flex-1">
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">{assignment.title}</h1>
            {assignment.description && (
              <p className="mt-1 text-gray-600 dark:text-gray-400 text-sm">{assignment.description}</p>
            )}
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            {isOverdue && (
              <span className="px-2 py-1 rounded-full text-xs font-medium bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
                Overdue
              </span>
            )}
            <span className={cn("px-2 py-1 rounded-full text-xs font-medium", PRIORITY_COLOR[assignment.priority])}>
              {assignment.priority}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div className="text-gray-500">Assigned to</div>
          <div className="text-gray-900 dark:text-white font-medium">{assignment.assignee.name}</div>

          <div className="text-gray-500">Assigned by</div>
          <div className="text-gray-900 dark:text-white">{assignment.assignedBy.name}</div>

          <div className="text-gray-500">Status</div>
          <div className={cn("font-medium capitalize", STATUS_COLOR[assignment.status])}>
            {assignment.status.replace("_", " ")}
            {assignment.acknowledgedAt && (
              <span className="ml-1.5 text-xs text-gray-400">(acknowledged)</span>
            )}
          </div>

          {assignment.startDate && (
            <>
              <div className="text-gray-500">Starts</div>
              <div className="text-gray-900 dark:text-white">{new Date(assignment.startDate).toLocaleString()}</div>
            </>
          )}

          {assignment.dueDate && (
            <>
              <div className="text-gray-500">Due</div>
              <div className={cn("font-medium", isOverdue ? "text-red-500" : "text-gray-900 dark:text-white")}>
                {new Date(assignment.dueDate).toLocaleString()}
              </div>
            </>
          )}

          {assignment.completedAt && (
            <>
              <div className="text-gray-500">Completed</div>
              <div className="text-green-600 dark:text-green-400 font-medium">
                {new Date(assignment.completedAt).toLocaleString()}
              </div>
            </>
          )}

          {assignment.approvalRequired && (
            <>
              <div className="text-gray-500">Approval</div>
              <div className={cn("font-medium", assignment.approvedAt ? "text-green-600 dark:text-green-400" : "text-amber-600 dark:text-amber-400")}>
                {assignment.approvedAt ? "Approved" : assignment.status === "completed" ? "Awaiting approval" : "Required"}
              </div>
            </>
          )}

          {subtaskTotal > 0 && (
            <>
              <div className="text-gray-500">Progress</div>
              <div className="flex items-center gap-2">
                <div className="flex-1 h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full max-w-[80px]">
                  <div
                    className="h-1.5 bg-green-500 rounded-full transition-all"
                    style={{ width: `${subtaskTotal ? (subtaskDone / subtaskTotal) * 100 : 0}%` }}
                  />
                </div>
                <span className="text-xs text-gray-500">{subtaskDone}/{subtaskTotal}</span>
              </div>
            </>
          )}
        </div>

        {/* Linked objects */}
        {(assignment.linkedIssue || assignment.linkedAsset || assignment.linkedVendor || assignment.linkedSop) && (
          <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700 flex flex-wrap gap-2">
            {assignment.linkedIssue && (
              <Link href={`/issues/${assignment.linkedIssue.id}`}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400 rounded-full text-xs font-medium hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                Issue: {assignment.linkedIssue.title}
              </Link>
            )}
            {assignment.linkedAsset && (
              <Link href={`/assets/${assignment.linkedAsset.id}`}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400 rounded-full text-xs font-medium hover:bg-purple-100 transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                Asset: {assignment.linkedAsset.name}
              </Link>
            )}
            {assignment.linkedVendor && (
              <Link href={`/vendors/${assignment.linkedVendor.id}`}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 rounded-full text-xs font-medium hover:bg-green-100 transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                Vendor: {assignment.linkedVendor.name}
              </Link>
            )}
            {assignment.linkedSop && (
              <Link href={`/sops/${assignment.linkedSop.id}`}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 rounded-full text-xs font-medium hover:bg-amber-100 transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                SOP: {assignment.linkedSop.title}
              </Link>
            )}
          </div>
        )}

        {/* Participants */}
        {(assignment.participants ?? []).length > 0 && (
          <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-700">
            <div className="flex items-center gap-1.5 text-xs font-medium text-gray-500 mb-2">
              <Users className="w-3.5 h-3.5" /> Participants
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(assignment.participants ?? []).map(p => (
                <span key={p.id} className="px-2.5 py-1 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-full text-xs">
                  {p.user?.name ?? p.userId}
                  {p.role === "owner" && " (owner)"}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Completion note field (shown when status transitions to completed) */}
        {assignment.requiresCompletionNote && assignment.status !== "completed" && assignment.status !== "cancelled" && (
          <div className="mt-4">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Completion note <span className="text-red-500">*</span>
            </label>
            <textarea
              value={completionNote}
              onChange={e => setCompletionNote(e.target.value)}
              rows={2}
              placeholder="Describe what was done..."
              className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        )}

        {/* Acknowledge button */}
        {isAssignee && !assignment.acknowledgedAt && assignment.status === "pending" && (
          <div className="mt-4">
            <button
              onClick={acknowledge}
              disabled={acknowledging}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors disabled:opacity-50"
            >
              <Bell className="w-4 h-4" />
              {acknowledging ? "Acknowledging..." : "Acknowledge Assignment"}
            </button>
          </div>
        )}

        {/* Status actions */}
        {canTransition && transitions.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {transitions.map(t => (
              <button
                key={t}
                onClick={() => changeStatus(t)}
                disabled={transitioning}
                className={cn(
                  "px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50",
                  t === "completed"   ? "bg-green-600 text-white hover:bg-green-700" :
                  t === "cancelled"   ? "border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700" :
                  t === "in_progress" ? "bg-yellow-500 text-white hover:bg-yellow-600" :
                  "bg-blue-600 text-white hover:bg-blue-700"
                )}
              >
                Mark as {t.replace("_", " ")}
              </button>
            ))}
          </div>
        )}

        {/* Approval actions (manager) */}
        {isManager && assignment.approvalRequired && assignment.status === "completed" && !assignment.approvedAt && (
          <div className="mt-4">
            <button
              onClick={() => setShowApproveModal(true)}
              className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition-colors"
            >
              <ThumbsUp className="w-4 h-4" />
              Review Completion
            </button>
          </div>
        )}
      </div>

      {/* Subtask checklist */}
      {subtaskTotal > 0 && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-5">
          <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">
            Checklist ({subtaskDone}/{subtaskTotal})
          </h2>
          <div className="space-y-2">
            {subtasks
              .slice()
              .sort((a, b) => a.sortOrder - b.sortOrder)
              .map(s => (
                <button
                  key={s.id}
                  onClick={() => (isAssignee || isManager) ? toggleSubtask(s) : undefined}
                  disabled={!isAssignee && !isManager}
                  className="w-full flex items-center gap-3 p-2.5 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors text-left disabled:cursor-default"
                >
                  {s.completedAt
                    ? <CheckSquare className="w-4 h-4 text-green-500 flex-shrink-0" />
                    : <Square className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  }
                  <span className={cn("text-sm flex-1", s.completedAt ? "line-through text-gray-400" : "text-gray-900 dark:text-white")}>
                    {s.title}
                  </span>
                  {s.completedAt && s.completedBy && (
                    <span className="text-xs text-gray-400 flex-shrink-0">{s.completedBy.name}</span>
                  )}
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Notes */}
      {assignment.notes && (
        <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 rounded-xl p-4">
          <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wider mb-1">Notes</p>
          <p className="text-sm text-amber-900 dark:text-amber-200">{assignment.notes}</p>
        </div>
      )}

      {/* Status history */}
      {wcHistory ? (
        assignment.statusHistory.length > 0 && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-5">
            <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">History</h2>
            <div className="space-y-2">
              {assignment.statusHistory.map(e => (
                <div key={e.id} className="flex items-start gap-3 text-sm">
                  <div className="w-1.5 h-1.5 rounded-full bg-gray-400 mt-1.5 flex-shrink-0" />
                  <div className="flex-1">
                    <span className="text-gray-900 dark:text-white">
                      {e.fromStatus ? `${e.fromStatus.replace("_", " ")} → ` : ""}{e.toStatus.replace("_", " ")}
                    </span>
                    {e.note && <span className="text-gray-500 ml-1.5">— {e.note}</span>}
                    <div className="text-xs text-gray-400 mt-0.5">{e.changedBy.name} · {formatTs(e.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      ) : (
        <LockedFeature feature="Assignment history" plan="Professional" />
      )}

      {/* Conversation */}
      {wcComments ? (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-5">
          <div className="flex items-center gap-2 mb-4">
            <MessageSquare className="w-4 h-4 text-gray-400" />
            <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300">
              Conversation {assignment.comments.length > 0 && `(${assignment.comments.length})`}
            </h2>
          </div>

          {assignment.comments.length === 0 && (
            <p className="text-sm text-gray-400 mb-4">No comments yet. Start the conversation below.</p>
          )}

          <div className="space-y-3 mb-4">
            {assignment.comments.map(c => (
              <div key={c.id} className="flex gap-3">
                <div className="w-7 h-7 rounded-full bg-blue-100 dark:bg-blue-900 flex items-center justify-center text-xs font-bold text-blue-600 dark:text-blue-300 flex-shrink-0">
                  {c.author.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="text-sm font-medium text-gray-900 dark:text-white">{c.author.name}</span>
                    <span className="text-xs text-gray-400">{formatTs(c.createdAt)}</span>
                  </div>
                  <p className="text-sm text-gray-700 dark:text-gray-300">{c.content}</p>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={postComment} className="flex gap-2">
            <input
              value={comment} onChange={e => setComment(e.target.value)}
              placeholder="Add a comment..."
              className="flex-1 px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit" disabled={posting || !comment.trim()}
              className="p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      ) : (
        <LockedFeature feature="Assignment comments" plan="Professional" />
      )}

      {/* Edit link for managers */}
      {isManager && (
        <div className="flex justify-end">
          <Link
            href={`/assignments/new?edit=${assignment.id}`}
            className="text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            Edit assignment
          </Link>
        </div>
      )}

      {/* Approval modal */}
      {showApproveModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 max-w-md w-full shadow-xl">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">Review Completion</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
              Approve or return this assignment for revision.
            </p>
            <textarea
              value={approvalNote}
              onChange={e => setApprovalNote(e.target.value)}
              rows={3}
              placeholder="Optional note..."
              className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 mb-4"
            />
            <div className="flex gap-3">
              <button
                onClick={() => submitApproval(false)}
                disabled={approving}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 disabled:opacity-50"
              >
                <ThumbsUp className="w-4 h-4" />
                Approve
              </button>
              <button
                onClick={() => submitApproval(true)}
                disabled={approving}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50"
              >
                <ThumbsDown className="w-4 h-4" />
                Return
              </button>
              <button
                onClick={() => setShowApproveModal(false)}
                className="px-4 py-2.5 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 rounded-lg text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
