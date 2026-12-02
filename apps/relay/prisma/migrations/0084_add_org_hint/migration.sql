-- Migration 0084: add orgHint column to WebsiteVisit
-- orgHint stores the raw ASN+org string from ipinfo.io (e.g. "AS15169 Google LLC").
-- Was present in schema but omitted from migration 0083.

ALTER TABLE "WebsiteVisit"
  ADD COLUMN IF NOT EXISTS "orgHint" TEXT;
