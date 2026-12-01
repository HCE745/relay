import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getSession } from "@/lib/session"

export const dynamic = "force-dynamic"

// POST /api/super-admin/crm/website-analytics/cleanup
// Actions:
//   mark_app_internal   — mark all app.getrelay.software records (source=app) as internal
//   mark_before         — mark all records before a given ISO date as internal
//   mark_exclusion_reason — mark records by exclusionReason as internal
//   exclude_session     — mark all visits in a sessionId as internal
//   exclude_visit       — mark a single visitId as internal
//   include_session     — undo exclusion for a sessionId
//   backfill_source     — re-derive source field from hostname for existing records

export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session?.superAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  let body: {
    action: string
    before?: string      // ISO date string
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
    // Mark all source=app records as internal (they should not appear as marketing visits)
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

  if (action === "mark_exclusion_reason") {
    if (!body.exclusionReason) return NextResponse.json({ error: "exclusionReason required" }, { status: 400 })
    const { count } = await prisma.websiteVisit.updateMany({
      where: { exclusionReason: body.exclusionReason, isInternal: false },
      data:  { isInternal: true },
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

  if (action === "exclude_visit") {
    if (!body.visitId) return NextResponse.json({ error: "visitId required" }, { status: 400 })
    const { count } = await prisma.websiteVisit.updateMany({
      where: { id: body.visitId },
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
    // Re-derive source from hostname for records where source = 'unknown'
    await prisma.$executeRaw`
      UPDATE "WebsiteVisit"
      SET "source" = CASE
        WHEN "hostname" IN ('getrelay.software', 'www.getrelay.software') THEN 'marketing_site'
        WHEN "hostname" = 'app.getrelay.software' THEN 'app'
        ELSE 'unknown'
      END
      WHERE "source" = 'unknown'
    `
    // Also mark all 'app' source records that aren't on allowed public routes as internal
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

  return NextResponse.json({ error: "Unknown action" }, { status: 400 })
}

// GET — return cleanup stats (how many records are currently flagged internal by reason)
export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session?.superAdmin) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const rows = await prisma.$queryRaw<Array<{ exclusionReason: string | null; count: bigint; source: string }>>`
    SELECT "exclusionReason", "source", COUNT(*) AS count
    FROM "WebsiteVisit"
    WHERE "isInternal" = true
    GROUP BY "exclusionReason", "source"
    ORDER BY count DESC
  `

  const totalExternal = await prisma.websiteVisit.count({ where: { isInternal: false, isBot: false } })
  const totalInternal = await prisma.websiteVisit.count({ where: { isInternal: true } })
  const marketingSite = await prisma.websiteVisit.count({
    where: { isInternal: false, isBot: false, source: "marketing_site" },
  })
  const appPublic = await prisma.websiteVisit.count({
    where: { isInternal: false, isBot: false, source: "app" },
  })

  return NextResponse.json({
    summary:    { totalExternal, totalInternal, marketingSite, appPublic },
    byReason:   rows.map(r => ({ reason: r.exclusionReason ?? "none", source: r.source, count: Number(r.count) })),
  })
}
