-- ─────────────────────────────────────────────────────────────────────────────
-- Migration 0094: CRM identity repair + contact-level ownership
--
-- 1. Adds assignedToId to ProspectContact for per-contact salesperson assignment
-- 2. Creates a SalesUser record for every SuperAdmin that lacks one (identity link)
-- 3. Links the SuperAdmin's ImapConfig to the new SalesUser so mailbox sync
--    properly attributes emails to their SalesUser mailbox
-- ─────────────────────────────────────────────────────────────────────────────

-- 1. Add contact-level salesperson assignment
ALTER TABLE "ProspectContact"
  ADD COLUMN IF NOT EXISTS "assignedToId" TEXT;

-- Guard FK constraint so re-running is safe (Prisma tracks migrations, but belt-and-suspenders)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ProspectContact_assignedToId_fkey'
      AND conrelid = '"ProspectContact"'::regclass
  ) THEN
    ALTER TABLE "ProspectContact"
      ADD CONSTRAINT "ProspectContact_assignedToId_fkey"
      FOREIGN KEY ("assignedToId") REFERENCES "SalesUser"("id") ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "ProspectContact_assignedToId_idx"
  ON "ProspectContact"("assignedToId");

-- 2. Create a SalesUser for each SuperAdmin that does not yet have a matching one.
--    Password hash is for a randomly generated system string; the account is never
--    logged into directly — getSalesSession() auto-resolves SA email → SalesUser.
INSERT INTO "SalesUser" (
  "id", "email", "passwordHash", "name", "role",
  "isActive", "invitePending", "inboundEligible",
  "commissionEligible", "commissionRate", "commissionDuration",
  "onboardingSpecialist", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid()::text,
  sa.email,
  '$2b$12$.tCEHffgClffMhMx7y9dU.niu8C7XLsAv93DOjBJlUN3eLtIav5.y',
  sa.name,
  'admin_sales',
  true,
  false,
  false,
  true,
  33.00,
  'LIFETIME',
  false,
  now(),
  now()
FROM "SuperAdmin" sa
WHERE sa."isActive" = true
  AND NOT EXISTS (
    SELECT 1 FROM "SalesUser" su WHERE su.email = sa.email
  );

-- 3. Link each SuperAdmin's ImapConfig to their new SalesUser so IMAP sync
--    attributes synced emails to mailboxOwnerSalesUserId correctly.
UPDATE "ImapConfig" ic
SET "salesUserId" = su.id
FROM "SalesUser" su
JOIN "SuperAdmin" sa ON su.email = sa.email
WHERE ic."superAdminId" = sa.id
  AND ic."salesUserId" IS NULL;
