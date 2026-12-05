import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { TrendsClient } from "./trends-client"
import { FORMULA_VERSION } from "@/lib/risk-intelligence/types"

export const dynamic = "force-dynamic"

export default async function TrendsPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  // Only return assessments matching the current formula version
  // (FORMULA_VERSION 1 scores were higher=better; FORMULA_VERSION 2 is higher=more risk)
  const assessments = await prisma.riskAssessment.findMany({
    where:   { organizationId: session.organizationId, assessmentStatus: "COMPLETE", formulaVersion: FORMULA_VERSION },
    orderBy: { assessedAt: "asc" },
    include: { domainScores: { orderBy: { domain: "asc" } } },
    take: 90,
  })

  const hasV1Assessments = await prisma.riskAssessment.count({
    where: { organizationId: session.organizationId, formulaVersion: 1 },
  })

  return (
    <TrendsClient
      assessments={assessments.map(a => ({
        id:              a.id,
        assessedAt:      a.assessedAt.toISOString(),
        overallScore:    a.overallScore,
        totalFindings:   a.totalFindings,
        criticalFindings: a.criticalFindings,
        formulaVersion:  a.formulaVersion,
        domainScores: a.domainScores.map(d => ({
          domain: d.domain, score: d.score, dataSufficient: d.dataSufficient,
        })),
      }))}
      hasIncompatibleHistory={hasV1Assessments > 0}
      currentFormulaVersion={FORMULA_VERSION}
    />
  )
}
