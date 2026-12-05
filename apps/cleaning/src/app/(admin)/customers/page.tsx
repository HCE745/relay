import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { canManageAccounts } from "@/lib/rbac"
import { orgHasCapability } from "@/lib/page-guards"
import { listCustomers } from "@/lib/data/customers"
import { PageHeader, UpgradeNotice } from "@/components/ui/placeholder"
import { EmptyState } from "@/components/ui/controls"
import { BuildingIcon } from "@/components/ui/icons"
import { NewCustomerButton } from "@/components/customers/customer-dialogs"
import { CustomersWorkspace } from "@/components/customers/customers-workspace"

export const dynamic = "force-dynamic"
const CAP = "core.customers"

export default async function CustomersPage() {
  const session = await getSession()
  if (!session) redirect("/login")
  if (!canManageAccounts(session.role)) redirect("/dashboard")
  if (!(await orgHasCapability(session.organizationId, CAP))) {
    return (
      <div>
        <PageHeader title="Customers" />
        <UpgradeNotice capability={CAP} />
      </div>
    )
  }

  const customers = await listCustomers(session.organizationId)

  return (
    <div>
      <PageHeader title="Customers" subtitle="The companies you clean for" icon={<BuildingIcon />} action={<NewCustomerButton />} />

      {customers.length === 0 ? (
        <EmptyState
          icon={<BuildingIcon />}
          title="No customers yet"
          description="Customers are the companies you clean for. Add your first one to start creating locations and scheduling work."
          action={<NewCustomerButton />}
        />
      ) : (
        <CustomersWorkspace
          customers={customers.map((c) => ({
            id: c.id,
            name: c.name,
            contact: c.primaryContactName || null,
            sites: c._count.serviceLocations,
            contacts: c._count.contacts,
            isActive: c.isActive,
          }))}
        />
      )}
    </div>
  )
}
