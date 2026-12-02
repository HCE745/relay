import { prisma } from "@/lib/prisma"
import { Prisma } from "@/generated/prisma/client"
import { getSalesSession } from "@/lib/sales-auth"
import { redirect } from "next/navigation"
import Link from "next/link"
import {
  Globe, Users, Eye, Activity, TrendingUp, Monitor, Smartphone, Tablet,
  ArrowUpRight, BarChart3, Link2, Target, Clock, MapPin, Layers,
  RefreshCw, ChevronLeft, ChevronRight, Search, Shield, Settings2,
  Download, ChevronUp, ChevronDown, ArrowUpDown,
} from "lucide-react"
import { BrowserOptOut } from "./browser-opt-out"
import { DateRangePicker } from "./date-range-picker"
import { AnalyticsCleanupPanel } from "./cleanup-panel"

export const dynamic = "force-dynamic"

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmtMs(ms: number): string {
  if (ms <= 0) return "0s"
  const s = Math.round(ms / 1000)
  if (s < 60)   return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

function pct(n: number, total: number) {
  return total > 0 ? Math.round((n / total) * 100) : 0
}

function delta(curr: number, prev: number): number | null {
  if (prev === 0) return null
  return Math.round(((curr - prev) / prev) * 100)
}

function bn(v: bigint): number { return Number(v) }

const COUNTRY_NAMES: Record<string, string> = {
  US: "United States", CA: "Canada",       GB: "United Kingdom", AU: "Australia",
  DE: "Germany",       FR: "France",       MX: "Mexico",         IN: "India",
  JP: "Japan",         BR: "Brazil",       IT: "Italy",          NL: "Netherlands",
  ES: "Spain",         KR: "South Korea",  SE: "Sweden",         NO: "Norway",
  PL: "Poland",        CH: "Switzerland",  NZ: "New Zealand",    SG: "Singapore",
  BE: "Belgium",       AT: "Austria",      DK: "Denmark",        FI: "Finland",
  IE: "Ireland",       PT: "Portugal",     ZA: "South Africa",   UA: "Ukraine",
  CZ: "Czechia",       HU: "Hungary",      RO: "Romania",        TR: "Turkey",
}

// ── Traffic source categorization ─────────────────────────────────────────────

const SEARCH_ENGINES = ["google", "bing", "yahoo", "duckduckgo", "baidu", "yandex", "ecosia", "startpage", "brave"]
const SOCIAL_NETS    = ["linkedin", "twitter", "x.com", "facebook", "instagram", "youtube", "tiktok", "reddit", "pinterest", "snapchat", "threads"]
const EMAIL_HOSTS    = ["gmail", "outlook", "yahoo.com", "hotmail", "mail.", "proton", "fastmail"]

function categorizeSource(
  referrer: string | null | undefined,
  utmMedium: string | null | undefined,
  utmSource: string | null | undefined,
): string {
  const m = (utmMedium ?? "").toLowerCase()
  const s = (utmSource ?? "").toLowerCase()
  if (m === "cpc" || m === "paid" || m === "ppc" || s === "google_ads" || s === "bing_ads") return "Paid Search"
  if (m === "email" || m === "newsletter" || s === "email") return "Email"
  if (m === "social" || SOCIAL_NETS.some(n => s.includes(n))) return "Social Media"
  if (m === "outreach" || m === "sales" || s === "outreach") return "Sales Outreach"
  if (m || s) return "Campaign"
  if (!referrer || referrer === "Direct") return "Direct"
  const r = referrer.toLowerCase()
  if (SEARCH_ENGINES.some(e => r.includes(e))) return "Organic Search"
  if (SOCIAL_NETS.some(n => r.includes(n)))    return "Social Media"
  if (EMAIL_HOSTS.some(e => r.includes(e)))    return "Email"
  return "Referral"
}

// ── Date range helper ──────────────────────────────────────────────────────────

function buildDateRange(range: string, customFrom?: string, customTo?: string) {
  const now      = new Date()
  const todayUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))

  if (range === "today") {
    const prevStart = new Date(todayUTC.getTime() - 86_400_000)
    return { since: todayUTC, until: null as Date | null, prevFrom: prevStart, prevUntil: todayUTC, label: "Today" }
  }
  if (range === "yesterday") {
    const yStart = new Date(todayUTC.getTime() - 86_400_000)
    const yPrev  = new Date(todayUTC.getTime() - 2 * 86_400_000)
    return { since: yStart, until: todayUTC, prevFrom: yPrev, prevUntil: yStart, label: "Yesterday" }
  }
  if (range === "custom" && customFrom && customTo) {
    const since  = new Date(customFrom)
    const until  = new Date(customTo + "T23:59:59Z")
    const rangeMs = until.getTime() - since.getTime()
    const prevFrom = new Date(since.getTime() - rangeMs)
    return { since, until, prevFrom, prevUntil: since, label: `${customFrom} – ${customTo}` }
  }
  if (range === "all") {
    return { since: null as Date | null, until: null as Date | null, prevFrom: null as Date | null, prevUntil: null as Date | null, label: "All time" }
  }
  const daysMap: Record<string, number> = { "7d": 7, "14d": 14, "90d": 90 }
  const days = daysMap[range] ?? 30
  const since = new Date(now.getTime() - days * 86_400_000)
  const prev  = new Date(now.getTime() - days * 2 * 86_400_000)
  return { since, until: null as Date | null, prevFrom: prev, prevUntil: since, label: `Last ${days} days` }
}

// ── Sort helpers ───────────────────────────────────────────────────────────────

type VisitorSort = "last_seen" | "first_seen" | "sessions" | "pageviews" | "engagement"
const VISITOR_SORT_OPTIONS: { key: VisitorSort; label: string }[] = [
  { key: "last_seen",   label: "Last seen"   },
  { key: "first_seen",  label: "First seen"  },
  { key: "sessions",    label: "Sessions"    },
  { key: "pageviews",   label: "Page views"  },
  { key: "engagement",  label: "Engagement"  },
]

function visitorOrderBy(sort: VisitorSort, dir: "asc" | "desc"): Prisma.Sql {
  const col: Record<VisitorSort, string> = {
    last_seen:  "last_seen",
    first_seen: "first_seen",
    sessions:   "sessions",
    pageviews:  "pageviews",
    engagement: "total_eng",
  }
  return dir === "asc"
    ? Prisma.sql`ORDER BY ${Prisma.raw(col[sort])} ASC`
    : Prisma.sql`ORDER BY ${Prisma.raw(col[sort])} DESC`
}

type PageSort = "views" | "visitors" | "engagement"
function pageOrderBy(sort: PageSort, dir: "asc" | "desc"): Prisma.Sql {
  const col: Record<PageSort, string> = { views: "count", visitors: "uniq", engagement: "avg_eng" }
  return dir === "asc"
    ? Prisma.sql`ORDER BY ${Prisma.raw(col[sort])} ASC`
    : Prisma.sql`ORDER BY ${Prisma.raw(col[sort])} DESC`
}

// ── Page ───────────────────────────────────────────────────────────────────────

const RANGE_OPTIONS = [
  { key: "today",     label: "Today"    },
  { key: "yesterday", label: "Yest."    },
  { key: "7d",        label: "7d"       },
  { key: "30d",       label: "30d"      },
  { key: "90d",       label: "90d"      },
  { key: "all",       label: "All"      },
]
const VISITOR_PAGE_SIZE = 25

export default async function WebsiteAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{
    range?: string; view?: string; vpage?: string;
    vsort?: string; vdir?: string; psort?: string; pdir?: string; psearch?: string;
    from?: string; to?: string; org?: string;
  }>
}) {
  const salesSession = await getSalesSession()
  if (!salesSession) redirect("/sales/login")

  const params = await searchParams
  const range  = [...RANGE_OPTIONS.map(o => o.key), "custom"].includes(params.range ?? "") ? (params.range ?? "30d") : "30d"
  const view   = ["marketing", "app", "all"].includes(params.view ?? "") ? (params.view ?? "marketing") : "marketing"
  const vpage  = Math.max(1, parseInt(params.vpage ?? "1"))

  // Sort params
  const vsort: VisitorSort = (["last_seen","first_seen","sessions","pageviews","engagement"].includes(params.vsort ?? "")) ? params.vsort as VisitorSort : "last_seen"
  const vdir:  "asc"|"desc" = params.vdir === "asc" ? "asc" : "desc"
  const psort: PageSort = (["views","visitors","engagement"].includes(params.psort ?? "")) ? params.psort as PageSort : "views"
  const pdir:  "asc"|"desc" = params.pdir === "asc" ? "asc" : "desc"
  const psearch = params.psearch?.trim() ?? ""

  const { since, until, prevFrom, prevUntil, label: rangeLabel } = buildDateRange(range, params.from, params.to)

  // Source filter
  const sourceStr: string | null = view === "app" ? "app" : view === "all" ? null : "marketing_site"
  const sourceFilter = sourceStr ? { source: sourceStr } : {}

  const BASE   = { isInternal: false, isBot: false, ...sourceFilter }
  const dateW  = since ? { createdAt: { gte: since, ...(until ? { lt: until } : {}) } } : {}
  const FILTER = { ...BASE, ...dateW }
  const prevFilter = prevFrom ? { ...BASE, createdAt: { gte: prevFrom, ...(prevUntil ? { lt: prevUntil } : {}) } } : null

  // Prisma.sql fragments — leading space ensures " AND" after a parameter, preventing "$1AND" syntax errors
  const srcFrag       = sourceStr ? Prisma.sql` AND "source" = ${sourceStr}` : Prisma.empty
  const sinceFrag     = since  ? Prisma.sql` AND "createdAt" >= ${since}`  : Prisma.empty
  const untilFrag     = until  ? Prisma.sql` AND "createdAt" < ${until}`   : Prisma.empty
  const prevSinceFrag = prevFrom   ? Prisma.sql` AND "createdAt" >= ${prevFrom}`   : Prisma.empty
  const prevUntilFrag = prevUntil  ? Prisma.sql` AND "createdAt" < ${prevUntil}`   : Prisma.empty

  // Table-aliased fragments for the orgRows query (JOINs Prospect which also has "source" and "createdAt")
  const vSrcFrag   = sourceStr ? Prisma.sql` AND v."source" = ${sourceStr}` : Prisma.empty
  const vSinceFrag = since     ? Prisma.sql` AND v."createdAt" >= ${since}` : Prisma.empty
  const vUntilFrag = until     ? Prisma.sql` AND v."createdAt" < ${until}`  : Prisma.empty

  // Page search fragment
  const psearchFrag = psearch
    ? Prisma.sql` AND "page" ILIKE ${"%" + psearch + "%"}`
    : Prisma.empty

  const offset        = (vpage - 1) * VISITOR_PAGE_SIZE
  const visitorOrder  = visitorOrderBy(vsort, vdir)
  const pageOrd       = pageOrderBy(psort, pdir)

  // ── All queries in parallel ──────────────────────────────────────────────────
  // ?org filter for the visitor table
  const orgFilter = params.org?.trim() ?? ""
  const orgFrag   = orgFilter
    ? Prisma.sql` AND "ipOrg" ILIKE ${"%" + orgFilter + "%"}`
    : Prisma.empty

  const [
    pageviews,          prevPageviews,
    visitorRows,        prevVisitorRows,
    sessionRows,        prevSessionRows,
    demoViews,          prevDemoViews,
    sessionMetrics,     prevSessionMetrics,
    topPagesRows,       referrerRows,
    countryRows,        regionRows,
    deviceRows,         browserRows,
    osRows,             entryRows,
    exitPagesRows,      dailyRows,
    utmRows,            recentVisits,
    attributedClicks,   returningVisitorQuery,
    totalVisitorCount,  visitorTableRows,
    registrations,      prevRegistrations,
    bookDemoViews,      prevBookDemoViews,
  ] = await Promise.all([

    prisma.websiteVisit.count({ where: FILTER }),
    prevFilter ? prisma.websiteVisit.count({ where: prevFilter }) : Promise.resolve(0),

    prisma.websiteVisit.findMany({ where: FILTER, select: { visitorId: true }, distinct: ["visitorId"] }),
    prevFilter ? prisma.websiteVisit.findMany({ where: prevFilter, select: { visitorId: true }, distinct: ["visitorId"] }) : Promise.resolve([]),

    prisma.websiteVisit.findMany({ where: FILTER, select: { sessionId: true }, distinct: ["sessionId"] }),
    prevFilter ? prisma.websiteVisit.findMany({ where: prevFilter, select: { sessionId: true }, distinct: ["sessionId"] }) : Promise.resolve([]),

    prisma.websiteVisit.count({ where: { ...FILTER, isDemoPage: true } }),
    prevFilter ? prisma.websiteVisit.count({ where: { ...prevFilter, isDemoPage: true } }) : Promise.resolve(0),

    prisma.$queryRaw<Array<{ sessionId: string; pagecount: bigint; total_eng: bigint; first_view: Date; last_view: Date }>>`
      SELECT "sessionId",
        COUNT(*)::bigint AS pagecount,
        COALESCE(SUM("engagementMs"),0)::bigint AS total_eng,
        MIN("createdAt") AS first_view,
        MAX("createdAt") AS last_view
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "sessionId"
    `,

    prevFilter ? prisma.$queryRaw<Array<{ sessionId: string; pagecount: bigint; total_eng: bigint }>>`
      SELECT "sessionId",
        COUNT(*)::bigint AS pagecount,
        COALESCE(SUM("engagementMs"),0)::bigint AS total_eng
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${prevSinceFrag}${prevUntilFrag}
      GROUP BY "sessionId"
    ` : Promise.resolve([]),

    // Top pages (sortable, searchable)
    prisma.$queryRaw<Array<{ page: string; count: bigint; avg_eng: bigint; uniq: bigint }>>`
      SELECT "page",
        COUNT(*)::bigint AS count,
        COALESCE(AVG("engagementMs"),0)::bigint AS avg_eng,
        COUNT(DISTINCT "visitorId")::bigint AS uniq
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}${psearchFrag}
      GROUP BY "page" ${pageOrd} LIMIT 20
    `,

    prisma.$queryRaw<Array<{ referrer: string | null; utm_medium: string | null; utm_source: string | null; count: bigint }>>`
      SELECT COALESCE("referrer",'Direct') AS referrer,
        "utmMedium" AS utm_medium, "utmSource" AS utm_source,
        COUNT(*)::bigint AS count
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "referrer", "utmMedium", "utmSource"
      ORDER BY count DESC LIMIT 50
    `,

    prisma.$queryRaw<Array<{ country: string | null; count: bigint; visitors: bigint }>>`
      SELECT COALESCE("country",'Unknown') AS country,
        COUNT(*)::bigint AS count,
        COUNT(DISTINCT "visitorId")::bigint AS visitors
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "country" ORDER BY count DESC LIMIT 20
    `,

    prisma.$queryRaw<Array<{ region: string | null; country: string | null; count: bigint }>>`
      SELECT "region", "country", COUNT(*)::bigint AS count
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false AND "region" IS NOT NULL
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "region", "country" ORDER BY count DESC LIMIT 15
    `,

    prisma.$queryRaw<Array<{ deviceType: string | null; count: bigint }>>`
      SELECT COALESCE("deviceType",'unknown') AS "deviceType", COUNT(*)::bigint AS count
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "deviceType" ORDER BY count DESC
    `,

    prisma.$queryRaw<Array<{ browser: string | null; count: bigint }>>`
      SELECT COALESCE("browser",'Other') AS browser, COUNT(*)::bigint AS count
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "browser" ORDER BY count DESC
    `,

    prisma.$queryRaw<Array<{ os: string | null; count: bigint }>>`
      SELECT COALESCE("os",'Other') AS os, COUNT(*)::bigint AS count
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "os" ORDER BY count DESC
    `,

    prisma.$queryRaw<Array<{ page: string; count: bigint }>>`
      SELECT "page", COUNT(*)::bigint AS count
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false AND "isEntry" = true
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "page" ORDER BY count DESC LIMIT 10
    `,

    // Exit pages: last recorded page per session (CTE with DISTINCT ON)
    prisma.$queryRaw<Array<{ page: string; count: bigint }>>`
      WITH last_pages AS (
        SELECT DISTINCT ON ("sessionId") "page"
        FROM "WebsiteVisit"
        WHERE "isInternal" = false AND "isBot" = false
          ${srcFrag}${sinceFrag}${untilFrag}
        ORDER BY "sessionId", "createdAt" DESC
      )
      SELECT "page", COUNT(*)::bigint AS count
      FROM last_pages
      GROUP BY "page"
      ORDER BY count DESC
      LIMIT 10
    `,

    prisma.$queryRaw<Array<{ date: string; pageviews: bigint; visitors: bigint }>>`
      SELECT TO_CHAR(DATE("createdAt" AT TIME ZONE 'UTC'),'YYYY-MM-DD') AS date,
        COUNT(*)::bigint AS pageviews,
        COUNT(DISTINCT "visitorId")::bigint AS visitors
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY DATE("createdAt" AT TIME ZONE 'UTC') ORDER BY date
    `,

    prisma.$queryRaw<Array<{ utm_source: string; utm_medium: string | null; utm_campaign: string | null; views: bigint; visitors: bigint }>>`
      SELECT "utmSource" AS utm_source, "utmMedium" AS utm_medium, "utmCampaign" AS utm_campaign,
        COUNT(*)::bigint AS views, COUNT(DISTINCT "visitorId")::bigint AS visitors
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false AND "utmSource" IS NOT NULL
        ${srcFrag}${sinceFrag}${untilFrag}
      GROUP BY "utmSource", "utmMedium", "utmCampaign"
      ORDER BY views DESC LIMIT 20
    `,

    prisma.websiteVisit.findMany({
      where:   FILTER,
      orderBy: { createdAt: "desc" },
      take:    30,
      select:  {
        id: true, page: true, referrer: true, country: true, city: true,
        deviceType: true, browser: true, trackingToken: true, sessionId: true,
        utmSource: true, utmMedium: true, utmCampaign: true, createdAt: true,
        isDemoPage: true, engagementMs: true, source: true, os: true, visitorId: true,
      },
    }),

    prisma.linkClick.findMany({
      where:   {
        isBotSuspected: false, prospectId: { not: null },
        ...(since ? { firstClickedAt: { gte: since, ...(until ? { lt: until } : {}) } } : {}),
      },
      include: {
        prospect: { select: { id: true, companyName: true, currentCrmStatus: true } },
        contact:  { select: { id: true, name: true, email: true } },
        crmEmail: { select: { id: true, subject: true, sentAt: true } },
        salesUser: { select: { id: true, name: true } },
      },
      orderBy: { firstClickedAt: "desc" },
      take:    50,
    }),

    // Returning visitor query:
    // - If range has a "since": visitors seen before this period (prior-period-based)
    // - If range = "all": visitors with >1 session in the dataset (session-count-based)
    range === "all"
      ? prisma.$queryRaw<Array<{ visitorId: string }>>`
          SELECT "visitorId"
          FROM "WebsiteVisit"
          WHERE "isInternal" = false AND "isBot" = false
            ${srcFrag}
          GROUP BY "visitorId"
          HAVING COUNT(DISTINCT "sessionId") > 1
        `
      : since
        ? prisma.websiteVisit.findMany({
            where: { ...BASE, createdAt: { lt: since } },
            select: { visitorId: true },
            distinct: ["visitorId"],
          })
        : Promise.resolve([]),

    // Total visitor count for pagination
    prisma.$queryRaw<Array<{ cnt: bigint }>>`
      SELECT COUNT(DISTINCT "visitorId")::bigint AS cnt
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}
    `,

    // Paginated + sorted visitor table
    prisma.$queryRaw<Array<{
      visitorId: string; first_seen: Date; last_seen: Date;
      sessions: bigint; pageviews: bigint; total_eng: bigint;
      country: string | null; city: string | null; device: string | null;
      browser: string | null; visited_demo: boolean;
      utm_source: string | null; referrer: string | null;
      has_token: bigint;
      ip_org: string | null; org_confidence: string | null; network_type: string | null;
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
        COUNT("trackingToken")::bigint AS has_token,
        MAX("ipOrg") AS ip_org,
        MAX("orgConfidence") AS org_confidence,
        MAX("networkType") AS network_type
      FROM "WebsiteVisit"
      WHERE "isInternal" = false AND "isBot" = false
        ${srcFrag}${sinceFrag}${untilFrag}${orgFrag}
      GROUP BY "visitorId"
      ${visitorOrder}
      LIMIT ${VISITOR_PAGE_SIZE} OFFSET ${offset}
    `,

    prisma.websiteVisit.count({ where: { ...FILTER, page: "/register" } }),
    prevFilter ? prisma.websiteVisit.count({ where: { ...prevFilter, page: "/register" } }) : Promise.resolve(0),

    prisma.websiteVisit.count({ where: { ...FILTER, page: "/book-demo" } }),
    prevFilter ? prisma.websiteVisit.count({ where: { ...prevFilter, page: "/book-demo" } }) : Promise.resolve(0),

  ])

  // Identified organizations — isolated so a failure doesn't crash the dashboard.
  // Uses v.-prefixed fragments to avoid ambiguity with Prospect."source" and Prospect."createdAt".
  const orgRows = await (async () => {
    try {
      return await prisma.$queryRaw<Array<{
        ipOrg: string; orgConfidence: string; networkType: string;
        visits: bigint; visitors: bigint; last_seen: Date; demo_views: bigint;
        ip_prefix: string | null; match_prospect_id: string | null;
        match_status: string | null; prospect_name: string | null;
      }>>`
        SELECT
          v."ipOrg",
          v."orgConfidence",
          v."networkType",
          COUNT(*)::bigint AS visits,
          COUNT(DISTINCT v."visitorId")::bigint AS visitors,
          MAX(v."createdAt") AS last_seen,
          SUM(CASE WHEN v."isDemoPage" THEN 1 ELSE 0 END)::bigint AS demo_views,
          MAX(v."ipPrefix") AS ip_prefix,
          c."matchedProspectId" AS match_prospect_id,
          c."matchStatus" AS match_status,
          p."companyName" AS prospect_name
        FROM "WebsiteVisit" v
        LEFT JOIN "IpEnrichmentCache" c ON c."ipPrefix" = v."ipPrefix"
        LEFT JOIN "Prospect" p ON p."id" = c."matchedProspectId"
        WHERE v."isInternal" = false AND v."isBot" = false
          AND v."ipOrg" IS NOT NULL
          AND v."networkType" IN ('corporate', 'unknown')
          AND v."orgConfidence" IN ('high', 'medium', 'low')
          ${vSrcFrag}${vSinceFrag}${vUntilFrag}
        GROUP BY v."ipOrg", v."orgConfidence", v."networkType",
                 c."matchedProspectId", c."matchStatus", p."companyName"
        ORDER BY visits DESC
        LIMIT 30
      `
    } catch {
      return [] as Array<{
        ipOrg: string; orgConfidence: string; networkType: string;
        visits: bigint; visitors: bigint; last_seen: Date; demo_views: bigint;
        ip_prefix: string | null; match_prospect_id: string | null;
        match_status: string | null; prospect_name: string | null;
      }>
    }
  })()

  // Cleanup stats for managers/admins
  const cleanupStats = salesSession.isManager
    ? await prisma.$queryRaw<Array<{ exclusionReason: string | null; count: bigint }>>`
        SELECT "exclusionReason", COUNT(*) AS count
        FROM "WebsiteVisit"
        WHERE "isInternal" = true
        GROUP BY "exclusionReason" ORDER BY count DESC
      `
    : []

  // Funnel query
  const funnelData = await prisma.$queryRaw<Array<{ page: string; visitors: bigint }>>`
    SELECT "page", COUNT(DISTINCT "visitorId")::bigint AS visitors
    FROM "WebsiteVisit"
    WHERE "isInternal" = false AND "isBot" = false
      ${srcFrag}${sinceFrag}${untilFrag}
      AND "page" IN ('/', '/demo', '/demo-video', '/book-demo', '/register', '/sign-up', '/subscribe')
    GROUP BY "page"
  `

  // ── Computed metrics ─────────────────────────────────────────────────────────

  const totalVisitors  = visitorRows.length
  const totalSessions  = sessionRows.length

  const bounceSessions     = sessionMetrics.filter(r => bn(r.pagecount) === 1).length
  const bounceRate         = totalSessions > 0 ? Math.round((bounceSessions / totalSessions) * 100) : 0
  const engagementRate     = 100 - bounceRate
  const avgPagesPerSession = totalSessions > 0 ? Math.round((pageviews / totalSessions) * 10) / 10 : 0
  const totalEngMs         = sessionMetrics.reduce((s, r) => s + bn(r.total_eng), 0)
  const avgEngagementMs    = totalSessions > 0 ? Math.round(totalEngMs / totalSessions) : 0

  const totalDurMs      = sessionMetrics.reduce((s, r) => s + (r.last_view.getTime() - r.first_view.getTime()), 0)
  const avgSessionDurMs = totalSessions > 0 ? Math.round(totalDurMs / totalSessions) : 0

  const prevTotalSessions  = prevSessionRows.length
  const prevBounceSessions = (prevSessionMetrics as Array<{ pagecount: bigint; total_eng: bigint }>).filter(r => bn(r.pagecount) === 1).length
  const prevBounceRate     = prevTotalSessions > 0 ? Math.round((prevBounceSessions / prevTotalSessions) * 100) : 0

  // New vs. returning (range-aware)
  const allVisitorIds   = new Set(visitorRows.map(r => r.visitorId))
  const returningIds    = new Set((returningVisitorQuery as Array<{ visitorId: string }>).map(r => r.visitorId))
  const returningCount  = range === "all"
    ? returningIds.size
    : [...allVisitorIds].filter(id => returningIds.has(id)).length
  const newCount = allVisitorIds.size - returningCount

  const prevVisitorCount  = prevVisitorRows.length
  const prevSessionCount  = prevSessionRows.length
  const prevTotalEngMs    = (prevSessionMetrics as Array<{ total_eng: bigint }>).reduce((s, r) => s + bn(r.total_eng), 0)
  const prevAvgEngMs      = prevSessionCount > 0 ? Math.round(prevTotalEngMs / prevSessionCount) : 0

  // Traffic source categories
  const sourceCategoryMap: Record<string, number> = {}
  for (const r of referrerRows) {
    const cat = categorizeSource(r.referrer, r.utm_medium, r.utm_source)
    sourceCategoryMap[cat] = (sourceCategoryMap[cat] ?? 0) + bn(r.count)
  }
  const sourceCategories = Object.entries(sourceCategoryMap)
    .sort(([,a], [,b]) => b - a)
    .map(([label, count]) => ({ label, count }))

  const topReferrers = referrerRows
    .filter(r => r.referrer && r.referrer !== "Direct")
    .slice(0, 12)
    .map(r => ({ referrer: r.referrer ?? "", count: bn(r.count) }))

  // Funnel
  const funnelMap  = Object.fromEntries(funnelData.map(r => [r.page, bn(r.visitors)]))
  const funnelHome = funnelMap["/"] ?? 0
  const funnelDemo = Math.max(funnelMap["/demo"] ?? 0, funnelMap["/demo-video"] ?? 0, funnelMap["/book-demo"] ?? 0)
  const funnelReg  = Math.max(funnelMap["/register"] ?? 0, funnelMap["/sign-up"] ?? 0)

  // Processed data
  const topPages    = topPagesRows.map(r => ({ page: r.page, count: bn(r.count), avgEngMs: bn(r.avg_eng), uniq: bn(r.uniq) }))
  const exitPages   = exitPagesRows.map(r => ({ page: r.page, count: bn(r.count) }))
  const countries   = countryRows.map(r => ({ country: r.country ?? "Unknown", count: bn(r.count), visitors: bn(r.visitors) }))
  const regions     = regionRows.map(r => ({ region: r.region ?? "", country: r.country ?? "", count: bn(r.count) }))
  const devices     = deviceRows.map(r => ({ device: r.deviceType ?? "unknown", count: bn(r.count) }))
  const browsers    = browserRows.map(r => ({ browser: r.browser ?? "Other", count: bn(r.count) }))
  const osData      = osRows.map(r => ({ os: r.os ?? "Other", count: bn(r.count) }))
  const entryPages  = entryRows.map(r => ({ page: r.page, count: bn(r.count) }))
  const timeseries  = dailyRows.map(r => ({ date: String(r.date).slice(0, 10), pageviews: bn(r.pageviews), visitors: bn(r.visitors) }))
  const utmCampaigns = utmRows.map(r => ({ source: r.utm_source, medium: r.utm_medium ?? "—", campaign: r.utm_campaign ?? "—", views: bn(r.views), visitors: bn(r.visitors) }))
  const maxPV       = Math.max(...timeseries.map(d => d.pageviews), 1)
  const maxVis      = Math.max(...timeseries.map(d => d.visitors), 1)

  const totalVisitorTableCount = bn(totalVisitorCount[0]?.cnt ?? BigInt(0))
  const totalVisitorPages = Math.ceil(totalVisitorTableCount / VISITOR_PAGE_SIZE)

  const demoConvRate = totalVisitors > 0 ? ((funnelDemo / totalVisitors) * 100).toFixed(1) : "0.0"
  const regConvRate  = totalVisitors > 0 ? ((funnelReg / totalVisitors) * 100).toFixed(1) : "0.0"

  const viewBase = `/sales/website-analytics?range=${range}${range === "custom" ? `&from=${params.from ?? ""}&to=${params.to ?? ""}` : ""}`
  const exportBase = `/api/sales/website-analytics/export?range=${range}&view=${view}${range === "custom" ? `&from=${params.from ?? ""}&to=${params.to ?? ""}` : ""}`
  const updatedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

  // Sort link helper
  function sortLink(col: string, currentCol: string, currentDir: string, paramName: string, extra: string = "") {
    const nextDir = (currentCol === col && currentDir === "desc") ? "asc" : "desc"
    return `${viewBase}&view=${view}&${paramName}sort=${col}&${paramName}dir=${nextDir}${extra}`
  }

  return (
    <div className="p-6 md:p-8 space-y-8 max-w-[1400px]">

      {/* ── Header ── */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Globe className="w-6 h-6 text-indigo-400" />
            Website Analytics
          </h1>
          <p className="text-gray-400 text-sm mt-1">
            {view === "marketing" ? "getrelay.software — external visitors only" :
             view === "app"       ? "app.getrelay.software — public demo & registration routes" :
             "All sources combined (marketing + app)"}
          </p>
          <p className="text-gray-700 text-xs mt-0.5">Updated {updatedAt} · <Link href={`${viewBase}&view=${view}`} className="hover:text-gray-500">Refresh</Link></p>
        </div>
        <div className="flex flex-col items-end gap-2">
          {/* View selector */}
          <div className="flex items-center gap-1">
            {(["marketing", "app", "all"] as const).map(v => (
              <Link key={v} href={`/sales/website-analytics?range=${range}&view=${v}${range === "custom" ? `&from=${params.from ?? ""}&to=${params.to ?? ""}` : ""}`}
                className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors capitalize ${
                  v === view ? "bg-indigo-600 text-white" : "bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-white"
                }`}>
                {v === "marketing" ? "Marketing Site" : v === "app" ? "App (Public)" : "Combined"}
              </Link>
            ))}
          </div>
          {/* Date range */}
          <div className="flex items-center gap-1">
            {RANGE_OPTIONS.map(o => (
              <Link key={o.key} href={`/sales/website-analytics?range=${o.key}&view=${view}`}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  o.key === range ? "bg-indigo-600 text-white" : "bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-white"
                }`}>
                {o.label}
              </Link>
            ))}
            <DateRangePicker currentRange={range} currentView={view} />
          </div>
        </div>
      </div>

      {/* ── Overview KPIs ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Page Views"      value={pageviews}      delta={delta(pageviews, prevPageviews)} icon={<Eye className="w-4 h-4" />}        color="blue"   />
        <KpiCard label="Unique Visitors" value={totalVisitors}  delta={delta(totalVisitors, prevVisitorCount)} icon={<Users className="w-4 h-4" />}  color="green"  />
        <KpiCard label="Sessions"        value={totalSessions}  delta={delta(totalSessions, prevSessionCount)} icon={<Activity className="w-4 h-4" />} color="indigo" />
        <KpiCard label="Demo Page Views" value={demoViews}      delta={delta(demoViews, prevDemoViews)} icon={<TrendingUp className="w-4 h-4" />}  color="amber"  />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Avg Engagement" value={fmtMs(avgEngagementMs)} sub={prevAvgEngMs > 0 ? `was ${fmtMs(prevAvgEngMs)} prev` : "per session"} icon={<Clock className="w-4 h-4" />} />
        <MetricCard label="Avg Session Dur." value={fmtMs(avgSessionDurMs)} sub="wall-clock span" icon={<Clock className="w-4 h-4 text-violet-400" />} />
        <MetricCard label="Bounce Rate" value={`${bounceRate}%`}
          sub={prevBounceRate > 0 ? `was ${prevBounceRate}% prev` : "single-page sessions"}
          subColor={prevBounceRate > 0 && bounceRate < prevBounceRate ? "emerald" : bounceRate > prevBounceRate && prevBounceRate > 0 ? "red" : undefined}
          icon={<BarChart3 className="w-4 h-4" />} />
        <MetricCard label="Pages / Session" value={String(avgPagesPerSession)} sub="avg pages visited" icon={<BarChart3 className="w-4 h-4" />} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="New Visitors"     value={newCount.toLocaleString()}       sub={`${returningCount.toLocaleString()} returning${range === "all" ? " (multi-session)" : ""}`}   icon={<Target className="w-4 h-4" />} />
        <MetricCard label="Engagement Rate"  value={`${engagementRate}%`}            sub="multi-page sessions"                              icon={<Activity className="w-4 h-4" />} />
        <MetricCard label="Demo Requests"    value={bookDemoViews.toLocaleString()}  sub={delta(bookDemoViews, prevBookDemoViews) !== null ? `${delta(bookDemoViews, prevBookDemoViews)! >= 0 ? "+" : ""}${delta(bookDemoViews, prevBookDemoViews)}% vs prev` : "/book-demo page¹"} icon={<Target className="w-4 h-4 text-amber-400" />} />
        <MetricCard label="Registrations"    value={registrations.toLocaleString()}  sub={delta(registrations, prevRegistrations) !== null ? `${delta(registrations, prevRegistrations)! >= 0 ? "+" : ""}${delta(registrations, prevRegistrations)}% vs prev` : "/register page¹"} icon={<Users className="w-4 h-4 text-emerald-400" />} />
      </div>
      <p className="text-xs text-gray-700">¹ Page visits, not confirmed form submissions — see conversion notes in Analytics Settings.</p>

      {/* ── Traffic Chart ── */}
      <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-gray-300">Daily Traffic — {rangeLabel}</h2>
          </div>
          <div className="flex items-center gap-4 text-xs text-gray-500">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-indigo-600 inline-block" /> Page views</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-emerald-600 inline-block" /> Visitors</span>
          </div>
        </div>
        {timeseries.length === 0 ? (
          <p className="text-gray-500 text-sm py-8 text-center">No data yet for this period.</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="relative flex items-end gap-0.5 h-36 min-w-[400px]">
              {timeseries.map(d => (
                <div key={d.date} className="flex-1 min-w-[4px] flex flex-col items-center gap-0.5 h-full justify-end group cursor-default">
                  <div title={`${d.date}: ${d.visitors} visitors`}
                    className="w-full bg-emerald-600/60 hover:bg-emerald-500 rounded-t-sm transition-colors"
                    style={{ height: `${Math.max(Math.round((d.visitors / maxVis) * 100), d.visitors > 0 ? 2 : 0)}%` }}
                  />
                  <div title={`${d.date}: ${d.pageviews} pageviews`}
                    className="w-full bg-indigo-600 hover:bg-indigo-500 rounded-t-sm transition-colors"
                    style={{ height: `${Math.max(Math.round((d.pageviews / maxPV) * 60), d.pageviews > 0 ? 2 : 0)}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-between text-xs text-gray-600 mt-2">
              <span>{timeseries[0]?.date.slice(5)}</span>
              <span>{timeseries[timeseries.length - 1]?.date.slice(5)}</span>
            </div>
          </div>
        )}
      </section>

      {/* ── Conversion Funnel + New vs Returning ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-gray-300">Conversion Funnel</h2>
            <span className="text-xs text-gray-600">{rangeLabel}</span>
          </div>
          <div className="space-y-3.5">
            {[
              { label: "Homepage ( / )",   value: funnelHome,    color: "bg-indigo-500",  rate: null as number | null },
              { label: "Demo Pages",        value: funnelDemo,    color: "bg-indigo-400",  rate: funnelHome > 0 ? pct(funnelDemo, funnelHome) : null },
              { label: "Demo Requested¹",   value: bookDemoViews, color: "bg-amber-400",   rate: funnelHome > 0 ? pct(bookDemoViews, funnelHome) : null },
              { label: "Registration¹",     value: funnelReg,     color: "bg-emerald-500", rate: funnelHome > 0 ? pct(funnelReg, funnelHome) : null },
            ].map(step => (
              <div key={step.label}>
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-gray-400">{step.label}</span>
                  <span className="text-white font-medium tabular-nums">
                    {step.value.toLocaleString()}
                    {step.rate !== null && <span className="ml-2 text-gray-500 text-xs">({step.rate}%)</span>}
                  </span>
                </div>
                <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
                  <div className={`h-full ${step.color} rounded-full transition-all`}
                    style={{ width: `${funnelHome > 0 ? pct(step.value, funnelHome) : 0}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 pt-3 border-t border-gray-800 grid grid-cols-2 gap-3 text-xs text-gray-500">
            <div>Demo conversion: <span className="text-white font-medium">{demoConvRate}%</span></div>
            <div>Reg. conversion: <span className="text-white font-medium">{regConvRate}%</span></div>
          </div>
        </section>

        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-300 mb-1">New vs. Returning Visitors</h2>
          <p className="text-xs text-gray-600 mb-4">
            {range === "all" ? "Returning = visitors with more than one session in the dataset" : "Returning = visitors seen in a prior period"}
          </p>
          <div className="space-y-3.5">
            {[
              { label: "New", count: newCount, color: "bg-indigo-500" },
              { label: "Returning", count: returningCount, color: "bg-emerald-500" },
            ].map(item => (
              <div key={item.label}>
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-gray-400">{item.label}</span>
                  <span className="text-white font-medium">{item.count.toLocaleString()} ({pct(item.count, totalVisitors)}%)</span>
                </div>
                <div className="h-2.5 bg-gray-800 rounded-full overflow-hidden">
                  <div className={`h-full ${item.color} rounded-full`} style={{ width: `${pct(item.count, totalVisitors)}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 pt-4 border-t border-gray-800 grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-gray-500">Engagement Rate</p>
              <p className="text-xl font-bold text-white">{engagementRate}%</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Avg Session Duration</p>
              <p className="text-xl font-bold text-white">{fmtMs(avgSessionDurMs)}</p>
            </div>
          </div>
        </section>
      </div>

      {/* ── Top Pages + Entry + Exit Pages ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Top pages with sort + search */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden md:col-span-1">
          <div className="px-4 py-3 border-b border-gray-800">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h2 className="text-sm font-semibold text-gray-300">Top Pages</h2>
              <div className="flex items-center gap-1">
                {(["views","visitors","engagement"] as const).map(col => (
                  <Link key={col} href={sortLink(col, psort, pdir, "p")}
                    className={`text-[10px] px-1.5 py-0.5 rounded ${psort === col ? "bg-indigo-600 text-white" : "text-gray-500 hover:text-gray-300"}`}>
                    {col === "views" ? "views" : col === "visitors" ? "uniq" : "eng"}
                    {psort === col && (pdir === "desc" ? <ChevronDown className="w-2.5 h-2.5 inline ml-0.5" /> : <ChevronUp className="w-2.5 h-2.5 inline ml-0.5" />)}
                  </Link>
                ))}
              </div>
            </div>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-600" />
              <form>
                <input type="hidden" name="range" value={range} />
                <input type="hidden" name="view"  value={view}  />
                {range === "custom" && <><input type="hidden" name="from" value={params.from ?? ""} /><input type="hidden" name="to" value={params.to ?? ""} /></>}
                <input
                  type="search" name="psearch" defaultValue={psearch} placeholder="Filter pages…"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-gray-300 focus:outline-none focus:border-indigo-500"
                />
              </form>
            </div>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {topPages.length === 0
              ? <li className="px-4 py-6 text-center text-gray-500 text-sm">No data</li>
              : topPages.map(p => (
                <li key={p.page} className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-800/30">
                  <span className="font-mono text-xs text-gray-300 truncate flex-1">{p.page}</span>
                  <span className="text-xs text-gray-600 tabular-nums shrink-0">{p.uniq.toLocaleString()}</span>
                  <span className="text-xs text-gray-500 tabular-nums shrink-0 w-7 text-right">{p.avgEngMs > 0 ? fmtMs(p.avgEngMs) : "—"}</span>
                  <span className="text-xs text-white tabular-nums shrink-0 w-9 text-right font-medium">{p.count.toLocaleString()}</span>
                </li>
            ))}
          </ul>
          <div className="px-4 py-2 border-t border-gray-800 flex justify-end">
            <a href={`${exportBase}&type=pages`} className="text-xs text-indigo-500 hover:text-indigo-400 flex items-center gap-1">
              <Download className="w-3 h-3" /> Export CSV
            </a>
          </div>
        </section>

        {/* Entry pages */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h2 className="text-sm font-semibold text-gray-300">Entry Pages</h2>
            <p className="text-xs text-gray-600">First page of each session</p>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {entryPages.length === 0
              ? <li className="px-4 py-6 text-center text-gray-500 text-sm">No data yet</li>
              : entryPages.map(p => (
                <li key={p.page} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-800/30">
                  <span className="font-mono text-xs text-gray-300 truncate flex-1">{p.page}</span>
                  <div className="w-14 h-1.5 bg-gray-800 rounded-full overflow-hidden shrink-0">
                    <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${pct(p.count, totalSessions)}%` }} />
                  </div>
                  <span className="text-xs text-gray-500 tabular-nums shrink-0 w-9 text-right">{p.count.toLocaleString()}</span>
                </li>
            ))}
          </ul>
        </section>

        {/* Exit pages (CTE-based: last page per session) */}
        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h2 className="text-sm font-semibold text-gray-300">Exit Pages</h2>
            <p className="text-xs text-gray-600">Last page recorded per session</p>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {exitPages.length === 0
              ? <li className="px-4 py-6 text-center text-gray-500 text-sm">No data yet</li>
              : exitPages.map(p => (
                <li key={p.page} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-800/30">
                  <span className="font-mono text-xs text-gray-300 truncate flex-1">{p.page}</span>
                  <div className="w-14 h-1.5 bg-gray-800 rounded-full overflow-hidden shrink-0">
                    <div className="h-full bg-rose-500/60 rounded-full" style={{ width: `${pct(p.count, totalSessions)}%` }} />
                  </div>
                  <span className="text-xs text-gray-500 tabular-nums shrink-0 w-9 text-right">{p.count.toLocaleString()}</span>
                </li>
            ))}
          </ul>
        </section>
      </div>

      {/* ── Traffic Channels + Top Referrers ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h2 className="text-sm font-semibold text-gray-300">Traffic Channels</h2>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {sourceCategories.length === 0
              ? <li className="px-4 py-6 text-center text-gray-500 text-sm">No data yet</li>
              : sourceCategories.map(c => (
                <li key={c.label} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-800/30">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${channelColor(c.label, "dot")}`} />
                  <span className="text-sm text-gray-300 flex-1">{c.label}</span>
                  <div className="w-24 h-1.5 bg-gray-800 rounded-full overflow-hidden shrink-0">
                    <div className={`h-full rounded-full ${channelColor(c.label, "bar")}`} style={{ width: `${pct(c.count, pageviews)}%` }} />
                  </div>
                  <span className="text-xs text-gray-500 tabular-nums shrink-0 w-9 text-right">{c.count.toLocaleString()}</span>
                </li>
            ))}
          </ul>
        </section>

        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h2 className="text-sm font-semibold text-gray-300">Top Referrers</h2>
            <p className="text-xs text-gray-600">External domains (excluding direct)</p>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {topReferrers.length === 0
              ? <li className="px-4 py-6 text-center text-gray-500 text-sm">No referral data yet</li>
              : topReferrers.map(r => (
                <li key={r.referrer} className="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-800/30">
                  <Globe className="w-3.5 h-3.5 text-gray-600 shrink-0" />
                  <span className="text-sm text-gray-300 truncate flex-1">{r.referrer}</span>
                  <span className="text-xs text-gray-500 tabular-nums shrink-0">{r.count.toLocaleString()}</span>
                </li>
            ))}
          </ul>
        </section>
      </div>

      {/* ── UTM Campaigns ── */}
      {utmCampaigns.length > 0 && (
        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-gray-300">UTM Campaigns</h2>
              <p className="text-xs text-gray-600">Sessions with UTM parameters set</p>
            </div>
            <a href={`${exportBase}&type=campaigns`} className="text-xs text-indigo-500 hover:text-indigo-400 flex items-center gap-1">
              <Download className="w-3 h-3" /> CSV
            </a>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[500px]">
              <thead>
                <tr className="border-b border-gray-800">
                  {["Source", "Medium", "Campaign", "Views", "Visitors"].map(h => (
                    <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/60">
                {utmCampaigns.map((r, i) => (
                  <tr key={i} className="hover:bg-gray-800/30">
                    <td className="px-4 py-2.5 text-xs text-indigo-400 font-medium">{r.source}</td>
                    <td className="px-4 py-2.5 text-xs text-gray-400">{r.medium}</td>
                    <td className="px-4 py-2.5 text-xs text-gray-300">{r.campaign}</td>
                    <td className="px-4 py-2.5 text-xs text-white tabular-nums font-medium">{r.views.toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-xs text-gray-400 tabular-nums">{r.visitors.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ── Geographic ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800 flex items-center gap-2">
            <MapPin className="w-4 h-4 text-gray-500" />
            <h2 className="text-sm font-semibold text-gray-300">Countries</h2>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {countries.length === 0
              ? <li className="px-4 py-6 text-center text-gray-500 text-sm">No location data</li>
              : countries.map(c => (
                <li key={c.country} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-800/30">
                  <span className="text-sm text-gray-300 flex-1">{COUNTRY_NAMES[c.country] ?? c.country}</span>
                  <span className="text-xs text-gray-600 tabular-nums shrink-0">{c.visitors}v</span>
                  <div className="w-20 h-1.5 bg-gray-800 rounded-full overflow-hidden shrink-0">
                    <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${pct(c.count, pageviews)}%` }} />
                  </div>
                  <span className="text-xs text-gray-500 tabular-nums w-8 text-right shrink-0">{c.count.toLocaleString()}</span>
                </li>
            ))}
          </ul>
        </section>

        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800">
            <h2 className="text-sm font-semibold text-gray-300">Regions</h2>
            <p className="text-xs text-gray-600">Top regions where available</p>
          </div>
          <ul className="divide-y divide-gray-800/60">
            {regions.length === 0
              ? <li className="px-4 py-6 text-center text-gray-500 text-sm">No region data</li>
              : regions.map(r => (
                <li key={`${r.country}-${r.region}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-800/30">
                  <span className="text-sm text-gray-300 flex-1 truncate">{r.region}</span>
                  <span className="text-xs text-gray-600 shrink-0">{r.country}</span>
                  <span className="text-xs text-gray-500 tabular-nums w-8 text-right shrink-0">{r.count.toLocaleString()}</span>
                </li>
            ))}
          </ul>
        </section>
      </div>

      {/* ── Devices + Browsers + OS ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {[
          { title: "Devices",   data: devices.map(d => ({ label: d.device,  count: d.count })), color: "bg-indigo-500",  icon: (l: string) => l === "mobile" ? <Smartphone className="w-3.5 h-3.5" /> : l === "tablet" ? <Tablet className="w-3.5 h-3.5" /> : <Monitor className="w-3.5 h-3.5" /> },
          { title: "Browsers",  data: browsers.map(b => ({ label: b.browser, count: b.count })), color: "bg-emerald-500", icon: null },
          { title: "OS",        data: osData.map(o => ({ label: o.os, count: o.count })), color: "bg-violet-500", icon: null },
        ].map(section => (
          <section key={section.title} className="bg-gray-900 border border-gray-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-gray-300 mb-4">{section.title}</h2>
            <div className="space-y-3">
              {section.data.map(d => (
                <div key={d.label} className="flex items-center gap-2.5">
                  {section.icon ? <span className="text-gray-500 shrink-0 w-4">{section.icon(d.label)}</span> : null}
                  <span className="text-sm text-gray-400 truncate flex-1 capitalize">{d.label}</span>
                  <div className="w-16 h-1.5 bg-gray-800 rounded-full overflow-hidden shrink-0">
                    <div className={`h-full ${section.color} rounded-full`} style={{ width: `${pct(d.count, pageviews)}%` }} />
                  </div>
                  <span className="text-xs text-gray-500 tabular-nums w-7 text-right shrink-0">{d.count.toLocaleString()}</span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* ── Identified Organizations ── */}
      {orgRows.length > 0 && (
        <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-gray-300">Identified Organizations</h2>
              <span className="text-[10px] text-gray-600 bg-gray-800 px-1.5 py-0.5 rounded">IP-derived · confidence varies</span>
            </div>
            <p className="text-xs text-gray-600">Company inferred from network registration. May not reflect the actual visitor&apos;s employer.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[700px]">
              <thead>
                <tr className="border-b border-gray-800">
                  {["Organization","Confidence","Visits","Visitors","Last Seen","Demo","CRM"].map(h => (
                    <th key={h} className="px-3 py-2.5 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/60">
                {orgRows.map((org, i) => {
                  const confColor = org.orgConfidence === "high" ? "text-emerald-400 bg-emerald-900/30"
                    : org.orgConfidence === "medium" ? "text-indigo-400 bg-indigo-900/30"
                    : "text-gray-500 bg-gray-800"
                  const orgFilterLink = `?${new URLSearchParams({ ...Object.fromEntries(Object.entries({ range, view, vsort, vdir, psort, pdir }).filter(([,v]) => v)), org: org.ipOrg }).toString()}`
                  return (
                    <tr key={i} className="hover:bg-gray-800/30">
                      <td className="px-3 py-2.5">
                        <Link href={orgFilterLink} className="text-sm text-gray-200 hover:text-white font-medium">
                          {org.ipOrg}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded ${confColor}`}>
                          {org.orgConfidence}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-gray-400 tabular-nums">{Number(org.visits).toLocaleString()}</td>
                      <td className="px-3 py-2.5 text-xs text-gray-400 tabular-nums">{Number(org.visitors).toLocaleString()}</td>
                      <td className="px-3 py-2.5 text-xs text-gray-500 whitespace-nowrap">
                        {new Date(org.last_seen).toLocaleDateString([], { month: "short", day: "numeric" })}
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        {Number(org.demo_views) > 0
                          ? <span className="text-violet-400">{Number(org.demo_views)}</span>
                          : <span className="text-gray-700">—</span>
                        }
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        {org.match_status === "confirmed" && org.match_prospect_id
                          ? <Link href={`/sales/prospects/${org.match_prospect_id}`} className="text-emerald-400 hover:text-emerald-300">
                              {org.prospect_name ?? "Linked"}
                            </Link>
                          : org.match_status === "rejected"
                          ? <span className="text-gray-600">Rejected</span>
                          : <span className="text-gray-600">—</span>
                        }
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-gray-800 bg-gray-900/50">
            <p className="text-[10px] text-gray-600">
              IP-based organization identification uses network registration data (ASN/RDAP). Corporate identification requires the visitor to be on a registered corporate network.
              Residential ISPs, mobile carriers, cloud providers, and VPNs are excluded. Confirm matches and create CRM prospects from the visitor detail page.
            </p>
          </div>
        </section>
      )}

      {/* ── Visitor Intelligence Table ── */}
      <section>
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Search className="w-5 h-5 text-indigo-400" />
            <h2 className="text-lg font-semibold text-white">Visitor Intelligence</h2>
            {orgFilter && (
              <span className="text-xs bg-indigo-900/40 text-indigo-300 border border-indigo-800/40 px-2 py-0.5 rounded-full flex items-center gap-1">
                Org: {orgFilter}
                <Link href={`?${new URLSearchParams(Object.fromEntries(Object.entries({ range, view, vsort, vdir, psort, pdir }).filter(([,v]) => v))).toString()}`}
                  className="ml-1 text-indigo-500 hover:text-indigo-300">×</Link>
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-gray-500">
              {totalVisitorTableCount.toLocaleString()} visitor{totalVisitorTableCount !== 1 ? "s" : ""} · page {vpage} of {totalVisitorPages || 1}
            </span>
            <a href={`${exportBase}&type=visitors`} className="text-xs text-indigo-500 hover:text-indigo-400 flex items-center gap-1">
              <Download className="w-3.5 h-3.5" /> Export CSV
            </a>
          </div>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[1000px]">
              <thead>
                <tr className="border-b border-gray-800">
                  <th className="px-3 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">Visitor</th>
                  {(["first_seen","last_seen","sessions","pageviews","engagement"] as const).map(col => {
                    const labels: Record<typeof col, string> = { first_seen: "First Seen", last_seen: "Last Seen", sessions: "Sessions", pageviews: "Pages", engagement: "Engagement" }
                    const isActive = vsort === col
                    return (
                      <th key={col} className="px-3 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">
                        <Link href={sortLink(col, vsort, vdir, "v")} className="flex items-center gap-1 hover:text-gray-300">
                          {labels[col]}
                          {isActive ? (vdir === "desc" ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />) : <ArrowUpDown className="w-3 h-3 opacity-30" />}
                        </Link>
                      </th>
                    )
                  })}
                  {["Location","Organization","Device","Source","Demo"].map(h => (
                    <th key={h} className="px-3 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/60">
                {visitorTableRows.length === 0 ? (
                  <tr><td colSpan={12} className="px-4 py-10 text-center text-gray-500 text-sm">No visitor data for this period.</td></tr>
                ) : visitorTableRows.map(v => {
                  const isReturning = returningIds.has(v.visitorId) || (range !== "all" && returningIds.has(v.visitorId))
                  return (
                    <tr key={v.visitorId} className="hover:bg-gray-800/30 transition-colors">
                      <td className="px-3 py-2.5">
                        <Link href={`/sales/website-analytics/visitors/${v.visitorId}`}
                          className="font-mono text-[10px] text-indigo-400 hover:text-indigo-300">
                          {v.visitorId.slice(0, 8)}…
                        </Link>
                        {isReturning ? (
                          <span className="ml-1.5 text-[9px] text-emerald-400 bg-emerald-900/30 px-1 rounded">returning</span>
                        ) : (
                          <span className="ml-1.5 text-[9px] text-indigo-400 bg-indigo-900/30 px-1 rounded">new</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-gray-500 whitespace-nowrap">
                        {new Date(v.first_seen).toLocaleDateString([], { month: "short", day: "numeric" })}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-gray-400 whitespace-nowrap">
                        {new Date(v.last_seen).toLocaleDateString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-white tabular-nums font-medium">{bn(v.sessions)}</td>
                      <td className="px-3 py-2.5 text-xs text-gray-400 tabular-nums">{bn(v.pageviews)}</td>
                      <td className="px-3 py-2.5 text-xs text-gray-500 tabular-nums">{fmtMs(bn(v.total_eng))}</td>
                      <td className="px-3 py-2.5 text-xs text-gray-400">{[v.city, v.country].filter(Boolean).join(", ") || "—"}</td>
                      <td className="px-3 py-2.5 text-xs text-gray-400 max-w-[160px]">
                        {v.ip_org
                          ? <>
                              <span className="truncate block">{v.ip_org}</span>
                              {v.org_confidence && v.org_confidence !== "unidentified" && (
                                <span className="text-[9px] text-gray-600">{v.org_confidence}</span>
                              )}
                            </>
                          : <span className="text-gray-700">—</span>
                        }
                      </td>
                      <td className="px-3 py-2.5 text-xs text-gray-400 capitalize">{v.device ?? "—"}</td>
                      <td className="px-3 py-2.5 text-xs">
                        {bn(v.has_token) > 0
                          ? <span className="text-amber-400">Attributed</span>
                          : v.utm_source
                            ? <span className="text-indigo-400">{v.utm_source}</span>
                            : <span className="text-gray-600">{v.referrer ?? "Direct"}</span>
                        }
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        {v.visited_demo
                          ? <span className="text-violet-400 bg-violet-900/30 px-1.5 py-0.5 rounded">Yes</span>
                          : <span className="text-gray-700">—</span>
                        }
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {totalVisitorPages > 1 && (
            <div className="px-4 py-3 border-t border-gray-800 flex items-center justify-between">
              <Link
                href={vpage > 1 ? `${viewBase}&view=${view}&vsort=${vsort}&vdir=${vdir}&vpage=${vpage - 1}` : "#"}
                className={`flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg ${vpage > 1 ? "text-gray-300 bg-gray-800 hover:bg-gray-700" : "text-gray-700 cursor-default"}`}
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Prev
              </Link>
              <span className="text-xs text-gray-500">Page {vpage} of {totalVisitorPages}</span>
              <Link
                href={vpage < totalVisitorPages ? `${viewBase}&view=${view}&vsort=${vsort}&vdir=${vdir}&vpage=${vpage + 1}` : "#"}
                className={`flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg ${vpage < totalVisitorPages ? "text-gray-300 bg-gray-800 hover:bg-gray-700" : "text-gray-700 cursor-default"}`}
              >
                Next <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      </section>

      {/* ── Sales Attribution ── */}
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
              <table className="w-full text-sm min-w-[700px]">
                <thead>
                  <tr className="border-b border-gray-800">
                    {["Company", "Contact", "Rep", "Subject", "Clicks", "First Click", "Destination"].map(h => (
                      <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/60">
                  {attributedClicks.map(c => (
                    <tr key={c.id} className="hover:bg-gray-800/30">
                      <td className="px-4 py-3">
                        {c.prospect ? (
                          <Link href={`/sales/prospects/${c.prospect.id}`} className="text-indigo-400 hover:text-indigo-300 font-medium">
                            {c.prospect.companyName}
                          </Link>
                        ) : <span className="text-gray-500">—</span>}
                      </td>
                      <td className="px-4 py-3 text-gray-400 text-sm">{c.contact?.name ?? c.contact?.email ?? "—"}</td>
                      <td className="px-4 py-3 text-gray-500 text-xs">{c.salesUser?.name ?? "—"}</td>
                      <td className="px-4 py-3 text-gray-400 text-xs max-w-[180px] truncate">{c.crmEmail?.subject ?? "—"}</td>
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
                          <span className="truncate max-w-[130px]">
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

      {/* ── Recent Visitor Activity ── */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Recent Activity</h2>
          <a href={`${exportBase}&type=sessions`} className="text-xs text-indigo-500 hover:text-indigo-400 flex items-center gap-1">
            <Download className="w-3.5 h-3.5" /> Sessions CSV
          </a>
        </div>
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
                    {["Page", "Source", "Location", "Device / OS", "Engagement", "Attribution", "Time"].map(h => (
                      <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/60">
                  {recentVisits.map(v => (
                    <tr key={v.id} className={`hover:bg-gray-800/30 transition-colors ${v.isDemoPage ? "bg-indigo-950/20" : ""}`}>
                      <td className="px-4 py-2.5">
                        <span className="font-mono text-xs text-gray-300">{v.page}</span>
                        {v.isDemoPage && <span className="ml-2 text-[10px] bg-indigo-900/50 text-indigo-300 px-1.5 py-0.5 rounded">demo</span>}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-400 max-w-[120px] truncate">
                        {v.utmSource
                          ? <span className="text-indigo-400">{v.utmSource}{v.utmCampaign ? ` / ${v.utmCampaign}` : ""}</span>
                          : v.referrer ?? <span className="text-gray-600">Direct</span>}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-400">{[v.city, v.country].filter(Boolean).join(", ") || "—"}</td>
                      <td className="px-4 py-2.5 text-xs text-gray-400 capitalize">{[v.deviceType, v.os].filter(Boolean).join(" / ") || "—"}</td>
                      <td className="px-4 py-2.5 text-xs text-gray-500 tabular-nums">{v.engagementMs > 0 ? fmtMs(v.engagementMs) : "—"}</td>
                      <td className="px-4 py-2.5">
                        {v.trackingToken
                          ? <span className="text-xs bg-amber-900/30 text-amber-300 px-1.5 py-0.5 rounded border border-amber-800/40">Attributed</span>
                          : <span className="text-gray-600 text-xs">—</span>}
                      </td>
                      <td className="px-4 py-2.5">
                        <Link href={`/sales/website-analytics/sessions/${v.sessionId}`}
                          className="text-xs text-gray-500 hover:text-indigo-400 whitespace-nowrap">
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

      {/* ── Analytics Settings ── */}
      <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-800 flex items-center gap-2">
          <Settings2 className="w-4 h-4 text-gray-500" />
          <h2 className="text-sm font-semibold text-gray-300">Analytics Settings & Privacy</h2>
        </div>
        <div className="p-5 space-y-5">

          {/* Browser opt-out */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Shield className="w-4 h-4 text-gray-500" />
              <h3 className="text-sm font-medium text-gray-200">Internal Traffic Exclusion</h3>
            </div>
            <BrowserOptOut />
            <p className="text-xs text-gray-600 mt-2">
              Retrospective session and visit exclusion is restricted to managers and administrators.
            </p>
          </div>

          {/* Cross-domain continuity */}
          <div className="pt-4 border-t border-gray-800">
            <div className="flex items-center gap-2 mb-1">
              <Globe className="w-4 h-4 text-gray-500" />
              <h3 className="text-sm font-medium text-gray-200">Cross-Domain Visitor Continuity</h3>
            </div>
            <p className="text-xs text-gray-500 leading-relaxed">
              Visitor IDs are computed server-side as SHA-256(IP + User Agent + calendar day). The same visitor
              on <code className="text-gray-400">getrelay.software</code> and <code className="text-gray-400">app.getrelay.software</code> will
              share the same visitor ID within the same UTC day, enabling cross-domain session attribution.
              IDs rotate at midnight UTC — a visitor seen across two calendar days will appear as two distinct visitors
              unless they carry a tracking token from a CRM outreach email.
            </p>
          </div>

          {/* Conversion metrics note */}
          <div className="pt-4 border-t border-gray-800">
            <div className="flex items-center gap-2 mb-1">
              <Target className="w-4 h-4 text-gray-500" />
              <h3 className="text-sm font-medium text-gray-200">Conversion Metrics Methodology</h3>
            </div>
            <p className="text-xs text-gray-500 leading-relaxed">
              <strong className="text-gray-400">Demo Requested</strong> counts visits to <code className="text-gray-400">/book-demo</code> —
              the booking form page, not confirmed form submissions. <strong className="text-gray-400">Registrations</strong> counts
              visits to <code className="text-gray-400">/register</code>. These are funnel indicators, not guaranteed conversion events.
              True submission confirmation would require a form-submitted webhook (not currently implemented).
              Visitors who complete onboarding appear in the Combined view under <code className="text-gray-400">app.getrelay.software</code> with the same visitor ID.
            </p>
          </div>

          {/* Privacy & retention */}
          <div className="pt-4 border-t border-gray-800">
            <div className="flex items-center gap-2 mb-1">
              <Shield className="w-4 h-4 text-gray-500" />
              <h3 className="text-sm font-medium text-gray-200">Privacy & Data Retention</h3>
            </div>
            <ul className="text-xs text-gray-500 space-y-1 leading-relaxed">
              <li>• No PII is collected. Visitor IDs are pseudonymous, daily-rotating hashes.</li>
              <li>• Referrer domains are stored without paths or query strings.</li>
              <li>• IP addresses are used only for geolocation and ID derivation; they are not stored.</li>
              <li>• Authenticated users (session= cookie on app routes) are excluded from marketing analytics.</li>
              <li>• Visitors can opt out at any time by visiting this page and clicking "Exclude this browser".</li>
              <li>• Data is retained indefinitely. Bulk cleanup tools are available to managers and administrators below.</li>
            </ul>
          </div>

          {/* Refresh */}
          <div className="pt-4 border-t border-gray-800 flex items-center gap-3 flex-wrap">
            <Link href={`${viewBase}&view=${view}`}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-gray-800 text-gray-400 rounded-lg hover:bg-gray-700 hover:text-white">
              <RefreshCw className="w-3 h-3" /> Refresh data
            </Link>
            <span className="text-xs text-gray-600">Last updated: {updatedAt}</span>
            <span className="text-xs text-gray-700 ml-auto">
              Organization data by{" "}
              <a href="https://ipinfo.io" target="_blank" rel="noopener noreferrer"
                className="text-gray-600 hover:text-gray-400 underline underline-offset-2">
                IPinfo
              </a>
            </span>
          </div>

          {/* Manager-only cleanup panel */}
          {salesSession.isManager && (
            <div className="pt-5 border-t border-gray-800">
              <div className="flex items-center gap-2 mb-4">
                <Layers className="w-4 h-4 text-gray-500" />
                <h3 className="text-sm font-medium text-gray-200">Data Cleanup</h3>
                <span className="text-xs text-gray-600 ml-1">Managers &amp; admins only</span>
              </div>
              <AnalyticsCleanupPanel
                cleanupStats={cleanupStats.map(r => ({
                  reason: r.exclusionReason ?? "none",
                  count:  Number(r.count),
                }))}
              />
            </div>
          )}
        </div>
      </section>

    </div>
  )
}

// ── Channel color helper ───────────────────────────────────────────────────────

function channelColor(label: string, type: "dot" | "bar"): string {
  const map: Record<string, string> = {
    "Direct":         type === "dot" ? "bg-gray-500" : "bg-gray-500",
    "Organic Search": type === "dot" ? "bg-green-500" : "bg-green-500",
    "Paid Search":    type === "dot" ? "bg-amber-500" : "bg-amber-500",
    "Social Media":   type === "dot" ? "bg-blue-500" : "bg-blue-500",
    "Referral":       type === "dot" ? "bg-violet-500" : "bg-violet-500",
    "Email":          type === "dot" ? "bg-pink-500" : "bg-pink-500",
    "Sales Outreach": type === "dot" ? "bg-orange-500" : "bg-orange-500",
    "Campaign":       type === "dot" ? "bg-cyan-500" : "bg-cyan-500",
  }
  return map[label] ?? "bg-gray-600"
}

// ── Sub-components ─────────────────────────────────────────────────────────────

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

function MetricCard({ label, value, sub, icon, subColor }: {
  label: string; value: string; sub?: string; icon?: React.ReactNode
  subColor?: "emerald" | "red"
}) {
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
      {icon && <div className="text-gray-500 mb-2">{icon}</div>}
      <p className="text-2xl font-bold text-white tabular-nums">{value}</p>
      <p className="text-xs font-semibold text-gray-400 mt-1">{label}</p>
      {sub && (
        <p className={`text-xs mt-0.5 ${
          subColor === "emerald" ? "text-emerald-500" :
          subColor === "red"    ? "text-red-400"     :
          "text-gray-600"
        }`}>{sub}</p>
      )}
    </div>
  )
}
