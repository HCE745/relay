-- Migration 0078: Device lifecycle and version tracking fields
-- Adds manufacturer, model, integration package, version, heartbeat, and capabilities
-- fields to ExternalDevice for the Integration & Download Center.
-- All new columns are nullable and backward compatible.
-- No data loss. No destructive changes.

ALTER TABLE "ExternalDevice"
  ADD COLUMN IF NOT EXISTS "manufacturer"       TEXT,
  ADD COLUMN IF NOT EXISTS "model"              TEXT,
  ADD COLUMN IF NOT EXISTS "integrationPackage" TEXT,
  ADD COLUMN IF NOT EXISTS "softwareVersion"    TEXT,
  ADD COLUMN IF NOT EXISTS "lastHeartbeatAt"    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "lastIpAddress"      TEXT,
  ADD COLUMN IF NOT EXISTS "firmwareVersion"    TEXT,
  ADD COLUMN IF NOT EXISTS "capabilities"       JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Index for heartbeat-based online/offline status queries
CREATE INDEX IF NOT EXISTS "ExternalDevice_organizationId_lastHeartbeatAt_idx"
  ON "ExternalDevice" ("organizationId", "lastHeartbeatAt");
