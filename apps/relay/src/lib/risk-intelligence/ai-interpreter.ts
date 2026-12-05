/**
 * AI Interpretation layer for Risk Intelligence assessments.
 *
 * Uses Claude Haiku to synthesize statistical signals into human-readable
 * operational insights. Critically:
 * - Only statistical aggregates are sent to the AI — NO raw user-generated text.
 * - Prompt injection safeguard: all inputs are structured numeric/enum values.
 * - Evidence-sensitive caching: cached by assessment ID (immutable after creation).
 * - Graceful degradation: AI failure does not block assessment completion.
 * - Token usage is tracked and stored on the RiskAssessment record.
 *
 * AI output supplements deterministic analysis; it never replaces or overrides scores.
 */

import type { DomainResult } from "./types"
import { DOMAIN_LABELS } from "./types"

export interface AiInterpretation {
  patterns:              string[]
  contributingFactors:   string[]
  potentialConsequences: string[]
  recommendations:       Array<{ priority: "HIGH" | "MEDIUM" | "LOW"; action: string; domain: string }>
  executiveSummary:      string
  confidence:            "HIGH" | "MEDIUM" | "LOW"
  dataLimitations:       string[]
  tokensUsed:            number
}

export async function interpretAssessment(
  domainResults: DomainResult[],
  overallScore: number | null,
  criticalFindingCount: number,
  highFindingCount: number,
  orgName: string,  // used for context, NOT sent to API — only the string "manufacturing organization" is sent
): Promise<AiInterpretation | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return null

  // Build a statistical-only prompt. No raw user text is included.
  const scoredDomains = domainResults.filter(d => d.dataSufficient && d.score !== null)
  const insufficientDomains = domainResults.filter(d => !d.dataSufficient)

  const domainSummary = scoredDomains
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .map(d => {
      const label = DOMAIN_LABELS[d.domain] ?? d.domain
      const dataNote = `${d.dataPointCount} data points`
      return `- ${label}: ${d.score}/100 risk score (${dataNote})`
    })
    .join("\n")

  const insufficientNote = insufficientDomains.length > 0
    ? `\nDomains with insufficient data (scores unavailable): ${insufficientDomains.map(d => DOMAIN_LABELS[d.domain] ?? d.domain).join(", ")}`
    : ""

  const prompt = `You are analyzing operational risk data for a manufacturing organization. All data below is statistical — no incident details, employee names, or organization-identifying information is included.

IMPORTANT CONSTRAINTS:
- Base your analysis ONLY on the statistical data provided. Do not fabricate specific incidents.
- Acknowledge data limitations honestly.
- Do not make specific legal or regulatory compliance determinations.
- Recommendations should be operational, not legal.

RISK SCORES (0–100 scale; higher = more observed risk):
Overall composite: ${overallScore !== null ? `${overallScore}/100` : "insufficient data for composite"}
Active critical findings: ${criticalFindingCount}
Active high findings: ${highFindingCount}

Domain breakdown:
${domainSummary}${insufficientNote}

Based solely on this statistical profile, provide a JSON response with:
{
  "patterns": ["array of 2-4 cross-domain patterns you observe"],
  "contributing_factors": ["array of 2-3 likely operational contributing factors"],
  "potential_consequences": ["array of 2-3 potential operational consequences if unaddressed"],
  "recommendations": [{"priority": "HIGH|MEDIUM|LOW", "action": "specific action", "domain": "domain name"}],
  "executive_summary": "2-3 sentence summary for operational leadership",
  "confidence": "HIGH|MEDIUM|LOW based on data completeness",
  "data_limitations": ["array of data gaps that limit interpretation accuracy"]
}

Respond with valid JSON only. No commentary outside the JSON.`

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method:  "POST",
      headers: {
        "Content-Type":    "application/json",
        "x-api-key":       apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model:      "claude-haiku-5-5",
        max_tokens: 800,
        messages:   [{ role: "user", content: prompt }],
      }),
    })

    if (!response.ok) {
      console.error("[risk-ai] API error:", response.status, await response.text())
      return null
    }

    const data = await response.json() as {
      content:     Array<{ type: string; text: string }>
      usage:       { input_tokens: number; output_tokens: number }
    }

    const rawText    = data.content?.[0]?.text ?? ""
    const tokensUsed = (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0)

    // Parse JSON — if the model returns something we can't parse, degrade gracefully
    let parsed: Record<string, unknown>
    try {
      // Strip any markdown code fences the model might add
      const jsonText = rawText.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "").trim()
      parsed = JSON.parse(jsonText)
    } catch {
      console.error("[risk-ai] Failed to parse AI response as JSON")
      return null
    }

    return {
      patterns:              asStringArray(parsed.patterns),
      contributingFactors:   asStringArray(parsed.contributing_factors),
      potentialConsequences: asStringArray(parsed.potential_consequences),
      recommendations:       asRecommendations(parsed.recommendations),
      executiveSummary:      typeof parsed.executive_summary === "string" ? parsed.executive_summary : "",
      confidence:            asConfidence(parsed.confidence),
      dataLimitations:       asStringArray(parsed.data_limitations),
      tokensUsed,
    }
  } catch (err) {
    console.error("[risk-ai] Interpretation failed:", err)
    return null
  }
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return []
  return val.filter((v): v is string => typeof v === "string")
}

function asConfidence(val: unknown): "HIGH" | "MEDIUM" | "LOW" {
  if (val === "HIGH" || val === "MEDIUM" || val === "LOW") return val
  return "LOW"
}

function asRecommendations(val: unknown): AiInterpretation["recommendations"] {
  if (!Array.isArray(val)) return []
  return val
    .filter(v => v && typeof v === "object")
    .map(v => ({
      priority: (["HIGH", "MEDIUM", "LOW"].includes((v as Record<string,unknown>).priority as string)
        ? (v as Record<string,unknown>).priority
        : "MEDIUM") as "HIGH" | "MEDIUM" | "LOW",
      action: typeof (v as Record<string,unknown>).action === "string" ? (v as Record<string,unknown>).action as string : "",
      domain: typeof (v as Record<string,unknown>).domain === "string" ? (v as Record<string,unknown>).domain as string : "",
    }))
    .filter(r => r.action)
}
