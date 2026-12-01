import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getSalesSession } from "@/lib/sales-auth"

export const dynamic = "force-dynamic"

const FILTER = { isInternal: false, isBot: false }

export async function GET(req: NextRequest) {
  const session = await getSalesSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const url  = new URL(req.url)
  const days = Math.min(Math.max(parseInt(url.searchParams.get("days") ?? "30"), 7), 90)

  const now      = new Date()
  const since    = new Date(now.getTime() - days * 86_400_000)
  const prevFrom = new Date(now.getTime() - days * 2 * 86_400_000)

  const [
    pageviews,
    prevPageviews,
    visitors,
    prevVisitors,
    sessions,
    prevSessions,
    demoViews,
    prevDemoViews,
    sessionMetricRows,
    prevSessionMetricRows,
    topPagesRows,
    referrerRows,
    countryRows,
    deviceRows,
    browserRows,
    osRows,
    entryRows,
    dailyRows,
    recentVisits,
    attributedClicks,
    returningVisitorRows,
  ] = await Promise.all([
    // Current period
    prisma.websiteVisit.count({ where: { ...FILTER, createdAt: { gte: since } } }),
    // Previous period
    prisma.websiteVisit.count({ where: { ...FILTER, createdAt: { gte: prevFrom, lt: since } } }),

    prisma.websiteVisit.findMany({
      where: { ...FILTER, createdAt: { gte: since } }, select: { visitorId: true }, distinct: ["visitorId"],
    }),
    prisma.websiteVisit.findMany({
      where: { ...FILTER, createdAt: { gte: prevFrom, lt: since } }, select: { visitorId: true }, distinct: ["visitorId"],
    }),

    prisma.websiteVisit.findMany({
      where: { ...FILTER, createdAt: { gte: since } }, select: { sessionId: true }, distinct: ["sessionId"],
    }),
    prisma.websiteVisit.findMany({
      where: { ...FILTER, createdAt: { gte: prevFrom, lt: since } }, select: { sessionId: true }, distinct: ["sessionId"],
    }),

    prisma.websiteVisit.count({ where: { ...FILTER, createdAt: { gte: since }, isDemoPage: true } }),
    prisma.websiteVisit.count({ where: { ...FILTER, createdAt: { gte: prevFrom, lt: since }, isDemoPage: true } }),

    // Session metrics: pagecount, total engagement, first/last timestamp per session
    prisma.$queryRaw<Array<{
      sessionId: string; pagecount: bigint; total_eng: bigint
    }>>`
      SELECT "sessionId",
             COUNT(*)::bigint                AS pagecount,
             COALESCE(SUM("engagementMs"),0)::bigint AS total_eng
      FROM   "WebsiteVisit"
      WHERE  "createdAt" >= ${since}
        AND  "isInternal" = false
        AND  "isBot" = false
      GROUP  BY "sessionId"
    `,
    prisma.$queryRaw<Array<{
      sessionId: string; pagecount: bigint; total_eng: bigint
    }>>`
      SELECT "sessionId",
             COUNT(*)::bigint                AS pagecount,
             COALESCE(SUM("engagementMs"),0)::bigint AS total_eng
      FROM   "WebsiteVisit"
      WHERE  "createdAt" >= ${prevFrom}
        AND  "createdAt" <  ${since}
        AND  "isInternal" = false
        AND  "isBot" = false
      GROUP  BY "sessionId"
    `,

    prisma.$queryRaw<Array<{ page: string; count: bigint; avg_eng: bigint }>>`
      SELECT "page",
             COUNT(*)::bigint AS count,
             COALESCE(AVG("engagementMs"),0)::bigint AS avg_eng
      FROM   "WebsiteVisit"
      WHERE  "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP  BY "page"
      ORDER  BY count DESC
      LIMIT  20
    `,
    prisma.$queryRaw<Array<{ referrer: string | null; count: bigint }>>`
      SELECT COALESCE("referrer",'Direct') AS referrer, COUNT(*) AS count
      FROM   "WebsiteVisit"
      WHERE  "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP  BY "referrer"
      ORDER  BY count DESC
      LIMIT  15
    `,
    prisma.$queryRaw<Array<{ country: string | null; count: bigint }>>`
      SELECT COALESCE("country",'Unknown') AS country, COUNT(*) AS count
      FROM   "WebsiteVisit"
      WHERE  "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP  BY "country"
      ORDER  BY count DESC
      LIMIT  20
    `,
    prisma.$queryRaw<Array<{ deviceType: string | null; count: bigint }>>`
      SELECT COALESCE("deviceType",'unknown') AS "deviceType", COUNT(*) AS count
      FROM   "WebsiteVisit"
      WHERE  "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP  BY "deviceType"
      ORDER  BY count DESC
    `,
    prisma.$queryRaw<Array<{ browser: string | null; count: bigint }>>`
      SELECT COALESCE("browser",'Other') AS browser, COUNT(*) AS count
      FROM   "WebsiteVisit"
      WHERE  "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP  BY "browser"
      ORDER  BY count DESC
    `,
    prisma.$queryRaw<Array<{ os: string | null; count: bigint }>>`
      SELECT COALESCE("os",'Other') AS os, COUNT(*) AS count
      FROM   "WebsiteVisit"
      WHERE  "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP  BY "os"
      ORDER  BY count DESC
    `,

    // Entry pages
    prisma.$queryRaw<Array<{ page: string; count: bigint }>>`
      SELECT "page", COUNT(*) AS count
      FROM   "WebsiteVisit"
      WHERE  "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false AND "isEntry" = true
      GROUP  BY "page"
      ORDER  BY count DESC
      LIMIT  10
    `,

    // Daily timeseries
    prisma.$queryRaw<Array<{ date: string; pageviews: bigint; visitors: bigint }>>`
      SELECT TO_CHAR(DATE("createdAt"),'YYYY-MM-DD') AS date,
             COUNT(*)::bigint                        AS pageviews,
             COUNT(DISTINCT "visitorId")::bigint     AS visitors
      FROM   "WebsiteVisit"
      WHERE  "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP  BY DATE("createdAt")
      ORDER  BY date
    `,

    prisma.websiteVisit.findMany({
      where:   { ...FILTER, createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take:    30,
      select:  {
        id: true, page: true, referrer: true, country: true, city: true,
        deviceType: true, browser: true, trackingToken: true, sessionId: true,
        utmSource: true, utmCampaign: true, createdAt: true, isDemoPage: true, engagementMs: true,
      },
    }),

    prisma.linkClick.findMany({
      where:   { firstClickedAt: { gte: since }, isBotSuspected: false, prospectId: { not: null } },
      include: {
        prospect: { select: { id: true, companyName: true, currentCrmStatus: true } },
        contact:  { select: { id: true, name: true, email: true } },
        crmEmail: { select: { id: true, subject: true, sentAt: true } },
      },
      orderBy: { firstClickedAt: "desc" },
      take:    50,
    }),

    prisma.websiteVisit.findMany({
      where:    { createdAt: { lt: since }, ...FILTER },
      select:   { visitorId: true },
      distinct: ["visitorId"],
    }),
  ])

  const bn = (v: bigint) => Number(v)

  // Session metrics calculation
  const totalSessions      = sessionMetricRows.length
  const bounceSessions     = sessionMetricRows.filter(r => bn(r.pagecount) === 1).length
  const bounceRate         = totalSessions > 0 ? Math.round((bounceSessions / totalSessions) * 100) : 0
  const avgPagesPerSession = totalSessions > 0
    ? Math.round((pageviews / totalSessions) * 10) / 10
    : 0
  const totalEngMs         = sessionMetricRows.reduce((s, r) => s + bn(r.total_eng), 0)
  const avgEngagementMs    = totalSessions > 0 ? Math.round(totalEngMs / totalSessions) : 0

  const prevTotalSessions   = prevSessionMetricRows.length
  const prevBounceSessions  = prevSessionMetricRows.filter(r => bn(r.pagecount) === 1).length
  const prevBounceRate      = prevTotalSessions > 0 ? Math.round((prevBounceSessions / prevTotalSessions) * 100) : 0

  // New vs returning
  const allVisitorIds   = new Set(visitors.map(r => r.visitorId))
  const priorVisitorIds = new Set(returningVisitorRows.map(r => r.visitorId))
  const returningCount  = [...allVisitorIds].filter(id => priorVisitorIds.has(id)).length
  const newCount        = allVisitorIds.size - returningCount

  // Conversion funnel (unique visitors per stage within period)
  const funnelData = await prisma.$queryRaw<Array<{ page: string; visitors: bigint }>>`
    SELECT "page", COUNT(DISTINCT "visitorId")::bigint AS visitors
    FROM   "WebsiteVisit"
    WHERE  "createdAt" >= ${since}
      AND  "isInternal" = false
      AND  "isBot" = false
      AND  "page" IN ('/', '/demo', '/demo-video', '/book-demo', '/register', '/sign-up')
    GROUP  BY "page"
  `
  const funnelMap  = Object.fromEntries(funnelData.map(r => [r.page, bn(r.visitors)]))
  const funnelHome = funnelMap["/"] ?? 0
  const funnelDemo = Math.max(
    funnelMap["/demo"] ?? 0,
    funnelMap["/demo-video"] ?? 0,
    funnelMap["/book-demo"] ?? 0,
  )
  const funnelReg  = Math.max(funnelMap["/register"] ?? 0, funnelMap["/sign-up"] ?? 0)

  return NextResponse.json({
    days,
    pageviews,
    visitors: allVisitorIds.size,
    sessions: totalSessions,
    demoViews,
    avgEngagementMs,
    bounceRate,
    avgPagesPerSession,
    newVisitors:       newCount,
    returningVisitors: returningCount,

    prev: {
      pageviews:  prevPageviews,
      visitors:   prevVisitors.length,
      sessions:   prevTotalSessions,
      demoViews:  prevDemoViews,
      bounceRate: prevBounceRate,
    },

    topPages:    topPagesRows.map(r  => ({ page: r.page, count: bn(r.count), avgEngagementMs: bn(r.avg_eng) })),
    referrers:   referrerRows.map(r  => ({ referrer: r.referrer ?? "Direct", count: bn(r.count) })),
    countries:   countryRows.map(r   => ({ country: r.country ?? "Unknown",  count: bn(r.count) })),
    devices:     deviceRows.map(r    => ({ device: r.deviceType ?? "unknown", count: bn(r.count) })),
    browsers:    browserRows.map(r   => ({ browser: r.browser ?? "Other",    count: bn(r.count) })),
    os:          osRows.map(r        => ({ os: r.os ?? "Other",              count: bn(r.count) })),
    entryPages:  entryRows.map(r     => ({ page: r.page,                     count: bn(r.count) })),
    timeseries:  dailyRows.map(r     => ({
      date:      String(r.date).slice(0, 10),
      pageviews: bn(r.pageviews),
      visitors:  bn(r.visitors),
    })),

    funnel: { home: funnelHome, demo: funnelDemo, register: funnelReg },

    recentVisits:     recentVisits,
    attributedClicks: attributedClicks,
  })
}
