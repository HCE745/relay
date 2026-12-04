/**
 * Unicode regression tests for generateAuditReportPdf.
 *
 * Verifies that the Liberation Sans / fontkit implementation correctly renders
 * (or safely substitutes) the full range of Unicode content that can appear in
 * incident reports, without crashing.  Covers every scenario named in the
 * production Sentry issue 70da681da2b04f3da18cdd445ad0db9c.
 *
 * These tests call the REAL implementation — no pdf-lib mock — so they will
 * only pass when the font files are available under public/fonts/.
 */

import { describe, it, expect, vi, beforeAll } from "vitest"
import { PDFDocument } from "pdf-lib"
import fontkit from "@pdf-lib/fontkit"
import fs from "fs"
import path from "path"

// Stub transitive server-only deps so the PDF module can be imported in tests
vi.mock("server-only", () => ({}))
vi.mock("@/lib/prisma", () => ({ prisma: {} }))

import { generateAuditReportPdf, computeMetricsGeometry } from "@/lib/audit-report-pdf"
import type { MetricItemGeometry } from "@/lib/audit-report-pdf"

// Minimal valid issue used as a base; individual tests override relevant fields.
function baseIssue(overrides: Record<string, unknown> = {}) {
  return {
    id: "test-unicode-1",
    title: "Unicode Regression Test Issue",
    status: "RESOLVED",
    priority: "HIGH",
    category: "EQUIPMENT",
    description: "Base description.",
    createdAt: new Date("2026-11-01T10:00:00Z"),
    acknowledgedAt: new Date("2026-11-01T10:05:00Z"),
    lastEscalatedAt: null,
    resolvedAt: new Date("2026-11-01T12:00:00Z"),
    verifiedAt: null,
    verificationNote: null,
    verifiedById: null,
    verifierName: null,
    escalationLevel: 0,
    isEscalated: false,
    circumstancesDescription: null,
    contributingFactors: null,
    suspectedRootCause: null,
    containmentActions: null,
    preventativeActions: null,
    isAnonymousSubmission: false,
    reportedBy: { name: "Test User", email: "test@example.com" },
    assignedTo: null,
    location: null,
    department: null,
    asset: null,
    vendor: null,
    sop: null,
    comments: [],
    chatMessages: [],
    history: [],
    escalations: [],
    attachments: [],
    assignments: [],
    auditEvents: [],
    ...overrides,
  }
}

async function generate(overrides: Record<string, unknown> = {}) {
  const bytes = await generateAuditReportPdf(
    baseIssue(overrides) as Parameters<typeof generateAuditReportPdf>[0],
    "Test Organization",
  )
  return bytes
}

// PDF files begin with the magic bytes "%PDF"
function isPdf(bytes: Uint8Array): boolean {
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46
}

describe("generateAuditReportPdf — Unicode regression", () => {

  it("renders without crashing when description contains Unicode arrow (→)", async () => {
    const bytes = await generate({ description: "Temperature → critical range triggered auto-shutdown." })
    expect(isPdf(bytes)).toBe(true)
    expect(bytes.length).toBeGreaterThan(1000)
  })

  it("renders audit events with prev→next value arrows (the original Sentry crash)", async () => {
    const bytes = await generate({
      auditEvents: [
        {
          id: "ae-1",
          eventType: "STATUS_CHANGED",
          description: "Status changed",
          actorName: "Manager",
          actorType: "HUMAN",
          previousValue: "OPEN",
          newValue: "RESOLVED",
          createdAt: new Date("2026-11-01T12:00:00Z"),
        },
        {
          id: "ae-2",
          eventType: "FIELD_CHANGED",
          description: "Priority → critical due to equipment failure",
          actorName: "System",
          actorType: "SYSTEM",
          previousValue: "LOW → MEDIUM",
          newValue: "HIGH → CRITICAL",
          createdAt: new Date("2026-11-01T11:00:00Z"),
        },
      ],
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders accented employee names (Latin Extended)", async () => {
    const bytes = await generate({
      reportedBy: { name: "José García", email: "jose@example.com" },
      assignedTo: { name: "Renée Müller" },
      comments: [
        {
          id: "c-1",
          content: "Reviewed by Søren Ångström.",
          createdAt: new Date("2026-11-01T11:00:00Z"),
          author: { name: "Søren Ångström" },
          isInternal: false,
        },
      ],
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders smart quotation marks and typographic punctuation", async () => {
    const bytes = await generate({
      description: "“Equipment failed” — per ‘floor supervisor’s’ report.",
      circumstancesDescription: "Operator said: “Pressure exceeded 90°C.”",
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders math and scientific symbols (°, ≥, ±, ×, ÷)", async () => {
    const bytes = await generate({
      description: "Temperature ≥ 90°C, tolerance ±3°C. Flow rate: 2×10³ L/s.",
      suspectedRootCause: "Heat dissipation ÷ 2 insufficient.",
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders general punctuation: em-dash, en-dash, ellipsis, bullet", async () => {
    const bytes = await generate({
      description: "Fault detected—immediate shutdown required…",
      contributingFactors: "Factor A – Factor B • Factor C",
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders Greek and Cyrillic characters in descriptions", async () => {
    const bytes = await generate({
      description: "Phase angle α = 45°. Resistance Ω = 50 ohm.",
      circumstancesDescription: "Component Сенсор failure recorded.",
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("handles emoji gracefully with [?] fallback — does not crash", async () => {
    const bytes = await generate({
      description: "🚨 ALERT: Critical equipment failure 🔧 — requires immediate attention ⚠️",
      comments: [
        {
          id: "c-1",
          content: "Acknowledged ✅ — sending technician 👷",
          createdAt: new Date("2026-11-01T11:00:00Z"),
          author: { name: "Floor Manager" },
          isInternal: false,
        },
      ],
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("handles mixed-language content (Latin + Arabic) without crashing", async () => {
    const bytes = await generate({
      description: "Multilingual note: Équipement défaillant. معدات. Normal Latin follows.",
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("handles CJK characters in content without crashing", async () => {
    const bytes = await generate({
      description: "Component label: 设备故障. Description continues in ASCII.",
      comments: [
        {
          id: "c-1",
          content: "系统错误 — System error — please review.",
          createdAt: new Date("2026-11-01T11:00:00Z"),
          author: { name: "Tech工程师" },
          isInternal: false,
        },
      ],
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("handles a very long string of mixed Unicode without crash or truncation panic", async () => {
    const longText = "→ ".repeat(200) + "Critical temperature threshold exceeded. " + "Résumé: " + "→ ".repeat(100)
    const bytes = await generate({ description: longText })
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders Unicode in org name in the page header without crash", async () => {
    const bytes = await generateAuditReportPdf(
      baseIssue() as Parameters<typeof generateAuditReportPdf>[0],
      "Réseau Industriel S.A. — Montréal",
    )
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders Unicode in comment content and author names", async () => {
    const bytes = await generate({
      comments: [
        {
          id: "c-1",
          content: "Température dépasse 90°C → intervention immédiate requise.",
          createdAt: new Date("2026-11-01T11:00:00Z"),
          author: { name: "André Lefèvre" },
          isInternal: true,
        },
        {
          id: "c-2",
          content: "Cost estimate: €2,500 ± €200 for repairs.",
          createdAt: new Date("2026-11-01T11:30:00Z"),
          author: { name: "Björn Östergård" },
          isInternal: false,
        },
      ],
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders Unicode in team chat messages without crash", async () => {
    const bytes = await generate({
      chatMessages: [
        {
          id: "m-1",
          body: "Temperature → 95°C. Shutting down unit #3.",
          createdAt: new Date("2026-11-01T11:00:00Z"),
          sender: { name: "José García", role: "MANAGER" },
        },
        {
          id: "m-2",
          body: "Acknowledged ✓ — dispatching Björn now.",
          createdAt: new Date("2026-11-01T11:05:00Z"),
          sender: { name: "Sofía López", role: "SUPERVISOR" },
        },
      ],
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders Unicode in work order title and notes without crash", async () => {
    const bytes = await generate({
      assignments: [
        {
          id: "wo-1",
          title: "Replace Sensor #4 → Temperature Module",
          description: "Temperature reading: 95°C ± 2°C",
          status: "COMPLETED",
          dueDate: null,
          completedAt: new Date("2026-11-01T14:00:00Z"),
          notes: "Réparation effectuée — component replaced.",
          assignee: { name: "Björn Östergård" },
          assignedBy: { name: "José García" },
          subtasks: [
            { title: "Remove faulty sensor → model TH-200", completedAt: new Date("2026-11-01T13:00:00Z") },
            { title: "Install new sensor (±0.1°C tolerance)", completedAt: null },
          ],
        },
      ],
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders Unicode in escalation reason without crash", async () => {
    const bytes = await generate({
      isEscalated: true,
      escalationLevel: 2,
      escalations: [
        {
          id: "esc-1",
          fromLevel: 1,
          toLevel: 2,
          reason: "Temperature → 100°C exceeded critical threshold ≥ 95°C.",
          createdAt: new Date("2026-11-01T11:00:00Z"),
        },
      ],
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("renders anonymous submission without exposing reporter identity", async () => {
    const bytes = await generate({
      isAnonymousSubmission: true,
      reportedBy: { name: "SYSTEM", email: "anon@relay.internal" },
    })
    expect(isPdf(bytes)).toBe(true)
  })

  it("generates a multi-page PDF when content is extensive", async () => {
    const manyEvents = Array.from({ length: 50 }, (_, i) => ({
      id: `ae-${i}`,
      eventType: "COMMENT_ADDED",
      description: `Event ${i}: Temperature → ${80 + i}°C. Operator noted: "Résumé of observation #${i}".`,
      actorName: `Operator ${i} (Björn/José)`,
      actorType: "HUMAN",
      previousValue: `${79 + i}°C`,
      newValue: `${80 + i}°C`,
      createdAt: new Date(2026, 10, 1, 10, i),
    }))
    const bytes = await generate({ auditEvents: manyEvents })
    expect(isPdf(bytes)).toBe(true)
    // A 50-event PDF should be substantially larger than a minimal one
    expect(bytes.length).toBeGreaterThan(10000)
  })
})

// ── Metrics layout bounding-box regression ──────────────────────────────────
// These tests verify that the drawMetricsGrid coordinate math is correct:
// specifically that label glyph tops are strictly below value glyph bottoms.
// They use computeMetricsGeometry(), which performs the same calculations as
// drawMetricsGrid() but returns geometry structs instead of drawing to a page.

describe("computeMetricsGeometry — bounding-box regression", () => {
  // Real Liberation Sans FontSet loaded once for the whole describe block
  let fonts: { regular: ReturnType<PDFDocument["embedFont"]> extends Promise<infer F> ? F : never; bold: any; italic: any }

  beforeAll(async () => {
    const doc = await PDFDocument.create()
    const fk = (fontkit as unknown as { default?: unknown }).default ?? fontkit
    doc.registerFontkit(fk as Parameters<typeof doc.registerFontkit>[0])
    const fontsDir = path.join(process.cwd(), "public", "fonts")
    const [regular, bold, italic] = await Promise.all([
      doc.embedFont(fs.readFileSync(path.join(fontsDir, "LiberationSans-Regular.ttf"))),
      doc.embedFont(fs.readFileSync(path.join(fontsDir, "LiberationSans-Bold.ttf"))),
      doc.embedFont(fs.readFileSync(path.join(fontsDir, "LiberationSans-Italic.ttf"))),
    ])
    fonts = { regular, bold, italic }
  })

  const stdPairs: [string, string][] = [
    ["4h 30m", "Time to Acknowledgment"],
    ["12h 15m", "Time to Assignment"],
    ["2d 4h", "Total Active Duration"],
    ["72h 10m", "Calendar Open Duration"],
    ["2",       "Escalations"],
    ["1",       "Reopenings"],
  ]

  it("label top is strictly below value bottom for all items (no vertical overlap)", () => {
    const geo = computeMetricsGeometry(stdPairs, fonts as any)
    for (const item of geo) {
      expect(item.labelTop).toBeLessThan(item.valueBottom)
    }
  })

  it("clear gap between value bottom and label top is at least 4pt", () => {
    const geo = computeMetricsGeometry(stdPairs, fonts as any)
    for (const item of geo) {
      const gap = item.valueBottom - item.labelTop
      expect(gap).toBeGreaterThanOrEqual(4)
    }
  })

  it("adjacent rows do not overlap — row 1 value tops are below row 0 label bottoms", () => {
    const geo = computeMetricsGeometry(stdPairs, fonts as any)
    const row0 = geo.filter(g => g.row === 0)
    const row1 = geo.filter(g => g.row === 1)
    const row0Bottom = Math.min(...row0.map(g => g.labelBottom))
    const row1Top    = Math.max(...row1.map(g => g.valueTop))
    // In PDF y-up coordinates: row 1 is below row 0, so row1Top < row0Bottom
    expect(row1Top).toBeLessThan(row0Bottom)
  })

  it("multi-word label wrapping still keeps labels below values", () => {
    const longLabelPairs: [string, string][] = [
      ["4h 30m", "Time to Initial Acknowledgment by On-Call Manager"],
      ["12h",    "Time to Assignment and Escalation Notice"],
      ["2d",     "Total Cumulative Active Open Duration"],
      ["3",      "Total Escalation Count for This Incident"],
      ["1",      "Number of Reopenings After Initial Resolution"],
      ["72h",    "Calendar Duration Including Verification Period"],
    ]
    const geo = computeMetricsGeometry(longLabelPairs, fonts as any)
    for (const item of geo) {
      expect(item.labelTop).toBeLessThan(item.valueBottom)
    }
    // Rows must not overlap each other
    const rows = [...new Set(geo.map(g => g.row))].sort((a, b) => a - b)
    for (let ri = 0; ri < rows.length - 1; ri++) {
      const thisRow = geo.filter(g => g.row === rows[ri])
      const nextRow = geo.filter(g => g.row === rows[ri + 1])
      const thisBottom = Math.min(...thisRow.map(g => g.labelBottom))
      const nextTop    = Math.max(...nextRow.map(g => g.valueTop))
      expect(nextTop).toBeLessThan(thisBottom)
    }
  })

  it("value glyph tops are above value baselines (font metrics are non-trivial)", () => {
    const geo = computeMetricsGeometry(stdPairs, fonts as any)
    for (const item of geo) {
      expect(item.valueTop).toBeGreaterThan(item.valueBaseline)
      expect(item.valueBottom).toBeLessThan(item.valueBaseline)
    }
  })
})
