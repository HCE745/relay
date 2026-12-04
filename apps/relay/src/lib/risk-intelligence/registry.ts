/**
 * Risk Register persistence layer.
 *
 * Implements deduplication so re-runs update existing findings rather than
 * creating duplicates.  When conditions clear, stale open findings are
 * auto-resolved.
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "./types"

export async function upsertFindingsFromDomain(
  orgId: string,
  result: DomainResult,
): Promise<void> {
  for (const finding of result.findings) {
    const existing = await prisma.riskFinding.findUnique({
      where: { organizationId_dedupKey: { organizationId: orgId, dedupKey: finding.dedupKey } },
    })

    if (existing) {
      // If previously resolved / false-positive, do not reopen automatically
      if (existing.status === "RESOLVED" || existing.status === "FALSE_POSITIVE") continue

      await prisma.riskFinding.update({
        where: { id: existing.id },
        data: {
          severity:         finding.severity,
          description:      finding.description,
          dataSufficient:   finding.dataSufficient,
          dataPointCount:   finding.dataPointCount,
          confidenceScore:  finding.confidenceScore,
          rawSignals:       finding.rawSignals as object,
          lastReaffirmedAt: new Date(),
        },
      })

      // Sync evidence (add new, leave existing)
      for (const ev of finding.evidenceIds) {
        await prisma.riskFindingEvidence.upsert({
          where: {
            findingId_entityType_entityId: {
              findingId:  existing.id,
              entityType: ev.entityType,
              entityId:   ev.entityId,
            },
          },
          create: {
            findingId:     existing.id,
            entityType:    ev.entityType,
            entityId:      ev.entityId,
            relevanceNote: ev.relevanceNote,
          },
          update: {},
        })
      }
    } else {
      await prisma.riskFinding.create({
        data: {
          organizationId:  orgId,
          domain:          finding.domain,
          subdomain:       finding.subdomain,
          dedupKey:        finding.dedupKey,
          title:           finding.title,
          description:     finding.description,
          severity:        finding.severity,
          dataSufficient:  finding.dataSufficient,
          dataPointCount:  finding.dataPointCount,
          confidenceScore: finding.confidenceScore,
          regulatoryRef:   finding.regulatoryRef,
          regulatoryNote:  finding.regulatoryNote,
          rawSignals:      finding.rawSignals as object,
          evidence: {
            create: finding.evidenceIds.map(ev => ({
              entityType:    ev.entityType,
              entityId:      ev.entityId,
              relevanceNote: ev.relevanceNote,
            })),
          },
        },
      })
    }
  }
}

// Auto-resolve open findings that weren't reaffirmed in `staleDays` days.
// This handles conditions that improved naturally (e.g. injury count dropped).
export async function autoResolveStaleFindings(
  orgId: string,
  staleDays: number,
): Promise<number> {
  const cutoff = new Date(Date.now() - staleDays * 24 * 60 * 60 * 1000)
  const { count } = await prisma.riskFinding.updateMany({
    where: {
      organizationId:   orgId,
      status:           { in: ["OPEN", "ACKNOWLEDGED"] },
      lastReaffirmedAt: { lt: cutoff },
    },
    data: {
      status:     "RESOLVED",
      resolvedAt: new Date(),
    },
  })
  return count
}
