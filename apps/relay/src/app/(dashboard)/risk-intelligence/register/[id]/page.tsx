import { redirect, notFound } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { FindingDetailClient } from "./finding-detail-client"

export const dynamic = "force-dynamic"

export default async function FindingDetailPage({ params }: { params: { id: string } }) {
  const session = await getSession()
  if (!session) redirect("/login")

  const finding = await prisma.riskFinding.findFirst({
    where:   { id: params.id, organizationId: session.organizationId },
    include: {
      evidence:      { orderBy: { capturedAt: "desc" } },
      actions:       { orderBy: { createdAt: "desc" } },
      historyEvents: { orderBy: { createdAt: "asc" } },
    },
  })

  if (!finding) notFound()

  const isManagerOrAbove = ["ADMIN", "MANAGER"].includes(session.role)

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
          id: a.id, title: a.title, status: a.status,
          createdAt: a.createdAt.toISOString(), dueDate: a.dueDate?.toISOString() ?? null,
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
