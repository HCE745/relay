"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Button, Card, StatusBadge } from "@/components/ui/controls"
import { apiSend } from "@/lib/client"

type Status = {
  configured: boolean
  status: "not_started" | "onboarding" | "pending" | "active"
  accountId: string | null
  chargesEnabled: boolean
  detailsSubmitted: boolean
}

export function PaymentsClient({ status }: { status: Status }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [synced, setSynced] = useState(false)

  // On return from Stripe-hosted onboarding, pull the fresh status and clean the URL.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search)
    if ((sp.get("connect") === "return" || sp.get("connect") === "refresh") && !synced) {
      setSynced(true)
      apiSend("/api/billing/connect/refresh", "POST").finally(() => {
        window.history.replaceState(null, "", window.location.pathname)
        router.refresh()
      })
    }
  }, [router, synced])

  async function go(path: string, action: string) {
    setBusy(action)
    setError(null)
    const res = await apiSend<{ url?: string; status?: string }>(path, "POST")
    if (!res.ok) { setBusy(null); return setError(res.error) }
    if (res.data?.url) { window.location.href = res.data.url; return } // off to Stripe
    setBusy(null)
    router.refresh()
  }

  if (!status.configured) {
    return (
      <Card className="p-6">
        <div className="flex items-center gap-2">
          <StatusBadge tone="neutral">Not available yet</StatusBadge>
        </div>
        <p className="mt-3 text-sm text-slate-600">
          Online customer payments aren&rsquo;t enabled on this workspace yet. Once CleanWare finishes payment setup,
          you&rsquo;ll be able to connect your own account here and start accepting card &amp; bank payments on invoices.
        </p>
        <p className="mt-2 text-sm text-slate-500">You can still record payments manually on each invoice in the meantime.</p>
      </Card>
    )
  }

  const BADGE: Record<Status["status"], { tone: "neutral" | "warning" | "success" | "info"; label: string }> = {
    not_started: { tone: "neutral", label: "Not set up" },
    onboarding: { tone: "warning", label: "Onboarding incomplete" },
    pending: { tone: "info", label: "Verification in progress" },
    active: { tone: "success", label: "Accepting payments" },
  }
  const badge = BADGE[status.status]

  return (
    <div className="space-y-4">
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Payment account</h2>
            <p className="mt-0.5 text-sm text-slate-500">Powered by Stripe. Payouts settle directly to your connected account.</p>
          </div>
          <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
        </div>

        {status.status === "not_started" ? (
          <div className="mt-4">
            <p className="text-sm text-slate-600">Connect a Stripe account to let your customers pay invoices online. It takes a few minutes and you&rsquo;ll be redirected to Stripe to finish.</p>
            <Button className="mt-4" disabled={busy !== null} onClick={() => go("/api/billing/connect", "start")}>{busy === "start" ? "Starting…" : "Set up payments"}</Button>
          </div>
        ) : null}

        {status.status === "onboarding" ? (
          <div className="mt-4">
            <p className="text-sm text-slate-600">Your onboarding isn&rsquo;t finished yet. Complete the remaining steps on Stripe to start accepting payments.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button disabled={busy !== null} onClick={() => go("/api/billing/connect", "start")}>{busy === "start" ? "Opening…" : "Finish onboarding"}</Button>
              <Button variant="secondary" disabled={busy !== null} onClick={() => go("/api/billing/connect/refresh", "refresh")}>{busy === "refresh" ? "Checking…" : "Refresh status"}</Button>
            </div>
          </div>
        ) : null}

        {status.status === "pending" ? (
          <div className="mt-4">
            <p className="text-sm text-slate-600">Stripe is verifying your details. This usually completes quickly; occasionally Stripe needs more information. You can&rsquo;t accept payments until verification finishes.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button disabled={busy !== null} onClick={() => go("/api/billing/connect/login", "login")}>{busy === "login" ? "Opening…" : "Open Stripe dashboard"}</Button>
              <Button variant="secondary" disabled={busy !== null} onClick={() => go("/api/billing/connect/refresh", "refresh")}>{busy === "refresh" ? "Checking…" : "Refresh status"}</Button>
            </div>
          </div>
        ) : null}

        {status.status === "active" ? (
          <div className="mt-4">
            <p className="text-sm text-emerald-700">You&rsquo;re all set — customers can now pay invoices online, and payouts go to your account.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button disabled={busy !== null} onClick={() => go("/api/billing/connect/login", "login")}>{busy === "login" ? "Opening…" : "Open Stripe dashboard"}</Button>
              <Button variant="secondary" disabled={busy !== null} onClick={() => go("/api/billing/connect/refresh", "refresh")}>{busy === "refresh" ? "Checking…" : "Refresh status"}</Button>
            </div>
          </div>
        ) : null}

        {error ? <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      </Card>

      <Card className="p-5">
        <h3 className="text-sm font-semibold text-slate-700">How it works</h3>
        <ul className="mt-2 space-y-1.5 text-sm text-slate-600">
          <li>· Share an invoice&rsquo;s pay link, or your customer pays from the customer portal.</li>
          <li>· Card &amp; US bank (ACH) payments are supported; funds settle to your connected account.</li>
          <li>· Paid invoices reconcile automatically — no manual entry needed.</li>
          <li>· You can always record cash/check payments manually on any invoice.</li>
        </ul>
      </Card>
    </div>
  )
}
