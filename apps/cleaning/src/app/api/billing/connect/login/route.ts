import { requireOrgAdmin } from "@/lib/guards"
import { ok, forbidden } from "@/lib/api"
import { connectLoginLink } from "@/lib/data/connect"
import { ConflictError } from "@/lib/data/errors"

// Express dashboard login link, so a company can manage payouts/details on Stripe.
export async function POST() {
  const g = await requireOrgAdmin()
  if (!g.ok) return g.response
  try {
    const { url } = await connectLoginLink(g.orgId)
    return ok({ url })
  } catch (e) {
    if (e instanceof ConflictError) return forbidden(e.message)
    throw e
  }
}
