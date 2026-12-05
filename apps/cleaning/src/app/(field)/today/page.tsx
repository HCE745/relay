import Link from "next/link"
import { redirect } from "next/navigation"
import { DateTime } from "luxon"
import { getSession } from "@/lib/session"
import { listCleanerDayJobs } from "@/lib/data/field"
import { getOrgTimezone } from "@/lib/data/org"
import { formatTimeInZone } from "@/lib/scheduling/time"
import { orgHasCapability } from "@/lib/page-guards"
import { isSmsConfigured } from "@/lib/sms"
import { getUserPrefs } from "@/lib/data/notifications"
import { outstandingAcks } from "@/lib/data/sops"
import { TimeOffRequest } from "@/components/field/time-off-request"
import { NotificationPrefs } from "@/components/notifications/notification-prefs"

export const dynamic = "force-dynamic"

type Job = Awaited<ReturnType<typeof listCleanerDayJobs>>[number]

function progress(job: Job) {
  const items = job.checklistItems
  const done = items.filter((i) => i.isComplete).length
  return { done, total: items.length }
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  IN_PROGRESS: { label: "In progress", cls: "bg-amber-100 text-amber-800" },
  COMPLETED: { label: "Done", cls: "bg-emerald-100 text-emerald-800" },
  SCHEDULED: { label: "Scheduled", cls: "bg-slate-100 text-slate-600" },
  ASSIGNED: { label: "Upcoming", cls: "bg-brand-100 text-brand-800" },
}

function JobCard({ job, tz }: { job: Job; tz: string }) {
  const jtz = job.serviceLocation.timezone ?? tz
  const p = progress(job)
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0
  const addr = [job.serviceLocation.addressLine1, job.serviceLocation.city, job.serviceLocation.state].filter(Boolean).join(", ")
  const st = STATUS_META[job.status] ?? STATUS_META.SCHEDULED
  return (
    <Link href={`/job/${job.id}`} className="group block rounded-2xl border border-slate-200 bg-surface p-3.5 shadow-sm transition active:bg-slate-50">
      <div className="flex items-start gap-3">
        <div className="w-14 shrink-0 text-center">
          <div className="text-[15px] font-bold tabular-nums text-slate-900">{formatTimeInZone(job.scheduledStart, jtz).replace(/\s?(AM|PM)/i, "")}</div>
          <div className="text-[10px] font-medium uppercase text-slate-400">{/(AM|PM)/i.exec(formatTimeInZone(job.scheduledStart, jtz))?.[0] ?? ""}</div>
        </div>
        <div className="min-w-0 flex-1 border-l border-slate-100 pl-3">
          <div className="flex items-start justify-between gap-2">
            <div className="truncate text-[15px] font-semibold text-slate-900">{job.serviceLocation.customer.name}</div>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${st.cls}`}>{st.label}</span>
          </div>
          <div className="truncate text-[13px] text-slate-500">{job.serviceLocation.name}</div>
          {addr ? <div className="truncate text-[12px] text-slate-400">{addr}</div> : null}
          {p.total > 0 ? (
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><i className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} /></div>
              <span className="text-[11px] font-medium tabular-nums text-slate-500">{p.done}/{p.total}</span>
            </div>
          ) : null}
        </div>
      </div>
    </Link>
  )
}

export default async function TodayPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  const orgId = session.organizationId
  const tz = await getOrgTimezone(orgId)
  const now = DateTime.now().setZone(tz)
  const dayStart = now.startOf("day").toJSDate()
  const dayEnd = now.endOf("day").toJSDate()

  const [jobs, canCoverage, hasNotifications, prefs, hasSops, hasPerformance] = await Promise.all([
    listCleanerDayJobs(orgId, session.userId, dayStart, dayEnd),
    orgHasCapability(orgId, "workforce.coverage"),
    orgHasCapability(orgId, "workforce.notifications"),
    getUserPrefs(orgId, session.userId),
    orgHasCapability(orgId, "operations.sopLibrary"),
    orgHasCapability(orgId, "workforce.performanceAnalytics"),
  ])
  const outstandingSops = hasSops ? (await outstandingAcks(orgId, session.userId, session.role)).length : 0
  const cleanerPrefs = prefs.filter((p) => p.roles === "all") // staff-wide events only for cleaners
  const inProgress = jobs.filter((j) => j.status === "IN_PROGRESS")
  const completed = jobs.filter((j) => j.status === "COMPLETED")
  const upcoming = jobs.filter((j) => j.status === "SCHEDULED" || j.status === "ASSIGNED")

  const Section = ({ title, list }: { title: string; list: Job[] }) =>
    list.length ? (
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {list.map((j) => (
            <JobCard key={j.id} job={j} tz={tz} />
          ))}
        </div>
      </section>
    ) : null

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight text-slate-900">
          {now.hour < 12 ? "Good morning" : now.hour < 17 ? "Good afternoon" : "Good evening"}, {session.name.split(" ")[0]}
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          {now.toFormat("cccc, LLLL d")} · {jobs.length === 0 ? "no jobs scheduled" : `${jobs.length} ${jobs.length === 1 ? "job" : "jobs"} today`}
        </p>
      </div>

      {hasSops ? (
        <Link href="/my-sops" className="flex items-center justify-between rounded-2xl border border-slate-200 bg-surface px-4 py-3 active:bg-slate-50">
          <span className="text-sm font-semibold text-slate-800">Procedures &amp; safety</span>
          {outstandingSops > 0
            ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">{outstandingSops} to acknowledge</span>
            : <span className="text-xs text-slate-400">Search &amp; read →</span>}
        </Link>
      ) : null}

      {hasPerformance ? (
        <Link href="/my-work" className="flex items-center justify-between rounded-2xl border border-slate-200 bg-surface px-4 py-3 active:bg-slate-50">
          <span className="text-sm font-semibold text-slate-800">My work history</span>
          <span className="text-xs text-slate-400">Completion &amp; quality →</span>
        </Link>
      ) : null}

      {jobs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-surface p-8 text-center">
          <p className="text-sm font-medium text-slate-700">No jobs assigned today</p>
          <p className="mt-1 text-sm text-slate-500">Check back later or contact your supervisor.</p>
        </div>
      ) : (
        <>
          <Section title="In progress" list={inProgress} />
          <Section title="Upcoming" list={upcoming} />
          <Section title="Completed today" list={completed} />
        </>
      )}

      {canCoverage ? <TimeOffRequest /> : null}

      {hasNotifications ? (
        <details className="rounded-2xl border border-slate-200 bg-surface p-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">Notification preferences</summary>
          <div className="mt-3">
            <NotificationPrefs initial={cleanerPrefs} smsAvailable={isSmsConfigured()} />
          </div>
        </details>
      ) : null}
    </div>
  )
}
