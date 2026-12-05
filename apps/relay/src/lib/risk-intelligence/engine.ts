/**
 * Risk Intelligence statistical analysis engine — Phase III.
 *
 * Runs 11 domain analyzers, persists findings via the registry, writes a
 * RiskAssessment snapshot, and optionally runs the AI interpretation layer.
 *
 * Concurrency (Phase III): uses an expiring lease timestamp rather than a
 * permanent boolean flag. A new run may claim the lease only if it is null
 * or has expired. An interrupted run's lease expires automatically after
 * ASSESSMENT_LEASE_MINUTES; no manual recovery is needed.
 *
 * All scoring uses FORMULA_VERSION 2: 0 = no observed risk, 100 = maximum risk.
 * This is OPPOSITE to Relay's existing HealthScore feature.
 */

import { prisma } from "@/lib/prisma"
import type { DomainResult } from "./types"
import { FORMULA_VERSION, ASSESSMENT_LEASE_MINUTES } from "./types"
import { analyzeSafety }                from "./domains/safety"
import { analyzeEquipmentHealth }       from "./domains/equipment"
import { analyzeResponsePerformance }   from "./domains/response"
import { analyzeEscalationPattern }     from "./domains/escalation"
import { analyzeSopCompliance }         from "./domains/sop"
import { analyzeDocumentationQuality }  from "./domains/documentation"
import { analyzeProductionContinuity }  from "./domains/production-continuity"
import { analyzeRecurringIncidents }    from "./domains/recurring-incidents"
import { analyzeFacilityInfrastructure } from "./domains/facility-infrastructure"
import { analyzeEmployeeVoice }         from "./domains/employee-voice"
import { analyzeRegulatoryAwareness }   from "./domains/regulatory-awareness"
import { upsertFindingsFromDomain, markStaleFindings } from "./registry"
import { interpretAssessment }          from "./ai-interpreter"
import { runRegulatoryLibraryAnalysis } from "./regulatory-ai-analyzer"

const WEEKLY_INTERVAL_DAYS = 7

export async function runRiskAnalysis(
  orgId: string,
  triggerReason: "cron" | "manual" | "demo" = "cron",
): Promise<{ assessmentId: string; overallScore: number | null; domainResults: DomainResult[] }> {

  // ── Concurrency guard: expiring lease ────────────────────────────────────
  const now = new Date()
  const leaseExpiry = new Date(now.getTime() + ASSESSMENT_LEASE_MINUTES * 60 * 1000)

  const org = await prisma.organization.findUnique({
    where:  { id: orgId },
    select: { riskAssessmentLeaseExpiresAt: true, riskAssessmentInProgress: true, name: true },
  })

  const activeLease =
    org?.riskAssessmentLeaseExpiresAt !== null &&
    org?.riskAssessmentLeaseExpiresAt !== undefined &&
    org.riskAssessmentLeaseExpiresAt > now

  if (activeLease) {
    throw new Error(
      `Risk assessment already in progress for org ${orgId} ` +
      `(lease expires ${org!.riskAssessmentLeaseExpiresAt!.toISOString()})`
    )
  }

  // Claim the lease
  await prisma.organization.update({
    where: { id: orgId },
    data:  {
      riskAssessmentLeaseExpiresAt: leaseExpiry,
      riskAssessmentInProgress:    true, // keep for backward compat
    },
  })

  // Create a RUNNING assessment record for idempotency tracking
  const assessment = await prisma.riskAssessment.create({
    data: {
      organizationId:   orgId,
      assessmentStatus: "RUNNING",
      formulaVersion:   FORMULA_VERSION,
      triggerReason,
    },
  })

  try {
    // ── Run all 11 domain analyzers in parallel ───────────────────────────────
    const domainResults: DomainResult[] = await Promise.all([
      analyzeSafety(orgId),
      analyzeEquipmentHealth(orgId),
      analyzeResponsePerformance(orgId),
      analyzeEscalationPattern(orgId),
      analyzeSopCompliance(orgId),
      analyzeDocumentationQuality(orgId),
      analyzeProductionContinuity(orgId),
      analyzeRecurringIncidents(orgId),
      analyzeFacilityInfrastructure(orgId),
      analyzeEmployeeVoice(orgId),
      analyzeRegulatoryAwareness(orgId),
    ])

    // ── Persist findings (dedup + upsert) ────────────────────────────────────
    for (const result of domainResults) {
      await upsertFindingsFromDomain(orgId, result, assessment.id)
    }

    // ── Mark non-detected findings as STALE (never RESOLVED automatically) ───
    await markStaleFindings(orgId, assessment.id)

    // ── Compute overall composite score ──────────────────────────────────────
    const scoredDomains       = domainResults.filter(d => d.dataSufficient && d.score !== null)
    const insufficientDomains = domainResults.filter(d => !d.dataSufficient)
    const overallScore        = scoredDomains.length > 0
      ? Math.round(scoredDomains.reduce((s, d) => s + d.score!, 0) / scoredDomains.length)
      : null

    // ── Count active findings ────────────────────────────────────────────────
    const [totalFindings, criticalFindings, highFindings] = await Promise.all([
      prisma.riskFinding.count({
        where: { organizationId: orgId, status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] }, severity: { not: "INFO" } },
      }),
      prisma.riskFinding.count({
        where: { organizationId: orgId, severity: "CRITICAL", status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] } },
      }),
      prisma.riskFinding.count({
        where: { organizationId: orgId, severity: "HIGH", status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] } },
      }),
    ])

    // ── AI interpretation (graceful degradation) ─────────────────────────────
    let aiInterpretation = null
    let aiTokensUsed: number | undefined = undefined

    const aiResult = await interpretAssessment(
      domainResults, overallScore, criticalFindings, highFindings, org?.name ?? "Organization",
    )
    if (aiResult) {
      aiTokensUsed     = aiResult.tokensUsed
      aiInterpretation = {
        patterns:              aiResult.patterns,
        contributingFactors:   aiResult.contributingFactors,
        potentialConsequences: aiResult.potentialConsequences,
        recommendations:       aiResult.recommendations,
        executiveSummary:      aiResult.executiveSummary,
        confidence:            aiResult.confidence,
        dataLimitations:       aiResult.dataLimitations,
      }
    }

    // ── Write domain scores and finalize assessment ───────────────────────────
    await prisma.riskAssessment.update({
      where: { id: assessment.id },
      data:  {
        overallScore,
        scoredDomains:           scoredDomains.length,
        insufficientDataDomains: insufficientDomains.length,
        totalFindings,
        criticalFindings,
        assessmentStatus:        "COMPLETE",
        aiTokensUsed,
        aiInterpretation:        aiInterpretation as object ?? undefined,
        domainScores: {
          create: domainResults.map(d => ({
            organizationId: orgId,
            domain:         d.domain,
            score:          d.score,
            dataSufficient: d.dataSufficient,
            dataPointCount: d.dataPointCount,
            rawSignals:     d.rawSignals as object,
            formulaVersion: FORMULA_VERSION,
          })),
        },
      },
    })

    // ── Phase IV: regulatory library analysis (non-fatal) ────────────────────
    try {
      await runRegulatoryLibraryAnalysis(orgId, assessment.id)
    } catch (err) {
      console.error("[risk-engine] Regulatory library analysis failed (non-fatal):", err)
    }

    // ── Update org scheduling; release lease ─────────────────────────────────
    const nextAssessmentAt = new Date(Date.now() + WEEKLY_INTERVAL_DAYS * 24 * 60 * 60 * 1000)
    await prisma.organization.update({
      where: { id: orgId },
      data:  {
        riskAssessmentLeaseExpiresAt: null,
        riskAssessmentInProgress:     false,
        lastRiskAssessmentAt:         new Date(),
        nextRiskAssessmentAt:         nextAssessmentAt,
      },
    })

    return { assessmentId: assessment.id, overallScore, domainResults }

  } catch (err) {
    // Always clear the lease and in-progress flag; mark assessment failed
    await prisma.organization.update({
      where: { id: orgId },
      data:  { riskAssessmentLeaseExpiresAt: null, riskAssessmentInProgress: false },
    }).catch(() => {})
    await prisma.riskAssessment.update({
      where: { id: assessment.id },
      data:  { assessmentStatus: "FAILED" },
    }).catch(() => {})
    throw err
  }
}

// Called by the daily cron to process orgs that are due for assessment.
export async function processScheduledAssessments(): Promise<{ processed: number; errors: number }> {
  const now = new Date()
  const dueOrgs = await prisma.organization.findMany({
    where: {
      risk_intelligence_enabled: true,
      // Skip orgs with an active (non-expired) lease
      OR: [
        { riskAssessmentLeaseExpiresAt: null },
        { riskAssessmentLeaseExpiresAt: { lte: now } },
      ],
      AND: [
        {
          OR: [
            { nextRiskAssessmentAt: null },
            { nextRiskAssessmentAt: { lte: now } },
          ],
        },
      ],
    },
    select: { id: true },
  })

  let processed = 0, errors = 0
  for (const org of dueOrgs) {
    try {
      await runRiskAnalysis(org.id, "cron")
      processed++
    } catch (err) {
      console.error(`[risk-engine] Failed for org ${org.id}:`, err)
      errors++
    }
  }

  return { processed, errors }
}
