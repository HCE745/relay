/**
 * PRODUCTION_CONTINUITY domain analyzer
 *
 * Measures unresolved critical issues, unassigned high-priority items,
 * and supply shortage signals that threaten operational continuity.
 *
 * Data sufficiency: ≥ 5 issues in 60-day window, OR any CRITICAL open issue.
 *
 * Score formula (0–100, HIGHER = MORE OBSERVED RISK):
 *   criticalOpenRisk   = clamp(criticalOpenCount × 20, 0, 60)
 *   unassignedRisk     = clamp(unassignedCritical × 15, 0, 25)
 *   supplyRisk         = clamp(supplyIssueCount × 5, 0, 20)
 *   score              = min(100, criticalOpenRisk + unassignedRisk + supplyRisk)
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"
import { clamp } from "../types"

const WINDOW_DAYS      = 60
const MIN_ISSUES       = 5
const CRITICAL_OPEN_HRS = 48

export async function analyzeProductionContinuity(orgId: string): Promise<DomainResult> {
  const windowStart   = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)
  const criticalCutoff = new Date(Date.now() - CRITICAL_OPEN_HRS * 60 * 60 * 1000)

  const [totalCount, criticalOpenIssues, supplyIssues] = await Promise.all([
    prisma.issue.count({ where: { organizationId: orgId, createdAt: { gte: windowStart } } }),
    prisma.issue.findMany({
      where: {
        organizationId: orgId,
        priority:       "CRITICAL",
        status:         { notIn: ["RESOLVED", "CLOSED"] },
        createdAt:      { gte: windowStart, lte: criticalCutoff },
      },
      select: { id: true, assignedToId: true, title: true },
    }),
    prisma.issue.findMany({
      where: { organizationId: orgId, category: "SUPPLY_SHORTAGE", createdAt: { gte: windowStart } },
      select: { id: true },
    }),
  ])

  const criticalOpenCount  = criticalOpenIssues.length
  const unassignedCritical = criticalOpenIssues.filter(i => !i.assignedToId).length
  const supplyIssueCount   = supplyIssues.length
  const dataPointCount     = totalCount
  const dataSufficient     = totalCount >= MIN_ISSUES || criticalOpenCount > 0

  const rawSignals = {
    windowDays: WINDOW_DAYS, totalCount, criticalOpenCount, unassignedCritical,
    supplyIssueCount, criticalOpenThresholdHrs: CRITICAL_OPEN_HRS,
  }

  if (!dataSufficient) {
    return {
      domain: "PRODUCTION_CONTINUITY", score: null, dataSufficient: false, dataPointCount, rawSignals,
      findings: [{
        domain: "PRODUCTION_CONTINUITY", subdomain: "insufficient_data",
        dedupKey: `${orgId}:PRODUCTION_CONTINUITY:insufficient_data`,
        title: "Insufficient continuity data",
        description: `Fewer than ${MIN_ISSUES} issues in the last ${WINDOW_DAYS} days and no open critical issues.`,
        severity: "INFO", dataSufficient: false, dataPointCount, confidenceScore: 1.0, rawSignals, evidenceIds: [],
      }],
    }
  }

  const criticalOpenRisk = clamp(criticalOpenCount * 20, 0, 60)
  const unassignedRisk   = clamp(unassignedCritical * 15, 0, 25)
  const supplyRisk       = clamp(supplyIssueCount * 5, 0, 20)
  const score            = Math.min(100, Math.round(criticalOpenRisk + unassignedRisk + supplyRisk))

  const findings: DetectedFinding[] = []

  if (criticalOpenCount >= 1) {
    findings.push({
      domain: "PRODUCTION_CONTINUITY", subdomain: "critical_open_issues",
      dedupKey: `${orgId}:PRODUCTION_CONTINUITY:critical_open_issues`,
      title: `${criticalOpenCount} CRITICAL issue${criticalOpenCount > 1 ? "s" : ""} open beyond ${CRITICAL_OPEN_HRS} hours`,
      description: `${criticalOpenCount} critical-priority issue${criticalOpenCount > 1 ? "s" : ""} ${criticalOpenCount === 1 ? "has" : "have"} been unresolved for more than ${CRITICAL_OPEN_HRS} hours. Unresolved critical issues pose direct operational continuity risk.`,
      severity: "CRITICAL",
      dataSufficient: true, dataPointCount: criticalOpenCount, confidenceScore: 1.0,
      rawSignals,
      evidenceIds: criticalOpenIssues.map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  if (unassignedCritical >= 1) {
    findings.push({
      domain: "PRODUCTION_CONTINUITY", subdomain: "unassigned_critical",
      dedupKey: `${orgId}:PRODUCTION_CONTINUITY:unassigned_critical`,
      title: `${unassignedCritical} critical issue${unassignedCritical > 1 ? "s" : ""} unassigned`,
      description: `${unassignedCritical} open critical issue${unassignedCritical > 1 ? "s have" : " has"} no assigned owner. Critical issues without ownership are at high risk of falling through the cracks.`,
      severity: "HIGH",
      dataSufficient: true, dataPointCount: unassignedCritical, confidenceScore: 1.0,
      rawSignals,
      evidenceIds: criticalOpenIssues.filter(i => !i.assignedToId).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  if (supplyIssueCount >= 2) {
    findings.push({
      domain: "PRODUCTION_CONTINUITY", subdomain: "supply_shortage",
      dedupKey: `${orgId}:PRODUCTION_CONTINUITY:supply_shortage`,
      title: `${supplyIssueCount} supply shortage issues in ${WINDOW_DAYS} days`,
      description: `${supplyIssueCount} issues categorized as SUPPLY_SHORTAGE were recorded in the last ${WINDOW_DAYS} days. Recurring supply gaps can threaten production continuity.`,
      severity: supplyIssueCount >= 5 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: supplyIssueCount, confidenceScore: 0.9,
      rawSignals,
      evidenceIds: supplyIssues.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  return { domain: "PRODUCTION_CONTINUITY", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
