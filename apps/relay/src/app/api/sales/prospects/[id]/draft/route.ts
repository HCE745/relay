import "server-only"
export const dynamic = "force-dynamic"
export const maxDuration = 60

import { NextRequest, NextResponse } from "next/server"
import { getSalesSession } from "@/lib/sales-auth"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import Anthropic from "@anthropic-ai/sdk"

/**
 * POST /api/sales/prospects/[id]/draft
 * Generate an AI cold-email draft for a prospect.
 * Accessible to authorized sales reps (own prospects) and managers.
 *
 * Body: { contactId? }  — optional, specifies the target contact
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const info = await getSalesSession()
  if (!info) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id: prospectId } = await params

  const prospect = await prisma.prospect.findUnique({
    where: { id: prospectId },
    select: {
      id:                    true,
      companyName:           true,
      website:               true,
      industry:              true,
      headquartersCity:      true,
      headquartersState:     true,
      employeeCountMin:      true,
      employeeCountMax:      true,
      locationsCount:        true,
      researchSummary:       true,
      operationalPainPoints: true,
      relayFitReasons:       true,
      suggestedOutreachAngle:true,
      assignedToId:          true,
    },
  })
  if (!prospect) return NextResponse.json({ error: "Prospect not found" }, { status: 404 })

  if (info.isRep && prospect.assignedToId !== info.salesUserId) {
    return NextResponse.json({ error: "You can only draft emails for your own prospects" }, { status: 403 })
  }

  const { contactId } = (await req.json().catch(() => ({}))) as { contactId?: string }

  let contactName: string | null = null
  let contactTitle: string | null = null
  if (contactId) {
    const contact = await prisma.prospectContact.findUnique({
      where: { id: contactId },
      select: { name: true, title: true, prospectId: true },
    })
    if (contact?.prospectId === prospectId) {
      contactName  = contact.name  ?? null
      contactTitle = contact.title ?? null
    }
  }

  // Build sender name
  const session     = await getSession()
  const senderName  = info.salesUserName ?? session?.name ?? "Will"

  const location     = [prospect.headquartersCity, prospect.headquartersState].filter(Boolean).join(", ") || "the Midwest"
  const employees    = prospect.employeeCountMin
    ? `${prospect.employeeCountMin}–${prospect.employeeCountMax ?? "?"} employees`
    : "a mid-size team"
  const locations    = prospect.locationsCount
    ? `${prospect.locationsCount} location${prospect.locationsCount !== 1 ? "s" : ""}`
    : "one or more facilities"

  const contextParts: string[] = [
    `Company: ${prospect.companyName}`,
    prospect.industry ? `Industry: ${prospect.industry}` : "",
    `Location: ${location}`,
    `Size: ${employees}, ${locations}`,
    prospect.researchSummary       ? `Background: ${prospect.researchSummary}` : "",
    prospect.operationalPainPoints ? `Pain points: ${prospect.operationalPainPoints}` : "",
    prospect.relayFitReasons       ? `Why Relay fits: ${prospect.relayFitReasons}` : "",
    prospect.suggestedOutreachAngle ? `Suggested angle: ${prospect.suggestedOutreachAngle}` : "",
    // relayUseCases and talkingPoints are added in migration 0092
    (prospect as Record<string, unknown> & { relayUseCases?: string[] }).relayUseCases?.length
      ? `Specific use cases: ${((prospect as Record<string, unknown> & { relayUseCases?: string[] }).relayUseCases ?? []).join("; ")}` : "",
    (prospect as Record<string, unknown> & { talkingPoints?: string[] }).talkingPoints?.length
      ? `Talking points: ${((prospect as Record<string, unknown> & { talkingPoints?: string[] }).talkingPoints ?? []).join("; ")}` : "",
    contactName  ? `Recipient name: ${contactName}` : "",
    contactTitle ? `Recipient title: ${contactTitle}` : "",
  ].filter(Boolean)

  const prompt = `Write a short B2B cold outreach email from ${senderName} at Relay to ${contactName ? `${contactName} (${contactTitle ?? "decision-maker"}) at` : "a decision-maker at"} ${prospect.companyName}.

What Relay does: operational coordination software for manufacturing and industrial facilities — issue reporting, shift handoff notes, maintenance work orders, QR-code asset tracking, checklists, and cross-team communication.

Context:
${contextParts.join("\n")}

Rules:
- Subject line: specific to their operation (not "Quick question" or "Following up")
- Body: 4–5 sentences. Opening observation about their specific operation → one operational pain point they likely have → what Relay does about it → one specific Relay feature or use case that fits them → clear one-sentence CTA (5-min call or demo link)
- Tone: peer-to-peer, direct, conversational. No "I hope this finds you well", "game-changer", "leverage", or "synergize"
- Do NOT fabricate internal company problems, employee names, or specific incidents
- End with: ${senderName} | Relay

Return ONLY valid JSON: {"subject": "...", "body": "..."}`

  try {
    const apiKey = process.env.ANTHROPIC_API_KEY
    if (!apiKey) return NextResponse.json({ error: "AI not configured" }, { status: 503 })

    const anthropic = new Anthropic({ apiKey })
    const response  = await anthropic.messages.create({
      model:      "claude-haiku-5-5",
      max_tokens: 1000,
      system:     "You are a B2B cold email writer. Output only valid JSON with keys 'subject' and 'body'. No markdown. No explanation.",
      messages:   [{ role: "user", content: prompt }],
    })

    const rawText = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .at(-1)?.text?.trim() ?? ""

    const jsonStr = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim()
    const parsed  = JSON.parse(jsonStr) as { subject?: string; body?: string }

    return NextResponse.json({
      subject: parsed.subject?.trim() ?? `Operations at ${prospect.companyName}`,
      body:    parsed.body?.trim()    ?? "",
      note:    "AI-generated draft — review and personalize before sending",
    })
  } catch (err) {
    console.error("[draft] AI draft failed:", err)
    return NextResponse.json({ error: "AI draft generation failed" }, { status: 502 })
  }
}
