"use client"

import { useMemo, useState } from "react"
import { DateTime } from "luxon"
import { PeekLink } from "@/components/peek/peek"
import { JobStatusBadge, jobStatusStyle } from "@/components/jobs/job-status"

export type JobVM = {
  id: string
  dayKey: string
  timeLabel: string
  customerName: string
  siteName: string
  crew: string[]
  crewSize: number | null
  status: string
  unassigned: boolean
  understaffed: boolean
}

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")

function CrewAvatars({ crew, crewSize, unassigned, understaffed }: { crew: string[]; crewSize: number | null; unassigned: boolean; understaffed: boolean }) {
  if (unassigned) return <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-semibold text-orange-800"><span className="h-1.5 w-1.5 rounded-full bg-orange-500" />Unassigned</span>
  return (
    <div className="flex items-center gap-2">
      <div className="flex -space-x-2">
        {crew.slice(0, 3).map((name, i) => (
          <span key={i} title={name} className="grid h-7 w-7 place-items-center rounded-full border-2 border-surface bg-brand-100 text-[10px] font-bold text-brand-800">{initials(name)}</span>
        ))}
        {crew.length > 3 ? <span className="grid h-7 w-7 place-items-center rounded-full border-2 border-surface bg-slate-100 text-[10px] font-bold text-slate-600">+{crew.length - 3}</span> : null}
      </div>
      {understaffed && crewSize != null ? <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[11px] font-bold text-orange-700">{crew.length}/{crewSize}</span> : null}
    </div>
  )
}

export function JobsWorkspace({ jobs, todayKey }: { jobs: JobVM[]; todayKey: string }) {
  const [q, setQ] = useState("")
  const [status, setStatus] = useState("all")
  const [assign, setAssign] = useState<"all" | "unassigned" | "understaffed">("all")

  const statuses = useMemo(() => [...new Set(jobs.map((j) => j.status))], [jobs])
  const tomorrowKey = DateTime.fromISO(todayKey).plus({ days: 1 }).toFormat("yyyy-MM-dd")

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return jobs.filter((j) => {
      if (status !== "all" && j.status !== status) return false
      if (assign === "unassigned" && !j.unassigned) return false
      if (assign === "understaffed" && !j.understaffed) return false
      if (needle && !(`${j.customerName} ${j.siteName} ${j.crew.join(" ")}`.toLowerCase().includes(needle))) return false
      return true
    })
  }, [jobs, q, status, assign])

  const groups = useMemo(() => {
    const m = new Map<string, JobVM[]>()
    for (const j of shown) (m.get(j.dayKey) ?? m.set(j.dayKey, []).get(j.dayKey)!).push(j)
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [shown])

  const dayLabel = (k: string) => (k === todayKey ? "Today" : k === tomorrowKey ? "Tomorrow" : DateTime.fromISO(k).toFormat("cccc, LLL d"))
  const unassignedTotal = jobs.filter((j) => j.unassigned).length
  const sel = "rounded-xl border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-700 shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">⌕</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customer, site or crew…" className={`${sel} w-full pl-8`} />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={sel} aria-label="Status">
          <option value="all">All statuses</option>
          {statuses.map((s) => <option key={s} value={s}>{jobStatusStyle(s).label}</option>)}
        </select>
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
          {([["all", "All"], ["unassigned", `Unassigned${unassignedTotal ? ` (${unassignedTotal})` : ""}`], ["understaffed", "Understaffed"]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setAssign(k)} className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${assign === k ? "bg-surface text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>{label}</button>
          ))}
        </div>
        <span className="ml-auto text-sm text-slate-400">{shown.length} job{shown.length === 1 ? "" : "s"}</span>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-surface p-10 text-center text-sm text-slate-500">No jobs match your filters.</div>
      ) : (
        <div className="space-y-5">
          {groups.map(([key, rows]) => (
            <section key={key}>
              <div className="mb-1.5 flex items-center gap-2 px-1">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{dayLabel(key)}</h2>
                <span className="text-xs text-slate-300">·</span>
                <span className="text-xs text-slate-400">{rows.length}</span>
              </div>
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-surface shadow-sm">
                <ul className="divide-y divide-slate-100">
                  {rows.map((j) => (
                    <li key={j.id}>
                      <PeekLink type="job" id={j.id} href={`/jobs/${j.id}`} className="flex items-center gap-4 px-4 py-3 transition hover:bg-slate-50">
                        <span className={`w-16 shrink-0 border-r border-slate-100 pr-3 text-right text-sm font-semibold tabular-nums ${j.status === "IN_PROGRESS" ? "text-amber-600" : "text-slate-700"}`}>{j.timeLabel}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-900">{j.customerName}</span>
                          <span className="block truncate text-xs text-slate-500">{j.siteName}</span>
                        </span>
                        <span className="hidden shrink-0 sm:block"><CrewAvatars crew={j.crew} crewSize={j.crewSize} unassigned={j.unassigned} understaffed={j.understaffed} /></span>
                        <span className="w-24 shrink-0 text-right"><JobStatusBadge status={j.status} /></span>
                      </PeekLink>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
