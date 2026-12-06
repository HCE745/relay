import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { getSalesSession } from "@/lib/sales-auth"
import { prisma } from "@/lib/prisma"

// ── Anthropic web-search call ─────────────────────────────────────────────────

interface AnthropicContentBlock {
  type: string
  text?: string
}

interface AnthropicResponse {
  content: AnthropicContentBlock[]
}

interface ResearchData {
  researchSummary: string
  operationalPainPoints: string
  relayFitReasons: string
  suggestedDemoEmphasis: string
  suggestedOutreachAngle: string
  decisionMakerTitles: string[]
  relayUseCases: string[]
  discoveryQuestions: string[]
  talkingPoints: string[]
  aiFitScore: number
  confidenceScore: number
  employeeCountMin: number | null
  employeeCountMax: number | null
  locationsCount: number | null
  headquartersCity: string | null
  headquartersState: string | null
  linkedinUrl: string | null
}

async function researchCompany(
  companyName: string,
  website: string | null,
  industry: string | null,
  employeeCountMin: number | null,
  employeeCountMax: number | null,
  locationsCount: number | null,
): Promise<ResearchData | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) {
    console.error("[prospect-research] ANTHROPIC_API_KEY not set")
    return null
  }

  const contextLines: string[] = [
    `Company name: ${companyName}`,
  ]
  if (website) contextLines.push(`Website: ${website}`)
  if (industry) contextLines.push(`Industry: ${industry}`)
  if (employeeCountMin != null || employeeCountMax != null) {
    const min = employeeCountMin ?? "?"
    const max = employeeCountMax ?? "?"
    contextLines.push(`Known employee range: ${min}–${max}`)
  }
  if (locationsCount != null) {
    contextLines.push(`Known locations: ${locationsCount}`)
  }

  const prompt = `You are a B2B sales researcher for Relay (getrelay.software), an operational coordination platform built specifically for manufacturing and industrial facilities. Relay helps plants and facilities manage daily tasks, shift handoffs, maintenance requests, issue reporting, QR-code asset tracking, safety checklists, and cross-team communication.

Research the following company using web search:

${contextLines.join("\n")}

IMPORTANT RULES:
- Do NOT fabricate employee names, email addresses, or specific internal operational problems you cannot verify.
- Clearly distinguish verified facts from reasonable industry assumptions.
- If you cannot find specific information, say so rather than inventing it.
- Do not use generic equipment-breakdown messaging as the outreach angle.

Relay's ideal customer:
- Manufacturing plants, food & beverage producers, industrial facilities, warehouses, distribution centers
- 50–500 employees, single or multi-site (sweet spot: 1–10 facilities)
- Operational teams dealing with paper-based processes, siloed shift communication, maintenance backlogs, compliance tracking, new employee training

Research tasks (use web search for each):
1. Company overview: what they manufacture/produce, what their facilities look like, production process details if available
2. Actual employee count and number of facilities/plants/sites
3. Headquarters city and state; note any satellite locations
4. LinkedIn company page URL
5. Products they make and their manufacturing process (e.g. injection molding, assembly, food processing, metalworking)
6. Facility characteristics: shift-based work, seasonal patterns, compliance requirements (FDA, OSHA, ISO, SQF, etc.)
7. Operational pain points most likely at a company like this — be specific to their industry and size, not generic
8. How Relay would specifically help this company (match to their operations, not generic "task management")
9. Potential Relay use cases at this specific company (e.g. "shift handoff notes between production supervisors", "maintenance work order tracking for press machines", "FDA-required sanitation checklists")
10. Decision-maker titles at a company this size in this industry (operations manager, plant manager, VP manufacturing, maintenance manager, etc.)
11. 2–3 specific discovery questions a salesperson should ask this company
12. 2–3 company-specific outreach talking points (not generic)
13. Best outreach angle: what operational problem should we lead with for THIS company?

Fit scoring:
aiFitScore 0–100:
- Manufacturing/food & beverage/industrial/warehouse base: 75–100
- Other industrial/facilities/field services: 55–75
- Other: 20–55
- +10 if 2+ facilities, +5 if shift-based, +5 if compliance-heavy, +10 if 50–500 employees
- Cap at 100

confidenceScore 0–100: how much verified information did you find? (90+ = detailed public info, 60 = moderate, 30 = minimal)

Return ONLY valid JSON (no markdown, no explanation):
{
  "researchSummary": "3–5 sentence overview: what they make, how big they are, what their operations look like",
  "operationalPainPoints": "3–5 sentences on SPECIFIC likely pain points, grounded in their industry and size. Distinguish verified from assumed.",
  "relayFitReasons": "2–3 sentences on why Relay fits THIS company specifically",
  "suggestedDemoEmphasis": "1–2 sentences on which Relay modules to highlight for this company",
  "suggestedOutreachAngle": "1–2 sentence opening hook for a cold email — specific to their operation, not generic",
  "decisionMakerTitles": ["array of job titles that buy or influence ops software at this type of company"],
  "relayUseCases": ["specific use case 1 at this facility", "specific use case 2", "specific use case 3"],
  "discoveryQuestions": ["question to ask about their operation 1", "question 2", "question 3"],
  "talkingPoints": ["talking point 1 specific to this company", "talking point 2", "talking point 3"],
  "aiFitScore": 0,
  "confidenceScore": 0,
  "employeeCountMin": null,
  "employeeCountMax": null,
  "locationsCount": null,
  "headquartersCity": null,
  "headquartersState": null,
  "linkedinUrl": null
}`

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key":         apiKey,
        "anthropic-version": "2023-06-01",
        "content-type":      "application/json",
      },
      body: JSON.stringify({
        model:      "claude-sonnet-5-5",
        max_tokens: 2500,
        tools: [
          {
            type:     "web_search_20260209",
            name:     "web_search",
            max_uses: 6,
          },
        ],
        messages: [{ role: "user", content: prompt }],
      }),
      signal: AbortSignal.timeout(120_000),
    })

    if (!res.ok) {
      const body = await res.text().catch(() => "")
      console.error("[prospect-research] Anthropic error:", res.status, body.slice(0, 300))
      return null
    }

    const data = (await res.json()) as AnthropicResponse

    // Extract the text content block — the model returns its final JSON answer there
    const textBlock = data.content.findLast((c) => c.type === "text" && c.text)
    const raw = textBlock?.text?.trim() ?? ""

    // Strip markdown fences if the model wrapped the JSON
    const jsonStr = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim()

    const parsed = JSON.parse(jsonStr) as ResearchData
    return parsed
  } catch (err) {
    console.error("[prospect-research] researchCompany failed:", err)
    return null
  }
}

// ── Route handler ─────────────────────────────────────────────────────────────

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  // Allow super admins and authorized sales reps (with ownership check)
  const session   = await getSession()
  const salesInfo = session?.superAdmin ? null : await getSalesSession()

  if (!session?.superAdmin && !salesInfo) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id } = await params
  const { searchParams } = new URL(_req.url)
  const force = searchParams.get("force") === "true"

  const existing = await prisma.prospect.findUnique({ where: { id } })
  if (!existing) {
    return NextResponse.json({ error: "Prospect not found" }, { status: 404 })
  }

  // Reps may only research their own assigned prospects
  if (salesInfo?.isRep && existing.assignedToId !== salesInfo.salesUserId) {
    return NextResponse.json({ error: "You can only research your own prospects" }, { status: 403 })
  }

  // Cache: skip the AI call if researched within 7 days (unless force=true).
  // Research results are stored on the Prospect; re-running costs ~$0.04 per call.
  if (!force && existing.dateResearched) {
    const ageMs = Date.now() - new Date(existing.dateResearched).getTime()
    const sevenDays = 7 * 24 * 60 * 60 * 1000
    if (ageMs < sevenDays) {
      return NextResponse.json({ prospect: existing, cached: true })
    }
  }

  const research = await researchCompany(
    existing.companyName,
    existing.website,
    existing.industry,
    existing.employeeCountMin,
    existing.employeeCountMax,
    existing.locationsCount,
  )

  if (!research) {
    return NextResponse.json({ error: "AI research failed" }, { status: 502 })
  }

  // relayUseCases, discoveryQuestions, talkingPoints are added in migration 0092;
  // cast to satisfy the Prisma type until the migration is applied and client regenerated
  const prospect = await (prisma.prospect.update as (args: unknown) => Promise<unknown>)({
    where: { id },
    data: {
      researchSummary:        research.researchSummary,
      operationalPainPoints:  research.operationalPainPoints,
      relayFitReasons:        research.relayFitReasons,
      suggestedDemoEmphasis:  research.suggestedDemoEmphasis,
      suggestedOutreachAngle: research.suggestedOutreachAngle,
      decisionMakerTitles:    research.decisionMakerTitles   ?? [],
      relayUseCases:          research.relayUseCases          ?? [],
      discoveryQuestions:     research.discoveryQuestions     ?? [],
      talkingPoints:          research.talkingPoints          ?? [],
      aiFitScore:             Math.min(100, Math.max(0, Math.round(research.aiFitScore))),
      confidenceScore:        Math.min(100, Math.max(0, Math.round(research.confidenceScore))),
      employeeCountMin:       research.employeeCountMin ?? existing.employeeCountMin,
      employeeCountMax:       research.employeeCountMax ?? existing.employeeCountMax,
      locationsCount:         research.locationsCount   ?? existing.locationsCount,
      headquartersCity:       research.headquartersCity  ?? existing.headquartersCity,
      headquartersState:      research.headquartersState ?? existing.headquartersState,
      linkedinUrl:            research.linkedinUrl       ?? existing.linkedinUrl,
      dateResearched:         new Date(),
    },
  })

  return NextResponse.json({ prospect })
}
