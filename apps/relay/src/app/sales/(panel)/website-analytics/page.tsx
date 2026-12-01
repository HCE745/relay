import { prisma } from "@/lib/prisma"
import { getSalesSession } from "@/lib/sales-auth"
import { redirect } from "next/navigation"
import Link from "next/link"
import {
  Globe, Users, Eye, Activity, TrendingUp, Monitor, Smartphone, Tablet,
  ArrowUpRight, BarChart3, Link2, Target, Clock,
} from "lucide-react"

export const dynamic = "force-dynamic"

const COUNTRY_NAMES: Record<string, string> = {
  US: "United States", CA: "Canada", GB: "United Kingdom", AU: "Australia",
  DE: "Germany",  FR: "France",      MX: "Mexico",         IN: "India",
  JP: "Japan",    BR: "Brazil",      IT: "Italy",          NL: "Netherlands",
  ES: "Spain",    KR: "South Korea", SE: "Sweden",         NO: "Norway",
  PL: "Poland",   CH: "Switzerland", NZ: "New Zealand",    SG: "Singapore",
}

function fmtMs(ms: number): string {
  if (ms <= 0) return "0s"
  const s = Math.round(ms / 1000)
  if (s < 60)  return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

function pct(n: number, total: number) {
  return total > 0 ? Math.round((n / total) * 100) : 0
}

function delta(curr: number, prev: number) {
  if (prev === 0) return null
  const d = Math.round(((curr - prev) / prev) * 100)
  return d
}

export default async function WebsiteAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>
}) {
  const salesSession = await getSalesSession()
  if (!salesSession) redirect("/sales/login")

  const params = await searchParams
  const days   = Math.min(Math.max(parseInt(params.days ?? "30"), 7), 90)

  const now      = new Date()
  const since    = new Date(now.getTime() - days * 86_400_000)
  const prevFrom = new Date(now.getTime() - days * 2 * 86_400_000)
  const FILTER   = { isInternal: false, isBot: false }

  const [
    pageviews, prevPageviews,
    visitorRows, prevVisitorRows,
    sessionRows, prevSessionRows,
    demoViews, prevDemoViews,
    sessionMetrics, prevSessionMetrics,
    topPagesRows, referrerRows, countryRows,
    deviceRows, browserRows, osRows,
    entryRows, dailyRows,
    recentVisits, attributedClicks,
    returningVisitorRows,
  ] = await Promise.all([
    prisma.websiteVisit.count({ where: { ...FILTER, createdAt: { gte: since } } }),
    prisma.websiteVisit.count({ where: { ...FILTER, createdAt: { gte: prevFrom, lt: since } } }),

    prisma.websiteVisit.findMany({ where: { ...FILTER, createdAt: { gte: since } }, select: { visitorId: true }, distinct: ["visitorId"] }),
    prisma.websiteVisit.findMany({ where: { ...FILTER, createdAt: { gte: prevFrom, lt: since } }, select: { visitorId: true }, distinct: ["visitorId"] }),

    prisma.websiteVisit.findMany({ where: { ...FILTER, createdAt: { gte: since } }, select: { sessionId: true }, distinct: ["sessionId"] }),
    prisma.websiteVisit.findMany({ where: { ...FILTER, createdAt: { gte: prevFrom, lt: since } }, select: { sessionId: true }, distinct: ["sessionId"] }),

    prisma.websiteVisit.count({ where: { ...FILTER, createdAt: { gte: since }, isDemoPage: true } }),
    prisma.websiteVisit.count({ where: { ...FILTER, createdAt: { gte: prevFrom, lt: since }, isDemoPage: true } }),

    prisma.$queryRaw<Array<{ sessionId: string; pagecount: bigint; total_eng: bigint }>>`
      SELECT "sessionId", COUNT(*)::bigint AS pagecount, COALESCE(SUM("engagementMs"),0)::bigint AS total_eng
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP BY "sessionId"
    `,
    prisma.$queryRaw<Array<{ sessionId: string; pagecount: bigint; total_eng: bigint }>>`
      SELECT "sessionId", COUNT(*)::bigint AS pagecount, COALESCE(SUM("engagementMs"),0)::bigint AS total_eng
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${prevFrom} AND "createdAt" < ${since} AND "isInternal" = false AND "isBot" = false
      GROUP BY "sessionId"
    `,

    prisma.$queryRaw<Array<{ page: string; count: bigint; avg_eng: bigint }>>`
      SELECT "page", COUNT(*)::bigint AS count, COALESCE(AVG("engagementMs"),0)::bigint AS avg_eng
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP BY "page" ORDER BY count DESC LIMIT 20
    `,
    prisma.$queryRaw<Array<{ referrer: string | null; count: bigint }>>`
      SELECT COALESCE("referrer",'Direct') AS referrer, COUNT(*) AS count
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP BY "referrer" ORDER BY count DESC LIMIT 15
    `,
    prisma.$queryRaw<Array<{ country: string | null; count: bigint }>>`
      SELECT COALESCE("country",'Unknown') AS country, COUNT(*) AS count
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP BY "country" ORDER BY count DESC LIMIT 20
    `,
    prisma.$queryRaw<Array<{ deviceType: string | null; count: bigint }>>`
      SELECT COALESCE("deviceType",'unknown') AS "deviceType", COUNT(*) AS count
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP BY "deviceType" ORDER BY count DESC
    `,
    prisma.$queryRaw<Array<{ browser: string | null; count: bigint }>>`
      SELECT COALESCE("browser",'Other') AS browser, COUNT(*) AS count
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP BY "browser" ORDER BY count DESC
    `,
    prisma.$queryRaw<Array<{ os: string | null; count: bigint }>>`
      SELECT COALESCE("os",'Other') AS os, COUNT(*) AS count
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP BY "os" ORDER BY count DESC
    `,
    prisma.$queryRaw<Array<{ page: string; count: bigint }>>`
      SELECT "page", COUNT(*) AS count
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false AND "isEntry" = true
      GROUP BY "page" ORDER BY count DESC LIMIT 10
    `,
    prisma.$queryRaw<Array<{ date: string; pageviews: bigint; visitors: bigint }>>`
      SELECT TO_CHAR(DATE("createdAt"),'YYYY-MM-DD') AS date,
             COUNT(*)::bigint AS pageviews,
             COUNT(DISTINCT "visitorId")::bigint AS visitors
      FROM "WebsiteVisit"
      WHERE "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      GROUP BY DATE("createdAt") ORDER BY date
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

  // Totals
  const totalVisitors = visitorRows.length
  const totalSessions = sessionRows.length

  // Session metrics
  const bounceSessions     = sessionMetrics.filter(r => bn(r.pagecount) === 1).length
  const bounceRate         = totalSessions > 0 ? Math.round((bounceSessions / totalSessions) * 100) : 0
  const avgPagesPerSession = totalSessions > 0 ? Math.round((pageviews / totalSessions) * 10) / 10 : 0
  const totalEngMs         = sessionMetrics.reduce((s, r) => s + bn(r.total_eng), 0)
  const avgEngagementMs    = totalSessions > 0 ? Math.round(totalEngMs / totalSessions) : 0

  const prevTotalSessions  = prevSessionRows.length
  const prevBounceSessions = prevSessionMetrics.filter(r => bn(r.pagecount) === 1).length
  const prevBounceRate     = prevTotalSessions > 0 ? Math.round((prevBounceSessions / prevTotalSessions) * 100) : 0

  // New vs returning
  const allVisitorIds   = new Set(visitorRows.map(r => r.visitorId))
  const priorVisitorIds = new Set(returningVisitorRows.map(r => r.visitorId))
  const returningCount  = [...allVisitorIds].filter(id => priorVisitorIds.has(id)).length
  const newCount        = allVisitorIds.size - returningCount

  // Funnel
  const funnelData = await prisma.$queryRaw<Array<{ page: string; visitors: bigint }>>`
    SELECT "page", COUNT(DISTINCT "visitorId")::bigint AS visitors
    FROM "WebsiteVisit"
    WHERE "createdAt" >= ${since} AND "isInternal" = false AND "isBot" = false
      AND "page" IN ('/', '/demo', '/demo-video', '/book-demo', '/register', '/sign-up')
    GROUP BY "page"
  `
  const funnelMap  = Object.fromEntries(funnelData.map(r => [r.page, bn(r.visitors)]))
  const funnelHome = funnelMap["/"] ?? 0
  const funnelDemo = Math.max(funnelMap["/demo"] ?? 0, funnelMap["/demo-video"] ?? 0, funnelMap["/book-demo"] ?? 0)
  const funnelReg  = Math.max(funnelMap["/register"] ?? 0, funnelMap["/sign-up"] ?? 0)

  const topPages  = topPagesRows.map(r => ({ page: r.page, count: bn(r.count), avgEngMs: bn(r.avg_eng) }))
  const referrers = referrerRows.map(r => ({ referrer: r.referrer ?? "Direct", count: bn(r.count) }))
  const countries = countryRows.map(r  => ({ country: r.country ?? "Unknown",  count: bn(r.count) }))
  const devices   = deviceRows.map(r   => ({ device: r.deviceType ?? "unknown", count: bn(r.count) }))
  const browsers  = browserRows.map(r  => ({ browser: r.browser ?? "Other",    count: bn(r.count) }))
  const os        = osRows.map(r       => ({ os: r.os ?? "Other",              count: bn(r.count) }))
  const entryPages = entryRows.map(r   => ({ page: r.page, count: bn(r.count) }))
  const timeseries = dailyRows.map(r   => ({
    date:      String(r.date).slice(0, 10),
    pageviews: bn(r.pageviews),
    visitors:  bn(r.visitors),
  }))
  const maxPV = Math.max(...timeseries.map(d => d.pageviews), 1)

  const RANGE_OPTIONS = [7, 14, 30, 90]

  const dv = delta(pageviews, prevPageviews)
  const dvv = delta(totalVisitors, prevVisitorRows.length)
  const dvs = delta(totalSessions, prevTotalSessions)
  const dvd = delta(demoViews, prevDemoViews)

  return (
    <div className="p-6 md:p-8 space-y-8 max-w-[1400px]">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Globe className="w-6 h-6 text-indigo-400" />
            Website Analytics
          </h1>
          <p className="text-gray-400 text-sm mt-1">External visitors only · app.getrelay.software</p>
        </div>
        <div className="flex items-center gap-2">
          {RANGE_OPTIONS.map(d => (
            <Link
              key={d}
              href={`/sales/website-analytics?days=${d}`}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                d === days
                  ? "bg-indigo-600 text-white"
                  : "bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-white"
              }`}
            >
              {d}d
            </Link>
          ))}
        </div>
      </div>

      {/* KPI Row 1 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Page Views"     value={pageviews}      delta={dv}  icon={<Eye className="w-4 h-4" />}        color="blue" />
        <KpiCard label="Unique Visitors" value={totalVisitors} delta={dvv} icon={<Users className="w-4 h-4" />}      color="green" />
        <KpiCard label="Sessions"        value={totalSessions} delta={dvs} icon={<Activity className="w-4 h-4" />}   color="indigo" />
        <KpiCard label="Demo Page Views" value={demoViews}     delta={dvd} icon={<TrendingUp className="w-4 h-4" />} color="amber" />
      </div>

      {/* KPI Row 2 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="w-4 h-4 text-gray-500" />
            <p className="text-xs text-gray-400 font-medium">Avg Engagement</p>
          </div>
          <p className="text-2xl font-bold text-white tabular-nums">{fmtMs(avgEngagementMs)}</p>
          <p className="text-xs text-gray-600 mt-1">per session</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-2">
            <BarChart3 className="w-4 h-4 text-gray-500" />
            <p className="text-xs text-gray-400 font-medium">Bounce Rate</p>
          </div>
          <p className="text-2xl font-bold text-white tabular-nums">{bounceRate}%</p>
          <p className={`text-xs mt-1 ${prevBounceRate > 0 && bounceRate < prevBounceRate ? "text-emerald-500" : bounceRate > prevBounceRate && prevBounceRate > 0 ? "text-red-400" : "text-gray-600"}`}>
            {prevBounceRate > 0 ? `was ${prevBounceRate}% prev period` : "single-page sessions"}
          </p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-2">
            <BarChart3 className="w-4 h-4 text-gray-500" />
            <p className="text-xs text-gray-400 font-medium">Pages / Session</p>
          </div>
          <p className="text-2xl font-bold text-white tabular-nums">{avgPagesPerSession}</p>
          <p className="text-xs text-gray-600 mt-1">avg pages visited</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-2">
            <Target className="w-4 h-4 text-gray-500" />
            <p className="text-xs text-gray-400 font-medium">New Visitors</p>
          </div>
          <p className="text-2xl font-bold text-white tabular-nums">{newCount.toLocaleString()}</p>
          <p className="text-xs text-gray-600 mt-1">{returningCount.toLocaleString()} returning</p>
        </div>
      </div>

      {/* Traffic Chart */}
      <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
        <div className="flex items-center gap-2 mb-4">
          <BarChart3 className="w-4 h-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-gray-300">Daily Traffic — Last {days} days</h2>
        </div>
        {timeseries.length === 0 ? (
          <p className="text-gray-500 text-sm py-6 text-center">No external visits recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="flex items-end gap-0.5 h-32 min-w-[400px]">
              {timeseries.map(d => (
                <div
                  key={d.date}
                  className="flex-1 min-w-[6px] bg-indigo-600 hover:bg-indigo-500 rounded-t transition-colors cursor-default"
                  style={{ height: `${Math.max(Math.round((d.pageviews / maxPV) * 100), d.pageviews > 0 ? 2 : 0)}%` }}
                  title={`${d.date}: ${d.pageviews} views, ${d.visitors} visitors`}
                />
              ))}
            </div>
            <div className="flex justify-between text-xs text-gray-600 mt-2">
              <span>{timeseries[0]?.date.slice(5)}</span>
              <span>{timeseries[timeseries.length - 1]?.date.slice(5)}</span>
            </div>
          </div>
        )}
      </section>

      {/* Conversion Funnel + New vs Returning */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Funnel */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-300 mb-4">Conversion Funnel</h2>
          <div className="space-y-3">
            {[
              { label: "Home ( / )",       value: funnelHome, color: "bg-indigo-500" },
              { label: "Demo Pages",        value: funnelDemo, color: "bg-indigo-400" },
              { label: "Register / Sign-up",value: funnelReg,  color: "bg-emerald-500" },
            ].map(step => (
              <div key={step.label}>
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-gray-400">{step.label}</span>
                  <span className="text-white font-medium tabular-nums">
                    {step.value.toLocaleString()}
                    {funnelHome > 0 && (
                      <span className="ml-2 text-gray-500 text-xs">({pct(step.value, funnelHome)}%)</span>
                    )}
                  </span>
                </div>
                <div className="h-2.5 bg-gray-800 rounded-full overflow-hidden">
                  <div className={`h-full ${step.color} rounded-full`} style={{ width: `${pct(step.value, funnelHome)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* New vs Returning */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-300 mb-4">New vs. Returning Visitors</h2>
          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-sm mb-1.5">
                <span className="text-gray-400">New</span>
                <span className="text-white font-medium">{newCount.toLocaleString()} ({pct(newCount, totalVisitors)}%)</span>
              </div>
              <div className="h-2.5 bg-gray-800 rounded-full overflow-hidden">
                <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${pct(newCount, totalVisitors)}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-sm mb-1.5">
                <span className="text-gray-400">Returning</span>
                <span className="text-white font-medium">{returningCount.toLocaleString()} ({pct(returningCount, totalVisitors)}%)</span>
              </div>
              <div className="h-2.5 bg-gray-800 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct(returningCount, totalVisitors)}%` }} />
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Top Pages + Entry Pages */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h2 className="text-sm font-semibold text-gray-300">Top Pages</h2>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {topPages.length === 0 ? (
              <li className="px-4 py-6 text-center text-gray-500 text-sm">No data yet</li>
            ) : topPages.map(p => (
              <li key={p.page} className="flex items-center gap-3 px-4 py-2.5">
                <span className="font-mono text-xs text-gray-300 truncate flex-1">{p.page}</span>
                {p.avgEngMs > 0 && (
                  <span className="text-xs text-gray-600 tabular-nums shrink-0">{fmtMs(p.avgEngMs)}</span>
                )}
                <span className="text-xs text-gray-500 tabular-nums shrink-0 w-10 text-right">{p.count.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h2 className="text-sm font-semibold text-gray-300">Entry Pages</h2>
            <p className="text-xs text-gray-600">First page of each session</p>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {entryPages.length === 0 ? (
              <li className="px-4 py-6 text-center text-gray-500 text-sm">No data yet</li>
            ) : entryPages.map(p => (
              <li key={p.page} className="flex items-center gap-3 px-4 py-2.5">
                <span className="font-mono text-xs text-gray-300 truncate flex-1">{p.page}</span>
                <span className="text-xs text-gray-500 tabular-nums shrink-0">{p.count.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Traffic Sources + Geographic */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h2 className="text-sm font-semibold text-gray-300">Traffic Sources</h2>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {referrers.length === 0 ? (
              <li className="px-4 py-6 text-center text-gray-500 text-sm">No data yet</li>
            ) : referrers.map(r => (
              <li key={r.referrer} className="flex items-center gap-3 px-4 py-2.5">
                <Globe className="w-3.5 h-3.5 text-gray-600 shrink-0" />
                <span className="text-sm text-gray-300 truncate flex-1">{r.referrer}</span>
                <span className="text-xs text-gray-500 tabular-nums shrink-0">{r.count.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h2 className="text-sm font-semibold text-gray-300">Geographic</h2>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {countries.length === 0 ? (
              <li className="px-4 py-6 text-center text-gray-500 text-sm">No data yet</li>
            ) : countries.map(c => (
              <li key={c.country} className="flex items-center gap-3 px-4 py-2.5">
                <span className="text-sm text-gray-300 flex-1">{COUNTRY_NAMES[c.country] ?? c.country}</span>
                <div className="w-24 h-1.5 bg-gray-800 rounded-full overflow-hidden shrink-0">
                  <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${pct(c.count, pageviews)}%` }} />
                </div>
                <span className="text-xs text-gray-500 tabular-nums shrink-0 w-8 text-right">{c.count.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Devices + Browsers + OS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-300 mb-4">Devices</h2>
          <div className="space-y-3">
            {devices.map(d => (
              <div key={d.device} className="flex items-center gap-3">
                {d.device === "mobile" ? <Smartphone className="w-4 h-4 text-gray-500 shrink-0" /> :
                 d.device === "tablet" ? <Tablet      className="w-4 h-4 text-gray-500 shrink-0" /> :
                                          <Monitor     className="w-4 h-4 text-gray-500 shrink-0" />}
                <span className="text-sm text-gray-400 w-16 shrink-0 capitalize">{d.device}</span>
                <div className="flex-1 h-2 bg-gray-800 rounded-full overflow-hidden">
                  <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${pct(d.count, pageviews)}%` }} />
                </div>
                <span className="text-xs text-gray-500 tabular-nums w-8 text-right shrink-0">{d.count.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-300 mb-4">Browsers</h2>
          <div className="space-y-3">
            {browsers.map(b => (
              <div key={b.browser} className="flex items-center gap-3">
                <span className="text-sm text-gray-400 w-16 shrink-0">{b.browser}</span>
                <div className="flex-1 h-2 bg-gray-800 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct(b.count, pageviews)}%` }} />
                </div>
                <span className="text-xs text-gray-500 tabular-nums w-8 text-right shrink-0">{b.count.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-300 mb-4">Operating Systems</h2>
          <div className="space-y-3">
            {os.map(o => (
              <div key={o.os} className="flex items-center gap-3">
                <span className="text-sm text-gray-400 w-20 shrink-0">{o.os}</span>
                <div className="flex-1 h-2 bg-gray-800 rounded-full overflow-hidden">
                  <div className="h-full bg-violet-500 rounded-full" style={{ width: `${pct(o.count, pageviews)}%` }} />
                </div>
                <span className="text-xs text-gray-500 tabular-nums w-8 text-right shrink-0">{o.count.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Sales Attribution */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <Link2 className="w-5 h-5 text-indigo-400" />
          <h2 className="text-lg font-semibold text-white">Sales Outreach Attribution</h2>
          <span className="text-xs text-gray-500 ml-1">Prospects who clicked tracked email links</span>
        </div>
        {attributedClicks.length === 0 ? (
          <div className="bg-gray-900 border border-gray-800 rounded-xl px-6 py-10 text-center">
            <p className="text-gray-500 text-sm">No attributed link clicks in this period.</p>
            <p className="text-gray-600 text-xs mt-1">Tracked links are generated automatically when emailing prospects through the CRM.</p>
          </div>
        ) : (
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[600px]">
                <thead>
                  <tr className="border-b border-gray-800">
                    {["Company", "Contact", "Email Subject", "Clicks", "First Click", "Destination"].map(h => (
                      <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/60">
                  {attributedClicks.map(c => (
                    <tr key={c.id} className="hover:bg-gray-800/40 transition-colors">
                      <td className="px-4 py-3">
                        {c.prospect ? (
                          <Link href={`/sales/prospects/${c.prospect.id}`}
                            className="text-indigo-400 hover:text-indigo-300 font-medium">
                            {c.prospect.companyName}
                          </Link>
                        ) : <span className="text-gray-500">—</span>}
                      </td>
                      <td className="px-4 py-3 text-gray-400 text-sm">{c.contact?.name ?? c.contact?.email ?? "—"}</td>
                      <td className="px-4 py-3 text-gray-400 text-xs max-w-[200px] truncate">{c.crmEmail?.subject ?? "—"}</td>
                      <td className="px-4 py-3">
                        <span className={`font-bold tabular-nums ${c.clickCount >= 3 ? "text-amber-400" : "text-white"}`}>{c.clickCount}</span>
                      </td>
                      <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">
                        {c.firstClickedAt
                          ? new Date(c.firstClickedAt).toLocaleDateString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
                          : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <a href={c.destinationUrl} target="_blank" rel="noopener noreferrer"
                          className="text-xs text-gray-500 hover:text-gray-300 flex items-center gap-1">
                          <span className="truncate max-w-[140px]">
                            {(() => { try { return new URL(c.destinationUrl).hostname } catch { return c.destinationUrl } })()}
                          </span>
                          <ArrowUpRight className="w-3 h-3 shrink-0" />
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Recent Visitor Activity */}
      <section>
        <h2 className="text-lg font-semibold text-white mb-4">Recent Visitor Activity</h2>
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          {recentVisits.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-gray-500 text-sm">No visitor activity recorded yet.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[700px]">
                <thead>
                  <tr className="border-b border-gray-800">
                    {["Page", "Source", "Location", "Device", "Engagement", "Attribution", "Time"].map(h => (
                      <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/60">
                  {recentVisits.map(v => (
                    <tr key={v.id} className={`hover:bg-gray-800/40 transition-colors ${v.isDemoPage ? "bg-indigo-950/20" : ""}`}>
                      <td className="px-4 py-2.5">
                        <span className="font-mono text-xs text-gray-300">{v.page}</span>
                        {v.isDemoPage && (
                          <span className="ml-2 text-[10px] bg-indigo-900/50 text-indigo-300 px-1.5 py-0.5 rounded">demo</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-400 max-w-[120px] truncate">
                        {v.utmSource
                          ? <span className="text-indigo-400">{v.utmSource}{v.utmCampaign ? ` / ${v.utmCampaign}` : ""}</span>
                          : v.referrer ?? <span className="text-gray-600">Direct</span>}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-400">{[v.city, v.country].filter(Boolean).join(", ") || "—"}</td>
                      <td className="px-4 py-2.5 text-xs text-gray-400 capitalize">{v.deviceType ?? "—"}</td>
                      <td className="px-4 py-2.5 text-xs text-gray-500 tabular-nums">
                        {v.engagementMs > 0 ? fmtMs(v.engagementMs) : "—"}
                      </td>
                      <td className="px-4 py-2.5">
                        {v.trackingToken ? (
                          <span className="text-xs bg-amber-900/30 text-amber-300 px-1.5 py-0.5 rounded border border-amber-800/40">Attributed</span>
                        ) : <span className="text-gray-600 text-xs">—</span>}
                      </td>
                      <td className="px-4 py-2.5">
                        <Link
                          href={`/sales/website-analytics/sessions/${v.sessionId}`}
                          className="text-xs text-gray-500 hover:text-indigo-400 whitespace-nowrap"
                        >
                          {new Date(v.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

type KpiColor = "blue" | "green" | "indigo" | "amber"

const KPI_COLORS: Record<KpiColor, { border: string; icon: string; value: string }> = {
  blue:   { border: "border-blue-800",   icon: "text-blue-400",   value: "text-blue-300"   },
  green:  { border: "border-green-700",  icon: "text-green-400",  value: "text-green-300"  },
  indigo: { border: "border-indigo-800", icon: "text-indigo-400", value: "text-indigo-300" },
  amber:  { border: "border-amber-700",  icon: "text-amber-400",  value: "text-amber-300"  },
}

function KpiCard({ label, value, delta: d, icon, color }: {
  label: string; value: number; delta: number | null; icon: React.ReactNode; color: KpiColor
}) {
  const c = KPI_COLORS[color]
  return (
    <div className={`bg-gray-900 border-l-4 border border-gray-800 ${c.border} rounded-xl p-5`}>
      <div className={c.icon}>{icon}</div>
      <p className={`text-3xl font-bold mt-3 leading-none tabular-nums ${c.value}`}>{value.toLocaleString()}</p>
      <p className="text-xs font-semibold text-white mt-2">{label}</p>
      {d !== null && (
        <p className={`text-xs mt-1 tabular-nums ${d >= 0 ? "text-emerald-500" : "text-red-400"}`}>
          {d >= 0 ? "+" : ""}{d}% vs prev
        </p>
      )}
    </div>
  )
}
