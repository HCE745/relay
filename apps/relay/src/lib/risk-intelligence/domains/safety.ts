/**
 * SAFETY domain analyzer
 *
 * Measures workplace injury rates and concentration of safety-category issues.
 *
 * Regulatory reference:
 *   29 CFR 1904 — OSHA Recordkeeping and Reporting Occupational Injuries and Illnesses
 *   29 CFR 1904.5 — Determination of work-relatedness
 *   29 CFR 1904.7 — General recording criteria
 *
 * Data sufficiency threshold: ≥ 5 total issues in the 90-day window OR any
 * recorded injury. Below threshold, score is null and severity is INFO.
 *
 * Score formula (0–100, higher = better):
 *   base = 100
 *   - injuryPenalty     = clamp(injuryCount × 15, 0, 60)
 *   - safetyRatePenalty = clamp((safetyIssueCount / totalIssueCount) × 100 × 0.4, 0, 30)
 *   - criticalPenalty   = clamp(criticalSafetyCount × 8, 0, 20)
 *   score = max(0, base - sum of penalties)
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
      where: {
        organizationId: orgId,
        category:       "SAFETY",
        createdAt:      { gte: windowStart },
      },
      select: { id: true, priority: true, status: true },
    }),
    prisma.injuryReport.findMany({
      where: { organizationId: orgId, createdAt: { gte: windowStart } },
      select: { id: true },
    }),
  ])

  const injuryCount          = injuries.length
  const safetyIssueCount     = safetyIssues.length
  const criticalSafetyCount  = safetyIssues.filter(i => i.priority === "CRITICAL").length
  const dataPointCount       = totalIssueCount + injuryCount

  const dataSufficient = totalIssueCount >= MIN_ISSUES || injuryCount > 0

  const rawSignals = {
    windowDays:           WINDOW_DAYS,
    totalIssueCount,
    safetyIssueCount,
    criticalSafetyCount,
    injuryCount,
    safetyIssueRate: totalIssueCount > 0 ? safetyIssueCount / totalIssueCount : 0,
  }

  if (!dataSufficient) {
    return {
      domain:         "SAFETY",
      score:          null,
      dataSufficient: false,
      dataPointCount,
      rawSignals,
      findings:       [{
        domain:          "SAFETY",
        subdomain:       "insufficient_data",
        dedupKey:        `${orgId}:SAFETY:insufficient_data`,
        title:           "Insufficient safety data",
        description:     `Fewer than ${MIN_ISSUES} issues recorded in the last ${WINDOW_DAYS} days. Safety analysis requires more operational history.`,
        severity:        "INFO",
        dataSufficient:  false,
        dataPointCount,
        confidenceScore: 1.0,
        rawSignals,
        evidenceIds:     [],
      }],
    }
  }

  const injuryPenalty     = clamp(injuryCount * 15, 0, 60)
  const safetyRatePenalty = clamp((safetyIssueCount / Math.max(totalIssueCount, 1)) * 100 * 0.4, 0, 30)
  const criticalPenalty   = clamp(criticalSafetyCount * 8, 0, 20)
  const score             = Math.max(0, Math.round(100 - injuryPenalty - safetyRatePenalty - criticalPenalty))

  const findings: DetectedFinding[] = []

  if (injuryCount >= 1) {
    const severity = injuryCount >= 3 ? "CRITICAL" : "HIGH"
    findings.push({
      domain:          "SAFETY",
      subdomain:       "recorded_injuries",
      dedupKey:        `${orgId}:SAFETY:recorded_injuries`,
      title:           `${injuryCount} workplace injur${injuryCount === 1 ? "y" : "ies"} recorded`,
      description:     `${injuryCount} injur${injuryCount === 1 ? "y has" : "ies have"} been recorded in the last ${WINDOW_DAYS} days. Under 29 CFR 1904.7, work-related injuries resulting in medical treatment beyond first aid must be recorded on the OSHA 300 Log.`,
      severity,
      dataSufficient:  true,
      dataPointCount:  injuryCount,
      confidenceScore: 1.0,
      regulatoryRef:   "29 CFR 1904.7",
      regulatoryNote:  "OSHA General recording criteria — injuries requiring medical treatment beyond first aid must be recorded. Disclaimer: this analysis does not constitute legal advice; consult your compliance officer for recordkeeping obligations.",
      rawSignals,
      evidenceIds:     injuries.map(i => ({ entityType: "InjuryReport", entityId: i.id })),
    })
  }

  const safetyRate = totalIssueCount > 0 ? safetyIssueCount / totalIssueCount : 0
  if (safetyRate >= 0.20) {
    const severity = safetyRate >= 0.40 ? "HIGH" : "MEDIUM"
    findings.push({
      domain:          "SAFETY",
      subdomain:       "safety_concentration",
      dedupKey:        `${orgId}:SAFETY:safety_concentration`,
      title:           `Safety issues represent ${Math.round(safetyRate * 100)}% of all incidents`,
      description:     `${safetyIssueCount} of ${totalIssueCount} issues (${Math.round(safetyRate * 100)}%) in the last ${WINDOW_DAYS} days are categorized as Safety. High safety-category concentration indicates systemic risk requiring priority attention.`,
      severity,
      dataSufficient:  true,
      dataPointCount:  totalIssueCount,
      confidenceScore: 0.9,
      regulatoryRef:   "29 CFR 1910",
      regulatoryNote:  "OSHA General Industry Standards require employers to maintain a hazard-free workplace. Disclaimer: consult a qualified safety professional for site-specific obligations.",
      rawSignals,
      evidenceIds:     safetyIssues.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  if (criticalSafetyCount >= 1) {
    findings.push({
      domain:          "SAFETY",
      subdomain:       "critical_safety",
      dedupKey:        `${orgId}:SAFETY:critical_safety`,
      title:           `${criticalSafetyCount} critical-priority safety issue${criticalSafetyCount > 1 ? "s" : ""} open`,
      description:     `${criticalSafetyCount} safety issue${criticalSafetyCount > 1 ? "s" : ""} with CRITICAL priority recorded in the last ${WINDOW_DAYS} days. Critical safety issues require immediate investigation and corrective action.`,
      severity:        "HIGH",
      dataSufficient:  true,
      dataPointCount:  criticalSafetyCount,
      confidenceScore: 1.0,
      regulatoryRef:   "29 CFR 1910.132",
      regulatoryNote:  "OSHA requires employers to assess workplace hazards and provide adequate protection. Disclaimer: this is not legal advice.",
      rawSignals,
      evidenceIds:     safetyIssues
        .filter(i => i.priority === "CRITICAL")
        .map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  return { domain: "SAFETY", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
