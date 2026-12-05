import Link from "next/link"
import { redirect } from "next/navigation"
import { DateTime } from "luxon"
import { getSession } from "@/lib/session"
import { canManageAccounts, canAccessAdminRoute } from "@/lib/rbac"
import { orgHasCapability } from "@/lib/page-guards"
import { getOrgTimezone } from "@/lib/data/org"
import { getDashboardMetrics, getOperations } from "@/lib/data/dashboard"
import { OperationsView } from "@/components/dashboard/operations-view"
import { countLowStock } from "@/lib/data/supplies"
import { countOverdue } from "@/lib/data/invoices"
import { countExpiring } from "@/lib/data/contracts"
import { getContractExpiryLeadDays } from "@/lib/data/org"
import { countApproachingOvertime } from "@/lib/data/labor"
import { countPendingServiceRequests } from "@/lib/data/service-requests"
import { countUncoveredShifts } from "@/lib/data/coverage"
import { countCredentialAlerts } from "@/lib/data/credentials"
import { getComplianceConfig } from "@/lib/data/compliance"
import { getSetupProgress } from "@/lib/data/setup"
import { isSetupGuideDismissed } from "@/lib/setup-actions"
import { EngravedDivider } from "@/components/theme/ornament"
import { Card } from "@/components/ui/controls"
import { SetupChecklist } from "@/components/dashboard/setup-checklist"
import { QuickActions, type QuickAction } from "@/components/dashboard/quick-actions"

export const dynamic = "force-dynamic"

type Tile = { label: string; value: number; href: string; alert: boolean }

// Today's throughput, rendered as an inline stat group in the page header (a BI
// "pulse" strip) rather than as a row of equal cards.
function PulseStat({ t, tone }: { t: Tile; tone: "neutral" | "live" | "done" }) {
  const dot = tone === "live" ? "bg-amber-400" : tone === "done" ? "bg-emerald-500" : "bg-slate-300"
  return (
    <Link href={t.href} className="group flex-1 px-4 py-2.5 transition first:pl-5 last:pr-5 hover:bg-slate-50">
      <div className="flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t.label}</span>
      </div>
      <div className="mt-0.5 text-2xl font-semibold tabular-nums text-slate-900 group-hover:text-brand">{t.value}</div>
    </Link>
  )
}

// One KPI in the business-health ledger. Dense list rows (label left, figure
// right) with a severity accent on non-zero alerts — not a grid of equal cards.
function LedgerRow({ t }: { t: Tile }) {
  const alerting = t.alert && t.value > 0
  return (
    <Link
      href={t.href}
      className={`flex items-center justify-between gap-3 rounded-lg border-l-2 py-2 pl-3 pr-2 transition hover:bg-slate-50 ${
        alerting ? "border-orange-400 bg-orange-50/40" : "border-transparent"
      }`}
    >
      <span className="truncate text-sm text-slate-600">{t.label}</span>
      <span className={`shrink-0 text-base font-semibold tabular-nums ${alerting ? "text-orange-600" : t.value > 0 ? "text-slate-900" : "text-slate-300"}`}>
        {t.value}
      </span>
    </Link>
  )
}

export default async function DashboardPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  const orgId = session.organizationId
  const tz = await getOrgTimezone(orgId)
  const [m, ops] = await Promise.all([getDashboardMetrics(orgId, tz), getOperations(orgId, tz)])

  // Setup guide: only for users who can act on it, only until complete/dismissed.
  const canSetup = canManageAccounts(session.role)
  const [progress, dismissed] = canSetup
    ? await Promise.all([getSetupProgress(orgId), isSetupGuideDismissed()])
    : [null, true]
  const showSetup = canSetup && progress != null && !progress.allComplete && !dismissed

  const needsAttention: Tile[] = [
    { label: "Unassigned", value: m.unassigned, href: "/jobs?f=unassigned-today", alert: true },
    { label: "Understaffed", value: m.understaffed, href: "/jobs?f=understaffed-today", alert: true },
    { label: "Awaiting inspection", value: m.awaitingInspection, href: "/jobs?f=awaiting-inspection", alert: true },
    { label: "Failed inspections", value: m.failedInspections, href: "/inspections?outcome=FAIL", alert: true },
    { label: "Open problems", value: m.openIssues, href: "/issues?status=OPEN", alert: true },
    { label: "Time to approve", value: m.pendingApproval, href: "/time?status=pending", alert: true },
  ]

  // Manager-only, capability-gated indicators.
  if (canManageAccounts(session.role)) {
    if (await orgHasCapability(orgId, "billing.invoicing")) {
      needsAttention.push({ label: "Overdue invoices", value: await countOverdue(orgId), href: "/billing/invoices?overdue=1", alert: true })
    }
    if (await orgHasCapability(orgId, "supplies.inventory")) {
      needsAttention.push({ label: "Low stock", value: await countLowStock(orgId), href: "/supplies?filter=low", alert: true })
    }
    if (await orgHasCapability(orgId, "crm.contracts")) {
      const leadDays = await getContractExpiryLeadDays(orgId)
      needsAttention.push({ label: "Contracts expiring", value: await countExpiring(orgId, leadDays), href: "/contracts?filter=expiring", alert: true })
    }
    if (await orgHasCapability(orgId, "workforce.coverage")) {
      needsAttention.push({ label: "Uncovered shifts (48h)", value: await countUncoveredShifts(orgId, { hoursAhead: 48 }), href: "/coverage", alert: true })
    }
    if (await orgHasCapability(orgId, "workforce.timeTracking")) {
      const approaching = await countApproachingOvertime(orgId)
      if (approaching > 0) needsAttention.push({ label: "Approaching overtime", value: approaching, href: "/time", alert: true })
    }
    const pendingRequests = await countPendingServiceRequests(orgId)
    if (pendingRequests > 0) needsAttention.push({ label: "Service requests", value: pendingRequests, href: "/service-requests", alert: true })
    if (await orgHasCapability(orgId, "workforce.compliance")) {
      const cfg = await getComplianceConfig(orgId)
      needsAttention.push({ label: "Credential alerts", value: await countCredentialAlerts(orgId, cfg.leadDays), href: "/compliance", alert: true })
    }
  }
  const overview: Tile[] = [
    { label: "Scheduled today", value: m.scheduledToday, href: "/jobs?f=scheduled-today", alert: false },
    { label: "In progress", value: m.inProgress, href: "/jobs?f=in-progress", alert: false },
    { label: "Completed today", value: m.completedToday, href: "/jobs?f=completed-today", alert: false },
  ]

  const attentionCount = needsAttention.filter((t) => t.value > 0).length

  // Operational shortcuts — each shown only when the role can reach the route AND
  // the plan includes the capability. Reuses the same RBAC/capability checks as
  // the sidebar, so nothing here points somewhere the user can't go.
  const role = session.role
  const actionDefs: { action: QuickAction; routeKey: string; cap?: string }[] = [
    { action: { key: "schedule", label: "Schedule", href: "/schedule", icon: "schedule" }, routeKey: "schedule", cap: "core.scheduling" },
    { action: { key: "inspection", label: "Record inspection", href: "/inspections", icon: "inspection" }, routeKey: "inspections", cap: "quality.inspections" },
    { action: { key: "time", label: "Approve time", href: "/time?status=pending", icon: "time" }, routeKey: "time", cap: "workforce.timeTracking" },
    { action: { key: "estimate", label: "New estimate", href: "/estimates/new", icon: "estimate" }, routeKey: "estimates", cap: "crm.estimates" },
    { action: { key: "invoice", label: "Invoices", href: "/billing/invoices", icon: "invoice" }, routeKey: "invoices", cap: "billing.invoicing" },
    { action: { key: "customer", label: "Add customer", href: "/customers", icon: "customer" }, routeKey: "customers", cap: "core.customers" },
  ]
  const quickActions: QuickAction[] = (
    await Promise.all(
      actionDefs.map(async (d) =>
        canAccessAdminRoute(role, d.routeKey) && (!d.cap || (await orgHasCapability(orgId, d.cap))) ? d.action : null,
      ),
    )
  ).filter((a): a is QuickAction => a !== null)

  const now = DateTime.now().setZone(tz)
  const greeting = now.hour < 12 ? "Good morning" : now.hour < 17 ? "Good afternoon" : "Good evening"
  const firstName = session.name.split(" ")[0]
  const roleLabel = session.role === "SUPERVISOR" ? "Supervisor" : canManageAccounts(session.role) ? "Owner" : "Manager"
  // Sort the ledger so active alerts surface first, then remaining figures, then
  // anything resting at zero — a prioritized board, not an arbitrary card grid.
  const ledger = [...needsAttention].sort((a, b) => Number(b.value > 0) - Number(a.value > 0) || b.value - a.value)
  const pulseTone = (label: string): "neutral" | "live" | "done" =>
    label === "In progress" ? "live" : label === "Completed today" ? "done" : "neutral"

  return (
    <div className="space-y-6">
      {/* Command header: greeting + today's throughput as an inline pulse strip. */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight text-slate-900">
            {greeting}, {firstName}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {roleLabel} · {now.toFormat("cccc, LLLL d")}
            {attentionCount > 0 ? <> · <span className="font-medium text-orange-600">{attentionCount} need{attentionCount === 1 ? "s" : ""} attention</span></> : <> · <span className="text-emerald-600">all clear</span></>}
          </p>
        </div>
        <div className="flex items-stretch divide-x divide-slate-200 self-start overflow-hidden rounded-xl border border-slate-200 bg-surface shadow-sm lg:self-auto">
          {overview.map((t) => (
            <PulseStat key={t.label} t={t} tone={pulseTone(t.label)} />
          ))}
        </div>
      </header>

      <QuickActions actions={quickActions} />

      {showSetup ? <SetupChecklist progress={progress} /> : null}

      {/* Primary: the live operations screen (week strip + today timeline + exceptions). */}
      <OperationsView ops={ops} tz={tz} />

      {/* Engraved section divider (Victorian theme only; hidden otherwise). */}
      <EngravedDivider />

      {/* Business health: a dense KPI ledger spanning operations, workforce and
          finance — prioritized rows, not equal rectangular cards. */}
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-700">Business health</h2>
          {attentionCount > 0 ? (
            <span className="inline-flex items-center rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-700">{attentionCount} to review</span>
          ) : (
            <span className="text-xs font-medium text-emerald-600">Nothing flagged</span>
          )}
        </div>
        <Card className="p-2 sm:p-3">
          <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
            {ledger.map((t) => (
              <LedgerRow key={t.label} t={t} />
            ))}
          </div>
        </Card>
      </section>
    </div>
  )
}
