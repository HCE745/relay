-- Phase III: Preventative Actions, Effectiveness Monitoring, Assessment Lease
-- Adds expiring assessment lease, full action workflow, assignment integration,
-- effectiveness monitoring lifecycle, and synthetic Acme demo data.

-- ── Organization: replace indefinite boolean lock with expiring lease ─────────
ALTER TABLE "Organization"
  ADD COLUMN IF NOT EXISTS "riskAssessmentLeaseExpiresAt" TIMESTAMP(3);

-- ── RiskPreventiveAction: extend with full workflow fields ────────────────────
ALTER TABLE "RiskPreventiveAction"
  ADD COLUMN IF NOT EXISTS "source"               TEXT NOT NULL DEFAULT 'MANUAL',
  -- AI | MANUAL
  ADD COLUMN IF NOT EXISTS "aiRecommendation"     JSONB,
  -- AI-generated recommendation payload (title, description, rationale)
  ADD COLUMN IF NOT EXISTS "priority"             TEXT NOT NULL DEFAULT 'MEDIUM',
  -- CRITICAL | HIGH | MEDIUM | LOW
  ADD COLUMN IF NOT EXISTS "assigneeUserId"       TEXT,
  -- Relay user responsible for execution
  ADD COLUMN IF NOT EXISTS "assignmentId"         TEXT,
  -- Linked Relay Assignment id (once converted)
  ADD COLUMN IF NOT EXISTS "authorizationNote"    TEXT,
  ADD COLUMN IF NOT EXISTS "dismissedById"        TEXT,
  ADD COLUMN IF NOT EXISTS "dismissedAt"          TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "dismissalReason"      TEXT,
  ADD COLUMN IF NOT EXISTS "investigationRequested" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "investigationNote"    TEXT,
  ADD COLUMN IF NOT EXISTS "successCriteria"      TEXT,
  ADD COLUMN IF NOT EXISTS "monitoringPeriodDays" INTEGER;
  -- Additional status values stored as TEXT: AWAITING_AUTH | DISMISSED

CREATE INDEX IF NOT EXISTS "RiskPreventiveAction_assignmentId_idx"
  ON "RiskPreventiveAction" ("assignmentId");
CREATE INDEX IF NOT EXISTS "RiskPreventiveAction_assigneeUserId_idx"
  ON "RiskPreventiveAction" ("assigneeUserId");
CREATE INDEX IF NOT EXISTS "RiskPreventiveAction_priority_idx"
  ON "RiskPreventiveAction" ("priority");

-- ── RiskActionFinding: many-to-many (one action may span multiple findings) ───
CREATE TABLE IF NOT EXISTS "RiskActionFinding" (
  "id"             TEXT         NOT NULL,
  "actionId"       TEXT         NOT NULL,
  "findingId"      TEXT         NOT NULL,
  "organizationId" TEXT         NOT NULL,
  "isPrimary"      BOOLEAN      NOT NULL DEFAULT false,
  "linkedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "linkedById"     TEXT,
  CONSTRAINT "RiskActionFinding_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "RiskActionFinding_actionId_findingId_key"
  ON "RiskActionFinding" ("actionId", "findingId");
CREATE INDEX IF NOT EXISTS "RiskActionFinding_actionId_idx"
  ON "RiskActionFinding" ("actionId");
CREATE INDEX IF NOT EXISTS "RiskActionFinding_findingId_idx"
  ON "RiskActionFinding" ("findingId");
CREATE INDEX IF NOT EXISTS "RiskActionFinding_organizationId_idx"
  ON "RiskActionFinding" ("organizationId");

ALTER TABLE "RiskActionFinding"
  ADD CONSTRAINT "RiskActionFinding_actionId_fkey"
    FOREIGN KEY ("actionId") REFERENCES "RiskPreventiveAction" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "RiskActionFinding_findingId_fkey"
    FOREIGN KEY ("findingId") REFERENCES "RiskFinding" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- ── RiskEffectivenessRecord: full monitoring lifecycle per action ──────────────
CREATE TABLE IF NOT EXISTS "RiskEffectivenessRecord" (
  "id"                        TEXT         NOT NULL,
  "organizationId"            TEXT         NOT NULL,
  "actionId"                  TEXT         NOT NULL,
  "findingId"                 TEXT         NOT NULL,

  -- Context captured at authorization
  "originalCondition"         TEXT,
  "preInterventionBaseline"   JSONB,
  "authorizedIntervention"    TEXT,

  -- Monitoring lifecycle
  "monitoringStatus"          TEXT         NOT NULL DEFAULT 'NOT_YET_IMPLEMENTED',
  -- NOT_YET_IMPLEMENTED | IMPLEMENTATION_COMPLETED | AWAITING_VERIFICATION
  -- | UNDER_MONITORING | IMPROVEMENT_OBSERVED | NO_MEANINGFUL_IMPROVEMENT
  -- | RECURRENCE_DETECTED | INSUFFICIENT_EVIDENCE

  "implementationDate"        TIMESTAMP(3),
  "verificationDate"          TIMESTAMP(3),
  "monitoringPeriodDays"      INTEGER      NOT NULL DEFAULT 30,
  "monitoringPeriodEndsAt"    TIMESTAMP(3),

  -- Success criteria set by management
  "expectedImprovement"       TEXT,
  "measurableIndicators"      JSONB,
  "successCriteria"           TEXT,

  -- Observed outcomes
  "observedImprovement"       TEXT,
  "observedDeteriorationNote" TEXT,
  "recurrenceNote"            TEXT,
  "assessmentLimitationsNote" TEXT,

  -- Management verification
  "managementVerifiedById"    TEXT,
  "managementVerifiedAt"      TIMESTAMP(3),
  "managementVerificationNote" TEXT,

  "createdAt"                 TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"                 TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "RiskEffectivenessRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "RiskEffectivenessRecord_actionId_key"
  ON "RiskEffectivenessRecord" ("actionId");
CREATE INDEX IF NOT EXISTS "RiskEffectivenessRecord_organizationId_idx"
  ON "RiskEffectivenessRecord" ("organizationId");
CREATE INDEX IF NOT EXISTS "RiskEffectivenessRecord_findingId_idx"
  ON "RiskEffectivenessRecord" ("findingId");
CREATE INDEX IF NOT EXISTS "RiskEffectivenessRecord_monitoringStatus_idx"
  ON "RiskEffectivenessRecord" ("monitoringStatus");

ALTER TABLE "RiskEffectivenessRecord"
  ADD CONSTRAINT "RiskEffectivenessRecord_actionId_fkey"
    FOREIGN KEY ("actionId") REFERENCES "RiskPreventiveAction" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "RiskEffectivenessRecord_findingId_fkey"
    FOREIGN KEY ("findingId") REFERENCES "RiskFinding" ("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- ── Assignment: link to Risk Preventive Action ────────────────────────────────
ALTER TABLE "Assignment"
  ADD COLUMN IF NOT EXISTS "linkedRiskActionId" TEXT;

CREATE INDEX IF NOT EXISTS "Assignment_linkedRiskActionId_idx"
  ON "Assignment" ("linkedRiskActionId");

-- ── Synthetic demo data for Acme demo org ─────────────────────────────────────
-- Inserts demo actions covering each lifecycle stage so the Phase III UI
-- has realistic data to show immediately after deployment.
-- All data targets the Acme demo org only (WHERE "isDemo" = true).
-- [SYNTHETIC DEMO DATA — not real operational data]

DO $$
DECLARE
  v_org_id      TEXT;
  v_finding1_id TEXT;
  v_finding2_id TEXT;
  v_finding3_id TEXT;
  v_finding4_id TEXT;
  v_finding5_id TEXT;
  v_action1_id  TEXT;
  v_action2_id  TEXT;
  v_action3_id  TEXT;
  v_action4_id  TEXT;
  v_action5_id  TEXT;
  v_action6_id  TEXT;
  v_action7_id  TEXT;
  v_eff1_id     TEXT;
  v_eff2_id     TEXT;
BEGIN
  -- Target Acme demo org only
  SELECT id INTO v_org_id FROM "Organization" WHERE "isDemo" = true LIMIT 1;
  IF v_org_id IS NULL THEN RETURN; END IF;

  -- Use existing OPEN findings from the demo org (created by the assessment engine)
  SELECT id INTO v_finding1_id
    FROM "RiskFinding"
    WHERE "organizationId" = v_org_id AND "severity" = 'CRITICAL' AND "status" = 'OPEN'
    ORDER BY "firstDetectedAt" LIMIT 1;

  SELECT id INTO v_finding2_id
    FROM "RiskFinding"
    WHERE "organizationId" = v_org_id AND "severity" = 'HIGH' AND "status" = 'OPEN'
      AND id <> COALESCE(v_finding1_id, '')
    ORDER BY "firstDetectedAt" LIMIT 1;

  SELECT id INTO v_finding3_id
    FROM "RiskFinding"
    WHERE "organizationId" = v_org_id AND "severity" IN ('HIGH', 'MEDIUM') AND "status" = 'OPEN'
      AND id NOT IN (COALESCE(v_finding1_id, ''), COALESCE(v_finding2_id, ''))
    ORDER BY "firstDetectedAt" LIMIT 1;

  SELECT id INTO v_finding4_id
    FROM "RiskFinding"
    WHERE "organizationId" = v_org_id AND "status" = 'OPEN'
      AND id NOT IN (COALESCE(v_finding1_id, ''), COALESCE(v_finding2_id, ''), COALESCE(v_finding3_id, ''))
    ORDER BY "firstDetectedAt" LIMIT 1;

  SELECT id INTO v_finding5_id
    FROM "RiskFinding"
    WHERE "organizationId" = v_org_id AND "status" = 'OPEN'
      AND id NOT IN (
        COALESCE(v_finding1_id, ''), COALESCE(v_finding2_id, ''),
        COALESCE(v_finding3_id, ''), COALESCE(v_finding4_id, ''))
    ORDER BY "firstDetectedAt" LIMIT 1;

  -- Only proceed if we have at least 3 findings to work with
  IF v_finding1_id IS NULL OR v_finding2_id IS NULL OR v_finding3_id IS NULL THEN
    RETURN;
  END IF;

  -- ── Action 1: AI-generated, AWAITING_AUTH (pending manager approval) ─────────
  v_action1_id := gen_random_uuid()::TEXT;
  INSERT INTO "RiskPreventiveAction" (
    "id", "organizationId", "findingId", "source", "aiRecommendation",
    "title", "description", "status", "priority",
    "successCriteria", "monitoringPeriodDays",
    "createdAt", "updatedAt"
  ) VALUES (
    v_action1_id, v_org_id, v_finding1_id, 'AI',
    '{"rationale":"Pattern analysis detected 3 consecutive weeks of elevated incident frequency in this domain. Intervention recommended before next assessment cycle.","confidence":0.84}'::JSONB,
    '[DEMO] Implement structured pre-shift safety briefing protocol',
    'Establish a 10-minute structured safety briefing at shift start. Include review of open hazards, near-miss reports from prior shift, and confirmation of PPE compliance. Track attendance and completion.',
    'AWAITING_AUTH', 'HIGH',
    'Incident rate in this domain drops by 25% within 60 days of consistent implementation.',
    60, NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days'
  ) ON CONFLICT DO NOTHING;

  -- ── Action 2: APPROVED, waiting to be linked to an assignment ────────────────
  v_action2_id := gen_random_uuid()::TEXT;
  INSERT INTO "RiskPreventiveAction" (
    "id", "organizationId", "findingId", "source",
    "title", "description", "status", "priority",
    "authorizedAt", "authorizationNote",
    "dueDate", "successCriteria", "monitoringPeriodDays",
    "createdAt", "updatedAt"
  ) VALUES (
    v_action2_id, v_org_id, v_finding2_id, 'MANUAL',
    '[DEMO] Conduct equipment inspection for identified high-wear components',
    'Perform full inspection of flagged equipment units. Document condition, replace any components showing wear beyond acceptable threshold. Update maintenance log.',
    'APPROVED', 'HIGH',
    NOW() - INTERVAL '5 days',
    'Approved after reviewing 6 weeks of maintenance data. Equipment failure risk is elevated.',
    NOW() + INTERVAL '14 days',
    'Zero unplanned downtime events related to this equipment class within 90 days post-inspection.',
    90, NOW() - INTERVAL '7 days', NOW() - INTERVAL '5 days'
  ) ON CONFLICT DO NOTHING;

  -- ── Action 3: IN_PROGRESS (linked to a hypothetical assignment) ───────────────
  v_action3_id := gen_random_uuid()::TEXT;
  INSERT INTO "RiskPreventiveAction" (
    "id", "organizationId", "findingId", "source",
    "title", "description", "status", "priority",
    "authorizedAt", "authorizationNote",
    "dueDate", "successCriteria", "monitoringPeriodDays",
    "createdAt", "updatedAt"
  ) VALUES (
    v_action3_id, v_org_id, v_finding3_id, 'MANUAL',
    '[DEMO] Update SOP documentation for incident escalation pathway',
    'Review and revise escalation SOPs to reflect current org structure. Ensure all team leads have acknowledged updated procedures. Archive outdated versions.',
    'IN_PROGRESS', 'MEDIUM',
    NOW() - INTERVAL '10 days',
    'SOPs updated to reflect current org structure after audit revealed 3 outdated procedures.',
    NOW() + INTERVAL '7 days',
    '100% of team leads acknowledge updated SOPs within 30 days. Zero escalation routing errors in next assessment.',
    30, NOW() - INTERVAL '14 days', NOW() - INTERVAL '10 days'
  ) ON CONFLICT DO NOTHING;

  -- ── Action 4: COMPLETED with effectiveness record (IMPROVEMENT_OBSERVED) ──────
  v_action4_id := gen_random_uuid()::TEXT;
  INSERT INTO "RiskPreventiveAction" (
    "id", "organizationId", "findingId", "source",
    "title", "description", "status", "priority",
    "authorizedAt", "authorizationNote",
    "completedAt", "dueDate",
    "successCriteria", "monitoringPeriodDays",
    "createdAt", "updatedAt"
  ) VALUES (
    v_action4_id, v_org_id, COALESCE(v_finding4_id, v_finding1_id), 'AI',
    '[DEMO] Deploy near-miss reporting kiosk at facility entrance',
    'Install and configure digital reporting kiosk. Train all staff on submission process. Set up automated routing to safety coordinator.',
    'COMPLETED', 'MEDIUM',
    NOW() - INTERVAL '45 days',
    'Near-miss reporting was at critically low levels. Kiosk deployment intended to increase report submission.',
    NOW() - INTERVAL '15 days', NOW() - INTERVAL '15 days',
    'Near-miss submissions increase by 40% within 60 days, indicating improved reporting culture.',
    60, NOW() - INTERVAL '50 days', NOW() - INTERVAL '15 days'
  ) ON CONFLICT DO NOTHING;

  -- Effectiveness record for action 4
  v_eff1_id := gen_random_uuid()::TEXT;
  INSERT INTO "RiskEffectivenessRecord" (
    "id", "organizationId", "actionId", "findingId",
    "originalCondition",
    "preInterventionBaseline",
    "authorizedIntervention",
    "monitoringStatus",
    "implementationDate", "verificationDate",
    "monitoringPeriodDays", "monitoringPeriodEndsAt",
    "expectedImprovement",
    "measurableIndicators",
    "successCriteria",
    "observedImprovement",
    "managementVerifiedAt",
    "managementVerificationNote",
    "createdAt", "updatedAt"
  ) VALUES (
    v_eff1_id, v_org_id, v_action4_id, COALESCE(v_finding4_id, v_finding1_id),
    'Near-miss submissions averaged 0.4 per week over 6 weeks prior to intervention. Industry benchmark is 2-4 per week for facilities of this size.',
    '{"weeklySubmissions":0.4,"reportingRatePerHeadcount":0.008,"benchmarkRate":0.025}'::JSONB,
    'Digital reporting kiosk installed at facility entrance; staff training completed 2026-10-28.',
    'IMPROVEMENT_OBSERVED',
    NOW() - INTERVAL '45 days', NOW() - INTERVAL '20 days',
    60, NOW() - INTERVAL '45 days' + INTERVAL '60 days',
    '40% increase in near-miss submissions over baseline within 60 days',
    '["weekly_submission_count","unique_submitters","submission_to_resolution_time"]'::JSONB,
    'Near-miss submissions increase by 40% within 60 days, indicating improved reporting culture.',
    'Near-miss submissions increased from 0.4/week to 1.1/week (175% increase) over 30-day post-installation period. Exceeds the 40% improvement target. Reporting rate now at 0.022 per headcount vs 0.025 benchmark.',
    NOW() - INTERVAL '5 days',
    'Improvement verified against 4-week rolling average. Recommend continuing to monitor for 30 more days before closing finding.',
    NOW() - INTERVAL '45 days', NOW() - INTERVAL '5 days'
  ) ON CONFLICT DO NOTHING;

  -- ── Action 5: DISMISSED with documented reason ────────────────────────────────
  v_action5_id := gen_random_uuid()::TEXT;
  INSERT INTO "RiskPreventiveAction" (
    "id", "organizationId", "findingId", "source", "aiRecommendation",
    "title", "description", "status", "priority",
    "dismissedAt", "dismissalReason",
    "createdAt", "updatedAt"
  ) VALUES (
    v_action5_id, v_org_id, COALESCE(v_finding5_id, v_finding2_id), 'AI',
    '{"rationale":"Statistical pattern suggests possible gap in regulatory documentation coverage.","confidence":0.61}'::JSONB,
    '[DEMO] Engage external compliance consultant for regulatory gap analysis',
    'Commission third-party review of regulatory documentation completeness. Estimated cost $8,000-$12,000.',
    'DISMISSED', 'LOW',
    NOW() - INTERVAL '8 days',
    'Internal review completed 2026-11-28 by compliance team. No actual gaps found — the AI flagged a documentation formatting issue that was already resolved by an internal audit in October. External consultant engagement not warranted at this time. Will reassess if finding recurs in next assessment.',
    NOW() - INTERVAL '20 days', NOW() - INTERVAL '8 days'
  ) ON CONFLICT DO NOTHING;

  -- ── Action 6: PROPOSED manual action (just submitted, awaiting progression) ───
  v_action6_id := gen_random_uuid()::TEXT;
  INSERT INTO "RiskPreventiveAction" (
    "id", "organizationId", "findingId", "source",
    "title", "description", "status", "priority",
    "investigationRequested", "investigationNote",
    "dueDate", "createdAt", "updatedAt"
  ) VALUES (
    v_action6_id, v_org_id, v_finding1_id, 'MANUAL',
    '[DEMO] Conduct root-cause analysis on recurring escalation pattern',
    'Convene cross-functional team to perform structured RCA on the escalation pattern identified over the last three assessment cycles. Document contributing factors and systemic causes.',
    'PROPOSED', 'CRITICAL',
    true,
    'Need data from last 3 assessment cycles to confirm whether this is a new pattern or a continuation of the Q3 incident cluster. Requesting additional data before moving to authorization.',
    NOW() + INTERVAL '21 days',
    NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day'
  ) ON CONFLICT DO NOTHING;

  -- ── Action 7: COMPLETED with RECURRENCE_DETECTED effectiveness record ─────────
  v_action7_id := gen_random_uuid()::TEXT;
  INSERT INTO "RiskPreventiveAction" (
    "id", "organizationId", "findingId", "source",
    "title", "description", "status", "priority",
    "authorizedAt", "completedAt",
    "successCriteria", "monitoringPeriodDays",
    "createdAt", "updatedAt"
  ) VALUES (
    v_action7_id, v_org_id, v_finding2_id, 'MANUAL',
    '[DEMO] Reinforce response time standards with on-call team',
    'Conduct targeted coaching session with on-call team on response time protocols. Review case load distribution. Adjust on-call rotation if coverage gaps identified.',
    'COMPLETED', 'HIGH',
    NOW() - INTERVAL '90 days', NOW() - INTERVAL '65 days',
    'P1 response time compliance rate reaches 90% within 30 days of coaching completion.',
    30, NOW() - INTERVAL '95 days', NOW() - INTERVAL '65 days'
  ) ON CONFLICT DO NOTHING;

  -- Effectiveness record with recurrence detected
  v_eff2_id := gen_random_uuid()::TEXT;
  INSERT INTO "RiskEffectivenessRecord" (
    "id", "organizationId", "actionId", "findingId",
    "originalCondition",
    "preInterventionBaseline",
    "authorizedIntervention",
    "monitoringStatus",
    "implementationDate", "verificationDate",
    "monitoringPeriodDays", "monitoringPeriodEndsAt",
    "expectedImprovement",
    "measurableIndicators",
    "successCriteria",
    "observedImprovement",
    "recurrenceNote",
    "assessmentLimitationsNote",
    "createdAt", "updatedAt"
  ) VALUES (
    v_eff2_id, v_org_id, v_action7_id, v_finding2_id,
    'P1 response time compliance rate at 71% over 8-week measurement window, below 90% threshold.',
    '{"p1ComplianceRate":0.71,"avgResponseTimeMinutes":47,"targetResponseTimeMinutes":30,"weeklyMeasurementWindow":8}'::JSONB,
    'Targeted coaching with on-call team completed 2026-09-04. Rotation adjusted to reduce per-person case load.',
    'RECURRENCE_DETECTED',
    NOW() - INTERVAL '90 days', NOW() - INTERVAL '60 days',
    30, NOW() - INTERVAL '90 days' + INTERVAL '30 days',
    'P1 response time compliance reaches 90% within 30 days',
    '["p1_compliance_rate","avg_response_time_minutes","on_call_coverage_gaps"]'::JSONB,
    'P1 response time compliance rate reaches 90% within 30 days of coaching completion.',
    'Compliance rate improved to 91% in weeks 1-4 post-intervention. Finding was marked for monitoring.',
    'Compliance rate dropped back to 74% in weeks 5-8 as coaching effect waned. Root cause appears to be understaffing rather than awareness — coaching is insufficient. Structural change needed.',
    'Note: assessment covers a rolling window; short-term interventions may show improvement that does not persist across assessment cycles.',
    NOW() - INTERVAL '90 days', NOW() - INTERVAL '20 days'
  ) ON CONFLICT DO NOTHING;

  -- ── Back-populate RiskActionFinding join records for actions where finding is set
  INSERT INTO "RiskActionFinding" ("id", "actionId", "findingId", "organizationId", "isPrimary", "linkedAt")
  SELECT
    gen_random_uuid()::TEXT,
    a."id",
    a."findingId",
    a."organizationId",
    true,
    a."createdAt"
  FROM "RiskPreventiveAction" a
  WHERE a."organizationId" = v_org_id
    AND a."findingId" IS NOT NULL
  ON CONFLICT ("actionId", "findingId") DO NOTHING;

END $$;
