import { systemDb } from "../org-db"
import { ConflictError } from "./errors"
import {
  isConnectConfigured,
  createConnectedAccount,
  createAccountLink,
  retrieveAccount,
  createLoginLink,
  type ConnectAccount,
} from "../stripe-connect"

// Org-scoped orchestration of Stripe Connect onboarding + status for CUSTOMER
// invoice payments. Tenant isolation: every lookup is keyed by the org id (or by
// the unique connected-account id, which belongs to exactly one org), so one org
// can never touch another's connected account. Stripe is the source of truth;
// these functions mirror its state onto the Organization for fast reads + routing.

export type ConnectStatus = "not_started" | "onboarding" | "pending" | "active"

const SELECT = {
  id: true,
  name: true,
  stripeConnectAccountId: true,
  stripeConnectChargesEnabled: true,
  stripeConnectDetailsSubmitted: true,
  stripeConnectOnboardedAt: true,
} as const

type OrgConnect = {
  id: string
  name: string
  stripeConnectAccountId: string | null
  stripeConnectChargesEnabled: boolean
  stripeConnectDetailsSubmitted: boolean
  stripeConnectOnboardedAt: Date | null
}

function statusOf(org: OrgConnect): ConnectStatus {
  if (!org.stripeConnectAccountId) return "not_started"
  if (org.stripeConnectChargesEnabled) return "active"
  if (org.stripeConnectDetailsSubmitted) return "pending"
  return "onboarding"
}

/** Read-only status for the settings UI. */
export async function getConnectStatus(orgId: string): Promise<{
  configured: boolean
  status: ConnectStatus
  accountId: string | null
  chargesEnabled: boolean
  detailsSubmitted: boolean
}> {
  const org = await systemDb.organization.findUnique({ where: { id: orgId }, select: SELECT })
  if (!org) throw new ConflictError("Organization not found")
  return {
    configured: isConnectConfigured(),
    status: statusOf(org),
    accountId: org.stripeConnectAccountId,
    chargesEnabled: org.stripeConnectChargesEnabled,
    detailsSubmitted: org.stripeConnectDetailsSubmitted,
  }
}

function applyAccount(acct: ConnectAccount): {
  stripeConnectChargesEnabled: boolean
  stripeConnectDetailsSubmitted: boolean
  stripeConnectOnboardedAt?: Date
} {
  const charges = !!acct.charges_enabled
  const details = !!acct.details_submitted
  const data: { stripeConnectChargesEnabled: boolean; stripeConnectDetailsSubmitted: boolean; stripeConnectOnboardedAt?: Date } = {
    stripeConnectChargesEnabled: charges,
    stripeConnectDetailsSubmitted: details,
  }
  if (charges) data.stripeConnectOnboardedAt = new Date()
  return data
}

/**
 * Begin (or resume) Stripe-hosted onboarding. Creates the connected account on
 * first use, stores its id, and returns a one-time onboarding URL. Idempotent:
 * an existing account is reused; a fully-onboarded org is refused.
 */
export async function startConnectOnboarding(orgId: string, baseUrl: string): Promise<{ url: string }> {
  if (!isConnectConfigured()) throw new ConflictError("Online payments are not configured yet. Contact CleanWare.")
  const org = await systemDb.organization.findUnique({
    where: { id: orgId },
    select: { ...SELECT, isDemo: true, users: { where: { role: "OWNER" }, select: { email: true }, take: 1 } },
  })
  if (!org) throw new ConflictError("Organization not found")
  if (org.isDemo) throw new ConflictError("Online payments are disabled in the demo")

  let accountId = org.stripeConnectAccountId
  if (!accountId) {
    const acct = await createConnectedAccount({ email: org.users[0]?.email, orgName: org.name })
    accountId = acct.id
    await systemDb.organization.update({
      where: { id: orgId },
      data: { stripeConnectAccountId: accountId, ...applyAccount(acct) },
    })
  }

  const base = baseUrl.replace(/\/$/, "")
  const link = await createAccountLink(
    accountId,
    `${base}/settings/payments?connect=refresh`,
    `${base}/settings/payments?connect=return`,
  )
  return { url: link.url }
}

/** Re-fetch the connected account from Stripe and mirror its state onto the org. */
export async function syncConnectStatus(orgId: string): Promise<ConnectStatus> {
  const org = await systemDb.organization.findUnique({ where: { id: orgId }, select: SELECT })
  if (!org) throw new ConflictError("Organization not found")
  if (!org.stripeConnectAccountId) return "not_started"
  const acct = await retrieveAccount(org.stripeConnectAccountId)
  const data = applyAccount(acct)
  await systemDb.organization.update({ where: { id: orgId }, data })
  return statusOf({ ...org, stripeConnectChargesEnabled: data.stripeConnectChargesEnabled, stripeConnectDetailsSubmitted: data.stripeConnectDetailsSubmitted })
}

/** Webhook path: sync by connected-account id (account.updated). No-op if unknown. */
export async function syncConnectByAccountId(accountId: string): Promise<void> {
  const org = await systemDb.organization.findFirst({ where: { stripeConnectAccountId: accountId }, select: { id: true } })
  if (!org) return
  const acct = await retrieveAccount(accountId)
  await systemDb.organization.update({ where: { id: org.id }, data: applyAccount(acct) })
}

/** Express dashboard login link for a company to manage its payouts. */
export async function connectLoginLink(orgId: string): Promise<{ url: string }> {
  const org = await systemDb.organization.findUnique({ where: { id: orgId }, select: { stripeConnectAccountId: true } })
  if (!org?.stripeConnectAccountId) throw new ConflictError("No connected account yet")
  return createLoginLink(org.stripeConnectAccountId)
}

/** Checkout routing: the org's connected account + whether it may accept payments. */
export async function getConnectForCheckout(orgId: string): Promise<{ accountId: string; chargesEnabled: boolean } | null> {
  const org = await systemDb.organization.findUnique({
    where: { id: orgId },
    select: { stripeConnectAccountId: true, stripeConnectChargesEnabled: true },
  })
  if (!org?.stripeConnectAccountId) return null
  return { accountId: org.stripeConnectAccountId, chargesEnabled: org.stripeConnectChargesEnabled }
}
