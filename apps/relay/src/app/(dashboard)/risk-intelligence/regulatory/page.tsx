/**
 * /risk-intelligence/regulatory — Regulatory Awareness overview
 *
 * Server component: fetches library-linked findings and reference library,
 * serializes dates, then passes to client component.
 */

import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { RegulatoryClient } from "./regulatory-client"

export const dynamic = "force-dynamic"

export default async function RegulatoryPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  const org = await prisma.organization.findUnique({
    where:  { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    redirect("/risk-intelligence")
  }

  // Load library-linked findings for this org
  const rawFindings = await prisma.riskFinding.findMany({
    where: {
      organizationId:        session.organizationId,
      domain:                "REGULATORY_AWARENESS",
      regulatoryReferenceId: { not: null },
    },
    include: {
      regulatoryReference: {
        select: {
          id: true,
          standardIdentifier: true,
          officialTitle: true,
          officialSourceUrl: true,
          secondarySourceUrl: true,
          regulatoryAuthority: true,
          jurisdiction: true,
          lastVerifiedAt: true,
          verificationStatus: true,
          requirementSummary: true,
          applicabilityConditions: true,
        },
      },
      actions: {
        where: { status: { in: ["AWAITING_AUTH", "APPROVED", "IN_PROGRESS"] } },
        select: { id: true, status: true, title: true },
      },
    },
    orderBy: [
      { severity: "desc" },
      { lastReaffirmedAt: "desc" },
    ],
  })

  // Load reference library (active only)
  const rawReferences = await prisma.regulatoryReference.findMany({
    where:   { isSuperseded: false },
    orderBy: [{ jurisdiction: "asc" }, { standardIdentifier: "asc" }],
  })

  // Serialize all dates before passing to client
  const findings = rawFindings.map(f => ({
    id:                        f.id,
    domain:                    f.domain,
    subdomain:                 f.subdomain,
    title:                     f.title,
    description:               f.description,
    severity:                  f.severity,
    status:                    f.status,
    regulatoryReferenceId:     f.regulatoryReferenceId,
    jurisdictionCode:          f.jurisdictionCode,
    missingInformation:        f.missingInformation,
    potentialConsequences:     f.potentialConsequences,
    assessmentLimitationsNote: f.assessmentLimitationsNote,
    regulatoryManagementStatus: f.regulatoryManagementStatus,
    regulatoryManagementNote:  f.regulatoryManagementNote,
    regulatoryReviewedAt:      f.regulatoryReviewedAt?.toISOString() ?? null,
    confidenceScore:           f.confidenceScore,
    lastReaffirmedAt:          f.lastReaffirmedAt.toISOString(),
    firstDetectedAt:           f.firstDetectedAt.toISOString(),
    rawSignals:                f.rawSignals as Record<string, unknown>,
    regulatoryReference:       f.regulatoryReference ? {
      id:                   f.regulatoryReference.id,
      standardIdentifier:   f.regulatoryReference.standardIdentifier,
      officialTitle:        f.regulatoryReference.officialTitle,
      officialSourceUrl:    f.regulatoryReference.officialSourceUrl,
      secondarySourceUrl:   f.regulatoryReference.secondarySourceUrl,
      regulatoryAuthority:  f.regulatoryReference.regulatoryAuthority,
      jurisdiction:         f.regulatoryReference.jurisdiction,
      lastVerifiedAt:       f.regulatoryReference.lastVerifiedAt.toISOString(),
      verificationStatus:   f.regulatoryReference.verificationStatus,
      requirementSummary:   f.regulatoryReference.requirementSummary,
      applicabilityConditions: f.regulatoryReference.applicabilityConditions,
    } : null,
    actions: f.actions.map(a => ({ id: a.id, status: a.status, title: a.title })),
  }))

  const references = rawReferences.map(r => ({
    id:                              r.id,
    standardIdentifier:              r.standardIdentifier,
    officialTitle:                   r.officialTitle,
    officialSourceUrl:               r.officialSourceUrl,
    secondarySourceUrl:              r.secondarySourceUrl,
    regulatoryAuthority:             r.regulatoryAuthority,
    jurisdiction:                    r.jurisdiction,
    jurisdictionType:                r.jurisdictionType,
    industryApplicability:           r.industryApplicability,
    requirementSummary:              r.requirementSummary,
    applicabilityConditions:         r.applicabilityConditions,
    relevantOperationalCircumstances: r.relevantOperationalCircumstances,
    relatedDomains:                  r.relatedDomains,
    effectiveDate:                   r.effectiveDate?.toISOString() ?? null,
    lastVerifiedAt:                  r.lastVerifiedAt.toISOString(),
    referenceVersion:                r.referenceVersion,
    verificationStatus:              r.verificationStatus,
    isSuperseded:                    r.isSuperseded,
    dedupTag:                        r.dedupTag,
    notes:                           r.notes,
  }))

  return (
    <RegulatoryClient
      findings={findings}
      references={references}
      orgRole={session.role}
    />
  )
}
