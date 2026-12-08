-- Migration 0093: Station licensing + Risk Intelligence add-on
-- 1. Add stationLimit to Organization — licensed shared-station kiosks (null = plan default)
-- 2. Add stationWorkforceLimit to Organization — max workforce for station-based orgs
-- 3. Add risk_intelligence_addon_enabled — tracks Essentials risk intel add-on purchase

ALTER TABLE "Organization" ADD COLUMN "stationLimit"                   INTEGER;
ALTER TABLE "Organization" ADD COLUMN "stationWorkforceLimit"          INTEGER;
ALTER TABLE "Organization" ADD COLUMN "risk_intelligence_addon_enabled" BOOLEAN NOT NULL DEFAULT false;
