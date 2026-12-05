/**
 * Risk Intelligence Report PDF Engine — Phase V.
 *
 * Shared drawing infrastructure and 5 report generators built on the same
 * pdf-lib + fontkit + Liberation Sans stack as the incident audit report.
 *
 * Constraints enforced throughout:
 * - Reports never represent AI analysis as confirmed violations.
 * - Historical assessments are never silently substituted with current data.
 * - Scope is always explicit (org, formula version, date range).
 * - Demo data carries a full-page warning banner.
 * - Regulatory findings carry a mandatory disclaimer on every page.
 * - Report generation degrades gracefully when AI content is unavailable.
 */

import { PDFDocument, rgb, PDFPage, PDFFont } from "pdf-lib"
import fontkit from "@pdf-lib/fontkit"
import { format } from "date-fns"
import path from "path"
import fs from "fs"

// ── Types ─────────────────────────────────────────────────────────────────────

export type ReportType =
  | "EXECUTIVE"
  | "REGISTER"
  | "REGULATORY"
  | "ACTIONS"
  | "FACILITY"

export const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  EXECUTIVE:  "Executive Risk Assessment",
  REGISTER:   "Risk Register",
  REGULATORY: "Regulatory Awareness Report",
  ACTIONS:    "Preventative Action & Effectiveness Report",
  FACILITY:   "Facility Risk Assessment",
}

export interface AiInterpretation {
  executiveSummary?: string
  patterns?: string[]
  contributingFactors?: string[]
  potentialConsequences?: string[]
  recommendations?: Array<{ priority: string; action: string; domain: string }>
  confidence?: string
  dataLimitations?: string[]
}

export interface ReportDomainScore {
  domain: string
  score: number | null
  dataSufficient: boolean
  dataPointCount: number
}

export interface ReportAssessment {
  id: string
  assessedAt: Date
  overallScore: number | null
  formulaVersion: number
  assessmentStatus: string
  triggerReason: string | null
  totalFindings: number
  criticalFindings: number
  aiInterpretation: AiInterpretation | null
  domainScores: ReportDomainScore[]
}

export interface ReportFinding {
  id: string
  domain: string
  subdomain: string
  title: string
  description: string
  severity: string
  status: string
  firstDetectedAt: Date
  lastReaffirmedAt: Date | null
  dataPointCount: number
  confidenceScore: number
  regulatoryRef: string | null
  actionCount: number
}

export interface ReportRegulatoryFinding {
  id: string
  title: string
  description: string
  severity: string
  status: string
  regulatoryRef: string | null
  standardIdentifier: string
  standardTitle: string
  missingInformation: string | null
  potentialConsequences: string | null
  assessmentLimitationsNote: string | null
  managementStatus: string
  managementNote: string | null
  officialSourceUrl: string
  firstDetectedAt: Date
}

export interface ReportAction {
  id: string
  title: string
  description: string | null
  status: string
  priority: string
  source: string
  dueDate: Date | null
  completedAt: Date | null
  dismissalReason: string | null
  findingTitle: string
  findingDomain: string
  findingSeverity: string
  effectiveness: {
    monitoringStatus: string
    expectedImprovement: string | null
    successCriteria: string | null
    implementationDate: Date | null
    observedOutcome: string | null  // mapped from observedImprovement in schema
  } | null
}

export interface ReportLocationStats {
  locationId: string
  locationName: string
  issueCount: number
  safetyIssueCount: number
  equipmentIssueCount: number
  facilityIssueCount: number
  unacknowledgedCount: number
  injuryCount: number
  windowDays: number
}

// ── Font loading ──────────────────────────────────────────────────────────────

const FONT_DIR = path.join(process.cwd(), "public", "fonts")

interface FontBuffers { regular: Buffer; bold: Buffer; italic: Buffer }
let _fontBuffers: FontBuffers | null = null

function getFontBuffers(): FontBuffers {
  if (!_fontBuffers) {
    _fontBuffers = {
      regular: fs.readFileSync(path.join(FONT_DIR, "LiberationSans-Regular.ttf")),
      bold:    fs.readFileSync(path.join(FONT_DIR, "LiberationSans-Bold.ttf")),
      italic:  fs.readFileSync(path.join(FONT_DIR, "LiberationSans-Italic.ttf")),
    }
  }
  return _fontBuffers
}

// ── Glyph safety ─────────────────────────────────────────────────────────────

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

const CHAR_FALLBACKS: Record<string, string> = {
  "★": "*", "☆": "*", "✓": "OK", "✔": "OK", "✘": "X",
  "●": "o", "○": "o", "■": "#", "□": "#",
}

function sanitizeText(text: string, font: PDFFont): string {
  if (!text) return text
  let result = ""
  for (const char of text) {
    if (fontHasGlyph(font, char)) result += char
    else result += CHAR_FALLBACKS[char] ?? "[?]"
  }
  return result
}

// ── Page geometry ─────────────────────────────────────────────────────────────

const PAGE_W    = 612
const PAGE_H    = 792
const MARGIN    = 54
const CONTENT_W = PAGE_W - MARGIN * 2

type Font = PDFFont
interface FontSet { regular: Font; bold: Font; italic: Font }
interface PageState { page: PDFPage; y: number }

function newState(doc: PDFDocument): PageState {
  return { page: doc.addPage([PAGE_W, PAGE_H]), y: PAGE_H - MARGIN }
}

function ensureSpace(state: PageState, doc: PDFDocument, needed: number): PageState {
  if (state.y - needed < MARGIN + 24) return newState(doc)
  return state
}

// ── Text drawing ──────────────────────────────────────────────────────────────

function wrapText(text: string, font: Font, size: number, maxWidth: number): string[] {
  const words = sanitizeText(text || "", font).split(" ")
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    const test = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(test, size) > maxWidth && line) { lines.push(line); line = word }
    else line = test
  }
  if (line) lines.push(line)
  return lines
}

function drawText(
  state:  PageState,
  text:   string,
  fonts:  FontSet,
  opts:   { size?: number; bold?: boolean; italic?: boolean; color?: [number, number, number]; x?: number; maxWidth?: number },
): PageState {
  const size     = opts.size ?? 10
  const font     = opts.bold ? fonts.bold : opts.italic ? fonts.italic : fonts.regular
  const color    = opts.color ? rgb(...opts.color) : rgb(0.07, 0.07, 0.07)
  const x        = opts.x ?? MARGIN
  const maxWidth = opts.maxWidth ?? CONTENT_W
  const lines    = wrapText(text, font, size, maxWidth)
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
  s.page.drawLine({ start: { x: MARGIN, y: s.y }, end: { x: PAGE_W - MARGIN, y: s.y }, thickness: 0.5, color: rgb(0.8, 0.82, 0.85) })
  s.y -= 4
  s = drawText(s, label.toUpperCase(), fonts, { size: 8, bold: true, color: [0.35, 0.37, 0.42] })
  s.y -= 4
  return s
}

// ── Table drawing ─────────────────────────────────────────────────────────────

interface ColSpec { text: string; x: number; w: number; wrap?: boolean }

function drawTableHeader(page: PDFPage, fonts: FontSet, cols: ColSpec[], y: number, rowH: number): void {
  page.drawRectangle({ x: MARGIN, y: y - rowH, width: CONTENT_W, height: rowH, color: rgb(0.96, 0.97, 0.98), borderColor: rgb(0.88, 0.9, 0.92), borderWidth: 0.5 })
  for (const col of cols) {
    const maxChars = Math.floor((col.w - 8) / (8 * 0.52))
    const raw  = col.text.length > maxChars ? col.text.slice(0, maxChars - 1) + "…" : col.text
    page.drawText(sanitizeText(raw, fonts.bold), { x: col.x + 4, y: y - rowH + (rowH - 8) / 2, size: 8, font: fonts.bold, color: rgb(0.22, 0.24, 0.28) })
  }
}

function estimateWrappedLines(text: string, font: Font, size: number, maxWidth: number): number {
  return wrapText(text, font, size, maxWidth).length
}

function drawTableRow(state: PageState, doc: PDFDocument, fonts: FontSet, cols: ColSpec[], baseRowH: number): PageState {
  let maxLines = 1
  for (const col of cols) {
    if (!col.wrap) continue
    const n = estimateWrappedLines(col.text, fonts.regular, 9, col.w - 8)
    if (n > maxLines) maxLines = n
  }
  const rowH = Math.max(baseRowH, 8 + maxLines * 12)
  let s = ensureSpace(state, doc, rowH + 4)
  s.page.drawRectangle({ x: MARGIN, y: s.y - rowH, width: CONTENT_W, height: rowH, borderColor: rgb(0.88, 0.9, 0.92), borderWidth: 0.5 })
  for (const col of cols) {
    if (col.wrap) {
      const lines = wrapText(col.text, fonts.regular, 9, col.w - 8)
      let ly = s.y - 10
      for (const line of lines) {
        if (ly < s.y - rowH + 2) break
        s.page.drawText(line, { x: col.x + 4, y: ly, size: 9, font: fonts.regular, color: rgb(0.07, 0.07, 0.07) })
        ly -= 12
      }
    } else {
      const maxChars = Math.floor((col.w - 8) / (9 * 0.52))
      const raw  = col.text.length > maxChars ? col.text.slice(0, maxChars - 1) + "…" : col.text
      s.page.drawText(sanitizeText(raw, fonts.regular), { x: col.x + 4, y: s.y - rowH + (rowH - 9) / 2, size: 9, font: fonts.regular, color: rgb(0.07, 0.07, 0.07) })
    }
  }
  return { page: s.page, y: s.y - rowH }
}

// ── Risk-specific drawing ─────────────────────────────────────────────────────

const SEVERITY_COLORS: Record<string, [number, number, number]> = {
  CRITICAL: [0.8,  0.1,  0.1 ],
  HIGH:     [0.85, 0.35, 0.05],
  MEDIUM:   [0.75, 0.55, 0.0 ],
  LOW:      [0.2,  0.5,  0.2 ],
  INFO:     [0.3,  0.4,  0.65],
}

const SCORE_THRESHOLDS = [
  { max: 25,  label: "Low",      color: [0.1, 0.5, 0.2]  as [number, number, number] },
  { max: 50,  label: "Moderate", color: [0.6, 0.5, 0.0]  as [number, number, number] },
  { max: 75,  label: "Elevated", color: [0.75, 0.35, 0.0] as [number, number, number] },
  { max: 100, label: "High",     color: [0.75, 0.1, 0.1]  as [number, number, number] },
]

function scoreCategory(score: number | null): { label: string; color: [number, number, number] } {
  if (score === null) return { label: "No data", color: [0.5, 0.5, 0.5] }
  return SCORE_THRESHOLDS.find(t => score <= t.max)!
}

function drawScoreBlock(state: PageState, doc: PDFDocument, fonts: FontSet, score: number | null, label: string): PageState {
  const { label: cat, color } = scoreCategory(score)
  const scoreStr = score !== null ? String(score) : "—"
  let s = ensureSpace(state, doc, 56)
  s.page.drawText(sanitizeText(scoreStr, fonts.bold), { x: MARGIN, y: s.y - 36, size: 36, font: fonts.bold, color: rgb(...color) })
  s.page.drawText(sanitizeText(`/ 100 — ${cat} Risk`, fonts.regular), { x: MARGIN + 50, y: s.y - 24, size: 11, font: fonts.regular, color: rgb(...color) })
  s.page.drawText(sanitizeText(label, fonts.regular), { x: MARGIN + 50, y: s.y - 36, size: 8, font: fonts.regular, color: rgb(0.5, 0.5, 0.5) })
  s.y -= 48
  return s
}

function drawScoreBar(page: PDFPage, x: number, y: number, w: number, h: number, score: number | null): void {
  page.drawRectangle({ x, y: y - h, width: w, height: h, color: rgb(0.9, 0.91, 0.93), borderColor: rgb(0.8, 0.82, 0.85), borderWidth: 0.3 })
  if (score !== null) {
    const { color } = scoreCategory(score)
    const fillW = Math.max(2, (score / 100) * w)
    page.drawRectangle({ x, y: y - h, width: fillW, height: h, color: rgb(...color) })
  }
}

function drawDomainGrid(state: PageState, doc: PDFDocument, fonts: FontSet, scores: ReportDomainScore[], domainLabels: Record<string, string>): PageState {
  if (scores.length === 0) return state
  const cols = 3
  const colW  = CONTENT_W / cols
  const rowH  = 36
  const rows  = Math.ceil(scores.length / cols)
  const totalH = rows * rowH + 10

  let s = ensureSpace(state, doc, totalH)
  s.y -= 6

  for (let i = 0; i < scores.length; i++) {
    const d  = scores[i]
    const ci = i % cols
    const ri = Math.floor(i / cols)
    const x  = MARGIN + ci * colW
    const y  = s.y - ri * rowH

    const lbl   = domainLabels[d.domain] ?? d.domain
    const { label: cat, color } = scoreCategory(d.score)
    const scoreStr = d.score !== null ? String(d.score) : "—"
    const catStr   = d.dataSufficient ? cat : "No data"

    s.page.drawRectangle({ x: x + 2, y: y - rowH + 2, width: colW - 6, height: rowH - 4, color: rgb(0.98, 0.985, 0.99), borderColor: rgb(0.89, 0.91, 0.93), borderWidth: 0.4 })
    s.page.drawText(sanitizeText(lbl, fonts.regular), { x: x + 6, y: y - 10, size: 7, font: fonts.regular, color: rgb(0.42, 0.44, 0.48) })
    s.page.drawText(sanitizeText(scoreStr, fonts.bold), { x: x + 6, y: y - 22, size: 14, font: fonts.bold, color: d.dataSufficient && d.score !== null ? rgb(...color) : rgb(0.7, 0.7, 0.7) })
    s.page.drawText(sanitizeText(catStr, fonts.regular), { x: x + 30, y: y - 24, size: 7, font: fonts.regular, color: rgb(0.55, 0.57, 0.6) })
    if (d.score !== null && d.dataSufficient) {
      drawScoreBar(s.page, x + 6, y - 28, colW - 16, 3, d.score)
    }
  }
  s.y -= totalH
  return s
}

// ── Page header / footer ──────────────────────────────────────────────────────

function drawContinuationHeader(page: PDFPage, fonts: FontSet, reportType: string, orgName: string): void {
  page.drawRectangle({ x: 0, y: PAGE_H - 24, width: PAGE_W, height: 24, color: rgb(0.09, 0.14, 0.26) })
  page.drawText(sanitizeText("RELAY  Risk Intelligence", fonts.bold),    { x: MARGIN, y: PAGE_H - 15, size: 8, font: fonts.bold,    color: rgb(1, 1, 1) })
  page.drawText(sanitizeText(reportType, fonts.regular),                  { x: MARGIN + 130, y: PAGE_H - 15, size: 8, font: fonts.regular, color: rgb(0.75, 0.78, 0.86) })
  const orgLabel = sanitizeText(orgName, fonts.regular)
  page.drawText(orgLabel, { x: PAGE_W - MARGIN - fonts.regular.widthOfTextAtSize(orgLabel, 7) - 2, y: PAGE_H - 15, size: 7, font: fonts.regular, color: rgb(0.65, 0.68, 0.76) })
}

function drawPageFooter(page: PDFPage, fonts: FontSet, pageNum: number, totalPages: number, orgName: string, reportType: string, isRegulatory: boolean): void {
  const y = MARGIN - 18
  page.drawLine({ start: { x: MARGIN, y: y + 10 }, end: { x: PAGE_W - MARGIN, y: y + 10 }, thickness: 0.4, color: rgb(0.8, 0.82, 0.85) })
  page.drawText(sanitizeText(`Relay · ${reportType} · ${orgName}`, fonts.regular), { x: MARGIN, y, size: 7, font: fonts.regular, color: rgb(0.55, 0.57, 0.6) })
  page.drawText(sanitizeText(`CONFIDENTIAL — Page ${pageNum} of ${totalPages}`, fonts.regular), { x: PAGE_W - MARGIN - 130, y, size: 7, font: fonts.regular, color: rgb(0.55, 0.57, 0.6) })
  if (isRegulatory) {
    page.drawText("PRELIMINARY AWARENESS ONLY — NOT A LEGAL DETERMINATION OR COMPLIANCE CERTIFICATION", { x: MARGIN, y: y - 8, size: 6, font: fonts.regular, color: rgb(0.55, 0.3, 0.1) })
  }
}

function drawDemoBanner(page: PDFPage, fonts: FontSet, y: number): void {
  page.drawRectangle({ x: 0, y: y - 18, width: PAGE_W, height: 18, color: rgb(1, 0.95, 0.80) })
  page.drawText("SYNTHETIC DEMO DATA — This report contains fabricated sample data generated for demonstration purposes only. Not real operational data.", { x: MARGIN, y: y - 13, size: 7.5, font: fonts.bold, color: rgb(0.55, 0.38, 0.0) })
}

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "—"
  return format(new Date(d), "MMM d, yyyy")
}

function fmtDateTime(d: Date | string | null | undefined): string {
  if (!d) return "—"
  return format(new Date(d), "MMM d, yyyy h:mm aa") + " UTC"
}

// ── Cover page ────────────────────────────────────────────────────────────────

function drawCoverPage(
  doc:        PDFDocument,
  fonts:      FontSet,
  reportType: ReportType,
  orgName:    string,
  assessment: ReportAssessment,
  isDemo:     boolean,
  scopeLabel?: string,
): PageState {
  const s = newState(doc)
  const typeLabel = REPORT_TYPE_LABELS[reportType]

  // Header band
  s.page.drawRectangle({ x: 0, y: PAGE_H - 80, width: PAGE_W, height: 80, color: rgb(0.09, 0.14, 0.26) })
  s.page.drawText("RELAY", { x: MARGIN, y: PAGE_H - 32, size: 20, font: fonts.bold, color: rgb(1, 1, 1) })
  s.page.drawText("Risk Intelligence", { x: MARGIN, y: PAGE_H - 50, size: 11, font: fonts.regular, color: rgb(0.75, 0.78, 0.86) })
  s.page.drawText(sanitizeText(typeLabel, fonts.regular), { x: MARGIN, y: PAGE_H - 65, size: 9, font: fonts.regular, color: rgb(0.6, 0.63, 0.72) })
  const genStr = `Generated: ${fmtDateTime(new Date())}`
  s.page.drawText(genStr, { x: PAGE_W - MARGIN - fonts.regular.widthOfTextAtSize(genStr, 8), y: PAGE_H - 65, size: 8, font: fonts.regular, color: rgb(0.55, 0.58, 0.68) })

  let y = PAGE_H - 80

  if (isDemo) {
    drawDemoBanner(s.page, fonts, y)
    y -= 20
  }

  y -= 20

  // Org name
  s.page.drawText(sanitizeText(orgName, fonts.bold), { x: MARGIN, y: y - 20, size: 18, font: fonts.bold, color: rgb(0.07, 0.07, 0.07) })
  y -= 32

  // Report title
  s.page.drawText(sanitizeText(typeLabel, fonts.regular), { x: MARGIN, y: y - 12, size: 12, font: fonts.regular, color: rgb(0.35, 0.37, 0.42) })
  y -= 20

  if (scopeLabel) {
    s.page.drawText(sanitizeText(`Scope: ${scopeLabel}`, fonts.italic), { x: MARGIN, y: y - 12, size: 10, font: fonts.italic, color: rgb(0.42, 0.44, 0.48) })
    y -= 18
  }

  y -= 10

  // Assessment metadata
  s.page.drawLine({ start: { x: MARGIN, y: y }, end: { x: PAGE_W - MARGIN, y: y }, thickness: 0.5, color: rgb(0.85, 0.87, 0.90) })
  y -= 14
  s.page.drawText(sanitizeText(`Assessment: ${fmtDate(assessment.assessedAt)}`, fonts.regular),          { x: MARGIN,              y: y - 10, size: 9, font: fonts.regular, color: rgb(0.35, 0.37, 0.42) })
  s.page.drawText(sanitizeText(`Formula Version: ${assessment.formulaVersion}`, fonts.regular),           { x: MARGIN + 220,         y: y - 10, size: 9, font: fonts.regular, color: rgb(0.35, 0.37, 0.42) })
  s.page.drawText(sanitizeText(`Status: ${assessment.assessmentStatus}`, fonts.regular),                  { x: MARGIN + 390,         y: y - 10, size: 9, font: fonts.regular, color: rgb(0.35, 0.37, 0.42) })
  y -= 20

  // Formula version warning
  if (assessment.formulaVersion !== 2) {
    s.page.drawRectangle({ x: MARGIN - 2, y: y - 20, width: CONTENT_W + 4, height: 20, color: rgb(1, 0.95, 0.85) })
    s.page.drawText(`Warning: This assessment used FORMULA_VERSION ${assessment.formulaVersion}. Results may not be comparable to current assessments (v2: 0=no risk, 100=max risk).`, { x: MARGIN + 2, y: y - 14, size: 7.5, font: fonts.italic, color: rgb(0.55, 0.38, 0.0) })
    y -= 24
  }

  y -= 10

  // Limitation notice
  const notices: string[] = [
    "This report is based on statistical analysis of operational data. It identifies patterns and signals that may warrant management attention.",
    "It does not replace professional safety audits, regulatory inspections, or legal compliance determinations.",
    "Findings represent signals from the analyzed period only. This report should not be used as the sole basis for compliance decisions.",
  ]
  if (reportType === "REGULATORY") {
    notices.unshift("REGULATORY FINDINGS ARE PRELIMINARY AWARENESS SIGNALS ONLY — NOT CONFIRMED VIOLATIONS OR COMPLIANCE DETERMINATIONS.")
  }

  for (const notice of notices) {
    const lines = wrapText(notice, fonts.italic, 8, CONTENT_W)
    for (const line of lines) {
      s.page.drawText(line, { x: MARGIN, y: y - 10, size: 8, font: fonts.italic, color: rgb(0.42, 0.44, 0.48) })
      y -= 12
    }
  }

  return { page: s.page, y: y - 10 }
}

// ── Report 1: Executive Risk Assessment ──────────────────────────────────────

export interface ExecutiveReportData {
  orgName:    string
  isDemo:     boolean
  assessment: ReportAssessment
  findings:   ReportFinding[]
  domainLabels: Record<string, string>
}

export async function generateExecutiveReport(data: ExecutiveReportData): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const fb = getFontBuffers()
  const regular = await doc.embedFont(fb.regular)
  const bold    = await doc.embedFont(fb.bold)
  const italic  = await doc.embedFont(fb.italic)
  const fonts: FontSet = { regular, bold, italic }

  const typeLabel = REPORT_TYPE_LABELS.EXECUTIVE
  const { orgName, isDemo, assessment, findings, domainLabels } = data

  let s = drawCoverPage(doc, fonts, "EXECUTIVE", orgName, assessment, isDemo)

  // ── Overall Score ─────────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Overall Risk Score")
  s = drawScoreBlock(s, doc, fonts, assessment.overallScore, "Composite risk score (0 = no observed risk, 100 = maximum observed risk)")
  s.y -= 4

  const { label: cat, color } = scoreCategory(assessment.overallScore)
  const scoredCount       = assessment.domainScores.filter(d => d.dataSufficient).length
  const insufficientCount = assessment.domainScores.filter(d => !d.dataSufficient).length
  s = drawText(s, `${scoredCount} of 11 domains had sufficient data for scoring. ${insufficientCount} domains had insufficient data.`, fonts, { size: 8, color: [0.42, 0.44, 0.48] })
  s.y -= 6

  // ── AI Executive Summary ─────────────────────────────────────────────────
  const ai = assessment.aiInterpretation
  if (ai?.executiveSummary) {
    s = drawSectionHeader(s, doc, fonts, "AI-Generated Executive Summary")
    s = ensureSpace(s, doc, 20)
    s.page.drawRectangle({ x: MARGIN - 2, y: s.y - 12, width: CONTENT_W + 4, height: 12, color: rgb(0.95, 0.96, 0.99) })
    s.page.drawText("AI ANALYSIS — PRELIMINARY — based on statistical aggregates only", { x: MARGIN + 2, y: s.y - 9, size: 7, font: italic, color: rgb(0.35, 0.37, 0.52) })
    s.y -= 14
    s = drawText(s, ai.executiveSummary, fonts, { size: 9 })
    s.y -= 4
    if (ai.confidence) {
      s = drawText(s, `Confidence: ${ai.confidence}`, fonts, { size: 8, italic: true, color: [0.5, 0.5, 0.5] })
    }
    if (ai.dataLimitations && ai.dataLimitations.length > 0) {
      s.y -= 4
      s = drawText(s, `Limitations: ${ai.dataLimitations.join(" · ")}`, fonts, { size: 7.5, italic: true, color: [0.55, 0.57, 0.6] })
    }
    s.y -= 4
  }

  // ── Domain Scores ─────────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Domain Risk Scores")
  s = drawDomainGrid(s, doc, fonts, assessment.domainScores, domainLabels)
  s.y -= 6

  // ── Key Findings ─────────────────────────────────────────────────────────
  const keyFindings = [...findings]
    .sort((a, b) => {
      const sev = { CRITICAL: 5, HIGH: 4, MEDIUM: 3, LOW: 2, INFO: 1 }
      return (sev[b.severity as keyof typeof sev] ?? 0) - (sev[a.severity as keyof typeof sev] ?? 0)
    })
    .slice(0, 15)

  s = drawSectionHeader(s, doc, fonts, `Key Risk Findings (${keyFindings.length} of ${findings.length} shown by severity)`)

  if (keyFindings.length === 0) {
    s = drawText(s, "No active findings for this assessment period.", fonts, { size: 9, italic: true, color: [0.55, 0.57, 0.6] })
  } else {
    const svColW  = 60
    const domColW = 100
    const titColW = CONTENT_W - svColW - domColW - 60
    const stColW  = 60
    const cols: ColSpec[] = [
      { text: "Severity", x: MARGIN,                              w: svColW  },
      { text: "Domain",   x: MARGIN + svColW,                    w: domColW },
      { text: "Finding",  x: MARGIN + svColW + domColW,          w: titColW, wrap: true },
      { text: "Status",   x: MARGIN + svColW + domColW + titColW, w: stColW  },
    ]
    s = ensureSpace(s, doc, 22)
    drawTableHeader(s.page, fonts, cols, s.y, 18)
    s.y -= 18
    for (const f of keyFindings) {
      const sevColor = SEVERITY_COLORS[f.severity] ?? [0.5, 0.5, 0.5]
      s = drawTableRow(s, doc, fonts, cols.map((c, i) => ({
        ...c,
        text: [f.severity, domainLabels[f.domain] ?? f.domain, f.title, f.status.replace(/_/g, " ")][i],
      })), 18)
      // Color severity cell
      s.page.drawText(sanitizeText(f.severity, fonts.bold), { x: MARGIN + 4, y: s.y + 10, size: 8, font: fonts.bold, color: rgb(...sevColor) })
    }
    s.y -= 4
  }

  // ── AI Patterns ───────────────────────────────────────────────────────────
  if (ai?.patterns && ai.patterns.length > 0) {
    s = drawSectionHeader(s, doc, fonts, "AI-Identified Risk Patterns")
    for (const p of ai.patterns) {
      s = ensureSpace(s, doc, 20)
      s.page.drawCircle({ x: MARGIN + 4, y: s.y - 5, size: 2, color: rgb(0.14, 0.38, 0.9) })
      s = drawText(s, p, fonts, { size: 9, x: MARGIN + 12, maxWidth: CONTENT_W - 12 })
    }
    s.y -= 4
  }

  // ── Methodology note ─────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Assessment Methodology")
  s = drawText(s, `This assessment analyzed ${assessment.totalFindings} total findings across 11 operational risk domains. The Risk Intelligence engine uses statistical pattern analysis of operational data (incidents, assignments, maintenance events, and SOP compliance records) from the organization's Relay instance. It does not analyze external data or perform direct site inspections.`, fonts, { size: 8 })
  s.y -= 4
  s = drawText(s, `Formula Version ${assessment.formulaVersion}: scores range from 0 (no observed risk) to 100 (maximum observed risk). This scale is inverted from Relay's legacy HealthScore. Never compare assessments with different formula versions.`, fonts, { size: 8 })

  // ── Footers ───────────────────────────────────────────────────────────────
  const total = doc.getPageCount()
  for (let i = 0; i < total; i++) {
    if (i > 0) drawContinuationHeader(doc.getPage(i), fonts, typeLabel, orgName)
    drawPageFooter(doc.getPage(i), fonts, i + 1, total, orgName, typeLabel, false)
  }

  return doc.save()
}

// ── Report 2: Risk Register ───────────────────────────────────────────────────

export interface RegisterReportData {
  orgName:    string
  isDemo:     boolean
  assessment: ReportAssessment
  findings:   ReportFinding[]
  domainLabels: Record<string, string>
}

export async function generateRegisterReport(data: RegisterReportData): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const fb = getFontBuffers()
  const regular = await doc.embedFont(fb.regular)
  const bold    = await doc.embedFont(fb.bold)
  const italic  = await doc.embedFont(fb.italic)
  const fonts: FontSet = { regular, bold, italic }

  const typeLabel = REPORT_TYPE_LABELS.REGISTER
  const { orgName, isDemo, assessment, findings, domainLabels } = data

  let s = drawCoverPage(doc, fonts, "REGISTER", orgName, assessment, isDemo)

  // ── Summary metrics ───────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Finding Summary")
  const bySev = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, INFO: 0 }
  for (const f of findings) bySev[f.severity as keyof typeof bySev] = (bySev[f.severity as keyof typeof bySev] || 0) + 1
  const byStatus = {} as Record<string, number>
  for (const f of findings) byStatus[f.status] = (byStatus[f.status] || 0) + 1

  const metricPairs: [string, string][] = [
    [String(findings.length), "Total Active Findings"],
    [String(bySev.CRITICAL + bySev.HIGH), "Critical + High"],
    [String(bySev.MEDIUM), "Medium"],
    [String(bySev.LOW + bySev.INFO), "Low / Info"],
    [String(byStatus["OPEN"] || 0), "Open"],
    [String(byStatus["IN_REMEDIATION"] || 0), "In Remediation"],
  ]

  // Simple metrics row
  const colW3 = CONTENT_W / 3
  s.y -= 6
  for (let i = 0; i < metricPairs.length; i += 3) {
    s = ensureSpace(s, doc, 32)
    for (let j = 0; j < 3 && i + j < metricPairs.length; j++) {
      const [val, lbl] = metricPairs[i + j]
      const x = MARGIN + j * colW3
      s.page.drawText(sanitizeText(val, fonts.bold), { x, y: s.y - 16, size: 16, font: fonts.bold, color: rgb(0.07, 0.07, 0.07) })
      s.page.drawText(sanitizeText(lbl, fonts.regular), { x, y: s.y - 26, size: 7.5, font: fonts.regular, color: rgb(0.42, 0.44, 0.48) })
    }
    s.y -= 36
  }
  s.y -= 4

  // ── Findings table ────────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, `All Active Findings (${findings.length})`)

  if (findings.length === 0) {
    s = drawText(s, "No active findings for this assessment.", fonts, { size: 9, italic: true, color: [0.55, 0.57, 0.6] })
  } else {
    const sevColW = 56
    const domColW = 90
    const datColW = 72
    const actColW = 32
    const titColW = CONTENT_W - sevColW - domColW - datColW - actColW

    const hdrCols: ColSpec[] = [
      { text: "Sev",      x: MARGIN,                                   w: sevColW },
      { text: "Domain",   x: MARGIN + sevColW,                         w: domColW },
      { text: "Finding",  x: MARGIN + sevColW + domColW,               w: titColW, wrap: true },
      { text: "Detected", x: MARGIN + sevColW + domColW + titColW,     w: datColW },
      { text: "Act",      x: MARGIN + sevColW + domColW + titColW + datColW, w: actColW },
    ]

    // Sort: CRITICAL > HIGH > MEDIUM > LOW > INFO
    const severityOrder: Record<string, number> = { CRITICAL: 5, HIGH: 4, MEDIUM: 3, LOW: 2, INFO: 1 }
    const sorted = [...findings].sort((a, b) => (severityOrder[b.severity] ?? 0) - (severityOrder[a.severity] ?? 0))

    s = ensureSpace(s, doc, 22)
    drawTableHeader(s.page, fonts, hdrCols, s.y, 18)
    s.y -= 18

    for (const f of sorted) {
      const sevColor = SEVERITY_COLORS[f.severity] ?? [0.5, 0.5, 0.5]
      const dataCols = hdrCols.map((c, i) => ({
        ...c,
        text: [f.severity, domainLabels[f.domain] ?? f.domain, f.title, fmtDate(f.firstDetectedAt), String(f.actionCount)][i],
      }))
      s = drawTableRow(s, doc, fonts, dataCols, 18)
      s.page.drawText(sanitizeText(f.severity, fonts.bold), { x: MARGIN + 4, y: s.y + 10, size: 8, font: fonts.bold, color: rgb(...sevColor) })
    }
    s.y -= 4
  }

  const total = doc.getPageCount()
  for (let i = 0; i < total; i++) {
    if (i > 0) drawContinuationHeader(doc.getPage(i), fonts, typeLabel, orgName)
    drawPageFooter(doc.getPage(i), fonts, i + 1, total, orgName, typeLabel, false)
  }
  return doc.save()
}

// ── Report 3: Regulatory Awareness ───────────────────────────────────────────

export interface RegulatoryReportData {
  orgName:              string
  isDemo:               boolean
  assessment:           ReportAssessment
  regulatoryFindings:   ReportRegulatoryFinding[]
  referenceLibraryCount: number
  jurisdictionNote:     string
}

export async function generateRegulatoryReport(data: RegulatoryReportData): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const fb = getFontBuffers()
  const regular = await doc.embedFont(fb.regular)
  const bold    = await doc.embedFont(fb.bold)
  const italic  = await doc.embedFont(fb.italic)
  const fonts: FontSet = { regular, bold, italic }

  const typeLabel = REPORT_TYPE_LABELS.REGULATORY
  const { orgName, isDemo, assessment, regulatoryFindings, referenceLibraryCount, jurisdictionNote } = data

  let s = drawCoverPage(doc, fonts, "REGULATORY", orgName, assessment, isDemo)

  // Large regulatory disclaimer
  s = ensureSpace(s, doc, 36)
  s.page.drawRectangle({ x: MARGIN - 4, y: s.y - 36, width: CONTENT_W + 8, height: 36, color: rgb(0.98, 0.95, 0.92), borderColor: rgb(0.8, 0.5, 0.2), borderWidth: 1 })
  s.page.drawText("IMPORTANT NOTICE — REGULATORY FINDINGS", { x: MARGIN, y: s.y - 12, size: 9, font: bold, color: rgb(0.6, 0.3, 0.05) })
  s.page.drawText("These findings are AI-generated awareness signals. They are NOT confirmed violations, NOT legal determinations, and NOT compliance certifications.", { x: MARGIN, y: s.y - 22, size: 7.5, font: italic, color: rgb(0.55, 0.3, 0.1) })
  s.page.drawText("Professional legal and safety counsel should be consulted before making compliance decisions based on this report.", { x: MARGIN, y: s.y - 32, size: 7.5, font: italic, color: rgb(0.55, 0.3, 0.1) })
  s.y -= 42

  // ── Library overview ─────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Reference Library")
  s = drawText(s, `${referenceLibraryCount} verified regulatory references in the current library. ${jurisdictionNote}`, fonts, { size: 9 })
  s.y -= 4
  s = drawText(s, "Library coverage is limited to US Federal OSHA standards for general industry. State-plan OSHA jurisdictions, industry-specific standards (construction, maritime, healthcare), EPA regulations, DOT requirements, and international standards are not covered. The absence of a finding does not indicate compliance.", fonts, { size: 8, italic: true, color: [0.42, 0.44, 0.48] })
  s.y -= 8

  // ── Findings ─────────────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, `Regulatory Awareness Findings (${regulatoryFindings.length})`)

  if (regulatoryFindings.length === 0) {
    s = drawText(s, "No regulatory awareness findings for this assessment. This does not indicate confirmed compliance.", fonts, { size: 9, italic: true, color: [0.55, 0.57, 0.6] })
  } else {
    for (const f of regulatoryFindings) {
      s = ensureSpace(s, doc, 80)
      const sevColor = SEVERITY_COLORS[f.severity] ?? [0.5, 0.5, 0.5]

      // Finding header
      s.page.drawRectangle({ x: MARGIN - 2, y: s.y - 20, width: CONTENT_W + 4, height: 20, color: rgb(0.97, 0.975, 0.985) })
      s.page.drawText(sanitizeText(f.standardIdentifier, fonts.bold), { x: MARGIN + 2, y: s.y - 13, size: 10, font: bold, color: rgb(0.09, 0.14, 0.26) })
      s.page.drawText(sanitizeText(f.severity, fonts.bold), { x: PAGE_W - MARGIN - 70, y: s.y - 13, size: 9, font: bold, color: rgb(...sevColor) })
      s.page.drawText(sanitizeText(f.managementStatus.replace(/_/g, " "), fonts.regular), { x: PAGE_W - MARGIN - 150, y: s.y - 13, size: 8, font: regular, color: rgb(0.42, 0.44, 0.48) })
      s.y -= 22

      s = drawText(s, f.standardTitle, fonts, { size: 9, bold: true })
      s.y -= 2
      s = drawText(s, f.description, fonts, { size: 9, maxWidth: CONTENT_W })
      s.y -= 2

      if (f.missingInformation) {
        s = drawText(s, `Missing information: ${f.missingInformation}`, fonts, { size: 8, italic: true, color: [0.42, 0.44, 0.48] })
      }
      if (f.potentialConsequences) {
        s = drawText(s, `Potential consequences: ${f.potentialConsequences}`, fonts, { size: 8, color: [0.4, 0.2, 0.1] })
      }
      if (f.assessmentLimitationsNote) {
        s = drawText(s, `Assessment limitations: ${f.assessmentLimitationsNote}`, fonts, { size: 7.5, italic: true, color: [0.5, 0.5, 0.5] })
      }

      s = drawText(s, `Official source: ${f.officialSourceUrl}`, fonts, { size: 7.5, color: [0.3, 0.4, 0.65] })
      s.y -= 10
    }
  }

  const total = doc.getPageCount()
  for (let i = 0; i < total; i++) {
    if (i > 0) drawContinuationHeader(doc.getPage(i), fonts, typeLabel, orgName)
    drawPageFooter(doc.getPage(i), fonts, i + 1, total, orgName, typeLabel, true)
  }
  return doc.save()
}

// ── Report 4: Preventative Action & Effectiveness ────────────────────────────

export interface ActionsReportData {
  orgName:    string
  isDemo:     boolean
  assessment: ReportAssessment
  actions:    ReportAction[]
  domainLabels: Record<string, string>
}

export async function generateActionsReport(data: ActionsReportData): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const fb = getFontBuffers()
  const regular = await doc.embedFont(fb.regular)
  const bold    = await doc.embedFont(fb.bold)
  const italic  = await doc.embedFont(fb.italic)
  const fonts: FontSet = { regular, bold, italic }

  const typeLabel = REPORT_TYPE_LABELS.ACTIONS
  const { orgName, isDemo, assessment, actions, domainLabels } = data

  let s = drawCoverPage(doc, fonts, "ACTIONS", orgName, assessment, isDemo)

  // ── Summary metrics ───────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Action Summary")
  const byStatus: Record<string, number> = {}
  for (const a of actions) byStatus[a.status] = (byStatus[a.status] || 0) + 1

  const statusOrder = ["PROPOSED", "AWAITING_AUTH", "APPROVED", "IN_PROGRESS", "COMPLETED", "DEFERRED", "REJECTED", "DISMISSED"]
  const colW3 = CONTENT_W / 3
  s.y -= 6

  const statusMetrics = statusOrder.filter(st => byStatus[st]).map(st => [String(byStatus[st]), st.replace(/_/g, " ")] as [string, string])
  statusMetrics.unshift([String(actions.length), "Total Actions"])

  for (let i = 0; i < statusMetrics.length; i += 3) {
    s = ensureSpace(s, doc, 32)
    for (let j = 0; j < 3 && i + j < statusMetrics.length; j++) {
      const [val, lbl] = statusMetrics[i + j]
      const x = MARGIN + j * colW3
      s.page.drawText(sanitizeText(val, fonts.bold), { x, y: s.y - 16, size: 16, font: fonts.bold, color: rgb(0.07, 0.07, 0.07) })
      s.page.drawText(sanitizeText(lbl, fonts.regular), { x, y: s.y - 26, size: 7.5, font: fonts.regular, color: rgb(0.42, 0.44, 0.48) })
    }
    s.y -= 36
  }
  s.y -= 6

  // ── Active actions table ───────────────────────────────────────────────────
  const activeStatuses = ["AWAITING_AUTH", "APPROVED", "IN_PROGRESS"]
  const activeActions = actions.filter(a => activeStatuses.includes(a.status))

  s = drawSectionHeader(s, doc, fonts, `Active Actions (${activeActions.length})`)

  if (activeActions.length > 0) {
    const priColW = 44
    const stColW  = 72
    const domColW = 80
    const dueColW = 72
    const titColW = CONTENT_W - priColW - stColW - domColW - dueColW
    const hdrCols: ColSpec[] = [
      { text: "Priority", x: MARGIN,                                       w: priColW },
      { text: "Status",   x: MARGIN + priColW,                             w: stColW  },
      { text: "Action",   x: MARGIN + priColW + stColW,                    w: titColW, wrap: true },
      { text: "Domain",   x: MARGIN + priColW + stColW + titColW,          w: domColW },
      { text: "Due",      x: MARGIN + priColW + stColW + titColW + domColW, w: dueColW },
    ]
    s = ensureSpace(s, doc, 22)
    drawTableHeader(s.page, fonts, hdrCols, s.y, 18)
    s.y -= 18
    const priorityOrder: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 }
    const sortedActive = [...activeActions].sort((a, b) => (priorityOrder[b.priority] ?? 0) - (priorityOrder[a.priority] ?? 0))
    for (const a of sortedActive) {
      s = drawTableRow(s, doc, fonts, hdrCols.map((c, i) => ({
        ...c,
        text: [a.priority, a.status.replace(/_/g, " "), a.title, domainLabels[a.findingDomain] ?? a.findingDomain, a.dueDate ? fmtDate(a.dueDate) : "—"][i],
      })), 18)
    }
    s.y -= 4
  }

  // ── Completed with effectiveness ──────────────────────────────────────────
  const completedActions = actions.filter(a => a.status === "COMPLETED")

  s = drawSectionHeader(s, doc, fonts, `Completed Actions & Effectiveness Monitoring (${completedActions.length})`)

  if (completedActions.length === 0) {
    s = drawText(s, "No completed actions in this period.", fonts, { size: 9, italic: true, color: [0.55, 0.57, 0.6] })
  } else {
    for (const a of completedActions) {
      s = ensureSpace(s, doc, 44)
      s = drawText(s, a.title, fonts, { size: 9, bold: true })
      s = drawText(s, `Finding: ${a.findingTitle} · Domain: ${domainLabels[a.findingDomain] ?? a.findingDomain} · Completed: ${fmtDate(a.completedAt)}`, fonts, { size: 8, color: [0.42, 0.44, 0.48] })
      if (a.effectiveness) {
        const eff = a.effectiveness
        const effStatus = eff.monitoringStatus.replace(/_/g, " ")
        const effColor: [number, number, number] = eff.monitoringStatus === "IMPROVEMENT_OBSERVED" ? [0.1, 0.5, 0.2] :
          (eff.monitoringStatus === "NO_MEANINGFUL_IMPROVEMENT" || eff.monitoringStatus === "RECURRENCE_DETECTED") ? [0.7, 0.2, 0.1] :
          [0.42, 0.44, 0.48]
        s = drawText(s, `Effectiveness: ${effStatus}`, fonts, { size: 8, color: effColor })
        if (eff.observedOutcome) s = drawText(s, `Outcome: ${eff.observedOutcome}`, fonts, { size: 8 })
        if (eff.successCriteria) s = drawText(s, `Success criteria: ${eff.successCriteria}`, fonts, { size: 8, italic: true, color: [0.42, 0.44, 0.48] })
      } else {
        s = drawText(s, "Effectiveness monitoring: not yet established.", fonts, { size: 8, italic: true, color: [0.5, 0.5, 0.5] })
      }
      s.y -= 8
    }
  }

  // Note on action-to-resolution limitation
  s = drawSectionHeader(s, doc, fonts, "Important Limitations")
  s = drawText(s, "Assignment completion does not automatically indicate verified risk reduction. Effectiveness monitoring tracks whether measurable operational improvements have been observed following an action's implementation. A completed assignment that lacks a corresponding effectiveness record has not been verified as reducing the underlying risk.", fonts, { size: 8 })

  const total = doc.getPageCount()
  for (let i = 0; i < total; i++) {
    if (i > 0) drawContinuationHeader(doc.getPage(i), fonts, typeLabel, orgName)
    drawPageFooter(doc.getPage(i), fonts, i + 1, total, orgName, typeLabel, false)
  }
  return doc.save()
}

// ── Report 5: Facility Risk Assessment ───────────────────────────────────────

export interface FacilityReportData {
  orgName:       string
  isDemo:        boolean
  assessment:    ReportAssessment
  findings:      ReportFinding[]
  locationStats: ReportLocationStats
  domainLabels:  Record<string, string>
}

export async function generateFacilityReport(data: FacilityReportData): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const fb = getFontBuffers()
  const regular = await doc.embedFont(fb.regular)
  const bold    = await doc.embedFont(fb.bold)
  const italic  = await doc.embedFont(fb.italic)
  const fonts: FontSet = { regular, bold, italic }

  const typeLabel = REPORT_TYPE_LABELS.FACILITY
  const { orgName, isDemo, assessment, findings, locationStats, domainLabels } = data

  let s = drawCoverPage(doc, fonts, "FACILITY", orgName, assessment, isDemo, locationStats.locationName)

  // ── Scope notice ─────────────────────────────────────────────────────────
  s = ensureSpace(s, doc, 24)
  s.page.drawRectangle({ x: MARGIN - 2, y: s.y - 22, width: CONTENT_W + 4, height: 22, color: rgb(0.95, 0.96, 0.99) })
  s.page.drawText(`Scope: ${sanitizeText(locationStats.locationName, fonts.bold)}`, { x: MARGIN + 2, y: s.y - 10, size: 9, font: bold, color: rgb(0.09, 0.14, 0.26) })
  s.page.drawText(`${locationStats.windowDays}-day analysis window · Risk Intelligence is organization-wide; this report shows location-scoped statistics and evidence-linked findings.`, { x: MARGIN + 2, y: s.y - 19, size: 7, font: italic, color: rgb(0.42, 0.44, 0.48) })
  s.y -= 28

  // ── Location statistics ───────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, `Location Statistics — ${locationStats.windowDays}-Day Window`)
  const colW3 = CONTENT_W / 3
  s.y -= 4
  const locMetrics: [string, string][] = [
    [String(locationStats.issueCount),          "Total Issues"],
    [String(locationStats.safetyIssueCount),     "Safety Issues"],
    [String(locationStats.equipmentIssueCount),  "Equipment Issues"],
    [String(locationStats.facilityIssueCount),   "Facility Issues"],
    [String(locationStats.unacknowledgedCount),  "Unacknowledged"],
    [String(locationStats.injuryCount),          "Injury Reports"],
  ]
  for (let i = 0; i < locMetrics.length; i += 3) {
    s = ensureSpace(s, doc, 32)
    for (let j = 0; j < 3 && i + j < locMetrics.length; j++) {
      const [val, lbl] = locMetrics[i + j]
      const x = MARGIN + j * colW3
      s.page.drawText(sanitizeText(val, fonts.bold), { x, y: s.y - 16, size: 16, font: fonts.bold, color: rgb(0.07, 0.07, 0.07) })
      s.page.drawText(sanitizeText(lbl, fonts.regular), { x, y: s.y - 26, size: 7.5, font: fonts.regular, color: rgb(0.42, 0.44, 0.48) })
    }
    s.y -= 36
  }
  s.y -= 6

  // ── Location-linked findings ──────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, `Findings with Evidence at This Location (${findings.length})`)

  s = ensureSpace(s, doc, 24)
  s.page.drawText("Note: These findings include evidence records (issues, assignments) originating from this location.", { x: MARGIN, y: s.y - 10, size: 7.5, font: italic, color: rgb(0.42, 0.44, 0.48) })
  s.page.drawText("Org-level findings without location-specific evidence are not shown. This does not mean this location is free of those risks.", { x: MARGIN, y: s.y - 20, size: 7.5, font: italic, color: rgb(0.42, 0.44, 0.48) })
  s.y -= 28

  if (findings.length === 0) {
    s = drawText(s, "No findings with evidence from this location were found in the current active findings set.", fonts, { size: 9, italic: true, color: [0.55, 0.57, 0.6] })
  } else {
    const svColW  = 56
    const domColW = 90
    const titColW = CONTENT_W - svColW - domColW - 60
    const stColW  = 60
    const hdrCols: ColSpec[] = [
      { text: "Sev",      x: MARGIN,                              w: svColW  },
      { text: "Domain",   x: MARGIN + svColW,                    w: domColW },
      { text: "Finding",  x: MARGIN + svColW + domColW,          w: titColW, wrap: true },
      { text: "Status",   x: MARGIN + svColW + domColW + titColW, w: stColW  },
    ]
    s = ensureSpace(s, doc, 22)
    drawTableHeader(s.page, fonts, hdrCols, s.y, 18)
    s.y -= 18
    const severityOrder: Record<string, number> = { CRITICAL: 5, HIGH: 4, MEDIUM: 3, LOW: 2, INFO: 1 }
    const sorted = [...findings].sort((a, b) => (severityOrder[b.severity] ?? 0) - (severityOrder[a.severity] ?? 0))
    for (const f of sorted) {
      const sevColor = SEVERITY_COLORS[f.severity] ?? [0.5, 0.5, 0.5]
      s = drawTableRow(s, doc, fonts, hdrCols.map((c, i) => ({
        ...c,
        text: [f.severity, domainLabels[f.domain] ?? f.domain, f.title, f.status.replace(/_/g, " ")][i],
      })), 18)
      s.page.drawText(sanitizeText(f.severity, fonts.bold), { x: MARGIN + 4, y: s.y + 10, size: 8, font: fonts.bold, color: rgb(...sevColor) })
    }
    s.y -= 4
  }

  // ── Org context ───────────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Organization Context")
  s = drawText(s, `Overall org risk score for this assessment: ${assessment.overallScore !== null ? assessment.overallScore + " (" + scoreCategory(assessment.overallScore).label + " Risk)" : "Insufficient data"}. This location-specific report covers only findings with direct evidence from ${locationStats.locationName}. The organization-wide Executive Risk Assessment should be reviewed alongside this report for a complete picture.`, fonts, { size: 8 })

  const total = doc.getPageCount()
  for (let i = 0; i < total; i++) {
    if (i > 0) drawContinuationHeader(doc.getPage(i), fonts, typeLabel, orgName)
    drawPageFooter(doc.getPage(i), fonts, i + 1, total, orgName, typeLabel, false)
  }
  return doc.save()
}
