import { prisma } from "@/lib/prisma"
import { getSalesSession } from "@/lib/sales-auth"
import { redirect } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, Clock, Globe, Monitor, Smartphone, Tablet, MapPin } from "lucide-react"

export const dynamic = "force-dynamic"

function fmtMs(ms: number): string {
  if (ms <= 0) return "—"
  const s = Math.round(ms / 1000)
  if (s < 60)   return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

export default async function SessionDetailPage({
  params,
}: {
  params: Promise<{ sessionId: string }>
}) {
  const salesSession = await getSalesSession()
  if (!salesSession) redirect("/sales/login")

  const { sessionId } = await params

  const visits = await prisma.websiteVisit.findMany({
    where:   { sessionId, isInternal: false, isBot: false },
    orderBy: { createdAt: "asc" },
    select:  {
      id: true, page: true, referrer: true, country: true, city: true, region: true,
      deviceType: true, browser: true, os: true, engagementMs: true,
      utmSource: true, utmMedium: true, utmCampaign: true,
      trackingToken: true, isDemoPage: true, isEntry: true, previousPage: true,
      hostname: true, createdAt: true,
    },
  })

  if (visits.length === 0) {
    return (
      <div className="p-6 md:p-8">
        <Link href="/sales/website-analytics" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-white mb-6">
          <ArrowLeft className="w-4 h-4" /> Website Analytics
        </Link>
        <div className="bg-gray-900 border border-gray-800 rounded-xl px-6 py-10 text-center">
          <p className="text-gray-500 text-sm">Session not found or has been excluded.</p>
        </div>
      </div>
    )
  }

  const first = visits[0]
  const last  = visits[visits.length - 1]
  const totalEng   = visits.reduce((s, v) => s + v.engagementMs, 0)
  const sessionDur = last.createdAt.getTime() - first.createdAt.getTime()

  const DeviceIcon = first.deviceType === "mobile" ? Smartphone : first.deviceType === "tablet" ? Tablet : Monitor

  return (
    <div className="p-6 md:p-8 space-y-6 max-w-[900px]">
      <div className="flex items-center gap-3">
        <Link href="/sales/website-analytics" className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" /> Website Analytics
        </Link>
      </div>

      <div>
        <h1 className="text-xl font-bold text-white">Session Detail</h1>
        <p className="text-gray-500 text-sm font-mono mt-1">{sessionId}</p>
      </div>

      {/* Session summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-xs text-gray-500 mb-1">Pages visited</p>
          <p className="text-2xl font-bold text-white">{visits.length}</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <div className="flex items-center gap-1 mb-1">
            <Clock className="w-3.5 h-3.5 text-gray-500" />
            <p className="text-xs text-gray-500">Engagement</p>
          </div>
          <p className="text-2xl font-bold text-white">{fmtMs(totalEng)}</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <p className="text-xs text-gray-500 mb-1">Session span</p>
          <p className="text-2xl font-bold text-white">{fmtMs(sessionDur)}</p>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4">
          <div className="flex items-center gap-1 mb-1">
            <MapPin className="w-3.5 h-3.5 text-gray-500" />
            <p className="text-xs text-gray-500">Location</p>
          </div>
          <p className="text-sm font-medium text-white">
            {[first.city, first.country].filter(Boolean).join(", ") || "Unknown"}
          </p>
        </div>
      </div>

      {/* Device / browser info */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex flex-wrap gap-6 text-sm">
        <div className="flex items-center gap-2">
          <DeviceIcon className="w-4 h-4 text-gray-500" />
          <span className="text-gray-400 capitalize">{first.deviceType ?? "unknown"}</span>
        </div>
        {first.browser && (
          <div className="flex items-center gap-1.5">
            <Globe className="w-4 h-4 text-gray-500" />
            <span className="text-gray-400">{first.browser}</span>
          </div>
        )}
        {first.os && (
          <span className="text-gray-400">{first.os}</span>
        )}
        {first.hostname && (
          <span className="text-gray-600 text-xs font-mono">{first.hostname}</span>
        )}
        {first.trackingToken && (
          <span className="text-xs bg-amber-900/30 text-amber-300 px-1.5 py-0.5 rounded border border-amber-800/40">
            Attributed visit
          </span>
        )}
        {(first.utmSource) && (
          <span className="text-indigo-400 text-xs">
            {first.utmSource}{first.utmMedium ? ` / ${first.utmMedium}` : ""}{first.utmCampaign ? ` / ${first.utmCampaign}` : ""}
          </span>
        )}
        {first.referrer && !first.utmSource && (
          <span className="text-gray-500 text-xs">from {first.referrer}</span>
        )}
      </div>

      {/* Chronological page sequence */}
      <section>
        <h2 className="text-sm font-semibold text-gray-300 mb-3">Page Sequence</h2>
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800">
                {["#", "Page", "Engagement", "Time"].map(h => (
                  <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800/60">
              {visits.map((v, i) => (
                <tr key={v.id} className={`hover:bg-gray-800/40 ${v.isDemoPage ? "bg-indigo-950/20" : ""}`}>
                  <td className="px-4 py-3 text-xs text-gray-600 tabular-nums">{i + 1}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs text-gray-300">{v.page}</span>
                      {v.isEntry && (
                        <span className="text-[10px] bg-indigo-900/50 text-indigo-300 px-1.5 py-0.5 rounded">entry</span>
                      )}
                      {v.isDemoPage && (
                        <span className="text-[10px] bg-violet-900/50 text-violet-300 px-1.5 py-0.5 rounded">demo</span>
                      )}
                    </div>
                    {v.previousPage && (
                      <p className="text-xs text-gray-600 mt-0.5 font-mono">← {v.previousPage}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500 tabular-nums">{fmtMs(v.engagementMs)}</td>
                  <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                    {new Date(v.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
