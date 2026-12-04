/**
 * POST /api/risk-intelligence/analyze
 * Manual trigger for a demo org analysis (used by the dashboard "Run Analysis" button).
 * Alias for POST /api/risk-intelligence but kept separate to allow distinct rate-limiting.
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { runRiskAnalysis } from "@/lib/risk-intelligence/engine"

export const dynamic = "force-dynamic"

export async function POST(_request: NextRequest) {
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

  return NextResponse.json({
    ok: true,
    assessmentId,
    overallScore,
    domainCount: domainResults.length,
    scoredDomains: domainResults.filter(d => d.dataSufficient).length,
  })
}
