/**
 * DOCUMENTATION_QUALITY domain analyzer
 *
 * Measures verification rate, root-cause documentation rate, and
 * containment-action completeness for resolved incidents.
 *
 * Data sufficiency: ≥ 10 resolved issues in 90-day window.
 *
 * Score formula (0–100, HIGHER = MORE OBSERVED RISK):
 *   verificationRisk = (1 - verificationRate) × 40
 *   rootCauseRisk    = (1 - rootCauseRate) × 35
 *   containmentRisk  = (1 - containmentRate) × 25
 *   score            = round(verificationRisk + rootCauseRisk + containmentRisk)
 *
 * Score of 0 = all resolved issues fully documented.
 * Score of 100 = no documentation on any resolved issue.
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"

const WINDOW_DAYS  = 90
const MIN_RESOLVED = 10

export async function analyzeDocumentationQuality(orgId: string): Promise<DomainResult> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const resolvedIssues = await prisma.issue.findMany({
    where: { organizationId: orgId, resolvedAt: { gte: windowStart }, status: { in: ["RESOLVED", "CLOSED"] } },
    select: { id: true, verifiedAt: true, suspectedRootCause: true, containmentActions: true, circumstancesDescription: true },
  })

  const resolvedCount       = resolvedIssues.length
  const dataPointCount      = resolvedCount
  const dataSufficient      = resolvedCount >= MIN_RESOLVED

  const verifiedCount        = resolvedIssues.filter(i => i.verifiedAt).length
  const hasRootCauseCount    = resolvedIssues.filter(i => i.suspectedRootCause).length
  const hasContainmentCount  = resolvedIssues.filter(i => i.containmentActions).length

  const verificationRate = resolvedCount > 0 ? verifiedCount / resolvedCount : 0
  const rootCauseRate    = resolvedCount > 0 ? hasRootCauseCount / resolvedCount : 0
  const containmentRate  = resolvedCount > 0 ? hasContainmentCount / resolvedCount : 0

  const rawSignals = {
    windowDays: WINDOW_DAYS, resolvedCount, verifiedCount, hasRootCauseCount, hasContainmentCount,
    verificationRate: Math.round(verificationRate * 1000) / 10,
    rootCauseRate:    Math.round(rootCauseRate * 1000) / 10,
    containmentRate:  Math.round(containmentRate * 1000) / 10,
  }

  if (!dataSufficient) {
    return {
      domain: "DOCUMENTATION_QUALITY", score: null, dataSufficient: false, dataPointCount, rawSignals,
      findings: [{
        domain: "DOCUMENTATION_QUALITY", subdomain: "insufficient_data",
        dedupKey: `${orgId}:DOCUMENTATION_QUALITY:insufficient_data`,
        title: "Insufficient resolved-issue data",
        description: `Fewer than ${MIN_RESOLVED} resolved issues in the last ${WINDOW_DAYS} days.`,
        severity: "INFO", dataSufficient: false, dataPointCount, confidenceScore: 1.0, rawSignals, evidenceIds: [],
      }],
    }
  }

  // Higher value = more documentation risk
  const verificationRisk = (1 - verificationRate) * 40
  const rootCauseRisk    = (1 - rootCauseRate) * 35
  const containmentRisk  = (1 - containmentRate) * 25
  const score            = Math.round(verificationRisk + rootCauseRisk + containmentRisk)

  const findings: DetectedFinding[] = []

  if (verificationRate < 0.50) {
    const pct              = Math.round(verificationRate * 100)
    const unverifiedIssues = resolvedIssues.filter(i => !i.verifiedAt)
    findings.push({
      domain: "DOCUMENTATION_QUALITY", subdomain: "low_verification_rate",
      dedupKey: `${orgId}:DOCUMENTATION_QUALITY:low_verification_rate`,
      title: `Only ${pct}% of resolved issues have verification sign-off`,
      description: `${verifiedCount} of ${resolvedCount} resolved issues have a verification entry (${pct}%). Verification confirms the resolution was effective. Unverified resolutions are higher-risk closures.`,
      severity: verificationRate < 0.20 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: unverifiedIssues.length, confidenceScore: 0.95,
      rawSignals,
      evidenceIds: unverifiedIssues.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  if (rootCauseRate < 0.30 && resolvedCount >= 15) {
    const pct = Math.round(rootCauseRate * 100)
    findings.push({
      domain: "DOCUMENTATION_QUALITY", subdomain: "low_root_cause_rate",
      dedupKey: `${orgId}:DOCUMENTATION_QUALITY:low_root_cause_rate`,
      title: `Root cause documented in only ${pct}% of resolved incidents`,
      description: `${hasRootCauseCount} of ${resolvedCount} resolved issues (${pct}%) have a suspected root cause recorded. Root cause analysis is essential for preventing recurrence and demonstrating regulatory due diligence.`,
      severity: "LOW",
      dataSufficient: true, dataPointCount: resolvedCount, confidenceScore: 0.9,
      rawSignals, evidenceIds: [],
    })
  }

  return { domain: "DOCUMENTATION_QUALITY", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
