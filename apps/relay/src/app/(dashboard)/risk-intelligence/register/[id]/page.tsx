import { redirect, notFound } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { FindingDetailClient } from "./finding-detail-client"

export const dynamic = "force-dynamic"

export default async function FindingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) redirect("/login")

  const { id } = await params

  const finding = await prisma.riskFinding.findFirst({
    where:   { id, organizationId: session.organizationId },
    include: {
      evidence:      { orderBy: { capturedAt: "desc" } },
      actions:       {
        orderBy: { createdAt: "desc" },
        include: {
          effectivenessRecord: {
            select: {
              id: true,
              monitoringStatus: true,
              monitoringPeriodEndsAt: true,
              implementationDate: true,
              observedImprovement: true,
              recurrenceNote: true,
              successCriteria: true,
            },
          },
        },
      },
      historyEvents: { orderBy: { createdAt: "asc" } },
    },
  })

  if (!finding) notFound()

  const isManagerOrAbove = ["ADMIN", "MANAGER"].includes(session.role)

  // Load linked assignments for each action that has one
  const actionIdsWithAssignment = finding.actions
    .filter(a => a.assignmentId)
    .map(a => a.assignmentId!)

  const assignments = actionIdsWithAssignment.length > 0
    ? await prisma.assignment.findMany({
        where: {
          id:    { in: actionIdsWithAssignment },
          orgId: session.organizationId,
        },
        select: {
          id: true,
          title: true,
          status: true,
          dueDate: true,
          completedAt: true,
          linkedRiskActionId: true,
          assignee: { select: { id: true, name: true } },
        },
      })
    : []

  const assignmentByActionId = Object.fromEntries(
    assignments.map(a => [a.linkedRiskActionId!, a])
  )

  return (
    <FindingDetailClient
      finding={{
        id:              finding.id,
        domain:          finding.domain,
        subdomain:       finding.subdomain,
        title:           finding.title,
        description:     finding.description,
        severity:        finding.severity,
        status:          finding.status,
        dataSufficient:  finding.dataSufficient,
        dataPointCount:  finding.dataPointCount,
        confidenceScore: finding.confidenceScore,
        regulatoryRef:   finding.regulatoryRef,
        regulatoryNote:  finding.regulatoryNote,
        rawSignals:      finding.rawSignals as Record<string, unknown>,
        firstDetectedAt: finding.firstDetectedAt.toISOString(),
        lastReaffirmedAt: finding.lastReaffirmedAt.toISOString(),
        staleSince:      finding.staleSince?.toISOString() ?? null,
        resolvedAt:      finding.resolvedAt?.toISOString() ?? null,
        formulaVersion:  finding.formulaVersion,
        evidence: finding.evidence.map(e => ({
          id: e.id, entityType: e.entityType, entityId: e.entityId,
          relevanceNote: e.relevanceNote, capturedAt: e.capturedAt.toISOString(),
        })),
        actions: finding.actions.map(a => ({
          id:              a.id,
          title:           a.title,
          status:          a.status,
          priority:        a.priority,
          source:          a.source,
          createdAt:       a.createdAt.toISOString(),
          dueDate:         a.dueDate?.toISOString() ?? null,
          completedAt:     a.completedAt?.toISOString() ?? null,
          authorizedAt:    a.authorizedAt?.toISOString() ?? null,
          assignmentId:    a.assignmentId,
          dismissalReason: a.dismissalReason,
          successCriteria: a.successCriteria,
          effectivenessRecord: a.effectivenessRecord ? {
            id:                     a.effectivenessRecord.id,
            monitoringStatus:       a.effectivenessRecord.monitoringStatus,
            monitoringPeriodEndsAt: a.effectivenessRecord.monitoringPeriodEndsAt?.toISOString() ?? null,
            implementationDate:     a.effectivenessRecord.implementationDate?.toISOString() ?? null,
            observedImprovement:    a.effectivenessRecord.observedImprovement,
            recurrenceNote:         a.effectivenessRecord.recurrenceNote,
            successCriteria:        a.effectivenessRecord.successCriteria,
          } : null,
          assignment: assignmentByActionId[a.id] ? {
            id:          assignmentByActionId[a.id].id,
            title:       assignmentByActionId[a.id].title,
            status:      assignmentByActionId[a.id].status,
            dueDate:     assignmentByActionId[a.id].dueDate?.toISOString() ?? null,
            completedAt: assignmentByActionId[a.id].completedAt?.toISOString() ?? null,
            assignee:    assignmentByActionId[a.id].assignee,
          } : null,
        })),
        historyEvents: finding.historyEvents.map(h => ({
          id: h.id, fromStatus: h.fromStatus, toStatus: h.toStatus,
          actorName: h.actorName, actorType: h.actorType, note: h.note,
          createdAt: h.createdAt.toISOString(),
        })),
      }}
      isManagerOrAbove={isManagerOrAbove}
    />
  )
}
