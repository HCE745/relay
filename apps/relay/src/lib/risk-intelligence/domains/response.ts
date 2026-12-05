/**
 * RESPONSE_PERFORMANCE domain analyzer
 *
 * Measures mean time to acknowledgment (MTTA) and mean time to resolution (MTTR).
 *
 * Data sufficiency: ≥ 10 issues in 30-day window.
 *
 * Score formula (0–100, HIGHER = MORE OBSERVED RISK):
 *   ackRisk        = 0 if MTTA<60min | 25 if<240min | 50 if<480min | 75
 *   resolutionRisk = 0 if MTTR<24hr  | 25 if<72hr   | 50 if<168hr  | 75
 *   overdueRisk    = clamp(overdueCount × 10, 0, 25)
 *   score          = round(ackRisk × 0.3 + resolutionRisk × 0.5 + overdueRisk × 0.2)
 *
 * "Overdue" = issue open > 72 hours without resolution.
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"

const WINDOW_DAYS = 30
const MIN_ISSUES  = 10
const OVERDUE_HRS = 72

export async function analyzeResponsePerformance(orgId: string): Promise<DomainResult> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)
  const overdueDate = new Date(Date.now() - OVERDUE_HRS * 60 * 60 * 1000)

  const [issues, overdueIssues] = await Promise.all([
    prisma.issue.findMany({
      where: { organizationId: orgId, createdAt: { gte: windowStart } },
      select: { id: true, createdAt: true, acknowledgedAt: true, resolvedAt: true, status: true },
    }),
    prisma.issue.findMany({
      where: {
        organizationId: orgId,
        createdAt:      { gte: windowStart, lte: overdueDate },
        status:         { notIn: ["RESOLVED", "CLOSED"] },
      },
      select: { id: true },
    }),
  ])

  const totalIssueCount = issues.length
  const dataPointCount  = totalIssueCount
  const dataSufficient  = totalIssueCount >= MIN_ISSUES

  const ackedIssues    = issues.filter(i => i.acknowledgedAt)
  const resolvedIssues = issues.filter(i => i.resolvedAt)
  const overdueCount   = overdueIssues.length

  const avgAckTimeMins = ackedIssues.length > 0
    ? ackedIssues.reduce((s, i) => s + (i.acknowledgedAt!.getTime() - i.createdAt.getTime()) / 60000, 0) / ackedIssues.length
    : null

  const avgResolutionTimeHrs = resolvedIssues.length > 0
    ? resolvedIssues.reduce((s, i) => s + (i.resolvedAt!.getTime() - i.createdAt.getTime()) / 3600000, 0) / resolvedIssues.length
    : null

  const rawSignals = {
    windowDays: WINDOW_DAYS, totalIssueCount, overdueCount, overdueThresholdHrs: OVERDUE_HRS,
    avgAckTimeMins:       avgAckTimeMins !== null ? Math.round(avgAckTimeMins) : null,
    avgResolutionTimeHrs: avgResolutionTimeHrs !== null ? Math.round(avgResolutionTimeHrs * 10) / 10 : null,
    ackedCount: ackedIssues.length, resolvedCount: resolvedIssues.length,
  }

  if (!dataSufficient) {
    return {
      domain: "RESPONSE_PERFORMANCE", score: null, dataSufficient: false, dataPointCount, rawSignals,
      findings: [{
        domain: "RESPONSE_PERFORMANCE", subdomain: "insufficient_data",
        dedupKey: `${orgId}:RESPONSE_PERFORMANCE:insufficient_data`,
        title: "Insufficient response data",
        description: `Fewer than ${MIN_ISSUES} issues in the last ${WINDOW_DAYS} days.`,
        severity: "INFO", dataSufficient: false, dataPointCount, confidenceScore: 1.0, rawSignals, evidenceIds: [],
      }],
    }
  }

  // Higher value = more risk
  const ackRisk = avgAckTimeMins === null ? 25
    : avgAckTimeMins < 60 ? 0 : avgAckTimeMins < 240 ? 25 : avgAckTimeMins < 480 ? 50 : 75

  const resolutionRisk = avgResolutionTimeHrs === null ? 25
    : avgResolutionTimeHrs < 24 ? 0 : avgResolutionTimeHrs < 72 ? 25 : avgResolutionTimeHrs < 168 ? 50 : 75

  const overdueRisk = Math.min(25, overdueCount * 10)
  const score       = Math.round(ackRisk * 0.3 + resolutionRisk * 0.5 + overdueRisk * 0.2)

  const findings: DetectedFinding[] = []

  if (avgAckTimeMins !== null && avgAckTimeMins > 240) {
    const hrs      = Math.round(avgAckTimeMins / 60 * 10) / 10
    findings.push({
      domain: "RESPONSE_PERFORMANCE", subdomain: "slow_ack",
      dedupKey: `${orgId}:RESPONSE_PERFORMANCE:slow_ack`,
      title: `Mean acknowledgment time is ${hrs} hours`,
      description: `The average time between issue submission and acknowledgment is ${hrs} hours over the last ${WINDOW_DAYS} days. Industry benchmark is under 1 hour for high-priority operational environments.`,
      severity: avgAckTimeMins > 480 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: ackedIssues.length, confidenceScore: 0.9, rawSignals, evidenceIds: [],
    })
  }

  if (avgResolutionTimeHrs !== null && avgResolutionTimeHrs > 72) {
    findings.push({
      domain: "RESPONSE_PERFORMANCE", subdomain: "slow_resolution",
      dedupKey: `${orgId}:RESPONSE_PERFORMANCE:slow_resolution`,
      title: `Mean resolution time is ${Math.round(avgResolutionTimeHrs)} hours`,
      description: `The average time to resolve an issue is ${Math.round(avgResolutionTimeHrs)} hours over the last ${WINDOW_DAYS} days. Prolonged open times increase operational risk and impact productivity.`,
      severity: avgResolutionTimeHrs > 168 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: resolvedIssues.length, confidenceScore: 0.9, rawSignals, evidenceIds: [],
    })
  }

  if (overdueCount >= 3) {
    findings.push({
      domain: "RESPONSE_PERFORMANCE", subdomain: "overdue_issues",
      dedupKey: `${orgId}:RESPONSE_PERFORMANCE:overdue_issues`,
      title: `${overdueCount} issues open beyond ${OVERDUE_HRS} hours`,
      description: `${overdueCount} issues have been open for more than ${OVERDUE_HRS} hours without resolution. These require immediate manager review.`,
      severity: overdueCount >= 10 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: overdueCount, confidenceScore: 1.0, rawSignals,
      evidenceIds: overdueIssues.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  return { domain: "RESPONSE_PERFORMANCE", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
