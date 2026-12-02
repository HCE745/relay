import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getSalesSession } from "@/lib/sales-auth"

export const dynamic = "force-dynamic"

// POST /api/sales/website-analytics/cleanup
// Restricted to isManager (admin_sales or superAdmin).
// Actions mirror /api/super-admin/crm/website-analytics/cleanup.

export async function POST(req: NextRequest) {
  const session = await getSalesSession()
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (!session.isManager) return NextResponse.json({ error: "Forbidden — manager or admin required" }, { status: 403 })

  let body: {
    action: string
    before?: string
    sessionId?: string
    visitId?: string
    exclusionReason?: string
  }
  try {
    body = await req.json() as typeof body
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 })
  }

  const { action } = body

  if (action === "mark_app_internal") {
    const { count } = await prisma.websiteVisit.updateMany({
      where: { source: "app", isInternal: false },
      data:  { isInternal: true, exclusionReason: "app_internal_route" },
    })
    return NextResponse.json({ ok: true, updated: count })
  }

  if (action === "mark_before") {
    if (!body.before) return NextResponse.json({ error: "before date required" }, { status: 400 })
    const before = new Date(body.before)
    if (isNaN(before.getTime())) return NextResponse.json({ error: "invalid date" }, { status: 400 })
    const { count } = await prisma.websiteVisit.updateMany({
      where: { createdAt: { lt: before }, isInternal: false },
      data:  { isInternal: true, exclusionReason: "pre_tracker_install" },
    })
    return NextResponse.json({ ok: true, updated: count })
  }

  if (action === "exclude_session") {
    if (!body.sessionId) return NextResponse.json({ error: "sessionId required" }, { status: 400 })
    const { count } = await prisma.websiteVisit.updateMany({
      where: { sessionId: body.sessionId },
      data:  { isInternal: true, exclusionReason: "manual_exclusion" },
    })
    return NextResponse.json({ ok: true, updated: count })
  }

  if (action === "include_session") {
    if (!body.sessionId) return NextResponse.json({ error: "sessionId required" }, { status: 400 })
    const { count } = await prisma.websiteVisit.updateMany({
      where: { sessionId: body.sessionId, exclusionReason: "manual_exclusion" },
      data:  { isInternal: false, exclusionReason: null },
    })
    return NextResponse.json({ ok: true, updated: count })
  }

  if (action === "backfill_source") {
    await prisma.$executeRaw`
      UPDATE "WebsiteVisit"
      SET "source" = CASE
        WHEN "hostname" IN ('getrelay.software', 'www.getrelay.software') THEN 'marketing_site'
        WHEN "hostname" = 'app.getrelay.software' THEN 'app'
        ELSE 'unknown'
      END
      WHERE "source" = 'unknown'
    `
    await prisma.$executeRaw`
      UPDATE "WebsiteVisit"
      SET "isInternal" = true, "exclusionReason" = 'app_internal_route'
      WHERE "source" = 'app'
        AND "isInternal" = false
        AND "page" NOT IN ('/', '/demo', '/demo-video', '/book-demo', '/tour', '/subscribe', '/register')
        AND "page" NOT LIKE '/onboarding%'
        AND "page" NOT LIKE '/report/%'
        AND "page" NOT LIKE '/survey/%'
    `
    return NextResponse.json({ ok: true })
  }

  if (action === "mark_app_internal") {
    const { count } = await prisma.websiteVisit.updateMany({
      where: { source: "app", isInternal: false },
      data:  { isInternal: true, exclusionReason: "app_internal_route" },
    })
    return NextResponse.json({ ok: true, updated: count })
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 })
}
