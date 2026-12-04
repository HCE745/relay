import { NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { backfillDemoAuditEvents, backfillDemoInvestigationData } from "@/lib/audit-event-backfill"

export const dynamic = "force-dynamic"

/**
 * POST /api/demo/backfill-audit-events
 *
 * Backfills audit events and investigation data for demo/test sessions created
 * before the audit timeline feature was deployed. Safe to call repeatedly —
 * only issues with 0 audit events are touched, and skipDuplicates guards against
 * double-inserts if two requests race.
 *
 * Requirements:
 *  - Must be authenticated
 *  - Org must have isDemo: true
 *
 * Response: { backfilled, alreadyPopulated, eventsInserted, investigationUpdated }
 */
export async function POST(): Promise<NextResponse> {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { isDemo: true },
  })

  if (!org?.isDemo) {
    return NextResponse.json(
      { error: "This endpoint is only available for demo organizations." },
      { status: 403 },
    )
  }

  const [auditResult, investigationResult] = await Promise.all([
    backfillDemoAuditEvents(session.organizationId, { skipDemoCheck: true }),
    backfillDemoInvestigationData(session.organizationId, { skipDemoCheck: true, limit: 5 }),
  ])

  return NextResponse.json({
    ok: true,
    backfilled:            auditResult.backfilled,
    alreadyPopulated:      auditResult.alreadyPopulated,
    eventsInserted:        auditResult.eventsInserted,
    investigationUpdated:  investigationResult.updated,
  })
}
