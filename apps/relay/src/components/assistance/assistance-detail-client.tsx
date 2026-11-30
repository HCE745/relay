"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { cn } from "@/lib/utils"
import { Clock, CheckCircle2, Truck, Wrench, XCircle, AlertTriangle, MapPin, Package, Users } from "lucide-react"

type AssistanceStatus = "pending" | "acknowledged" | "en_route" | "in_progress" | "resolved" | "cancelled"

interface AssistanceRequest {
  id: string
  category: string
  status:   AssistanceStatus
  employeeNote?: string | null
  responderNote?: string | null
  resolvedNote?:  string | null
  workstation?:   string | null
  createdAt:  string
  acknowledgedAt?: string | null
  enRouteAt?:      string | null
  inProgressAt?:   string | null
  resolvedAt?:     string | null
  responseTimeSeconds?:  number | null
  resolutionSeconds?:    number | null
  requestedBy?: { id: string; name: string } | null
  responder?:   { id: string; name: string } | null
  location?:    { id: string; name: string } | null
  department?:  { id: string; name: string } | null
  asset?:       { id: string; name: string } | null
}

const CAT_LABELS: Record<string, string> = {
  maintenance: "Maintenance", quality: "Quality", materials: "Materials",
  supervisor: "Supervisor", safety: "Safety", it: "IT Support", other: "General",
}

const STATUS_STEPS: { key: AssistanceStatus; label: string; icon: React.ElementType }[] = [
  { key: "pending",     label: "Requested",    icon: Clock },
  { key: "acknowledged",label: "Acknowledged", icon: CheckCircle2 },
  { key: "en_route",   label: "En Route",      icon: Truck },
  { key: "in_progress",label: "In Progress",   icon: Wrench },
  { key: "resolved",   label: "Resolved",      icon: CheckCircle2 },
]

const TRANSITIONS: Record<AssistanceStatus, AssistanceStatus[]> = {
  pending:      ["acknowledged", "cancelled"],
  acknowledged: ["en_route", "in_progress", "cancelled"],
  en_route:     ["in_progress", "cancelled"],
  in_progress:  ["resolved", "cancelled"],
  resolved:     [],
  cancelled:    [],
}

function fmtSecs(s: number): string {
  if (s < 60)   return `${s}s`
  if (s < 3600) return `${Math.round(s / 60)}m`
  return `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`
}

export function AssistanceDetailClient({
  request: initial,
  userId,
  isManager,
  isRequestor,
}: {
  request:    AssistanceRequest
  userId:     string
  isManager:  boolean
  isRequestor: boolean
}) {
  const router = useRouter()
  const [request, setRequest] = useState(initial)
  const [transitioning, setTransitioning]   = useState(false)
  const [responderNote, setResponderNote]   = useState(initial.responderNote ?? "")
  const [resolvedNote, setResolvedNote]     = useState("")
  const [showResolveModal, setShowResolveModal] = useState(false)

  const transitions = TRANSITIONS[request.status] ?? []
  const stepIndex   = STATUS_STEPS.findIndex(s => s.key === request.status)

  async function transition(toStatus: AssistanceStatus) {
    if (transitioning) return
    if (toStatus === "resolved") { setShowResolveModal(true); return }
    setTransitioning(true)
    try {
      const res = await fetch(`/api/assistance-requests/${request.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: toStatus }),
      })
      if (res.ok) {
        const { request: updated } = await res.json() as { request: AssistanceRequest }
        setRequest(updated)
        router.refresh()
      }
    } finally {
      setTransitioning(false)
    }
  }

  async function resolve() {
    setTransitioning(true)
    try {
      const res = await fetch(`/api/assistance-requests/${request.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "resolved", resolvedNote: resolvedNote || undefined }),
      })
      if (res.ok) {
        const { request: updated } = await res.json() as { request: AssistanceRequest }
        setRequest(updated)
        setShowResolveModal(false)
        router.refresh()
      }
    } finally {
      setTransitioning(false)
    }
  }

  async function saveNote() {
    const res = await fetch(`/api/assistance-requests/${request.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ responderNote }),
    })
    if (res.ok) {
      const { request: updated } = await res.json() as { request: AssistanceRequest }
      setRequest(updated)
    }
  }

  const isCancelled = request.status === "cancelled"
  const isResolved  = request.status === "resolved"
  const done        = isCancelled || isResolved

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-5">
        <div className="flex items-start gap-3">
          {request.category === "safety" && (
            <AlertTriangle className="w-5 h-5 text-red-500 mt-0.5 flex-shrink-0" />
          )}
          <div className="flex-1">
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">
              {CAT_LABELS[request.category] ?? request.category} Assistance
            </h2>
            <p className="text-sm text-gray-500 mt-0.5">
              Requested by {request.requestedBy?.name}
              {" · "}
              {new Date(request.createdAt).toLocaleString()}
            </p>
          </div>
          {done && (
            <span className={cn(
              "px-2.5 py-1 rounded-full text-xs font-medium",
              isResolved  ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" :
                           "bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400",
            )}>
              {request.status}
            </span>
          )}
        </div>

        {/* Context fields */}
        <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          {request.location && (
            <>
              <div className="flex items-center gap-1.5 text-gray-500"><MapPin className="w-3.5 h-3.5" />Location</div>
              <div className="text-gray-900 dark:text-white">{request.location.name}</div>
            </>
          )}
          {request.workstation && (
            <>
              <div className="text-gray-500">Workstation</div>
              <div className="text-gray-900 dark:text-white">{request.workstation}</div>
            </>
          )}
          {request.department && (
            <>
              <div className="flex items-center gap-1.5 text-gray-500"><Users className="w-3.5 h-3.5" />Department</div>
              <div className="text-gray-900 dark:text-white">{request.department.name}</div>
            </>
          )}
          {request.asset && (
            <>
              <div className="flex items-center gap-1.5 text-gray-500"><Package className="w-3.5 h-3.5" />Asset</div>
              <div className="text-gray-900 dark:text-white">{request.asset.name}</div>
            </>
          )}
          {request.responder && (
            <>
              <div className="text-gray-500">Responder</div>
              <div className="text-gray-900 dark:text-white font-medium">{request.responder.name}</div>
            </>
          )}
          {request.responseTimeSeconds != null && (
            <>
              <div className="text-gray-500">Response time</div>
              <div className="text-gray-900 dark:text-white">{fmtSecs(request.responseTimeSeconds)}</div>
            </>
          )}
          {request.resolutionSeconds != null && (
            <>
              <div className="text-gray-500">Total time</div>
              <div className="text-gray-900 dark:text-white">{fmtSecs(request.resolutionSeconds)}</div>
            </>
          )}
        </div>

        {request.employeeNote && (
          <div className="mt-4 p-3 bg-blue-50 dark:bg-blue-900/10 border border-blue-200 dark:border-blue-800 rounded-lg">
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400 mb-1">Employee note</p>
            <p className="text-sm text-gray-800 dark:text-gray-200">{request.employeeNote}</p>
          </div>
        )}

        {request.resolvedNote && (
          <div className="mt-4 p-3 bg-green-50 dark:bg-green-900/10 border border-green-200 dark:border-green-800 rounded-lg">
            <p className="text-xs font-medium text-green-600 dark:text-green-400 mb-1">Resolution note</p>
            <p className="text-sm text-gray-800 dark:text-gray-200">{request.resolvedNote}</p>
          </div>
        )}
      </div>

      {/* Status stepper */}
      {!isCancelled && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-5">
          <div className="flex items-center">
            {STATUS_STEPS.map((step, i) => {
              const passed  = i <= stepIndex
              const current = i === stepIndex
              const Icon    = step.icon
              return (
                <div key={step.key} className="flex-1 flex items-center">
                  <div className="flex flex-col items-center gap-1">
                    <div className={cn(
                      "w-8 h-8 rounded-full flex items-center justify-center transition-colors",
                      current ? "bg-blue-600 text-white" :
                      passed  ? "bg-green-500 text-white" :
                                "bg-gray-100 dark:bg-gray-700 text-gray-400",
                    )}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className={cn("text-xs text-center leading-tight",
                      current ? "text-blue-600 dark:text-blue-400 font-medium" :
                      passed  ? "text-green-600 dark:text-green-400" :
                                "text-gray-400",
                    )}>
                      {step.label}
                    </span>
                  </div>
                  {i < STATUS_STEPS.length - 1 && (
                    <div className={cn("flex-1 h-0.5 mx-1", i < stepIndex ? "bg-green-400" : "bg-gray-200 dark:bg-gray-700")} />
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Manager responder note */}
      {isManager && !done && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-5">
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Responder note</label>
          <div className="flex gap-2">
            <input
              value={responderNote}
              onChange={e => setResponderNote(e.target.value)}
              placeholder="Add context for the team..."
              className="flex-1 px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button onClick={saveNote} className="px-3 py-2 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 rounded-lg text-sm hover:bg-gray-200 dark:hover:bg-gray-600">
              Save
            </button>
          </div>
        </div>
      )}

      {/* Transition actions */}
      {isManager && transitions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {transitions.map(t => (
            <button
              key={t}
              onClick={() => transition(t)}
              disabled={transitioning}
              className={cn(
                "px-4 py-2.5 rounded-xl text-sm font-medium transition-colors disabled:opacity-50",
                t === "resolved"    ? "bg-green-600 text-white hover:bg-green-700" :
                t === "cancelled"   ? "border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700" :
                t === "in_progress" ? "bg-yellow-500 text-white hover:bg-yellow-600" :
                t === "en_route"    ? "bg-cyan-600 text-white hover:bg-cyan-700" :
                                      "bg-blue-600 text-white hover:bg-blue-700",
              )}
            >
              {t === "acknowledged" ? "Acknowledge" :
               t === "en_route"     ? "On My Way" :
               t === "in_progress"  ? "Start Working" :
               t === "resolved"     ? "Mark Resolved" :
               "Cancel Request"}
            </button>
          ))}
        </div>
      )}

      {/* Requestor can cancel their own */}
      {isRequestor && !isManager && transitions.includes("cancelled") && (
        <div>
          <button
            onClick={() => transition("cancelled")}
            disabled={transitioning}
            className="px-4 py-2.5 border border-gray-200 dark:border-gray-700 text-gray-500 rounded-xl text-sm hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
          >
            Cancel Request
          </button>
        </div>
      )}

      {/* Resolve modal */}
      {showResolveModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 max-w-md w-full shadow-xl">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">Resolve Request</h3>
            <p className="text-sm text-gray-500 mb-4">Briefly describe how the request was resolved.</p>
            <textarea
              value={resolvedNote}
              onChange={e => setResolvedNote(e.target.value)}
              rows={3}
              placeholder="What was done to resolve this..."
              className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 mb-4"
            />
            <div className="flex gap-3">
              <button onClick={resolve} disabled={transitioning}
                className="flex-1 py-2.5 bg-green-600 text-white rounded-xl text-sm font-semibold hover:bg-green-700 disabled:opacity-50"
              >
                Confirm Resolution
              </button>
              <button onClick={() => setShowResolveModal(false)}
                className="px-4 py-2.5 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 rounded-xl text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Back
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
