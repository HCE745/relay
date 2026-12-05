-- Phase IV: Authoritative Regulatory Intelligence
-- Creates the verified regulatory reference library and extends RiskFinding
-- with structured regulatory metadata. Demo findings scoped to isDemo=true only.
--
-- Reference data: verified against eCFR and OSHA.gov as of 2026-10-01.
-- See: https://www.ecfr.gov/current/title-29  |  https://www.osha.gov/laws-regs
-- Do NOT populate references using AI-generated citations.

-- ── 1. RegulatoryReference — the library of verified standards ───────────────

CREATE TABLE IF NOT EXISTS "RegulatoryReference" (
  "id"                              TEXT NOT NULL,
  "country"                         TEXT NOT NULL DEFAULT 'US',
  "jurisdiction"                    TEXT NOT NULL DEFAULT 'FEDERAL',
  "jurisdictionType"                TEXT NOT NULL DEFAULT 'FEDERAL_OSHA',
  "regulatoryAuthority"             TEXT NOT NULL,
  "industryApplicability"           TEXT NOT NULL DEFAULT 'GENERAL_INDUSTRY',
  "standardIdentifier"              TEXT NOT NULL,
  "officialTitle"                   TEXT NOT NULL,
  "requirementSummary"              TEXT NOT NULL,
  "applicabilityConditions"         TEXT NOT NULL,
  "relevantOperationalCircumstances" TEXT NOT NULL,
  "officialSourceUrl"               TEXT NOT NULL,
  "secondarySourceUrl"              TEXT,
  "relatedDomains"                  TEXT NOT NULL,
  "effectiveDate"                   TIMESTAMP(3),
  "lastVerifiedAt"                  TIMESTAMP(3) NOT NULL,
  "referenceVersion"                TEXT NOT NULL DEFAULT '1.0',
  "verificationStatus"              TEXT NOT NULL DEFAULT 'VERIFIED',
  "isSuperseded"                    BOOLEAN NOT NULL DEFAULT false,
  "supersededById"                  TEXT,
  "dedupTag"                        TEXT NOT NULL,
  "notes"                           TEXT,
  "createdAt"                       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"                       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RegulatoryReference_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "RegulatoryReference_dedupTag_key"
  ON "RegulatoryReference"("dedupTag");

CREATE INDEX IF NOT EXISTS "RegulatoryReference_jurisdiction_industry_idx"
  ON "RegulatoryReference"("jurisdiction", "industryApplicability");

CREATE INDEX IF NOT EXISTS "RegulatoryReference_verificationStatus_idx"
  ON "RegulatoryReference"("verificationStatus");

-- ── 2. RegulatoryReferenceVersion — audit trail of changes ──────────────────

CREATE TABLE IF NOT EXISTS "RegulatoryReferenceVersion" (
  "id"                TEXT NOT NULL,
  "referenceId"       TEXT NOT NULL,
  "version"           TEXT NOT NULL,
  "changeDescription" TEXT NOT NULL,
  "content"           JSONB NOT NULL,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById"       TEXT,
  CONSTRAINT "RegulatoryReferenceVersion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "RegulatoryReferenceVersion_referenceId_idx"
  ON "RegulatoryReferenceVersion"("referenceId");

-- ── 3. Extend RiskFinding with regulatory metadata ──────────────────────────

ALTER TABLE "RiskFinding"
  ADD COLUMN IF NOT EXISTS "regulatoryReferenceId"       TEXT,
  ADD COLUMN IF NOT EXISTS "jurisdictionCode"            TEXT,
  ADD COLUMN IF NOT EXISTS "missingInformation"          TEXT,
  ADD COLUMN IF NOT EXISTS "potentialConsequences"       TEXT,
  ADD COLUMN IF NOT EXISTS "assessmentLimitationsNote"   TEXT,
  ADD COLUMN IF NOT EXISTS "regulatoryManagementStatus"  TEXT DEFAULT 'PENDING_REVIEW',
  ADD COLUMN IF NOT EXISTS "regulatoryManagementNote"    TEXT,
  ADD COLUMN IF NOT EXISTS "regulatoryReviewedAt"        TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "regulatoryReviewedById"      TEXT;

CREATE INDEX IF NOT EXISTS "RiskFinding_regulatoryReferenceId_idx"
  ON "RiskFinding"("regulatoryReferenceId")
  WHERE "regulatoryReferenceId" IS NOT NULL;

-- ── 4. Seed verified regulatory reference library ───────────────────────────
-- Source verification: all standard identifiers and URLs confirmed against
-- eCFR (https://www.ecfr.gov) and OSHA.gov as of 2026-10-01.
-- Jurisdiction: US Federal (OSHA) General Industry only.
-- State-plan states may have different or stricter requirements.

INSERT INTO "RegulatoryReference" (
  "id", "country", "jurisdiction", "jurisdictionType", "regulatoryAuthority",
  "industryApplicability", "standardIdentifier", "officialTitle",
  "requirementSummary", "applicabilityConditions", "relevantOperationalCircumstances",
  "officialSourceUrl", "secondarySourceUrl", "relatedDomains",
  "lastVerifiedAt", "referenceVersion", "verificationStatus", "isSuperseded",
  "dedupTag", "notes", "updatedAt"
) VALUES

-- 1904: Recordkeeping
(
  'rr_1904', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1904',
  'Recording and Reporting Occupational Injuries and Illnesses',
  'Requires covered employers to record and report work-related injuries and illnesses. Includes requirements for the OSHA 300 Log, OSHA 301 Incident Report, and OSHA 300A Annual Summary. Certain low-hazard industries listed in Appendix A to Subpart B are partially exempt from routine recordkeeping. All employers must report to OSHA any work-related fatality within 8 hours, and any in-patient hospitalization, amputation, or loss of an eye within 24 hours.',
  'Applies to employers with 11 or more employees in most industries. Employers in partially exempt industries must still report fatalities and severe injuries. An injury or illness is recordable if it is work-related, is a new case, and meets one or more recording criteria (days away from work, restricted work, transfer to another job, medical treatment beyond first aid, loss of consciousness, or diagnosis of a significant injury or illness by a healthcare professional).',
  'Any recorded workplace injury or illness; employee time away from work following a workplace incident; restricted work activity following a workplace incident; medical treatment beyond first aid for a workplace incident; patterns of recurring injuries in a category or location.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1904',
  'https://www.osha.gov/recordkeeping',
  'REGULATORY_AWARENESS,SAFETY',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1904',
  'Injury recordability determination requires specific information: treatment received, days away from work, restricted duty, medical diagnosis, etc. Never infer OSHA recordability from incomplete information. Consult a qualified compliance professional for recordability determinations.',
  CURRENT_TIMESTAMP
),

-- 1910.147: Lockout/Tagout
(
  'rr_1910_147', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.147',
  'The Control of Hazardous Energy (Lockout/Tagout)',
  'Requires employers to establish an energy control program to prevent the unexpected startup or energization of equipment during maintenance and servicing. Requires written energy control procedures for each piece of equipment, training for authorized and affected employees, and periodic inspections of each energy control procedure at least annually.',
  'Applies when employees perform servicing or maintenance on machinery or equipment where the unexpected energization, startup, or release of stored energy could cause injury. Does not apply to cord-and-plug connected electrical equipment if the employee unplugs the equipment and retains exclusive control of the plug. Hot tap operations and certain minor servicing tasks under specific conditions have limited exemptions.',
  'Equipment maintenance or repair activities; recurring equipment failures requiring unplanned maintenance; employee injuries involving machinery during maintenance; SOP violations related to equipment servicing procedures; employee safety concerns about equipment servicing practices.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-J/section-1910.147',
  'https://www.osha.gov/hazardous-energy',
  'REGULATORY_AWARENESS,EQUIPMENT_HEALTH,SAFETY',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.147',
  NULL,
  CURRENT_TIMESTAMP
),

-- 1910.212: Machine Guarding
(
  'rr_1910_212', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.212',
  'General Requirements for All Machines',
  'Requires that one or more methods of machine guarding be provided to protect the operator and other employees from hazards created by point of operation, ingoing nip points, rotating parts, flying chips, and sparks. Guards must be affixed to the machine where possible and secured so they do not create additional hazards or interfere unnecessarily with production.',
  'Applies to all machinery in general industry. Point of operation guarding is required wherever the work is performed on the material being processed. Machines designed for a fixed location must be securely anchored to prevent walking or moving. Specific supplementary standards (1910.213–1910.219) address woodworking, abrasive wheels, mills, and power presses.',
  'Equipment-related injuries at or near moving parts; recurring equipment safety issues involving machine contact; SOP violations related to machinery operation; employee safety concerns about machine guarding; near-miss incidents around operating machinery.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-O/section-1910.212',
  'https://www.osha.gov/machine-guarding',
  'REGULATORY_AWARENESS,EQUIPMENT_HEALTH,SAFETY',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.212',
  NULL,
  CURRENT_TIMESTAMP
),

-- 1910.132: PPE General Requirements
(
  'rr_1910_132', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.132',
  'Personal Protective Equipment — General Requirements',
  'Requires employers to perform and certify a written hazard assessment and provide appropriate PPE when such equipment is necessary to protect employees from hazards. Requires employee training on PPE selection, use, and maintenance. Employers must pay for required PPE with limited exceptions (ordinary safety-toe footwear, prescription safety eyewear, logging boots, and items worn away from the job).',
  'Applies when engineering controls and administrative controls are not sufficient to eliminate workplace hazards. Employer must conduct a written hazard assessment certifying workplace, date, identity of person performing the assessment, and that it was conducted. Supplementary standards (1910.133–1910.140) address specific PPE types.',
  'Workplace injuries where PPE may have been absent or inadequate; safety-category issues related to eye, head, hand, or foot protection; SOP violations involving PPE requirements; employee submitted concerns about protective equipment availability or condition.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-I/section-1910.132',
  'https://www.osha.gov/personal-protective-equipment',
  'REGULATORY_AWARENESS,SAFETY',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.132',
  NULL,
  CURRENT_TIMESTAMP
),

-- 1910.1200: Hazard Communication
(
  'rr_1910_1200', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.1200',
  'Hazard Communication',
  'Requires chemical manufacturers and importers to classify chemical hazards and communicate those hazards downstream via Safety Data Sheets (SDS) and container labels. Requires downstream employers to maintain an SDS for each hazardous chemical, label containers, develop a written hazard communication program, and train employees on chemical hazards and protective measures. Based on the UN Globally Harmonized System (GHS).',
  'Applies to any employer with hazardous chemicals in the workplace where employees may be exposed. Covers all hazardous chemicals as defined: chemicals classified as physical hazards (flammable, explosive, reactive) or health hazards. Requires a written hazard communication program accessible to employees. Articles with no potential for employee exposure are excluded.',
  'Chemical exposure incidents or near-misses; employee health reports potentially related to chemical exposure; safety issues in areas where chemicals are stored or used; SOP violations in chemical handling areas; employee submitted concerns about chemical hazards or labeling.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-Z/section-1910.1200',
  'https://www.osha.gov/hazardcom',
  'REGULATORY_AWARENESS,SAFETY',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.1200',
  NULL,
  CURRENT_TIMESTAMP
),

-- 1910.22: Walking-Working Surfaces
(
  'rr_1910_22', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.22',
  'Walking-Working Surfaces — General Requirements',
  'Establishes general requirements for the condition, design, construction, and use of walking-working surfaces. Surfaces must be kept clean, dry, and in good repair. Floors, aisles, and passageways must be kept clear and in good repair. Where wet processes are used, drainage must be maintained. Updated in 2017 to consolidate requirements for floors, stairways, ladders, dockboards, and fall protection.',
  'Applies to all walking-working surfaces in general industry facilities, including floors, aisles, stairways, platforms, and elevated work areas. Specific requirements exist for the design, maintenance, and fall protection for each surface type. Supplementary standards address scaffolds (1910.28), fixed ladders, portable ladders, and vehicle-mounted work platforms.',
  'Slip, trip, and fall incidents; recurring facility cleanliness or housekeeping issues; aisle or pathway obstruction reports; infrastructure maintenance backlog in flooring or walkways; employee submitted safety concerns about walking surfaces or fall hazards.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-D/section-1910.22',
  'https://www.osha.gov/walking-working-surfaces',
  'REGULATORY_AWARENESS,FACILITY_INFRASTRUCTURE,SAFETY',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.22',
  NULL,
  CURRENT_TIMESTAMP
),

-- 1910.303: Electrical General Requirements
(
  'rr_1910_303', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.303',
  'Electrical — General Requirements',
  'Establishes safety standards for the installation, operation, and maintenance of electrical equipment. Requires that electrical installations be made in accordance with recognized safety standards and that electrical equipment be free from recognized hazards likely to cause death or serious physical harm. Covers approval of equipment, examination and listing by a nationally recognized testing laboratory (NRTL), and installation requirements.',
  'Applies to electrical installations in workplaces. Equipment must be listed and labeled by an NRTL or determined to be safe. Covers wiring methods, working space around electrical equipment, overcurrent protection, grounding, and cord and plug equipment. Supplementary standards (1910.304–1910.308) address specific wiring, equipment, and hazardous location requirements.',
  'Electrical equipment failures or fires; near-miss electrical incidents; recurring issues with electrical systems or wiring; safety concerns related to electrical infrastructure; employee submitted concerns about electrical hazards; aging facility with unmaintained electrical systems.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-S/section-1910.303',
  'https://www.osha.gov/electrical',
  'REGULATORY_AWARENESS,FACILITY_INFRASTRUCTURE,EQUIPMENT_HEALTH',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.303',
  NULL,
  CURRENT_TIMESTAMP
),

-- 1910.178: Powered Industrial Trucks
(
  'rr_1910_178', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.178',
  'Powered Industrial Trucks',
  'Establishes safety requirements for the design, operation, and maintenance of powered industrial trucks (forklifts, pallet jacks, platform lift trucks, motorized hand trucks). Requires operator training and evaluation before operation, truck inspection before each use, and safe operating practices. Trucks must be repaired and maintained in conformity with the original manufacturer''s standard.',
  'Applies to all powered industrial trucks used in general industry. Operator training must be conducted by a person with knowledge, training, and experience to train operators. Operators must be evaluated and certified before operating a truck. Recertification required at least every 3 years, or when an operator is observed operating the vehicle in an unsafe manner, is involved in an accident or near-miss, or receives an evaluation that reveals the operator is not operating the truck safely.',
  'Forklift or powered truck incidents or near-misses; operator training compliance issues; equipment damage caused by powered industrial trucks; pedestrian near-miss incidents in areas where forklifts operate; employee submitted safety concerns about forklift operations.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-N/section-1910.178',
  'https://www.osha.gov/powered-industrial-trucks',
  'REGULATORY_AWARENESS,EQUIPMENT_HEALTH,SAFETY',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.178',
  NULL,
  CURRENT_TIMESTAMP
),

-- 1910.38: Emergency Action Plans
(
  'rr_1910_38', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.38',
  'Emergency Action Plans',
  'Requires employers covered by OSHA standards requiring an emergency action plan to develop and implement a written plan. Minimum elements: procedures for emergency evacuation including exit route assignments; procedures for employees who remain to operate critical operations before evacuation; procedures to account for all employees after evacuation; procedures for employees performing rescue or medical duties; a preferred means of reporting fires and other emergencies; and names or titles of persons to be contacted for further information.',
  'Applies to employers covered by specific OSHA standards that mandate an emergency action plan. Employers with fewer than 10 employees may communicate the plan orally to all employees rather than writing it. The plan must be reviewed with each employee covered by the plan at the time the plan is developed, when the employee''s responsibilities change, and when the plan itself changes.',
  'Emergency events including fires, chemical releases, and medical emergencies; high employee turnover potentially affecting plan awareness; facility changes affecting evacuation routes; recurring employee safety concerns about emergency preparedness; absence of documented emergency procedures.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-E/section-1910.38',
  'https://www.osha.gov/emergency-preparedness',
  'REGULATORY_AWARENESS,SAFETY,FACILITY_INFRASTRUCTURE',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.38',
  NULL,
  CURRENT_TIMESTAMP
),

-- 1910.95: Occupational Noise Exposure
(
  'rr_1910_95', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.95',
  'Occupational Noise Exposure',
  'Establishes permissible noise exposure levels and requires employers with employees exposed at or above the action level (85 dBA TWA) to implement a hearing conservation program. The program must include: noise monitoring, audiometric testing, hearing protection, training, and recordkeeping. When feasible, engineering or administrative controls must be used to reduce noise levels before requiring hearing protection.',
  'Applies when employees are exposed to noise levels at or above the permissible exposure limit (90 dBA 8-hour TWA). The hearing conservation program requirement is triggered at the action level (85 dBA TWA). Employers must use feasible engineering and administrative controls before relying on hearing protection. Noise monitoring is required when noise levels may exceed the action level.',
  'Employee complaints about noise levels; hearing loss documented in workplace injury reports; operations with significant machinery, pneumatic tools, or industrial process noise; employee submitted health concerns related to noise or hearing; patterns of head or ear protection SOP violations.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-G/section-1910.95',
  'https://www.osha.gov/noise',
  'REGULATORY_AWARENESS,SAFETY,EMPLOYEE_VOICE',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.95',
  NULL,
  CURRENT_TIMESTAMP
),

-- 1910.134: Respiratory Protection
(
  'rr_1910_134', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.134',
  'Respiratory Protection',
  'Requires employers to establish and maintain a respiratory protection program when respirator use is required. Program must include: written procedures for respirator selection, use, and care; a designated program administrator; employee medical evaluation; fit testing; training; and inspection and maintenance procedures. Employers must also establish a program for voluntary respirator use in certain circumstances.',
  'Applies when engineering controls cannot adequately reduce employee exposure to airborne contaminants, oxygen-deficient atmospheres, or immediately dangerous to life or health (IDLH) conditions. A minimal written program is required even for voluntary use of filtering facepieces (dust masks). Select respirators based on the hazard and the need for specific protection factors.',
  'Chemical or dust exposure incidents or near-misses; employee submitted health concerns related to air quality or respiratory symptoms; respiratory illnesses in workplace injury reports; operations generating airborne contaminants, dusts, or fumes; SOP violations in areas requiring respiratory protection.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-I/section-1910.134',
  'https://www.osha.gov/respiratory-protection',
  'REGULATORY_AWARENESS,SAFETY',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.134',
  NULL,
  CURRENT_TIMESTAMP
),

-- 1910.157: Portable Fire Extinguishers
(
  'rr_1910_157', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'GENERAL_INDUSTRY',
  '29 CFR 1910.157',
  'Portable Fire Extinguishers',
  'Requires employers who provide portable fire extinguishers for employee use to maintain them in a fully charged and operable condition, keep them in their designated places, and ensure employees are trained annually in the use of such equipment. Requires visual inspection monthly and annual maintenance. Employers may choose an emergency evacuation policy in lieu of providing extinguishers for employee use, except where specific standards require them.',
  'Applies when portable fire extinguishers are provided for employee use or when required by another OSHA standard. If the employer decides to evacuate all employees from the workplace during a fire emergency and not allow firefighting, extinguishers are not required except where specific OSHA standards require them. Where extinguishers are provided, they must be distributed based on the travel distance to reach extinguishers and the classification and size of the potential fire.',
  'Fire-related safety incidents or near-misses; infrastructure maintenance issues involving fire suppression equipment; employee safety concerns about fire extinguisher accessibility, condition, or location; recurring issues in areas with flammable materials.',
  'https://www.ecfr.gov/current/title-29/subtitle-B/chapter-XVII/part-1910/subpart-L/section-1910.157',
  'https://www.osha.gov/fire-prevention',
  'REGULATORY_AWARENESS,FACILITY_INFRASTRUCTURE,SAFETY',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:29CFR1910.157',
  NULL,
  CURRENT_TIMESTAMP
),

-- OSH Act § 5(a)(1): General Duty Clause
(
  'rr_osh_gdc', 'US', 'FEDERAL', 'FEDERAL_OSHA', 'OSHA',
  'ALL_INDUSTRIES',
  'OSH Act § 5(a)(1)',
  'General Duty Clause',
  'Requires each employer to furnish to each of its employees employment and a place of employment free from recognized hazards that are causing or are likely to cause death or serious physical harm. The General Duty Clause is used when no specific OSHA standard addresses the hazard. OSHA must demonstrate that: (1) a hazard exists; (2) the hazard is recognized by the industry or by the employer; (3) the hazard is causing or is likely to cause death or serious physical harm; and (4) a feasible means exists to abate the hazard.',
  'Applies when no specific OSHA standard addresses the identified hazard. The General Duty Clause cannot impose a stricter requirement than a specific OSHA standard that covers the same hazard. OSHA has used the General Duty Clause to cite employers for hazards from ergonomics, workplace violence, heat illness, and other recognized hazards not covered by specific standards. The employer''s own recognition of a hazard (documented in safety inspections, incident reports, or training) can be evidence of industry recognition.',
  'Recognized hazards not covered by any specific OSHA standard; patterns of serious injuries or near-misses indicating a systematic hazard; documented unsafe conditions cited in employee reports or internal audits; hazards arising from novel processes or equipment for which no specific standard exists.',
  'https://www.osha.gov/laws-regs/oshact/section5-duties',
  NULL,
  'REGULATORY_AWARENESS,SAFETY',
  '2026-10-01 00:00:00', '1.0', 'VERIFIED', false,
  'US:FEDERAL:OSHActSection5a1',
  'The General Duty Clause is used only when no specific standard applies. It is not interchangeable with specific standards. OSHA must prove all four elements. Employer recognition of a hazard (e.g., in an incident report or safety meeting) can be used as evidence in a citation.',
  CURRENT_TIMESTAMP
);

-- ── 5. Demo data — synthetic Acme regulatory findings (isDemo=true only) ─────
-- These findings are SYNTHETIC EXAMPLES for demonstration purposes.
-- They link to real verified references but represent fabricated operational data.
-- Scoped exclusively to the Acme demo org.

DO $$
DECLARE
  v_org_id TEXT;
BEGIN
  SELECT id INTO v_org_id FROM "Organization" WHERE "isDemo" = true LIMIT 1;
  IF v_org_id IS NULL THEN RETURN; END IF;

  -- Finding 1: Injury recordkeeping awareness (linked to 29 CFR 1904)
  INSERT INTO "RiskFinding" (
    id, "organizationId", domain, subdomain, "dedupKey",
    title, description, severity, status,
    "dataSufficient", "dataPointCount", "confidenceScore",
    "regulatoryRef", "regulatoryNote",
    "regulatoryReferenceId", "jurisdictionCode",
    "missingInformation", "potentialConsequences", "assessmentLimitationsNote",
    "regulatoryManagementStatus",
    "rawSignals", "formulaVersion",
    "firstDetectedAt", "lastReaffirmedAt"
  ) VALUES (
    'demo_rf_p4_1904', v_org_id,
    'REGULATORY_AWARENESS', 'library_1904',
    v_org_id || ':REGULATORY_AWARENESS:library:rr_1904',
    '3 workplace injuries — OSHA recordkeeping obligations may apply',
    'Three workplace injuries were recorded in the last 90 days. Under 29 CFR 1904, work-related injuries meeting recordability criteria must be entered on the OSHA 300 Log within 7 calendar days. Each recordable case also requires an OSHA 301 Incident Report. Recordability determination requires specific information about treatment received, days away from work, and restricted duty — this analysis cannot make that determination. A qualified compliance professional should review each incident for recordability.',
    'HIGH', 'OPEN',
    true, 3, 0.85,
    '29 CFR 1904', 'PRELIMINARY — UNVERIFIED: See reference record for details. This analysis does not constitute legal advice.',
    'rr_1904', 'FEDERAL',
    'Recordability determination requires: (1) whether injury is work-related; (2) whether it is a new case; (3) specific treatment information (days away from work, restricted duty, medical treatment beyond first aid, loss of consciousness, or significant injury diagnosis). These details are not available in the current operational data.',
    'Failure to maintain required OSHA 300 Log and 301 records may result in OSHA citations. Failure to report a fatality within 8 hours or a severe injury within 24 hours is a separate violation with significant penalties.',
    'This finding is based on the presence of injury records in the system. It cannot determine whether individual injuries meet OSHA recordability criteria without reviewing treatment details, medical diagnoses, and work-relatedness determinations. Professional compliance review is required.',
    'PENDING_REVIEW',
    '{"windowDays": 90, "injuryCount": 3, "source": "REGULATORY_LIBRARY_ANALYSIS", "referenceId": "rr_1904", "note": "SYNTHETIC DEMO DATA"}',
    2,
    NOW() - INTERVAL '15 days', NOW() - INTERVAL '2 days'
  ) ON CONFLICT ("organizationId", "dedupKey") DO NOTHING;

  -- Finding 2: Equipment maintenance + LOTO awareness (linked to 29 CFR 1910.147)
  INSERT INTO "RiskFinding" (
    id, "organizationId", domain, subdomain, "dedupKey",
    title, description, severity, status,
    "dataSufficient", "dataPointCount", "confidenceScore",
    "regulatoryRef", "regulatoryNote",
    "regulatoryReferenceId", "jurisdictionCode",
    "missingInformation", "potentialConsequences", "assessmentLimitationsNote",
    "regulatoryManagementStatus", "regulatoryManagementNote",
    "rawSignals", "formulaVersion",
    "firstDetectedAt", "lastReaffirmedAt"
  ) VALUES (
    'demo_rf_p4_loto', v_org_id,
    'REGULATORY_AWARENESS', 'library_1910_147',
    v_org_id || ':REGULATORY_AWARENESS:library:rr_1910_147',
    'Recurring equipment failures during maintenance may warrant energy control review',
    'Seven equipment maintenance events were recorded in the last 90 days, including 2 involving unexpected equipment startup signals. Under 29 CFR 1910.147, employers performing servicing or maintenance on equipment where unexpected energization could cause injury must have an energy control program with written procedures, trained authorized employees, and annual procedure inspections. This analysis identifies a potential applicability concern; it cannot determine whether specific incidents involved covered maintenance activities.',
    'HIGH', 'ACKNOWLEDGED',
    true, 7, 0.75,
    '29 CFR 1910.147', 'PRELIMINARY — UNVERIFIED: See reference record for details. This analysis does not constitute legal advice.',
    'rr_1910_147', 'FEDERAL',
    'Whether specific maintenance activities involved equipment with potential for unexpected energization; whether existing energy control procedures cover all relevant equipment types; training records for authorized and affected employees; most recent annual procedure inspection date.',
    'Equipment maintenance injuries involving unexpected energization are among the most serious OSHA violations. Inadequate energy control programs are frequently cited. Fatalities and amputations in maintenance contexts are subject to enhanced OSHA scrutiny.',
    'Operational data shows equipment maintenance frequency but cannot determine whether LOTO procedures were followed, whether covered equipment is involved, or whether energy control programs are in place. This finding warrants review of existing energy control documentation.',
    'UNDER_REVIEW',
    'Management has initiated internal review of lockout/tagout procedures for all production equipment.',
    '{"windowDays": 90, "maintenanceEvents": 7, "unexpectedStartupSignals": 2, "source": "REGULATORY_LIBRARY_ANALYSIS", "referenceId": "rr_1910_147", "note": "SYNTHETIC DEMO DATA"}',
    2,
    NOW() - INTERVAL '22 days', NOW() - INTERVAL '5 days'
  ) ON CONFLICT ("organizationId", "dedupKey") DO NOTHING;

  -- Finding 3: Machine guarding awareness (linked to 29 CFR 1910.212)
  INSERT INTO "RiskFinding" (
    id, "organizationId", domain, subdomain, "dedupKey",
    title, description, severity, status,
    "dataSufficient", "dataPointCount", "confidenceScore",
    "regulatoryRef", "regulatoryNote",
    "regulatoryReferenceId", "jurisdictionCode",
    "missingInformation", "potentialConsequences", "assessmentLimitationsNote",
    "regulatoryManagementStatus",
    "rawSignals", "formulaVersion",
    "firstDetectedAt", "lastReaffirmedAt"
  ) VALUES (
    'demo_rf_p4_guard', v_org_id,
    'REGULATORY_AWARENESS', 'library_1910_212',
    v_org_id || ':REGULATORY_AWARENESS:library:rr_1910_212',
    'Equipment-related safety issues may indicate machine guarding considerations',
    'Four safety-category issues involving production equipment were recorded in the last 90 days, including one involving employee contact with moving parts. Under 29 CFR 1910.212, one or more methods of machine guarding must protect operators and nearby employees from point-of-operation hazards, ingoing nip points, rotating parts, flying chips, and sparks. This analysis cannot assess the actual guarding status of specific equipment.',
    'MEDIUM', 'OPEN',
    true, 4, 0.70,
    '29 CFR 1910.212', 'PRELIMINARY — UNVERIFIED: See reference record for details. This analysis does not constitute legal advice.',
    'rr_1910_212', 'FEDERAL',
    'Whether identified equipment has required point-of-operation guarding in place; whether supplementary standards (1910.213–1910.219) for specific machine types apply; details of the employee-contact incident.',
    'Machine guarding violations are among OSHA''s most frequently cited standards. Contact with unguarded moving parts can cause amputations, lacerations, and crushing injuries. Citations can include willful classification when prior notice of guarding absence is documented.',
    'This finding is triggered by safety issues involving equipment, not direct observation of guarding status. A physical inspection of production equipment guarding is required to determine actual compliance status.',
    'PENDING_REVIEW',
    '{"windowDays": 90, "equipmentSafetyIssues": 4, "contactIncidents": 1, "source": "REGULATORY_LIBRARY_ANALYSIS", "referenceId": "rr_1910_212", "note": "SYNTHETIC DEMO DATA"}',
    2,
    NOW() - INTERVAL '10 days', NOW() - INTERVAL '1 day'
  ) ON CONFLICT ("organizationId", "dedupKey") DO NOTHING;

  -- Finding 4: General Duty Clause (ergonomic / heat stress context)
  INSERT INTO "RiskFinding" (
    id, "organizationId", domain, subdomain, "dedupKey",
    title, description, severity, status,
    "dataSufficient", "dataPointCount", "confidenceScore",
    "regulatoryRef", "regulatoryNote",
    "regulatoryReferenceId", "jurisdictionCode",
    "missingInformation", "potentialConsequences", "assessmentLimitationsNote",
    "regulatoryManagementStatus",
    "rawSignals", "formulaVersion",
    "firstDetectedAt", "lastReaffirmedAt"
  ) VALUES (
    'demo_rf_p4_gdc', v_org_id,
    'REGULATORY_AWARENESS', 'library_osh_gdc',
    v_org_id || ':REGULATORY_AWARENESS:library:rr_osh_gdc',
    'Employee voice signals may indicate recognized hazards under General Duty Clause',
    'Eleven employee-submitted concerns have been filed in the last 90 days with 3 remaining unacknowledged beyond 7 days. Under the OSHA General Duty Clause, employers must address recognized hazards even where no specific standard applies. Where employee-submitted concerns document recognized hazards (ergonomics, heat, overexertion) that meet the General Duty Clause criteria, an employer''s own records of reported concerns can be used as evidence of recognition. This analysis cannot evaluate the content of specific submissions.',
    'LOW', 'OPEN',
    true, 11, 0.60,
    'OSH Act § 5(a)(1)', 'PRELIMINARY — UNVERIFIED: See reference record for details. This analysis does not constitute legal advice.',
    'rr_osh_gdc', 'FEDERAL',
    'The specific nature of employee submitted concerns; whether any concern documents a recognized hazard meeting General Duty Clause criteria; whether the hazard is likely to cause death or serious physical harm; and whether a feasible abatement method exists.',
    'Under the General Duty Clause, an employer''s own documentation of a recognized hazard (including internal reports and incident records) can establish the ''recognition'' element of a citation. Unaddressed employee concerns about recognized hazards can support willful citation findings.',
    'This finding is based on the volume and unacknowledged status of employee submitted concerns, not on the content of those concerns. The content must be reviewed to determine whether General Duty Clause criteria are met.',
    'PENDING_REVIEW',
    '{"windowDays": 90, "employeeConcerns": 11, "unacknowledgedBeyond7Days": 3, "source": "REGULATORY_LIBRARY_ANALYSIS", "referenceId": "rr_osh_gdc", "note": "SYNTHETIC DEMO DATA"}',
    2,
    NOW() - INTERVAL '8 days', NOW() - INTERVAL '1 day'
  ) ON CONFLICT ("organizationId", "dedupKey") DO NOTHING;

END $$;
