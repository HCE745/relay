import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { backfillDemoAuditEvents, backfillDemoInvestigationData } from "@/lib/audit-event-backfill"

export const dynamic = "force-dynamic"

/**
 * POST /api/super-admin/seed-org-audit-events
 *
 * Seeds audit events and investigation data for a specified test organization.
 * Safety contract: only operates on orgs with isDemo: true.
 *
 * Body: { orgId: string }
 *
 * Response: { orgId, orgName, backfilled, alreadyPopulated, eventsInserted, investigationUpdated }
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const session = await getSession()
  if (!session?.superAdmin || !session.superAdminId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let body: { orgId?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  if (!body.orgId) {
    return NextResponse.json({ error: "orgId is required" }, { status: 400 })
  }

  const org = await prisma.organization.findUnique({
    where: { id: body.orgId },
    select: { id: true, name: true, isDemo: true },
  })

  if (!org) {
    return NextResponse.json({ error: "Organization not found" }, { status: 404 })
  }

  // Safety: only seed demo/test orgs to prevent accidental writes to real customer data
  if (!org.isDemo) {
    return NextResponse.json(
      {
        error: "This org is not flagged as a demo/test organization. " +
               "Only orgs with isDemo=true can be seeded via this endpoint. " +
               "Confirm this is a designated test org before seeding.",
        orgName: org.name,
        isDemo:  org.isDemo,
      },
      { status: 403 },
    )
  }

  const [auditResult, investigationResult] = await Promise.all([
    backfillDemoAuditEvents(org.id, { skipDemoCheck: true }),
    backfillDemoInvestigationData(org.id, { skipDemoCheck: true, limit: 10 }),
  ])

  return NextResponse.json({
    ok:                   true,
    orgId:                org.id,
    orgName:              org.name,
    backfilled:           auditResult.backfilled,
    alreadyPopulated:     auditResult.alreadyPopulated,
    eventsInserted:       auditResult.eventsInserted,
    investigationUpdated: investigationResult.updated,
  })
}
