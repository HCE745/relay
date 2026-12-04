/**
 * GET /api/risk-intelligence
 * Returns the most recent assessment + open findings for the dashboard.
 *
 * POST /api/risk-intelligence
 * Triggers a manual analysis run (ADMIN/MANAGER only).
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { runRiskAnalysis } from "@/lib/risk-intelligence/engine"

export const dynamic = "force-dynamic"

export async function GET(_request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  // Role scoping: supervisor sees org-level only (read-only), no sub-scoping in Phase I
  const isManagerOrAbove = ["ADMIN", "MANAGER"].includes(session.role)

  const [latestAssessment, openFindings] = await Promise.all([
    prisma.riskAssessment.findFirst({
      where: { organizationId: session.organizationId },
      orderBy: { assessedAt: "desc" },
      include: { domainScores: { orderBy: { domain: "asc" } } },
    }),
    prisma.riskFinding.findMany({
      where: {
        organizationId: session.organizationId,
        status:         { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] },
      },
      orderBy: [
        { severity: "desc" },
        { lastReaffirmedAt: "desc" },
      ],
      include: {
        _count: { select: { evidence: true, actions: true } },
      },
    }),
  ])

  // Count active preventive actions
  const activeActionCount = isManagerOrAbove
    ? await prisma.riskPreventiveAction.count({
        where: {
          organizationId: session.organizationId,
          status: { in: ["APPROVED", "IN_PROGRESS"] },
        },
      })
    : 0

  return NextResponse.json({
    latestAssessment,
    openFindings,
    activeActionCount,
    isManagerOrAbove,
  })
}

export async function POST(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!["ADMIN", "MANAGER"].includes(session.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  const { assessmentId, overallScore, domainResults } = await runRiskAnalysis(
    session.organizationId,
    "manual",
  )

  return NextResponse.json({ assessmentId, overallScore, domainCount: domainResults.length })
}
