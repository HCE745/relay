import { redirect } from "next/navigation"
import { Header } from "@/components/layout/header"
import { FeatureFlagGate } from "@/components/layout/feature-flag-gate"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { RiskIntelligenceClient } from "./risk-intelligence-client"

export const dynamic = "force-dynamic"

export default async function RiskIntelligencePage() {
  const session = await getSession()
  if (!session) redirect("/login")
  if (!["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)) redirect("/dashboard")

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })

  if (!org?.risk_intelligence_enabled) {
    return (
      <div>
        <Header title="Risk Intelligence" />
        <FeatureFlagGate
          featureName="Risk Intelligence"
          description="Risk Intelligence continuously analyzes your operational data to surface safety risks, equipment failures, compliance gaps, and performance issues before they escalate. Contact support to enable this feature."
        />
      </div>
    )
  }

  const isManagerOrAbove = ["ADMIN", "MANAGER"].includes(session.role)

  const [latestAssessment, openFindings, activeActionCount] = await Promise.all([
    prisma.riskAssessment.findFirst({
      where:   { organizationId: session.organizationId },
      orderBy: { assessedAt: "desc" },
      include: { domainScores: { orderBy: { domain: "asc" } } },
    }),
    prisma.riskFinding.findMany({
      where:   { organizationId: session.organizationId, status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] } },
      orderBy: [{ severity: "desc" }, { lastReaffirmedAt: "desc" }],
      include: { _count: { select: { evidence: true, actions: true } } },
    }),
    isManagerOrAbove
      ? prisma.riskPreventiveAction.count({
          where: { organizationId: session.organizationId, status: { in: ["APPROVED", "IN_PROGRESS"] } },
        })
      : Promise.resolve(0),
  ])

  return (
    <div>
      <Header title="Risk Intelligence" />
      <RiskIntelligenceClient
        latestAssessment={latestAssessment ? {
          id:                      latestAssessment.id,
          assessedAt:              latestAssessment.assessedAt.toISOString(),
          overallScore:            latestAssessment.overallScore,
          scoredDomains:           latestAssessment.scoredDomains,
          insufficientDataDomains: latestAssessment.insufficientDataDomains,
          totalFindings:           latestAssessment.totalFindings,
          criticalFindings:        latestAssessment.criticalFindings,
          triggerReason:           latestAssessment.triggerReason,
          domainScores:            latestAssessment.domainScores.map(d => ({
            domain:         d.domain,
            score:          d.score,
            dataSufficient: d.dataSufficient,
            dataPointCount: d.dataPointCount,
          })),
        } : null}
        openFindings={openFindings.map(f => ({
          id:              f.id,
          domain:          f.domain,
          subdomain:       f.subdomain,
          title:           f.title,
          description:     f.description,
          severity:        f.severity,
          status:          f.status,
          dataSufficient:  f.dataSufficient,
          dataPointCount:  f.dataPointCount,
          regulatoryRef:   f.regulatoryRef,
          regulatoryNote:  f.regulatoryNote,
          firstDetectedAt: f.firstDetectedAt.toISOString(),
          lastReaffirmedAt: f.lastReaffirmedAt.toISOString(),
          evidenceCount:   f._count.evidence,
          actionCount:     f._count.actions,
        }))}
        activeActionCount={activeActionCount}
        isManagerOrAbove={isManagerOrAbove}
        orgId={session.organizationId}
      />
    </div>
  )
}
