// Types and constants for the Risk Intelligence engine.

export const FORMULA_VERSION = 1

export type RiskDomain =
  | "SAFETY"
  | "EQUIPMENT_HEALTH"
  | "RESPONSE_PERFORMANCE"
  | "ESCALATION_PATTERN"
  | "SOP_COMPLIANCE"
  | "DOCUMENTATION_QUALITY"

export const ALL_DOMAINS: RiskDomain[] = [
  "SAFETY",
  "EQUIPMENT_HEALTH",
  "RESPONSE_PERFORMANCE",
  "ESCALATION_PATTERN",
  "SOP_COMPLIANCE",
  "DOCUMENTATION_QUALITY",
]

export type RiskSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO"
export type RiskStatus =
  | "OPEN"
  | "ACKNOWLEDGED"
  | "IN_REMEDIATION"
  | "RESOLVED"
  | "FALSE_POSITIVE"

// Human-readable labels for each domain shown in the UI
export const DOMAIN_LABELS: Record<RiskDomain, string> = {
  SAFETY:                 "Workplace Safety",
  EQUIPMENT_HEALTH:       "Equipment Health",
  RESPONSE_PERFORMANCE:   "Response Performance",
  ESCALATION_PATTERN:     "Escalation Patterns",
  SOP_COMPLIANCE:         "SOP Compliance",
  DOCUMENTATION_QUALITY:  "Documentation Quality",
}

export const DOMAIN_DESCRIPTIONS: Record<RiskDomain, string> = {
  SAFETY:
    "Workplace injury rates, near-misses, and concentration of safety-category issues. Ref: 29 CFR 1904.",
  EQUIPMENT_HEALTH:
    "Recurring equipment failures, breakdown frequency, and unresolved critical equipment issues.",
  RESPONSE_PERFORMANCE:
    "Mean time to acknowledgment and resolution relative to operational benchmarks.",
  ESCALATION_PATTERN:
    "Rate of issue escalations and reopenings — leading indicators of systemic failure.",
  SOP_COMPLIANCE:
    "SOP violation frequency and proportion of resolved issues lacking investigation documentation. Ref: 29 CFR 1910.",
  DOCUMENTATION_QUALITY:
    "Verification rate, root-cause documentation rate, and containment-action completeness.",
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
  score: number | null          // null = insufficient data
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

// Clamp a number to [min, max]
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

// Auto-resolve findings not reaffirmed in this many days
export const STALE_FINDING_DAYS = 7
