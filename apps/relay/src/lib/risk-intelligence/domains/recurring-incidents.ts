/**
 * RECURRING_INCIDENTS domain analyzer
 *
 * Detects repeated incident patterns: same category concentration,
 * same location concentration, and repeated issue titles (verbatim or similar).
 *
 * Data sufficiency: ≥ 15 issues in 90-day window.
 *
 * Score formula (0–100, HIGHER = MORE OBSERVED RISK):
 *   categoryConcentrationRisk = clamp((topCategoryPct - 30) × 1.5, 0, 45)
 *   locationConcentrationRisk = clamp((topLocationPct - 40) × 0.8, 0, 35)
 *   repeatTitleRisk           = clamp(repeatTitleCount × 4, 0, 20)
 *   score                     = min(100, categoryConcentrationRisk + locationConcentrationRisk + repeatTitleRisk)
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"
import { clamp } from "../types"

const WINDOW_DAYS = 90
const MIN_ISSUES  = 15

export async function analyzeRecurringIncidents(orgId: string): Promise<DomainResult> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const issues = await prisma.issue.findMany({
    where: { organizationId: orgId, createdAt: { gte: windowStart } },
    select: { id: true, category: true, locationId: true, title: true },
  })

  const totalIssueCount = issues.length
  const dataPointCount  = totalIssueCount
  const dataSufficient  = totalIssueCount >= MIN_ISSUES

  // Category concentration
  const byCat = new Map<string, string[]>()
  for (const i of issues) {
    const cat = i.category ?? "GENERAL"
    if (!byCat.has(cat)) byCat.set(cat, [])
    byCat.get(cat)!.push(i.id)
  }
  const topCat       = Array.from(byCat.entries()).sort((a, b) => b[1].length - a[1].length)[0]
  const topCategoryPct = topCat ? (topCat[1].length / totalIssueCount) * 100 : 0

  // Location concentration
  const byLoc = new Map<string, string[]>()
  for (const i of issues) {
    if (!i.locationId) continue
    if (!byLoc.has(i.locationId)) byLoc.set(i.locationId, [])
    byLoc.get(i.locationId)!.push(i.id)
  }
  const topLoc        = Array.from(byLoc.entries()).sort((a, b) => b[1].length - a[1].length)[0]
  const topLocationPct = topLoc && byLoc.size > 1 ? (topLoc[1].length / totalIssueCount) * 100 : 0

  // Repeat titles (exact match, case-insensitive, min 3 occurrences)
  const byTitle = new Map<string, string[]>()
  for (const i of issues) {
    const key = i.title.toLowerCase().trim()
    if (!byTitle.has(key)) byTitle.set(key, [])
    byTitle.get(key)!.push(i.id)
  }
  const repeatTitles    = Array.from(byTitle.entries()).filter(([, ids]) => ids.length >= 3)
  const repeatTitleCount = repeatTitles.reduce((s, [, ids]) => s + ids.length, 0)

  const rawSignals = {
    windowDays: WINDOW_DAYS, totalIssueCount,
    topCategory: topCat?.[0] ?? null, topCategoryCount: topCat?.[1].length ?? 0, topCategoryPct: Math.round(topCategoryPct),
    topLocationCount: topLoc?.[1].length ?? 0, topLocationPct: Math.round(topLocationPct),
    distinctLocations: byLoc.size, repeatTitleCount, repeatTitlePatterns: repeatTitles.length,
  }

  if (!dataSufficient) {
    return {
      domain: "RECURRING_INCIDENTS", score: null, dataSufficient: false, dataPointCount, rawSignals,
      findings: [{
        domain: "RECURRING_INCIDENTS", subdomain: "insufficient_data",
        dedupKey: `${orgId}:RECURRING_INCIDENTS:insufficient_data`,
        title: "Insufficient incident data",
        description: `Fewer than ${MIN_ISSUES} issues in the last ${WINDOW_DAYS} days. Recurrence analysis requires a minimum volume of incidents.`,
        severity: "INFO", dataSufficient: false, dataPointCount, confidenceScore: 1.0, rawSignals, evidenceIds: [],
      }],
    }
  }

  const categoryConcentrationRisk = clamp((topCategoryPct - 30) * 1.5, 0, 45)
  const locationConcentrationRisk = clamp((topLocationPct - 40) * 0.8, 0, 35)
  const repeatTitleRisk           = clamp(repeatTitleCount * 4, 0, 20)
  const score = Math.min(100, Math.round(categoryConcentrationRisk + locationConcentrationRisk + repeatTitleRisk))

  const findings: DetectedFinding[] = []

  if (topCategoryPct >= 40 && topCat) {
    findings.push({
      domain: "RECURRING_INCIDENTS", subdomain: "category_concentration",
      dedupKey: `${orgId}:RECURRING_INCIDENTS:category_concentration`,
      title: `${Math.round(topCategoryPct)}% of issues are category "${topCat[0]}"`,
      description: `${topCat[1].length} of ${totalIssueCount} issues (${Math.round(topCategoryPct)}%) in the last ${WINDOW_DAYS} days are in the "${topCat[0]}" category. High single-category concentration suggests an unaddressed systemic root cause.`,
      severity: topCategoryPct >= 60 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: topCat[1].length, confidenceScore: 0.85,
      rawSignals,
      evidenceIds: topCat[1].slice(0, 20).map(id => ({ entityType: "Issue", entityId: id })),
    })
  }

  if (topLocationPct >= 50 && topLoc && byLoc.size > 1) {
    findings.push({
      domain: "RECURRING_INCIDENTS", subdomain: "location_concentration",
      dedupKey: `${orgId}:RECURRING_INCIDENTS:location_concentration`,
      title: `Single location accounts for ${Math.round(topLocationPct)}% of incidents`,
      description: `One location generated ${topLoc[1].length} of ${totalIssueCount} issues (${Math.round(topLocationPct)}%) in the last ${WINDOW_DAYS} days. This concentration may indicate a site-specific hazard or process deficiency requiring targeted investigation.`,
      severity: topLocationPct >= 70 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: topLoc[1].length, confidenceScore: 0.85,
      rawSignals,
      evidenceIds: topLoc[1].slice(0, 20).map(id => ({ entityType: "Issue", entityId: id })),
    })
  }

  for (const [title, ids] of repeatTitles.slice(0, 3)) {
    findings.push({
      domain: "RECURRING_INCIDENTS", subdomain: "repeat_title",
      dedupKey: `${orgId}:RECURRING_INCIDENTS:repeat_title:${title.slice(0, 60)}`,
      title: `"${title.slice(0, 80)}" repeated ${ids.length} times`,
      description: `The issue "${title}" has been reported ${ids.length} times in the last ${WINDOW_DAYS} days. Repeated identical issues indicate the root cause has not been resolved.`,
      severity: ids.length >= 5 ? "HIGH" : "MEDIUM",
      dataSufficient: true, dataPointCount: ids.length, confidenceScore: 0.8,
      rawSignals,
      evidenceIds: ids.slice(0, 20).map(id => ({ entityType: "Issue", entityId: id })),
    })
  }

  return { domain: "RECURRING_INCIDENTS", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
