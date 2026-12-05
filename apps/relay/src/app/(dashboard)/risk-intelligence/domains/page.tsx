import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { DOMAIN_LABELS, DOMAIN_DESCRIPTIONS, scoreLabel, ALL_DOMAINS, type RiskDomain } from "@/lib/risk-intelligence/types"
import Link from "next/link"
import { Activity, ShieldAlert, Zap, Clock, TrendingUp, FileCheck, FileText, Factory, Repeat, Building2, Users, AlertTriangle } from "lucide-react"

export const dynamic = "force-dynamic"

const DOMAIN_ICONS: Record<string, React.ElementType> = {
  SAFETY: ShieldAlert, EQUIPMENT_HEALTH: Zap, RESPONSE_PERFORMANCE: Clock,
  ESCALATION_PATTERN: TrendingUp, SOP_COMPLIANCE: FileCheck, DOCUMENTATION_QUALITY: FileText,
  PRODUCTION_CONTINUITY: Factory, RECURRING_INCIDENTS: Repeat,
  FACILITY_INFRASTRUCTURE: Building2, EMPLOYEE_VOICE: Users, REGULATORY_AWARENESS: AlertTriangle,
}

function riskColor(score: number | null): string {
  if (score === null) return "text-gray-400"
  if (score <= 25)   return "text-emerald-600"
  if (score <= 50)   return "text-yellow-600"
  if (score <= 75)   return "text-orange-600"
  return "text-red-600"
}

function riskBarColor(score: number | null): string {
  if (score === null || score <= 25) return "bg-emerald-500"
  if (score <= 50) return "bg-yellow-500"
  if (score <= 75) return "bg-orange-500"
  return "bg-red-500"
}

export default async function DomainsPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  const latestAssessment = await prisma.riskAssessment.findFirst({
    where:   { organizationId: session.organizationId, assessmentStatus: "COMPLETE" },
    orderBy: { assessedAt: "desc" },
    include: { domainScores: true },
  })

  const scoreMap = new Map<string, { score: number | null; dataSufficient: boolean; dataPointCount: number }>()
  for (const ds of latestAssessment?.domainScores ?? []) {
    scoreMap.set(ds.domain, { score: ds.score, dataSufficient: ds.dataSufficient, dataPointCount: ds.dataPointCount })
  }

  // Active findings per domain
  const findingCounts = await prisma.riskFinding.groupBy({
    by: ["domain"],
    where: { organizationId: session.organizationId, status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] }, severity: { not: "INFO" } },
    _count: { id: true },
  })
  const findingMap = new Map(findingCounts.map(f => [f.domain, f._count.id]))

  return (
    <div className="py-6 space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-gray-900">Risk Domains</h1>
        <p className="text-sm text-gray-500 mt-1">
          11 analytical domains · scores 0–100 · higher = more observed risk · FORMULA_VERSION 2
          {latestAssessment && ` · Last assessed ${new Date(latestAssessment.assessedAt).toLocaleDateString()}`}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {ALL_DOMAINS.map(domain => {
          const info   = scoreMap.get(domain)
          const score  = info?.score ?? null
          const count  = findingMap.get(domain) ?? 0
          const Icon   = DOMAIN_ICONS[domain] ?? Activity
          const label  = DOMAIN_LABELS[domain as RiskDomain]
          const desc   = DOMAIN_DESCRIPTIONS[domain as RiskDomain]

          return (
            <div key={domain} id={domain} className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Icon className="w-5 h-5 text-gray-500 flex-shrink-0" />
                  <span className="text-sm font-semibold text-gray-900">{label}</span>
                </div>
                <div className="text-right flex-shrink-0">
                  {score !== null ? (
                    <>
                      <span className={`text-2xl font-bold ${riskColor(score)}`}>{score}</span>
                      <span className={`text-xs font-medium ml-1 ${riskColor(score)}`}>{scoreLabel(score)}</span>
                    </>
                  ) : (
                    <span className="text-sm text-gray-400">No data</span>
                  )}
                </div>
              </div>

              {score !== null && (
                <div className="mt-3 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${riskBarColor(score)}`} style={{ width: `${score}%` }} />
                </div>
              )}

              <p className="text-xs text-gray-500 mt-2 leading-relaxed">{desc}</p>

              <div className="flex items-center justify-between mt-3 pt-3 border-t border-gray-100">
                <div className="text-xs text-gray-400">
                  {info ? `${info.dataPointCount} data pts` : "Insufficient data"}
                </div>
                {count > 0 && (
                  <Link href={`/risk-intelligence/register?domain=${domain}`}
                    className="text-xs text-indigo-600 hover:text-indigo-700 font-medium">
                    {count} active finding{count > 1 ? "s" : ""}
                  </Link>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">
        <p className="text-xs text-amber-800">
          Scores use deterministic statistical formulas (FORMULA_VERSION 2). A score of 0 means no observed risk signals in the measurement window; it does not mean zero actual risk. Domains with insufficient data show no score; this is not evidence of low risk. Scores from assessments run before this version (FORMULA_VERSION 1) used an inverted scale and cannot be directly compared.
        </p>
      </div>
    </div>
  )
}
