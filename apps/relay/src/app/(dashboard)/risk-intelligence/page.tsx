import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { RiskOverviewClient } from "./risk-overview-client"

export const dynamic = "force-dynamic"

export default async function RiskIntelligencePage() {
  const session = await getSession()
  if (!session) redirect("/login")

  const [latestAssessment, criticalFindings, highFindings, staleCount, activeActionCount] = await Promise.all([
    prisma.riskAssessment.findFirst({
      where:   { organizationId: session.organizationId, assessmentStatus: "COMPLETE" },
      orderBy: { assessedAt: "desc" },
      include: { domainScores: { orderBy: { domain: "asc" } } },
    }),
    prisma.riskFinding.findMany({
      where:   { organizationId: session.organizationId, severity: "CRITICAL", status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] } },
      orderBy: { firstDetectedAt: "asc" },
      include: { _count: { select: { evidence: true } } },
      take: 10,
    }),
    prisma.riskFinding.findMany({
      where:   { organizationId: session.organizationId, severity: "HIGH", status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] } },
      orderBy: { lastReaffirmedAt: "desc" },
      include: { _count: { select: { evidence: true } } },
      take: 10,
    }),
    prisma.riskFinding.count({
      where: { organizationId: session.organizationId, status: "STALE" },
    }),
    prisma.riskPreventiveAction.count({
      where: { organizationId: session.organizationId, status: { in: ["APPROVED", "IN_PROGRESS"] } },
    }),
  ])

  const serialize = (f: typeof criticalFindings[0]) => ({
    id:              f.id,
    domain:          f.domain,
    subdomain:       f.subdomain,
    title:           f.title,
    description:     f.description,
    severity:        f.severity,
    status:          f.status,
    firstDetectedAt: f.firstDetectedAt.toISOString(),
    lastReaffirmedAt: f.lastReaffirmedAt.toISOString(),
    evidenceCount:   f._count.evidence,
    regulatoryRef:   f.regulatoryRef,
  })

  return (
    <RiskOverviewClient
      latestAssessment={latestAssessment ? {
        id:                      latestAssessment.id,
        assessedAt:              latestAssessment.assessedAt.toISOString(),
        overallScore:            latestAssessment.overallScore,
        scoredDomains:           latestAssessment.scoredDomains,
        insufficientDataDomains: latestAssessment.insufficientDataDomains,
        totalFindings:           latestAssessment.totalFindings,
        criticalFindings:        latestAssessment.criticalFindings,
        aiInterpretation:        latestAssessment.aiInterpretation as Record<string, unknown> | null,
        domainScores: latestAssessment.domainScores.map(d => ({
          domain: d.domain, score: d.score, dataSufficient: d.dataSufficient, dataPointCount: d.dataPointCount,
        })),
      } : null}
      criticalFindings={criticalFindings.map(serialize)}
      highFindings={highFindings.map(serialize)}
      staleCount={staleCount}
      activeActionCount={activeActionCount}
      orgId={session.organizationId}
    />
  )
}
