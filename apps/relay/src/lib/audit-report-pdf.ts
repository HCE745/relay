import { PDFDocument, rgb, PDFPage, PDFFont } from "pdf-lib"
import fontkit from "@pdf-lib/fontkit"
import { format } from "date-fns"
import { computeResponseMetrics, auditEventLabel } from "@/lib/issue-audit"
import { ISSUE_STATUS, ISSUE_PRIORITY, ISSUE_CATEGORY } from "@/lib/constants"
import path from "path"
import fs from "fs"

// ── Font loading ────────────────────────────────────────────────────────────
// Liberation Sans (OFL) — comprehensive Unicode coverage: Latin, Latin Extended,
// Greek, Cyrillic, arrows (U+2190-21FF), math operators, general punctuation.
// Files bundled under public/fonts/ and deployed with the app.

const FONT_DIR = path.join(process.cwd(), "public", "fonts")

interface FontBuffers {
  regular:    Buffer
  bold:       Buffer
  italic:     Buffer
  boldItalic: Buffer
}

let _fontBuffers: FontBuffers | null = null

function getFontBuffers(): FontBuffers {
  if (!_fontBuffers) {
    _fontBuffers = {
      regular:    fs.readFileSync(path.join(FONT_DIR, "LiberationSans-Regular.ttf")),
      bold:       fs.readFileSync(path.join(FONT_DIR, "LiberationSans-Bold.ttf")),
      italic:     fs.readFileSync(path.join(FONT_DIR, "LiberationSans-Italic.ttf")),
      boldItalic: fs.readFileSync(path.join(FONT_DIR, "LiberationSans-BoldItalic.ttf")),
    }
  }
  return _fontBuffers
}

// Per-character glyph check cache (Liberation Sans coverage is static).
// Avoids throwing exceptions on every unsupported character.
const _glyphCache = new Map<number, boolean>()

function fontHasGlyph(font: PDFFont, char: string): boolean {
  const cp = char.codePointAt(0) ?? 0
  if (_glyphCache.has(cp)) return _glyphCache.get(cp)!
  try {
    font.widthOfTextAtSize(char, 10)
    _glyphCache.set(cp, true)
    return true
  } catch {
    _glyphCache.set(cp, false)
    return false
  }
}

// Well-known ASCII equivalents for common characters outside Liberation Sans.
// Liberation Sans covers far more than WinAnsi, so this list is intentionally short.
const CHAR_FALLBACKS: Record<string, string> = {
  "★": "*",    // ★ BLACK STAR
  "☆": "*",    // ☆ WHITE STAR
  "✓": "OK",   // ✓ CHECK MARK
  "✔": "OK",   // ✔ HEAVY CHECK MARK
  "✘": "X",    // ✘ HEAVY BALLOT X
  "●": "o",    // ● BLACK CIRCLE
  "○": "o",    // ○ WHITE CIRCLE
  "■": "#",    // ■ BLACK SQUARE
  "□": "#",    // □ WHITE SQUARE
}

/**
 * Replace characters the embedded font cannot render.
 * Liberation Sans covers Latin, Latin-Ext, Greek, Cyrillic, arrows, math,
 * general punctuation, and many symbol blocks, so this mainly catches exotic
 * scripts, emoji, and very rare Unicode.  Lost characters are shown as [?]
 * so substantive information is never silently deleted.
 */
function sanitizeText(text: string, font: PDFFont): string {
  if (!text) return text
  let result = ""
  for (const char of text) {
    if (fontHasGlyph(font, char)) {
      result += char
    } else {
      result += CHAR_FALLBACKS[char] ?? "[?]"
    }
  }
  return result
}

// US Letter: 612 x 792 pts
const PAGE_W = 612
const PAGE_H = 792
const MARGIN = 54
const CONTENT_W = PAGE_W - MARGIN * 2

type Font = PDFFont

interface FontSet {
  regular: Font
  bold: Font
  italic: Font
}

interface PageState {
  page: PDFPage
  y: number
}

function newState(doc: PDFDocument): PageState {
  const page = doc.addPage([PAGE_W, PAGE_H])
  return { page, y: PAGE_H - MARGIN }
}

function ensureSpace(state: PageState, doc: PDFDocument, needed: number): PageState {
  if (state.y - needed < MARGIN + 24) {
    return newState(doc)
  }
  return state
}

/** Format a Date as "MMM d, yyyy h:mm aa UTC". */
function fmtTs(d: Date | string | null | undefined): string {
  if (!d) return "—"
  return format(new Date(d), "PPp") + " UTC"
}

function drawText(
  state: PageState,
  text: string,
  fonts: FontSet,
  opts: { size?: number; bold?: boolean; italic?: boolean; color?: [number, number, number]; x?: number; maxWidth?: number },
): PageState {
  const size = opts.size ?? 10
  const font = opts.bold ? fonts.bold : opts.italic ? fonts.italic : fonts.regular
  const color = opts.color ? rgb(...opts.color) : rgb(0.07, 0.07, 0.07)
  const x = opts.x ?? MARGIN
  const maxWidth = opts.maxWidth ?? CONTENT_W
  const safe = sanitizeText(text, font)

  const words = safe.split(" ")
  let line = ""
  const lines: string[] = []

  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    const w = font.widthOfTextAtSize(test, size)
    if (w > maxWidth && line) {
      lines.push(line)
      line = word
    } else {
      line = test
    }
  }
  if (line) lines.push(line)

  let { page, y } = state
  for (const l of lines) {
    page.drawText(l, { x, y: y - size, size, font, color })
    y -= size + 3
  }
  return { page, y }
}

function drawSectionHeader(state: PageState, doc: PDFDocument, fonts: FontSet, label: string): PageState {
  let s = ensureSpace(state, doc, 32)
  s.y -= 10
  s.page.drawLine({
    start: { x: MARGIN, y: s.y },
    end: { x: PAGE_W - MARGIN, y: s.y },
    thickness: 0.5,
    color: rgb(0.8, 0.82, 0.85),
  })
  s.y -= 4
  s = drawText(s, label.toUpperCase(), fonts, { size: 8, bold: true, color: [0.35, 0.37, 0.42] })
  s.y -= 4
  return s
}

function drawLabel(state: PageState, fonts: FontSet, label: string): PageState {
  return drawText(state, label, fonts, { size: 8, color: [0.42, 0.44, 0.48] })
}

// Metrics grid constants
const METRIC_COLS     = 3
const METRIC_VALUE_SZ = 15
const METRIC_LABEL_SZ = 7.5
// LABEL_GAP: clear pts between value glyph bottom and label glyph top.
// Must NOT be a baseline-to-baseline offset; it is computed from actual font
// descender / ascender heights returned by heightAtSize().
const LABEL_GAP       = 5
// Leading between wrapped label lines
const LABEL_LINE_H    = METRIC_LABEL_SZ + 2
// Space below each row's last label glyph bottom before the next row
const ROW_BTM_PAD     = 8
// Space from section-header cursor to first row's top
const METRIC_TOP_PAD  = 10
// Space below the last row before the next section header
const METRIC_BTM_PAD  = 4

export interface MetricItemGeometry {
  row:           number
  col:           number
  valueBaseline: number
  valueTop:      number  // = valueBaseline + valueAscent      (PDF y increases upward)
  valueBottom:   number  // = valueBaseline - valueDescent
  labelTop:      number  // top of label glyph block; must be < valueBottom
  labelBaseline: number  // baseline of first label line
  labelBottom:   number  // bottom of last label line's descenders
}

/**
 * Returns the bounding-box geometry of each metric item in the 3-column grid
 * without rendering anything.  Exported for regression testing.
 *
 * itemTopRef is the y of the first row's top (default 1000).
 */
export function computeMetricsGeometry(
  pairs: [string, string][],
  fonts: FontSet,
  itemTopRef = 1000,
): MetricItemGeometry[] {
  const colW         = CONTENT_W / METRIC_COLS
  const valueAscent  = fonts.bold.heightAtSize(METRIC_VALUE_SZ, { descender: false })
  const valueDescent = fonts.bold.heightAtSize(METRIC_VALUE_SZ) - valueAscent
  const labelAscent  = fonts.regular.heightAtSize(METRIC_LABEL_SZ, { descender: false })
  const labelDescent = fonts.regular.heightAtSize(METRIC_LABEL_SZ) - labelAscent

  const rows: Array<[string, string][]> = []
  for (let i = 0; i < pairs.length; i += METRIC_COLS) rows.push(pairs.slice(i, i + METRIC_COLS))

  const rowHeights = rows.map(row =>
    Math.max(...row.map(([, lbl]) => {
      const n = wrapText(lbl, fonts.regular, METRIC_LABEL_SZ, colW - 10).length
      return METRIC_VALUE_SZ + valueDescent + LABEL_GAP + labelAscent + (n - 1) * LABEL_LINE_H + labelDescent
    })) + ROW_BTM_PAD
  )

  const result: MetricItemGeometry[] = []
  let rowTop = itemTopRef

  for (let ri = 0; ri < rows.length; ri++) {
    for (let ci = 0; ci < rows[ri].length; ci++) {
      const [, lbl] = rows[ri][ci]
      const valueBaseline = rowTop - METRIC_VALUE_SZ
      const valueTop      = valueBaseline + valueAscent
      const valueBottom   = valueBaseline - valueDescent
      const labelTop      = valueBottom - LABEL_GAP
      const labelBaseline = labelTop - labelAscent
      const n             = wrapText(lbl, fonts.regular, METRIC_LABEL_SZ, colW - 10).length
      const labelBottom   = labelBaseline - (n - 1) * LABEL_LINE_H - labelDescent
      result.push({ row: ri, col: ci, valueBaseline, valueTop, valueBottom, labelTop, labelBaseline, labelBottom })
    }
    rowTop -= rowHeights[ri]
  }
  return result
}

/**
 * Renders metrics in a 3-column grid.
 *
 * Label positions are derived from actual font ascent/descent metrics via
 * heightAtSize(), not hardcoded offsets, so labels never overlap values.
 */
function drawMetricsGrid(
  state: PageState,
  doc: PDFDocument,
  fonts: FontSet,
  pairs: [string, string][],
): PageState {
  if (pairs.length === 0) return state

  const colW         = CONTENT_W / METRIC_COLS
  const valueAscent  = fonts.bold.heightAtSize(METRIC_VALUE_SZ, { descender: false })
  const valueDescent = fonts.bold.heightAtSize(METRIC_VALUE_SZ) - valueAscent
  const labelAscent  = fonts.regular.heightAtSize(METRIC_LABEL_SZ, { descender: false })

  const rows: Array<[string, string][]> = []
  for (let i = 0; i < pairs.length; i += METRIC_COLS) rows.push(pairs.slice(i, i + METRIC_COLS))

  const rowHeights = rows.map(row =>
    Math.max(...row.map(([, lbl]) => {
      const n = wrapText(lbl, fonts.regular, METRIC_LABEL_SZ, colW - 10).length
      const labelDescent = fonts.regular.heightAtSize(METRIC_LABEL_SZ) - labelAscent
      return METRIC_VALUE_SZ + valueDescent + LABEL_GAP + labelAscent + (n - 1) * LABEL_LINE_H + labelDescent
    })) + ROW_BTM_PAD
  )

  const totalH = METRIC_TOP_PAD + rowHeights.reduce((a, b) => a + b, 0) + METRIC_BTM_PAD

  let s = ensureSpace(state, doc, totalH)
  let rowTop = s.y - METRIC_TOP_PAD

  for (let ri = 0; ri < rows.length; ri++) {
    for (let ci = 0; ci < rows[ri].length; ci++) {
      const [val, lbl] = rows[ri][ci]
      const x = MARGIN + ci * colW

      // Value baseline: 15pt below row top
      const valueBaseline = rowTop - METRIC_VALUE_SZ
      s.page.drawText(sanitizeText(val || "—", fonts.bold), {
        x,
        y: valueBaseline,
        size: METRIC_VALUE_SZ,
        font: fonts.bold,
        color: rgb(0.07, 0.07, 0.07),
      })

      // Label top starts LABEL_GAP below the value's descender boundary.
      // Using heightAtSize ensures this is correct for any font size or face.
      const valueBottom   = valueBaseline - valueDescent
      const labelBlockTop = valueBottom - LABEL_GAP
      const labelLines    = wrapText(lbl, fonts.regular, METRIC_LABEL_SZ, colW - 10)
      for (let li = 0; li < labelLines.length; li++) {
        const labelBaseline = labelBlockTop - labelAscent - li * LABEL_LINE_H
        s.page.drawText(labelLines[li], {
          x,
          y: labelBaseline,
          size: METRIC_LABEL_SZ,
          font: fonts.regular,
          color: rgb(0.42, 0.44, 0.48),
        })
      }
    }
    rowTop -= rowHeights[ri]
  }

  s.y -= totalH
  return s
}

function drawTableHeader(
  page: PDFPage,
  fonts: FontSet,
  cols: { text: string; x: number; w: number }[],
  y: number,
  rowH: number,
): void {
  page.drawRectangle({
    x: MARGIN,
    y: y - rowH,
    width: CONTENT_W,
    height: rowH,
    color: rgb(0.96, 0.97, 0.98),
    borderColor: rgb(0.88, 0.9, 0.92),
    borderWidth: 0.5,
  })
  for (const col of cols) {
    const maxChars = Math.floor((col.w - 8) / (8 * 0.52))
    const raw  = col.text.length > maxChars ? col.text.slice(0, maxChars - 1) + "…" : col.text
    const text = sanitizeText(raw, fonts.bold)
    page.drawText(text, { x: col.x + 4, y: y - rowH + (rowH - 8) / 2, size: 8, font: fonts.bold, color: rgb(0.22, 0.24, 0.28) })
  }
}

function wrapText(text: string, font: Font, size: number, maxWidth: number): string[] {
  const words = sanitizeText(text || "", font).split(" ")
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(test, size) > maxWidth && line) {
      lines.push(line)
      line = word
    } else {
      line = test
    }
  }
  if (line) lines.push(line)
  return lines
}

function estimateWrappedLines(text: string, font: Font, size: number, maxWidth: number): number {
  return wrapText(text, font, size, maxWidth).length
}

function drawTableDataRow(
  state: PageState,
  doc: PDFDocument,
  fonts: FontSet,
  cols: { text: string; x: number; w: number; wrap?: boolean }[],
  baseRowH: number,
): PageState {
  let maxLines = 1
  for (const col of cols) {
    if (!col.wrap) continue
    const lineCount = estimateWrappedLines(col.text, fonts.regular, 9, col.w - 8)
    if (lineCount > maxLines) maxLines = lineCount
  }
  const rowH = Math.max(baseRowH, 8 + maxLines * 12)

  let s = ensureSpace(state, doc, rowH + 4)
  s.page.drawRectangle({
    x: MARGIN,
    y: s.y - rowH,
    width: CONTENT_W,
    height: rowH,
    borderColor: rgb(0.88, 0.9, 0.92),
    borderWidth: 0.5,
  })

  for (const col of cols) {
    if (col.wrap) {
      const lines = wrapText(col.text, fonts.regular, 9, col.w - 8)
      let ly = s.y - 10
      for (const line of lines) {
        // Stop before the text descender exits the row (ly is baseline; ~2pt below is the descender)
        if (ly < s.y - rowH + 2) break
        s.page.drawText(line, { x: col.x + 4, y: ly, size: 9, font: fonts.regular, color: rgb(0.07, 0.07, 0.07) })
        ly -= 12
      }
    } else {
      const maxChars = Math.floor((col.w - 8) / (9 * 0.52))
      const raw  = col.text.length > maxChars ? col.text.slice(0, maxChars - 1) + "…" : col.text
      const text = sanitizeText(raw, fonts.regular)
      s.page.drawText(text, { x: col.x + 4, y: s.y - rowH + (rowH - 9) / 2, size: 9, font: fonts.regular, color: rgb(0.07, 0.07, 0.07) })
    }
  }

  return { page: s.page, y: s.y - rowH }
}

function drawPageFooter(
  page: PDFPage,
  fonts: FontSet,
  pageNum: number,
  totalPages: number,
  orgName: string,
  issueId: string,
): void {
  const y = MARGIN - 18
  page.drawLine({
    start: { x: MARGIN, y: y + 10 },
    end: { x: PAGE_W - MARGIN, y: y + 10 },
    thickness: 0.4,
    color: rgb(0.8, 0.82, 0.85),
  })
  page.drawText(sanitizeText(`Relay · Incident Report · ${orgName} · ${issueId}`, fonts.regular), {
    x: MARGIN, y, size: 7, font: fonts.regular, color: rgb(0.55, 0.57, 0.6),
  })
  page.drawText(sanitizeText(`CONFIDENTIAL — Page ${pageNum} of ${totalPages}`, fonts.regular), {
    x: PAGE_W - MARGIN - 130, y, size: 7, font: fonts.regular, color: rgb(0.55, 0.57, 0.6),
  })
}

/** Compute cumulative open duration in ms, correctly accounting for reopened periods. */
function computeAdjustedOpenDurationMs(
  createdAt: Date,
  resolvedAt: Date | null,
  auditEvents: { eventType: string; createdAt: Date }[],
): number {
  const relevant = [...auditEvents]
    .filter(e => e.eventType === "RESOLVED" || e.eventType === "REOPENED")
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())

  if (relevant.length === 0) {
    return (resolvedAt ?? new Date()).getTime() - createdAt.getTime()
  }

  let total = 0
  let openSince = createdAt.getTime()
  let closed = false

  for (const e of relevant) {
    const ts = new Date(e.createdAt).getTime()
    if (e.eventType === "RESOLVED" && !closed) {
      total += ts - openSince
      closed = true
    } else if (e.eventType === "REOPENED" && closed) {
      openSince = ts
      closed = false
    }
  }
  if (!closed) {
    total += (resolvedAt ?? new Date()).getTime() - openSince
  }
  return total
}

function fmtDurationMs(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60)    return `${s}s`
  if (s < 3600)  return `${Math.floor(s / 60)}m ${s % 60}s`
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`
}

type IssueForPdf = {
  id: string
  title: string
  status: string
  priority: string
  category: string
  description: string | null
  createdAt: Date
  acknowledgedAt: Date | null
  lastEscalatedAt: Date | null
  resolvedAt: Date | null
  verifiedAt: Date | null
  verificationNote: string | null
  verifiedById: string | null
  verifierName?: string | null
  escalationLevel: number
  isEscalated: boolean
  circumstancesDescription: string | null
  contributingFactors: string | null
  suspectedRootCause: string | null
  containmentActions: string | null
  preventativeActions: string | null
  isAnonymousSubmission?: boolean
  reportedBy: { name: string; email: string }
  assignedTo: { name: string } | null
  location: { name: string } | null
  department: { name: string } | null
  asset: { name: string } | null
  vendor: { name: string } | null
  sop: { title: string } | null
  comments: { id: string; content: string; createdAt: Date; author: { name: string }; isInternal?: boolean }[]
  chatMessages?: { id: string; body: string; createdAt: Date; sender: { name: string; role: string } }[]
  history: { id: string; field: string; oldValue: string | null; newValue: string | null; createdAt: Date }[]
  escalations: { id: string; fromLevel: number; toLevel: number; reason: string | null; createdAt: Date }[]
  attachments?: { id: string; filename: string; mimeType: string; size: number; createdAt: Date; url?: string }[]
  assignments?: {
    id: string
    title: string
    description: string | null
    status: string
    dueDate: Date | null
    completedAt: Date | null
    notes: string | null
    assignee: { name: string }
    assignedBy: { name: string }
    subtasks: { title: string; completedAt: Date | null }[]
  }[]
  auditEvents: {
    id: string
    eventType: string
    description: string
    actorName: string | null
    actorType?: string
    previousValue: string | null
    newValue: string | null
    createdAt: Date
  }[]
}

export async function generateAuditReportPdf(
  issue: IssueForPdf,
  orgName: string,
  opts?: { isDemo?: boolean; includePhotos?: boolean; imageDataMap?: Map<string, Buffer> },
): Promise<Uint8Array> {
  return buildPdf(issue, orgName, opts)
}

async function buildPdf(
  issue: IssueForPdf,
  orgName: string,
  opts?: { isDemo?: boolean; includePhotos?: boolean; imageDataMap?: Map<string, Buffer> },
): Promise<Uint8Array> {
  const isDemo = opts?.isDemo ?? false
  const imageDataMap = opts?.imageDataMap ?? new Map<string, Buffer>()

  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const fb = getFontBuffers()
  const regular = await doc.embedFont(fb.regular)
  const bold    = await doc.embedFont(fb.bold)
  const italic  = await doc.embedFont(fb.italic)
  const fonts: FontSet = { regular, bold, italic }

  const firstAssignedEvent = issue.auditEvents.find(
    e => e.eventType === "ASSIGNED" || e.eventType === "ROUTED",
  )
  const assignedAt = firstAssignedEvent ? new Date(firstAssignedEvent.createdAt) : null

  // TTA: use issue.acknowledgedAt first; fall back to first ACKNOWLEDGED audit event
  const acknowledgedAt =
    issue.acknowledgedAt ??
    (issue.auditEvents.find(e => e.eventType === "ACKNOWLEDGED")?.createdAt
      ? new Date(issue.auditEvents.find(e => e.eventType === "ACKNOWLEDGED")!.createdAt)
      : null)

  // Reopening count and final resolution
  const reopeningCount = issue.auditEvents.filter(e => e.eventType === "REOPENED").length
  const wasReopened = reopeningCount > 0

  // Final resolution: last RESOLVED event after all REOPENED events
  const resolvedEvents = issue.auditEvents.filter(e => e.eventType === "RESOLVED")
  const finalResolutionEvent = resolvedEvents.length > 0 ? resolvedEvents[resolvedEvents.length - 1] : null
  const finalResolvedAt = finalResolutionEvent
    ? new Date(finalResolutionEvent.createdAt)
    : issue.resolvedAt

  // Accurate open duration accounting for reopening periods
  const adjustedOpenMs = computeAdjustedOpenDurationMs(
    new Date(issue.createdAt),
    finalResolvedAt,
    issue.auditEvents.map(e => ({ eventType: e.eventType, createdAt: new Date(e.createdAt) })),
  )

  const metrics = computeResponseMetrics({
    createdAt: new Date(issue.createdAt),
    acknowledgedAt,
    assignedAt,
    escalatedAt: issue.lastEscalatedAt,
    resolvedAt: finalResolvedAt,
    verifiedAt: issue.verifiedAt,
    escalationCount: issue.escalationLevel,
    ownershipChanges: 0,
    overdueActions: 0,
  })

  type TimelineRow = {
    ts: Date
    label: string
    description: string
    actor?: string | null
    actorType?: string
    prev?: string | null
    next?: string | null
  }
  const timeline: TimelineRow[] =
    issue.auditEvents.length > 0
      ? issue.auditEvents.map(e => ({
          ts: new Date(e.createdAt),
          label: auditEventLabel(e.eventType),
          description: e.description,
          actor: e.actorName,
          actorType: e.actorType,
          prev: e.previousValue,
          next: e.newValue,
        }))
      : issue.history.map(h => ({
          ts: new Date(h.createdAt),
          label: h.field.replace(/([A-Z])/g, " $1"),
          description: `${h.oldValue ?? "—"} → ${h.newValue ?? "—"}`,
        }))

  // ── PAGE 1: Cover / Summary ─────────────────────────────────────────────────
  let s = newState(doc)
  const generatedAt = fmtTs(new Date())

  // Header band
  s.page.drawRectangle({ x: 0, y: PAGE_H - 72, width: PAGE_W, height: 72, color: rgb(0.09, 0.14, 0.26) })
  s.page.drawText("RELAY", { x: MARGIN, y: PAGE_H - 32, size: 18, font: bold, color: rgb(1, 1, 1) })
  s.page.drawText("Incident Audit Report", { x: MARGIN, y: PAGE_H - 50, size: 11, font: regular, color: rgb(0.75, 0.78, 0.86) })
  s.page.drawText(sanitizeText(orgName, regular), { x: MARGIN, y: PAGE_H - 64, size: 9, font: regular, color: rgb(0.6, 0.63, 0.72) })
  s.page.drawText(`Generated: ${generatedAt}`, {
    x: PAGE_W - MARGIN - regular.widthOfTextAtSize(`Generated: ${generatedAt}`, 8),
    y: PAGE_H - 64,
    size: 8,
    font: regular,
    color: rgb(0.6, 0.63, 0.72),
  })

  s.y = PAGE_H - 72 - 20

  if (isDemo) {
    s.page.drawRectangle({ x: 0, y: s.y - 18, width: PAGE_W, height: 18, color: rgb(1, 0.95, 0.80) })
    const demoLabel = "DEMONSTRATION DATA — This report contains synthetic sample data generated for demonstration purposes only."
    s.page.drawText(demoLabel, { x: MARGIN, y: s.y - 13, size: 7.5, font: bold, color: rgb(0.55, 0.38, 0.0) })
    s.y -= 26
  }

  s = drawText(s, issue.title, fonts, { size: 16, bold: true })
  s.y -= 2

  const statusLabel = ISSUE_STATUS[issue.status as keyof typeof ISSUE_STATUS] ?? issue.status
  const priorityLabel = ISSUE_PRIORITY[issue.priority as keyof typeof ISSUE_PRIORITY] ?? issue.priority
  const categoryLabel = ISSUE_CATEGORY[issue.category as keyof typeof ISSUE_CATEGORY] ?? issue.category

  s = drawText(s, `${statusLabel} · ${priorityLabel} · ${categoryLabel}${issue.isEscalated ? ` · Escalated L${issue.escalationLevel}` : ""}`, fonts, {
    size: 9,
    color: [0.35, 0.37, 0.42],
  })
  s.y -= 4
  s = drawText(s, `Incident ID: ${issue.id}`, fonts, { size: 8, color: [0.55, 0.57, 0.6] })
  s.y -= 12

  // ── Incident Details ────────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Incident Details")

  const col1X = MARGIN
  const col2X = MARGIN + CONTENT_W / 2 + 8

  const details: [string, string][] = [
    ["Reported By", issue.isAnonymousSubmission ? "(anonymous)" : issue.reportedBy.name],
    ["Assigned To", issue.assignedTo?.name ?? "Unassigned"],
    ["Submitted", fmtTs(issue.createdAt)],
    ["Location", issue.location?.name ?? "—"],
    ["Department", issue.department?.name ?? "—"],
    ["Asset / Equipment", issue.asset?.name ?? "—"],
    ["Vendor / Contractor", issue.vendor?.name ?? "—"],
    ["SOP Reference", issue.sop?.title ?? "—"],
    ...(issue.resolvedAt ? [
      [wasReopened ? "Initial Resolution" : "Resolved", fmtTs(issue.resolvedAt)] as [string, string],
    ] : []),
    ...(wasReopened && finalResolvedAt ? [
      ["Final Resolution", fmtTs(finalResolvedAt)] as [string, string],
    ] : []),
    ...(issue.verifiedAt ? [
      ["Verified", fmtTs(issue.verifiedAt)] as [string, string],
    ] : []),
    ...(issue.verifierName ? [
      ["Verified By", issue.verifierName] as [string, string],
    ] : []),
  ]

  // Max chars that fit in one detail column without overflowing into the adjacent column
  const detailColW    = CONTENT_W / 2 - 8
  const detailMaxCh   = Math.floor(detailColW / (9 * 0.52))

  for (let i = 0; i < details.length; i += 2) {
    s = ensureSpace(s, doc, 32)
    const startY = s.y

    const v0 = sanitizeText(details[i][1], bold).slice(0, detailMaxCh)
    s.page.drawText(details[i][0], { x: col1X, y: startY - 8,  size: 7, font: regular, color: rgb(0.42, 0.44, 0.48) })
    s.page.drawText(v0,            { x: col1X, y: startY - 18, size: 9, font: bold,    color: rgb(0.07, 0.07, 0.07) })

    if (i + 1 < details.length) {
      const v1 = sanitizeText(details[i + 1][1], bold).slice(0, detailMaxCh)
      s.page.drawText(details[i + 1][0], { x: col2X, y: startY - 8,  size: 7, font: regular, color: rgb(0.42, 0.44, 0.48) })
      s.page.drawText(v1,                { x: col2X, y: startY - 18, size: 9, font: bold,    color: rgb(0.07, 0.07, 0.07) })
    }

    s.y = startY - 32
  }

  if (issue.description) {
    s = ensureSpace(s, doc, 20)
    s = drawLabel(s, fonts, "Description")
    s = drawText(s, issue.description, fonts, { size: 9, maxWidth: CONTENT_W })
    s.y -= 6
  }

  // ── Response Metrics ────────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Response Metrics")

  const metricPairs: [string, string][] = [
    [String(metrics.timeToAcknowledgment ?? "—"), "Time to Acknowledgment"],
    [String(metrics.timeToAssignment ?? "—"), "Time to Assignment"],
    [wasReopened ? fmtDurationMs(adjustedOpenMs) : String(metrics.timeToResolution ?? "—"), wasReopened ? "Total Active Duration" : "Time to Resolution"],
    [String(metrics.totalOpenDuration ?? "—"), "Calendar Open Duration"],
    [String(metrics.escalationCount ?? "0"), "Escalations"],
    [String(reopeningCount), "Reopenings"],
  ]
  s = drawMetricsGrid(s, doc, fonts, metricPairs)

  // ── Investigation & Root Cause ────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Investigation & Root Cause")

  const hasInvestigation = !!(
    issue.circumstancesDescription ||
    issue.contributingFactors ||
    issue.suspectedRootCause ||
    issue.containmentActions ||
    issue.preventativeActions ||
    issue.verificationNote
  )

  if (hasInvestigation) {
    const fields: [string, string | null][] = [
      ["Circumstances", issue.circumstancesDescription],
      ["Contributing Factors", issue.contributingFactors],
      ["Root Cause", issue.suspectedRootCause],
      ["Containment Actions", issue.containmentActions],
      ["Preventative Actions", issue.preventativeActions],
      ["Verification Note", issue.verificationNote],
    ]
    for (const [label, val] of fields) {
      if (!val) continue
      s = ensureSpace(s, doc, 32)
      s = drawLabel(s, fonts, label)
      s = drawText(s, val, fonts, { size: 9, maxWidth: CONTENT_W })
      s.y -= 8
    }
  } else {
    s = drawText(s, "Not recorded.", fonts, { size: 9, italic: true, color: [0.55, 0.57, 0.6] })
  }

  // ── Escalation History ───────────────────────────────────────────────────────
  if (issue.escalations.length > 0) {
    s = drawSectionHeader(s, doc, fonts, "Escalation History")
    for (const esc of issue.escalations) {
      s = ensureSpace(s, doc, 28)
      s = drawText(s, `L${esc.fromLevel} → L${esc.toLevel} — ${fmtTs(esc.createdAt)}`, fonts, { size: 9, bold: true })
      if (esc.reason) {
        s = drawText(s, esc.reason, fonts, { size: 9, maxWidth: CONTENT_W })
      }
      s.y -= 4
    }
  }

  // ── Linked Work Orders ───────────────────────────────────────────────────────
  const assignments = issue.assignments ?? []
  if (assignments.length > 0) {
    s = drawSectionHeader(s, doc, fonts, "Linked Work Orders")

    for (const asgn of assignments) {
      s = ensureSpace(s, doc, 44)
      const statusBadge = asgn.status.replace(/_/g, " ")
      const completedStr = asgn.completedAt ? `Completed ${fmtTs(asgn.completedAt)}` : (asgn.dueDate ? `Due ${fmtTs(asgn.dueDate)}` : "No due date")
      s = drawText(s, `${asgn.title} [${statusBadge.toUpperCase()}]`, fonts, { size: 9, bold: true })
      s = drawText(s, `Assigned to: ${asgn.assignee.name} · By: ${asgn.assignedBy.name} · ${completedStr}`, fonts, { size: 8, color: [0.42, 0.44, 0.48] })
      if (asgn.description) {
        s = drawText(s, asgn.description, fonts, { size: 8, maxWidth: CONTENT_W, color: [0.22, 0.24, 0.28] })
      }
      if (asgn.notes) {
        s = drawText(s, `Completion notes: ${asgn.notes}`, fonts, { size: 8, maxWidth: CONTENT_W })
      }
      if (asgn.subtasks.length > 0) {
        for (const sub of asgn.subtasks) {
          const done = sub.completedAt ? "[+]" : "[ ]"
          s = drawText(s, `  ${done} ${sub.title}`, fonts, { size: 8, color: sub.completedAt ? [0.22, 0.6, 0.22] : [0.22, 0.24, 0.28] })
        }
      }
      s.y -= 6
    }
  }

  // ── Audit Timeline ────────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Audit Timeline")

  if (timeline.length === 0) {
    s = drawText(s, "No audit events recorded.", fonts, { size: 9, italic: true, color: [0.55, 0.57, 0.6] })
  } else {
    for (const entry of timeline) {
      // Calculate actual height: label(13) + description lines + optional change + meta(10) + gap(6)
      const descLines  = estimateWrappedLines(entry.description, fonts.regular, 8, CONTENT_W - 16)
      const changeLines = (entry.prev || entry.next)
        ? estimateWrappedLines(`${entry.prev ?? "—"} → ${entry.next ?? "—"}`, fonts.regular, 7.5, CONTENT_W - 16)
        : 0
      const needH = 13 + descLines * 11 + changeLines * 11 + 10 + 6
      s = ensureSpace(s, doc, Math.max(needH, 36))
      s.page.drawLine({
        start: { x: MARGIN + 4, y: s.y },
        end: { x: MARGIN + 4, y: s.y - (needH - 6) },
        thickness: 2,
        color: rgb(0.14, 0.38, 0.9),
      })
      s.page.drawCircle({ x: MARGIN + 4, y: s.y, size: 3, color: rgb(0.14, 0.38, 0.9) })

      const entryX = MARGIN + 16
      s.page.drawText(entry.label, { x: entryX, y: s.y - 9, size: 9, font: bold, color: rgb(0.07, 0.07, 0.07) })
      s.y -= 13
      s = drawText(s, entry.description, fonts, { size: 8, x: entryX, maxWidth: CONTENT_W - 16, color: [0.22, 0.24, 0.28] })

      // Show previous → new value when recorded
      if (entry.prev || entry.next) {
        const change = `${entry.prev ?? "—"} → ${entry.next ?? "—"}`
        s = drawText(s, change, fonts, { size: 7.5, x: entryX, maxWidth: CONTENT_W - 16, color: [0.42, 0.44, 0.48] })
      }

      // Actor attribution — redact anonymous reporters per data model
      const actorLabel = entry.actorType === "ANONYMOUS"
        ? "(anonymous)"
        : entry.actor ?? "(system)"
      const meta = `${fmtTs(entry.ts)} · ${actorLabel}`
      s = drawText(s, meta, fonts, { size: 7, x: entryX, color: [0.55, 0.57, 0.6] })
      s.y -= 6
    }
  }

  // ── Comments ─────────────────────────────────────────────────────────────
  if (issue.comments.length > 0) {
    s = drawSectionHeader(s, doc, fonts, "Comments")

    const authorColW = 100
    const dateColW   = 120
    const typeColW   = 50
    const textColW   = CONTENT_W - authorColW - dateColW - typeColW
    const colXs = [MARGIN, MARGIN + authorColW, MARGIN + authorColW + dateColW, MARGIN + authorColW + dateColW + typeColW]
    const baseRowH = 18

    s = ensureSpace(s, doc, baseRowH + 4)
    drawTableHeader(
      s.page, fonts,
      [
        { text: "Author",  x: colXs[0], w: authorColW },
        { text: "Date",    x: colXs[1], w: dateColW   },
        { text: "Type",    x: colXs[2], w: typeColW   },
        { text: "Comment", x: colXs[3], w: textColW   },
      ],
      s.y, baseRowH,
    )
    s.y -= baseRowH

    for (const c of issue.comments) {
      const noteType = c.isInternal ? "Internal" : "Public"
      s = drawTableDataRow(s, doc, fonts, [
        { text: c.author.name,                        x: colXs[0], w: authorColW },
        { text: fmtTs(c.createdAt),                   x: colXs[1], w: dateColW   },
        { text: noteType,                              x: colXs[2], w: typeColW   },
        { text: c.content,                             x: colXs[3], w: textColW, wrap: true },
      ], baseRowH)
    }
    s.y -= 4
  }

  // ── Team Communications (Incident Chat) ─────────────────────────────────
  const chatMessages = issue.chatMessages ?? []
  if (chatMessages.length > 0) {
    s = drawSectionHeader(s, doc, fonts, "Team Communications")

    const senderColW = 110
    const dateColW2  = 120
    const bodyColW   = CONTENT_W - senderColW - dateColW2
    const cColXs     = [MARGIN, MARGIN + senderColW, MARGIN + senderColW + dateColW2]
    const cBaseH     = 18

    s = ensureSpace(s, doc, cBaseH + 4)
    drawTableHeader(
      s.page, fonts,
      [
        { text: "Sender",  x: cColXs[0], w: senderColW },
        { text: "Date",    x: cColXs[1], w: dateColW2  },
        { text: "Message", x: cColXs[2], w: bodyColW   },
      ],
      s.y, cBaseH,
    )
    s.y -= cBaseH

    for (const msg of chatMessages) {
      s = drawTableDataRow(s, doc, fonts, [
        { text: `${msg.sender.name} (${msg.sender.role.toLowerCase()})`, x: cColXs[0], w: senderColW },
        { text: fmtTs(msg.createdAt),                                     x: cColXs[1], w: dateColW2  },
        { text: msg.body,                                                  x: cColXs[2], w: bodyColW, wrap: true },
      ], cBaseH)
    }
    s.y -= 4
  }

  // ── Supporting Evidence (Attachments) ───────────────────────────────────
  const attachments = issue.attachments ?? []
  if (attachments.length > 0) {
    s = drawSectionHeader(s, doc, fonts, "Supporting Evidence")

    const nameColW  = 200
    const typeColW2 = 90
    const sizeColW  = 60
    const dateColW2 = CONTENT_W - nameColW - typeColW2 - sizeColW
    const aColXs = [MARGIN, MARGIN + nameColW, MARGIN + nameColW + typeColW2, MARGIN + nameColW + typeColW2 + sizeColW]
    const aBaseH = 16

    s = ensureSpace(s, doc, aBaseH + 4)
    drawTableHeader(
      s.page, fonts,
      [
        { text: "File Name", x: aColXs[0], w: nameColW  },
        { text: "Type",      x: aColXs[1], w: typeColW2 },
        { text: "Size",      x: aColXs[2], w: sizeColW  },
        { text: "Attached",  x: aColXs[3], w: dateColW2 },
      ],
      s.y, aBaseH,
    )
    s.y -= aBaseH

    for (const att of attachments) {
      const sizeKb = att.size > 0 ? `${Math.round(att.size / 1024)} KB` : "—"
      const typeParts = att.mimeType.split("/")
      const typeShort = typeParts[1] ?? typeParts[0] ?? "file"
      s = drawTableDataRow(s, doc, fonts, [
        { text: att.filename,              x: aColXs[0], w: nameColW, wrap: true },
        { text: typeShort.toUpperCase(),   x: aColXs[1], w: typeColW2 },
        { text: sizeKb,                    x: aColXs[2], w: sizeColW  },
        { text: fmtTs(att.createdAt),      x: aColXs[3], w: dateColW2 },
      ], aBaseH)
    }
    s.y -= 4
  }

  // ── Photo Appendix ────────────────────────────────────────────────────────
  if (imageDataMap.size > 0) {
    const imageAttachments = (issue.attachments ?? []).filter(
      a => imageDataMap.has(a.id),
    )

    if (imageAttachments.length > 0) {
      s = drawSectionHeader(s, doc, fonts, "Photo Evidence Appendix")

      for (const att of imageAttachments) {
        const imgBytes = imageDataMap.get(att.id)
        if (!imgBytes) continue

        try {
          const isJpeg = att.mimeType === "image/jpeg" || att.mimeType === "image/jpg"
          const embedded = isJpeg
            ? await doc.embedJpg(imgBytes)
            : await doc.embedPng(imgBytes)

          // Scale to fit content width, max 320 pts tall
          const maxW = CONTENT_W
          const maxH = 320
          const scale = Math.min(maxW / embedded.width, maxH / embedded.height, 1)
          const imgW = embedded.width * scale
          const imgH = embedded.height * scale

          s = ensureSpace(s, doc, imgH + 40)

          // Caption above image
          s = drawText(s, att.filename, fonts, { size: 8, bold: true })
          s = drawText(s, `Attachment ID: ${att.id} · Attached: ${fmtTs(att.createdAt)}`, fonts, {
            size: 7, color: [0.55, 0.57, 0.6],
          })
          s.y -= 4

          // Draw image
          s.page.drawImage(embedded, {
            x: MARGIN,
            y: s.y - imgH,
            width: imgW,
            height: imgH,
          })
          s.y -= imgH + 12
        } catch {
          s = drawText(s, `[Image: ${att.filename} — could not be embedded]`, fonts, {
            size: 8, italic: true, color: [0.55, 0.57, 0.6],
          })
        }
      }
    }
  }

  // ── Footer on every page ──────────────────────────────────────────────────
  const totalPages = doc.getPageCount()
  for (let i = 0; i < totalPages; i++) {
    drawPageFooter(doc.getPage(i), fonts, i + 1, totalPages, orgName, issue.id)
  }

  return doc.save()
}
