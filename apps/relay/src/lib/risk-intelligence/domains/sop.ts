/**
 * SOP_COMPLIANCE domain analyzer
 *
 * Measures SOP violation frequency and proportion of resolved issues lacking
 * investigation documentation.
 *
 * Regulatory reference:
 *   29 CFR 1910 — OSHA General Industry Standards
 *   29 CFR 1910.132 — Personal Protective Equipment (general requirements)
 *   General obligation: employers must document and enforce safe procedures.
 *
 * Data sufficiency threshold: ≥ 10 resolved issues in the 90-day window.
 *
 * Score formula (0–100, higher = better):
 *   sopViolationRate      = sopViolationCount / max(resolvedCount, 1)
 *   uninvestigatedRate    = uninvestigatedCount / max(resolvedCount, 1)
 *   base = 100
 *   - sopPenalty          = clamp(sopViolationRate × 100 × 0.5, 0, 50)
 *   - uninvestigatedPenalty = clamp(uninvestigatedRate × 100 × 0.3, 0, 30)
 *   score = max(0, base - penalties)
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"
import { clamp } from "../types"

const WINDOW_DAYS = 90
const MIN_RESOLVED = 10

export async function analyzeSopCompliance(orgId: string): Promise<DomainResult> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const [resolvedIssues, sopViolations] = await Promise.all([
    prisma.issue.findMany({
      where: {
        organizationId: orgId,
        resolvedAt:     { gte: windowStart },
        status:         { in: ["RESOLVED", "CLOSED"] },
      },
      select: { id: true, circumstancesDescription: true, suspectedRootCause: true, containmentActions: true, sopId: true },
    }),
    prisma.issue.findMany({
      where: {
        organizationId: orgId,
        sopViolation:   true,
        createdAt:      { gte: windowStart },
      },
      select: { id: true },
    }),
  ])

  const resolvedCount     = resolvedIssues.length
  const sopViolationCount = sopViolations.length

  // Uninvestigated: resolved with no circumstancesDescription AND no suspectedRootCause
  const uninvestigatedIssues = resolvedIssues.filter(
    i => !i.circumstancesDescription && !i.suspectedRootCause,
  )
  const uninvestigatedCount = uninvestigatedIssues.length

  const dataPointCount = resolvedCount
  const dataSufficient = resolvedCount >= MIN_RESOLVED

  const rawSignals = {
    windowDays:         WINDOW_DAYS,
    resolvedCount,
    sopViolationCount,
    uninvestigatedCount,
    sopViolationRate:   resolvedCount > 0 ? Math.round(sopViolationCount / resolvedCount * 1000) / 10 : 0,
    uninvestigatedRate: resolvedCount > 0 ? Math.round(uninvestigatedCount / resolvedCount * 1000) / 10 : 0,
  }

  if (!dataSufficient) {
    return {
      domain: "SOP_COMPLIANCE", score: null, dataSufficient: false, dataPointCount, rawSignals,
      findings: [{
        domain: "SOP_COMPLIANCE", subdomain: "insufficient_data",
        dedupKey: `${orgId}:SOP_COMPLIANCE:insufficient_data`,
        title: "Insufficient compliance data",
        description: `Fewer than ${MIN_RESOLVED} resolved issues in the last ${WINDOW_DAYS} days.`,
        severity: "INFO", dataSufficient: false, dataPointCount, confidenceScore: 1.0, rawSignals, evidenceIds: [],
      }],
    }
  }

  const sopViolationRate      = sopViolationCount / Math.max(resolvedCount, 1)
  const uninvestigatedRate    = uninvestigatedCount / Math.max(resolvedCount, 1)
  const sopPenalty            = clamp(sopViolationRate * 100 * 0.5, 0, 50)
  const uninvestigatedPenalty = clamp(uninvestigatedRate * 100 * 0.3, 0, 30)
  const score                 = Math.max(0, Math.round(100 - sopPenalty - uninvestigatedPenalty))

  const findings: DetectedFinding[] = []

  if (sopViolationCount >= 2) {
    const severity = sopViolationRate >= 0.20 ? "HIGH" : "MEDIUM"
    findings.push({
      domain: "SOP_COMPLIANCE", subdomain: "sop_violations",
      dedupKey: `${orgId}:SOP_COMPLIANCE:sop_violations`,
      title: `${sopViolationCount} SOP violation${sopViolationCount > 1 ? "s" : ""} recorded`,
      description: `${sopViolationCount} issues in the last ${WINDOW_DAYS} days involved an SOP violation (${Math.round(sopViolationRate * 100)}% of resolved incidents). Each violation requires documented corrective action under 29 CFR 1910 General Industry Standards. Disclaimer: consult your compliance officer for site-specific requirements.`,
      severity, dataSufficient: true, dataPointCount: sopViolationCount, confidenceScore: 1.0,
      regulatoryRef: "29 CFR 1910",
      regulatoryNote: "OSHA General Industry Standards require employers to maintain and enforce safe operating procedures. Disclaimer: this analysis does not constitute legal advice.",
      rawSignals,
      evidenceIds: sopViolations.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  if (uninvestigatedRate >= 0.30 && uninvestigatedCount >= 3) {
    findings.push({
      domain: "SOP_COMPLIANCE", subdomain: "uninvestigated_resolved",
      dedupKey: `${orgId}:SOP_COMPLIANCE:uninvestigated_resolved`,
      title: `${Math.round(uninvestigatedRate * 100)}% of resolved issues lack investigation documentation`,
      description: `${uninvestigatedCount} of ${resolvedCount} resolved issues (${Math.round(uninvestigatedRate * 100)}%) have no recorded circumstances or root cause. Complete investigation documentation supports regulatory compliance and prevents recurrence.`,
      severity: "MEDIUM", dataSufficient: true, dataPointCount: uninvestigatedCount, confidenceScore: 0.9,
      rawSignals,
      evidenceIds: uninvestigatedIssues.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  return { domain: "SOP_COMPLIANCE", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
