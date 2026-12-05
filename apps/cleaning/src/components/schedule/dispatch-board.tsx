"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { jobStatusStyle } from "@/components/jobs/job-status"
import { apiSend } from "@/lib/client"
import type { CalJob, CalendarNav } from "@/components/schedule/schedule-calendar"

// ── Dispatch board ──────────────────────────────────────────────────────────
// A RESOURCE-oriented scheduling workspace (not a time-only calendar): persistent
// rows for each field worker plus a pinned Unassigned lane and an Inspections &
// corrective-work overlay lane. Day mode is a horizontal time-axis Gantt; week
// mode is a resource × day grid. Clicking any block opens a contextual detail
// panel with direct links to the related records and the EXISTING crew
// assignment controls (same /api/jobs/[id]/assignments endpoints the job record
// uses). No new scheduling infrastructure — it reads the same jobs/inspections/
// corrective work the calendar already loads.

type Resource = { id: string; name: string }

type Props = {
  jobs: CalJob[]
  resources: Resource[]
  days: { key: string; weekday: string; dayNum: string; inRange: boolean }[]
  todayKey: string
  startHour: number
  endHour: number
  customers: { id: string; name: string }[]
  locations: { id: string; name: string }[]
  nav: CalendarNav
  canManage: boolean
  newJob: React.ReactNode | null
}

const HOUR_W = 60 // px per hour on the day time-axis
const ROW_MIN = 56 // px minimum resource-row height
const LANE_H = 46 // px per stacked sub-lane within a row
const to12h = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? "a" : "p"}`
const UNASSIGNED = "__unassigned__"
const EVENTS = "__events__"

function blockClasses(job: CalJob) {
  if (job.kind === "inspection") return "border border-indigo-300 bg-indigo-100 text-indigo-950"
  if (job.kind === "corrective") return "border border-rose-300 bg-rose-100 text-rose-950"
  if (job.unassigned) return "border-2 border-orange-400 bg-orange-100 text-orange-950"
  const s = jobStatusStyle(job.status)
  return `border ${s.block} ${job.understaffed ? "ring-2 ring-orange-300" : ""}`
}

// Vertical sub-lane packing so overlapping appointments within one resource row
// stack cleanly instead of overlapping.
function packRow(items: CalJob[]) {
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin)
  const laneEnds: number[] = []
  const placed = sorted.map((job) => {
    let lane = laneEnds.findIndex((end) => end <= job.startMin)
    if (lane === -1) {
      lane = laneEnds.length
      laneEnds.push(job.endMin)
    } else {
      laneEnds[lane] = job.endMin
    }
    return { job, lane }
  })
  return { placed, laneCount: Math.max(1, laneEnds.length) }
}

export function DispatchBoard(props: Props) {
  const { jobs, resources, days, todayKey, startHour, endHour, customers, locations, nav, canManage, newJob } = props
  const [mode, setMode] = useState<"day" | "week">("day")
  const [customerFilter, setCustomerFilter] = useState("all")
  const [locationFilter, setLocationFilter] = useState("all")
  const [typeFilter, setTypeFilter] = useState<"all" | "job" | "inspection" | "corrective">("all")
  const [hideEmpty, setHideEmpty] = useState(false)
  const [active, setActive] = useState<CalJob | null>(null)

  const inWeek = days.find((d) => d.key === todayKey) ? todayKey : days[0]?.key
  const [dayKey, setDayKey] = useState(inWeek ?? todayKey)

  const shown = useMemo(
    () =>
      jobs.filter(
        (j) =>
          (typeFilter === "all" || j.kind === typeFilter) &&
          (customerFilter === "all" || j.customerId === customerFilter) &&
          (locationFilter === "all" || j.siteId === locationFilter),
      ),
    [jobs, typeFilter, customerFilter, locationFilter],
  )

  // Which worker-rows (plus the two special lanes) a job belongs to.
  const rowsForJob = (j: CalJob): string[] => {
    if (j.kind !== "job") return [EVENTS]
    if (j.unassigned) return [UNASSIGNED]
    const ids = j.cleanerIds.filter((id) => resources.some((r) => r.id === id))
    return ids.length ? ids : [UNASSIGNED]
  }

  const dayJobs = useMemo(() => shown.filter((j) => j.dayKey === dayKey), [shown, dayKey])
  const filterSelect = "rounded-xl border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-700 shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
  const navBtn = "inline-flex items-center rounded-xl border border-slate-300 bg-surface px-3 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"

  const unassignedTotal = shown.filter((j) => j.kind === "job" && j.unassigned).length
  const hours = Array.from({ length: Math.max(1, endHour - startHour) }, (_, i) => startHour + i)
  const trackW = hours.length * HOUR_W

  // Rows to render: Unassigned lane, each resource, events lane.
  const laneRows: LaneRow[] = [
    { id: UNASSIGNED, name: "Unassigned", kind: "unassigned" },
    ...resources.map((r) => ({ id: r.id, name: r.name, kind: "resource" as const })),
    { id: EVENTS, name: "Inspections & corrective", kind: "events" },
  ]

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={nav.weekHref} className={navBtn}>← Calendar</Link>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
            {(["day", "week"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium capitalize transition ${mode === m ? "bg-surface text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <Link href={nav.prevHref} className={navBtn} aria-label="Previous week">←</Link>
            <Link href={nav.todayHref} className={navBtn}>Today</Link>
            <Link href={nav.nextHref} className={navBtn} aria-label="Next week">→</Link>
          </div>
          <span className="ml-1 text-sm font-semibold text-slate-800">{nav.rangeLabel}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} className={filterSelect} aria-label="Filter by type">
            <option value="all">All types</option>
            <option value="job">Jobs</option>
            <option value="inspection">Inspections</option>
            <option value="corrective">Corrective work</option>
          </select>
          <select value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)} className={filterSelect} aria-label="Filter by customer">
            <option value="all">All customers</option>
            {customers.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
          </select>
          <select value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)} className={filterSelect} aria-label="Filter by location">
            <option value="all">All locations</option>
            {locations.map((l) => (<option key={l.id} value={l.id}>{l.name}</option>))}
          </select>
          <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-600 shadow-sm">
            <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} className="accent-brand" />
            Hide idle crew
          </label>
          {newJob}
        </div>
      </div>

      {/* Day picker (day mode) + unassigned callout */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-surface px-3 py-2 shadow-sm">
        {mode === "day" ? (
          <div className="flex items-center gap-1">
            {days.map((d) => {
              const isSel = d.key === dayKey
              const isToday = d.key === todayKey
              const n = shown.filter((j) => j.dayKey === d.key).length
              return (
                <button
                  key={d.key}
                  onClick={() => setDayKey(d.key)}
                  className={`flex min-w-[52px] flex-col items-center rounded-lg px-2.5 py-1.5 text-center transition ${isSel ? "bg-brand text-white" : "hover:bg-slate-50"}`}
                >
                  <span className={`text-[10px] font-semibold uppercase ${isSel ? "text-white/80" : isToday ? "text-brand" : "text-slate-400"}`}>{d.weekday}</span>
                  <span className={`text-sm font-semibold tabular-nums ${isSel ? "text-white" : "text-slate-700"}`}>{d.dayNum}</span>
                  <span className={`text-[10px] ${isSel ? "text-white/70" : "text-slate-400"}`}>{n ? `${n}` : "—"}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <span className="text-sm font-medium text-slate-600">Week board · {resources.length} field {resources.length === 1 ? "worker" : "workers"}</span>
        )}
        {unassignedTotal > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-800">
            <span className="h-2 w-2 rounded-full bg-orange-500" />
            {unassignedTotal} unassigned this week — drag into a crew member
          </span>
        ) : (
          <span className="text-xs font-medium text-emerald-600">All jobs assigned this week</span>
        )}
      </div>

      {mode === "day" ? (
        <DayGantt
          laneRows={laneRows}
          dayJobs={dayJobs}
          rowsForJob={rowsForJob}
          hours={hours}
          startHour={startHour}
          trackW={trackW}
          hideEmpty={hideEmpty}
          onSelect={setActive}
        />
      ) : (
        <WeekResourceGrid
          laneRows={laneRows}
          days={days}
          jobs={shown}
          rowsForJob={rowsForJob}
          todayKey={todayKey}
          hideEmpty={hideEmpty}
          onSelect={setActive}
        />
      )}

      {active ? (
        <DetailPanel job={active} resources={resources} canManage={canManage} onClose={() => setActive(null)} />
      ) : null}
    </div>
  )
}

type LaneRow = { id: string; name: string; kind: "unassigned" | "resource" | "events" }

function laneTint(kind: LaneRow["kind"]) {
  if (kind === "unassigned") return "bg-orange-50/50"
  if (kind === "events") return "bg-indigo-50/40"
  return "bg-surface"
}

function RowLabel({ row, count, hours }: { row: LaneRow; count: number; hours?: number }) {
  const initials = row.kind === "resource" ? row.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") : null
  return (
    <div className={`sticky left-0 z-20 flex w-44 shrink-0 items-center gap-2.5 border-r border-slate-200 px-3 py-2 ${laneTint(row.kind)}`}>
      {row.kind === "resource" ? (
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-100 text-[11px] font-bold text-brand-800">{initials}</span>
      ) : (
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-[13px] ${row.kind === "unassigned" ? "bg-orange-100 text-orange-700" : "bg-indigo-100 text-indigo-700"}`}>{row.kind === "unassigned" ? "⚠" : "◎"}</span>
      )}
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-slate-800">{row.name}</div>
        <div className="truncate text-[11px] text-slate-400">
          {count === 0 ? "No work" : `${count} ${count === 1 ? "item" : "items"}`}
          {row.kind === "resource" && hours ? ` · ${hours}h` : ""}
        </div>
      </div>
    </div>
  )
}

function DayGantt({
  laneRows, dayJobs, rowsForJob, hours, startHour, trackW, hideEmpty, onSelect,
}: {
  laneRows: LaneRow[]
  dayJobs: CalJob[]
  rowsForJob: (j: CalJob) => string[]
  hours: number[]
  startHour: number
  trackW: number
  hideEmpty: boolean
  onSelect: (j: CalJob) => void
}) {
  const byRow = new Map<string, CalJob[]>()
  for (const j of dayJobs) for (const r of rowsForJob(j)) (byRow.get(r) ?? byRow.set(r, []).get(r)!).push(j)

  const rows = laneRows.filter((r) => !(hideEmpty && r.kind === "resource" && !(byRow.get(r.id)?.length)))

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-surface shadow-sm">
      <div style={{ minWidth: trackW + 176 }}>
        {/* Hour header */}
        <div className="flex border-b border-slate-200 bg-slate-50/80">
          <div className="sticky left-0 z-20 w-44 shrink-0 border-r border-slate-200 bg-slate-50/80 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Resource</div>
          <div className="relative" style={{ width: trackW }}>
            <div className="flex">
              {hours.map((h) => (
                <div key={h} className="shrink-0 border-l border-slate-100 py-2 text-center text-[10px] font-medium text-slate-400" style={{ width: HOUR_W }}>{to12h(h)}</div>
              ))}
            </div>
          </div>
        </div>
        {/* Rows */}
        {rows.map((row) => {
          const items = byRow.get(row.id) ?? []
          const { placed, laneCount } = packRow(items)
          const rowH = Math.max(ROW_MIN, laneCount * LANE_H + 8)
          const totalHours = row.kind === "resource"
            ? Math.round(items.filter((i) => i.kind === "job").reduce((s, i) => s + (i.endMin - i.startMin), 0) / 60 * 10) / 10
            : 0
          return (
            <div key={row.id} className="flex border-b border-slate-100 last:border-0">
              <RowLabel row={row} count={items.length} hours={totalHours} />
              <div className="relative" style={{ width: trackW, height: rowH }}>
                {hours.map((h, i) => (<div key={h} className="absolute top-0 bottom-0 border-l border-slate-50" style={{ left: i * HOUR_W }} />))}
                {placed.map(({ job, lane }) => {
                  const left = Math.max(0, ((job.startMin - startHour * 60) / 60) * HOUR_W)
                  const w = Math.max(44, ((job.endMin - job.startMin) / 60) * HOUR_W - 3)
                  return (
                    <button
                      key={job.id + row.id}
                      onClick={() => onSelect(job)}
                      title={`${job.customerName} · ${job.siteName}`}
                      className={`absolute overflow-hidden rounded-lg px-2 py-1 text-left shadow-sm transition hover:z-10 hover:shadow-md ${blockClasses(job)}`}
                      style={{ left: left + 2, width: w, top: lane * LANE_H + 4, height: LANE_H - 6 }}
                    >
                      <div className="flex items-center gap-1 text-[10px] font-semibold opacity-80">
                        <span className="truncate">{job.timeLabel}</span>
                        {job.understaffed ? <span className="shrink-0 rounded bg-orange-200 px-1 text-[9px] font-bold text-orange-900">{job.cleaners.length}/{job.crewSize}</span> : null}
                      </div>
                      <div className="truncate text-[12px] font-semibold leading-tight">{job.customerName}</div>
                    </button>
                  )
                })}
                {items.length === 0 ? (
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-300">{row.kind === "unassigned" ? "Nothing waiting" : row.kind === "events" ? "No inspections or corrective work" : "Available"}</span>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function WeekResourceGrid({
  laneRows, days, jobs, rowsForJob, todayKey, hideEmpty, onSelect,
}: {
  laneRows: LaneRow[]
  days: { key: string; weekday: string; dayNum: string; inRange: boolean }[]
  jobs: CalJob[]
  rowsForJob: (j: CalJob) => string[]
  todayKey: string
  hideEmpty: boolean
  onSelect: (j: CalJob) => void
}) {
  // row → dayKey → jobs
  const grid = new Map<string, Map<string, CalJob[]>>()
  for (const j of jobs) for (const r of rowsForJob(j)) {
    const row = grid.get(r) ?? grid.set(r, new Map()).get(r)!
    ;(row.get(j.dayKey) ?? row.set(j.dayKey, []).get(j.dayKey)!).push(j)
  }
  const rows = laneRows.filter((r) => !(hideEmpty && r.kind === "resource" && !(grid.get(r.id)?.size)))

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-surface shadow-sm">
      <div style={{ minWidth: 176 + days.length * 150 }}>
        <div className="flex border-b border-slate-200 bg-slate-50/80">
          <div className="sticky left-0 z-20 w-44 shrink-0 border-r border-slate-200 bg-slate-50/80 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Resource</div>
          {days.map((d) => (
            <div key={d.key} className="flex-1 border-l border-slate-100 px-2 py-2 text-center" style={{ minWidth: 150 }}>
              <div className={`text-[11px] font-semibold uppercase ${d.key === todayKey ? "text-brand" : "text-slate-400"}`}>{d.weekday}</div>
              <div className="text-sm font-semibold tabular-nums text-slate-700">{d.dayNum}</div>
            </div>
          ))}
        </div>
        {rows.map((row) => {
          const dayMap = grid.get(row.id) ?? new Map<string, CalJob[]>()
          const count = [...dayMap.values()].reduce((s, a) => s + a.length, 0)
          return (
            <div key={row.id} className="flex border-b border-slate-100 last:border-0">
              <RowLabel row={row} count={count} />
              {days.map((d) => {
                const items = (dayMap.get(d.key) ?? []).sort((a, b) => a.startMin - b.startMin)
                return (
                  <div key={d.key} className={`min-h-[56px] flex-1 space-y-1 border-l border-slate-100 p-1.5 ${d.key === todayKey ? "bg-brand-50/40" : ""}`} style={{ minWidth: 150 }}>
                    {items.map((job) => (
                      <button
                        key={job.id}
                        onClick={() => onSelect(job)}
                        className={`flex w-full items-center gap-1 overflow-hidden rounded-md px-1.5 py-1 text-left ${blockClasses(job)}`}
                      >
                        <span className="shrink-0 text-[10px] font-semibold opacity-70">{job.timeLabel}</span>
                        <span className="truncate text-[11px] font-medium">{job.customerName}</span>
                      </button>
                    ))}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Contextual appointment detail + reassignment ────────────────────────────
function DetailPanel({ job, resources, canManage, onClose }: { job: CalJob; resources: Resource[]; canManage: boolean; onClose: () => void }) {
  const router = useRouter()
  const [crew, setCrew] = useState<{ id: string; name: string }[]>(job.cleanerIds.map((id, i) => ({ id, name: job.cleaners[i] })))
  const [selected, setSelected] = useState("")
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const isJob = job.kind === "job"
  const assignedIds = new Set(crew.map((c) => c.id))
  const available = resources.filter((r) => !assignedIds.has(r.id))
  const s = jobStatusStyle(job.status)

  async function add() {
    if (!selected) return
    setBusy(true); setErr(null); setMsg(null)
    const res = await apiSend<{ conflicts?: { title: string }[] }>(`/api/jobs/${job.id}/assignments`, "POST", { userId: selected })
    setBusy(false)
    if (!res.ok) return setErr(res.error)
    const r = resources.find((x) => x.id === selected)
    if (r) setCrew((c) => [...c, r])
    if (res.data?.conflicts?.length) setMsg(`Assigned. Note: ${res.data.conflicts.length} overlapping job(s).`)
    else setMsg("Assigned.")
    setSelected("")
    router.refresh()
  }
  async function remove(id: string) {
    setBusy(true); setErr(null); setMsg(null)
    const res = await apiSend(`/api/jobs/${job.id}/assignments/${id}`, "DELETE")
    setBusy(false)
    if (!res.ok) return setErr(res.error)
    setCrew((c) => c.filter((x) => x.id !== id))
    setMsg("Removed.")
    router.refresh()
  }

  const kindLabel = job.kind === "inspection" ? "Inspection" : job.kind === "corrective" ? "Corrective work" : "Job"

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
      <button aria-label="Close" className="absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="absolute inset-y-0 right-0 flex w-full max-w-[400px] flex-col bg-surface shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 p-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${job.kind === "job" ? s.block : job.kind === "inspection" ? "border-indigo-300 bg-indigo-50 text-indigo-800" : "border-rose-300 bg-rose-50 text-rose-800"}`}>{kindLabel}</span>
              {job.unassigned ? <span className="inline-flex items-center rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-800">Unassigned</span> : null}
            </div>
            <h2 className="mt-2 text-lg font-bold leading-tight text-slate-900">{job.customerName}</h2>
            <p className="text-sm text-slate-500">{job.siteName}</p>
          </div>
          <button onClick={onClose} className="shrink-0 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" aria-label="Close">✕</button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-slate-400">Time</dt>
            <dd className="font-medium text-slate-800">{job.timeLabel}{job.endLabel ? ` – ${job.endLabel}` : ""}</dd>
            <dt className="text-slate-400">Status</dt>
            <dd className="font-medium text-slate-800">{s.label}</dd>
            {isJob && job.crewSize ? (<><dt className="text-slate-400">Staffing</dt><dd className={`font-medium ${job.understaffed ? "text-orange-600" : "text-slate-800"}`}>{crew.length} of {job.crewSize} assigned</dd></>) : null}
          </dl>

          {/* Direct navigation to related records */}
          <div className="flex flex-wrap gap-2">
            <Link href={job.href} className="inline-flex items-center rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white transition hover:bg-brand-600">Open {kindLabel.toLowerCase()} record →</Link>
            {job.customerId ? <Link href={`/customers/${job.customerId}`} className="inline-flex items-center rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50">Customer</Link> : null}
            {job.siteId ? <Link href={`/locations/${job.siteId}`} className="inline-flex items-center rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50">Location</Link> : null}
          </div>

          {/* Existing crew assignment controls, surfaced in the dispatch context */}
          {isJob ? (
            <div className="rounded-xl border border-slate-200 p-4">
              <h3 className="mb-2 text-sm font-semibold text-slate-700">Crew</h3>
              {crew.length === 0 ? (
                <p className="mb-3 rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-800">No one assigned yet.</p>
              ) : (
                <ul className="mb-3 divide-y divide-slate-100">
                  {crew.map((c) => (
                    <li key={c.id} className="flex items-center justify-between py-2 text-sm">
                      <span className="text-slate-800">{c.name}</span>
                      {canManage ? <button disabled={busy} onClick={() => remove(c.id)} className="text-xs font-medium text-slate-400 transition hover:text-red-600 disabled:opacity-50">Remove</button> : null}
                    </li>
                  ))}
                </ul>
              )}
              {canManage ? (
                <div className="flex items-center gap-2">
                  <select value={selected} onChange={(e) => setSelected(e.target.value)} className="flex-1 rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-700 outline-none focus:border-brand">
                    <option value="">{available.length ? "Assign a cleaner…" : "No available cleaners"}</option>
                    {available.map((r) => (<option key={r.id} value={r.id}>{r.name}</option>))}
                  </select>
                  <button disabled={busy || !selected} onClick={add} className="rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white transition hover:bg-brand-600 disabled:opacity-50">Assign</button>
                </div>
              ) : null}
              {msg ? <p className="mt-2 text-xs text-emerald-700">{msg}</p> : null}
              {err ? <p className="mt-2 text-xs text-red-600">{err}</p> : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
