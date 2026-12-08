import "server-only"
import { prisma } from "@/lib/prisma"

// ─── Flags managed by this module ────────────────────────────────────────────
// These are the OrgFeatureFlags and addon-tracking fields that are automatically
// set when a customer subscribes or changes plan.  They do NOT include:
//   - WC flags (managed by setWorkforceCommsPlanFlags in workforce-comms.ts)
//   - aiSuggestionsAvailable (super-admin only toggle)
//   - purchaseRequestEnabled / approval_intelligence_enabled (feature configs)
//   - intelligenceSuiteEnabled / intelligenceModules (set at checkout-intent time)

type EntitlementFlag =
  | "qr_codes_enabled"
  | "risk_intelligence_enabled"
  | "risk_intelligence_addon_enabled"
  | "executive_briefings_enabled"
  | "health_scores_enabled"
  | "trend_detection_enabled"
  | "executive_goals_enabled"
  | "recognition_enabled"
  | "corporate_dashboard_enabled"
  | "cross_location_analytics_enabled"
  | "regions_enabled"
  | "advanced_escalations_enabled"
  | "api_webhooks_enabled"
  | "sso_foundation_enabled"
  | "shared_facility_enabled"
  | "external_collaborators_enabled"
  | "multi_org_enabled"
  | "customer_voice_enabled"

const ALL_FLAGS: EntitlementFlag[] = [
  "qr_codes_enabled",
  "risk_intelligence_enabled",
  "risk_intelligence_addon_enabled",
  "executive_briefings_enabled",
  "health_scores_enabled",
  "trend_detection_enabled",
  "executive_goals_enabled",
  "recognition_enabled",
  "corporate_dashboard_enabled",
  "cross_location_analytics_enabled",
  "regions_enabled",
  "advanced_escalations_enabled",
  "api_webhooks_enabled",
  "sso_foundation_enabled",
  "shared_facility_enabled",
  "external_collaborators_enabled",
  "multi_org_enabled",
  "customer_voice_enabled",
]

const WASH_ESSENTIALS_FLAGS = new Set<EntitlementFlag>([
  "qr_codes_enabled",  // car-wash QR reporting is permitted
])

const ESSENTIALS_FLAGS = new Set<EntitlementFlag>([
  "qr_codes_enabled",
])

const PROFESSIONAL_FLAGS = new Set<EntitlementFlag>([
  ...ESSENTIALS_FLAGS,
  "risk_intelligence_enabled",
  "executive_briefings_enabled",
  "health_scores_enabled",
  "trend_detection_enabled",
  "executive_goals_enabled",
  "recognition_enabled",
])

const PROFESSIONAL_PLUS_FLAGS = new Set<EntitlementFlag>([
  ...PROFESSIONAL_FLAGS,
  "corporate_dashboard_enabled",
  "cross_location_analytics_enabled",
  "regions_enabled",
  "advanced_escalations_enabled",
  "api_webhooks_enabled",
  "sso_foundation_enabled",
  "shared_facility_enabled",
  "external_collaborators_enabled",
  "multi_org_enabled",
  "customer_voice_enabled",
])

// ─── Main provisioning function ───────────────────────────────────────────────

export async function provisionOrgEntitlements(
  orgId: string,
  plan:  string,
  addons?: { riskIntelligenceAddon?: boolean },
): Promise<void> {
  let enabled: Set<EntitlementFlag>

  if (plan === "professional_plus" || plan === "enterprise") {
    enabled = PROFESSIONAL_PLUS_FLAGS
  } else if (["professional", "pro", "custom", "starter"].includes(plan)) {
    enabled = PROFESSIONAL_FLAGS
  } else if (plan === "essentials") {
    enabled = new Set(ESSENTIALS_FLAGS)
    if (addons?.riskIntelligenceAddon) {
      enabled.add("risk_intelligence_enabled")
      enabled.add("risk_intelligence_addon_enabled")
    }
  } else if (plan === "wash_essentials") {
    enabled = WASH_ESSENTIALS_FLAGS
  } else {
    enabled = new Set()
  }

  const data: Partial<Record<EntitlementFlag, boolean>> = {}
  for (const flag of ALL_FLAGS) {
    data[flag] = enabled.has(flag)
  }

  await prisma.organization.update({ where: { id: orgId }, data })
}
