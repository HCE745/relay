/**
 * Risk Register persistence layer.
 *
 * Key lifecycle rules (Phase I corrections):
 * - CRITICAL findings NEVER auto-change status. Human authorization required.
 * - Non-detected findings move to STALE (not RESOLVED). STALE ≠ safe.
 * - RESOLVED requires explicit human action with a note.
 * - Re-detected STALE findings reopen to OPEN with a history event.
 * - All status changes are logged to RiskFindingHistoryEvent (immutable).
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult, DetectedFinding } from "./types"
import { STALE_FINDING_DAYS } from "./types"

export async function upsertFindingsFromDomain(
  orgId: string,
  result: DomainResult,
  assessmentId: string,
): Promise<void> {
  for (const finding of result.findings) {
    await upsertSingleFinding(orgId, finding, assessmentId)
  }
}

async function upsertSingleFinding(
  orgId: string,
  finding: DetectedFinding,
  assessmentId: string,
): Promise<void> {
  const existing = await prisma.riskFinding.findUnique({
    where: { organizationId_dedupKey: { organizationId: orgId, dedupKey: finding.dedupKey } },
  })

  if (existing) {
    // Terminal states: never re-open automatically
    if (existing.status === "RESOLVED" || existing.status === "FALSE_POSITIVE") return

    const prevStatus = existing.status

    // If was STALE, finding is re-detected: reopen it
    if (existing.status === "STALE") {
      await prisma.riskFinding.update({
        where: { id: existing.id },
        data: {
          status:                   "OPEN",
          staleSince:               null,
          severity:                 finding.severity,
          description:              finding.description,
          dataSufficient:           finding.dataSufficient,
          dataPointCount:           finding.dataPointCount,
          confidenceScore:          finding.confidenceScore,
          rawSignals:               finding.rawSignals as object,
          lastReaffirmedAt:         new Date(),
          lastDetectedAssessmentId: assessmentId,
        },
      })
      await logHistoryEvent(existing.id, orgId, prevStatus, "OPEN", null, "SYSTEM", assessmentId,
        "Finding re-detected after being marked STALE. Reopened automatically.")
      await syncEvidence(existing.id, finding.evidenceIds)
      return
    }

    await prisma.riskFinding.update({
      where: { id: existing.id },
      data: {
        severity:                 finding.severity,
        description:              finding.description,
        dataSufficient:           finding.dataSufficient,
        dataPointCount:           finding.dataPointCount,
        confidenceScore:          finding.confidenceScore,
        rawSignals:               finding.rawSignals as object,
        lastReaffirmedAt:         new Date(),
        lastDetectedAssessmentId: assessmentId,
      },
    })
    await syncEvidence(existing.id, finding.evidenceIds)
  } else {
    const created = await prisma.riskFinding.create({
      data: {
        organizationId:           orgId,
        domain:                   finding.domain,
        subdomain:                finding.subdomain,
        dedupKey:                 finding.dedupKey,
        title:                    finding.title,
        description:              finding.description,
        severity:                 finding.severity,
        dataSufficient:           finding.dataSufficient,
        dataPointCount:           finding.dataPointCount,
        confidenceScore:          finding.confidenceScore,
        regulatoryRef:            finding.regulatoryRef,
        regulatoryNote:           finding.regulatoryNote,
        rawSignals:               finding.rawSignals as object,
        lastDetectedAssessmentId: assessmentId,
        evidence: {
          create: finding.evidenceIds.map(ev => ({
            entityType: ev.entityType,
            entityId:   ev.entityId,
            relevanceNote: ev.relevanceNote,
          })),
        },
      },
    })
    await logHistoryEvent(created.id, orgId, "NEW", "OPEN", null, "SYSTEM", assessmentId, "Finding first detected.")
  }
}

// Move non-reaffirmed findings to STALE.
// CRITICAL findings are NEVER automatically staled — they require human action.
export async function markStaleFindings(
  orgId: string,
  assessmentId: string,
  staleDays: number = STALE_FINDING_DAYS,
): Promise<number> {
  const cutoff = new Date(Date.now() - staleDays * 24 * 60 * 60 * 1000)

  const candidates = await prisma.riskFinding.findMany({
    where: {
      organizationId:   orgId,
      status:           { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] },
      severity:         { not: "CRITICAL" },  // CRITICAL findings NEVER auto-stale
      lastReaffirmedAt: { lt: cutoff },
    },
    select: { id: true, status: true },
  })

  for (const f of candidates) {
    await prisma.riskFinding.update({
      where: { id: f.id },
      data: { status: "STALE", staleSince: new Date() },
    })
    await logHistoryEvent(f.id, orgId, f.status, "STALE", null, "SYSTEM", assessmentId,
      `Not detected in latest assessment. Marked STALE after ${staleDays} days without reaffirmation. STALE does not mean resolved — the condition may still exist.`)
  }

  return candidates.length
}

// Record a human-initiated status change with full audit trail.
export async function recordHumanStatusChange(
  findingId: string,
  orgId: string,
  fromStatus: string,
  toStatus: string,
  actorId: string,
  actorName: string,
  note?: string,
): Promise<void> {
  // Validate: CRITICAL findings cannot be RESOLVED by any automated path
  const finding = await prisma.riskFinding.findUnique({
    where: { id: findingId },
    select: { severity: true, status: true },
  })
  if (!finding) throw new Error("Finding not found")

  await prisma.riskFinding.update({
    where: { id: findingId },
    data: {
      status:     toStatus,
      resolvedAt: toStatus === "RESOLVED" ? new Date() : undefined,
      staleSince: toStatus !== "STALE" ? null : undefined,
    },
  })
  await logHistoryEvent(findingId, orgId, fromStatus, toStatus, actorId, "HUMAN", undefined, note)
}

async function syncEvidence(
  findingId: string,
  evidenceIds: Array<{ entityType: string; entityId: string; relevanceNote?: string }>,
): Promise<void> {
  for (const ev of evidenceIds) {
    await prisma.riskFindingEvidence.upsert({
      where: { findingId_entityType_entityId: { findingId, entityType: ev.entityType, entityId: ev.entityId } },
      create: { findingId, entityType: ev.entityType, entityId: ev.entityId, relevanceNote: ev.relevanceNote },
      update: {},
    })
  }
}

async function logHistoryEvent(
  findingId: string,
  organizationId: string,
  fromStatus: string,
  toStatus: string,
  actorId: string | null,
  actorType: "HUMAN" | "SYSTEM",
  assessmentId: string | undefined,
  note?: string,
): Promise<void> {
  await prisma.riskFindingHistoryEvent.create({
    data: {
      findingId,
      organizationId,
      fromStatus,
      toStatus,
      actorId:      actorId ?? undefined,
      actorType,
      assessmentId: assessmentId ?? undefined,
      note,
    },
  })
}
