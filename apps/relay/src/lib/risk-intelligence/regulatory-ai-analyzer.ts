/**
 * Regulatory Library AI Analyzer — Phase IV.
 *
 * Uses Claude Haiku with the verified reference library as grounding to identify
 * regulatory standards that may warrant management attention.
 *
 * Security / correctness constraints:
 * - AI prompt contains ONLY statistical aggregates — no raw user text.
 * - AI is instructed to cite only references from the provided library.
 * - Every AI-returned referenceId is validated against the library before persisting.
 * - AI output is explicitly framed as "may warrant attention" — never as a confirmed
 *   violation or definitive compliance determination.
 * - Never infer OSHA recordability when treatment, restricted duty, days away, or
 *   other required information is unavailable.
 * - Graceful degradation: AI failure does not block the main assessment.
 */

import { prisma } from "@/lib/prisma"
import type { RiskSeverity } from "./types"
import {
  loadActiveReferences,
  formatReferenceForPrompt,
  validateReferenceIds,
  type RegulatoryReferenceRecord,
} from "./regulatory-reference-service"

const WINDOW_DAYS = 90

interface RegulatoryAiFinding {
  referenceId:               string
  severity:                  RiskSeverity
  rationale:                 string
  missingInformation:        string
  potentialConsequences:     string
  confidence:                number
  recommendedProfessionalReview: boolean
  assessmentLimitationsNote: string
}

interface AiRegulatoryOutput {
  findings: RegulatoryAiFinding[]
  overallLimitationsNote: string
}

/** Build operational statistics for the AI prompt (no raw user text). */
async function collectOrgStats(orgId: string): Promise<Record<string, unknown>> {
  const windowStart = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const [
    totalIssues,
    injuryCount,
    sopViolationCount,
    safetyIssueCount,
    equipmentIssueCount,
    unacknowledgedIssueCount,
    maintenanceEventCount,
    facilityIssueCount,
  ] = await Promise.all([
    prisma.issue.count({ where: { organizationId: orgId, createdAt: { gte: windowStart } } }),
    prisma.injuryReport.count({ where: { organizationId: orgId, createdAt: { gte: windowStart } } }),
    prisma.issue.count({ where: { organizationId: orgId, sopViolation: true, createdAt: { gte: windowStart } } }),
    prisma.issue.count({ where: { organizationId: orgId, category: "SAFETY", createdAt: { gte: windowStart } } }),
    prisma.issue.count({ where: { organizationId: orgId, category: "EQUIPMENT", createdAt: { gte: windowStart } } }),
    prisma.issue.count({
      where: {
        organizationId: orgId,
        status: "OPEN",
        createdAt: { gte: windowStart },
        acknowledgedAt: null,
      },
    }),
    prisma.issue.count({ where: { organizationId: orgId, category: "MAINTENANCE", createdAt: { gte: windowStart } } }),
    prisma.issue.count({ where: { organizationId: orgId, category: "FACILITY", createdAt: { gte: windowStart } } }),
  ])

  return {
    windowDays: WINDOW_DAYS,
    totalIssues,
    injuryCount,
    sopViolationCount,
    safetyIssueCount,
    equipmentIssueCount,
    maintenanceEventCount,
    facilityIssueCount,
    unacknowledgedIssueCount,
    industryContext: "general_industry_manufacturing",
    jurisdictionContext: "US_federal",
  }
}

/** Call Claude Haiku with the reference library and operational stats. */
async function callRegulatoryAI(
  stats: Record<string, unknown>,
  references: RegulatoryReferenceRecord[],
): Promise<AiRegulatoryOutput | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return null

  const refList = references.map(formatReferenceForPrompt).join("\n---\n")

  const prompt = `You are analyzing operational data for potential regulatory awareness at a general industry manufacturing organization. Your job is to identify which OSHA standards from the provided VERIFIED REFERENCE LIBRARY may warrant management attention based on the statistical operational data.

CRITICAL CONSTRAINTS:
1. Only cite standards from the VERIFIED REFERENCE LIBRARY below — never fabricate citations.
2. Use "may warrant attention" or "warrants review" language — never state confirmed violations.
3. Never determine OSHA injury recordability — that requires specific medical and treatment information not available here.
4. Acknowledge what information is MISSING that would be needed for a complete assessment.
5. Do not make legal determinations. These are operational awareness signals only.
6. If operational data is insufficient to assess a standard, do not include it.

OPERATIONAL DATA (${WINDOW_DAYS}-day window):
${Object.entries(stats).map(([k, v]) => `  ${k}: ${v}`).join("\n")}

VERIFIED REFERENCE LIBRARY (cite ONLY from this list using the exact ID):
${refList}

Identify up to 5 standards from the library that may warrant attention. Prioritize by: (1) number of relevant operational signals, (2) potential severity of consequences, (3) availability of operational evidence.

Respond with valid JSON only, no commentary outside the JSON:
{
  "findings": [
    {
      "referenceId": "<exact id from library>",
      "severity": "CRITICAL|HIGH|MEDIUM|LOW",
      "rationale": "1-2 sentences explaining why this standard may apply based on the operational data",
      "missingInformation": "What specific information is unavailable that would be needed for a complete applicability assessment",
      "potentialConsequences": "Potential consequences if the standard applies and is not addressed",
      "confidence": 0.0-1.0,
      "recommendedProfessionalReview": true|false,
      "assessmentLimitationsNote": "Key limitation of this automated assessment"
    }
  ],
  "overallLimitationsNote": "Brief note on overall limitations of this automated regulatory awareness analysis"
}`

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method:  "POST",
      headers: {
        "Content-Type":      "application/json",
        "x-api-key":         apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model:      "claude-haiku-5-5",
        max_tokens: 1200,
        messages:   [{ role: "user", content: prompt }],
      }),
    })

    if (!response.ok) {
      console.error("[risk-regulatory-ai] API error:", response.status)
      return null
    }

    const data = await response.json() as {
      content: Array<{ type: string; text: string }>
    }

    const rawText = data.content?.[0]?.text ?? ""
    const jsonText = rawText.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "").trim()

    let parsed: Record<string, unknown>
    try { parsed = JSON.parse(jsonText) } catch {
      console.error("[risk-regulatory-ai] Failed to parse AI response")
      return null
    }

    const rawFindings = Array.isArray(parsed.findings) ? parsed.findings : []
    const findings: RegulatoryAiFinding[] = rawFindings
      .filter((f): f is Record<string, unknown> => f && typeof f === "object")
      .map(f => ({
        referenceId:               typeof f.referenceId === "string"           ? f.referenceId : "",
        severity:                  asRiskSeverity(f.severity),
        rationale:                 typeof f.rationale === "string"             ? f.rationale : "",
        missingInformation:        typeof f.missingInformation === "string"    ? f.missingInformation : "",
        potentialConsequences:     typeof f.potentialConsequences === "string" ? f.potentialConsequences : "",
        confidence:                typeof f.confidence === "number"            ? Math.min(1, Math.max(0, f.confidence)) : 0.5,
        recommendedProfessionalReview: f.recommendedProfessionalReview === true,
        assessmentLimitationsNote: typeof f.assessmentLimitationsNote === "string" ? f.assessmentLimitationsNote : "",
      }))
      .filter(f => f.referenceId && f.rationale)

    return {
      findings,
      overallLimitationsNote:
        typeof parsed.overallLimitationsNote === "string" ? parsed.overallLimitationsNote : "",
    }
  } catch (err) {
    console.error("[risk-regulatory-ai] Call failed:", err)
    return null
  }
}

/** Persist validated regulatory findings to the Risk Register. */
async function persistRegulatoryFindings(
  orgId:        string,
  assessmentId: string,
  findings:     RegulatoryAiFinding[],
  validIds:     Set<string>,
  references:   Map<string, RegulatoryReferenceRecord>,
): Promise<void> {
  for (const finding of findings) {
    if (!validIds.has(finding.referenceId)) continue
    const ref = references.get(finding.referenceId)
    if (!ref) continue

    const dedupKey = `${orgId}:REGULATORY_AWARENESS:library:${finding.referenceId}`
    const title = `${ref.standardIdentifier} — ${ref.officialTitle.substring(0, 60)}${ref.officialTitle.length > 60 ? "…" : ""}: potential applicability`

    await prisma.riskFinding.upsert({
      where:  { organizationId_dedupKey: { organizationId: orgId, dedupKey } },
      create: {
        organizationId:              orgId,
        domain:                      "REGULATORY_AWARENESS",
        subdomain:                   `library_${finding.referenceId}`,
        dedupKey,
        title,
        description:                 finding.rationale,
        severity:                    finding.severity,
        status:                      "OPEN",
        dataSufficient:              true,
        dataPointCount:              1,
        confidenceScore:             finding.confidence,
        regulatoryRef:               ref.standardIdentifier,
        regulatoryNote:              `PRELIMINARY — AI-generated awareness signal using verified reference ${ref.dedupTag}. Not a legal determination. Professional review recommended.`,
        regulatoryReferenceId:       finding.referenceId,
        jurisdictionCode:            ref.jurisdiction,
        missingInformation:          finding.missingInformation,
        potentialConsequences:       finding.potentialConsequences,
        assessmentLimitationsNote:   finding.assessmentLimitationsNote,
        regulatoryManagementStatus:  "PENDING_REVIEW",
        rawSignals:                  { source: "REGULATORY_LIBRARY_ANALYSIS", referenceId: finding.referenceId, confidence: finding.confidence, assessmentId },
        formulaVersion:              2,
        lastDetectedAssessmentId:    assessmentId,
        lastReaffirmedAt:            new Date(),
      },
      update: {
        title,
        description:                 finding.rationale,
        severity:                    finding.severity,
        confidenceScore:             finding.confidence,
        missingInformation:          finding.missingInformation,
        potentialConsequences:       finding.potentialConsequences,
        assessmentLimitationsNote:   finding.assessmentLimitationsNote,
        rawSignals:                  { source: "REGULATORY_LIBRARY_ANALYSIS", referenceId: finding.referenceId, confidence: finding.confidence, assessmentId },
        lastDetectedAssessmentId:    assessmentId,
        lastReaffirmedAt:            new Date(),
        // Reopen if stale
        ...(await shouldReopen(orgId, dedupKey) && { status: "OPEN", staleSince: null }),
      },
    })
  }
}

async function shouldReopen(orgId: string, dedupKey: string): Promise<boolean> {
  const f = await prisma.riskFinding.findUnique({
    where:  { organizationId_dedupKey: { organizationId: orgId, dedupKey } },
    select: { status: true },
  })
  return f?.status === "STALE"
}

/** Main entry point called by the engine after the main assessment completes. */
export async function runRegulatoryLibraryAnalysis(
  orgId:        string,
  assessmentId: string,
): Promise<{ findingsUpserted: number; skipped: boolean }> {
  // Load reference library
  const refList = await loadActiveReferences()
  if (refList.length === 0) {
    return { findingsUpserted: 0, skipped: true }
  }
  const refMap = new Map(refList.map(r => [r.id, r]))

  // Collect operational stats
  const stats = await collectOrgStats(orgId)

  // Call AI
  const aiOutput = await callRegulatoryAI(stats, refList)
  if (!aiOutput || aiOutput.findings.length === 0) {
    return { findingsUpserted: 0, skipped: false }
  }

  // Validate all referenceIds before persisting
  const candidateIds = aiOutput.findings.map(f => f.referenceId)
  const validIds     = await validateReferenceIds(candidateIds)

  const validFindings = aiOutput.findings.filter(f => validIds.has(f.referenceId))

  await persistRegulatoryFindings(orgId, assessmentId, validFindings, validIds, refMap)

  return { findingsUpserted: validFindings.length, skipped: false }
}

function asRiskSeverity(val: unknown): RiskSeverity {
  if (val === "CRITICAL" || val === "HIGH" || val === "MEDIUM" || val === "LOW" || val === "INFO") return val
  return "MEDIUM"
}
