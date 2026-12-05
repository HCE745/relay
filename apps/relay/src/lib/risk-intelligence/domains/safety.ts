/**
 * SAFETY domain analyzer
 *
 * Measures workplace injury rates and concentration of safety-category issues.
 *
 * Data sufficiency: ≥ 5 total issues in 90-day window OR any recorded injury.
 *
 * Score formula (0–100, HIGHER = MORE OBSERVED RISK):
 *   injuryRisk     = clamp(injuryCount × 15, 0, 60)
 *   safetyRateRisk = clamp(safetyRate × 100 × 0.4, 0, 30)
 *   criticalRisk   = clamp(criticalSafetyCount × 8, 0, 20)
 *   score          = min(100, injuryRisk + safetyRateRisk + criticalRisk)
 *
 * Regulatory references are PRELIMINARY and UNVERIFIED until the authoritative
 * regulatory library is implemented. Do not rely on these for compliance decisions.
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"
import { clamp } from "../types"

const WINDOW_DAYS = 90
const MIN_ISSUES  = 5

export async function analyzeSafety(orgId: string): Promise<DomainResult> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const [totalIssueCount, safetyIssues, injuries] = await Promise.all([
    prisma.issue.count({
      where: { organizationId: orgId, createdAt: { gte: windowStart } },
    }),
    prisma.issue.findMany({
      where: { organizationId: orgId, category: "SAFETY", createdAt: { gte: windowStart } },
      select: { id: true, priority: true, status: true },
    }),
    prisma.injuryReport.findMany({
      where: { organizationId: orgId, createdAt: { gte: windowStart } },
      select: { id: true },
    }),
  ])

  const injuryCount         = injuries.length
  const safetyIssueCount    = safetyIssues.length
  const criticalSafetyCount = safetyIssues.filter(i => i.priority === "CRITICAL").length
  const dataPointCount      = totalIssueCount + injuryCount
  const dataSufficient      = totalIssueCount >= MIN_ISSUES || injuryCount > 0
  const safetyRate          = totalIssueCount > 0 ? safetyIssueCount / totalIssueCount : 0

  const rawSignals = {
    windowDays: WINDOW_DAYS,
    totalIssueCount, safetyIssueCount, criticalSafetyCount, injuryCount,
    safetyIssueRate: totalIssueCount > 0 ? safetyIssueCount / totalIssueCount : 0,
  }

  if (!dataSufficient) {
    return {
      domain: "SAFETY", score: null, dataSufficient: false, dataPointCount, rawSignals,
      findings: [{
        domain: "SAFETY", subdomain: "insufficient_data",
        dedupKey: `${orgId}:SAFETY:insufficient_data`,
        title: "Insufficient safety data",
        description: `Fewer than ${MIN_ISSUES} issues in the last ${WINDOW_DAYS} days. Safety analysis requires more operational history.`,
        severity: "INFO", dataSufficient: false, dataPointCount, confidenceScore: 1.0, rawSignals, evidenceIds: [],
      }],
    }
  }

  const injuryRisk     = clamp(injuryCount * 15, 0, 60)
  const safetyRateRisk = clamp(safetyRate * 100 * 0.4, 0, 30)
  const criticalRisk   = clamp(criticalSafetyCount * 8, 0, 20)
  const score          = Math.min(100, Math.round(injuryRisk + safetyRateRisk + criticalRisk))

  const findings: DetectedFinding[] = []

  if (injuryCount >= 1) {
    findings.push({
      domain: "SAFETY", subdomain: "recorded_injuries",
      dedupKey: `${orgId}:SAFETY:recorded_injuries`,
      title: `${injuryCount} workplace injur${injuryCount === 1 ? "y" : "ies"} recorded`,
      description: `${injuryCount} injur${injuryCount === 1 ? "y has" : "ies have"} been recorded in the last ${WINDOW_DAYS} days. Work-related injuries require investigation and may carry OSHA recordkeeping obligations under 29 CFR 1904. Consult your compliance officer for site-specific requirements.`,
      severity: injuryCount >= 3 ? "CRITICAL" : "HIGH",
      dataSufficient: true, dataPointCount: injuryCount, confidenceScore: 1.0,
      regulatoryRef: "29 CFR 1904.7",
      regulatoryNote: "PRELIMINARY — UNVERIFIED: 29 CFR 1904.7 addresses OSHA general recording criteria for work-related injuries. This reference has not been verified against current regulatory text. Consult a qualified compliance professional before making compliance decisions.",
      rawSignals,
      evidenceIds: injuries.map(i => ({ entityType: "InjuryReport", entityId: i.id })),
    })
  }

  if (safetyRate >= 0.20) {
    findings.push({
      domain: "SAFETY", subdomain: "safety_concentration",
      dedupKey: `${orgId}:SAFETY:safety_concentration`,
      title: `Safety issues represent ${Math.round(safetyRate * 100)}% of all incidents`,
      description: `${safetyIssueCount} of ${totalIssueCount} issues (${Math.round(safetyRate * 100)}%) in the last ${WINDOW_DAYS} days are categorized as Safety. High safety-category concentration indicates systemic risk requiring priority attention.`,
      severity: safetyRate >= 0.40 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: totalIssueCount, confidenceScore: 0.9,
      regulatoryRef: "29 CFR 1910",
      regulatoryNote: "PRELIMINARY — UNVERIFIED: 29 CFR 1910 covers OSHA General Industry Standards. This reference has not been verified against current regulatory text. Consult a qualified safety professional for site-specific obligations.",
      rawSignals,
      evidenceIds: safetyIssues.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  if (criticalSafetyCount >= 1) {
    findings.push({
      domain: "SAFETY", subdomain: "critical_safety",
      dedupKey: `${orgId}:SAFETY:critical_safety`,
      title: `${criticalSafetyCount} critical-priority safety issue${criticalSafetyCount > 1 ? "s" : ""} open`,
      description: `${criticalSafetyCount} safety issue${criticalSafetyCount > 1 ? "s" : ""} with CRITICAL priority recorded in the last ${WINDOW_DAYS} days. Critical safety issues require immediate investigation and corrective action.`,
      severity: "HIGH",
      dataSufficient: true, dataPointCount: criticalSafetyCount, confidenceScore: 1.0,
      regulatoryRef: "29 CFR 1910.132",
      regulatoryNote: "PRELIMINARY — UNVERIFIED: 29 CFR 1910.132 addresses PPE general requirements. This reference has not been verified against current regulatory text.",
      rawSignals,
      evidenceIds: safetyIssues.filter(i => i.priority === "CRITICAL").map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  return { domain: "SAFETY", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
