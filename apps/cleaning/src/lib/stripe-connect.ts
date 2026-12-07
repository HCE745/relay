// Stripe Connect over the REST API (no SDK), for CUSTOMER INVOICE PAYMENTS only.
// Each cleaning company gets its own Express connected account so its customers'
// invoice payments settle to IT, not to CleanWare. This uses the PLATFORM
// customer-payment credentials (STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET) and is
// entirely separate from SaaS subscription billing (STRIPE_BILLING_*).
//
// Charge model: DIRECT charges on the connected account (the `Stripe-Account`
// header on Checkout). Funds settle to the connected account; CleanWare takes NO
// application fee at this stage. Platform never touches the money.

const STRIPE_API = "https://api.stripe.com/v1"

export function isConnectConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY
}

async function stripe<T = Record<string, unknown>>(
  path: string,
  opts: { method?: string; form?: Record<string, string>; stripeAccount?: string } = {},
): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set")
  const headers: Record<string, string> = { authorization: `Bearer ${key}` }
  if (opts.stripeAccount) headers["stripe-account"] = opts.stripeAccount
  const init: RequestInit = { method: opts.method ?? "GET", headers }
  if (opts.form) {
    headers["content-type"] = "application/x-www-form-urlencoded"
    init.body = new URLSearchParams(opts.form).toString()
  }
  const res = await fetch(`${STRIPE_API}${path}`, init)
  const data = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null
  if (!res.ok || !data) throw new Error((data as { error?: { message?: string } } | null)?.error?.message ?? `Stripe error ${res.status}`)
  return data
}

export type ConnectAccount = {
  id: string
  charges_enabled?: boolean
  details_submitted?: boolean
  payouts_enabled?: boolean
  requirements?: { disabled_reason?: string | null; currently_due?: string[]; past_due?: string[] }
}

/** Create an Express connected account for a cleaning company. */
export async function createConnectedAccount(input: { email?: string; orgName: string; country?: string }): Promise<ConnectAccount> {
  return stripe<ConnectAccount>("/accounts", {
    method: "POST",
    form: {
      type: "express",
      country: input.country ?? "US",
      ...(input.email ? { email: input.email } : {}),
      "capabilities[card_payments][requested]": "true",
      "capabilities[transfers][requested]": "true",
      "business_profile[name]": input.orgName,
      "metadata[cleanware_org]": input.orgName,
    },
  })
}

/** Stripe-hosted onboarding link. `refresh_url` is hit if the link expires;
 *  `return_url` is where Stripe sends the user back when they finish/leave. */
export async function createAccountLink(accountId: string, refreshUrl: string, returnUrl: string): Promise<{ url: string }> {
  return stripe<{ url: string }>("/account_links", {
    method: "POST",
    form: {
      account: accountId,
      refresh_url: refreshUrl,
      return_url: returnUrl,
      type: "account_onboarding",
    },
  })
}

/** Current connected-account state, straight from Stripe (the source of truth). */
export async function retrieveAccount(accountId: string): Promise<ConnectAccount> {
  return stripe<ConnectAccount>(`/accounts/${accountId}`)
}

/** An Express dashboard login link, so a cleaning company can manage payouts. */
export async function createLoginLink(accountId: string): Promise<{ url: string }> {
  return stripe<{ url: string }>(`/accounts/${accountId}/login_links`, { method: "POST" })
}
