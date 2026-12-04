-- Migration 0087: AI Operational Risk Intelligence — data architecture
-- Establishes the persistent Risk Register, domain scoring, evidence linkage,
-- and preventative action tracking for the Risk Intelligence feature.
-- All tables default to disabled (risk_intelligence_enabled = false on Organization).
-- No changes to existing tables except adding one flag column to Organization.

-- ── Organization feature flag ─────────────────────────────────────────────────
ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "risk_intelligence_enabled" BOOLEAN NOT NULL DEFAULT false;

-- ── RiskFinding — persistent Risk Register entry ─────────────────────────────
-- Each finding has a stable dedupKey so re-runs update rather than duplicate.
-- status: OPEN | ACKNOWLEDGED | IN_REMEDIATION | RESOLVED | FALSE_POSITIVE
-- severity: CRITICAL | HIGH | MEDIUM | LOW | INFO
-- domain: SAFETY | EQUIPMENT_HEALTH | RESPONSE_PERFORMANCE | ESCALATION_PATTERN
--         | SOP_COMPLIANCE | DOCUMENTATION_QUALITY
CREATE TABLE IF NOT EXISTS "RiskFinding" (
  "id"               TEXT         NOT NULL PRIMARY KEY,
  "organizationId"   TEXT         NOT NULL,
  "locationId"       TEXT,
  "departmentId"     TEXT,

  "domain"           TEXT         NOT NULL,
  "subdomain"        TEXT,
  "dedupKey"         TEXT         NOT NULL,

  "title"            TEXT         NOT NULL,
  "description"      TEXT         NOT NULL,
  "severity"         TEXT         NOT NULL DEFAULT 'MEDIUM',
  "status"           TEXT         NOT NULL DEFAULT 'OPEN',

  "dataSufficient"   BOOLEAN      NOT NULL DEFAULT true,
  "dataPointCount"   INTEGER      NOT NULL DEFAULT 0,
  "confidenceScore"  DOUBLE PRECISION NOT NULL DEFAULT 1.0,

  "regulatoryRef"    TEXT,
  "regulatoryNote"   TEXT,

  "rawSignals"       JSONB        NOT NULL DEFAULT '{}',
  "formulaVersion"   INTEGER      NOT NULL DEFAULT 1,

  "firstDetectedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastReaffirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt"       TIMESTAMP(3),
  "suppressUntil"    TIMESTAMP(3),

  "acknowledgedById" TEXT,
  "acknowledgedAt"   TIMESTAMP(3),

  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "RiskFinding_orgId_dedupKey_key"
  ON "RiskFinding" ("organizationId", "dedupKey");

CREATE INDEX IF NOT EXISTS "RiskFinding_orgId_domain_idx"
  ON "RiskFinding" ("organizationId", "domain");

CREATE INDEX IF NOT EXISTS "RiskFinding_orgId_status_idx"
  ON "RiskFinding" ("organizationId", "status");

CREATE INDEX IF NOT EXISTS "RiskFinding_orgId_severity_idx"
  ON "RiskFinding" ("organizationId", "severity");

CREATE INDEX IF NOT EXISTS "RiskFinding_lastReaffirmedAt_idx"
  ON "RiskFinding" ("lastReaffirmedAt");

ALTER TABLE "RiskFinding"
  ADD CONSTRAINT "RiskFinding_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── RiskFindingEvidence — links findings to source entities ───────────────────
-- entityType: Issue | InjuryReport | MaintenanceLog | Asset
CREATE TABLE IF NOT EXISTS "RiskFindingEvidence" (
  "id"             TEXT         NOT NULL PRIMARY KEY,
  "findingId"      TEXT         NOT NULL,
  "entityType"     TEXT         NOT NULL,
  "entityId"       TEXT         NOT NULL,
  "relevanceNote"  TEXT,
  "capturedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "RiskFindingEvidence_findingId_idx"
  ON "RiskFindingEvidence" ("findingId");

CREATE UNIQUE INDEX IF NOT EXISTS "RiskFindingEvidence_findingId_entityType_entityId_key"
  ON "RiskFindingEvidence" ("findingId", "entityType", "entityId");

ALTER TABLE "RiskFindingEvidence"
  ADD CONSTRAINT "RiskFindingEvidence_findingId_fkey"
  FOREIGN KEY ("findingId") REFERENCES "RiskFinding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── RiskAssessment — point-in-time org-level snapshot ────────────────────────
-- triggerReason: cron | manual | demo
CREATE TABLE IF NOT EXISTS "RiskAssessment" (
  "id"                      TEXT         NOT NULL PRIMARY KEY,
  "organizationId"          TEXT         NOT NULL,
  "assessedAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "overallScore"            INTEGER,
  "scoredDomains"           INTEGER      NOT NULL DEFAULT 0,
  "insufficientDataDomains" INTEGER      NOT NULL DEFAULT 0,
  "totalFindings"           INTEGER      NOT NULL DEFAULT 0,
  "criticalFindings"        INTEGER      NOT NULL DEFAULT 0,
  "formulaVersion"          INTEGER      NOT NULL DEFAULT 1,
  "triggerReason"           TEXT         NOT NULL DEFAULT 'cron',
  "createdAt"               TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "RiskAssessment_orgId_assessedAt_idx"
  ON "RiskAssessment" ("organizationId", "assessedAt");

ALTER TABLE "RiskAssessment"
  ADD CONSTRAINT "RiskAssessment_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── RiskDomainScore — per-domain score within an assessment ──────────────────
CREATE TABLE IF NOT EXISTS "RiskDomainScore" (
  "id"             TEXT         NOT NULL PRIMARY KEY,
  "assessmentId"   TEXT         NOT NULL,
  "organizationId" TEXT         NOT NULL,
  "domain"         TEXT         NOT NULL,
  "score"          INTEGER,
  "dataSufficient" BOOLEAN      NOT NULL DEFAULT true,
  "dataPointCount" INTEGER      NOT NULL DEFAULT 0,
  "rawSignals"     JSONB        NOT NULL DEFAULT '{}',
  "formulaVersion" INTEGER      NOT NULL DEFAULT 1,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "RiskDomainScore_assessmentId_idx"
  ON "RiskDomainScore" ("assessmentId");

CREATE INDEX IF NOT EXISTS "RiskDomainScore_orgId_domain_idx"
  ON "RiskDomainScore" ("organizationId", "domain");

ALTER TABLE "RiskDomainScore"
  ADD CONSTRAINT "RiskDomainScore_assessmentId_fkey"
  FOREIGN KEY ("assessmentId") REFERENCES "RiskAssessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── RiskPreventiveAction — human-authorized corrective measures ──────────────
-- status: PROPOSED | APPROVED | IN_PROGRESS | COMPLETED | DEFERRED | REJECTED
CREATE TABLE IF NOT EXISTS "RiskPreventiveAction" (
  "id"                 TEXT         NOT NULL PRIMARY KEY,
  "organizationId"     TEXT         NOT NULL,
  "findingId"          TEXT         NOT NULL,

  "title"              TEXT         NOT NULL,
  "description"        TEXT,
  "status"             TEXT         NOT NULL DEFAULT 'PROPOSED',

  "proposedById"       TEXT,
  "authorizedById"     TEXT,
  "authorizedAt"       TIMESTAMP(3),
  "completedAt"        TIMESTAMP(3),
  "dueDate"            TIMESTAMP(3),

  "effectivenessScore" DOUBLE PRECISION,
  "effectivenessNote"  TEXT,
  "evaluatedAt"        TIMESTAMP(3),

  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "RiskPreventiveAction_orgId_idx"
  ON "RiskPreventiveAction" ("organizationId");

CREATE INDEX IF NOT EXISTS "RiskPreventiveAction_findingId_idx"
  ON "RiskPreventiveAction" ("findingId");

CREATE INDEX IF NOT EXISTS "RiskPreventiveAction_status_idx"
  ON "RiskPreventiveAction" ("status");

ALTER TABLE "RiskPreventiveAction"
  ADD CONSTRAINT "RiskPreventiveAction_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RiskPreventiveAction"
  ADD CONSTRAINT "RiskPreventiveAction_findingId_fkey"
  FOREIGN KEY ("findingId") REFERENCES "RiskFinding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
