import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { runRiskAnalysis } from "@/lib/risk-intelligence/engine"

export const dynamic = "force-dynamic"

// Called daily. Runs risk analysis for all orgs with risk_intelligence_enabled = true.
// Only demo orgs are eligible during development (Phase I constraint).
export async function POST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const orgs = await prisma.organization.findMany({
    where: {
      risk_intelligence_enabled: true,
      subscriptionStatus: { in: ["active", "trialing"] },
    },
    select: { id: true, name: true, isDemo: true },
  })

  let analyzed = 0
  let errors   = 0
  const results: Array<{ orgId: string; overallScore: number | null; error?: string }> = []

  for (const org of orgs) {
    try {
      const { overallScore } = await runRiskAnalysis(org.id, "cron")
      results.push({ orgId: org.id, overallScore })
      analyzed++
    } catch (err) {
      console.error(`Risk analysis failed for org ${org.id} (${org.name}):`, err)
      results.push({ orgId: org.id, overallScore: null, error: String(err) })
      errors++
    }
  }

  return NextResponse.json({ ok: true, analyzed, errors, results })
}
