-- Stripe Connect for customer invoice payments (Phase 51).
-- Additive only: new nullable / safe-default columns on Organization, so every
-- existing organization, invoice and payment is preserved untouched. Onboarding
-- is opt-in; no behavior changes until an org completes Connect onboarding AND
-- the platform STRIPE_SECRET_KEY is configured.
ALTER TABLE "cleaning"."Organization" ADD COLUMN "stripeConnectAccountId" TEXT;
ALTER TABLE "cleaning"."Organization" ADD COLUMN "stripeConnectChargesEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "cleaning"."Organization" ADD COLUMN "stripeConnectDetailsSubmitted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "cleaning"."Organization" ADD COLUMN "stripeConnectOnboardedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Organization_stripeConnectAccountId_key" ON "cleaning"."Organization"("stripeConnectAccountId");
