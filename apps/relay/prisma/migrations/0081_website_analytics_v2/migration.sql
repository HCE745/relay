-- Migration 0081: Website analytics v2
-- Adds engagement time, OS, entry/exit tracking, internal traffic exclusion
ALTER TABLE "WebsiteVisit" ADD COLUMN IF NOT EXISTS "hostname"        TEXT;
ALTER TABLE "WebsiteVisit" ADD COLUMN IF NOT EXISTS "os"              TEXT;
ALTER TABLE "WebsiteVisit" ADD COLUMN IF NOT EXISTS "engagementMs"    INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WebsiteVisit" ADD COLUMN IF NOT EXISTS "previousPage"    TEXT;
ALTER TABLE "WebsiteVisit" ADD COLUMN IF NOT EXISTS "isEntry"         BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WebsiteVisit" ADD COLUMN IF NOT EXISTS "isInternal"      BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WebsiteVisit" ADD COLUMN IF NOT EXISTS "exclusionReason" TEXT;
CREATE INDEX IF NOT EXISTS "WebsiteVisit_isInternal_idx"          ON "WebsiteVisit" ("isInternal");
CREATE INDEX IF NOT EXISTS "WebsiteVisit_sessionId_createdAt_idx" ON "WebsiteVisit" ("sessionId", "createdAt");
