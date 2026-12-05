import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { experienceForRole } from "@/lib/rbac"
import { orgHasCapability } from "@/lib/page-guards"
import { logout } from "@/lib/auth-actions"
import { FieldTabBar } from "@/components/field/field-tabbar"
import { FieldHelp } from "@/components/field/field-help"
import { DemoRolePicker } from "@/components/demo/demo-role-picker"
import { BRAND } from "@/lib/brand"

export const dynamic = "force-dynamic"

// The field app is a deliberately minimal, touch-first experience for cleaners.
// No ERP sidebar, no management navigation — one column, big targets.
export default async function FieldLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession()
  if (!session) redirect("/login")
  // Management roles never see the field app.
  if (experienceForRole(session.role) !== "field") redirect("/dashboard")

  // Field app ACCESS is an entitlement (workforce.mobileFieldApp), enforced here
  // at the single entry point for every field page — so the capability actually
  // gates access rather than being merely declarative. A cleaner whose org lacks
  // it (e.g. revoked via override, or a tier below Essentials) has nowhere else
  // to land — management pages bounce them — so we render a plain in-shell notice
  // with sign-out instead of redirecting into a loop.
  if (!(await orgHasCapability(session.organizationId, "workforce.mobileFieldApp"))) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 bg-slate-50 px-6 text-center">
        <h1 className="text-lg font-semibold text-slate-900">Field app not enabled</h1>
        <p className="text-sm text-slate-600">
          Your organization’s plan does not include mobile field access. Please contact your
          administrator.
        </p>
        <form action={logout}>
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white"
          >
            Sign out
          </button>
        </form>
      </div>
    )
  }

  return (
    // Mobile-first, but NOT forced to phone width on larger screens — the column
    // widens on tablet/desktop so the field app is a real responsive workspace.
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-slate-50 sm:max-w-2xl lg:max-w-4xl">
      {/* Native-style app bar: a white surface with a single teal accent (the mark),
          not a full teal banner. Per-screen titles live in the pages themselves. */}
      <header className="pt-safe sticky top-0 z-20 border-b border-slate-200 bg-surface/92 backdrop-blur-md">
        <div className="flex items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-brand text-sm font-extrabold text-white shadow-sm">{BRAND.initial}</span>
            <div className="leading-tight">
              <div className="text-[13.5px] font-semibold text-slate-900">{session.name}</div>
              <div className="text-[11px] font-medium text-slate-400">{BRAND.name}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <FieldHelp />
            <form action={logout}>
              <button type="submit" className="rounded-lg border border-slate-200 bg-surface px-2.5 py-1.5 text-xs font-medium text-slate-600 active:bg-slate-50">
                Sign out
              </button>
            </form>
          </div>
        </div>
        {session.isDemo ? (
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 border-t border-slate-100 bg-slate-50/80 px-3 py-1.5">
            <DemoRolePicker current={session.role} tone="onLight" />
          </div>
        ) : null}
      </header>
      <main className="flex-1 px-4 py-4">{children}</main>
      <FieldTabBar />
    </div>
  )
}
