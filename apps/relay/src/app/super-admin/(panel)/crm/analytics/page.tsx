import { redirect } from "next/navigation"

// Website Analytics has moved to the Sales CRM.
// Super admins have full access via getSalesSession → isSuperAdmin path.
export default function WebsiteAnalyticsRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>
}) {
  void searchParams
  redirect("/sales/website-analytics")
}
