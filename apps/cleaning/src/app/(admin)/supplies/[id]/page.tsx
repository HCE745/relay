import Link from "next/link"
import { redirect, notFound } from "next/navigation"
import { getSession } from "@/lib/session"
import { canManageAccounts } from "@/lib/rbac"
import { orgHasCapability } from "@/lib/page-guards"
import { getSupply, isLowStock } from "@/lib/data/supplies"
import { listInventoryLocations } from "@/lib/data/inventory"
import { formatMoney } from "@/lib/money"
import { PageHeader, UpgradeNotice } from "@/components/ui/placeholder"
import { Card, StatusBadge } from "@/components/ui/controls"
import { EditSupplyButton, AdjustStockButton, TransferStockButton } from "@/components/supplies/supply-dialogs"

export const dynamic = "force-dynamic"
const CAP = "supplies.inventory"

const qty = (d: { toString(): string }) => Number(d.toString()).toString()
const fmtDate = (d: Date) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })

export default async function SupplyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) redirect("/login")
  if (!canManageAccounts(session.role)) redirect("/dashboard")
  const orgId = session.organizationId
  if (!(await orgHasCapability(orgId, CAP))) {
    return (
      <div>
        <PageHeader title="Supply" />
        <UpgradeNotice capability={CAP} />
      </div>
    )
  }

  const { id } = await params
  const supply = await getSupply(orgId, id)
  if (!supply) notFound()
  // Location-to-location transfers apply only to location-tracked supplies.
  const transferLocations = supply.trackByLocation
    ? (await listInventoryLocations(orgId)).filter((l) => l.isActive).map((l) => ({ id: l.id, name: l.name, kind: l.kind }))
    : []
  const low = isLowStock(supply)
  const initials = supply.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?"
  const totalValue = supply.costPerUnit ? formatMoney((Number(supply.currentStock.toString()) * Number(supply.costPerUnit.toString())).toFixed(2)) : "—"

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href="/supplies" className="text-sm text-slate-500 hover:text-brand">← Supplies</Link>
        {/* Record header — identity, stock status and actions in one band. */}
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-surface p-5 shadow-sm sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-brand-100 text-xl font-bold text-brand-800">{initials}</span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[22px] font-bold tracking-tight text-slate-900">{supply.name}</h1>
                {low ? <StatusBadge tone="warning">Low stock</StatusBadge> : <StatusBadge tone="success">In stock</StatusBadge>}
              </div>
              <p className="mt-1 text-sm text-slate-500">Measured in {supply.unit}s{supply.kind ? ` · ${supply.kind.toLowerCase()}` : ""}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <AdjustStockButton supplyId={supply.id} unit={supply.unit} />
            {supply.trackByLocation ? <TransferStockButton supplyId={supply.id} unit={supply.unit} locations={transferLocations} /> : null}
            <EditSupplyButton
              supply={{ id: supply.id, name: supply.name, unit: supply.unit, reorderThreshold: supply.reorderThreshold.toString(), costPerUnit: supply.costPerUnit ? supply.costPerUnit.toString() : "", kind: supply.kind, purchaseUnit: supply.purchaseUnit, unitsPerPurchase: supply.unitsPerPurchase ? supply.unitsPerPurchase.toString() : "", usageUnit: supply.usageUnit, stockPerUsage: supply.stockPerUsage ? supply.stockPerUsage.toString() : "", trackByLocation: supply.trackByLocation }}
            />
          </div>
        </div>

        {/* At-a-glance stat strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className={`rounded-xl border bg-surface px-4 py-3 shadow-sm ${low ? "border-orange-300" : "border-slate-200"}`}>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">In stock</div>
            <div className={`mt-0.5 text-xl font-semibold tabular-nums ${low ? "text-orange-600" : "text-slate-900"}`}>{qty(supply.currentStock)} <span className="text-sm font-normal text-slate-400">{supply.unit}</span></div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-surface px-4 py-3 shadow-sm">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Reorder at</div>
            <div className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">{qty(supply.reorderThreshold)}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-surface px-4 py-3 shadow-sm">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Cost / unit</div>
            <div className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">{supply.costPerUnit ? formatMoney(supply.costPerUnit) : "—"}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-surface px-4 py-3 shadow-sm">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">On-hand value</div>
            <div className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">{totalValue}</div>
          </div>
        </div>
      </div>

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Usage log</h2>
        {supply.usages.length === 0 ? (
          <p className="text-sm text-slate-500">No usage recorded yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {supply.usages.map((u) => (
              <li key={u.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="text-slate-600">
                  {fmtDate(u.createdAt)} · {u.recordedBy.name}
                  {u.serviceLocation?.name ? ` · ${u.serviceLocation.name}` : ""}
                  {u.job?.title ? ` · ${u.job.title}` : ""}
                </div>
                <div className="tabular-nums text-red-700">−{qty(u.quantity)}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Stock adjustments</h2>
        {supply.adjustments.length === 0 ? (
          <p className="text-sm text-slate-500">No manual adjustments.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {supply.adjustments.map((a) => (
              <li key={a.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="text-slate-600">
                  {fmtDate(a.createdAt)}
                  {a.adjustedBy?.name ? ` · ${a.adjustedBy.name}` : ""} · {a.reason}
                </div>
                <div className={`tabular-nums ${Number(a.delta) < 0 ? "text-red-700" : "text-emerald-700"}`}>
                  {Number(a.delta) < 0 ? "" : "+"}{qty(a.delta)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
