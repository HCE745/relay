/**
 * REGULATORY_AWARENESS domain analyzer
 *
 * Surfaces compliance-flagged incidents, injury regularity, and SOP violation
 * patterns that carry regulatory implications. This domain does NOT make legal
 * determinations. All regulatory references are PRELIMINARY and UNVERIFIED.
 *
 * Data sufficiency: any injury, any SOP violation, or ≥ 10 issues in 90-day window.
 *
 * Score formula (0–100, HIGHER = MORE OBSERVED RISK):
 *   injuryRegularityRisk = clamp(injuryCount × 20, 0, 50)
 *   sopViolationRisk     = clamp(sopViolationCount × 5, 0, 30)
 *   complianceIssueRisk  = clamp(complianceIssueCount × 8, 0, 25)
 *   score                = min(100, injuryRegularityRisk + sopViolationRisk + complianceIssueRisk)
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"
import { clamp } from "../types"

const WINDOW_DAYS = 90
const MIN_ISSUES  = 10

export async function analyzeRegulatoryAwareness(orgId: string): Promise<DomainResult> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const [totalCount, injuries, sopViolations, safetyIssues] = await Promise.all([
    prisma.issue.count({ where: { organizationId: orgId, createdAt: { gte: windowStart } } }),
    prisma.injuryReport.findMany({
      where: { organizationId: orgId, createdAt: { gte: windowStart } },
      select: { id: true },
    }),
    prisma.issue.findMany({
      where: { organizationId: orgId, sopViolation: true, createdAt: { gte: windowStart } },
      select: { id: true },
    }),
    prisma.issue.findMany({
      where: { organizationId: orgId, category: "SAFETY", createdAt: { gte: windowStart } },
      select: { id: true },
    }),
  ])

  const injuryCount        = injuries.length
  const sopViolationCount  = sopViolations.length
  const complianceIssueCount = safetyIssues.length  // Safety category issues as proxy for compliance concerns
  const dataPointCount     = totalCount + injuryCount

  const dataSufficient = injuryCount > 0 || sopViolationCount > 0 || totalCount >= MIN_ISSUES

  const rawSignals = {
    windowDays: WINDOW_DAYS, totalCount, injuryCount, sopViolationCount, complianceIssueCount,
    noteOnRefs: "All regulatory references in this domain are PRELIMINARY and UNVERIFIED. They are provided for general awareness only and must not be relied upon for compliance decisions.",
  }

  if (!dataSufficient) {
    return {
      domain: "REGULATORY_AWARENESS", score: null, dataSufficient: false, dataPointCount, rawSignals,
      findings: [{
        domain: "REGULATORY_AWARENESS", subdomain: "insufficient_data",
        dedupKey: `${orgId}:REGULATORY_AWARENESS:insufficient_data`,
        title: "Insufficient data for regulatory awareness assessment",
        description: `No injuries, SOP violations, or significant issues in the last ${WINDOW_DAYS} days.`,
        severity: "INFO", dataSufficient: false, dataPointCount, confidenceScore: 1.0, rawSignals, evidenceIds: [],
      }],
    }
  }

  const injuryRegularityRisk = clamp(injuryCount * 20, 0, 50)
  const sopViolationRisk2    = clamp(sopViolationCount * 5, 0, 30)
  const complianceIssueRisk  = clamp(complianceIssueCount * 8, 0, 25)
  const score = Math.min(100, Math.round(injuryRegularityRisk + sopViolationRisk2 + complianceIssueRisk))

  const findings: DetectedFinding[] = []

  if (injuryCount >= 1) {
    findings.push({
      domain: "REGULATORY_AWARENESS", subdomain: "injury_regularity",
      dedupKey: `${orgId}:REGULATORY_AWARENESS:injury_regularity`,
      title: `${injuryCount} workplace injur${injuryCount === 1 ? "y" : "ies"} — OSHA recordkeeping obligations may apply`,
      description: `${injuryCount} workplace injur${injuryCount === 1 ? "y was" : "ies were"} recorded in the last ${WINDOW_DAYS} days. Work-related injuries may require OSHA 300 Log entries, 301 Incident Reports, and 300A Annual Summary filings. Consult a qualified compliance professional to determine recordkeeping obligations.`,
      severity: injuryCount >= 3 ? "CRITICAL" : "HIGH",
      dataSufficient: true, dataPointCount: injuryCount, confidenceScore: 1.0,
      regulatoryRef: "29 CFR 1904",
      regulatoryNote: "PRELIMINARY — UNVERIFIED: 29 CFR 1904 addresses OSHA recordkeeping requirements. The applicability, thresholds, and obligations for your specific industry and situation must be verified with a qualified compliance professional. This analysis does not constitute legal advice.",
      rawSignals,
      evidenceIds: injuries.map(i => ({ entityType: "InjuryReport", entityId: i.id })),
    })
  }

  if (sopViolationCount >= 2) {
    findings.push({
      domain: "REGULATORY_AWARENESS", subdomain: "sop_violation_regulatory",
      dedupKey: `${orgId}:REGULATORY_AWARENESS:sop_violation_regulatory`,
      title: `${sopViolationCount} SOP violations may indicate process compliance gaps`,
      description: `${sopViolationCount} issues involving SOP violations were recorded in the last ${WINDOW_DAYS} days. Documented SOP violations may be relevant to OSHA General Duty Clause obligations and industry-specific regulatory requirements. Verify obligations with your compliance officer.`,
      severity: sopViolationCount >= 5 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: sopViolationCount, confidenceScore: 0.8,
      regulatoryRef: "OSH Act § 5(a)(1)",
      regulatoryNote: "PRELIMINARY — UNVERIFIED: The OSHA General Duty Clause requires employers to provide a workplace free from recognized hazards. The applicability and obligations must be verified with a qualified compliance professional. This analysis does not constitute legal advice.",
      rawSignals,
      evidenceIds: sopViolations.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  return { domain: "REGULATORY_AWARENESS", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
