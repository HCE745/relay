"use client"

import { useMemo, useState } from "react"
import { PeekLink } from "@/components/peek/peek"
import { Card, StatusPill } from "@/components/ui/controls"

export type CustomerVM = {
  id: string
  name: string
  contact: string | null
  sites: number
  contacts: number
  isActive: boolean
}

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?"

export function CustomersWorkspace({ customers }: { customers: CustomerVM[] }) {
  const [q, setQ] = useState("")
  const [active, setActive] = useState<"all" | "active" | "inactive">("all")

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return customers.filter((c) => {
      if (active === "active" && !c.isActive) return false
      if (active === "inactive" && c.isActive) return false
      if (needle && !(`${c.name} ${c.contact ?? ""}`.toLowerCase().includes(needle))) return false
      return true
    })
  }, [customers, q, active])

  const totalSites = customers.reduce((s, c) => s + c.sites, 0)
  const sel = "rounded-xl border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-700 shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">⌕</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search customers…" className={`${sel} w-full pl-8`} />
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
          {([["all", "All"], ["active", "Active"], ["inactive", "Inactive"]] as const).map(([k, label]) => (
            <button key={k} onClick={() => setActive(k)} className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${active === k ? "bg-surface text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>{label}</button>
          ))}
        </div>
        <span className="ml-auto text-sm text-slate-400">{shown.length} customer{shown.length === 1 ? "" : "s"} · {totalSites} site{totalSites === 1 ? "" : "s"}</span>
      </div>

      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-surface p-10 text-center text-sm text-slate-500">No customers match your search.</div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => (
            <PeekLink key={c.id} type="customer" id={c.id} href={`/customers/${c.id}`} className="group">
              <Card className="flex h-full flex-col p-5 transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-100 text-sm font-bold text-brand-800">{initials(c.name)}</span>
                    <div className="min-w-0">
                      <div className="line-clamp-2 font-semibold leading-tight text-slate-900 group-hover:text-brand">{c.name}</div>
                      <div className="mt-0.5 truncate text-xs text-slate-500">{c.contact || "No primary contact"}</div>
                    </div>
                  </div>
                  <StatusPill active={c.isActive} />
                </div>
                <div className="mt-auto flex items-center gap-2 pt-4">
                  <span className="rounded-lg bg-slate-50 px-2.5 py-1 text-xs text-slate-600"><span className="font-semibold text-slate-900">{c.sites}</span> {c.sites === 1 ? "site" : "sites"}</span>
                  <span className="rounded-lg bg-slate-50 px-2.5 py-1 text-xs text-slate-600"><span className="font-semibold text-slate-900">{c.contacts}</span> {c.contacts === 1 ? "contact" : "contacts"}</span>
                </div>
              </Card>
            </PeekLink>
          ))}
        </div>
      )}
    </div>
  )
}
