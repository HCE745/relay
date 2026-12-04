/**
 * RESPONSE_PERFORMANCE domain analyzer
 *
 * Measures mean time to acknowledgment (MTTA) and mean time to resolution (MTTR).
 *
 * Data sufficiency threshold: ≥ 10 issues in the 30-day window.
 *
 * Score formula (0–100, higher = better):
 *   ackScore        = 100 if MTTA < 60 min | 75 if < 240 min | 50 if < 480 min | 25
 *   resolutionScore = 100 if MTTR < 24 hr  | 75 if < 72 hr   | 50 if < 168 hr  | 25
 *   overdueScore    = max(0, 100 − overdueCount × 10)
 *   score = round(ackScore × 0.3 + resolutionScore × 0.5 + overdueScore × 0.2)
 *
 * "Overdue" = issue open > 72 hours without resolution.
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"

const WINDOW_DAYS  = 30
const MIN_ISSUES   = 10
const OVERDUE_HRS  = 72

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

  const dataSufficient = totalIssueCount >= MIN_ISSUES

  // MTTA: mean time to acknowledgment (minutes)
  const ackedIssues = issues.filter(i => i.acknowledgedAt)
  const avgAckTimeMins = ackedIssues.length > 0
    ? ackedIssues.reduce((s, i) => s + (i.acknowledgedAt!.getTime() - i.createdAt.getTime()) / 60000, 0) / ackedIssues.length
    : null

  // MTTR: mean time to resolution (hours)
  const resolvedIssues = issues.filter(i => i.resolvedAt)
  const avgResolutionTimeHrs = resolvedIssues.length > 0
    ? resolvedIssues.reduce((s, i) => s + (i.resolvedAt!.getTime() - i.createdAt.getTime()) / 3600000, 0) / resolvedIssues.length
    : null

  const overdueCount = overdueIssues.length

  const rawSignals = {
    windowDays: WINDOW_DAYS,
    totalIssueCount,
    avgAckTimeMins:        avgAckTimeMins !== null ? Math.round(avgAckTimeMins) : null,
    avgResolutionTimeHrs:  avgResolutionTimeHrs !== null ? Math.round(avgResolutionTimeHrs * 10) / 10 : null,
    overdueCount,
    overdueThresholdHrs:   OVERDUE_HRS,
    ackedCount:            ackedIssues.length,
    resolvedCount:         resolvedIssues.length,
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

  const ackScore = avgAckTimeMins === null ? 50
    : avgAckTimeMins < 60 ? 100 : avgAckTimeMins < 240 ? 75 : avgAckTimeMins < 480 ? 50 : 25

  const resolutionScore = avgResolutionTimeHrs === null ? 50
    : avgResolutionTimeHrs < 24 ? 100 : avgResolutionTimeHrs < 72 ? 75 : avgResolutionTimeHrs < 168 ? 50 : 25

  const overdueScore = Math.max(0, 100 - overdueCount * 10)
  const score        = Math.round(ackScore * 0.3 + resolutionScore * 0.5 + overdueScore * 0.2)

  const findings: DetectedFinding[] = []

  if (avgAckTimeMins !== null && avgAckTimeMins > 240) {
    const hrs      = Math.round(avgAckTimeMins / 60 * 10) / 10
    const severity = avgAckTimeMins > 480 ? "HIGH" : "MEDIUM"
    findings.push({
      domain: "RESPONSE_PERFORMANCE", subdomain: "slow_ack",
      dedupKey: `${orgId}:RESPONSE_PERFORMANCE:slow_ack`,
      title: `Mean acknowledgment time is ${hrs} hours`,
      description: `The average time between issue submission and acknowledgment is ${hrs} hours over the last ${WINDOW_DAYS} days. Industry benchmark is under 1 hour for high-priority operational environments.`,
      severity, dataSufficient: true, dataPointCount: ackedIssues.length, confidenceScore: 0.9, rawSignals, evidenceIds: [],
    })
  }

  if (avgResolutionTimeHrs !== null && avgResolutionTimeHrs > 72) {
    const severity = avgResolutionTimeHrs > 168 ? "HIGH" : "MEDIUM"
    findings.push({
      domain: "RESPONSE_PERFORMANCE", subdomain: "slow_resolution",
      dedupKey: `${orgId}:RESPONSE_PERFORMANCE:slow_resolution`,
      title: `Mean resolution time is ${Math.round(avgResolutionTimeHrs)} hours`,
      description: `The average time to resolve an issue is ${Math.round(avgResolutionTimeHrs)} hours over the last ${WINDOW_DAYS} days. Prolonged open times increase operational risk and impact productivity.`,
      severity, dataSufficient: true, dataPointCount: resolvedIssues.length, confidenceScore: 0.9, rawSignals, evidenceIds: [],
    })
  }

  if (overdueCount >= 3) {
    const severity = overdueCount >= 10 ? "HIGH" : "MEDIUM"
    findings.push({
      domain: "RESPONSE_PERFORMANCE", subdomain: "overdue_issues",
      dedupKey: `${orgId}:RESPONSE_PERFORMANCE:overdue_issues`,
      title: `${overdueCount} issues open beyond ${OVERDUE_HRS} hours`,
      description: `${overdueCount} issues have been open for more than ${OVERDUE_HRS} hours without resolution. These require immediate manager review.`,
      severity, dataSufficient: true, dataPointCount: overdueCount, confidenceScore: 1.0, rawSignals,
      evidenceIds: overdueIssues.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  return { domain: "RESPONSE_PERFORMANCE", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
