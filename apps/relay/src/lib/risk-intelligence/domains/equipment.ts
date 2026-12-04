/**
 * EQUIPMENT_HEALTH domain analyzer
 *
 * Measures recurring equipment failures and breakdown frequency.
 *
 * Data sufficiency threshold: ≥ 3 equipment-related issues in the 60-day window.
 *
 * Score formula (0–100, higher = better):
 *   base = 100
 *   - recurringAssetPenalty = clamp((recurringAssetCount / max(1, uniqueAssets)) × 100 × 0.5, 0, 50)
 *   - criticalPenalty       = clamp(criticalEquipCount × 8, 0, 30)
 *   score = max(0, base - penalties)
 *
 * A "recurring asset" is any asset appearing in ≥ 3 issues in the window.
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "../types"
import { clamp } from "../types"

const WINDOW_DAYS      = 60
const MIN_ISSUES       = 3
const RECURRENCE_LIMIT = 3  // issues on same asset in window to flag

export async function analyzeEquipmentHealth(orgId: string): Promise<DomainResult> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const equipmentIssues = await prisma.issue.findMany({
    where: {
      organizationId: orgId,
      assetId:        { not: null },
      createdAt:      { gte: windowStart },
    },
    select: { id: true, priority: true, assetId: true, asset: { select: { id: true, name: true } } },
  })

  const totalEquipmentIssues = equipmentIssues.length
  const dataPointCount       = totalEquipmentIssues

  const dataSufficient = totalEquipmentIssues >= MIN_ISSUES

  // Group by asset
  const byAsset = new Map<string, { assetId: string; name: string; issues: string[] }>()
  for (const issue of equipmentIssues) {
    if (!issue.assetId) continue
    if (!byAsset.has(issue.assetId)) {
      byAsset.set(issue.assetId, { assetId: issue.assetId, name: issue.asset?.name ?? issue.assetId, issues: [] })
    }
    byAsset.get(issue.assetId)!.issues.push(issue.id)
  }

  const recurringAssets = Array.from(byAsset.values()).filter(a => a.issues.length >= RECURRENCE_LIMIT)
  const uniqueAssets    = byAsset.size
  const criticalEquipCount = equipmentIssues.filter(i => i.priority === "CRITICAL" || i.priority === "HIGH").length

  const rawSignals = {
    windowDays:          WINDOW_DAYS,
    totalEquipmentIssues,
    uniqueAssets,
    recurringAssetCount: recurringAssets.length,
    criticalEquipCount,
  }

  if (!dataSufficient) {
    return {
      domain:         "EQUIPMENT_HEALTH",
      score:          null,
      dataSufficient: false,
      dataPointCount,
      rawSignals,
      findings:       [{
        domain:          "EQUIPMENT_HEALTH",
        subdomain:       "insufficient_data",
        dedupKey:        `${orgId}:EQUIPMENT_HEALTH:insufficient_data`,
        title:           "Insufficient equipment data",
        description:     `Fewer than ${MIN_ISSUES} asset-linked issues in the last ${WINDOW_DAYS} days.`,
        severity:        "INFO",
        dataSufficient:  false,
        dataPointCount,
        confidenceScore: 1.0,
        rawSignals,
        evidenceIds:     [],
      }],
    }
  }

  const recurringAssetPenalty = clamp(
    (recurringAssets.length / Math.max(1, uniqueAssets)) * 100 * 0.5,
    0, 50,
  )
  const criticalPenalty = clamp(criticalEquipCount * 8, 0, 30)
  const score           = Math.max(0, Math.round(100 - recurringAssetPenalty - criticalPenalty))

  const findings: DetectedFinding[] = []

  for (const asset of recurringAssets) {
    const count    = asset.issues.length
    const severity = count >= 5 ? "HIGH" : "MEDIUM"
    findings.push({
      domain:          "EQUIPMENT_HEALTH",
      subdomain:       "recurring_asset",
      dedupKey:        `${orgId}:EQUIPMENT_HEALTH:recurring_asset:${asset.assetId}`,
      title:           `${asset.name} has ${count} failures in ${WINDOW_DAYS} days`,
      description:     `Asset "${asset.name}" has generated ${count} issues in the last ${WINDOW_DAYS} days, indicating a recurring failure pattern. Investigate root cause and consider preventive maintenance or replacement.`,
      severity,
      dataSufficient:  true,
      dataPointCount:  count,
      confidenceScore: 0.9,
      rawSignals:      { ...rawSignals, assetId: asset.assetId, assetName: asset.name, issueCount: count },
      evidenceIds:     asset.issues.map(id => ({ entityType: "Issue", entityId: id })),
    })
  }

  return { domain: "EQUIPMENT_HEALTH", score, dataSufficient: true, dataPointCount, rawSignals, findings }
}
