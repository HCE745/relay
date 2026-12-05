import Link from "next/link"
import { redirect } from "next/navigation"
import { DateTime } from "luxon"
import { getSession } from "@/lib/session"
import { canViewSchedule, canManageAccounts } from "@/lib/rbac"
import { getSupervisorDashboard, getAssignmentOverview } from "@/lib/data/supervisor"
import { getOrgTimezone } from "@/lib/data/org"
import { PageHeader } from "@/components/ui/placeholder"
import { Card, StatusBadge, LinkButton, type BadgeTone } from "@/components/ui/controls"
import { UsersIcon } from "@/components/ui/icons"
import { SupervisorSelect } from "@/components/supervisor/supervisor-select"

export const dynamic = "force-dynamic"

const sev: Record<string, BadgeTone> = { CRITICAL: "danger", HIGH: "danger", MEDIUM: "warning", LOW: "neutral" }
const titleize = (s: string) => s.replaceAll("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())

export default async function MyTeamPage() {
  const session = await getSession()
  if (!session) redirect("/login")
  if (!canViewSchedule(session.role)) redirect("/dashboard")

  // Owners / admins / managers manage assignments across the whole org; a
  // supervisor sees their own scoped operational workspace. This split is what
  // keeps owners/managers from hitting the supervisor "no scope" empty state.
  if (canManageAccounts(session.role)) return <ManagerAssignments orgId={session.organizationId} />
  return <SupervisorWorkspace orgId={session.organizationId} userId={session.userId} />
}

// ── Owner / Admin / Manager: centralized assignment management ───────────────
async function ManagerAssignments({ orgId }: { orgId: string }) {
  const o = await getAssignmentOverview(orgId)
  const supervisors = o.supervisors.map((s) => ({ id: s.id, name: s.name, role: s.role }))
  const nameOf = (id: string | null) => (id ? o.supervisors.find((s) => s.id === id)?.name ?? "—" : null)

  return (
    <div className="space-y-6">
      <PageHeader title="Team & assignments" subtitle="Assign supervisors to sites and crew — the whole org in one place" icon={<UsersIcon />} />

      {/* Supervisor coverage */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-700">Supervisor coverage</h2>
          {o.unassignedSites + o.unassignedCrew > 0 ? (
            <span className="inline-flex items-center rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-semibold text-orange-700">
              {o.unassignedSites} site{o.unassignedSites === 1 ? "" : "s"} · {o.unassignedCrew} crew unassigned
            </span>
          ) : (
            <span className="text-xs font-medium text-emerald-600">Everyone covered</span>
          )}
        </div>
        {o.supervisors.length === 0 ? (
          <Card className="p-5 text-sm text-slate-600">
            No supervisors yet. Promote a team member to Supervisor from their profile, then assign them sites and crew here.
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {o.supervisors.map((s) => (
              <div key={s.id} className="rounded-2xl border border-slate-200 bg-surface p-4 shadow-sm">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 text-[12px] font-bold text-brand-800">
                    {s.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-900">{s.name}</div>
                    <div className="text-[11px] uppercase tracking-wide text-slate-400">{titleize(s.role)}</div>
                  </div>
                </div>
                <div className="mt-3 flex gap-2">
                  <span className="flex-1 rounded-lg bg-slate-50 px-3 py-2 text-center"><span className="block text-lg font-semibold tabular-nums text-slate-900">{s.sites}</span><span className="text-[11px] text-slate-400">Sites</span></span>
                  <span className="flex-1 rounded-lg bg-slate-50 px-3 py-2 text-center"><span className="block text-lg font-semibold tabular-nums text-slate-900">{s.crew}</span><span className="text-[11px] text-slate-400">Crew</span></span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Sites → supervisor */}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-700">Sites</h2>
        <Card className="divide-y divide-slate-100 p-0">
          {o.sites.length === 0 ? (
            <p className="p-5 text-sm text-slate-400">No active sites.</p>
          ) : o.sites.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <Link href={`/customers/${s.customer.id}/sites/${s.id}`} className="text-sm font-medium text-slate-900 hover:text-brand">{s.name}</Link>
                <span className="ml-1.5 text-sm text-slate-400">· {s.customer.name}</span>
                {!s.supervisorId ? <span className="ml-2 inline-flex items-center rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-700">Unassigned</span> : null}
              </div>
              <SupervisorSelect endpoint={`/api/sites/${s.id}/supervisor`} current={s.supervisorId} supervisors={supervisors} />
            </div>
          ))}
        </Card>
      </section>

      {/* Crew → supervisor */}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-700">Crew</h2>
        <Card className="divide-y divide-slate-100 p-0">
          {o.staff.length === 0 ? (
            <p className="p-5 text-sm text-slate-400">No crew yet.</p>
          ) : o.staff.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <Link href={`/team/${u.id}`} className="text-sm font-medium text-slate-900 hover:text-brand">{u.name}</Link>
                <span className="ml-1.5 text-xs text-slate-400">{titleize(u.role)}</span>
                {u.supervisorId ? <span className="ml-2 text-xs text-slate-400">· reports to {nameOf(u.supervisorId)}</span> : <span className="ml-2 inline-flex items-center rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-700">Unassigned</span>}
              </div>
              <SupervisorSelect endpoint={`/api/team/${u.id}/supervisor`} current={u.supervisorId} supervisors={supervisors} label="Reports to" />
            </div>
          ))}
        </Card>
      </section>
    </div>
  )
}

// ── Supervisor: own scoped operational workspace ─────────────────────────────
async function SupervisorWorkspace({ orgId, userId }: { orgId: string; userId: string }) {
  const [d, tz] = await Promise.all([
    getSupervisorDashboard(orgId, userId),
    getOrgTimezone(orgId),
  ])

  if (d.empty) {
    return (
      <div className="space-y-6">
        <PageHeader title="My team" subtitle="Your assigned locations, crew and open work" icon={<UsersIcon />} />
        <Card className="p-8 text-center">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700"><UsersIcon /></div>
          <h2 className="text-base font-semibold text-slate-900">No sites or crew assigned to you yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            Ask a manager to assign you to sites (from each site page) and to crew members (from their profile). Once assigned, this page shows those sites&apos; jobs, inspections, issues, corrective work and supply requests.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <LinkButton href="/schedule">View the schedule</LinkButton>
            <LinkButton href="/jobs" variant="secondary">Browse jobs</LinkButton>
            <LinkButton href="/inspections" variant="secondary">Inspections</LinkButton>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader title="My team" subtitle="Your assigned locations, crew and open work" icon={<UsersIcon />} />

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Locations" value={d.sites.length} />
        <Stat label="Crew" value={d.crew.length} />
        <Stat label="Open issues" value={d.openIssues.length} tone={d.openIssues.length ? "warn" : undefined} />
        <Stat label="Corrective work" value={d.corrective.length} tone={d.corrective.length ? "warn" : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Assigned locations</h2>
          {d.sites.length === 0 ? <Empty t="No sites assigned." /> : (
            <ul className="divide-y divide-slate-100">{d.sites.map((s) => (
              <li key={s.id} className="py-2 text-sm"><Link href={`/customers/${s.customer.id}/sites/${s.id}`} className="font-medium text-slate-900 hover:text-brand">{s.name}</Link> <span className="text-slate-500">· {s.customer.name}</span></li>
            ))}</ul>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Crew</h2>
          {d.crew.length === 0 ? <Empty t="No crew assigned." /> : (
            <ul className="divide-y divide-slate-100">{d.crew.map((u) => (
              <li key={u.id} className="flex items-center justify-between py-2 text-sm"><Link href={`/team/${u.id}`} className="font-medium text-slate-900 hover:text-brand">{u.name}</Link><span className="text-xs text-slate-400">{titleize(u.role)}</span></li>
            ))}</ul>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Upcoming jobs (7 days)</h2>
          {d.upcomingJobs.length === 0 ? <Empty t="Nothing scheduled." /> : (
            <ul className="divide-y divide-slate-100">{d.upcomingJobs.map((j) => (
              <li key={j.id} className="py-2 text-sm"><Link href={`/jobs/${j.id}`} className="flex items-center justify-between gap-2 hover:text-brand"><span className="min-w-0 truncate"><span className="font-medium text-slate-900">{j.serviceLocation.customer.name}</span> <span className="text-slate-500">· {j.serviceLocation.name}</span></span><span className="shrink-0 text-xs text-slate-400">{DateTime.fromJSDate(j.scheduledStart, { zone: j.serviceLocation.timezone ?? tz }).toFormat("LLL d, h:mm a")}</span></Link>{j.assignments.length ? <div className="text-xs text-slate-400">{j.assignments.map((a) => a.user.name).join(", ")}</div> : <div className="text-xs text-amber-600">Unassigned</div>}</li>
            ))}</ul>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Open issues</h2>
          {d.openIssues.length === 0 ? <Empty t="No open issues." /> : (
            <ul className="divide-y divide-slate-100">{d.openIssues.map((i) => (
              <li key={i.id} className="py-2 text-sm"><Link href={`/issues/${i.id}`} className="flex items-center justify-between gap-2 hover:text-brand"><span className="min-w-0 truncate text-slate-800">{(i.title ?? i.description).slice(0, 44)} <span className="text-slate-400">· {i.serviceLocation?.name}</span></span><StatusBadge tone={sev[i.severity] ?? "neutral"}>{titleize(i.severity)}</StatusBadge></Link></li>
            ))}</ul>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Inspections</h2>
          {d.inspections.length === 0 ? <Empty t="No inspections." /> : (
            <ul className="divide-y divide-slate-100">{d.inspections.map((ins) => (
              <li key={ins.id} className="py-2 text-sm"><Link href={`/inspections/${ins.id}`} className="flex items-center justify-between gap-2 hover:text-brand"><span className="truncate text-slate-800">{ins.templateName} · {ins.serviceLocation.name}</span><span className={ins.outcome === "PASS" ? "text-emerald-600" : ins.outcome === "FAIL" ? "text-red-600" : "text-slate-400"}>{ins.outcome ? `${ins.outcome} ${ins.score ?? ""}` : titleize(ins.status)}</span></Link></li>
            ))}</ul>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Supply requests</h2>
          {d.supplyRequests.length === 0 ? <Empty t="No open requests." /> : (
            <ul className="divide-y divide-slate-100">{d.supplyRequests.map((r) => (
              <li key={r.id} className="py-2 text-sm text-slate-700">{r.supply?.name ?? "General"}{r.quantity ? ` · ${Number(r.quantity)}` : ""} <span className="text-xs text-slate-400">by {r.requestedBy.name} · {r.status.toLowerCase()}</span></li>
            ))}</ul>
          )}
        </Card>
      </div>
    </div>
  )
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "warn" }) {
  return <Card className="p-4"><div className="text-xs text-slate-400">{label}</div><div className={`mt-1 text-2xl font-semibold ${tone === "warn" ? "text-amber-700" : "text-slate-900"}`}>{value}</div></Card>
}
const Empty = ({ t }: { t: string }) => <p className="text-sm text-slate-400">{t}</p>
