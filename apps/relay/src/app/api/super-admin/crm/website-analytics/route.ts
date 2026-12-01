import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getSession } from "@/lib/session"
import { getVercelAnalytics } from "@/lib/vercel-analytics"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session?.superAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const days    = Math.min(Math.max(parseInt(searchParams.get("days") ?? "30"), 1), 90)
  const since   = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  const fromStr = since.toISOString().slice(0, 10)
  const toStr   = new Date().toISOString().slice(0, 10)

  const [
    totalPageviews,
    uniqueVisitorRows,
    uniqueSessionRows,
    demoPageviews,
    topPagesRows,
    referrerRows,
    countryRows,
    deviceRows,
    browserRows,
    dailyRows,
    recentVisits,
    attributedClicks,
    returningVisitorRows,
  ] = await Promise.all([
    prisma.websiteVisit.count({ where: { createdAt: { gte: since }, isBot: false } }),
    prisma.websiteVisit.findMany({
      where:    { createdAt: { gte: since }, isBot: false },
      select:   { visitorId: true },
      distinct: ["visitorId"],
    }),
    prisma.websiteVisit.findMany({
      where:    { createdAt: { gte: since }, isBot: false },
      select:   { sessionId: true },
      distinct: ["sessionId"],
    }),
    prisma.websiteVisit.count({ where: { createdAt: { gte: since }, isBot: false, isDemoPage: true } }),
    prisma.$queryRaw<Array<{ page: string; count: bigint }>>`
      SELECT "page", COUNT(*) AS count FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isBot" = false
      GROUP BY "page" ORDER BY count DESC LIMIT 20
    `,
    prisma.$queryRaw<Array<{ referrer: string | null; count: bigint }>>`
      SELECT COALESCE("referrer", 'Direct') AS referrer, COUNT(*) AS count FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isBot" = false
      GROUP BY "referrer" ORDER BY count DESC LIMIT 15
    `,
    prisma.$queryRaw<Array<{ country: string | null; count: bigint }>>`
      SELECT COALESCE("country", 'Unknown') AS country, COUNT(*) AS count FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isBot" = false
      GROUP BY "country" ORDER BY count DESC LIMIT 20
    `,
    prisma.$queryRaw<Array<{ deviceType: string | null; count: bigint }>>`
      SELECT COALESCE("deviceType", 'unknown') AS "deviceType", COUNT(*) AS count FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isBot" = false
      GROUP BY "deviceType" ORDER BY count DESC
    `,
    prisma.$queryRaw<Array<{ browser: string | null; count: bigint }>>`
      SELECT COALESCE("browser", 'Other') AS browser, COUNT(*) AS count FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isBot" = false
      GROUP BY "browser" ORDER BY count DESC
    `,
    prisma.$queryRaw<Array<{ date: string; pageviews: bigint; visitors: bigint }>>`
      SELECT TO_CHAR(DATE("createdAt"), 'YYYY-MM-DD') AS date,
             COUNT(*)::bigint AS pageviews,
             COUNT(DISTINCT "visitorId")::bigint AS visitors
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isBot" = false
      GROUP BY DATE("createdAt") ORDER BY date
    `,
    prisma.websiteVisit.findMany({
      where:   { createdAt: { gte: since }, isBot: false },
      orderBy: { createdAt: "desc" },
      take:    50,
      select:  {
        id: true, page: true, referrer: true, country: true, city: true,
        deviceType: true, browser: true, trackingToken: true,
        utmSource: true, utmCampaign: true, createdAt: true, isDemoPage: true,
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
      take:    100,
    }),
    prisma.websiteVisit.findMany({
      where:    { createdAt: { lt: since }, isBot: false },
      select:   { visitorId: true },
      distinct: ["visitorId"],
    }),
  ])

  const allVisitorIds   = new Set(uniqueVisitorRows.map(r => r.visitorId))
  const priorVisitorIds = new Set(returningVisitorRows.map(r => r.visitorId))
  const returningCount  = [...allVisitorIds].filter(id => priorVisitorIds.has(id)).length

  const vercel = await getVercelAnalytics(fromStr, toStr)

  const bn = (v: bigint) => Number(v)

  return NextResponse.json({
    period:  { days, from: fromStr, to: toStr },
    summary: {
      pageviews:         totalPageviews,
      uniqueVisitors:    allVisitorIds.size,
      sessions:          uniqueSessionRows.length,
      demoPageviews,
      newVisitors:       allVisitorIds.size - returningCount,
      returningVisitors: returningCount,
    },
    timeseries:     dailyRows.map(r => ({ date: String(r.date).slice(0, 10), pageviews: bn(r.pageviews), visitors: bn(r.visitors) })),
    topPages:       topPagesRows.map(r => ({ page: r.page, count: bn(r.count) })),
    referrers:      referrerRows.map(r => ({ referrer: r.referrer ?? "Direct", count: bn(r.count) })),
    countries:      countryRows.map(r => ({ country: r.country ?? "Unknown", count: bn(r.count) })),
    devices:        deviceRows.map(r => ({ device: r.deviceType ?? "unknown", count: bn(r.count) })),
    browsers:       browserRows.map(r => ({ browser: r.browser ?? "Other", count: bn(r.count) })),
    recentVisits,
    attribution: {
      clicks: attributedClicks.map(c => ({
        id: c.id, token: c.token, clickCount: c.clickCount,
        firstClickedAt: c.firstClickedAt, lastClickedAt: c.lastClickedAt,
        destinationUrl: c.destinationUrl, isBotSuspected: c.isBotSuspected,
        prospect: c.prospect, contact: c.contact,
        emailSubject: c.crmEmail?.subject ?? null,
        emailSentAt:  c.crmEmail?.sentAt  ?? null,
      })),
    },
    vercel,
  })
}
