"use client"

import { useEffect, useState, useCallback } from "react"
import {
  TrendingUp, Mail, Phone, Users, Building2, Target, CheckSquare,
  Clock, AlertTriangle, Briefcase, UserCheck, BarChart2, RefreshCw,
} from "lucide-react"
import { cn } from "@/lib/utils"

type RepStats = {
  repId:                 string
  name:                  string
  role:                  string
  emailsSent:            number
  followUpsWorked:       number
  prospectsContacted:    number
  prospectsAdded:        number
  opportunitiesUpdated:  number
  tasksCompleted:        number
  demosLogged:           number
  timeInAppMinutes:      number
  companiesResearched:   number
  opportunitiesCreated:  number
  customersAcquired:     number
  overdueFollowUps:      number
  phoneActivities:       number
  crmEmailsSent:         number
  demoCallsScheduled:    number
  demoCallsCompleted:    number
}

type RepInfo = { id: string; name: string; role: string }

type PerformanceData = {
  reps:   RepInfo[]
  stats:  RepStats[]
  totals: Omit<RepStats, "repId" | "name" | "role">
  range:  { start: string; end: string }
}

const DAYS_OPTIONS = [
  { label: "7 days",  value: "7"  },
  { label: "14 days", value: "14" },
  { label: "30 days", value: "30" },
  { label: "90 days", value: "90" },
]

function fmt(n: number): string {
  return n.toLocaleString()
}

function fmtTime(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m > 0 ? `${h}h ${m}m` : `${h}h`
}

function StatCard({
  label, value, icon: Icon, color, sub, warn,
}: {
  label: string
  value: string | number
  icon:  React.ElementType
  color: string
  sub?:  string
  warn?: boolean
}) {
  return (
    <div className={cn(
      "bg-gray-900 border rounded-xl p-4",
      warn && (value as number) > 0 ? "border-red-800/60 bg-red-950/20" : "border-gray-800",
    )}>
      <div className="flex items-start justify-between mb-2">
        <p className="text-xs text-gray-400 leading-tight">{label}</p>
        <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${color}`}>
          <Icon className="w-3.5 h-3.5" />
        </div>
      </div>
      <p className={cn(
        "text-2xl font-bold",
        warn && (value as number) > 0 ? "text-red-400" : "text-white",
      )}>
        {typeof value === "number" ? fmt(value) : value}
      </p>
      {sub && <p className="text-[11px] text-gray-500 mt-0.5">{sub}</p>}
    </div>
  )
}

function RepRow({ s, isSelf }: { s: RepStats; isSelf?: boolean }) {
  return (
    <tr className={cn(
      "text-xs border-b border-gray-800/60 hover:bg-gray-800/30 transition-colors",
      isSelf && "bg-emerald-950/20",
    )}>
      <td className="py-3 pr-4">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-emerald-600/30 flex items-center justify-center shrink-0">
            <span className="text-emerald-400 text-[10px] font-bold">{s.name.charAt(0).toUpperCase()}</span>
          </div>
          <span className="font-medium text-gray-200">{s.name}</span>
          {isSelf && <span className="text-[9px] text-emerald-500 font-semibold uppercase tracking-wider">you</span>}
        </div>
      </td>
      <td className="py-3 pr-3 text-gray-300 text-right">{fmt(s.prospectsAdded)}</td>
      <td className="py-3 pr-3 text-gray-300 text-right">{fmt(s.companiesResearched)}</td>
      <td className="py-3 pr-3 text-gray-300 text-right">{fmt(s.crmEmailsSent || s.emailsSent)}</td>
      <td className="py-3 pr-3 text-gray-300 text-right">{fmt(s.followUpsWorked)}</td>
      <td className="py-3 pr-3 text-gray-300 text-right">{fmt(s.phoneActivities)}</td>
      <td className="py-3 pr-3 text-gray-300 text-right">{fmt(s.demoCallsScheduled)}</td>
      <td className="py-3 pr-3 text-gray-300 text-right">{fmt(s.demoCallsCompleted)}</td>
      <td className="py-3 pr-3 text-gray-300 text-right">{fmt(s.opportunitiesCreated)}</td>
      <td className="py-3 pr-3 text-gray-300 text-right">{fmt(s.customersAcquired)}</td>
      <td className={cn("py-3 text-right font-medium", s.overdueFollowUps > 0 ? "text-red-400" : "text-gray-300")}>
        {fmt(s.overdueFollowUps)}
      </td>
    </tr>
  )
}

export default function PerformancePage() {
  const [days,       setDays]       = useState("30")
  const [repId,      setRepId]      = useState<string>("all")
  const [data,       setData]       = useState<PerformanceData | null>(null)
  const [loading,    setLoading]    = useState(true)
  const [error,      setError]      = useState<string | null>(null)
  // isManager: true when API returns >1 rep (reps always see only their own)
  const isManager = (data?.reps.length ?? 0) > 1 || (data !== null && repId !== "all")
  // myRepId: the single rep's ID when in rep-only view
  const myRepId = data?.reps.length === 1 ? data.reps[0].id : null

  const load = useCallback(async (d: string, rep: string) => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ days: d })
      if (rep !== "all") params.set("repId", rep)
      const res = await fetch(`/api/sales/performance?${params}`)
      if (!res.ok) {
        const j = await res.json().catch(() => ({})) as { error?: string }
        setError(j.error ?? "Failed to load performance data")
        return
      }
      const json = await res.json() as PerformanceData
      setData(json)
    } catch {
      setError("Network error loading performance data")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load(days, repId)
  }, [days, repId, load])

  const totals = data?.totals
  const stats  = data?.stats ?? []
  const reps   = data?.reps  ?? []

  const rangeLabel = data
    ? `${new Date(data.range.start).toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${new Date(data.range.end).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
    : ""

  return (
    <div className="p-6 max-w-7xl space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Sales Performance</h1>
          <p className="text-gray-400 text-sm mt-0.5">
            {rangeLabel || "Loading…"}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Rep filter — shown only to managers */}
          {isManager && reps.length > 1 && (
            <select
              value={repId}
              onChange={e => setRepId(e.target.value)}
              className="bg-gray-800 border border-gray-700 text-gray-200 text-sm rounded-lg px-3 py-1.5 focus:outline-none focus:border-emerald-600"
            >
              <option value="all">All reps</option>
              {reps.map(r => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          )}
          {/* Date range */}
          <div className="flex items-center bg-gray-800 border border-gray-700 rounded-lg overflow-hidden text-sm">
            {DAYS_OPTIONS.map(opt => (
              <button
                key={opt.value}
                onClick={() => setDays(opt.value)}
                className={cn(
                  "px-3 py-1.5 transition-colors",
                  days === opt.value
                    ? "bg-emerald-600 text-white font-medium"
                    : "text-gray-400 hover:text-gray-200 hover:bg-gray-700",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => void load(days, repId)}
            disabled={loading}
            className="p-1.5 rounded-lg border border-gray-700 bg-gray-800 text-gray-400 hover:text-gray-200 transition-colors disabled:opacity-40"
          >
            <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-950/40 border border-red-800/60 rounded-xl p-4 text-red-400 text-sm">
          {error}
        </div>
      )}

      {loading && !data && (
        <div className="text-gray-500 text-sm py-8 text-center">Loading performance data…</div>
      )}

      {totals && (
        <>
          {/* Stat cards — totals (or single rep) */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-gray-600 mb-3">
              {repId === "all" && isManager ? "Team Totals" : "Activity Summary"}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              <StatCard
                label="New Prospects"
                value={totals.prospectsAdded}
                icon={Building2}
                color="bg-blue-900/40 text-blue-400"
                sub="added to pipeline"
              />
              <StatCard
                label="Companies Researched"
                value={totals.companiesResearched}
                icon={Target}
                color="bg-indigo-900/40 text-indigo-400"
                sub="AI research run"
              />
              <StatCard
                label="Emails Sent"
                value={totals.crmEmailsSent || totals.emailsSent}
                icon={Mail}
                color="bg-cyan-900/40 text-cyan-400"
                sub="initial + follow-up"
              />
              <StatCard
                label="Follow-Ups Worked"
                value={totals.followUpsWorked}
                icon={CheckSquare}
                color="bg-teal-900/40 text-teal-400"
                sub="follow-up sequences"
              />
              <StatCard
                label="Phone Activities"
                value={totals.phoneActivities}
                icon={Phone}
                color="bg-green-900/40 text-green-400"
                sub="calls + voicemails"
              />
              <StatCard
                label="Prospects Contacted"
                value={totals.prospectsContacted}
                icon={Users}
                color="bg-emerald-900/40 text-emerald-400"
                sub="unique contacts reached"
              />
              <StatCard
                label="Demos Scheduled"
                value={totals.demoCallsScheduled}
                icon={BarChart2}
                color="bg-violet-900/40 text-violet-400"
                sub="new demo calls logged"
              />
              <StatCard
                label="Demos Completed"
                value={totals.demoCallsCompleted}
                icon={UserCheck}
                color="bg-purple-900/40 text-purple-400"
                sub="completed + outcome set"
              />
              <StatCard
                label="Opportunities Created"
                value={totals.opportunitiesCreated}
                icon={Briefcase}
                color="bg-amber-900/40 text-amber-400"
                sub="new opps opened"
              />
              <StatCard
                label="Customers Acquired"
                value={totals.customersAcquired}
                icon={TrendingUp}
                color="bg-lime-900/40 text-lime-400"
                sub="won opportunities"
              />
              <StatCard
                label="Tasks Completed"
                value={totals.tasksCompleted}
                icon={CheckSquare}
                color="bg-sky-900/40 text-sky-400"
                sub="all task types"
              />
              <StatCard
                label="Overdue Follow-Ups"
                value={totals.overdueFollowUps}
                icon={AlertTriangle}
                color="bg-red-900/40 text-red-400"
                sub="past due, not complete"
                warn
              />
            </div>
          </div>

          {/* Time in app */}
          {totals.timeInAppMinutes > 0 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl px-5 py-4 flex items-center gap-3">
              <Clock className="w-4 h-4 text-gray-500 shrink-0" />
              <span className="text-sm text-gray-400">
                Time in app:
                <span className="ml-2 text-white font-semibold">{fmtTime(totals.timeInAppMinutes)}</span>
                {repId === "all" && isManager && stats.length > 1 && (
                  <span className="ml-1 text-gray-500">
                    combined ({stats.map(s => `${s.name.split(" ")[0]}: ${fmtTime(s.timeInAppMinutes)}`).join(", ")})
                  </span>
                )}
              </span>
            </div>
          )}

          {/* Per-rep breakdown table — shown only in team view */}
          {isManager && repId === "all" && stats.length > 1 && (
            <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-800">
                <h2 className="text-sm font-semibold text-gray-300">Rep Breakdown</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-gray-600 border-b border-gray-800">
                      <th className="text-left pb-2 pt-3 px-5 font-medium min-w-[140px]">Rep</th>
                      <th className="text-right pb-2 pt-3 pr-3 font-medium whitespace-nowrap">Prospects +</th>
                      <th className="text-right pb-2 pt-3 pr-3 font-medium whitespace-nowrap">Researched</th>
                      <th className="text-right pb-2 pt-3 pr-3 font-medium whitespace-nowrap">Emails</th>
                      <th className="text-right pb-2 pt-3 pr-3 font-medium whitespace-nowrap">Follow-Ups</th>
                      <th className="text-right pb-2 pt-3 pr-3 font-medium whitespace-nowrap">Calls</th>
                      <th className="text-right pb-2 pt-3 pr-3 font-medium whitespace-nowrap">Demos Sched.</th>
                      <th className="text-right pb-2 pt-3 pr-3 font-medium whitespace-nowrap">Demos Done</th>
                      <th className="text-right pb-2 pt-3 pr-3 font-medium whitespace-nowrap">Opps +</th>
                      <th className="text-right pb-2 pt-3 pr-3 font-medium whitespace-nowrap">Closed</th>
                      <th className="text-right pb-2 pt-3 pr-5 font-medium whitespace-nowrap">Overdue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.map(s => (
                      <RepRow
                        key={s.repId}
                        s={s}
                        isSelf={s.repId === myRepId}
                      />
                    ))}
                    {/* Totals row */}
                    <tr className="text-xs border-t-2 border-gray-700 bg-gray-800/30 font-semibold">
                      <td className="py-3 px-5 text-gray-400">Team Total</td>
                      <td className="py-3 pr-3 text-gray-200 text-right">{fmt(totals.prospectsAdded)}</td>
                      <td className="py-3 pr-3 text-gray-200 text-right">{fmt(totals.companiesResearched)}</td>
                      <td className="py-3 pr-3 text-gray-200 text-right">{fmt(totals.crmEmailsSent || totals.emailsSent)}</td>
                      <td className="py-3 pr-3 text-gray-200 text-right">{fmt(totals.followUpsWorked)}</td>
                      <td className="py-3 pr-3 text-gray-200 text-right">{fmt(totals.phoneActivities)}</td>
                      <td className="py-3 pr-3 text-gray-200 text-right">{fmt(totals.demoCallsScheduled)}</td>
                      <td className="py-3 pr-3 text-gray-200 text-right">{fmt(totals.demoCallsCompleted)}</td>
                      <td className="py-3 pr-3 text-gray-200 text-right">{fmt(totals.opportunitiesCreated)}</td>
                      <td className="py-3 pr-3 text-gray-200 text-right">{fmt(totals.customersAcquired)}</td>
                      <td className={cn(
                        "py-3 pr-5 text-right",
                        totals.overdueFollowUps > 0 ? "text-red-400" : "text-gray-200",
                      )}>
                        {fmt(totals.overdueFollowUps)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Notes on data availability */}
          <div className="text-[11px] text-gray-600 space-y-1">
            <p>• Emails sent, follow-ups worked, tasks completed and time in app are sourced from daily activity logs.</p>
            <p>• Phone activities count logged call, voicemail, and phone activity records.</p>
            <p>• Demos scheduled = new demo calls created in range; demos completed = demo calls with a completed status.</p>
            <p>• Overdue follow-ups shows open tasks currently past their due date (not filtered by date range).</p>
            <p>• Email opens and reply confirmations are not shown — engagement data is not guaranteed to reflect human interaction.</p>
          </div>
        </>
      )}
    </div>
  )
}
