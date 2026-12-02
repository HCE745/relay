import { prisma } from "@/lib/prisma"
import { Prisma } from "@/generated/prisma/client"
import { getSalesSession } from "@/lib/sales-auth"
import { redirect } from "next/navigation"
import Link from "next/link"
import {
  ArrowLeft, Globe, Monitor, Smartphone, Tablet, Clock, MapPin,
  Link2, Target, Calendar, Activity, ChevronRight, TrendingUp, Shield,
} from "lucide-react"
import { OrgMatchPanel } from "./org-match-panel"

export const dynamic = "force-dynamic"

function fmtMs(ms: number): string {
  if (ms <= 0) return "—"
  const s = Math.round(ms / 1000)
  if (s < 60)   return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

function bn(v: bigint): number { return Number(v) }

export default async function VisitorDetailPage({
  params,
}: {
  params: Promise<{ visitorId: string }>
}) {
  const salesSession = await getSalesSession()
  if (!salesSession) redirect("/sales/login")

  const { visitorId } = await params

  // All visits for this visitor, chronological
  const [visits, sessionStats] = await Promise.all([
    prisma.websiteVisit.findMany({
      where:   { visitorId, isBot: false },
      orderBy: { createdAt: "asc" },
      select:  {
        id: true, sessionId: true, page: true, referrer: true,
        country: true, city: true, region: true, deviceType: true,
        browser: true, os: true, engagementMs: true, utmSource: true,
        utmMedium: true, utmCampaign: true, trackingToken: true,
        isDemoPage: true, isEntry: true, isInternal: true, isBot: true,
        source: true, hostname: true, createdAt: true,
        lat: true, lon: true, postalCode: true,
        ipOrg: true, networkType: true, orgConfidence: true, ipPrefix: true,
      },
    }),

    prisma.$queryRaw<Array<{
      sessionId: string; first_view: Date; last_view: Date;
      pagecount: bigint; total_eng: bigint;
    }>>`
      SELECT "sessionId",
        MIN("createdAt") AS first_view,
        MAX("createdAt") AS last_view,
        COUNT(*)::bigint AS pagecount,
        COALESCE(SUM("engagementMs"),0)::bigint AS total_eng
      FROM "WebsiteVisit"
      WHERE "visitorId" = ${visitorId} AND "isBot" = false
      GROUP BY "sessionId"
      ORDER BY MIN("createdAt") ASC
    `,

  ])

  // Look up enrichment cache for this visitor's most recent IP prefix
  const latestPrefix = visits.findLast(v => v.ipPrefix)?.ipPrefix ?? null
  const enrichmentCache = latestPrefix
    ? await prisma.ipEnrichmentCache.findUnique({
        where: { ipPrefix: latestPrefix },
        include: { matchedProspect: { select: { id: true, companyName: true, currentCrmStatus: true } } },
      })
    : null

  // Most recent org info (use latest non-null value)
  const visitorIpOrg       = visits.findLast(v => v.ipOrg)?.ipOrg ?? null
  const visitorNetworkType = visits.findLast(v => v.networkType)?.networkType ?? null
  const visitorOrgConf     = visits.findLast(v => v.orgConfidence)?.orgConfidence ?? null
  const visitorLat         = visits.findLast(v => v.lat != null)?.lat ?? null
  const visitorLon         = visits.findLast(v => v.lon != null)?.lon ?? null
  const visitorPostal      = visits.findLast(v => v.postalCode)?.postalCode ?? null

  // Find attributed clicks by trackingToken from visits (the correct join)
  const tokens = [...new Set(visits.map(v => v.trackingToken).filter(Boolean))] as string[]
  const allClicks = tokens.length > 0
    ? await prisma.linkClick.findMany({
        where: { token: { in: tokens } },
        include: {
          prospect:  { select: { id: true, companyName: true, currentCrmStatus: true } },
          contact:   { select: { id: true, name: true, email: true } },
          crmEmail:  { select: { id: true, subject: true, sentAt: true } },
          salesUser: { select: { id: true, name: true } },
        },
      })
    : []

  if (visits.length === 0) {
    return (
      <div className="p-6 md:p-8">
        <Link href="/sales/website-analytics" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-white mb-6">
          <ArrowLeft className="w-4 h-4" /> Website Analytics
        </Link>
        <div className="bg-gray-900 border border-gray-800 rounded-xl px-6 py-10 text-center">
          <p className="text-gray-500 text-sm">Visitor not found.</p>
        </div>
      </div>
    )
  }

  const externalVisits = visits.filter(v => !v.isInternal)
  const first = visits[0]
  const last  = visits[visits.length - 1]
  const totalEng   = externalVisits.reduce((s, v) => s + v.engagementMs, 0)
  const demoViews  = externalVisits.filter(v => v.isDemoPage).length
  const distinctSessions = new Set(visits.map(v => v.sessionId)).size
  const isReturning = distinctSessions > 1

  // Page frequency map
  const pageMap: Record<string, number> = {}
  for (const v of externalVisits) {
    pageMap[v.page] = (pageMap[v.page] ?? 0) + 1
  }
  const topPages = Object.entries(pageMap)
    .sort(([,a], [,b]) => b - a)
    .slice(0, 15)

  // UTM summary
  const utmSet = new Set<string>()
  for (const v of visits) {
    if (v.utmSource) utmSet.add([v.utmSource, v.utmMedium, v.utmCampaign].filter(Boolean).join(" / "))
  }

  const DeviceIcon = first.deviceType === "mobile" ? Smartphone
    : first.deviceType === "tablet" ? Tablet : Monitor

  // Session map for quick lookup
  const sessionStatsMap = new Map(sessionStats.map(s => [s.sessionId, s]))

  // Group visits by session
  const sessionGroups = new Map<string, typeof visits>()
  for (const v of visits) {
    const g = sessionGroups.get(v.sessionId) ?? []
    g.push(v)
    sessionGroups.set(v.sessionId, g)
  }

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-[1100px]">

      {/* Back link */}
      <div className="flex items-center gap-3">
        <Link href="/sales/website-analytics" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" /> Website Analytics
        </Link>
      </div>

      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            Visitor Profile
            {isReturning && (
              <span className="text-xs bg-emerald-900/40 text-emerald-300 border border-emerald-800/40 px-2 py-0.5 rounded-full">returning</span>
            )}
            {demoViews > 0 && (
              <span className="text-xs bg-violet-900/40 text-violet-300 border border-violet-800/40 px-2 py-0.5 rounded-full">viewed demo</span>
            )}
            {allClicks.length > 0 && (
              <span className="text-xs bg-amber-900/40 text-amber-300 border border-amber-800/40 px-2 py-0.5 rounded-full">attributed</span>
            )}
          </h1>
          <p className="text-gray-500 text-xs font-mono mt-1">{visitorId}</p>
          <p className="text-gray-600 text-xs mt-0.5">
            Daily-rotating pseudonymous ID · {first.browser ?? "unknown browser"} on {first.os ?? "unknown OS"}
          </p>
        </div>
        <div className="text-right text-xs text-gray-500">
          <p>First seen: {new Date(first.createdAt).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" })}</p>
          <p>Last seen:  {new Date(last.createdAt).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" })}</p>
        </div>
      </div>

      {/* KPI summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: "Sessions",        value: distinctSessions,                       icon: <Activity className="w-4 h-4" /> },
          { label: "Page Views",      value: externalVisits.length,                  icon: <Globe className="w-4 h-4" /> },
          { label: "Total Engagement",value: fmtMs(totalEng),                        icon: <Clock className="w-4 h-4" /> },
          { label: "Demo Page Views", value: demoViews,                              icon: <TrendingUp className="w-4 h-4" /> },
        ].map(k => (
          <div key={k.label} className="bg-gray-900 border border-gray-800 rounded-xl p-4">
            <div className="text-gray-500 mb-2">{k.icon}</div>
            <p className="text-2xl font-bold text-white">{typeof k.value === "number" ? k.value.toLocaleString() : k.value}</p>
            <p className="text-xs text-gray-500 mt-1">{k.label}</p>
          </div>
        ))}
      </div>

      {/* Identity + Location */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-300 mb-3 flex items-center gap-2">
            <DeviceIcon className="w-4 h-4 text-gray-500" /> Device & Browser
          </h2>
          <dl className="space-y-2 text-sm">
            {[
              ["Device type",  first.deviceType ?? "—"],
              ["Browser",      first.browser ?? "—"],
              ["Operating system", first.os ?? "—"],
              ["Hostname",     first.hostname ?? "—"],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-4">
                <dt className="text-gray-500 shrink-0">{k}</dt>
                <dd className="text-gray-300 text-right capitalize">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-300 mb-3 flex items-center gap-2">
            <MapPin className="w-4 h-4 text-gray-500" /> Location
          </h2>
          <dl className="space-y-2 text-sm">
            {([
              ["Country",     first.country  ?? "—"],
              ["Region",      first.region   ?? "—"],
              ["City",        first.city     ?? "—"],
              ["Postal code", visitorPostal  ?? "—"],
              ["Coordinates", (visitorLat != null && visitorLon != null)
                ? `${visitorLat.toFixed(4)}, ${visitorLon.toFixed(4)}`
                : "—"],
            ] as [string, string][]).map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-4">
                <dt className="text-gray-500 shrink-0">{k}</dt>
                <dd className="text-gray-300 text-right font-mono text-xs">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Organization Intelligence */}
      {(visitorIpOrg || enrichmentCache) && (
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-300 mb-4 flex items-center gap-2">
            <Shield className="w-4 h-4 text-indigo-400" /> Network & Organization
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <dl className="space-y-2 text-sm">
              {([
                ["Inferred organization", visitorIpOrg       ?? "—"],
                ["Network type",          visitorNetworkType ?? "—"],
                ["Confidence",            visitorOrgConf     ?? "—"],
                ["ASN",                   enrichmentCache?.asn    ?? "—"],
                ["ASN organization",      enrichmentCache?.asnOrg ?? "—"],
              ] as [string, string][]).map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-4">
                  <dt className="text-gray-500 shrink-0 mt-0.5">{k}</dt>
                  <dd className="text-gray-300 text-right capitalize">{v}</dd>
                </div>
              ))}
            </dl>
            <div>
              <p className="text-xs text-gray-500 mb-3">CRM match</p>
              {latestPrefix && (
                <OrgMatchPanel
                  ipPrefix={latestPrefix}
                  ipOrg={visitorIpOrg}
                  currentMatchStatus={enrichmentCache?.matchStatus ?? null}
                  currentProspectId={enrichmentCache?.matchedProspectId ?? null}
                  currentProspectName={enrichmentCache?.matchedProspect?.companyName ?? null}
                />
              )}
            </div>
          </div>
          <p className="text-[10px] text-gray-700 mt-4">
            Network identification is IP-based and inferred from ASN registration data.
            Identification applies to the /24 network block, not the individual device.
            Residential ISPs, mobile carriers, cloud providers and VPNs are classified as unidentified.
          </p>
        </section>
      )}

      {/* Sales Attribution */}
      {allClicks.length > 0 && (
        <section className="bg-gray-900 border border-amber-800/40 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-amber-300 mb-3 flex items-center gap-2">
            <Link2 className="w-4 h-4" /> Sales Attribution
          </h2>
          <div className="space-y-3">
            {allClicks.map(c => (
              <div key={c.id} className="flex items-start justify-between gap-4 text-sm">
                <div>
                  {c.prospect && (
                    <Link href={`/sales/prospects/${c.prospect.id}`}
                      className="text-indigo-400 hover:text-indigo-300 font-medium">
                      {c.prospect.companyName}
                    </Link>
                  )}
                  {c.contact && (
                    <p className="text-gray-400 text-xs mt-0.5">{c.contact.name ?? c.contact.email}</p>
                  )}
                  {c.crmEmail?.subject && (
                    <p className="text-gray-500 text-xs mt-0.5 italic">{c.crmEmail.subject}</p>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <p className="text-white font-bold">{c.clickCount} click{c.clickCount !== 1 ? "s" : ""}</p>
                  {c.firstClickedAt && (
                    <p className="text-gray-500 text-xs">
                      {new Date(c.firstClickedAt).toLocaleDateString([], { month: "short", day: "numeric" })}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Acquisition sources */}
      {utmSet.size > 0 && (
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-gray-300 mb-3 flex items-center gap-2">
            <Target className="w-4 h-4 text-gray-500" /> Acquisition Sources
          </h2>
          <div className="flex flex-wrap gap-2">
            {[...utmSet].map(utm => (
              <span key={utm} className="text-xs bg-indigo-900/30 text-indigo-300 border border-indigo-800/30 px-2.5 py-1 rounded-full">
                {utm}
              </span>
            ))}
            {visits.some(v => v.referrer) && (
              <span className="text-xs bg-gray-800 text-gray-400 px-2.5 py-1 rounded-full">
                Referrer: {visits.find(v => v.referrer)?.referrer}
              </span>
            )}
          </div>
        </section>
      )}

      {/* Top pages */}
      <section className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-800">
          <h2 className="text-sm font-semibold text-gray-300">Pages Visited</h2>
          <p className="text-xs text-gray-600">Across all sessions · non-internal visits only</p>
        </div>
        <ul className="divide-y divide-gray-800/60">
          {topPages.map(([page, count]) => (
            <li key={page} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-800/30">
              <span className="font-mono text-xs text-gray-300 truncate flex-1">{page}</span>
              <div className="w-20 h-1.5 bg-gray-800 rounded-full overflow-hidden shrink-0">
                <div className="h-full bg-indigo-500 rounded-full"
                  style={{ width: `${Math.round((count / externalVisits.length) * 100)}%` }} />
              </div>
              <span className="text-xs text-gray-500 tabular-nums w-6 text-right shrink-0">{count}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Session history */}
      <section>
        <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
          <Calendar className="w-5 h-5 text-indigo-400" /> Session History
          <span className="text-sm font-normal text-gray-500">({distinctSessions} session{distinctSessions !== 1 ? "s" : ""})</span>
        </h2>
        <div className="space-y-4">
          {[...sessionGroups.entries()].map(([sid, sVisits], sidx) => {
            const stats = sessionStatsMap.get(sid)
            const sfirst = sVisits[0]
            const slast  = sVisits[sVisits.length - 1]
            const dur    = slast.createdAt.getTime() - sfirst.createdAt.getTime()
            const extVisits = sVisits.filter(v => !v.isInternal)
            return (
              <div key={sid} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-gray-500">Session {sidx + 1}</span>
                      <span className="text-xs font-mono text-gray-700">{sid.slice(0, 12)}…</span>
                      {extVisits.some(v => v.isInternal === false && v.isBot === false) === false && (
                        <span className="text-[9px] text-red-400 bg-red-900/20 px-1.5 rounded">all internal</span>
                      )}
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {new Date(sfirst.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                      {dur > 0 && ` · ${fmtMs(dur)} duration`}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-gray-500">
                    <span>{sVisits.length} page{sVisits.length !== 1 ? "s" : ""}</span>
                    {stats && bn(stats.total_eng) > 0 && <span>{fmtMs(bn(stats.total_eng))} eng</span>}
                    <Link href={`/sales/website-analytics/sessions/${sid}`}
                      className="flex items-center gap-1 text-indigo-400 hover:text-indigo-300">
                      Full session <ChevronRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
                <ol className="divide-y divide-gray-800/50">
                  {sVisits.map((v, i) => (
                    <li key={v.id}
                      className={`flex items-center gap-3 px-4 py-2 text-xs ${v.isInternal ? "opacity-40" : "hover:bg-gray-800/20"}`}>
                      <span className="text-gray-700 w-5 text-right shrink-0">{i + 1}</span>
                      <span className={`font-mono truncate flex-1 ${v.isDemoPage ? "text-violet-300" : "text-gray-300"}`}>{v.page}</span>
                      <span className="text-gray-600 shrink-0">{v.hostname}</span>
                      {v.engagementMs > 0 && <span className="text-gray-600 shrink-0 w-10 text-right">{fmtMs(v.engagementMs)}</span>}
                      {v.isInternal && <span className="text-[9px] text-red-400">excluded</span>}
                    </li>
                  ))}
                </ol>
              </div>
            )
          })}
        </div>
      </section>

      {/* Privacy note */}
      <div className="text-xs text-gray-700 border border-gray-800 rounded-xl px-4 py-3">
        <strong className="text-gray-600">Privacy:</strong> Visitor IDs are pseudonymous SHA-256 hashes of{" "}
        IP address + user agent, rotated daily. No PII is stored. This record is linked to real session activity
        but cannot be reverse-identified to a specific person without correlation with external data.
        {allClicks.length > 0 && " Attribution links to CRM prospect records are present and reflect known outreach."}
      </div>

    </div>
  )
}
