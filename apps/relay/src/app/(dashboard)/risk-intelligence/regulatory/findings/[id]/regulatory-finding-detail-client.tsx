"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  REGULATORY_MANAGEMENT_STATUS_LABELS,
  ACTION_STATUS_LABELS,
  type RegulatoryManagementStatus,
} from "@/lib/risk-intelligence/types"

type FindingRef = {
  id: string
  standardIdentifier: string
  officialTitle: string
  officialSourceUrl: string
  secondarySourceUrl: string | null
  regulatoryAuthority: string
  jurisdiction: string
  jurisdictionType: string
  industryApplicability: string
  requirementSummary: string
  applicabilityConditions: string
  relevantOperationalCircumstances: string
  lastVerifiedAt: string
  referenceVersion: string
  verificationStatus: string
  notes: string | null
}

type Action = {
  id: string
  title: string
  status: string
  priority: string
  dueDate: string | null
  completedAt: string | null
  assigneeUserId: string | null
  effectivenessRecord: { id: string; monitoringStatus: string } | null
}

type HistoryEvent = {
  id: string
  fromStatus: string
  toStatus: string
  actorName: string | null
  actorType: string
  note: string | null
  createdAt: string
}

type Finding = {
  id: string
  domain: string
  title: string
  description: string
  severity: string
  status: string
  regulatoryReferenceId: string | null
  jurisdictionCode: string | null
  missingInformation: string | null
  potentialConsequences: string | null
  assessmentLimitationsNote: string | null
  regulatoryManagementStatus: string | null
  regulatoryManagementNote: string | null
  regulatoryReviewedAt: string | null
  confidenceScore: number
  rawSignals: Record<string, unknown>
  lastReaffirmedAt: string
  firstDetectedAt: string
  regulatoryRef: string | null
  regulatoryNote: string | null
  regulatoryReference: FindingRef | null
  actions: Action[]
  historyEvents: HistoryEvent[]
}

interface Props {
  finding: Finding
  orgRole: string
}

const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-800 border-red-200",
  HIGH:     "bg-orange-100 text-orange-800 border-orange-200",
  MEDIUM:   "bg-yellow-100 text-yellow-800 border-yellow-200",
  LOW:      "bg-blue-100 text-blue-800 border-blue-200",
}

const MGMT_COLORS: Record<string, string> = {
  PENDING_REVIEW:         "bg-gray-100 text-gray-700",
  UNDER_REVIEW:           "bg-blue-100 text-blue-800",
  REVIEWED:               "bg-green-100 text-green-800",
  DISMISSED:              "bg-gray-100 text-gray-500",
  ESCALATED_TO_COUNSEL:   "bg-purple-100 text-purple-800",
}

export function RegulatoryFindingDetailClient({ finding, orgRole }: Props) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [mgmtStatus, setMgmtStatus] = useState<string>(finding.regulatoryManagementStatus ?? "PENDING_REVIEW")
  const [mgmtNote, setMgmtNote] = useState(finding.regulatoryManagementNote ?? "")
  const [showReviewForm, setShowReviewForm] = useState(false)

  const canReview = ["ADMIN", "MANAGER"].includes(orgRole)

  async function saveReview() {
    setSaving(true)
    await fetch(`/api/risk-intelligence/regulatory/findings/${finding.id}`, {
      method:  "PATCH",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({
        regulatoryManagementStatus: mgmtStatus,
        regulatoryManagementNote:   mgmtNote || undefined,
      }),
    })
    setSaving(false)
    setShowReviewForm(false)
    router.refresh()
  }

  const ref = finding.regulatoryReference
  const isDemo = Boolean(finding.rawSignals?.note?.toString().includes("SYNTHETIC DEMO"))

  return (
    <div className="space-y-6">
      {/* Demo badge */}
      {isDemo && (
        <div className="rounded-lg border border-purple-200 bg-purple-50 px-4 py-2 text-xs text-purple-800 font-medium">
          SYNTHETIC DEMO DATA — This finding was created for demonstration purposes and represents fabricated operational data. The referenced regulatory standard is real and verified.
        </div>
      )}

      {/* Title row */}
      <div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded text-xs font-medium border ${SEVERITY_COLORS[finding.severity] ?? "bg-gray-100 text-gray-700"}`}>
            {finding.severity}
          </span>
          {ref && <span className="font-mono text-sm text-gray-600">{ref.standardIdentifier}</span>}
          <span className={`text-xs px-2 py-0.5 rounded-full ${MGMT_COLORS[mgmtStatus] ?? "bg-gray-100"}`}>
            {REGULATORY_MANAGEMENT_STATUS_LABELS[mgmtStatus as RegulatoryManagementStatus] ?? mgmtStatus}
          </span>
        </div>
        <h1 className="text-xl font-bold text-gray-900 mt-2">{finding.title}</h1>
        <p className="text-sm text-gray-500 mt-1">
          First detected {new Date(finding.firstDetectedAt).toLocaleDateString()} ·
          Last confirmed {new Date(finding.lastReaffirmedAt).toLocaleDateString()} ·
          Confidence {Math.round(finding.confidenceScore * 100)}%
        </p>
      </div>

      {/* Legal disclaimer */}
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
        <strong>Automated awareness signal — not a legal determination.</strong> This signal was generated by analyzing operational statistics against a verified reference library. It indicates a potential area that may warrant professional compliance review. Consult a qualified compliance professional before taking regulatory action.
      </div>

      {/* Main finding content */}
      <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
        <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
          <h2 className="text-sm font-semibold text-gray-700">Signal Details</h2>
        </div>
        <div className="px-4 py-4 space-y-4">
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Operational evidence</p>
            <p className="text-sm text-gray-800 mt-1">{finding.description}</p>
          </div>
          {finding.missingInformation && (
            <div>
              <p className="text-xs font-semibold text-amber-600 uppercase tracking-wide">Information needed for complete assessment</p>
              <p className="text-sm text-gray-800 mt-1">{finding.missingInformation}</p>
            </div>
          )}
          {finding.potentialConsequences && (
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Potential consequences if applicable and unaddressed</p>
              <p className="text-sm text-gray-800 mt-1">{finding.potentialConsequences}</p>
            </div>
          )}
          {finding.assessmentLimitationsNote && (
            <div className="rounded bg-gray-50 border border-gray-200 px-3 py-2">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Assessment limitations</p>
              <p className="text-xs text-gray-600 mt-1">{finding.assessmentLimitationsNote}</p>
            </div>
          )}
        </div>
      </div>

      {/* Linked reference */}
      {ref && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-blue-200 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-blue-900">Regulatory Reference</h2>
              <p className="text-xs text-blue-700">{ref.regulatoryAuthority} · {ref.jurisdiction} · {ref.industryApplicability.replace(/_/g, " ")}</p>
            </div>
            <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">
              {ref.verificationStatus === "VERIFIED" ? "Verified" : ref.verificationStatus}
            </span>
          </div>
          <div className="px-4 py-4 space-y-3">
            <p className="text-sm font-semibold text-blue-900">{ref.standardIdentifier} — {ref.officialTitle}</p>
            <div>
              <p className="text-xs font-semibold text-blue-700 uppercase tracking-wide">Requirement summary</p>
              <p className="text-sm text-blue-900 mt-1">{ref.requirementSummary}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-blue-700 uppercase tracking-wide">Applies when</p>
              <p className="text-sm text-blue-900 mt-1">{ref.applicabilityConditions}</p>
            </div>
            <div className="flex items-center gap-4 pt-1">
              <a href={ref.officialSourceUrl} target="_blank" rel="noopener noreferrer"
                className="text-xs text-blue-700 hover:text-blue-900 font-medium underline">
                Official source (eCFR / OSHA) ↗
              </a>
              {ref.secondarySourceUrl && (
                <a href={ref.secondarySourceUrl} target="_blank" rel="noopener noreferrer"
                  className="text-xs text-blue-600 hover:text-blue-800 underline">
                  OSHA topic page ↗
                </a>
              )}
              <span className="text-xs text-blue-500 ml-auto">
                Last verified: {new Date(ref.lastVerifiedAt).toLocaleDateString()} · v{ref.referenceVersion}
              </span>
            </div>
            {ref.notes && (
              <div className="rounded bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                <strong>Note:</strong> {ref.notes}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Management review */}
      {canReview && (
        <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-700">Management Review</h2>
            {!showReviewForm && (
              <button onClick={() => setShowReviewForm(true)} className="text-xs text-red-600 hover:text-red-800 font-medium">
                Update review status
              </button>
            )}
          </div>
          <div className="px-4 py-4">
            {finding.regulatoryReviewedAt && (
              <p className="text-xs text-gray-500 mb-3">
                Last reviewed {new Date(finding.regulatoryReviewedAt).toLocaleDateString()}
              </p>
            )}
            {finding.regulatoryManagementNote && (
              <div className="rounded bg-gray-50 border border-gray-200 px-3 py-2 mb-3">
                <p className="text-xs text-gray-600">{finding.regulatoryManagementNote}</p>
              </div>
            )}
            {showReviewForm ? (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-gray-700">Review status</label>
                  <select
                    value={mgmtStatus}
                    onChange={e => setMgmtStatus(e.target.value)}
                    className="mt-1 block w-full rounded border border-gray-300 px-2 py-1.5 text-sm"
                  >
                    {Object.entries(REGULATORY_MANAGEMENT_STATUS_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-700">Review note (optional)</label>
                  <textarea
                    value={mgmtNote}
                    onChange={e => setMgmtNote(e.target.value)}
                    rows={3}
                    placeholder="Document your review findings, actions taken, or rationale for dismissal..."
                    className="mt-1 block w-full rounded border border-gray-300 px-2 py-1.5 text-sm resize-none"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={saveReview}
                    disabled={saving}
                    className="px-3 py-1.5 rounded bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "Save review"}
                  </button>
                  <button
                    onClick={() => setShowReviewForm(false)}
                    className="px-3 py-1.5 rounded border border-gray-300 text-sm text-gray-700 hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-500">
                Current status: <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${MGMT_COLORS[mgmtStatus] ?? "bg-gray-100"}`}>
                  {REGULATORY_MANAGEMENT_STATUS_LABELS[mgmtStatus as RegulatoryManagementStatus] ?? mgmtStatus}
                </span>
              </p>
            )}
          </div>
        </div>
      )}

      {/* Linked actions */}
      {finding.actions.length > 0 && (
        <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
            <h2 className="text-sm font-semibold text-gray-700">Linked Preventative Actions ({finding.actions.length})</h2>
          </div>
          <div className="divide-y divide-gray-100">
            {finding.actions.map(action => (
              <div key={action.id} className="px-4 py-3 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-900">{action.title}</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {ACTION_STATUS_LABELS[action.status as keyof typeof ACTION_STATUS_LABELS] ?? action.status}
                    {action.dueDate && ` · Due ${new Date(action.dueDate).toLocaleDateString()}`}
                  </p>
                </div>
                <Link href={`/risk-intelligence/actions`} className="text-xs text-red-600 hover:text-red-800">
                  View →
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* History */}
      {finding.historyEvents.length > 0 && (
        <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
            <h2 className="text-sm font-semibold text-gray-700">History</h2>
          </div>
          <div className="divide-y divide-gray-100">
            {finding.historyEvents.map(evt => (
              <div key={evt.id} className="px-4 py-2 text-xs text-gray-600">
                <span className="font-medium">{evt.actorName ?? (evt.actorType === "SYSTEM" ? "System" : "User")}</span>
                {" "}changed status from <span className="font-mono">{evt.fromStatus}</span> to <span className="font-mono">{evt.toStatus}</span>
                {evt.note && <> — {evt.note}</>}
                <span className="text-gray-400 ml-2">{new Date(evt.createdAt).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
