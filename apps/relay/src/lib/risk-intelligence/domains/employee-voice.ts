/**
 * EMPLOYEE_VOICE domain analyzer
 *
 * Measures acknowledgment rate and response latency on employee-submitted
 * concerns and EMPLOYEE-category issues. High unacknowledged rates signal
 * that worker concerns are not being heard, which is itself an operational risk.
 *
 * Data sufficiency: ≥ 3 employee-category issues in 90-day window.
 *
 * Score formula (0–100, HIGHER = MORE OBSERVED RISK):
 *   unackRisk  = clamp(unacknowledgedRate × 100 × 0.6, 0, 60)
 *   agingRisk  = clamp(agingEmployeeCount × 10, 0, 40)
 *   score      = min(100, unackRisk + agingRisk)
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"
import { clamp } from "../types"

const WINDOW_DAYS = 90
const MIN_ISSUES  = 3
const AGING_DAYS  = 14

export async function analyzeEmployeeVoice(orgId: string): Promise<DomainResult> {
  const windowStart  = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)
  const agingCutoff  = new Date(Date.now() - AGING_DAYS * 24 * 60 * 60 * 1000)

  const employeeIssues = await prisma.issue.findMany({
    where: { organizationId: orgId, category: "EMPLOYEE", createdAt: { gte: windowStart } },
    select: { id: true, acknowledgedAt: true, status: true, createdAt: true },
  })

  const totalCount         = employeeIssues.length
  const dataPointCount     = totalCount
  const dataSufficient     = totalCount >= MIN_ISSUES

  const unacknowledged     = employeeIssues.filter(i => !i.acknowledgedAt && !["RESOLVED", "CLOSED"].includes(i.status))
  const unacknowledgedRate = totalCount > 0 ? unacknowledged.length / totalCount : 0

  const agingEmployeeIssues = employeeIssues.filter(
    i => i.createdAt <= agingCutoff && !["RESOLVED", "CLOSED"].includes(i.status),
  )
  const agingEmployeeCount  = agingEmployeeIssues.length

  const rawSignals = {
    windowDays: WINDOW_DAYS, totalCount, unacknowledgedCount: unacknowledged.length,
    agingEmployeeCount, agingDays: AGING_DAYS,
    unacknowledgedRate: Math.round(unacknowledgedRate * 1000) / 10,
  }

  if (!dataSufficient) {
    return {
      domain: "EMPLOYEE_VOICE", score: null, dataSufficient: false, dataPointCount, rawSignals,
      findings: [{
        domain: "EMPLOYEE_VOICE", subdomain: "insufficient_data",
        dedupKey: `${orgId}:EMPLOYEE_VOICE:insufficient_data`,
        title: "Insufficient employee concern data",
        description: `Fewer than ${MIN_ISSUES} employee-category issues in the last ${WINDOW_DAYS} days.`,
        severity: "INFO", dataSufficient: false, dataPointCount, confidenceScore: 1.0, rawSignals, evidenceIds: [],
      }],
    }
  }

  const unackRisk  = clamp(unacknowledgedRate * 100 * 0.6, 0, 60)
  const agingRisk  = clamp(agingEmployeeCount * 10, 0, 40)
  const score = Math.min(100, Math.round(unackRisk + agingRisk))

  const findings: DetectedFinding[] = []

  if (unacknowledgedRate >= 0.40 && unacknowledged.length >= 2) {
    findings.push({
      domain: "EMPLOYEE_VOICE", subdomain: "low_acknowledgment_rate",
      dedupKey: `${orgId}:EMPLOYEE_VOICE:low_acknowledgment_rate`,
      title: `${Math.round(unacknowledgedRate * 100)}% of employee concerns are unacknowledged`,
      description: `${unacknowledged.length} of ${totalCount} employee-category issues (${Math.round(unacknowledgedRate * 100)}%) have not been acknowledged in the last ${WINDOW_DAYS} days. Unacknowledged concerns reduce trust and may mask emerging operational risks.`,
      severity: unacknowledgedRate >= 0.70 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: totalCount, confidenceScore: 0.9,
      rawSignals,
      evidenceIds: unacknowledged.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  if (agingEmployeeCount >= 2) {
    findings.push({
      domain: "EMPLOYEE_VOICE", subdomain: "aging_employee_concerns",
      dedupKey: `${orgId}:EMPLOYEE_VOICE:aging_employee_concerns`,
      title: `${agingEmployeeCount} employee concern${agingEmployeeCount > 1 ? "s" : ""} unresolved beyond ${AGING_DAYS} days`,
      description: `${agingEmployeeCount} open employee-category issue${agingEmployeeCount > 1 ? "s" : ""} ${agingEmployeeCount === 1 ? "has" : "have"} been outstanding for more than ${AGING_DAYS} days. Prolonged open employee concerns signal systemic response gaps.`,
      severity: "MEDIUM",
      dataSufficient: true, dataPointCount: agingEmployeeCount, confidenceScore: 0.85,
      rawSignals,
      evidenceIds: agingEmployeeIssues.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  return { domain: "EMPLOYEE_VOICE", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
