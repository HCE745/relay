import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@/generated/prisma/client"
import { getSalesSession } from "@/lib/sales-auth"

export const dynamic = "force-dynamic"

function csvRow(fields: (string | number | null | undefined)[]): string {
  return fields
    .map(f => {
      const s = String(f ?? "")
      return s.includes(",") || s.includes('"') || s.includes("\n")
        ? `"${s.replace(/"/g, '""')}"`
        : s
    })
    .join(",")
}

function csvHeader(res: NextResponse, filename: string) {
  res.headers.set("Content-Type", "text/csv; charset=utf-8")
  res.headers.set("Content-Disposition", `attachment; filename="${filename}"`)
  return res
}

// GET /api/sales/website-analytics/export?type=visitors|pages|campaigns&range=30d&view=marketing
export async function GET(req: NextRequest) {
  const session = await getSalesSession()
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const sp    = req.nextUrl.searchParams
  const type  = sp.get("type") ?? "visitors"
  const view  = sp.get("view") ?? "marketing"
  const range = sp.get("range") ?? "30d"
  const from  = sp.get("from")
  const to    = sp.get("to")

  // Date range
  let since: Date | null = null
  let until: Date | null = null
  if (range === "custom" && from && to) {
    since = new Date(from)
    until = new Date(to + "T23:59:59Z")
  } else if (range !== "all") {
    const days = range === "today" ? 1 : range === "yesterday" ? 2 : range === "7d" ? 7 : range === "90d" ? 90 : 30
    since = new Date(Date.now() - days * 86_400_000)
  }

  // Source filter
  const sourceStr = view === "app" ? "app" : view === "all" ? null : "marketing_site"
  // Leading space prevents "$1AND" syntax error when fragments are concatenated
  const srcFrag   = sourceStr ? Prisma.sql` AND "source" = ${sourceStr}` : Prisma.empty
  const sinceFrag = since ? Prisma.sql` AND "createdAt" >= ${since}` : Prisma.empty
  const untilFrag = until ? Prisma.sql` AND "createdAt" < ${until}` : Prisma.empty

  const dateLabel = since ? since.toISOString().slice(0, 10) : "all"
  const stamp     = new Date().toISOString().slice(0, 10)

  if (type === "pages") {
    const rows = await prisma.$queryRaw<Array<{ page: string; views: bigint; visitors: bigint; avg_eng: bigint }>>`
      SELECT "page",
        COUNT(*)::bigint AS views,
        COUNT(DISTINCT "visitorId")::bigint AS visitors,
        COALESCE(AVG("engagementMs"),0)::bigint AS avg_eng
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "page" ORDER BY views DESC LIMIT 500
    `
    const lines = [
      csvRow(["Page", "Views", "Unique Visitors", "Avg Engagement (s)"]),
      ...rows.map(r => csvRow([r.page, Number(r.views), Number(r.visitors), Math.round(Number(r.avg_eng) / 1000)])),
    ]
    return csvHeader(
      new NextResponse(lines.join("\n")),
      `relay-pages-${view}-${dateLabel}-${stamp}.csv`
    )
  }

  if (type === "campaigns") {
    const rows = await prisma.$queryRaw<Array<{ utm_source: string; utm_medium: string | null; utm_campaign: string | null; views: bigint; visitors: bigint }>>`
      SELECT "utmSource" AS utm_source, "utmMedium" AS utm_medium, "utmCampaign" AS utm_campaign,
        COUNT(*)::bigint AS views, COUNT(DISTINCT "visitorId")::bigint AS visitors
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false AND "utmSource" IS NOT NULL
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "utmSource", "utmMedium", "utmCampaign"
      ORDER BY views DESC LIMIT 500
    `
    const lines = [
      csvRow(["UTM Source", "UTM Medium", "UTM Campaign", "Views", "Unique Visitors"]),
      ...rows.map(r => csvRow([r.utm_source, r.utm_medium, r.utm_campaign, Number(r.views), Number(r.visitors)])),
    ]
    return csvHeader(
      new NextResponse(lines.join("\n")),
      `relay-campaigns-${view}-${dateLabel}-${stamp}.csv`
    )
  }

  if (type === "sessions") {
    const rows = await prisma.$queryRaw<Array<{
      sessionId: string; first_view: Date; last_view: Date;
      pagecount: bigint; total_eng: bigint; country: string | null;
      device: string | null; browser: string | null;
      utm_source: string | null; referrer: string | null; has_token: bigint;
    }>>`
      SELECT "sessionId",
        MIN("createdAt") AS first_view,
        MAX("createdAt") AS last_view,
        COUNT(*)::bigint AS pagecount,
        COALESCE(SUM("engagementMs"),0)::bigint AS total_eng,
        MAX("country") AS country,
        MAX("deviceType") AS device,
        MAX("browser") AS browser,
        MAX("utmSource") AS utm_source,
        MAX("referrer") AS referrer,
        COUNT("trackingToken")::bigint AS has_token
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "sessionId"
      ORDER BY MIN("createdAt") DESC
      LIMIT 5000
    `
    const lines = [
      csvRow(["Session ID", "First View", "Last View", "Pages", "Engagement (s)", "Country", "Device", "Browser", "UTM Source", "Referrer", "Attributed"]),
      ...rows.map(r => csvRow([
        r.sessionId, r.first_view.toISOString(), r.last_view.toISOString(),
        Number(r.pagecount), Math.round(Number(r.total_eng) / 1000),
        r.country, r.device, r.browser, r.utm_source, r.referrer,
        Number(r.has_token) > 0 ? "yes" : "no",
      ])),
    ]
    return csvHeader(
      new NextResponse(lines.join("\n")),
      `relay-sessions-${view}-${dateLabel}-${stamp}.csv`
    )
  }

  // Default: visitors
  const rows = await prisma.$queryRaw<Array<{
    visitorId: string; first_seen: Date; last_seen: Date;
    sessions: bigint; pageviews: bigint; total_eng: bigint;
    country: string | null; city: string | null;
    device: string | null; browser: string | null;
    visited_demo: boolean; utm_source: string | null;
    referrer: string | null; has_token: bigint;
  }>>`
    SELECT
      "visitorId",
      MIN("createdAt") AS first_seen,
      MAX("createdAt") AS last_seen,
      COUNT(DISTINCT "sessionId")::bigint AS sessions,
      COUNT(*)::bigint AS pageviews,
      COALESCE(SUM("engagementMs"),0)::bigint AS total_eng,
      MAX("country") AS country,
      MAX("city") AS city,
      MAX("deviceType") AS device,
      MAX("browser") AS browser,
      BOOL_OR("isDemoPage") AS visited_demo,
      MAX("utmSource") AS utm_source,
      MAX("referrer") AS referrer,
      COUNT("trackingToken")::bigint AS has_token
    FROM "WebsiteVisit"
    WHERE "isInternal" = false AND "isBot" = false
      ${srcFrag}${sinceFrag}${untilFrag}
    GROUP BY "visitorId"
    ORDER BY last_seen DESC
    LIMIT 10000
  `
  const lines = [
    csvRow(["Visitor ID", "First Seen", "Last Seen", "Sessions", "Page Views", "Engagement (s)", "Country", "City", "Device", "Browser", "Viewed Demo", "UTM Source", "Referrer", "Attributed"]),
    ...rows.map(r => csvRow([
      r.visitorId, r.first_seen.toISOString(), r.last_seen.toISOString(),
      Number(r.sessions), Number(r.pageviews), Math.round(Number(r.total_eng) / 1000),
      r.country, r.city, r.device, r.browser,
      r.visited_demo ? "yes" : "no",
      r.utm_source, r.referrer, Number(r.has_token) > 0 ? "yes" : "no",
    ])),
  ]
  return csvHeader(
    new NextResponse(lines.join("\n")),
    `relay-visitors-${view}-${dateLabel}-${stamp}.csv`
  )
}
