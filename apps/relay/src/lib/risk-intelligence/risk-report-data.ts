/**
 * Data loading functions for Risk Intelligence report generation — Phase V.
 *
 * Security constraints:
 * - Every query is scoped to the requesting organizationId.
 * - Historical assessments are served as recorded; current data is never
 *   silently substituted for a historical assessment's findings.
 * - Facility-scoped data is computed from the organization's issue corpus
 *   and evidence references; it does not create cross-org exposure.
 * - Demo data is flagged via isDemo from the Organization record.
 */

import { prisma } from "@/lib/prisma"
import { DOMAIN_LABELS } from "./types"
import type {
  ReportAssessment,
  ReportFinding,
  ReportRegulatoryFinding,
  ReportAction,
  ReportLocationStats,
} from "./risk-report-pdf"

const ACTIONS_WINDOW_DAYS = 180

// ── Assessment loader ─────────────────────────────────────────────────────────

export async function loadAssessment(orgId: string, assessmentId: string): Promise<ReportAssessment | null> {
  const a = await prisma.riskAssessment.findUnique({
    where:   { id: assessmentId },
    include: {
      domainScores: {
        select: { domain: true, score: true, dataSufficient: true, dataPointCount: true },
      },
    },
  })

  if (!a || a.organizationId !== orgId) return null

  return {
    id:               a.id,
    assessedAt:       a.assessedAt,
    overallScore:     a.overallScore,
    formulaVersion:   a.formulaVersion,
    assessmentStatus: a.assessmentStatus,
    triggerReason:    a.triggerReason,
    totalFindings:    a.totalFindings,
    criticalFindings: a.criticalFindings,
    aiInterpretation: a.aiInterpretation as ReportAssessment["aiInterpretation"],
    domainScores:     a.domainScores.map(d => ({
      domain:         d.domain,
      score:          d.score,
      dataSufficient: d.dataSufficient,
      dataPointCount: d.dataPointCount,
    })),
  }
}

export async function loadLatestAssessment(orgId: string): Promise<ReportAssessment | null> {
  const a = await prisma.riskAssessment.findFirst({
    where:   { organizationId: orgId, assessmentStatus: "COMPLETE" },
    orderBy: { assessedAt: "desc" },
    include: {
      domainScores: {
        select: { domain: true, score: true, dataSufficient: true, dataPointCount: true },
      },
    },
  })
  if (!a) return null
  return {
    id:               a.id,
    assessedAt:       a.assessedAt,
    overallScore:     a.overallScore,
    formulaVersion:   a.formulaVersion,
    assessmentStatus: a.assessmentStatus,
    triggerReason:    a.triggerReason,
    totalFindings:    a.totalFindings,
    criticalFindings: a.criticalFindings,
    aiInterpretation: a.aiInterpretation as ReportAssessment["aiInterpretation"],
    domainScores:     a.domainScores.map(d => ({
      domain:         d.domain,
      score:          d.score,
      dataSufficient: d.dataSufficient,
      dataPointCount: d.dataPointCount,
    })),
  }
}

// ── Active findings ───────────────────────────────────────────────────────────

export async function loadActiveFindings(orgId: string): Promise<ReportFinding[]> {
  const findings = await prisma.riskFinding.findMany({
    where: {
      organizationId: orgId,
      status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] },
    },
    include: {
      _count: { select: { actions: true } },
    },
    orderBy: [{ severity: "asc" }, { firstDetectedAt: "asc" }],
  })

  return findings.map(f => ({
    id:              f.id,
    domain:          f.domain,
    subdomain:       f.subdomain ?? "",
    title:           f.title,
    description:     f.description,
    severity:        f.severity,
    status:          f.status,
    firstDetectedAt: f.firstDetectedAt,
    lastReaffirmedAt: f.lastReaffirmedAt,
    dataPointCount:  f.dataPointCount,
    confidenceScore: f.confidenceScore,
    regulatoryRef:   f.regulatoryRef,
    actionCount:     f._count.actions,
  }))
}

// ── Regulatory findings ───────────────────────────────────────────────────────

export async function loadRegulatoryFindings(orgId: string): Promise<ReportRegulatoryFinding[]> {
  const findings = await prisma.riskFinding.findMany({
    where: {
      organizationId:        orgId,
      domain:                "REGULATORY_AWARENESS",
      regulatoryReferenceId: { not: null },
      status:                { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] },
    },
    include: {
      regulatoryReference: {
        select: {
          standardIdentifier: true,
          officialTitle:      true,
          officialSourceUrl:  true,
        },
      },
    },
    orderBy: [{ severity: "asc" }, { firstDetectedAt: "asc" }],
  })

  return findings
    .filter(f => f.regulatoryReference !== null)
    .map(f => ({
      id:                       f.id,
      title:                    f.title,
      description:              f.description,
      severity:                 f.severity,
      status:                   f.status,
      regulatoryRef:            f.regulatoryRef,
      standardIdentifier:       f.regulatoryReference!.standardIdentifier,
      standardTitle:            f.regulatoryReference!.officialTitle,
      missingInformation:       f.missingInformation,
      potentialConsequences:    f.potentialConsequences,
      assessmentLimitationsNote: f.assessmentLimitationsNote,
      managementStatus:         f.regulatoryManagementStatus ?? "PENDING_REVIEW",
      managementNote:           f.regulatoryManagementNote,
      officialSourceUrl:        f.regulatoryReference!.officialSourceUrl,
      firstDetectedAt:          f.firstDetectedAt,
    }))
}

export async function loadRegulatoryLibraryCount(): Promise<number> {
  return prisma.regulatoryReference.count({
    where: { isSuperseded: false, verificationStatus: "VERIFIED" },
  })
}

// ── Preventive actions ────────────────────────────────────────────────────────

export async function loadActions(orgId: string): Promise<ReportAction[]> {
  const windowStart = new Date(Date.now() - ACTIONS_WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const actions = await prisma.riskPreventiveAction.findMany({
    where: {
      organizationId: orgId,
      createdAt: { gte: windowStart },
    },
    include: {
      finding: {
        select: { title: true, domain: true, severity: true },
      },
      effectivenessRecord: {
        select: {
          monitoringStatus:   true,
          expectedImprovement: true,
          successCriteria:    true,
          implementationDate: true,
          observedImprovement: true,
        },
      },
    },
    orderBy: [{ status: "asc" }, { priority: "desc" }],
  })

  return actions.map(a => ({
    id:             a.id,
    title:          a.title,
    description:    a.description,
    status:         a.status,
    priority:       a.priority,
    source:         a.source,
    dueDate:        a.dueDate,
    completedAt:    a.completedAt,
    dismissalReason: a.dismissalReason,
    findingTitle:   a.finding?.title ?? "(finding not found)",
    findingDomain:  a.finding?.domain ?? "UNKNOWN",
    findingSeverity: a.finding?.severity ?? "MEDIUM",
    effectiveness:  a.effectivenessRecord ? {
      monitoringStatus:    a.effectivenessRecord.monitoringStatus,
      expectedImprovement: a.effectivenessRecord.expectedImprovement,
      successCriteria:     a.effectivenessRecord.successCriteria,
      implementationDate:  a.effectivenessRecord.implementationDate,
      observedOutcome:     a.effectivenessRecord.observedImprovement,
    } : null,
  }))
}

// ── Facility-scoped data ──────────────────────────────────────────────────────

const FACILITY_WINDOW_DAYS = 90

export async function loadLocationStats(orgId: string, locationId: string): Promise<ReportLocationStats | null> {
  // Verify location belongs to org
  const location = await prisma.location.findUnique({
    where:  { id: locationId },
    select: { id: true, name: true, organizationId: true },
  })
  if (!location || location.organizationId !== orgId) return null

  const windowStart = new Date(Date.now() - FACILITY_WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const [issueCount, safetyIssueCount, equipmentIssueCount, facilityIssueCount, unacknowledgedCount, injuryCount] = await Promise.all([
    prisma.issue.count({ where: { organizationId: orgId, locationId, createdAt: { gte: windowStart } } }),
    prisma.issue.count({ where: { organizationId: orgId, locationId, category: "SAFETY", createdAt: { gte: windowStart } } }),
    prisma.issue.count({ where: { organizationId: orgId, locationId, category: "EQUIPMENT", createdAt: { gte: windowStart } } }),
    prisma.issue.count({ where: { organizationId: orgId, locationId, category: "FACILITY", createdAt: { gte: windowStart } } }),
    prisma.issue.count({ where: { organizationId: orgId, locationId, status: "OPEN", acknowledgedAt: null, createdAt: { gte: windowStart } } }),
    prisma.injuryReport.count({ where: { organizationId: orgId, locationId, createdAt: { gte: windowStart } } }),
  ])

  return {
    locationId,
    locationName: location.name,
    issueCount,
    safetyIssueCount,
    equipmentIssueCount,
    facilityIssueCount,
    unacknowledgedCount,
    injuryCount,
    windowDays: FACILITY_WINDOW_DAYS,
  }
}

/** Load findings that have evidence (issues) originating from this location. */
export async function loadLocationFindings(orgId: string, locationId: string): Promise<ReportFinding[]> {
  // Load issues at this location
  const locationIssues = await prisma.issue.findMany({
    where: { organizationId: orgId, locationId },
    select: { id: true },
  })
  const locationIssueIds = new Set(locationIssues.map(i => i.id))

  if (locationIssueIds.size === 0) return []

  // Load active findings and filter to those with location evidence
  const findings = await prisma.riskFinding.findMany({
    where: {
      organizationId: orgId,
      status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] },
      evidence: {
        some: {
          entityType: "Issue",
          entityId: { in: [...locationIssueIds] },
        },
      },
    },
    include: {
      _count: { select: { actions: true } },
    },
  })

  const locationFindings = findings

  return locationFindings.map(f => ({
    id:              f.id,
    domain:          f.domain,
    subdomain:       f.subdomain ?? "",
    title:           f.title,
    description:     f.description,
    severity:        f.severity,
    status:          f.status,
    firstDetectedAt: f.firstDetectedAt,
    lastReaffirmedAt: f.lastReaffirmedAt,
    dataPointCount:  f.dataPointCount,
    confidenceScore: f.confidenceScore,
    regulatoryRef:   f.regulatoryRef,
    actionCount:     f._count.actions,
  }))
}

/** Load all locations for an org (for the facility report selector in UI). */
export async function loadOrgLocations(orgId: string): Promise<Array<{ id: string; name: string }>> {
  return prisma.location.findMany({
    where:   { organizationId: orgId, isActive: true },
    select:  { id: true, name: true },
    orderBy: { name: "asc" },
  })
}

// ── Domain labels ─────────────────────────────────────────────────────────────

export function getDomainLabels(): Record<string, string> {
  return { ...DOMAIN_LABELS }
}
