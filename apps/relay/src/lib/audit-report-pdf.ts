import { PDFDocument, StandardFonts, rgb, PDFPage, PDFFont } from "pdf-lib"
import { format } from "date-fns"
import { computeResponseMetrics, auditEventLabel } from "@/lib/issue-audit"
import { ISSUE_STATUS, ISSUE_PRIORITY, ISSUE_CATEGORY } from "@/lib/constants"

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

  // Word-wrap
  const words = text.split(" ")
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

function drawValue(state: PageState, fonts: FontSet, value: string): PageState {
  const s = drawText(state, value || "—", fonts, { size: 10 })
  return { ...s, y: s.y - 6 }
}

function drawMetricPair(
  page: PDFPage,
  fonts: FontSet,
  x: number,
  y: number,
  value: string,
  label: string,
): void {
  page.drawText(value || "—", { x, y, size: 16, font: fonts.bold, color: rgb(0.07, 0.07, 0.07) })
  page.drawText(label, { x, y: y - 15, size: 8, font: fonts.regular, color: rgb(0.42, 0.44, 0.48) })
}

function drawTableRow(
  page: PDFPage,
  fonts: FontSet,
  cols: { text: string; x: number; w: number }[],
  y: number,
  rowH: number,
  isHeader: boolean,
): void {
  if (isHeader) {
    page.drawRectangle({
      x: MARGIN,
      y: y - rowH,
      width: CONTENT_W,
      height: rowH,
      color: rgb(0.96, 0.97, 0.98),
      borderColor: rgb(0.88, 0.9, 0.92),
      borderWidth: 0.5,
    })
  } else {
    page.drawRectangle({
      x: MARGIN,
      y: y - rowH,
      width: CONTENT_W,
      height: rowH,
      borderColor: rgb(0.88, 0.9, 0.92),
      borderWidth: 0.5,
    })
  }
  for (const col of cols) {
    const font = isHeader ? fonts.bold : fonts.regular
    const size = isHeader ? 8 : 9
    const color = isHeader ? rgb(0.22, 0.24, 0.28) : rgb(0.07, 0.07, 0.07)
    // Clip text to column width
    const maxChars = Math.floor((col.w - 8) / (size * 0.52))
    const text = col.text.length > maxChars ? col.text.slice(0, maxChars - 1) + "…" : col.text
    page.drawText(text, { x: col.x + 4, y: y - rowH + (rowH - size) / 2, size, font, color })
  }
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
  page.drawText(`Relay · Incident Report · ${orgName} · ${issueId}`, {
    x: MARGIN, y, size: 7, font: fonts.regular, color: rgb(0.55, 0.57, 0.6),
  })
  page.drawText(`CONFIDENTIAL — Page ${pageNum} of ${totalPages}`, {
    x: PAGE_W - MARGIN - 130, y, size: 7, font: fonts.regular, color: rgb(0.55, 0.57, 0.6),
  })
}

export async function generateAuditReportPdf(
  issue: Parameters<typeof buildPdf>[0],
  orgName: string,
  opts?: { isDemo?: boolean },
): Promise<Uint8Array> {
  return buildPdf(issue, orgName, opts)
}

async function buildPdf(
  issue: {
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
    escalationLevel: number
    isEscalated: boolean
    circumstancesDescription: string | null
    contributingFactors: string | null
    suspectedRootCause: string | null
    containmentActions: string | null
    preventativeActions: string | null
    reportedBy: { name: string; email: string }
    assignedTo: { name: string } | null
    location: { name: string } | null
    department: { name: string } | null
    asset: { name: string } | null
    vendor: { name: string } | null
    sop: { title: string } | null
    comments: { id: string; content: string; createdAt: Date; author: { name: string } }[]
    history: { id: string; field: string; oldValue: string | null; newValue: string | null; createdAt: Date }[]
    escalations: { id: string; fromLevel: number; toLevel: number; reason: string | null; createdAt: Date }[]
    auditEvents: {
      id: string
      eventType: string
      description: string
      actorName: string | null
      previousValue: string | null
      newValue: string | null
      createdAt: Date
    }[]
  },
  orgName: string,
  opts?: { isDemo?: boolean },
): Promise<Uint8Array> {
  const isDemo = opts?.isDemo ?? false
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const italic = await doc.embedFont(StandardFonts.HelveticaOblique)
  const fonts: FontSet = { regular, bold, italic }

  const firstAssignedEvent = issue.auditEvents.find(
    e => e.eventType === "ASSIGNED" || e.eventType === "ROUTED",
  )
  const assignedAt = firstAssignedEvent ? new Date(firstAssignedEvent.createdAt) : null

  const metrics = computeResponseMetrics({
    createdAt: issue.createdAt,
    acknowledgedAt: issue.acknowledgedAt,
    assignedAt,
    escalatedAt: issue.lastEscalatedAt,
    resolvedAt: issue.resolvedAt,
    verifiedAt: issue.verifiedAt,
    escalationCount: issue.escalationLevel,
    ownershipChanges: 0,
    overdueActions: 0,
  })

  type TimelineRow = { ts: Date; label: string; description: string; actor?: string | null }
  const timeline: TimelineRow[] =
    issue.auditEvents.length > 0
      ? issue.auditEvents.map(e => ({
          ts: new Date(e.createdAt),
          label: auditEventLabel(e.eventType),
          description: e.description,
          actor: e.actorName,
        }))
      : issue.history.map(h => ({
          ts: new Date(h.createdAt),
          label: h.field.replace(/([A-Z])/g, " $1"),
          description: `${h.oldValue ?? "—"} → ${h.newValue ?? "—"}`,
        }))

  // ── PAGE 1: Cover / Summary ─────────────────────────────────────────────────
  let s = newState(doc)
  const generatedAt = format(new Date(), "PPpp")

  // Header band
  s.page.drawRectangle({ x: 0, y: PAGE_H - 72, width: PAGE_W, height: 72, color: rgb(0.09, 0.14, 0.26) })
  s.page.drawText("RELAY", { x: MARGIN, y: PAGE_H - 32, size: 18, font: bold, color: rgb(1, 1, 1) })
  s.page.drawText("Incident Audit Report", { x: MARGIN, y: PAGE_H - 50, size: 11, font: regular, color: rgb(0.75, 0.78, 0.86) })
  s.page.drawText(`${orgName}`, { x: MARGIN, y: PAGE_H - 64, size: 9, font: regular, color: rgb(0.6, 0.63, 0.72) })
  s.page.drawText(`Generated: ${generatedAt}`, {
    x: PAGE_W - MARGIN - regular.widthOfTextAtSize(`Generated: ${generatedAt}`, 8),
    y: PAGE_H - 64,
    size: 8,
    font: regular,
    color: rgb(0.6, 0.63, 0.72),
  })

  s.y = PAGE_H - 72 - 20

  // Demo data notice: clearly labels the report as demonstration-only content
  if (isDemo) {
    s.page.drawRectangle({ x: 0, y: s.y - 18, width: PAGE_W, height: 18, color: rgb(1, 0.95, 0.80) })
    const demoLabel = "DEMONSTRATION DATA — This report contains synthetic sample data generated for demonstration purposes only."
    s.page.drawText(demoLabel, { x: MARGIN, y: s.y - 13, size: 7.5, font: bold, color: rgb(0.55, 0.38, 0.0) })
    s.y -= 26
  }

  // Incident title
  s = drawText(s, issue.title, fonts, { size: 16, bold: true })
  s.y -= 2

  // Status badges (text)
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

  // 2-column grid
  const col1X = MARGIN
  const col2X = MARGIN + CONTENT_W / 2 + 8
  const colW = CONTENT_W / 2 - 8

  const details: [string, string][] = [
    ["Reported By", issue.reportedBy.name],
    ["Assigned To", issue.assignedTo?.name ?? "Unassigned"],
    ["Submitted", format(new Date(issue.createdAt), "PPp")],
    ["Location", issue.location?.name ?? "—"],
    ["Department", issue.department?.name ?? "—"],
    ["Asset / Equipment", issue.asset?.name ?? "—"],
    ["Vendor / Contractor", issue.vendor?.name ?? "—"],
    ["SOP Reference", issue.sop?.title ?? "—"],
    ...(issue.resolvedAt ? [["Resolved", format(new Date(issue.resolvedAt), "PPp")] as [string, string]] : []),
    ...(issue.verifiedAt ? [["Verified", format(new Date(issue.verifiedAt), "PPp")] as [string, string]] : []),
  ]

  for (let i = 0; i < details.length; i += 2) {
    s = ensureSpace(s, doc, 32)
    const startY = s.y

    // col 1
    s.page.drawText(details[i][0], { x: col1X, y: startY - 8, size: 7, font: regular, color: rgb(0.42, 0.44, 0.48) })
    s.page.drawText(details[i][1], { x: col1X, y: startY - 18, size: 9, font: bold, color: rgb(0.07, 0.07, 0.07) })

    // col 2
    if (i + 1 < details.length) {
      s.page.drawText(details[i + 1][0], { x: col2X, y: startY - 8, size: 7, font: regular, color: rgb(0.42, 0.44, 0.48) })
      s.page.drawText(details[i + 1][1].slice(0, 40), { x: col2X, y: startY - 18, size: 9, font: bold, color: rgb(0.07, 0.07, 0.07) })
    }

    s.y = startY - 32
  }

  // Description
  if (issue.description) {
    s = ensureSpace(s, doc, 20)
    s = drawLabel(s, fonts, "Description")
    s = drawText(s, issue.description, fonts, { size: 9, maxWidth: CONTENT_W })
    s.y -= 6
  }

  // ── Response Metrics ────────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Response Metrics")
  s = ensureSpace(s, doc, 50)

  const metricPairs: [string, string][] = [
    [String(metrics.timeToAcknowledgment ?? "—"), "Time to Acknowledgment"],
    [String(metrics.timeToAssignment ?? "—"), "Time to Assignment"],
    [String(metrics.timeToResolution ?? "—"), "Time to Resolution"],
    [String(metrics.totalOpenDuration ?? "—"), "Total Open Duration"],
    [String(metrics.escalationCount ?? "0"), "Escalations"],
  ]
  const metricCellW = CONTENT_W / metricPairs.length
  for (let i = 0; i < metricPairs.length; i++) {
    drawMetricPair(s.page, fonts, MARGIN + i * metricCellW, s.y, metricPairs[i][0], metricPairs[i][1])
  }
  s.y -= 46

  // ── Investigation ────────────────────────────────────────────────────────────
  const hasInvestigation = !!(
    issue.circumstancesDescription ||
    issue.contributingFactors ||
    issue.suspectedRootCause ||
    issue.containmentActions ||
    issue.preventativeActions ||
    issue.verificationNote
  )

  if (hasInvestigation) {
    s = drawSectionHeader(s, doc, fonts, "Investigation & Root Cause")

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
  }

  // ── Escalation History ───────────────────────────────────────────────────────
  if (issue.escalations.length > 0) {
    s = drawSectionHeader(s, doc, fonts, "Escalation History")
    for (const esc of issue.escalations) {
      s = ensureSpace(s, doc, 28)
      s = drawText(s, `L${esc.fromLevel} → L${esc.toLevel} — ${format(new Date(esc.createdAt), "PPp")}`, fonts, { size: 9, bold: true })
      if (esc.reason) {
        s = drawText(s, esc.reason, fonts, { size: 9, maxWidth: CONTENT_W })
      }
      s.y -= 4
    }
  }

  // ── Audit Timeline ────────────────────────────────────────────────────────
  s = drawSectionHeader(s, doc, fonts, "Audit Timeline")

  if (timeline.length === 0) {
    s = drawText(s, "No audit events recorded.", fonts, { size: 9, italic: true, color: [0.55, 0.57, 0.6] })
  } else {
    for (const entry of timeline) {
      s = ensureSpace(s, doc, 36)
      // vertical indicator
      s.page.drawLine({
        start: { x: MARGIN + 4, y: s.y },
        end: { x: MARGIN + 4, y: s.y - 26 },
        thickness: 2,
        color: rgb(0.14, 0.38, 0.9),
      })
      s.page.drawCircle({ x: MARGIN + 4, y: s.y, size: 3, color: rgb(0.14, 0.38, 0.9) })

      const entryX = MARGIN + 16
      s.page.drawText(entry.label, { x: entryX, y: s.y - 9, size: 9, font: bold, color: rgb(0.07, 0.07, 0.07) })
      s.y -= 13
      s = drawText(s, entry.description, fonts, { size: 8, x: entryX, maxWidth: CONTENT_W - 16, color: [0.22, 0.24, 0.28] })
      const meta = `${format(entry.ts, "PPp")}${entry.actor ? ` · ${entry.actor}` : ""}`
      s = drawText(s, meta, fonts, { size: 7, x: entryX, color: [0.55, 0.57, 0.6] })
      s.y -= 6
    }
  }

  // ── Comments ─────────────────────────────────────────────────────────────
  if (issue.comments.length > 0) {
    s = drawSectionHeader(s, doc, fonts, "Comments")

    const colWidths = [100, 110, CONTENT_W - 210]
    const colXs = [MARGIN, MARGIN + 100, MARGIN + 210]
    const headers = ["Author", "Date", "Comment"]
    const rowH = 18

    s = ensureSpace(s, doc, rowH + 4)
    drawTableRow(
      s.page,
      fonts,
      headers.map((text, i) => ({ text, x: colXs[i], w: colWidths[i] })),
      s.y,
      rowH,
      true,
    )
    s.y -= rowH

    for (const c of issue.comments) {
      const lines = Math.max(1, Math.ceil(c.content.length / 60))
      const rh = Math.max(rowH, 10 + lines * 11)
      s = ensureSpace(s, doc, rh + 4)
      drawTableRow(
        s.page,
        fonts,
        [
          { text: c.author.name, x: colXs[0], w: colWidths[0] },
          { text: format(new Date(c.createdAt), "PP p"), x: colXs[1], w: colWidths[1] },
          { text: c.content, x: colXs[2], w: colWidths[2] },
        ],
        s.y,
        rh,
        false,
      )
      s.y -= rh
    }
    s.y -= 4
  }

  // ── Footer on every page ──────────────────────────────────────────────────
  const totalPages = doc.getPageCount()
  for (let i = 0; i < totalPages; i++) {
    drawPageFooter(doc.getPage(i), fonts, i + 1, totalPages, orgName, issue.id)
  }

  return doc.save()
}
