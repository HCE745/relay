import { requireOrgAdmin } from "@/lib/guards"
import { ok, forbidden } from "@/lib/api"
import { startConnectOnboarding } from "@/lib/data/connect"
import { ConflictError } from "@/lib/data/errors"

// Start (or resume) Stripe-hosted Connect onboarding for the org's own customer
// payments. OWNER/ADMIN only. Returns a one-time onboarding URL to redirect to.
function appBaseUrl(request: Request): string {
  return (process.env.CLEANING_APP_URL ?? new URL(request.url).origin).replace(/\/$/, "")
}

export async function POST(request: Request) {
  const g = await requireOrgAdmin()
  if (!g.ok) return g.response
  try {
    const { url } = await startConnectOnboarding(g.orgId, appBaseUrl(request))
    return ok({ url })
  } catch (e) {
    if (e instanceof ConflictError) return forbidden(e.message)
    throw e
  }
}
