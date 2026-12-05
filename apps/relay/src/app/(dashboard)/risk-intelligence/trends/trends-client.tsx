"use client"

import { Info, TrendingUp, TrendingDown, Minus } from "lucide-react"
import { DOMAIN_LABELS, scoreLabel, type RiskDomain } from "@/lib/risk-intelligence/types"

type DomainScore = { domain: string; score: number | null; dataSufficient: boolean }
type Assessment  = {
  id: string; assessedAt: string; overallScore: number | null; totalFindings: number
  criticalFindings: number; formulaVersion: number; domainScores: DomainScore[]
}

interface Props {
  assessments: Assessment[]
  hasIncompatibleHistory: boolean
  currentFormulaVersion: number
}

function sparklinePath(values: (number | null)[], w = 200, h = 40): string {
  const pts = values.filter((v): v is number => v !== null)
  if (pts.length < 2) return ""
  const min = Math.min(...pts), max = Math.max(...pts)
  const range = max - min || 1
  const step  = w / (pts.length - 1)
  return pts.map((v, i) => {
    const x = i * step
    const y = h - ((v - min) / range) * (h - 4) - 2
    return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`
  }).join(" ")
}

function trendIcon(values: (number | null)[]) {
  const pts = values.filter((v): v is number => v !== null)
  if (pts.length < 2) return <Minus className="w-3 h-3 text-gray-400" />
  const delta = pts[pts.length - 1] - pts[0]
  if (delta > 5)  return <TrendingUp   className="w-3 h-3 text-red-500" />
  if (delta < -5) return <TrendingDown className="w-3 h-3 text-emerald-500" />
  return <Minus className="w-3 h-3 text-gray-400" />
}

export function TrendsClient({ assessments, hasIncompatibleHistory, currentFormulaVersion }: Props) {
  if (assessments.length === 0) {
    return (
      <div className="py-6 space-y-4">
        <h1 className="text-lg font-semibold text-gray-900">Patterns & Trends</h1>
        {hasIncompatibleHistory ? (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-5">
            <p className="text-sm text-amber-800 font-medium">Historical data not comparable</p>
            <p className="text-sm text-amber-700 mt-1">
              Previous assessments used FORMULA_VERSION 1 (inverted scale: higher = better).
              Current assessments use FORMULA_VERSION {currentFormulaVersion} (higher = more risk).
              These cannot be directly compared. Trends will appear as more FORMULA_VERSION {currentFormulaVersion} assessments accumulate.
            </p>
          </div>
        ) : (
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-10 text-center">
            <p className="text-sm text-gray-500">No assessment history yet. Run at least 2 assessments to see trends.</p>
          </div>
        )}
      </div>
    )
  }

  // Collect all domains seen across assessments
  const allDomains = Array.from(new Set(assessments.flatMap(a => a.domainScores.map(d => d.domain))))

  return (
    <div className="py-6 space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-gray-900">Patterns & Trends</h1>
        <p className="text-sm text-gray-500 mt-1">
          {assessments.length} assessment{assessments.length > 1 ? "s" : ""} · FORMULA_VERSION {currentFormulaVersion} only
          {hasIncompatibleHistory && " · Earlier v1 assessments omitted (incompatible scale)"}
        </p>
      </div>

      {hasIncompatibleHistory && (
        <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
          <Info className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
          <p className="text-xs text-amber-800">
            Earlier assessments (FORMULA_VERSION 1) used an inverted scale (higher = better) and are excluded from trend charts.
            Only FORMULA_VERSION {currentFormulaVersion} assessments are shown.
          </p>
        </div>
      )}

      {/* Overall composite trend */}
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-gray-700 mb-1">Composite Risk Score Over Time</h2>
        <p className="text-xs text-gray-400 mb-4">0 = no observed risk · 100 = maximum observed risk · higher = more risk</p>

        {assessments.length >= 2 ? (
          <div className="overflow-x-auto">
            <div className="min-w-[400px]">
              <svg viewBox={`0 0 ${Math.max(400, assessments.length * 50)} 80`} className="w-full h-20">
                {/* Grid lines */}
                {[0, 25, 50, 75, 100].map(y => (
                  <g key={y}>
                    <line x1="0" x2="100%" y1={80 - y * 0.72} y2={80 - y * 0.72} stroke="#f3f4f6" strokeWidth="1" />
                    <text x="2" y={80 - y * 0.72 - 2} fontSize="6" fill="#9ca3af">{y}</text>
                  </g>
                ))}
                {/* Score line */}
                <path
                  d={sparklinePath(assessments.map(a => a.overallScore), Math.max(400, assessments.length * 50) - 20, 72)}
                  fill="none" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                />
                {/* Data points */}
                {assessments.map((a, i) => {
                  if (a.overallScore === null) return null
                  const x = (i / Math.max(assessments.length - 1, 1)) * (Math.max(400, assessments.length * 50) - 20)
                  const y = 80 - ((a.overallScore / 100) * 72) - 4
                  return (
                    <circle key={a.id} cx={x} cy={y} r="3"
                      fill={a.overallScore > 75 ? "#ef4444" : a.overallScore > 50 ? "#f97316" : a.overallScore > 25 ? "#eab308" : "#10b981"}
                    />
                  )
                })}
              </svg>

              <div className="flex justify-between text-xs text-gray-400 mt-1">
                <span>{new Date(assessments[0].assessedAt).toLocaleDateString()}</span>
                <span>{new Date(assessments[assessments.length - 1].assessedAt).toLocaleDateString()}</span>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-gray-400">Need at least 2 assessments for a trend line.</p>
        )}
      </div>

      {/* Domain sparklines */}
      <div>
        <h2 className="text-sm font-semibold text-gray-700 mb-3">Domain Trends</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {allDomains.map(domain => {
            const values = assessments.map(a => a.domainScores.find(d => d.domain === domain)?.score ?? null)
            const latest = values.filter((v): v is number => v !== null).at(-1)
            const path   = sparklinePath(values, 160, 32)

            return (
              <div key={domain} className="bg-white border border-gray-200 rounded-lg p-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-gray-700">{DOMAIN_LABELS[domain as RiskDomain] ?? domain}</span>
                    {trendIcon(values)}
                  </div>
                  {path && (
                    <svg viewBox="0 0 160 32" className="w-32 h-8 mt-1">
                      <path d={path} fill="none" stroke="#6366f1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </div>
                <div className="text-right flex-shrink-0">
                  {latest !== undefined ? (
                    <>
                      <p className={`text-lg font-bold ${
                        latest > 75 ? "text-red-600" : latest > 50 ? "text-orange-600" : latest > 25 ? "text-yellow-600" : "text-emerald-600"
                      }`}>{latest}</p>
                      <p className="text-xs text-gray-400">{scoreLabel(latest)}</p>
                    </>
                  ) : <p className="text-xs text-gray-400">No data</p>}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Findings trend */}
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-gray-700 mb-3">Active Findings History</h2>
        <div className="overflow-x-auto">
          <table className="text-xs w-full">
            <thead>
              <tr className="border-b border-gray-100">
                <th className="text-left text-gray-500 pb-2 font-medium">Date</th>
                <th className="text-right text-gray-500 pb-2 font-medium">Total</th>
                <th className="text-right text-gray-500 pb-2 font-medium">Critical</th>
                <th className="text-right text-gray-500 pb-2 font-medium">Score</th>
              </tr>
            </thead>
            <tbody>
              {[...assessments].reverse().slice(0, 20).map(a => (
                <tr key={a.id} className="border-b border-gray-50">
                  <td className="py-1.5 text-gray-600">{new Date(a.assessedAt).toLocaleDateString()}</td>
                  <td className="py-1.5 text-right text-gray-700">{a.totalFindings}</td>
                  <td className={`py-1.5 text-right ${a.criticalFindings > 0 ? "text-red-600 font-medium" : "text-gray-500"}`}>
                    {a.criticalFindings}
                  </td>
                  <td className="py-1.5 text-right text-gray-700">{a.overallScore ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
