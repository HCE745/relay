import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { canManageOrg } from "@/lib/rbac"
import { orgHasCapability } from "@/lib/page-guards"
import { getConnectStatus } from "@/lib/data/connect"
import { PageHeader, UpgradeNotice } from "@/components/ui/placeholder"
import { ReceiptIcon } from "@/components/ui/icons"
import { PaymentsClient } from "@/components/settings/payments-client"

export const dynamic = "force-dynamic"
const CAP = "billing.onlinePayments"

export default async function PaymentsSettingsPage() {
  const session = await getSession()
  if (!session) redirect("/login")
  // OWNER/ADMIN only: connecting a merchant account is an org-administration action.
  if (!canManageOrg(session.role)) redirect("/dashboard")
  if (!(await orgHasCapability(session.organizationId, CAP))) {
    return (
      <div>
        <PageHeader title="Customer payments" />
        <UpgradeNotice capability={CAP} />
      </div>
    )
  }

  const status = await getConnectStatus(session.organizationId)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer payments"
        subtitle="Accept online payments from your customers — payouts go to your own account"
        icon={<ReceiptIcon />}
      />
      <PaymentsClient status={status} />
    </div>
  )
}
