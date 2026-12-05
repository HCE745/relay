"use client"

import { useMemo, useState } from "react"
import { PeekLink } from "@/components/peek/peek"
import { Card } from "@/components/ui/controls"
import { UserRowActions } from "@/components/team/team-dialogs"

export type TeamVM = {
  id: string
  name: string
  email: string
  phone: string | null
  role: string
  isActive: boolean
  employeeCode: string | null
  payType: string | null
  payRate: string | null
  held: number
}

const ROLE_LABEL: Record<string, string> = { OWNER: "Owner", ADMIN: "Admin", MANAGER: "Manager", SUPERVISOR: "Supervisor", CLEANER: "Cleaner", CLIENT: "Client" }
const ROLE_RANK: Record<string, number> = { OWNER: 0, ADMIN: 1, MANAGER: 2, SUPERVISOR: 3, CLEANER: 4, CLIENT: 5 }
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?"

export function TeamWorkspace({ users, roles, showHolds, sessionUserId }: { users: TeamVM[]; roles: string[]; showHolds: boolean; sessionUserId: string }) {
  const [q, setQ] = useState("")
  const [role, setRole] = useState("all")

  const roleOptions = useMemo(() => [...new Set(users.map((u) => u.role))].sort((a, b) => (ROLE_RANK[a] ?? 9) - (ROLE_RANK[b] ?? 9)), [users])
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return users
      .filter((u) => (role === "all" || u.role === role) && (!needle || `${u.name} ${u.email} ${u.employeeCode ?? ""}`.toLowerCase().includes(needle)))
      .sort((a, b) => (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9) || a.name.localeCompare(b.name))
  }, [users, q, role])

  const activeCount = users.filter((u) => u.isActive).length
  const sel = "rounded-xl border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-700 shadow-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">⌕</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or code…" className={`${sel} w-full pl-8`} />
        </div>
        <select value={role} onChange={(e) => setRole(e.target.value)} className={sel} aria-label="Role">
          <option value="all">All roles</option>
          {roleOptions.map((r) => <option key={r} value={r}>{ROLE_LABEL[r] ?? r}</option>)}
        </select>
        <span className="ml-auto text-sm text-slate-400">{shown.length} of {users.length} · {activeCount} active</span>
      </div>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-100 bg-slate-50/60 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2.5 font-medium">Name</th>
              <th className="px-4 py-2.5 font-medium">Role</th>
              <th className="px-4 py-2.5 font-medium">Code</th>
              {showHolds ? <th className="px-4 py-2.5 font-medium">Holds</th> : null}
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((u) => (
              <tr key={u.id} className={u.isActive ? "transition hover:bg-slate-50" : "opacity-60"}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 text-[11px] font-bold text-brand-800">{initials(u.name)}</span>
                    <div className="min-w-0">
                      <PeekLink type="employee" id={u.id} href={`/team/${u.id}`} className="block truncate font-medium text-slate-900 hover:text-brand">{u.name}</PeekLink>
                      <span className="block truncate text-xs text-slate-400">{u.email}</span>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3"><span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{ROLE_LABEL[u.role] ?? u.role}</span></td>
                <td className="px-4 py-3 text-slate-500">{u.employeeCode ?? "—"}</td>
                {showHolds ? (
                  <td className="px-4 py-3">
                    {u.held ? (
                      <a href="/access/outstanding" className={`rounded-full px-2 py-0.5 text-xs font-medium ${u.isActive ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-700"}`} title="Holds keys/assets; check in before offboarding">{u.held} held</a>
                    ) : <span className="text-xs text-slate-400">—</span>}
                  </td>
                ) : null}
                <td className="px-4 py-3"><span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${u.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}><span className={`h-1.5 w-1.5 rounded-full ${u.isActive ? "bg-emerald-500" : "bg-slate-400"}`} />{u.isActive ? "Active" : "Inactive"}</span></td>
                <td className="px-4 py-3">
                  <div className="flex justify-end">
                    <UserRowActions
                      user={{ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, isActive: u.isActive, employeeCode: u.employeeCode, payType: u.payType, payRate: u.payRate }}
                      roles={roles}
                      canManage={u.id !== sessionUserId}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  )
}
