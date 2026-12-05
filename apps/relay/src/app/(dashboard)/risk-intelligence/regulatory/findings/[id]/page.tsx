/**
 * /risk-intelligence/regulatory/findings/[id] — Regulatory finding detail page
 */

import { notFound, redirect } from "next/navigation"
import Link from "next/link"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { RegulatoryFindingDetailClient } from "./regulatory-finding-detail-client"

export const dynamic = "force-dynamic"

export default async function RegulatoryFindingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const session = await getSession()
  if (!session) redirect("/login")

  const { id } = await params

  const finding = await prisma.riskFinding.findFirst({
    where: {
      id,
      organizationId:        session.organizationId,
      domain:                "REGULATORY_AWARENESS",
      regulatoryReferenceId: { not: null },
    },
    include: {
      regulatoryReference: true,
      actions: {
        select: {
          id: true, title: true, status: true, priority: true,
          dueDate: true, assigneeUserId: true, completedAt: true,
          effectivenessRecord: { select: { id: true, monitoringStatus: true } },
        },
      },
      historyEvents: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true, fromStatus: true, toStatus: true,
          actorName: true, actorType: true, note: true, createdAt: true,
        },
      },
    },
  })

  if (!finding) notFound()

  const serialized = {
    id:                        finding.id,
    domain:                    finding.domain,
    title:                     finding.title,
    description:               finding.description,
    severity:                  finding.severity,
    status:                    finding.status,
    regulatoryReferenceId:     finding.regulatoryReferenceId,
    jurisdictionCode:          finding.jurisdictionCode,
    missingInformation:        finding.missingInformation,
    potentialConsequences:     finding.potentialConsequences,
    assessmentLimitationsNote: finding.assessmentLimitationsNote,
    regulatoryManagementStatus: finding.regulatoryManagementStatus,
    regulatoryManagementNote:  finding.regulatoryManagementNote,
    regulatoryReviewedAt:      finding.regulatoryReviewedAt?.toISOString() ?? null,
    confidenceScore:           finding.confidenceScore,
    rawSignals:                finding.rawSignals as Record<string, unknown>,
    lastReaffirmedAt:          finding.lastReaffirmedAt.toISOString(),
    firstDetectedAt:           finding.firstDetectedAt.toISOString(),
    regulatoryRef:             finding.regulatoryRef,
    regulatoryNote:            finding.regulatoryNote,
    regulatoryReference: finding.regulatoryReference ? {
      id:                              finding.regulatoryReference.id,
      standardIdentifier:              finding.regulatoryReference.standardIdentifier,
      officialTitle:                   finding.regulatoryReference.officialTitle,
      officialSourceUrl:               finding.regulatoryReference.officialSourceUrl,
      secondarySourceUrl:              finding.regulatoryReference.secondarySourceUrl,
      regulatoryAuthority:             finding.regulatoryReference.regulatoryAuthority,
      jurisdiction:                    finding.regulatoryReference.jurisdiction,
      jurisdictionType:                finding.regulatoryReference.jurisdictionType,
      industryApplicability:           finding.regulatoryReference.industryApplicability,
      requirementSummary:              finding.regulatoryReference.requirementSummary,
      applicabilityConditions:         finding.regulatoryReference.applicabilityConditions,
      relevantOperationalCircumstances: finding.regulatoryReference.relevantOperationalCircumstances,
      lastVerifiedAt:                  finding.regulatoryReference.lastVerifiedAt.toISOString(),
      referenceVersion:                finding.regulatoryReference.referenceVersion,
      verificationStatus:              finding.regulatoryReference.verificationStatus,
      notes:                           finding.regulatoryReference.notes,
    } : null,
    actions: finding.actions.map(a => ({
      id:             a.id,
      title:          a.title,
      status:         a.status,
      priority:       a.priority,
      dueDate:        a.dueDate?.toISOString() ?? null,
      completedAt:    a.completedAt?.toISOString() ?? null,
      assigneeUserId: a.assigneeUserId,
      effectivenessRecord: a.effectivenessRecord ? {
        id:              a.effectivenessRecord.id,
        monitoringStatus: a.effectivenessRecord.monitoringStatus,
      } : null,
    })),
    historyEvents: finding.historyEvents.map(e => ({
      id:         e.id,
      fromStatus: e.fromStatus,
      toStatus:   e.toStatus,
      actorName:  e.actorName,
      actorType:  e.actorType,
      note:       e.note,
      createdAt:  e.createdAt.toISOString(),
    })),
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-6">
      <div className="mb-4">
        <Link href="/risk-intelligence/regulatory" className="text-sm text-gray-500 hover:text-gray-700">
          ← Regulatory Awareness
        </Link>
      </div>
      <RegulatoryFindingDetailClient finding={serialized} orgRole={session.role} />
    </div>
  )
}
