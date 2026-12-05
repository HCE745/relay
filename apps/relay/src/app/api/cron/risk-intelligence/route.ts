import { NextRequest, NextResponse } from "next/server"
import { processScheduledAssessments } from "@/lib/risk-intelligence/engine"

export const dynamic = "force-dynamic"

// Daily cron: processes all orgs due for their scheduled assessment.
// Concurrency and scheduling handled inside processScheduledAssessments.
export async function POST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { processed, errors } = await processScheduledAssessments()
  return NextResponse.json({ ok: true, processed, errors })
}
