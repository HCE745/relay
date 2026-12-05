"use client"

import { useState, useCallback } from "react"
import { ChevronDown, ChevronRight, AlertTriangle, CheckCircle2, Loader2, Info, FileText, Download, Building2 } from "lucide-react"
import { DOMAIN_LABELS, scoreLabel, FORMULA_VERSION as CURRENT_FV, type RiskDomain } from "@/lib/risk-intelligence/types"
import type { ReportType } from "@/lib/risk-intelligence/risk-report-pdf"
import { REPORT_TYPE_LABELS } from "@/lib/risk-intelligence/risk-report-pdf"

type DomainScore = { domain: string; score: number | null; dataSufficient: boolean }
type AiInterpretation = {
  executiveSummary?: string
  patterns?: string[]
  contributingFactors?: string[]
  potentialConsequences?: string[]
  recommendations?: Array<{ priority: string; action: string; domain: string }>
  confidence?: string
  dataLimitations?: string[]
}

type Assessment = {
  id: string; assessedAt: string; overallScore: number | null
  totalFindings: number; criticalFindings: number
  formulaVersion: number; assessmentStatus: string; triggerReason: string
  aiInterpretation: Record<string, unknown> | null; aiTokensUsed: number | null
  domainScores: DomainScore[]
}

type Location = { id: string; name: string }

interface Props {
  assessments: Assessment[]
  currentFormulaVersion: number
  inProgress: boolean
  nextAt: string | null
  lastAt: string | null
  locations: Location[]
}

function scoreColor(score: number | null): string {
  if (score === null) return "text-gray-400"
  if (score <= 25)   return "text-emerald-600"
  if (score <= 50)   return "text-yellow-600"
  if (score <= 75)   return "text-orange-600"
  return "text-red-600"
}

function StatusBadge({ status }: { status: string }) {
  if (status === "COMPLETE") return <span className="text-xs text-emerald-600 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">Complete</span>
  if (status === "RUNNING")  return <span className="text-xs text-blue-600 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin" />Running</span>
  if (status === "FAILED")   return <span className="text-xs text-red-600 bg-red-50 border border-red-200 rounded px-1.5 py-0.5">Failed</span>
  return <span className="text-xs text-gray-500 bg-gray-50 border border-gray-200 rounded px-1.5 py-0.5">{status}</span>
}

const REPORT_TYPES: ReportType[] = ["EXECUTIVE", "REGISTER", "REGULATORY", "ACTIONS", "FACILITY"]

function ReportPanel({ assessmentId, locations }: { assessmentId: string; locations: Location[] }) {
  const [generating, setGenerating] = useState<ReportType | null>(null)
  const [error, setError]           = useState<string | null>(null)
  const [locationId, setLocationId] = useState<string>(locations[0]?.id ?? "")

  const generate = useCallback(async (reportType: ReportType) => {
    if (generating) return
    setGenerating(reportType)
    setError(null)

    const body: Record<string, string> = { reportType, assessmentId }
    if (reportType === "FACILITY") {
      if (!locationId) { setError("Select a location for the Facility report."); setGenerating(null); return }
      body.locationId = locationId
    }

    try {
      const res = await fetch("/api/risk-intelligence/reports/generate", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(body),
      })

      if (!res.ok) {
        const j = await res.json().catch(() => ({})) as { error?: string }
        setError(j.error ?? "Report generation failed.")
        return
      }

      // Trigger browser download
      const blob = await res.blob()
      const cd   = res.headers.get("Content-Disposition") ?? ""
      const match = cd.match(/filename="([^"]+)"/)
      const filename = match ? match[1] : `relay-risk-report.pdf`

      const url  = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href     = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError("Network error generating report.")
    } finally {
      setGenerating(null)
    }
  }, [assessmentId, generating, locationId])

  return (
    <div className="border-t border-gray-100 px-5 py-4 bg-gray-50/50">
      <div className="flex items-center gap-2 mb-3">
        <FileText className="w-4 h-4 text-gray-400" />
        <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Generate Report</p>
      </div>

      {/* Facility location picker */}
      {locations.length > 0 && (
        <div className="flex items-center gap-2 mb-3">
          <Building2 className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
          <label className="text-xs text-gray-500">Facility scope:</label>
          <select
            value={locationId}
            onChange={e => setLocationId(e.target.value)}
            className="text-xs border border-gray-200 rounded px-2 py-1 bg-white focus:outline-none focus:ring-1 focus:ring-red-300 max-w-xs"
          >
            {locations.map(l => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
          <span className="text-xs text-gray-400">(used for Facility report only)</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {REPORT_TYPES.map(type => {
          const isLoading = generating === type
          const disabled  = !!generating
          return (
            <button
              key={type}
              onClick={() => generate(type)}
              disabled={disabled}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                disabled
                  ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed"
                  : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50 hover:border-gray-300"
              }`}
            >
              {isLoading
                ? <><Loader2 className="w-3 h-3 animate-spin" />Generating…</>
                : <><Download className="w-3 h-3" />{REPORT_TYPE_LABELS[type]}</>
              }
            </button>
          )
        })}
      </div>

      {error && (
        <p className="mt-2 text-xs text-red-600 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5" />{error}
        </p>
      )}

      <p className="mt-2 text-xs text-gray-400">
        Reports are generated from this assessment&apos;s data and downloaded as PDF. Historical assessments use their own findings — current data is not substituted.
      </p>
    </div>
  )
}

function AssessmentRow({ a, currentFV, locations }: { a: Assessment; currentFV: number; locations: Location[] }) {
  const [expanded,     setExpanded]     = useState(false)
  const [showReports,  setShowReports]  = useState(false)
  const ai = a.aiInterpretation as AiInterpretation | null
  const isOldVersion = a.formulaVersion !== currentFV
  const canReport    = a.assessmentStatus === "COMPLETE"

  return (
    <div className={`bg-white border rounded-xl overflow-hidden ${isOldVersion ? "border-amber-200 bg-amber-50/30" : "border-gray-200"}`}>
      <button
        onClick={() => setExpanded(v => !v)}
        className="w-full text-left px-5 py-4 flex items-center gap-4 hover:bg-gray-50 transition-colors"
      >
        <span className="text-gray-400">{expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm font-medium text-gray-900">
              {new Date(a.assessedAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
            </span>
            <StatusBadge status={a.assessmentStatus} />
            {isOldVersion && (
              <span className="text-xs text-amber-700 bg-amber-100 border border-amber-200 rounded px-1.5 py-0.5">
                v{a.formulaVersion} — inverted scale
              </span>
            )}
            <span className="text-xs text-gray-400 capitalize">{a.triggerReason.replace("_", " ")}</span>
          </div>
        </div>
        <div className="flex items-center gap-6 flex-shrink-0 text-right">
          {a.overallScore !== null && (
            <div>
              <p className={`text-xl font-bold ${scoreColor(a.overallScore)}`}>{a.overallScore}</p>
              <p className="text-xs text-gray-400">{scoreLabel(a.overallScore)}</p>
            </div>
          )}
          <div className="text-xs text-gray-600 space-y-0.5">
            <p>{a.totalFindings} findings</p>
            {a.criticalFindings > 0 && <p className="text-red-600 font-medium">{a.criticalFindings} critical</p>}
          </div>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-gray-100 px-5 py-4 space-y-5">

          {ai?.executiveSummary && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-4">
              <p className="text-xs font-semibold text-indigo-700 uppercase tracking-wide mb-2">AI Executive Summary</p>
              <p className="text-sm text-indigo-900 leading-relaxed">{ai.executiveSummary}</p>
              {ai.confidence && <p className="text-xs text-indigo-500 mt-2">Confidence: {ai.confidence}</p>}
              {a.aiTokensUsed && <p className="text-xs text-indigo-400">{a.aiTokensUsed} tokens</p>}
            </div>
          )}

          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Domain Scores</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {a.domainScores.map(d => (
                <div key={d.domain} className="bg-gray-50 rounded px-3 py-2">
                  <p className="text-xs text-gray-500 truncate">{DOMAIN_LABELS[d.domain as RiskDomain] ?? d.domain}</p>
                  <p className={`text-sm font-semibold ${scoreColor(d.score)}`}>
                    {d.score !== null ? d.score : "—"}
                    {d.score !== null && <span className="text-xs font-normal ml-1">{scoreLabel(d.score)}</span>}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {ai?.patterns && ai.patterns.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Identified Patterns</p>
              <ul className="space-y-1">
                {ai.patterns.map((p, i) => (
                  <li key={i} className="text-sm text-gray-700 flex items-start gap-2">
                    <span className="text-indigo-400 mt-0.5">•</span>{p}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ai?.recommendations && ai.recommendations.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Recommendations</p>
              <div className="space-y-2">
                {ai.recommendations.map((r, i) => (
                  <div key={i} className="bg-white border border-gray-200 rounded px-3 py-2">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${
                        r.priority === "HIGH" ? "bg-red-100 text-red-700" :
                        r.priority === "MEDIUM" ? "bg-yellow-100 text-yellow-700" :
                        "bg-gray-100 text-gray-600"
                      }`}>{r.priority}</span>
                      <span className="text-xs text-gray-400">{DOMAIN_LABELS[r.domain as RiskDomain] ?? r.domain}</span>
                    </div>
                    <p className="text-sm text-gray-800">{r.action}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {ai?.dataLimitations && ai.dataLimitations.length > 0 && (
            <div className="flex items-start gap-2 text-xs text-gray-500">
              <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
              <p>{ai.dataLimitations.join(" · ")}</p>
            </div>
          )}

          {!ai && a.assessmentStatus === "COMPLETE" && (
            <p className="text-xs text-gray-400 italic">No AI interpretation for this assessment.</p>
          )}

          {/* Reports toggle */}
          {canReport && (
            <div>
              <button
                onClick={() => setShowReports(v => !v)}
                className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-700 font-medium"
              >
                <FileText className="w-3.5 h-3.5" />
                {showReports ? "Hide reports" : "Generate reports"}
              </button>
            </div>
          )}
        </div>
      )}

      {showReports && canReport && (
        <ReportPanel assessmentId={a.id} locations={locations} />
      )}
    </div>
  )
}

export function AssessmentsClient({ assessments, currentFormulaVersion, inProgress, nextAt, lastAt, locations }: Props) {
  const v2 = assessments.filter(a => a.formulaVersion === currentFormulaVersion)
  const v1 = assessments.filter(a => a.formulaVersion !== currentFormulaVersion)

  return (
    <div className="py-6 space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-gray-900">Assessments & Reports</h1>
        <p className="text-sm text-gray-500 mt-1">
          {assessments.length} total · {v2.length} current version
          {lastAt && ` · Last run ${new Date(lastAt).toLocaleDateString()}`}
          {nextAt && ` · Next scheduled ${new Date(nextAt).toLocaleDateString()}`}
        </p>
      </div>

      {inProgress && (
        <div className="flex items-center gap-3 bg-blue-50 border border-blue-200 rounded-xl px-5 py-4">
          <Loader2 className="w-5 h-5 text-blue-600 animate-spin flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-blue-900">Assessment in progress</p>
            <p className="text-xs text-blue-600">Running all 11 domain analyzers. Results will appear when complete.</p>
          </div>
        </div>
      )}

      {v1.length > 0 && (
        <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
          <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
          <p className="text-xs text-amber-800">
            {v1.length} assessment{v1.length > 1 ? "s" : ""} used FORMULA_VERSION 1 (inverted scale — higher was better).
            These are shown below for reference but cannot be compared with current assessments (FORMULA_VERSION {currentFormulaVersion}: higher = more risk).
          </p>
        </div>
      )}

      {assessments.length === 0 && !inProgress && (
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-10 text-center">
          <CheckCircle2 className="w-8 h-8 text-gray-300 mx-auto mb-3" />
          <p className="text-sm text-gray-500">No assessments yet. The first assessment will run on the next scheduled cycle.</p>
        </div>
      )}

      <div className="space-y-3">
        {assessments.map(a => (
          <AssessmentRow key={a.id} a={a} currentFV={currentFormulaVersion} locations={locations} />
        ))}
      </div>

      <div className="bg-gray-50 border border-gray-200 rounded-lg px-4 py-3">
        <p className="text-xs text-gray-500">
          Assessments run weekly or on demand. Each assessment runs all 11 domain analyzers independently,
          then generates an AI interpretation using aggregated statistics only (no raw user data). Results
          are immutable after completion — a new assessment does not overwrite previous ones.
          Reports can be generated from any completed assessment; they always use that assessment&apos;s
          recorded data, not substituted current data.
        </p>
      </div>
    </div>
  )
}
