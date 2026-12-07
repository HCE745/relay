import Link from "next/link"
import { redirect } from "next/navigation"
import { cookies } from "next/headers"
import { getSession } from "@/lib/session"
import { THEME_COOKIE, normalizeTheme, MODE_COOKIE, normalizeMode } from "@/lib/theme"
import { ThemeSwitcher, ModeSwitcher } from "@/components/theme/theme-switcher"
import { canManageOrg, canManageAccounts } from "@/lib/rbac"
import { getOrgSettings } from "@/lib/data/org"
import { getSetupProgress } from "@/lib/data/setup"
import { isSetupGuideDismissed, restoreSetupGuide } from "@/lib/setup-actions"
import { PageHeader } from "@/components/ui/placeholder"
import { CogIcon } from "@/components/ui/icons"
import { Card } from "@/components/ui/controls"
import { OrgTimezoneForm } from "@/components/settings/org-timezone-form"
import { ContractExpiryForm } from "@/components/settings/contract-expiry-form"
import { OvertimeForm } from "@/components/settings/overtime-form"
import { AlertsForm } from "@/components/settings/alerts-form"
import { CorrectiveForm } from "@/components/settings/corrective-form"
import { BurdenForm } from "@/components/settings/burden-form"
import { CommsForm } from "@/components/settings/comms-form"
import { ComplianceForm } from "@/components/settings/compliance-form"
import { WorkVerificationForm } from "@/components/settings/work-verification-form"
import { ChangePasswordForm } from "@/components/settings/change-password-form"
import { orgHasCapability } from "@/lib/page-guards"

export const dynamic = "force-dynamic"

export default async function SettingsPage() {
  const session = await getSession()
  if (!session) redirect("/login")
  const org = await getOrgSettings(session.organizationId)
  const isOrgAdmin = canManageOrg(session.role)
  const showContracts = await orgHasCapability(session.organizationId, "crm.contracts")
  const showCompliance = await orgHasCapability(session.organizationId, "workforce.compliance")
  const showCommission = isOrgAdmin && (await orgHasCapability(session.organizationId, "workforce.commissionPay"))
  const showCorrective = isOrgAdmin && (await orgHasCapability(session.organizationId, "quality.inspections")) && (await orgHasCapability(session.organizationId, "operations.workOrders"))
  const showBurden = isOrgAdmin && (await orgHasCapability(session.organizationId, "workforce.laborCosting"))
  const showWorkVerification = isOrgAdmin && (await orgHasCapability(session.organizationId, "operations.workVerification"))

  const jar = await cookies()
  const theme = normalizeTheme(jar.get(THEME_COOKIE)?.value)
  const mode = normalizeMode(jar.get(MODE_COOKIE)?.value)
  const canSetup = canManageAccounts(session.role)
  const [setup, setupDismissed] = canSetup
    ? await Promise.all([getSetupProgress(session.organizationId), isSetupGuideDismissed()])
    : [null, true]
  const setupVisibleOnDashboard = canSetup && setup != null && !setup.allComplete && !setupDismissed

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Organization & workspace configuration" icon={<CogIcon />} />

      <Card className="p-6">
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-400">Organization</dt>
            <dd className="text-sm font-medium text-slate-900">{org?.name}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-400">Package</dt>
            <dd className="text-sm font-medium text-slate-900">{session.packageTier}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-slate-400">Your role</dt>
            <dd className="text-sm font-medium text-slate-900">{session.role}</dd>
          </div>
        </dl>
      </Card>

      <Card className="p-6">
        <h2 className="mb-1 text-sm font-semibold text-slate-700">Appearance</h2>
        <p className="mb-3 text-sm text-slate-500">Choose a color scheme and light/dark mode for your workspace. Saved to your browser and applied everywhere.</p>
        <div className="mb-5">
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Mode</div>
          <ModeSwitcher current={mode} />
        </div>
        <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Color scheme</div>
        <ThemeSwitcher current={theme} variant="settings" />
      </Card>

      <Card className="p-6">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Your password</h2>
        <ChangePasswordForm />
      </Card>

      <Card className="p-6">
        <h2 className="mb-1 text-sm font-semibold text-slate-700">Notifications</h2>
        <p className="mb-3 text-sm text-slate-500">Choose which alerts you get by email or text.</p>
        <Link href="/settings/notifications" className="text-sm font-medium text-brand hover:underline">Manage notification preferences →</Link>
      </Card>

      {isOrgAdmin ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Billing &amp; plan</h2>
          <p className="mb-3 text-sm text-slate-500">View your subscription, start a trial upgrade, or manage your payment method.</p>
          <Link href="/settings/billing" className="text-sm font-medium text-brand hover:underline">Manage billing &amp; plan →</Link>
        </Card>
      ) : null}

      {isOrgAdmin ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Customer payments</h2>
          <p className="mb-3 text-sm text-slate-500">Accept online card &amp; bank payments from <em>your</em> customers on their invoices. Payouts go to your own connected Stripe account.</p>
          <Link href="/settings/payments" className="text-sm font-medium text-brand hover:underline">Set up customer payments →</Link>
        </Card>
      ) : null}

      {canSetup && setup ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Setup guide</h2>
          <p className="text-sm text-slate-600">
            {setup.allComplete
              ? "You've completed all setup steps."
              : setupVisibleOnDashboard
                ? `The setup guide is on your dashboard. ${setup.completed} of ${setup.total} steps done.`
                : `The setup guide is hidden. ${setup.completed} of ${setup.total} steps done.`}
          </p>
          {!setupVisibleOnDashboard ? (
            <form action={restoreSetupGuide} className="mt-3">
              <button
                type="submit"
                className="rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Show setup guide on dashboard
              </button>
            </form>
          ) : null}
        </Card>
      ) : null}

      <Card className="p-6">
        <h2 className="mb-1 text-sm font-semibold text-slate-700">Scheduling timezone</h2>
        {isOrgAdmin ? (
          <div className="mt-3">
            <OrgTimezoneForm current={org?.timezone ?? "America/New_York"} />
          </div>
        ) : (
          <p className="mt-2 text-sm text-slate-600">
            Current timezone: <span className="font-medium">{org?.timezone}</span>. Only owners and admins can change it.
          </p>
        )}
      </Card>

      {isOrgAdmin ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Overtime rules</h2>
          <div className="mt-3">
            <OvertimeForm weekly={org?.otWeeklyThresholdHours ?? null} daily={org?.otDailyThresholdHours ?? null} multiplier={org ? Number(org.otMultiplier).toString() : "1.5"} />
          </div>
        </Card>
      ) : null}

      {showWorkVerification ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Task verification &amp; accountability</h2>
          <p className="mb-3 text-sm text-slate-500">Control whether completed work must be independently verified, and who may verify it.</p>
          <WorkVerificationForm
            verificationRequired={org?.verificationRequired ?? false}
            peerVerificationEnabled={org?.peerVerificationEnabled ?? false}
          />
        </Card>
      ) : null}

      {showCommission ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Commission &amp; crew-based pay</h2>
          <p className="text-sm text-slate-600">Pay a percentage of job revenue or a flat amount, varying by crew size.</p>
          <Link href="/pay-rules" className="mt-2 inline-block text-sm font-medium text-brand hover:underline">Manage pay rules →</Link>
        </Card>
      ) : null}

      {isOrgAdmin ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Customer communications</h2>
          <div className="mt-3">
            <CommsForm visitReminderLeadHours={org?.visitReminderLeadHours ?? 24} paymentRemindersEnabled={org?.paymentRemindersEnabled ?? true} />
          </div>
        </Card>
      ) : null}

      {isOrgAdmin ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Exception alerts</h2>
          <div className="mt-3">
            <AlertsForm uncoveredLeadHours={org?.uncoveredAlertLeadHours ?? 24} missedGraceMin={org?.missedClockInGraceMin ?? 30} issueEscalationEnabled={org?.issueEscalationEnabled ?? true} />
          </div>
        </Card>
      ) : null}

      {showCorrective ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Corrective work orders</h2>
          <p className="mb-3 text-sm text-slate-500">Turn failed inspections into tracked rework automatically.</p>
          <CorrectiveForm
            enabled={org?.autoCorrectiveWorkOrders ?? false}
            criticalOnly={org?.correctiveOnCriticalOnly ?? false}
            dueStandard={org?.correctiveDueDaysStandard ?? 3}
            dueCritical={org?.correctiveDueDaysCritical ?? 1}
          />
        </Card>
      ) : null}

      {showBurden ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Labor burden</h2>
          <p className="mb-3 text-sm text-slate-500">Load employer taxes, insurance and workers comp onto labor cost in profitability.</p>
          <BurdenForm currentPct={org ? Math.round(Number(org.laborBurdenPct) * 10000) / 100 : 0} />
        </Card>
      ) : null}

      {showContracts ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Contract expiry warning</h2>
          {isOrgAdmin ? (
            <div className="mt-3">
              <ContractExpiryForm current={org?.contractExpiryLeadDays ?? 60} />
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-600">
              Warning lead time: <span className="font-medium">{org?.contractExpiryLeadDays ?? 60} days</span>. Only owners and admins can change it.
            </p>
          )}
        </Card>
      ) : null}

      {showCompliance ? (
        <Card className="p-6">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Compliance</h2>
          {isOrgAdmin ? (
            <div className="mt-3">
              <ComplianceForm currentLeadDays={org?.credentialExpiryLeadDays ?? 30} currentBlock={org?.blockAssignmentOnExpiredCredential ?? false} />
            </div>
          ) : (
            <p className="mt-2 text-sm text-slate-600">Credential warning lead time: <span className="font-medium">{org?.credentialExpiryLeadDays ?? 30} days</span>. Only owners and admins can change compliance settings.</p>
          )}
        </Card>
      ) : null}
    </div>
  )
}
