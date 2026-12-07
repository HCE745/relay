import { requireOrgAdmin } from "@/lib/guards"
import { ok, forbidden } from "@/lib/api"
import { syncConnectStatus } from "@/lib/data/connect"
import { ConflictError } from "@/lib/data/errors"

// Re-sync the connected account's state from Stripe (source of truth). Called on
// return from onboarding and by a manual "Refresh status" action. OWNER/ADMIN.
export async function POST() {
  const g = await requireOrgAdmin()
  if (!g.ok) return g.response
  try {
    const status = await syncConnectStatus(g.orgId)
    return ok({ status })
  } catch (e) {
    if (e instanceof ConflictError) return forbidden(e.message)
    throw e
  }
}
