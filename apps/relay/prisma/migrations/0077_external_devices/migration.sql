-- Migration 0077: Industrial / External Device Models
-- Adds ExternalDevice and ExternalDeviceEvent for the Universal External Device
-- Reporting API, scanner prefix/suffix config on RegisteredDevice, and
-- externalDeviceId annotation on Issue.

-- ExternalDevice: Andon buttons, gateway boxes, MES adapters, time clocks, etc.
CREATE TABLE "ExternalDevice" (
  "id"                  TEXT NOT NULL,
  "organizationId"      TEXT NOT NULL,
  "name"                TEXT NOT NULL,
  "description"         TEXT,
  "deviceType"          TEXT NOT NULL DEFAULT 'OTHER',
  "locationId"          TEXT,
  "departmentId"        TEXT,
  "stationId"           TEXT,
  "tokenIndex"          TEXT NOT NULL,
  "tokenHash"           TEXT NOT NULL,
  "permittedCategories" JSONB NOT NULL DEFAULT '[]',
  "rateLimitPerMinute"  INTEGER NOT NULL DEFAULT 60,
  "isActive"            BOOLEAN NOT NULL DEFAULT true,
  "createdAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt"           TIMESTAMP(3),
  CONSTRAINT "ExternalDevice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExternalDevice_tokenIndex_key" ON "ExternalDevice"("tokenIndex");
CREATE INDEX "ExternalDevice_organizationId_isActive_idx" ON "ExternalDevice"("organizationId", "isActive");

ALTER TABLE "ExternalDevice"
  ADD CONSTRAINT "ExternalDevice_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE;

ALTER TABLE "ExternalDevice"
  ADD CONSTRAINT "ExternalDevice_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL;

ALTER TABLE "ExternalDevice"
  ADD CONSTRAINT "ExternalDevice_departmentId_fkey"
  FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL;

-- ExternalDeviceEvent: append-only audit log with idempotency enforcement
CREATE TABLE "ExternalDeviceEvent" (
  "id"              TEXT NOT NULL,
  "deviceId"        TEXT NOT NULL,
  "organizationId"  TEXT NOT NULL,
  "idempotencyKey"  TEXT NOT NULL,
  "payload"         JSONB NOT NULL,
  "createdIssueId"  TEXT,
  "outcome"         TEXT NOT NULL,
  "errorMessage"    TEXT,
  "ipAddress"       TEXT,
  "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExternalDeviceEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExternalDeviceEvent_deviceId_idempotencyKey_key"
  ON "ExternalDeviceEvent"("deviceId", "idempotencyKey");
CREATE INDEX "ExternalDeviceEvent_deviceId_createdAt_idx"
  ON "ExternalDeviceEvent"("deviceId", "createdAt");
CREATE INDEX "ExternalDeviceEvent_organizationId_createdAt_idx"
  ON "ExternalDeviceEvent"("organizationId", "createdAt");

ALTER TABLE "ExternalDeviceEvent"
  ADD CONSTRAINT "ExternalDeviceEvent_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "ExternalDevice"("id") ON DELETE CASCADE;

-- Scanner prefix/suffix per registered device (for keyboard-wedge RFID readers)
ALTER TABLE "RegisteredDevice"
  ADD COLUMN "scannerPrefix" TEXT,
  ADD COLUMN "scannerSuffix" TEXT;

-- External device annotation on Issue (nullable — set when submitted via ExternalDevice API)
ALTER TABLE "Issue"
  ADD COLUMN "externalDeviceId" TEXT;
