-- Migration 0083: IP enrichment + organization intelligence
-- Adds lat/lon, postalCode, org intelligence fields to WebsiteVisit.
-- Creates IpEnrichmentCache table for /24-keyed, 7-day-TTL enrichment results.

-- WebsiteVisit new columns
ALTER TABLE "WebsiteVisit"
  ADD COLUMN IF NOT EXISTS "lat"           DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "lon"           DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "postalCode"    TEXT,
  ADD COLUMN IF NOT EXISTS "ipOrg"         TEXT,
  ADD COLUMN IF NOT EXISTS "networkType"   TEXT,
  ADD COLUMN IF NOT EXISTS "orgConfidence" TEXT,
  ADD COLUMN IF NOT EXISTS "ipPrefix"      TEXT;

CREATE INDEX IF NOT EXISTS "WebsiteVisit_ipOrg_idx"
  ON "WebsiteVisit" ("ipOrg");

CREATE INDEX IF NOT EXISTS "WebsiteVisit_networkType_createdAt_idx"
  ON "WebsiteVisit" ("networkType", "createdAt");

CREATE INDEX IF NOT EXISTS "WebsiteVisit_ipPrefix_idx"
  ON "WebsiteVisit" ("ipPrefix");

-- IpEnrichmentCache table
CREATE TABLE IF NOT EXISTS "IpEnrichmentCache" (
  "id"                TEXT NOT NULL PRIMARY KEY,
  "ipPrefix"          TEXT NOT NULL,
  "country"           TEXT,
  "region"            TEXT,
  "city"              TEXT,
  "postalCode"        TEXT,
  "lat"               DOUBLE PRECISION,
  "lon"               DOUBLE PRECISION,
  "rawOrg"            TEXT,
  "asn"               TEXT,
  "asnOrg"            TEXT,
  "ipOrg"             TEXT,
  "networkType"       TEXT,
  "orgConfidence"     TEXT,
  "matchedProspectId" TEXT,
  "matchStatus"       TEXT,
  "matchedBy"         TEXT,
  "matchedAt"         TIMESTAMP(3),
  "enrichedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt"         TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "IpEnrichmentCache_ipPrefix_key"
  ON "IpEnrichmentCache" ("ipPrefix");

CREATE INDEX IF NOT EXISTS "IpEnrichmentCache_ipOrg_idx"
  ON "IpEnrichmentCache" ("ipOrg");

CREATE INDEX IF NOT EXISTS "IpEnrichmentCache_networkType_idx"
  ON "IpEnrichmentCache" ("networkType");

CREATE INDEX IF NOT EXISTS "IpEnrichmentCache_matchedProspectId_idx"
  ON "IpEnrichmentCache" ("matchedProspectId");

CREATE INDEX IF NOT EXISTS "IpEnrichmentCache_expiresAt_idx"
  ON "IpEnrichmentCache" ("expiresAt");

ALTER TABLE "IpEnrichmentCache"
  ADD CONSTRAINT "IpEnrichmentCache_matchedProspectId_fkey"
  FOREIGN KEY ("matchedProspectId")
  REFERENCES "Prospect"("id")
  ON DELETE SET NULL
  ON UPDATE CASCADE;
