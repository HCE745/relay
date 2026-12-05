// Types and constants for the Risk Intelligence engine.
// FORMULA_VERSION 2: scoring direction corrected — 0 = no observed risk, 100 = maximum observed risk.
// This is OPPOSITE to Relay's existing HealthScore feature (where higher = better operational posture).
// Never compare assessments with different formulaVersion values.

export const FORMULA_VERSION = 2

export type RiskDomain =
  | "SAFETY"
  | "EQUIPMENT_HEALTH"
  | "RESPONSE_PERFORMANCE"
  | "ESCALATION_PATTERN"
  | "SOP_COMPLIANCE"
  | "DOCUMENTATION_QUALITY"
  | "PRODUCTION_CONTINUITY"
  | "RECURRING_INCIDENTS"
  | "FACILITY_INFRASTRUCTURE"
  | "EMPLOYEE_VOICE"
  | "REGULATORY_AWARENESS"

export const ALL_DOMAINS: RiskDomain[] = [
  "SAFETY",
  "EQUIPMENT_HEALTH",
  "RESPONSE_PERFORMANCE",
  "ESCALATION_PATTERN",
  "SOP_COMPLIANCE",
  "DOCUMENTATION_QUALITY",
  "PRODUCTION_CONTINUITY",
  "RECURRING_INCIDENTS",
  "FACILITY_INFRASTRUCTURE",
  "EMPLOYEE_VOICE",
  "REGULATORY_AWARENESS",
]

export type RiskSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO"
export type RiskStatus =
  | "OPEN"
  | "ACKNOWLEDGED"
  | "IN_REMEDIATION"
  | "STALE"        // detected previously; not seen in latest run. NOT the same as resolved.
  | "RESOLVED"     // human-verified closure only. Never set by automation.
  | "FALSE_POSITIVE"

// Human-readable labels for each domain
export const DOMAIN_LABELS: Record<RiskDomain, string> = {
  SAFETY:                 "Workplace Safety",
  EQUIPMENT_HEALTH:       "Equipment Health",
  RESPONSE_PERFORMANCE:   "Response Performance",
  ESCALATION_PATTERN:     "Escalation Patterns",
  SOP_COMPLIANCE:         "SOP Compliance",
  DOCUMENTATION_QUALITY:  "Documentation Quality",
  PRODUCTION_CONTINUITY:  "Production Continuity",
  RECURRING_INCIDENTS:    "Recurring Incidents",
  FACILITY_INFRASTRUCTURE:"Facility & Infrastructure",
  EMPLOYEE_VOICE:         "Employee Voice",
  REGULATORY_AWARENESS:   "Regulatory Awareness",
}

export const DOMAIN_DESCRIPTIONS: Record<RiskDomain, string> = {
  SAFETY:
    "Workplace injury rates, near-misses, and concentration of safety-category issues.",
  EQUIPMENT_HEALTH:
    "Recurring equipment failures, breakdown frequency, and unresolved critical equipment issues.",
  RESPONSE_PERFORMANCE:
    "Mean time to acknowledgment and resolution relative to operational benchmarks.",
  ESCALATION_PATTERN:
    "Rate of issue escalations and reopenings — leading indicators of systemic failure.",
  SOP_COMPLIANCE:
    "SOP violation frequency and proportion of resolved issues lacking investigation documentation.",
  DOCUMENTATION_QUALITY:
    "Verification rate, root-cause documentation rate, and containment-action completeness.",
  PRODUCTION_CONTINUITY:
    "Unresolved critical issues, unassigned high-priority items, and supply disruption signals.",
  RECURRING_INCIDENTS:
    "Repeated incidents in the same location, category, or asset — patterns indicating unaddressed root causes.",
  FACILITY_INFRASTRUCTURE:
    "Facility and maintenance issue concentration, aging open building issues, and location risk hotspots.",
  EMPLOYEE_VOICE:
    "Acknowledgment rate on employee-submitted concerns and suggestion response latency.",
  REGULATORY_AWARENESS:
    "Compliance-flagged incidents, injury regularity, and SOP violation patterns with regulatory implications.",
}

// A detected finding from a single domain run (pre-persistence)
export interface DetectedFinding {
  domain: RiskDomain
  subdomain: string
  dedupKey: string
  title: string
  description: string
  severity: RiskSeverity
  dataSufficient: boolean
  dataPointCount: number
  confidenceScore: number
  regulatoryRef?: string
  regulatoryNote?: string
  rawSignals: Record<string, unknown>
  evidenceIds: Array<{ entityType: string; entityId: string; relevanceNote?: string }>
}

// Output of a single domain analysis pass
export interface DomainResult {
  domain: RiskDomain
  score: number | null          // null = insufficient data; never 0 as a proxy for "good"
  dataSufficient: boolean
  dataPointCount: number
  rawSignals: Record<string, unknown>
  findings: DetectedFinding[]
}

export const SEVERITY_ORDER: Record<RiskSeverity, number> = {
  CRITICAL: 5,
  HIGH:     4,
  MEDIUM:   3,
  LOW:      2,
  INFO:     1,
}

// Risk score interpretation (0 = no observed risk, 100 = maximum observed risk)
// NOTE: This is INVERTED from Relay's HealthScore. Do not mix the two.
export function scoreLabel(score: number | null): string {
  if (score === null) return "No data"
  if (score <= 25)   return "Low"
  if (score <= 50)   return "Moderate"
  if (score <= 75)   return "Elevated"
  return "High"
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

// Days without reaffirmation before a finding becomes STALE (not RESOLVED).
// STALE means "not currently detected" — not "confirmed safe."
export const STALE_FINDING_DAYS = 14

// ── Phase III: Preventative Action types ─────────────────────────────────────

export type ActionStatus =
  | "PROPOSED"
  | "AWAITING_AUTH"   // submitted for manager review
  | "APPROVED"        // authorized, not yet in progress
  | "IN_PROGRESS"     // linked assignment is active
  | "COMPLETED"       // assignment completed; effectiveness monitoring may follow
  | "DEFERRED"        // explicitly delayed
  | "REJECTED"        // rejected at authorization review
  | "DISMISSED"       // dismissed with documented reason

export type ActionSource = "AI" | "MANUAL"
export type ActionPriority = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW"

export const ACTION_STATUS_LABELS: Record<ActionStatus, string> = {
  PROPOSED:      "Proposed",
  AWAITING_AUTH: "Awaiting Authorization",
  APPROVED:      "Approved",
  IN_PROGRESS:   "In Progress",
  COMPLETED:     "Completed",
  DEFERRED:      "Deferred",
  REJECTED:      "Rejected",
  DISMISSED:     "Dismissed",
}

export const ACTIVE_ACTION_STATUSES: ActionStatus[] = [
  "AWAITING_AUTH",
  "APPROVED",
  "IN_PROGRESS",
]

// ── Phase III: Effectiveness Monitoring types ─────────────────────────────────

export type EffectivenessStatus =
  | "NOT_YET_IMPLEMENTED"    // action authorized; implementation not started
  | "IMPLEMENTATION_COMPLETED" // work done; awaiting verification
  | "AWAITING_VERIFICATION"  // verification step pending
  | "UNDER_MONITORING"       // monitoring period active; no conclusion yet
  | "IMPROVEMENT_OBSERVED"   // measurable improvement confirmed
  | "NO_MEANINGFUL_IMPROVEMENT" // monitoring period ended; no significant change
  | "RECURRENCE_DETECTED"    // risk condition has recurred after apparent improvement
  | "INSUFFICIENT_EVIDENCE"  // monitoring period ended; data too sparse to conclude

export const EFFECTIVENESS_STATUS_LABELS: Record<EffectivenessStatus, string> = {
  NOT_YET_IMPLEMENTED:       "Not Yet Implemented",
  IMPLEMENTATION_COMPLETED:  "Implementation Completed",
  AWAITING_VERIFICATION:     "Awaiting Verification",
  UNDER_MONITORING:          "Under Monitoring",
  IMPROVEMENT_OBSERVED:      "Improvement Observed",
  NO_MEANINGFUL_IMPROVEMENT: "No Meaningful Improvement",
  RECURRENCE_DETECTED:       "Recurrence Detected",
  INSUFFICIENT_EVIDENCE:     "Insufficient Evidence",
}

export const POSITIVE_EFFECTIVENESS_STATUSES: EffectivenessStatus[] = [
  "IMPROVEMENT_OBSERVED",
]

export const CONCERN_EFFECTIVENESS_STATUSES: EffectivenessStatus[] = [
  "NO_MEANINGFUL_IMPROVEMENT",
  "RECURRENCE_DETECTED",
  "INSUFFICIENT_EVIDENCE",
]

// ── Phase IV: Regulatory Awareness types ─────────────────────────────────────

export type RegulatoryManagementStatus =
  | "PENDING_REVIEW"
  | "UNDER_REVIEW"
  | "REVIEWED"
  | "DISMISSED"
  | "ESCALATED_TO_COUNSEL"

export const REGULATORY_MANAGEMENT_STATUS_LABELS: Record<RegulatoryManagementStatus, string> = {
  PENDING_REVIEW:          "Pending Review",
  UNDER_REVIEW:            "Under Review",
  REVIEWED:                "Reviewed",
  DISMISSED:               "Dismissed",
  ESCALATED_TO_COUNSEL:    "Escalated to Counsel",
}

export type RegulatoryVerificationStatus = "VERIFIED" | "PENDING_REVIEW" | "SUPERSEDED" | "INACTIVE"

export const REGULATORY_VERIFICATION_STATUS_LABELS: Record<RegulatoryVerificationStatus, string> = {
  VERIFIED:        "Verified",
  PENDING_REVIEW:  "Pending Review",
  SUPERSEDED:      "Superseded",
  INACTIVE:        "Inactive",
}

// A regulatory finding from the library-grounded AI analysis
export interface RegulatoryLibraryFinding {
  referenceId:               string   // must exist in RegulatoryReference table
  severity:                  RiskSeverity
  rationale:                 string   // why this reference may apply
  missingInformation:        string   // what data would be needed for a full assessment
  potentialConsequences:     string   // documented potential consequences
  confidence:                number   // 0.0 – 1.0
  recommendedProfessionalReview: boolean
  assessmentLimitationsNote: string
}

// Assessment lease duration in minutes. If a lease older than this is found,
// it is considered abandoned and may be claimed by a new run.
export const ASSESSMENT_LEASE_MINUTES = 15
