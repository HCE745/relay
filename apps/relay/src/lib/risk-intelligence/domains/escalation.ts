/**
 * ESCALATION_PATTERN domain analyzer
 *
 * Measures escalation and reopen rates as leading indicators of systemic failures.
 *
 * Data sufficiency threshold: ≥ 10 issues in the 60-day window.
 *
 * Score formula (0–100, higher = better):
 *   base = 100
 *   - escalationPenalty = clamp(escalationRate × 100 × 0.6, 0, 60)
 *   - reopenPenalty     = clamp(reopenRate × 100 × 0.4, 0, 40)
 *   score = max(0, base - penalties)
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"
import { clamp } from "../types"

const WINDOW_DAYS = 60
const MIN_ISSUES  = 10

export async function analyzeEscalationPattern(orgId: string): Promise<DomainResult> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const issues = await prisma.issue.findMany({
    where: { organizationId: orgId, createdAt: { gte: windowStart } },
    select: { id: true, isEscalated: true, escalationLevel: true, status: true },
  })

  const totalIssueCount = issues.length
  const dataPointCount  = totalIssueCount
  const dataSufficient  = totalIssueCount >= MIN_ISSUES

  const escalatedIssues = issues.filter(i => i.isEscalated || (i.escalationLevel ?? 0) > 0)
  const escalationCount = escalatedIssues.length
  const escalationRate  = totalIssueCount > 0 ? escalationCount / totalIssueCount : 0

  // Reopen rate: issues that were reopened (status = REOPENED / status was RESOLVED and re-opened)
  const reopenedCount = await prisma.issue.count({
    where: { organizationId: orgId, status: "REOPENED", createdAt: { gte: windowStart } },
  })
  const resolvedCount = issues.filter(i => i.status === "RESOLVED").length
  const reopenRate    = resolvedCount > 0 ? reopenedCount / (resolvedCount + reopenedCount) : 0

  const rawSignals = {
    windowDays:      WINDOW_DAYS,
    totalIssueCount,
    escalationCount,
    escalationRate:  Math.round(escalationRate * 1000) / 10,
    reopenedCount,
    resolvedCount,
    reopenRate:      Math.round(reopenRate * 1000) / 10,
  }

  if (!dataSufficient) {
    return {
      domain: "ESCALATION_PATTERN", score: null, dataSufficient: false, dataPointCount, rawSignals,
      findings: [{
        domain: "ESCALATION_PATTERN", subdomain: "insufficient_data",
        dedupKey: `${orgId}:ESCALATION_PATTERN:insufficient_data`,
        title: "Insufficient escalation data",
        description: `Fewer than ${MIN_ISSUES} issues in the last ${WINDOW_DAYS} days.`,
        severity: "INFO", dataSufficient: false, dataPointCount, confidenceScore: 1.0, rawSignals, evidenceIds: [],
      }],
    }
  }

  const escalationPenalty = clamp(escalationRate * 100 * 0.6, 0, 60)
  const reopenPenalty     = clamp(reopenRate * 100 * 0.4, 0, 40)
  const score             = Math.max(0, Math.round(100 - escalationPenalty - reopenPenalty))

  const findings: DetectedFinding[] = []

  if (escalationRate >= 0.15) {
    const severity = escalationRate >= 0.30 ? "HIGH" : "MEDIUM"
    findings.push({
      domain: "ESCALATION_PATTERN", subdomain: "high_escalation_rate",
      dedupKey: `${orgId}:ESCALATION_PATTERN:high_escalation_rate`,
      title: `Escalation rate is ${Math.round(escalationRate * 100)}% (${escalationCount} of ${totalIssueCount} issues)`,
      description: `${Math.round(escalationRate * 100)}% of issues required escalation in the last ${WINDOW_DAYS} days. High escalation rates indicate that front-line response processes may be insufficient for issue severity.`,
      severity, dataSufficient: true, dataPointCount: totalIssueCount, confidenceScore: 0.9,
      rawSignals,
      evidenceIds: escalatedIssues.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  if (reopenRate >= 0.10 && reopenedCount >= 2) {
    findings.push({
      domain: "ESCALATION_PATTERN", subdomain: "high_reopen_rate",
      dedupKey: `${orgId}:ESCALATION_PATTERN:high_reopen_rate`,
      title: `${Math.round(reopenRate * 100)}% issue reopen rate`,
      description: `${reopenedCount} issues were reopened after initial resolution in the last ${WINDOW_DAYS} days (${Math.round(reopenRate * 100)}% reopen rate). This indicates resolutions are not permanently effective.`,
      severity: "MEDIUM", dataSufficient: true, dataPointCount: resolvedCount + reopenedCount, confidenceScore: 0.85,
      rawSignals, evidenceIds: [],
    })
  }

  return { domain: "ESCALATION_PATTERN", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
