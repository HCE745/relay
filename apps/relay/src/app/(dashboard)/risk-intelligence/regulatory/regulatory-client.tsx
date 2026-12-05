"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  REGULATORY_MANAGEMENT_STATUS_LABELS,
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
  lastVerifiedAt: string
  verificationStatus: string
  requirementSummary: string
  applicabilityConditions: string
}

type Finding = {
  id: string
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
  lastReaffirmedAt: string
  firstDetectedAt: string
  rawSignals: Record<string, unknown>
  regulatoryReference: FindingRef | null
  actions: Array<{ id: string; status: string; title: string }>
}

type Reference = {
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
  relatedDomains: string
  effectiveDate: string | null
  lastVerifiedAt: string
  referenceVersion: string
  verificationStatus: string
  isSuperseded: boolean
  dedupTag: string
  notes: string | null
}

interface Props {
  findings:   Finding[]
  references: Reference[]
  orgRole:    string
}

const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-800 border-red-200",
  HIGH:     "bg-orange-100 text-orange-800 border-orange-200",
  MEDIUM:   "bg-yellow-100 text-yellow-800 border-yellow-200",
  LOW:      "bg-blue-100 text-blue-800 border-blue-200",
  INFO:     "bg-gray-100 text-gray-700 border-gray-200",
}

const MGMT_COLORS: Record<string, string> = {
  PENDING_REVIEW:         "bg-gray-100 text-gray-700",
  UNDER_REVIEW:           "bg-blue-100 text-blue-800",
  REVIEWED:               "bg-green-100 text-green-800",
  DISMISSED:              "bg-gray-100 text-gray-500",
  ESCALATED_TO_COUNSEL:   "bg-purple-100 text-purple-800",
}

type Tab = "overview" | "findings" | "library"

export function RegulatoryClient({ findings, references, orgRole }: Props) {
  const [tab, setTab] = useState<Tab>("overview")

  const activeFindingsCount  = findings.filter(f => ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"].includes(f.status)).length
  const pendingReviewCount   = findings.filter(f => f.regulatoryManagementStatus === "PENDING_REVIEW" || !f.regulatoryManagementStatus).length
  const criticalHighCount    = findings.filter(f => ["CRITICAL", "HIGH"].includes(f.severity) && ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"].includes(f.status)).length

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">

      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Regulatory Awareness</h1>
        <p className="text-sm text-gray-500 mt-1">
          Library-grounded awareness signals. Not legal advice — consult a qualified compliance professional.
        </p>
      </div>

      {/* Disclaimer banner */}
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
        <strong>Important:</strong> These findings are automated awareness signals generated from operational data
        against a verified reference library. They indicate areas that <em>may warrant</em> professional compliance review.
        They do not constitute legal advice or confirmed violations. All regulatory determinations require qualified
        professional review.
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-lg border border-gray-200 bg-white p-4 text-center">
          <div className="text-3xl font-bold text-gray-900">{activeFindingsCount}</div>
          <div className="text-sm text-gray-500 mt-1">Active Signals</div>
        </div>
        <div className="rounded-lg border border-orange-200 bg-orange-50 p-4 text-center">
          <div className="text-3xl font-bold text-orange-700">{criticalHighCount}</div>
          <div className="text-sm text-orange-600 mt-1">Critical / High</div>
        </div>
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-center">
          <div className="text-3xl font-bold text-blue-700">{pendingReviewCount}</div>
          <div className="text-sm text-blue-600 mt-1">Pending Review</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="flex gap-1">
          {(["overview", "findings", "library"] as Tab[]).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors capitalize ${
                tab === t
                  ? "border-red-500 text-red-700"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {t === "library" ? `Reference Library (${references.length})` : t === "findings" ? `Findings (${findings.length})` : "Overview"}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab content */}
      {tab === "overview" && <OverviewTab findings={findings} references={references} />}
      {tab === "findings" && <FindingsTab findings={findings} orgRole={orgRole} />}
      {tab === "library"  && <LibraryTab references={references} findings={findings} />}
    </div>
  )
}

// ── Overview tab ─────────────────────────────────────────────────────────────

function OverviewTab({ findings, references }: { findings: Finding[]; references: Reference[] }) {
  // Group active findings by standard
  const activeFindings = findings.filter(f => ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"].includes(f.status))

  // Group by subject area (using reference standard identifier)
  const byReference = new Map<string, Finding[]>()
  for (const f of activeFindings) {
    const key = f.regulatoryReference?.standardIdentifier ?? "Unknown"
    if (!byReference.has(key)) byReference.set(key, [])
    byReference.get(key)!.push(f)
  }

  if (activeFindings.length === 0) {
    return (
      <div className="rounded-lg border border-gray-200 bg-gray-50 p-8 text-center text-gray-500">
        <p className="text-lg font-medium">No active regulatory awareness signals</p>
        <p className="text-sm mt-1">Signals appear after a risk assessment runs and identifies potential regulatory applicability.</p>
        <p className="text-xs mt-3 text-gray-400">Reference library contains {references.length} verified standards.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">
        {activeFindings.length} active awareness signal{activeFindings.length !== 1 ? "s" : ""} across {byReference.size} regulatory area{byReference.size !== 1 ? "s" : ""}
      </p>
      {Array.from(byReference.entries()).map(([std, grpFindings]) => {
        const worstSeverity = grpFindings.reduce((w, f) => {
          const order: Record<string, number> = { CRITICAL: 5, HIGH: 4, MEDIUM: 3, LOW: 2, INFO: 1 }
          return (order[f.severity] ?? 0) > (order[w] ?? 0) ? f.severity : w
        }, "LOW")
        return (
          <div key={std} className="rounded-lg border border-gray-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-gray-50 border-b border-gray-200">
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${SEVERITY_COLORS[worstSeverity] ?? "bg-gray-100 text-gray-700"}`}>
                  {worstSeverity}
                </span>
                <span className="font-medium text-gray-900 text-sm">{std}</span>
              </div>
              <span className="text-xs text-gray-500">{grpFindings.length} signal{grpFindings.length !== 1 ? "s" : ""}</span>
            </div>
            {grpFindings.map(f => (
              <div key={f.id} className="px-4 py-3 border-b border-gray-100 last:border-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{f.title}</p>
                    <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{f.description}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${MGMT_COLORS[f.regulatoryManagementStatus ?? "PENDING_REVIEW"] ?? "bg-gray-100 text-gray-600"}`}>
                      {REGULATORY_MANAGEMENT_STATUS_LABELS[f.regulatoryManagementStatus as RegulatoryManagementStatus] ?? "Pending Review"}
                    </span>
                    <Link href={`/risk-intelligence/regulatory/findings/${f.id}`} className="text-xs text-red-600 hover:text-red-800 font-medium">
                      Review →
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      })}
    </div>
  )
}

// ── Findings tab ─────────────────────────────────────────────────────────────

function FindingsTab({ findings, orgRole }: { findings: Finding[]; orgRole: string }) {
  const [filter, setFilter] = useState<"all" | "active" | "pending">("all")
  const router = useRouter()

  const filtered = findings.filter(f => {
    if (filter === "active")  return ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"].includes(f.status)
    if (filter === "pending") return f.regulatoryManagementStatus === "PENDING_REVIEW" || !f.regulatoryManagementStatus
    return true
  })

  async function handleQuickReview(findingId: string, status: RegulatoryManagementStatus) {
    await fetch(`/api/risk-intelligence/regulatory/findings/${findingId}`, {
      method:  "PATCH",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ regulatoryManagementStatus: status }),
    })
    router.refresh()
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(["all", "active", "pending"] as const).map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1 rounded-full text-sm capitalize ${filter === f ? "bg-red-100 text-red-700 font-medium" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
          >
            {f === "pending" ? "Pending Review" : f}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-6 text-center text-sm text-gray-500">
          No findings match this filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(f => (
            <div key={f.id} className="rounded-lg border border-gray-200 bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${SEVERITY_COLORS[f.severity] ?? "bg-gray-100 text-gray-700"}`}>
                      {f.severity}
                    </span>
                    {f.regulatoryReference && (
                      <span className="text-xs text-gray-500 font-mono">{f.regulatoryReference.standardIdentifier}</span>
                    )}
                  </div>
                  <p className="text-sm font-medium text-gray-900 mt-1">{f.title}</p>
                  <p className="text-xs text-gray-500 mt-1 line-clamp-2">{f.description}</p>
                  {f.missingInformation && (
                    <p className="text-xs text-amber-700 mt-1">
                      <span className="font-medium">Missing info:</span> {f.missingInformation}
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-2 shrink-0">
                  <span className={`text-xs px-2 py-0.5 rounded-full ${MGMT_COLORS[f.regulatoryManagementStatus ?? "PENDING_REVIEW"] ?? "bg-gray-100"}`}>
                    {REGULATORY_MANAGEMENT_STATUS_LABELS[f.regulatoryManagementStatus as RegulatoryManagementStatus] ?? "Pending Review"}
                  </span>
                  <Link href={`/risk-intelligence/regulatory/findings/${f.id}`} className="text-xs text-red-600 hover:text-red-800 font-medium">
                    View detail →
                  </Link>
                  {["ADMIN", "MANAGER"].includes(orgRole) && (f.regulatoryManagementStatus === "PENDING_REVIEW" || !f.regulatoryManagementStatus) && (
                    <div className="flex gap-1">
                      <button
                        onClick={() => handleQuickReview(f.id, "UNDER_REVIEW")}
                        className="text-xs px-2 py-0.5 rounded bg-blue-100 text-blue-700 hover:bg-blue-200"
                      >
                        Mark Under Review
                      </button>
                    </div>
                  )}
                </div>
              </div>
              {f.regulatoryReference && (
                <div className="mt-2 pt-2 border-t border-gray-100 flex items-center justify-between">
                  <span className="text-xs text-gray-400">
                    Verified source: {f.regulatoryReference.regulatoryAuthority} · Last verified {new Date(f.regulatoryReference.lastVerifiedAt).toLocaleDateString()}
                  </span>
                  <a
                    href={f.regulatoryReference.officialSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-600 hover:underline"
                  >
                    Official source ↗
                  </a>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Library tab ───────────────────────────────────────────────────────────────

function LibraryTab({ references, findings }: { references: Reference[]; findings: Finding[] }) {
  const [expanded, setExpanded] = useState<string | null>(null)

  // Count active findings per reference
  const findingCountByRef = new Map<string, number>()
  for (const f of findings) {
    if (f.regulatoryReferenceId && ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"].includes(f.status)) {
      findingCountByRef.set(f.regulatoryReferenceId, (findingCountByRef.get(f.regulatoryReferenceId) ?? 0) + 1)
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">
        {references.length} verified regulatory standards — US Federal OSHA General Industry.
        Last library verification: {references[0] ? new Date(references[0].lastVerifiedAt).toLocaleDateString() : "—"}.
      </p>
      <div className="rounded-lg border border-blue-100 bg-blue-50 px-4 py-2 text-xs text-blue-800">
        This library was populated from verified public sources (eCFR and OSHA.gov) and is maintained manually.
        It is not AI-generated. Contact your administrator to add or update entries.
      </div>
      {references.map(ref => {
        const count = findingCountByRef.get(ref.id) ?? 0
        const isExpanded = expanded === ref.id
        return (
          <div key={ref.id} className="rounded-lg border border-gray-200 bg-white overflow-hidden">
            <button
              onClick={() => setExpanded(isExpanded ? null : ref.id)}
              className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-gray-50 transition-colors"
            >
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <span className="font-mono text-sm font-medium text-gray-800 shrink-0">{ref.standardIdentifier}</span>
                <span className="text-sm text-gray-600 truncate">{ref.officialTitle}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {count > 0 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-800">
                    {count} active
                  </span>
                )}
                <span className="text-xs text-gray-400">{ref.jurisdiction}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full ${ref.verificationStatus === "VERIFIED" ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-600"}`}>
                  {ref.verificationStatus === "VERIFIED" ? "Verified" : ref.verificationStatus}
                </span>
                <svg className={`w-4 h-4 text-gray-400 transition-transform ${isExpanded ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </button>
            {isExpanded && (
              <div className="px-4 pb-4 border-t border-gray-100 space-y-3">
                <div className="mt-3">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Summary</p>
                  <p className="text-sm text-gray-700 mt-1">{ref.requirementSummary}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Applies when</p>
                  <p className="text-sm text-gray-700 mt-1">{ref.applicabilityConditions}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Relevant operational signals</p>
                  <p className="text-sm text-gray-700 mt-1">{ref.relevantOperationalCircumstances}</p>
                </div>
                <div className="flex items-center gap-4 pt-1">
                  <a
                    href={ref.officialSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-blue-600 hover:underline font-medium"
                  >
                    Official source (eCFR / OSHA) ↗
                  </a>
                  {ref.secondarySourceUrl && (
                    <a
                      href={ref.secondarySourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-blue-600 hover:underline"
                    >
                      OSHA topic page ↗
                    </a>
                  )}
                  <span className="text-xs text-gray-400 ml-auto">
                    Last verified: {new Date(ref.lastVerifiedAt).toLocaleDateString()} · v{ref.referenceVersion}
                  </span>
                </div>
                {ref.notes && (
                  <div className="rounded bg-amber-50 border border-amber-100 px-3 py-2 text-xs text-amber-800">
                    <span className="font-medium">Note:</span> {ref.notes}
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
