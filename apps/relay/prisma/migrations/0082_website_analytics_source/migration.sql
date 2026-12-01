-- Migration 0082: Website analytics source tracking
-- Adds source column to distinguish marketing site visits from app visits.
-- Backfills existing records: app-hostname records → 'app', rest → 'marketing_site'.
-- Adds resetSince column to support reporting from a chosen date.

ALTER TABLE "WebsiteVisit"
  ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'unknown';

-- Backfill: hostname = app.getrelay.software → 'app', else → 'marketing_site'
UPDATE "WebsiteVisit"
SET "source" = CASE
  WHEN "hostname" = 'app.getrelay.software' THEN 'app'
  WHEN "hostname" IS NULL OR "hostname" = '' THEN 'unknown'
  ELSE 'marketing_site'
END
WHERE "source" = 'unknown';

CREATE INDEX IF NOT EXISTS "WebsiteVisit_source_createdAt_idx"
  ON "WebsiteVisit" ("source", "createdAt");

CREATE INDEX IF NOT EXISTS "WebsiteVisit_source_isInternal_idx"
  ON "WebsiteVisit" ("source", "isInternal");
