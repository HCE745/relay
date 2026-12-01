-- Migration 0080: website visitor analytics
-- Adds first-party pseudonymous page view table for CRM analytics dashboard

CREATE TABLE IF NOT EXISTS "WebsiteVisit" (
  "id"             TEXT NOT NULL,
  "visitorId"      TEXT NOT NULL,
  "sessionId"      TEXT NOT NULL,
  "page"           TEXT NOT NULL,
  "referrer"       TEXT,
  "utmSource"      TEXT,
  "utmMedium"      TEXT,
  "utmCampaign"    TEXT,
  "utmContent"     TEXT,
  "utmTerm"        TEXT,
  "country"        TEXT,
  "region"         TEXT,
  "city"           TEXT,
  "deviceType"     TEXT,
  "browser"        TEXT,
  "trackingToken"  TEXT,
  "orgHint"        TEXT,
  "isBot"          BOOLEAN NOT NULL DEFAULT false,
  "isDemoPage"     BOOLEAN NOT NULL DEFAULT false,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WebsiteVisit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "WebsiteVisit_visitorId_idx"         ON "WebsiteVisit" ("visitorId");
CREATE INDEX IF NOT EXISTS "WebsiteVisit_sessionId_idx"         ON "WebsiteVisit" ("sessionId");
CREATE INDEX IF NOT EXISTS "WebsiteVisit_createdAt_idx"         ON "WebsiteVisit" ("createdAt");
CREATE INDEX IF NOT EXISTS "WebsiteVisit_page_createdAt_idx"    ON "WebsiteVisit" ("page", "createdAt");
CREATE INDEX IF NOT EXISTS "WebsiteVisit_trackingToken_idx"     ON "WebsiteVisit" ("trackingToken");
CREATE INDEX IF NOT EXISTS "WebsiteVisit_country_createdAt_idx" ON "WebsiteVisit" ("country", "createdAt");
