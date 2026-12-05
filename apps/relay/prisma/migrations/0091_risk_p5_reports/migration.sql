-- Phase V: Comprehensive Risk Reporting — schema additions and demo data seed
-- No destructive changes. All new columns have defaults.
-- Demo data targets the Acme demo org only (WHERE "isDemo" = true).

-- ── RiskEffectivenessRecord: observed outcome field ───────────────────────────
-- Adds a plain-text summary field for observed improvement outcome to surface
-- in Preventative Action & Effectiveness reports.
ALTER TABLE "RiskEffectivenessRecord"
  ADD COLUMN IF NOT EXISTS "observedOutcomeSummary" TEXT;

-- ── Synthetic Acme demo data for Phase V ─────────────────────────────────────
-- Seeds a complete RiskAssessment + RiskDomainScore + RiskFinding set so the
-- Assessments & Reports page always has data to generate all 5 report types from.
-- [SYNTHETIC DEMO DATA — not real operational data]

DO $$
DECLARE
  v_org_id      TEXT;
  v_loc_id      TEXT;
  v_asmt_id     TEXT  := 'demo_ra_p5_001';
  v_rf1         TEXT  := 'demo_rf_p5_safety';
  v_rf2         TEXT  := 'demo_rf_p5_equip';
  v_rf3         TEXT  := 'demo_rf_p5_resp';
  v_rf4         TEXT  := 'demo_rf_p5_sop';
  v_rf5         TEXT  := 'demo_rf_p5_docs';
  v_rf6         TEXT  := 'demo_rf_p5_recur';
  v_action1     TEXT  := 'demo_act_p5_1';
  v_action2     TEXT  := 'demo_act_p5_2';
  v_action3     TEXT  := 'demo_act_p5_3';
  v_eff1        TEXT  := 'demo_eff_p5_1';
BEGIN
  -- Target Acme demo org only
  SELECT id INTO v_org_id FROM "Organization" WHERE "isDemo" = true LIMIT 1;
  IF v_org_id IS NULL THEN RETURN; END IF;

  -- Get a location for facility report demo
  SELECT id INTO v_loc_id FROM "Location" WHERE "organizationId" = v_org_id LIMIT 1;

  -- Skip if demo assessment already exists
  IF EXISTS (SELECT 1 FROM "RiskAssessment" WHERE id = v_asmt_id) THEN RETURN; END IF;

  -- ── RiskAssessment ─────────────────────────────────────────────────────────
  -- [SYNTHETIC DEMO DATA]
  INSERT INTO "RiskAssessment" (
    "id", "organizationId", "assessedAt", "overallScore",
    "scoredDomains", "insufficientDataDomains",
    "totalFindings", "criticalFindings",
    "assessmentStatus", "triggerReason", "formulaVersion",
    "aiInterpretation", "aiTokensUsed",
    "createdAt"
  ) VALUES (
    v_asmt_id, v_org_id, NOW() - INTERVAL '3 days', 62,
    8, 3,
    6, 1,
    'COMPLETE', 'demo', 2,
    '{"executiveSummary":"[SYNTHETIC DEMO DATA] This demonstration assessment identified elevated operational risk across safety and equipment health domains. Response performance metrics show improvement opportunity, with 3 open findings linked to equipment reliability. The organization should prioritize the critical safety finding and review SOP documentation currency.","patterns":["[DEMO] Recurring equipment alerts in Assembly Line 2 suggest a maintenance gap.","[DEMO] SOP acknowledgment rate has declined 12% over the assessed period.","[DEMO] Response time to safety-category issues exceeds the 4-hour target in 2 of 5 facilities."],"confidence":"MODERATE — based on synthetic demonstration data","dataLimitations":["This is SYNTHETIC DEMO DATA — not real operational data.","Findings do not reflect actual compliance status."]}'::JSONB,
    847,
    NOW() - INTERVAL '3 days'
  ) ON CONFLICT DO NOTHING;

  -- ── RiskDomainScore (11 domains) ───────────────────────────────────────────
  -- [SYNTHETIC DEMO DATA]
  INSERT INTO "RiskDomainScore" (
    "id", "assessmentId", "organizationId", "domain",
    "score", "dataSufficient", "dataPointCount", "rawSignals", "formulaVersion",
    "createdAt"
  ) VALUES
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'SAFETY',                 71, true,  48, '{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days'),
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'EQUIPMENT_HEALTH',       68, true,  124,'{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days'),
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'RESPONSE_PERFORMANCE',   55, true,  312,'{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days'),
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'ESCALATION_PATTERN',     40, true,  87, '{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days'),
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'SOP_COMPLIANCE',         63, true,  201,'{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days'),
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'DOCUMENTATION_QUALITY',  58, true,  156,'{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days'),
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'PRODUCTION_CONTINUITY',  72, true,  89, '{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days'),
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'RECURRING_INCIDENTS',    61, true,  43, '{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days'),
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'FACILITY_INFRASTRUCTURE',NULL, false, 0, '{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days'),
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'EMPLOYEE_VOICE',         NULL, false, 0, '{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days'),
    (gen_random_uuid()::TEXT, v_asmt_id, v_org_id, 'REGULATORY_AWARENESS',   NULL, false, 0, '{"windowDays":90}'::JSONB, 2, NOW() - INTERVAL '3 days')
  ON CONFLICT DO NOTHING;

  -- ── RiskFinding records ────────────────────────────────────────────────────
  -- [SYNTHETIC DEMO DATA — not real compliance findings]

  INSERT INTO "RiskFinding" (
    "id", "organizationId", "locationId",
    "domain", "subdomain", "dedupKey",
    "title", "description", "severity", "status",
    "dataSufficient", "dataPointCount", "confidenceScore",
    "regulatoryRef", "rawSignals", "formulaVersion",
    "firstDetectedAt", "lastReaffirmedAt", "lastDetectedAssessmentId",
    "createdAt", "updatedAt"
  ) VALUES (
    v_rf1, v_org_id, v_loc_id,
    'SAFETY', 'injury_rate', v_org_id || ':SAFETY:injury_rate:demo',
    '[DEMO] Elevated injury rate — 3 recordable incidents in 90-day window',
    '[SYNTHETIC DEMO DATA] Statistical analysis detected an elevated injury report rate relative to benchmark. Three reportable incidents were logged in the analysis window. This pattern warrants management review to determine contributing factors and assess whether existing safety protocols are being consistently followed.',
    'CRITICAL', 'OPEN',
    true, 3, 0.82,
    NULL, '{"windowDays":90,"injuryCount":3,"source":"demo"}'::JSONB, 2,
    NOW() - INTERVAL '10 days', NOW() - INTERVAL '3 days', v_asmt_id,
    NOW() - INTERVAL '10 days', NOW() - INTERVAL '3 days'
  ),
  (
    v_rf2, v_org_id, v_loc_id,
    'EQUIPMENT_HEALTH', 'breakdown_frequency', v_org_id || ':EQUIPMENT_HEALTH:breakdown_frequency:demo',
    '[DEMO] Recurring equipment breakdowns — Assembly Line 2',
    '[SYNTHETIC DEMO DATA] Equipment failure rate on Assembly Line 2 has exceeded the 90-day benchmark by 2.4x. Five unplanned downtime events were recorded. Root cause analysis has not been documented for 3 of the 5 events, limiting preventive maintenance planning.',
    'HIGH', 'IN_REMEDIATION',
    true, 5, 0.88,
    NULL, '{"windowDays":90,"breakdownCount":5,"source":"demo"}'::JSONB, 2,
    NOW() - INTERVAL '15 days', NOW() - INTERVAL '3 days', v_asmt_id,
    NOW() - INTERVAL '15 days', NOW() - INTERVAL '3 days'
  ),
  (
    v_rf3, v_org_id, NULL,
    'RESPONSE_PERFORMANCE', 'tta_breach', v_org_id || ':RESPONSE_PERFORMANCE:tta_breach:demo',
    '[DEMO] Time-to-acknowledgment exceeds 4-hour target for safety issues',
    '[SYNTHETIC DEMO DATA] Mean time to acknowledgment for safety-category issues is 6.2 hours, exceeding the 4-hour operational target. This pattern affects 23% of open safety issues in the analysis window.',
    'HIGH', 'OPEN',
    true, 23, 0.76,
    NULL, '{"windowDays":90,"mean_tta_hours":6.2,"source":"demo"}'::JSONB, 2,
    NOW() - INTERVAL '8 days', NOW() - INTERVAL '3 days', v_asmt_id,
    NOW() - INTERVAL '8 days', NOW() - INTERVAL '3 days'
  ),
  (
    v_rf4, v_org_id, NULL,
    'SOP_COMPLIANCE', 'violation_rate', v_org_id || ':SOP_COMPLIANCE:violation_rate:demo',
    '[DEMO] SOP violation rate elevated — 12 violations in 90 days',
    '[SYNTHETIC DEMO DATA] SOP violation frequency is elevated at 12 documented violations in the analysis window. Equipment-category SOPs account for 7 of the 12 violations. SOP acknowledgment rate has declined compared to prior period.',
    'MEDIUM', 'ACKNOWLEDGED',
    true, 12, 0.79,
    NULL, '{"windowDays":90,"violationCount":12,"source":"demo"}'::JSONB, 2,
    NOW() - INTERVAL '12 days', NOW() - INTERVAL '3 days', v_asmt_id,
    NOW() - INTERVAL '12 days', NOW() - INTERVAL '3 days'
  ),
  (
    v_rf5, v_org_id, NULL,
    'DOCUMENTATION_QUALITY', 'root_cause_rate', v_org_id || ':DOCUMENTATION_QUALITY:root_cause_rate:demo',
    '[DEMO] Root-cause documentation incomplete — 34% of resolved issues',
    '[SYNTHETIC DEMO DATA] Root-cause documentation is absent for 34% of resolved issues in the analysis window. This gap limits the organization''s ability to identify patterns and implement targeted preventive measures.',
    'MEDIUM', 'OPEN',
    true, 41, 0.71,
    NULL, '{"windowDays":90,"incomplete_rate":0.34,"source":"demo"}'::JSONB, 2,
    NOW() - INTERVAL '5 days', NOW() - INTERVAL '3 days', v_asmt_id,
    NOW() - INTERVAL '5 days', NOW() - INTERVAL '3 days'
  ),
  (
    v_rf6, v_org_id, v_loc_id,
    'RECURRING_INCIDENTS', 'location_pattern', v_org_id || ':RECURRING_INCIDENTS:location_pattern:demo',
    '[DEMO] Repeated incidents at same location — 4 events in 90 days',
    '[SYNTHETIC DEMO DATA] Four incidents occurred at the same facility location within the 90-day window. This clustering pattern may indicate an unresolved environmental, equipment, or workflow factor at that location.',
    'MEDIUM', 'OPEN',
    true, 4, 0.73,
    NULL, '{"windowDays":90,"recurrenceCount":4,"source":"demo"}'::JSONB, 2,
    NOW() - INTERVAL '7 days', NOW() - INTERVAL '3 days', v_asmt_id,
    NOW() - INTERVAL '7 days', NOW() - INTERVAL '3 days'
  )
  ON CONFLICT DO NOTHING;

  -- ── Preventive actions for the demo findings ───────────────────────────────
  -- [SYNTHETIC DEMO DATA]
  INSERT INTO "RiskPreventiveAction" (
    "id", "organizationId", "findingId", "source",
    "title", "description", "status", "priority",
    "authorizedAt", "authorizationNote",
    "dueDate", "completedAt",
    "successCriteria", "monitoringPeriodDays",
    "createdAt", "updatedAt"
  ) VALUES (
    v_action1, v_org_id, v_rf1, 'AI',
    '[DEMO] Conduct safety investigation and implement structured pre-shift briefing',
    '[SYNTHETIC DEMO DATA] Investigate the 3 recordable incidents to identify common contributing factors. Implement structured daily pre-shift safety briefing protocol including PPE verification and hazard acknowledgment.',
    'AWAITING_AUTH', 'HIGH',
    NULL, NULL,
    NOW() + INTERVAL '7 days', NULL,
    'Zero recordable incidents in 60-day post-implementation window.',
    60,
    NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days'
  ),
  (
    v_action2, v_org_id, v_rf2, 'MANUAL',
    '[DEMO] Complete root-cause analysis and preventive maintenance schedule update',
    '[SYNTHETIC DEMO DATA] Document root-cause analysis for the 3 unanalyzed breakdown events. Update the preventive maintenance schedule for Assembly Line 2 based on failure patterns.',
    'COMPLETED', 'HIGH',
    NOW() - INTERVAL '10 days',
    'Approved after reviewing breakdown logs.',
    NULL, NOW() - INTERVAL '2 days',
    'Zero unplanned downtime events in 90-day post-maintenance window.',
    90,
    NOW() - INTERVAL '12 days', NOW() - INTERVAL '2 days'
  ),
  (
    v_action3, v_org_id, v_rf4, 'MANUAL',
    '[DEMO] Review and re-acknowledge equipment SOPs with all operators',
    '[SYNTHETIC DEMO DATA] Schedule SOP review sessions for all operators on equipment-category SOPs. Document completion and re-acknowledgment.',
    'IN_PROGRESS', 'MEDIUM',
    NOW() - INTERVAL '5 days',
    'Approved to address declining SOP acknowledgment rate.',
    NOW() + INTERVAL '10 days', NULL,
    'SOP acknowledgment rate returns to 95%+ within 30 days.',
    30,
    NOW() - INTERVAL '6 days', NOW() - INTERVAL '5 days'
  )
  ON CONFLICT DO NOTHING;

  -- ── Effectiveness record for the completed action ──────────────────────────
  -- [SYNTHETIC DEMO DATA]
  INSERT INTO "RiskEffectivenessRecord" (
    "id", "organizationId", "actionId", "findingId",
    "originalCondition", "authorizedIntervention",
    "monitoringStatus", "implementationDate", "monitoringPeriodDays",
    "expectedImprovement", "successCriteria",
    "observedImprovement",
    "createdAt", "updatedAt"
  ) VALUES (
    v_eff1, v_org_id, v_action2, v_rf2,
    '[DEMO] 5 unplanned breakdown events; 3 missing root-cause analyses',
    '[DEMO] Completed root-cause analysis for all 3 unanalyzed events; updated PM schedule',
    'IMPROVEMENT_OBSERVED',
    NOW() - INTERVAL '8 days',
    90,
    'Zero unplanned downtime in Assembly Line 2 within 90-day window',
    'Zero unplanned downtime events in 90-day post-maintenance window.',
    '[SYNTHETIC DEMO DATA] No unplanned downtime events recorded in the 2 weeks following maintenance schedule update. Root-cause analysis completed for all 3 previously unanalyzed events.',
    NOW() - INTERVAL '8 days', NOW() - INTERVAL '2 days'
  ) ON CONFLICT DO NOTHING;

END$$;
