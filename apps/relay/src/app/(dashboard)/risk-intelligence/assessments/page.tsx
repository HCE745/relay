import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { FORMULA_VERSION, scoreLabel } from "@/lib/risk-intelligence/types"
import { AssessmentsClient } from "./assessments-client"
import { loadOrgLocations } from "@/lib/risk-intelligence/risk-report-data"

export const dynamic = "force-dynamic"

export default async function AssessmentsPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  const [assessments, org, locations] = await Promise.all([
    prisma.riskAssessment.findMany({
      where:   { organizationId: session.organizationId },
      orderBy: { assessedAt: "desc" },
      include: { domainScores: { select: { domain: true, score: true, dataSufficient: true } } },
      take:    50,
    }),
    prisma.organization.findUnique({
      where:  { id: session.organizationId },
      select: { riskAssessmentInProgress: true, nextRiskAssessmentAt: true, lastRiskAssessmentAt: true },
    }),
    loadOrgLocations(session.organizationId),
  ])

  return (
    <AssessmentsClient
      assessments={assessments.map(a => ({
        id:               a.id,
        assessedAt:       a.assessedAt.toISOString(),
        overallScore:     a.overallScore,
        totalFindings:    a.totalFindings,
        criticalFindings: a.criticalFindings,
        formulaVersion:   a.formulaVersion,
        assessmentStatus: a.assessmentStatus,
        triggerReason:    a.triggerReason ?? "scheduled",
        aiInterpretation: a.aiInterpretation as Record<string, unknown> | null,
        aiTokensUsed:     a.aiTokensUsed,
        domainScores:     a.domainScores,
      }))}
      currentFormulaVersion={FORMULA_VERSION}
      inProgress={org?.riskAssessmentInProgress ?? false}
      nextAt={org?.nextRiskAssessmentAt?.toISOString() ?? null}
      lastAt={org?.lastRiskAssessmentAt?.toISOString() ?? null}
      locations={locations}
    />
  )
}
