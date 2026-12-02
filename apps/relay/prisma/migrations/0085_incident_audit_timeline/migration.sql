-- Migration 0085: Incident audit timeline + investigation fields
-- Adds IssueAuditEvent for structured immutable audit trail.
-- Adds investigation/verification fields to Issue.
-- All additive; no destructive changes.

-- ── IssueAuditEvent ───────────────────────────────────────────────────────────
-- Immutable structured audit events for incident audit timelines.
-- Distinct from IssueHistory (which tracks raw field diffs).
-- actorType: 'HUMAN' | 'SYSTEM' | 'ANONYMOUS'
-- eventType: see lib/issue-audit.ts for full enum

CREATE TABLE IF NOT EXISTS "IssueAuditEvent" (
  "id"             TEXT NOT NULL PRIMARY KEY,
  "issueId"        TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "eventType"      TEXT NOT NULL,
  "actorId"        TEXT,
  "actorName"      TEXT,
  "actorType"      TEXT NOT NULL DEFAULT 'HUMAN',
  "description"    TEXT NOT NULL,
  "previousValue"  TEXT,
  "newValue"       TEXT,
  "metadata"       JSONB,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "IssueAuditEvent_issueId_createdAt_idx"
  ON "IssueAuditEvent" ("issueId", "createdAt");

CREATE INDEX IF NOT EXISTS "IssueAuditEvent_organizationId_createdAt_idx"
  ON "IssueAuditEvent" ("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "IssueAuditEvent_eventType_idx"
  ON "IssueAuditEvent" ("eventType");

ALTER TABLE "IssueAuditEvent"
  ADD CONSTRAINT "IssueAuditEvent_issueId_fkey"
  FOREIGN KEY ("issueId") REFERENCES "Issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "IssueAuditEvent"
  ADD CONSTRAINT "IssueAuditEvent_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Investigation fields on Issue ─────────────────────────────────────────────
-- circumstancesDescription: detailed account of what happened
-- contributingFactors: factors that contributed (prose)
-- suspectedRootCause: before investigation confirmed (rootCause = confirmed)
-- containmentActions: immediate steps taken to limit impact
-- preventativeActions: steps to prevent recurrence
-- verifiedAt/verifiedById/verificationNote: resolution verification

ALTER TABLE "Issue"
  ADD COLUMN IF NOT EXISTS "circumstancesDescription" TEXT,
  ADD COLUMN IF NOT EXISTS "contributingFactors"      TEXT,
  ADD COLUMN IF NOT EXISTS "suspectedRootCause"       TEXT,
  ADD COLUMN IF NOT EXISTS "containmentActions"       TEXT,
  ADD COLUMN IF NOT EXISTS "preventativeActions"      TEXT,
  ADD COLUMN IF NOT EXISTS "verifiedAt"               TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verifiedById"             TEXT,
  ADD COLUMN IF NOT EXISTS "verificationNote"         TEXT;
