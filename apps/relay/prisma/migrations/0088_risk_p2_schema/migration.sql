-- Phase I corrections + Phase II schema additions for Risk Intelligence
-- Phase I: STALE lifecycle, history events, concurrency guards
-- Phase II: assessment status/AI fields, Phase I scoring direction corrected (FORMULA_VERSION=2)

-- ── RiskFinding: Phase I correction fields ────────────────────────────────────
ALTER TABLE "RiskFinding"
  ADD COLUMN IF NOT EXISTS "staleSince"               TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastDetectedAssessmentId" TEXT;

-- ── RiskAssessment: Phase II fields ──────────────────────────────────────────
ALTER TABLE "RiskAssessment"
  ADD COLUMN IF NOT EXISTS "assessmentStatus" TEXT NOT NULL DEFAULT 'COMPLETE',
  ADD COLUMN IF NOT EXISTS "aiTokensUsed"     INTEGER,
  ADD COLUMN IF NOT EXISTS "aiInterpretation" JSONB;

-- ── Organization: concurrency + scheduling ───────────────────────────────────
ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "riskAssessmentInProgress" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "lastRiskAssessmentAt"     TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "nextRiskAssessmentAt"     TIMESTAMP(3);

-- ── RiskFindingHistoryEvent: immutable status-change log ─────────────────────
CREATE TABLE IF NOT EXISTS "RiskFindingHistoryEvent" (
  "id"             TEXT         NOT NULL,
  "findingId"      TEXT         NOT NULL,
  "organizationId" TEXT         NOT NULL,
  "fromStatus"     TEXT         NOT NULL,
  "toStatus"       TEXT         NOT NULL,
  "actorId"        TEXT,
  "actorName"      TEXT,
  "actorType"      TEXT         NOT NULL DEFAULT 'HUMAN',
  "note"           TEXT,
  "assessmentId"   TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RiskFindingHistoryEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "RiskFindingHistoryEvent_findingId_idx"
  ON "RiskFindingHistoryEvent" ("findingId");
CREATE INDEX IF NOT EXISTS "RiskFindingHistoryEvent_organizationId_idx"
  ON "RiskFindingHistoryEvent" ("organizationId");

ALTER TABLE "RiskFindingHistoryEvent"
  ADD CONSTRAINT "RiskFindingHistoryEvent_findingId_fkey"
  FOREIGN KEY ("findingId") REFERENCES "RiskFinding" ("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Enable Risk Intelligence for Acme demo org and schedule first assessment ──
UPDATE "Organization"
  SET "risk_intelligence_enabled" = true,
      "nextRiskAssessmentAt"      = NOW()
  WHERE "isDemo" = true
    AND "risk_intelligence_enabled" = false;
