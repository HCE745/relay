/**
 * FACILITY_INFRASTRUCTURE domain analyzer
 *
 * Measures facility and maintenance issue concentration, aging open building issues,
 * and location-specific infrastructure risk hotspots.
 *
 * Data sufficiency: ≥ 5 facility or maintenance issues in 60-day window.
 *
 * Score formula (0–100, HIGHER = MORE OBSERVED RISK):
 *   agingOpenRisk      = clamp(agingOpenCount × 12, 0, 60)
 *   facilityRateRisk   = clamp(facilityRate × 100 × 0.3, 0, 30)
 *   maintenanceRisk    = clamp(maintenanceCount × 2, 0, 15)
 *   score              = min(100, agingOpenRisk + facilityRateRisk + maintenanceRisk)
 *
 * "Aging open" = FACILITY or MAINTENANCE issue open > 7 days without resolution.
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"
import { clamp } from "../types"

const WINDOW_DAYS  = 60
const MIN_ISSUES   = 5
const AGING_DAYS   = 7

export async function analyzeFacilityInfrastructure(orgId: string): Promise<DomainResult> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)
  const agingCutoff  = new Date(Date.now() - AGING_DAYS * 24 * 60 * 60 * 1000)

  const [totalCount, facilityIssues, maintenanceIssues, agingOpen] = await Promise.all([
    prisma.issue.count({ where: { organizationId: orgId, createdAt: { gte: windowStart } } }),
    prisma.issue.findMany({
      where: { organizationId: orgId, category: "FACILITY", createdAt: { gte: windowStart } },
      select: { id: true, locationId: true },
    }),
    prisma.issue.findMany({
      where: { organizationId: orgId, category: "MAINTENANCE", createdAt: { gte: windowStart } },
      select: { id: true },
    }),
    prisma.issue.findMany({
      where: {
        organizationId: orgId,
        category:       { in: ["FACILITY", "MAINTENANCE"] },
        createdAt:      { gte: windowStart, lte: agingCutoff },
        status:         { notIn: ["RESOLVED", "CLOSED"] },
      },
      select: { id: true, category: true, createdAt: true },
    }),
  ])

  const facilityCount     = facilityIssues.length
  const maintenanceCount  = maintenanceIssues.length
  const facilityRate      = totalCount > 0 ? (facilityCount + maintenanceCount) / totalCount : 0
  const agingOpenCount    = agingOpen.length
  const dataPointCount    = facilityCount + maintenanceCount
  const dataSufficient    = dataPointCount >= MIN_ISSUES

  const rawSignals = {
    windowDays: WINDOW_DAYS, totalCount, facilityCount, maintenanceCount,
    agingOpenCount, facilityRate: Math.round(facilityRate * 1000) / 10,
    agingDays: AGING_DAYS,
  }

  if (!dataSufficient) {
    return {
      domain: "FACILITY_INFRASTRUCTURE", score: null, dataSufficient: false, dataPointCount, rawSignals,
      findings: [{
        domain: "FACILITY_INFRASTRUCTURE", subdomain: "insufficient_data",
        dedupKey: `${orgId}:FACILITY_INFRASTRUCTURE:insufficient_data`,
        title: "Insufficient facility data",
        description: `Fewer than ${MIN_ISSUES} facility or maintenance issues in the last ${WINDOW_DAYS} days.`,
        severity: "INFO", dataSufficient: false, dataPointCount, confidenceScore: 1.0, rawSignals, evidenceIds: [],
      }],
    }
  }

  const agingOpenRisk    = clamp(agingOpenCount * 12, 0, 60)
  const facilityRateRisk = clamp(facilityRate * 100 * 0.3, 0, 30)
  const maintenanceRisk  = clamp(maintenanceCount * 2, 0, 15)
  const score = Math.min(100, Math.round(agingOpenRisk + facilityRateRisk + maintenanceRisk))

  const findings: DetectedFinding[] = []

  if (agingOpenCount >= 2) {
    findings.push({
      domain: "FACILITY_INFRASTRUCTURE", subdomain: "aging_open_facility",
      dedupKey: `${orgId}:FACILITY_INFRASTRUCTURE:aging_open_facility`,
      title: `${agingOpenCount} facility/maintenance issues open beyond ${AGING_DAYS} days`,
      description: `${agingOpenCount} open facility or maintenance issue${agingOpenCount > 1 ? "s" : ""} ${agingOpenCount === 1 ? "has" : "have"} been unresolved for more than ${AGING_DAYS} days. Aging infrastructure issues can escalate into safety hazards or operational disruptions.`,
      severity: agingOpenCount >= 5 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: agingOpenCount, confidenceScore: 0.95,
      rawSignals,
      evidenceIds: agingOpen.slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  if (facilityRate >= 0.30) {
    findings.push({
      domain: "FACILITY_INFRASTRUCTURE", subdomain: "facility_concentration",
      dedupKey: `${orgId}:FACILITY_INFRASTRUCTURE:facility_concentration`,
      title: `${Math.round(facilityRate * 100)}% of issues are facility or maintenance-related`,
      description: `${facilityCount + maintenanceCount} of ${totalCount} issues (${Math.round(facilityRate * 100)}%) in the last ${WINDOW_DAYS} days are categorized as FACILITY or MAINTENANCE. High infrastructure issue concentration may indicate deferred capital maintenance.`,
      severity: "MEDIUM",
      dataSufficient: true, dataPointCount: facilityCount + maintenanceCount, confidenceScore: 0.85,
      rawSignals,
      evidenceIds: [...facilityIssues, ...maintenanceIssues].slice(0, 20).map(i => ({ entityType: "Issue", entityId: i.id })),
    })
  }

  return { domain: "FACILITY_INFRASTRUCTURE", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
