-- Mark Acme Manufacturing as an internal test organization.
-- Sets isDemo = true so the startup seeder populates synthetic audit histories.
-- demoExpiresAt is intentionally left NULL so the cleanup job never deletes this org.
UPDATE "Organization"
SET "isDemo" = true
WHERE name = 'Acme Manufacturing'
  AND "isDemo" = false
  AND "demoExpiresAt" IS NULL;
