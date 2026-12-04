"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import {
  AlertTriangle, ShieldAlert, Activity, TrendingUp, FileCheck,
  FileText, Zap, Clock, CheckCircle2, Info, RefreshCw, ChevronRight
} from "lucide-react"
import { DOMAIN_LABELS, DOMAIN_DESCRIPTIONS, type RiskDomain } from "@/lib/risk-intelligence/types"

type DomainScore = {
  domain: string
  score: number | null
  dataSufficient: boolean
  dataPointCount: number
}

type Assessment = {
  id: string
  assessedAt: string
  overallScore: number | null
  scoredDomains: number
  insufficientDataDomains: number
  totalFindings: number
  criticalFindings: number
  triggerReason: string
  domainScores: DomainScore[]
}

type Finding = {
  id: string
  domain: string
  subdomain: string | null
  title: string
  description: string
  severity: string
  status: string
  dataSufficient: boolean
  dataPointCount: number
  regulatoryRef: string | null
  regulatoryNote: string | null
  firstDetectedAt: string
  lastReaffirmedAt: string
  evidenceCount: number
  actionCount: number
}

interface Props {
  latestAssessment: Assessment | null
  openFindings: Finding[]
  activeActionCount: number
  isManagerOrAbove: boolean
  orgId: string
}

const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-800 border-red-200",
  HIGH:     "bg-orange-100 text-orange-800 border-orange-200",
  MEDIUM:   "bg-yellow-100 text-yellow-800 border-yellow-200",
  LOW:      "bg-blue-100 text-blue-800 border-blue-200",
  INFO:     "bg-gray-100 text-gray-600 border-gray-200",
}

const SEVERITY_DOT: Record<string, string> = {
  CRITICAL: "bg-red-500",
  HIGH:     "bg-orange-500",
  MEDIUM:   "bg-yellow-500",
  LOW:      "bg-blue-500",
  INFO:     "bg-gray-400",
}

const DOMAIN_ICONS: Record<string, React.ElementType> = {
  SAFETY:               ShieldAlert,
  EQUIPMENT_HEALTH:     Zap,
  RESPONSE_PERFORMANCE: Clock,
  ESCALATION_PATTERN:   TrendingUp,
  SOP_COMPLIANCE:       FileCheck,
  DOCUMENTATION_QUALITY: FileText,
}

function scoreColor(score: number | null): string {
  if (score === null) return "text-gray-400"
  if (score >= 80)   return "text-emerald-600"
  if (score >= 60)   return "text-yellow-600"
  if (score >= 40)   return "text-orange-600"
  return "text-red-600"
}

function scoreRingColor(score: number | null): string {
  if (score === null) return "stroke-gray-200"
  if (score >= 80)   return "stroke-emerald-500"
  if (score >= 60)   return "stroke-yellow-500"
  if (score >= 40)   return "stroke-orange-500"
  return "stroke-red-500"
}

function ScoreGauge({ score }: { score: number | null }) {
  const r = 36
  const circumference = 2 * Math.PI * r
  const fill = score !== null ? (score / 100) * circumference : 0

  return (
    <div className="relative w-24 h-24 flex items-center justify-center">
      <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={r} fill="none" stroke="#e5e7eb" strokeWidth="8" />
        <circle
          cx="48" cy="48" r={r} fill="none"
          className={scoreRingColor(score)}
          strokeWidth="8"
          strokeDasharray={`${circumference}`}
          strokeDashoffset={`${circumference - fill}`}
          strokeLinecap="round"
        />
      </svg>
      <div className="relative text-center">
        {score !== null ? (
          <span className={`text-2xl font-bold ${scoreColor(score)}`}>{score}</span>
        ) : (
          <span className="text-sm text-gray-400">N/A</span>
        )}
      </div>
    </div>
  )
}

function DomainScoreCard({ ds }: { ds: DomainScore }) {
  const Icon = DOMAIN_ICONS[ds.domain] ?? Activity
  const label = DOMAIN_LABELS[ds.domain as RiskDomain] ?? ds.domain

  return (
    <div className="bg-white border border-gray-200 rounded-lg p-4 flex flex-col items-center gap-2">
      <div className="flex items-center gap-2 w-full justify-center">
        <Icon className="w-4 h-4 text-gray-500 flex-shrink-0" />
        <span className="text-xs font-medium text-gray-700 text-center leading-tight">{label}</span>
      </div>
      <ScoreGauge score={ds.score} />
      {!ds.dataSufficient && (
        <span className="text-xs text-gray-400 text-center">Insufficient data</span>
      )}
      {ds.dataSufficient && ds.score !== null && (
        <span className={`text-xs font-medium ${scoreColor(ds.score)}`}>
          {ds.score >= 80 ? "Good" : ds.score >= 60 ? "Fair" : ds.score >= 40 ? "Poor" : "Critical"}
        </span>
      )}
      <span className="text-xs text-gray-400">{ds.dataPointCount} data pts</span>
    </div>
  )
}

function FindingCard({ finding, isManagerOrAbove, onStatusChange }: {
  finding: Finding
  isManagerOrAbove: boolean
  onStatusChange: (id: string, status: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const severityCls = SEVERITY_COLORS[finding.severity] ?? SEVERITY_COLORS.INFO
  const dotCls      = SEVERITY_DOT[finding.severity]    ?? SEVERITY_DOT.INFO
  const DomainIcon  = DOMAIN_ICONS[finding.domain] ?? Activity
  const domainLabel = DOMAIN_LABELS[finding.domain as RiskDomain] ?? finding.domain

  const isInsufficientData = finding.subdomain === "insufficient_data"

  return (
    <div className={`border rounded-lg overflow-hidden ${isInsufficientData ? "border-gray-200 bg-gray-50" : "border-gray-200 bg-white"}`}>
      <button
        className="w-full text-left px-4 py-3 flex items-start gap-3"
        onClick={() => setExpanded(e => !e)}
      >
        <span className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${dotCls}`} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-xs font-semibold px-1.5 py-0.5 rounded border ${severityCls}`}>
              {finding.severity}
            </span>
            <span className="text-xs text-gray-500 flex items-center gap-1">
              <DomainIcon className="w-3 h-3" />
              {domainLabel}
            </span>
            {finding.status === "ACKNOWLEDGED" && (
              <span className="text-xs text-blue-600 font-medium">Acknowledged</span>
            )}
            {finding.status === "IN_REMEDIATION" && (
              <span className="text-xs text-purple-600 font-medium">In Remediation</span>
            )}
          </div>
          <p className="text-sm font-medium text-gray-900 mt-1 leading-snug">{finding.title}</p>
          <div className="flex items-center gap-3 mt-1">
            <span className="text-xs text-gray-400">
              Detected {new Date(finding.firstDetectedAt).toLocaleDateString()}
            </span>
            {finding.evidenceCount > 0 && (
              <span className="text-xs text-gray-400">{finding.evidenceCount} evidence items</span>
            )}
            {finding.actionCount > 0 && (
              <span className="text-xs text-purple-500">{finding.actionCount} action{finding.actionCount > 1 ? "s" : ""}</span>
            )}
          </div>
        </div>
        <ChevronRight className={`w-4 h-4 text-gray-400 mt-0.5 flex-shrink-0 transition-transform ${expanded ? "rotate-90" : ""}`} />
      </button>

      {expanded && (
        <div className="px-4 pb-4 border-t border-gray-100">
          <p className="text-sm text-gray-700 mt-3 leading-relaxed">{finding.description}</p>

          {finding.regulatoryRef && (
            <div className="mt-3 bg-blue-50 border border-blue-100 rounded p-3">
              <p className="text-xs font-semibold text-blue-800 mb-1">Regulatory Reference — {finding.regulatoryRef}</p>
              <p className="text-xs text-blue-700 leading-relaxed">{finding.regulatoryNote}</p>
            </div>
          )}

          {isManagerOrAbove && !isInsufficientData && (
            <div className="mt-3 flex items-center gap-2">
              {finding.status === "OPEN" && (
                <button
                  onClick={() => onStatusChange(finding.id, "ACKNOWLEDGED")}
                  className="text-xs px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded font-medium transition-colors"
                >
                  Acknowledge
                </button>
              )}
              {["OPEN", "ACKNOWLEDGED"].includes(finding.status) && (
                <button
                  onClick={() => onStatusChange(finding.id, "IN_REMEDIATION")}
                  className="text-xs px-3 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded font-medium transition-colors"
                >
                  Mark In Remediation
                </button>
              )}
              {finding.status !== "RESOLVED" && (
                <button
                  onClick={() => onStatusChange(finding.id, "FALSE_POSITIVE")}
                  className="text-xs px-3 py-1.5 bg-gray-50 hover:bg-gray-100 text-gray-600 border border-gray-200 rounded font-medium transition-colors"
                >
                  False Positive
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function RiskIntelligenceClient({
  latestAssessment,
  openFindings,
  activeActionCount,
  isManagerOrAbove,
  orgId,
}: Props) {
  const router      = useRouter()
  const [pending, startTransition] = useTransition()
  const [analyzing, setAnalyzing]  = useState(false)
  const [findings, setFindings]    = useState(openFindings)

  const handleRunAnalysis = async () => {
    setAnalyzing(true)
    try {
      await fetch("/api/risk-intelligence/analyze", { method: "POST" })
      startTransition(() => router.refresh())
    } finally {
      setAnalyzing(false)
    }
  }

  const handleStatusChange = async (id: string, status: string) => {
    const res = await fetch("/api/risk-intelligence/findings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    })
    if (res.ok) {
      setFindings(prev =>
        prev.map(f => f.id === id ? { ...f, status } : f)
           .filter(f => ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"].includes(f.status))
      )
    }
  }

  // Filter out INFO/insufficient-data findings from main count
  const actionableFindings = findings.filter(f => f.severity !== "INFO")
  const infoFindings       = findings.filter(f => f.severity === "INFO")
  const criticalCount      = findings.filter(f => f.severity === "CRITICAL").length
  const highCount          = findings.filter(f => f.severity === "HIGH").length

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-6">

      {/* Top bar */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          {latestAssessment ? (
            <p className="text-sm text-gray-500">
              Last assessed {new Date(latestAssessment.assessedAt).toLocaleString()} ·{" "}
              {latestAssessment.scoredDomains} domain{latestAssessment.scoredDomains !== 1 ? "s" : ""} scored
              {latestAssessment.insufficientDataDomains > 0 && ` · ${latestAssessment.insufficientDataDomains} insufficient data`}
            </p>
          ) : (
            <p className="text-sm text-gray-500">No assessment run yet. Click Run Analysis to start.</p>
          )}
        </div>
        {isManagerOrAbove && (
          <button
            onClick={handleRunAnalysis}
            disabled={analyzing || pending}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${analyzing ? "animate-spin" : ""}`} />
            {analyzing ? "Analyzing…" : "Run Analysis"}
          </button>
        )}
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "Overall Score",   value: latestAssessment?.overallScore !== undefined && latestAssessment?.overallScore !== null ? String(latestAssessment.overallScore) : "—", color: scoreColor(latestAssessment?.overallScore ?? null) },
          { label: "Open Findings",   value: String(actionableFindings.length), color: actionableFindings.length > 0 ? "text-orange-600" : "text-emerald-600" },
          { label: "Critical",        value: String(criticalCount),  color: criticalCount > 0 ? "text-red-600" : "text-gray-500" },
          { label: "Active Actions",  value: String(activeActionCount), color: activeActionCount > 0 ? "text-purple-600" : "text-gray-500" },
        ].map(({ label, value, color }) => (
          <div key={label} className="bg-white border border-gray-200 rounded-lg p-4 text-center">
            <p className={`text-3xl font-bold ${color}`}>{value}</p>
            <p className="text-xs text-gray-500 mt-1">{label}</p>
          </div>
        ))}
      </div>

      {/* Domain scores grid */}
      {latestAssessment && latestAssessment.domainScores.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">Domain Scores</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {latestAssessment.domainScores.map(ds => (
              <DomainScoreCard key={ds.domain} ds={ds} />
            ))}
          </div>
          <p className="text-xs text-gray-400 mt-2">
            Scores are 0–100 (higher = better). Computed from operational data using deterministic statistical formulas; no AI is used in scoring.
          </p>
        </section>
      )}

      {/* Open findings */}
      <section>
        <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide mb-3">
          Risk Register — Open Findings
          {actionableFindings.length > 0 && (
            <span className="ml-2 text-xs font-normal text-gray-500 normal-case">
              {criticalCount > 0 && <span className="text-red-600 font-medium">{criticalCount} critical</span>}
              {criticalCount > 0 && highCount > 0 && ", "}
              {highCount > 0 && <span className="text-orange-600 font-medium">{highCount} high</span>}
            </span>
          )}
        </h2>

        {actionableFindings.length === 0 && !latestAssessment && (
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-8 text-center">
            <Activity className="w-8 h-8 text-gray-300 mx-auto mb-2" />
            <p className="text-sm text-gray-500">No assessment has been run yet.</p>
            {isManagerOrAbove && (
              <p className="text-xs text-gray-400 mt-1">Click "Run Analysis" to generate your first risk assessment.</p>
            )}
          </div>
        )}

        {actionableFindings.length === 0 && latestAssessment && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-6 flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
            <p className="text-sm text-emerald-800">No open risk findings. All detected conditions are within normal parameters.</p>
          </div>
        )}

        {actionableFindings.length > 0 && (
          <div className="space-y-2">
            {actionableFindings.map(f => (
              <FindingCard
                key={f.id}
                finding={f}
                isManagerOrAbove={isManagerOrAbove}
                onStatusChange={handleStatusChange}
              />
            ))}
          </div>
        )}

        {/* Insufficient-data notices collapsed at bottom */}
        {infoFindings.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-xs text-gray-400 hover:text-gray-600 flex items-center gap-1">
              <Info className="w-3 h-3" />
              {infoFindings.length} domain{infoFindings.length > 1 ? "s" : ""} with insufficient data
            </summary>
            <div className="mt-2 space-y-1">
              {infoFindings.map(f => (
                <div key={f.id} className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded px-3 py-2">
                  <span className="font-medium">{DOMAIN_LABELS[f.domain as RiskDomain] ?? f.domain}:</span>{" "}
                  {f.description}
                </div>
              ))}
            </div>
          </details>
        )}
      </section>

      {/* Disclaimer */}
      <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
        <p className="text-xs text-amber-800 leading-relaxed">
          <span className="font-semibold">Disclaimer:</span> Risk Intelligence scores and findings are generated from your operational data
          using statistical formulas. They are informational only and do not constitute legal, safety, or compliance advice.
          Regulatory references are provided for context; consult a qualified compliance professional for obligations specific
          to your jurisdiction and industry. No finding should be acted upon without independent verification.
        </p>
      </div>
    </div>
  )
}
