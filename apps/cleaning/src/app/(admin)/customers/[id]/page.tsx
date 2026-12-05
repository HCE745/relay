import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { canManageAccounts } from "@/lib/rbac"
import { orgHasCapability } from "@/lib/page-guards"
import { getCustomer } from "@/lib/data/customers"
import { getCustomerAccountActivity } from "@/lib/data/customer-activity"
import { CustomerAccountActivity } from "@/components/customers/account-activity"
import { customerExclusionCount } from "@/lib/data/service-areas"
import { CustomerArchiveButton } from "@/components/customers/customer-archive"
import { getCustomerBilling } from "@/lib/data/invoices"
import { listPortalUsers, listPortalInvites } from "@/lib/data/portal"
import { PortalAccess } from "@/components/portal/portal-access"
import { MessageThread } from "@/components/messages/message-thread"
import { listProposalsForCustomer } from "@/lib/data/proposals"
import { formatMoney, invoiceNo } from "@/lib/money"
import { Card, StatusPill } from "@/components/ui/controls"
import { EditCustomerButton } from "@/components/customers/customer-dialogs"
import { ContactsSection } from "@/components/customers/contacts-section"
import { SitesSection } from "@/components/customers/sites-section"
import { InvoiceStatusBadge } from "@/components/billing/invoice-status-badge"
import { GenerateInvoiceButton } from "@/components/billing/generate-invoice-button"
import { CollectionsOptOutToggle } from "@/components/billing/collections-opt-out-toggle"

export const dynamic = "force-dynamic"

const PAYMENT_TERMS_LABEL: Record<string, string> = {
  DUE_ON_RECEIPT: "Due on receipt",
  NET_15: "Net 15",
  NET_30: "Net 30",
}
const fmtDate = (d: Date) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) redirect("/login")
  if (!canManageAccounts(session.role)) redirect("/dashboard")

  const { id } = await params
  const customer = await getCustomer(session.organizationId, id)
  if (!customer) notFound()

  const exclusionCount = await customerExclusionCount(session.organizationId, id)
  const hasBilling = await orgHasCapability(session.organizationId, "billing.invoicing")
  const billing = hasBilling ? await getCustomerBilling(session.organizationId, id) : null
  const hasPortal = await orgHasCapability(session.organizationId, "portal.customerAccess")
  const signedProposals = await listProposalsForCustomer(session.organizationId, id)
  const [portalUsers, portalInvites] = hasPortal
    ? await Promise.all([listPortalUsers(session.organizationId, id), listPortalInvites(session.organizationId, id)])
    : [[], []]

  const activity = await getCustomerAccountActivity(session.organizationId, id)
  const activityCaps = {
    jobs: await orgHasCapability(session.organizationId, "core.jobs"),
    servicePlans: await orgHasCapability(session.organizationId, "core.servicePlans"),
    contracts: await orgHasCapability(session.organizationId, "crm.contracts"),
    estimates: await orgHasCapability(session.organizationId, "crm.estimates"),
    inspections: await orgHasCapability(session.organizationId, "quality.inspections"),
    issues: await orgHasCapability(session.organizationId, "operations.issues"),
    workOrders: await orgHasCapability(session.organizationId, "operations.workOrders"),
  }

  const initials = customer.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?"
  const siteCount = customer.serviceLocations.length
  const contactCount = customer.contacts.length

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href="/customers" className="text-sm text-slate-500 hover:text-brand">
          ← Customers
        </Link>
        {/* Record header — identity, status and primary actions in one band. */}
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-surface p-5 shadow-sm sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-brand-100 text-xl font-bold text-brand-800">{initials}</span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[22px] font-bold tracking-tight text-slate-900">{customer.name}</h1>
                <StatusPill active={customer.isActive} />
              </div>
              {customer.primaryContactName ? <p className="text-sm text-slate-500">{customer.primaryContactName}</p> : null}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-slate-500">
                {customer.email ? <span className="truncate">{customer.email}</span> : null}
                {customer.phone ? <span>{customer.phone}</span> : null}
                <span>{PAYMENT_TERMS_LABEL[customer.paymentTerms] ?? customer.paymentTerms}</span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <EditCustomerButton customer={customer} />
            <CustomerArchiveButton customerId={customer.id} isArchived={!!customer.archivedAt} exclusionCount={exclusionCount} />
          </div>
        </div>

        {/* At-a-glance stat strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {billing ? <StatTile label="Outstanding" value={formatMoney(billing.outstanding)} alert={Number(billing.outstanding) > 0} /> : null}
          <StatTile label={siteCount === 1 ? "Service site" : "Service sites"} value={String(siteCount)} />
          <StatTile label={contactCount === 1 ? "Contact" : "Contacts"} value={String(contactCount)} />
          <StatTile label="Exclusions" value={String(exclusionCount)} alert={exclusionCount > 0} />
        </div>

        {exclusionCount > 0 ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            This customer is linked to {exclusionCount} documented service {exclusionCount === 1 ? "exclusion" : "exclusions"}.{" "}
            <Link href="/service-areas" className="underline">Review in Service areas →</Link>
          </div>
        ) : null}
      </div>

      {(customer.billingAddress || customer.billingEmail || customer.notes) && (
        <Card className="grid gap-4 p-5 sm:grid-cols-2">
          {customer.billingEmail ? <Detail label="Billing email" value={customer.billingEmail} /> : null}
          {customer.billingAddress ? <Detail label="Billing address" value={customer.billingAddress} /> : null}
          {customer.notes ? <Detail label="Notes" value={customer.notes} /> : null}
        </Card>
      )}

      {billing ? (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-700">Billing</h2>
              <p className="text-xs text-slate-500">
                Outstanding balance:{" "}
                <span className="font-semibold text-slate-900">{formatMoney(billing.outstanding)}</span>
              </p>
            </div>
            <GenerateInvoiceButton customers={[{ id: customer.id, name: customer.name }]} />
          </div>
          {billing.invoices.length === 0 ? (
            <p className="py-2 text-sm text-slate-500">No invoices yet for this customer.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="py-2 font-medium">Invoice</th>
                  <th className="py-2 font-medium">Issued</th>
                  <th className="py-2 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Total</th>
                  <th className="py-2 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {billing.invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50">
                    <td className="py-2.5">
                      <Link href={`/billing/invoices/${inv.id}`} className="font-medium text-slate-900 hover:text-brand">
                        {invoiceNo(inv.invoiceNumber)}
                      </Link>
                    </td>
                    <td className="py-2.5 text-slate-500">{fmtDate(inv.issueDate)}</td>
                    <td className="py-2.5">
                      <InvoiceStatusBadge status={inv.status} />
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-slate-600">{formatMoney(inv.total, inv.currency)}</td>
                    <td className="py-2.5 text-right tabular-nums font-medium text-slate-900">
                      {formatMoney(inv.balance, inv.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {billing.payments.length > 0 ? (
            <div className="mt-6 border-t border-slate-100 pt-4">
              <h3 className="mb-2 text-sm font-semibold text-slate-700">Payment history</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {billing.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between py-2">
                    <span className="text-slate-600">
                      {fmtDate(p.receivedDate)} ·{" "}
                      <Link href={`/billing/invoices/${p.invoiceId}`} className="hover:text-brand">{invoiceNo(p.invoiceNumber)}</Link>
                      {p.method ? ` · ${p.method}` : ""}
                      {p.reference ? ` · ${p.reference}` : ""}
                    </span>
                    <span className="tabular-nums text-emerald-700">{formatMoney(p.amount, p.currency)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="mt-6 border-t border-slate-100 pt-4">
            <CollectionsOptOutToggle customerId={customer.id} optedOut={customer.collectionsOptOut} />
          </div>
        </Card>
      ) : null}

      <ContactsSection customerId={customer.id} contacts={customer.contacts} />
      <SitesSection customerId={customer.id} sites={customer.serviceLocations} />
      <CustomerAccountActivity customerId={customer.id} activity={activity} caps={activityCaps} />
      {hasPortal ? (
        <PortalAccess
          customerId={customer.id}
          users={portalUsers.map((u) => ({ id: u.id, name: u.name, email: u.email, isActive: u.isActive }))}
          invites={portalInvites.map((i) => ({ id: i.id, email: i.email, status: i.status, expiresAt: i.expiresAt.toISOString() }))}
        />
      ) : null}

      {signedProposals.length > 0 ? (
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Signed proposals</h2>
          <ul className="divide-y divide-slate-100">
            {signedProposals.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2 text-sm">
                <span className="text-slate-700">Accepted by {p.signerName ?? "customer"}{p.signedAt ? ` · ${new Date(p.signedAt).toLocaleDateString()}` : ""}</span>
                <a href={`/api/proposals/${p.id}/pdf`} className="font-medium text-brand hover:underline">PDF</a>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Messages</h2>
        <MessageThread endpoint={`/api/customers/${customer.id}/messages`} mine="STAFF" />
      </Card>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="whitespace-pre-wrap text-sm text-slate-800">{value}</dd>
    </div>
  )
}

function StatTile({ label, value, alert = false }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className={`rounded-xl border bg-surface px-4 py-3 shadow-sm ${alert ? "border-orange-300" : "border-slate-200"}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`mt-0.5 text-xl font-semibold tabular-nums ${alert ? "text-orange-600" : "text-slate-900"}`}>{value}</div>
    </div>
  )
}
