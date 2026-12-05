import { Wordmark } from "@/components/brand/wordmark"
import { BRAND } from "@/lib/brand"

// Shared shell for every auth page (login / register / signup / forgot / reset /
// verify). A brand panel on the left (desktop only) beside the page's own form
// card, so the individual pages need no changes. On mobile the brand panel is
// hidden and the form fills the screen exactly as before.
const FEATURES = [
  "Live operations dashboard & exception alerts",
  "Native mobile app for field crews",
  "Inspections, invoicing & reporting built in",
]

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <aside className="relative hidden w-[44%] max-w-xl shrink-0 flex-col justify-between overflow-hidden bg-gradient-to-br from-brand-700 via-brand-800 to-brand-900 p-12 text-white lg:flex">
        <div className="relative z-10">
          <Wordmark tone="onDark" size={34} />
        </div>
        <div className="relative z-10 max-w-md">
          <h1 className="text-[32px] font-bold leading-[1.1] tracking-tight">Field service management, done right.</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-white/80">
            Scheduling, dispatch, quality and billing — one system for your whole cleaning operation.
          </p>
          <ul className="mt-9 space-y-3.5 text-[15px] text-white/90">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-3">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/15 text-[11px] font-bold">✓</span>
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative z-10 text-xs text-white/60">{BRAND.tagline}</p>
        {/* Soft decorative light — purely ornamental. */}
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-black/10 blur-3xl" />
      </aside>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
