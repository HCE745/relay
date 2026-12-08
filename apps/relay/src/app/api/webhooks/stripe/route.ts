import { NextRequest, NextResponse } from "next/server"
import { stripe } from "@/lib/stripe"
import { prisma } from "@/lib/prisma"
import { sendEmail, paymentConfirmationEmail, paymentFailedEmail } from "@/lib/email"
import { setLifecycle } from "@/lib/crm-lifecycle"
import { setWorkforceCommsPlanFlags } from "@/lib/workforce-comms"
import { provisionOrgEntitlements } from "@/lib/entitlement-provisioning"
import { STATION_CONFIG, type StationPlanKey } from "@/lib/pricing"
import * as Sentry from "@sentry/nextjs"
import type Stripe from "stripe"
import { logActivationEvent } from "@/lib/analytics"
import { createCommissionPaymentFromStripe } from "@/lib/commission"

export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  if (!stripe) return NextResponse.json({ error: "Stripe not configured" }, { status: 503 })

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
  if (!webhookSecret) return NextResponse.json({ error: "Webhook secret not configured" }, { status: 503 })

  const signature = request.headers.get("stripe-signature")
  if (!signature) return NextResponse.json({ error: "Missing signature" }, { status: 400 })

  let event: Stripe.Event
  try {
    const body = await request.text()
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret)
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 })
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
        await handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session)
        break
      case "invoice.payment_succeeded":
        await handlePaymentSucceeded(event.data.object as Stripe.Invoice)
        break
      case "invoice.payment_failed":
      case "invoice.payment_action_required":
        await handlePaymentFailed(event.data.object as Stripe.Invoice)
        break
      case "customer.subscription.updated":
        await handleSubscriptionUpdated(event.data.object as Stripe.Subscription)
        break
      case "customer.subscription.deleted":
        await handleSubscriptionCanceled(event.data.object as Stripe.Subscription)
        break
    }
  } catch (err) {
    Sentry.withScope((scope) => {
      scope.setTag("stripeEventType", event.type)
      Sentry.captureException(err)
    })
    console.error("[Stripe webhook] Handler error:", err)
    return NextResponse.json({ error: "Handler error" }, { status: 500 })
  }

  return NextResponse.json({ received: true })
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session) {
  const orgId = session.metadata?.organizationId
  if (!orgId) return

  const org = await prisma.organization.findUnique({
    where:  { id: orgId },
    select: { lifecycleStatus: true, plan: true, checkoutIntentStatus: true, stripeSubscriptionId: true },
  })

  // Idempotency: skip if this checkout session was already applied to this org.
  // checkoutIntentStatus "completed" is set only by this handler, so a second delivery
  // of the same event (or a Stripe retry) will find it already set and bail out.
  if (
    org?.checkoutIntentStatus === "completed" &&
    org?.stripeSubscriptionId === (session.subscription as string | null)
  ) {
    return
  }

  // Derive productLine: prefer session metadata (set by checkout-intent), fall back to DB plan.
  const productLine =
    session.metadata?.productLine === "WASH_ESSENTIALS" || org?.plan === "wash_essentials"
      ? "WASH_ESSENTIALS"
      : "RELAY_STANDARD"

  await prisma.organization.update({
    where: { id: orgId },
    data: {
      subscriptionStatus:   "active",
      checkoutIntentStatus: "completed",
      stripeSubscriptionId: (session.subscription as string | null) ?? undefined,
      productLine,
      pendingOfferToken:    null,
    },
  })

  // Mark sales offer redeemed if one was used
  const salesOfferToken = session.metadata?.salesOfferToken
  if (salesOfferToken) {
    try {
      const now = new Date()
      const offer = await prisma.salesOffer.findUnique({
        where:  { token: salesOfferToken },
        select: { id: true, opportunityId: true, redemptionCount: true, maxRedemptions: true, redeemedAt: true },
      })
      if (offer && !offer.redeemedAt && offer.redemptionCount < offer.maxRedemptions) {
        await prisma.salesOffer.update({
          where: { id: offer.id },
          data: {
            redeemedAt:     now,
            redeemedByOrgId: orgId,
            redemptionCount: { increment: 1 },
          },
        })
        // Update linked opportunity to Closed Won if not already
        if (offer.opportunityId) {
          await prisma.crmOpportunity.updateMany({
            where: { id: offer.opportunityId, stage: { not: "Closed Won" } },
            data:  { stage: "Closed Won", wonAt: now, customerOrganizationId: orgId },
          })
        }
      }
    } catch (err) {
      console.error("[Stripe webhook] Failed to mark sales offer redeemed:", err)
    }
  }

  if (org) {
    await setLifecycle(orgId, "Converted", "Stripe", org.lifecycleStatus)
    await setWorkforceCommsPlanFlags(orgId, org.plan)

    // Determine whether the Risk Intelligence add-on was purchased (Essentials only)
    const riskAddonPriceId = process.env.STRIPE_PRICE_RISK_INTELLIGENCE_ADDON
    const hasRiskAddon = riskAddonPriceId
      ? !!(session.metadata?.riskIntelligenceAddon === "true")
      : false
    await provisionOrgEntitlements(orgId, org.plan, { riskIntelligenceAddon: hasRiskAddon })
  }

  // Auto-mark linked Prospect as "customer" so the CRM Companies page reflects conversion
  try {
    const demoCall = await prisma.demoCall.findFirst({
      where:  { organizationId: orgId, prospectId: { not: null } },
      select: { prospectId: true },
      orderBy: { createdAt: "desc" },
    })
    if (demoCall?.prospectId) {
      await prisma.prospect.update({
        where: { id: demoCall.prospectId },
        data:  { currentCrmStatus: "customer" },
      })
    }
  } catch (err) {
    console.error("[Stripe webhook] Failed to update Prospect status:", err)
  }
}

const TERMINAL_SUBSCRIPTION_STATUSES = new Set(["canceled", "incomplete_expired"])

async function handlePaymentSucceeded(invoice: Stripe.Invoice) {
  if (!invoice.customer) return

  const org = await prisma.organization.findFirst({
    where: { stripeCustomerId: invoice.customer as string },
    include: { users: { where: { role: "ADMIN", isActive: true }, select: { name: true, email: true }, take: 1 } },
  })
  if (!org) return

  // Guard: don't reactivate an org that is already in a terminal state.
  // invoice.payment_succeeded can arrive out-of-order after subscription.deleted.
  if (org.subscriptionStatus && TERMINAL_SUBSCRIPTION_STATUSES.has(org.subscriptionStatus)) return

  const admin = org.users[0]
  if (!admin?.email) return

  const amount     = invoice.amount_paid
  const currency   = invoice.currency.toUpperCase()
  const periodEnd  = invoice.period_end
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "long" }).format(new Date(invoice.period_end * 1000))
    : "—"
  const periodStart = invoice.period_start
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "long" }).format(new Date(invoice.period_start * 1000))
    : "—"
  const nextDate   = invoice.next_payment_attempt
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "long" }).format(new Date(invoice.next_payment_attempt * 1000))
    : "—"

  const appUrl     = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.getrelay.software"
  const billingUrl = `${appUrl}/settings/billing`
  const planName   = org.plan.charAt(0).toUpperCase() + org.plan.slice(1)

  await prisma.organization.update({
    where: { id: org.id },
    data:  { subscriptionStatus: "active" },
  })

  logActivationEvent(org.id, "trial_converted_to_paid", { plan: org.plan }).catch(() => {})

  // Generate commission payment for any active attribution linked to this org
  createCommissionPaymentFromStripe({
    orgId: org.id,
    stripePaymentIntentId: null,
    grossRevenueCents: invoice.amount_paid,
    periodStart: invoice.period_start ? new Date(invoice.period_start * 1000) : null,
    periodEnd:   invoice.period_end   ? new Date(invoice.period_end   * 1000) : null,
    paymentReceivedAt: new Date(),
  }).catch(() => {})

  await sendEmail({
    to:      admin.email,
    subject: `Payment confirmed — Relay ${planName}`,
    html:    paymentConfirmationEmail({
      name:            admin.name,
      planName,
      amount,
      currency,
      billingPeriod:   `${periodStart} – ${periodEnd}`,
      nextBillingDate: nextDate,
      billingUrl,
    }),
  })
}

async function handlePaymentFailed(invoice: Stripe.Invoice) {
  if (!invoice.customer) return

  const org = await prisma.organization.findFirst({
    where: { stripeCustomerId: invoice.customer as string },
    include: { users: { where: { role: "ADMIN", isActive: true }, select: { name: true, email: true }, take: 1 } },
  })
  if (!org) return

  // Guard: don't set past_due on a terminal-state org.
  if (org.subscriptionStatus && TERMINAL_SUBSCRIPTION_STATUSES.has(org.subscriptionStatus)) return

  const admin = org.users[0]
  if (!admin?.email) return

  const amount    = invoice.amount_due
  const currency  = invoice.currency.toUpperCase()
  const failedAt  = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeStyle: "short" }).format(new Date())
  const retryDate = invoice.next_payment_attempt
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "long" }).format(new Date(invoice.next_payment_attempt * 1000))
    : undefined

  const appUrl     = process.env.NEXT_PUBLIC_APP_URL ?? "https://app.getrelay.software"
  const billingUrl = `${appUrl}/settings/billing`
  const planName   = org.plan.charAt(0).toUpperCase() + org.plan.slice(1)

  await prisma.organization.update({
    where: { id: org.id },
    data:  { subscriptionStatus: "past_due" },
  })

  await sendEmail({
    to:      admin.email,
    subject: "Action required: Payment failed for Relay",
    html:    paymentFailedEmail({ name: admin.name, planName, amount, currency, failedDate: failedAt, retryDate, billingUrl }),
  })
}

async function handleSubscriptionUpdated(subscription: Stripe.Subscription) {
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id
  if (!customerId) return

  const statusMap: Record<string, string | undefined> = {
    active:             "active",
    past_due:           "past_due",
    canceled:           "canceled",
    unpaid:             "past_due",
    trialing:           "trialing",
    incomplete:         "incomplete",
    incomplete_expired: "expired",
    paused:             "paused",
  }
  const newStatus = statusMap[subscription.status]
  if (!newStatus) return

  // For Wash Essentials subscriptions: sync locationLimit from the per-location add-on line item.
  // subscription.metadata is set by checkout-intent (subscription_data.metadata).
  const weLocationPriceId = process.env.STRIPE_PRICE_WASH_ESSENTIALS_LOCATION
  const isWeSubscription  = subscription.metadata?.productLine === "WASH_ESSENTIALS"

  if (isWeSubscription && weLocationPriceId) {
    // subscription.items.data[].price is expanded in webhook payloads
    const locationItem = subscription.items.data.find(
      item => (item.price as Stripe.Price).id === weLocationPriceId,
    )
    const additionalCount = locationItem?.quantity ?? 0
    const newLocationLimit = additionalCount + 1  // 1 base location is always included

    const org = await prisma.organization.findFirst({
      where:  { stripeCustomerId: customerId },
      select: { id: true },
    })
    if (org) {
      await prisma.organization.update({
        where: { id: org.id },
        data:  { subscriptionStatus: newStatus, locationLimit: newLocationLimit },
      })
      return
    }
  }

  // For Standard plans: sync stationLimit from additional_station line items,
  // and sync risk_intelligence_addon_enabled from the addon line item.
  if (!isWeSubscription) {
    const additionalStationPriceId = process.env.STRIPE_PRICE_ADDITIONAL_STATION
    const riskAddonPriceId         = process.env.STRIPE_PRICE_RISK_INTELLIGENCE_ADDON

    const org = await prisma.organization.findFirst({
      where:  { stripeCustomerId: customerId },
      select: { id: true, plan: true },
    })

    if (org) {
      const stationItem = additionalStationPriceId
        ? subscription.items.data.find(item => (item.price as Stripe.Price).id === additionalStationPriceId)
        : null
      const additionalStations = stationItem?.quantity ?? 0
      const stationCfg = STATION_CONFIG[org.plan as StationPlanKey]
      const includedStations = stationCfg?.includedStations ?? 0
      const newStationLimit = includedStations + additionalStations

      const riskAddonItem = riskAddonPriceId
        ? subscription.items.data.find(item => (item.price as Stripe.Price).id === riskAddonPriceId)
        : null
      const hasRiskAddon = !!riskAddonItem

      const data: Record<string, unknown> = {
        subscriptionStatus:              newStatus,
        stationLimit:                    newStationLimit,
        risk_intelligence_addon_enabled: hasRiskAddon,
      }
      // For Essentials: sync risk_intelligence_enabled from the addon flag
      if (org.plan === "essentials") {
        data.risk_intelligence_enabled = hasRiskAddon
      }

      await prisma.organization.update({ where: { id: org.id }, data })
      return
    }
  }

  await prisma.organization.updateMany({
    where: { stripeCustomerId: customerId },
    data:  { subscriptionStatus: newStatus },
  })

  // When a customer reactivates (status → active), restore lifecycle from Cancelled to Customer
  if (newStatus === "active") {
    const orgs = await prisma.organization.findMany({
      where:  { stripeCustomerId: customerId },
      select: { id: true, lifecycleStatus: true },
    })
    for (const org of orgs) {
      if (org.lifecycleStatus === "Cancelled") {
        await setLifecycle(org.id, "Customer", "Stripe", org.lifecycleStatus)
      }
    }
  }
}

async function handleSubscriptionCanceled(subscription: Stripe.Subscription) {
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id
  if (!customerId) return

  const orgs = await prisma.organization.findMany({
    where:  { stripeCustomerId: customerId },
    select: { id: true, lifecycleStatus: true },
  })

  await prisma.organization.updateMany({
    where: { stripeCustomerId: customerId },
    data:  { subscriptionStatus: "canceled" },
  })
  // Set canceledAt only on first delivery — don't overwrite if already set.
  await prisma.organization.updateMany({
    where: { stripeCustomerId: customerId, canceledAt: null },
    data:  { canceledAt: new Date() },
  })

  for (const org of orgs) {
    await setLifecycle(org.id, "Cancelled", "Stripe", org.lifecycleStatus)
  }
}
