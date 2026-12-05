/**
 * POST /api/risk-intelligence/reports/generate
 *
 * Generates a Risk Intelligence PDF report and returns it as a file download.
 * Requires risk_intelligence_enabled on the organization.
 *
 * Body: { reportType, assessmentId?, locationId? }
 *   reportType: "EXECUTIVE" | "REGISTER" | "REGULATORY" | "ACTIONS" | "FACILITY"
 *   assessmentId: (optional) specific assessment to use; defaults to latest COMPLETE
 *   locationId:   (required for FACILITY report)
 *
 * Security: all queries are scoped to session.organizationId.
 * Historical assessments are served as recorded — current data is never
 * silently substituted for a historical assessment's findings.
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import type { ReportType } from "@/lib/risk-intelligence/risk-report-pdf"
import {
  generateExecutiveReport,
  generateRegisterReport,
  generateRegulatoryReport,
  generateActionsReport,
  generateFacilityReport,
  REPORT_TYPE_LABELS,
} from "@/lib/risk-intelligence/risk-report-pdf"
import {
  loadAssessment,
  loadLatestAssessment,
  loadActiveFindings,
  loadRegulatoryFindings,
  loadRegulatoryLibraryCount,
  loadActions,
  loadLocationStats,
  loadLocationFindings,
  getDomainLabels,
} from "@/lib/risk-intelligence/risk-report-data"
import { format } from "date-fns"

export const dynamic = "force-dynamic"
export const maxDuration = 60 // PDF generation may take several seconds

const VALID_REPORT_TYPES: ReportType[] = ["EXECUTIVE", "REGISTER", "REGULATORY", "ACTIONS", "FACILITY"]

export async function POST(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const org = await prisma.organization.findUnique({
    where:  { id: session.organizationId },
    select: { risk_intelligence_enabled: true, name: true, isDemo: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  let body: { reportType?: unknown; assessmentId?: unknown; locationId?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 })
  }

  const reportType = body.reportType as ReportType
  if (!reportType || !VALID_REPORT_TYPES.includes(reportType)) {
    return NextResponse.json({ error: `Invalid reportType. Must be one of: ${VALID_REPORT_TYPES.join(", ")}` }, { status: 400 })
  }

  const orgId   = session.organizationId
  const orgName = org.name
  const isDemo  = org.isDemo

  // Load assessment — use specified ID or latest COMPLETE
  const assessmentId = typeof body.assessmentId === "string" ? body.assessmentId : null
  const assessment = assessmentId
    ? await loadAssessment(orgId, assessmentId)
    : await loadLatestAssessment(orgId)

  if (!assessment) {
    return NextResponse.json(
      { error: assessmentId ? "Assessment not found or access denied." : "No completed assessments found. Run an assessment first." },
      { status: 404 },
    )
  }

  const domainLabels = getDomainLabels()

  try {
    let pdfBytes: Uint8Array
    const typeLabel = REPORT_TYPE_LABELS[reportType]
    const dateStr   = format(assessment.assessedAt, "yyyy-MM-dd")
    let filename    = `relay-risk-${reportType.toLowerCase()}-${dateStr}.pdf`

    switch (reportType) {
      case "EXECUTIVE": {
        const findings = await loadActiveFindings(orgId)
        pdfBytes = await generateExecutiveReport({ orgName, isDemo, assessment, findings, domainLabels })
        filename = `relay-executive-risk-${dateStr}.pdf`
        break
      }

      case "REGISTER": {
        const findings = await loadActiveFindings(orgId)
        pdfBytes = await generateRegisterReport({ orgName, isDemo, assessment, findings, domainLabels })
        filename = `relay-risk-register-${dateStr}.pdf`
        break
      }

      case "REGULATORY": {
        const [regulatoryFindings, referenceLibraryCount] = await Promise.all([
          loadRegulatoryFindings(orgId),
          loadRegulatoryLibraryCount(),
        ])
        const jurisdictionNote = "Current library covers US Federal OSHA standards only."
        pdfBytes = await generateRegulatoryReport({
          orgName, isDemo, assessment, regulatoryFindings, referenceLibraryCount, jurisdictionNote,
        })
        filename = `relay-regulatory-awareness-${dateStr}.pdf`
        break
      }

      case "ACTIONS": {
        const actions = await loadActions(orgId)
        pdfBytes = await generateActionsReport({ orgName, isDemo, assessment, actions, domainLabels })
        filename = `relay-risk-actions-${dateStr}.pdf`
        break
      }

      case "FACILITY": {
        const locationId = typeof body.locationId === "string" ? body.locationId : null
        if (!locationId) {
          return NextResponse.json({ error: "locationId is required for FACILITY reports." }, { status: 400 })
        }
        const [locationStats, locationFindings] = await Promise.all([
          loadLocationStats(orgId, locationId),
          loadLocationFindings(orgId, locationId),
        ])
        if (!locationStats) {
          return NextResponse.json({ error: "Location not found or access denied." }, { status: 404 })
        }
        const safeName = locationStats.locationName.replace(/[^a-zA-Z0-9-]/g, "-").toLowerCase()
        filename = `relay-facility-risk-${safeName}-${dateStr}.pdf`
        pdfBytes = await generateFacilityReport({
          orgName, isDemo, assessment, findings: locationFindings, locationStats, domainLabels,
        })
        break
      }

      default:
        return NextResponse.json({ error: "Unknown report type" }, { status: 400 })
    }

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type":        "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length":      String(pdfBytes.byteLength),
        "Cache-Control":       "no-store",
      },
    })

  } catch (err) {
    console.error("[risk-reports] Report generation failed:", err)
    return NextResponse.json({ error: "Report generation failed. Please try again." }, { status: 500 })
  }
}

/** GET /api/risk-intelligence/reports/generate — list available report types + locations for FACILITY */
export async function GET(_request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const org = await prisma.organization.findUnique({
    where:  { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  const { loadOrgLocations } = await import("@/lib/risk-intelligence/risk-report-data")
  const locations = await loadOrgLocations(session.organizationId)

  return NextResponse.json({
    reportTypes: VALID_REPORT_TYPES.map(t => ({ type: t, label: REPORT_TYPE_LABELS[t] })),
    locations,
  })
}
