"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  AlertTriangle, ShieldAlert, Activity, TrendingUp, FileCheck,
  FileText, Zap, Clock, CheckCircle2, Info, RefreshCw,
  ArrowRight, Cpu, Factory, Repeat, Building2, Users
} from "lucide-react"
import { DOMAIN_LABELS, DOMAIN_DESCRIPTIONS, scoreLabel, type RiskDomain } from "@/lib/risk-intelligence/types"

type DomainScore = { domain: string; score: number | null; dataSufficient: boolean; dataPointCount: number }
type AiInterpretation = {
  executiveSummary?: string
  patterns?: string[]
  recommendations?: Array<{ priority: string; action: string; domain: string }>
  confidence?: string
  dataLimitations?: string[]
}

type Assessment = {
  id: string; assessedAt: string; overallScore: number | null
  scoredDomains: number; insufficientDataDomains: number
  totalFindings: number; criticalFindings: number
  aiInterpretation: AiInterpretation | null
  domainScores: DomainScore[]
}
type FindingSummary = {
  id: string; domain: string; subdomain: string | null; title: string
  description: string; severity: string; status: string
  firstDetectedAt: string; lastReaffirmedAt: string
  evidenceCount: number; regulatoryRef: string | null
}

interface Props {
  latestAssessment: Assessment | null
  criticalFindings: FindingSummary[]
  highFindings: FindingSummary[]
  staleCount: number
  activeActionCount: number
  orgId: string
}

const DOMAIN_ICONS: Record<string, React.ElementType> = {
  SAFETY: ShieldAlert, EQUIPMENT_HEALTH: Zap, RESPONSE_PERFORMANCE: Clock,
  ESCALATION_PATTERN: TrendingUp, SOP_COMPLIANCE: FileCheck, DOCUMENTATION_QUALITY: FileText,
  PRODUCTION_CONTINUITY: Factory, RECURRING_INCIDENTS: Repeat,
  FACILITY_INFRASTRUCTURE: Building2, EMPLOYEE_VOICE: Users, REGULATORY_AWARENESS: AlertTriangle,
}

function riskColor(score: number | null, variant: "text" | "bg" | "ring" = "text"): string {
  if (score === null) return variant === "text" ? "text-gray-400" : variant === "bg" ? "bg-gray-100" : "stroke-gray-300"
  if (score <= 25)   return variant === "text" ? "text-emerald-600" : variant === "bg" ? "bg-emerald-50" : "stroke-emerald-500"
  if (score <= 50)   return variant === "text" ? "text-yellow-600"  : variant === "bg" ? "bg-yellow-50"  : "stroke-yellow-500"
  if (score <= 75)   return variant === "text" ? "text-orange-600"  : variant === "bg" ? "bg-orange-50"  : "stroke-orange-500"
  return variant === "text" ? "text-red-600" : variant === "bg" ? "bg-red-50" : "stroke-red-500"
}

function FindingRow({ f }: { f: FindingSummary }) {
  const Icon = DOMAIN_ICONS[f.domain] ?? Activity
  const domainLabel = DOMAIN_LABELS[f.domain as RiskDomain] ?? f.domain
  const daysSince = Math.floor((Date.now() - new Date(f.firstDetectedAt).getTime()) / 86400000)

  return (
    <Link href={`/risk-intelligence/register/${f.id}`} className="flex items-start gap-3 p-4 hover:bg-gray-50 transition-colors border-b border-gray-100 last:border-0">
      <div className={`mt-0.5 w-2 h-2 rounded-full flex-shrink-0 ${f.severity === "CRITICAL" ? "bg-red-500" : "bg-orange-500"}`} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-gray-900 leading-snug truncate">{f.title}</p>
        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
          <span className="text-xs text-gray-500 flex items-center gap-1">
            <Icon className="w-3 h-3" />{domainLabel}
          </span>
          <span className="text-xs text-gray-400">{daysSince}d ago</span>
          {f.evidenceCount > 0 && <span className="text-xs text-gray-400">{f.evidenceCount} evidence</span>}
          {f.regulatoryRef && <span className="text-xs text-blue-600">⚑ {f.regulatoryRef}</span>}
        </div>
      </div>
      <span className={`text-xs px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${
        f.status === "OPEN" ? "bg-red-50 text-red-700" :
        f.status === "ACKNOWLEDGED" ? "bg-blue-50 text-blue-700" : "bg-purple-50 text-purple-700"
      }`}>{f.status.replace("_", " ")}</span>
    </Link>
  )
}

export function RiskOverviewClient({ latestAssessment, criticalFindings, highFindings, staleCount, activeActionCount, orgId }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [analyzing, setAnalyzing]  = useState(false)

  const handleRunAnalysis = async () => {
    setAnalyzing(true)
    try {
      await fetch("/api/risk-intelligence/analyze", { method: "POST" })
      startTransition(() => router.refresh())
    } finally { setAnalyzing(false) }
  }

  const ai = latestAssessment?.aiInterpretation
  const topDomains = latestAssessment?.domainScores
    .filter(d => d.dataSufficient && d.score !== null)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, 3) ?? []

  return (
    <div className="py-6 space-y-6">

      {/* Top bar */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          {latestAssessment ? (
            <p className="text-sm text-gray-500">
              Last assessed {new Date(latestAssessment.assessedAt).toLocaleString()} ·{" "}
              {latestAssessment.scoredDomains}/{latestAssessment.scoredDomains + latestAssessment.insufficientDataDomains} domains scored
            </p>
          ) : (
            <p className="text-sm text-gray-500">No assessment run yet.</p>
          )}
        </div>
        <button
          onClick={handleRunAnalysis} disabled={analyzing || pending}
          className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${analyzing ? "animate-spin" : ""}`} />
          {analyzing ? "Analyzing…" : "Run Analysis"}
        </button>
      </div>

      {/* Critical findings — ALWAYS first, before composite score */}
      {criticalFindings.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-red-600 flex items-center justify-between">
            <div className="flex items-center gap-2 text-white">
              <AlertTriangle className="w-4 h-4" />
              <span className="font-semibold text-sm">{criticalFindings.length} Critical Finding{criticalFindings.length > 1 ? "s" : ""} — Requires Immediate Attention</span>
            </div>
            <Link href="/risk-intelligence/register?severity=CRITICAL" className="text-xs text-red-100 hover:text-white flex items-center gap-1">
              View all <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div>
            {criticalFindings.map(f => <FindingRow key={f.id} f={f} />)}
          </div>
        </div>
      )}

      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          {
            label: "Composite Risk",
            value: latestAssessment?.overallScore !== null && latestAssessment?.overallScore !== undefined
              ? `${latestAssessment.overallScore}` : "—",
            sub: latestAssessment?.overallScore !== null && latestAssessment?.overallScore !== undefined
              ? scoreLabel(latestAssessment.overallScore) : "No data",
            color: riskColor(latestAssessment?.overallScore ?? null),
            note: "0–100; higher = more risk",
          },
          {
            label: "Critical Open",
            value: String(criticalFindings.length),
            sub: criticalFindings.length > 0 ? "Requires human authorization to close" : "None",
            color: criticalFindings.length > 0 ? "text-red-600" : "text-gray-400",
          },
          {
            label: "High Open",
            value: String(highFindings.length),
            sub: highFindings.length > 0 ? "Requires management review" : "None",
            color: highFindings.length > 0 ? "text-orange-600" : "text-gray-400",
          },
          {
            label: "Active Actions",
            value: String(activeActionCount),
            sub: activeActionCount > 0 ? "In progress" : "None",
            color: activeActionCount > 0 ? "text-purple-600" : "text-gray-400",
          },
        ].map(({ label, value, sub, color, note }) => (
          <div key={label} className="bg-white border border-gray-200 rounded-lg p-4 text-center">
            <p className={`text-3xl font-bold ${color}`}>{value}</p>
            <p className="text-xs font-medium text-gray-600 mt-1">{label}</p>
            <p className="text-xs text-gray-400 mt-0.5">{sub}</p>
            {note && <p className="text-xs text-gray-300 mt-0.5">{note}</p>}
          </div>
        ))}
      </div>

      {/* High-risk domains */}
      {topDomains.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Highest Risk Domains</h2>
            <Link href="/risk-intelligence/domains" className="text-xs text-indigo-600 hover:text-indigo-700 flex items-center gap-1">
              All domains <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {topDomains.map(d => {
              const Icon = DOMAIN_ICONS[d.domain] ?? Activity
              return (
                <Link key={d.domain} href={`/risk-intelligence/domains#${d.domain}`}
                  className="bg-white border border-gray-200 rounded-lg p-4 hover:border-gray-300 transition-colors">
                  <div className="flex items-center gap-2 mb-2">
                    <Icon className="w-4 h-4 text-gray-500" />
                    <span className="text-xs font-medium text-gray-700">{DOMAIN_LABELS[d.domain as RiskDomain] ?? d.domain}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-2xl font-bold ${riskColor(d.score)}`}>{d.score}</span>
                    <span className={`text-xs font-medium ${riskColor(d.score)}`}>{scoreLabel(d.score)}</span>
                  </div>
                  <div className={`mt-2 h-1.5 rounded-full bg-gray-100 overflow-hidden`}>
                    <div className={`h-full rounded-full ${
                      (d.score ?? 0) > 75 ? "bg-red-500" : (d.score ?? 0) > 50 ? "bg-orange-500" : (d.score ?? 0) > 25 ? "bg-yellow-500" : "bg-emerald-500"
                    }`} style={{ width: `${d.score ?? 0}%` }} />
                  </div>
                </Link>
              )
            })}
          </div>
        </div>
      )}

      {/* High findings */}
      {highFindings.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
            <span className="text-sm font-semibold text-gray-700">High Findings</span>
            <Link href="/risk-intelligence/register?severity=HIGH" className="text-xs text-indigo-600 hover:text-indigo-700 flex items-center gap-1">
              View all <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
          {highFindings.slice(0, 5).map(f => <FindingRow key={f.id} f={f} />)}
        </div>
      )}

      {/* AI executive summary */}
      {ai?.executiveSummary && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <Cpu className="w-4 h-4 text-indigo-600" />
            <span className="text-xs font-semibold text-indigo-700 uppercase tracking-wide">AI Interpretation</span>
            <span className="text-xs text-indigo-500">· Confidence: {ai.confidence} · Based on statistical aggregates only, no incident details</span>
          </div>
          <p className="text-sm text-indigo-900 leading-relaxed">{ai.executiveSummary}</p>
          {ai.patterns && ai.patterns.length > 0 && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ai.patterns.slice(0, 4).map((p, i) => (
                <div key={i} className="text-xs text-indigo-800 bg-indigo-100 rounded px-2 py-1">· {p}</div>
              ))}
            </div>
          )}
          {ai.dataLimitations && ai.dataLimitations.length > 0 && (
            <p className="text-xs text-indigo-500 mt-2">Data limitations: {ai.dataLimitations.join("; ")}</p>
          )}
        </div>
      )}

      {/* Stale findings notice */}
      {staleCount > 0 && (
        <div className="flex items-center gap-3 bg-yellow-50 border border-yellow-200 rounded-lg px-4 py-3">
          <Info className="w-4 h-4 text-yellow-600 flex-shrink-0" />
          <p className="text-sm text-yellow-800">
            <span className="font-medium">{staleCount} findings are STALE</span> — not detected in the latest assessment but not yet verified as resolved.{" "}
            <Link href="/risk-intelligence/register?status=STALE" className="underline">Review stale findings</Link>
          </p>
        </div>
      )}

      {/* Empty state */}
      {!latestAssessment && (
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-10 text-center">
          <ShieldAlert className="w-10 h-10 text-gray-300 mx-auto mb-3" />
          <p className="text-sm text-gray-600 font-medium">No assessments yet</p>
          <p className="text-xs text-gray-400 mt-1">Click "Run Analysis" to generate your first risk assessment across 11 operational domains.</p>
        </div>
      )}

      {/* Disclaimer */}
      <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
        <p className="text-xs text-amber-800 leading-relaxed">
          <span className="font-semibold">Disclaimer:</span> Risk Intelligence scores (0–100, higher = more observed risk) and findings are generated
          from your operational data using deterministic statistical formulas. They are informational only and do not constitute legal, safety, or
          compliance advice. Regulatory references are <strong>PRELIMINARY and UNVERIFIED</strong>. No finding should be acted upon without independent
          professional verification. Risk Intelligence is distinct from Relay's HealthScore feature (where higher = better).
        </p>
      </div>
    </div>
  )
}
