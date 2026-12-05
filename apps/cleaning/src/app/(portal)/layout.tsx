import { Wordmark } from "@/components/brand/wordmark"

export const dynamic = "force-dynamic"

// The customer portal shell — intentionally separate from the staff admin/field
// shells. No staff nav, no capability context; portal pages guard their own
// session. A slim branded top bar gives the portal a product identity without
// pulling in any staff chrome.
export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-surface/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
          <Wordmark size={26} />
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Customer Portal</span>
        </div>
      </header>
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">{children}</div>
    </div>
  )
}
