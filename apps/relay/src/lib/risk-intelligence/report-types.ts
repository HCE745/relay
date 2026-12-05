/**
 * Client-safe Risk Intelligence report type constants.
 * No Node.js built-in imports — safe to import from client components.
 */

export type ReportType =
  | "EXECUTIVE"
  | "REGISTER"
  | "REGULATORY"
  | "ACTIONS"
  | "FACILITY"

export const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  EXECUTIVE:  "Executive Risk Assessment",
  REGISTER:   "Risk Register",
  REGULATORY: "Regulatory Awareness Report",
  ACTIONS:    "Preventative Action & Effectiveness Report",
  FACILITY:   "Facility Risk Assessment",
}
