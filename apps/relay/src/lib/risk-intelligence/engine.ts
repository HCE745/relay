/**
 * Risk Intelligence statistical analysis engine.
 *
 * All scoring is deterministic: given the same underlying data the same
 * scores are produced.  No AI is called in this phase.
 *
 * The engine runs per organization, computes six domain scores, persists
 * findings via the registry (deduplication + stale auto-resolve), and
 * writes a RiskAssessment snapshot for the dashboard.
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult } from "./types"
import { FORMULA_VERSION, STALE_FINDING_DAYS, ALL_DOMAINS } from "./types"
import { analyzeSafety }                from "./domains/safety"
import { analyzeEquipmentHealth }       from "./domains/equipment"
import { analyzeResponsePerformance }   from "./domains/response"
import { analyzeEscalationPattern }     from "./domains/escalation"
import { analyzeSopCompliance }         from "./domains/sop"
import { analyzeDocumentationQuality }  from "./domains/documentation"
import { upsertFindingsFromDomain, autoResolveStaleFindings } from "./registry"

export async function runRiskAnalysis(
  orgId: string,
  triggerReason: "cron" | "manual" | "demo" = "cron",
): Promise<{ assessmentId: string; overallScore: number | null; domainResults: DomainResult[] }> {
  const domainResults: DomainResult[] = await Promise.all([
    analyzeSafety(orgId),
    analyzeEquipmentHealth(orgId),
    analyzeResponsePerformance(orgId),
    analyzeEscalationPattern(orgId),
    analyzeSopCompliance(orgId),
    analyzeDocumentationQuality(orgId),
  ])

  // Persist findings for each domain (dedup + upsert)
  for (const result of domainResults) {
    await upsertFindingsFromDomain(orgId, result)
  }

  // Auto-resolve findings that were not reaffirmed this run
  await autoResolveStaleFindings(orgId, STALE_FINDING_DAYS)

  // Compute overall score = mean of domains with sufficient data
  const scoredDomains = domainResults.filter(d => d.dataSufficient && d.score !== null)
  const insufficientDomains = domainResults.filter(d => !d.dataSufficient)

  const overallScore =
    scoredDomains.length > 0
      ? Math.round(scoredDomains.reduce((s, d) => s + d.score!, 0) / scoredDomains.length)
      : null

  // Count open findings from DB (freshly upserted)
  const [totalFindings, criticalFindings] = await Promise.all([
    prisma.riskFinding.count({
      where: { organizationId: orgId, status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] } },
    }),
    prisma.riskFinding.count({
      where: { organizationId: orgId, severity: "CRITICAL", status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] } },
    }),
  ])

  // Write assessment snapshot
  const assessment = await prisma.riskAssessment.create({
    data: {
      organizationId:          orgId,
      overallScore,
      scoredDomains:           scoredDomains.length,
      insufficientDataDomains: insufficientDomains.length,
      totalFindings,
      criticalFindings,
      formulaVersion:          FORMULA_VERSION,
      triggerReason,
      domainScores: {
        create: domainResults.map(d => ({
          organizationId: orgId,
          domain:         d.domain,
          score:          d.score,
          dataSufficient: d.dataSufficient,
          dataPointCount: d.dataPointCount,
          rawSignals:     d.rawSignals as object,
          formulaVersion: FORMULA_VERSION,
        })),
      },
    },
  })

  return { assessmentId: assessment.id, overallScore, domainResults }
}
