/**
 * GET /api/risk-intelligence/findings
 * Lists Risk Register findings. Supervisors are restricted to their scope (or denied).
 * INFO/insufficient-data findings are separated in the response.
 *
 * PATCH /api/risk-intelligence/findings
 * Human-authorized status change with full audit trail (ADMIN/MANAGER only).
 * Body: { id: string; status: string; note?: string }
 *
 * GET /api/risk-intelligence/findings/[id] — see [id]/route.ts
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { recordHumanStatusChange } from "@/lib/risk-intelligence/registry"

export const dynamic = "force-dynamic"

const ALLOWED_STATUS_TRANSITIONS: Record<string, string[]> = {
  OPEN:            ["ACKNOWLEDGED", "IN_REMEDIATION", "FALSE_POSITIVE", "RESOLVED"],
  ACKNOWLEDGED:    ["IN_REMEDIATION", "FALSE_POSITIVE", "RESOLVED"],
  IN_REMEDIATION:  ["RESOLVED", "FALSE_POSITIVE"],
  STALE:           ["OPEN", "RESOLVED", "FALSE_POSITIVE"],  // human can reopen or close
  RESOLVED:        [],  // terminal
  FALSE_POSITIVE:  [],  // terminal
}

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  // Phase I correction: SUPERVISOR access is temporarily restricted.
  // Full scope-level filtering will be implemented in Phase III.
  if (session.role === "SUPERVISOR") {
    return NextResponse.json({
      error: "Supervisor-scoped Risk Intelligence access is not yet available. Contact your manager for risk findings.",
      supervisorScopeNotYetAvailable: true,
    }, { status: 403 })
  }

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const statusFilter  = searchParams.get("status")
  const domainFilter  = searchParams.get("domain")
  const severityFilter = searchParams.get("severity")
  const includeStale  = searchParams.get("includeStale") === "true"

  const statusWhere = statusFilter
    ? { status: statusFilter }
    : includeStale
      ? { status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION", "STALE"] } }
      : { status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] } }

  const findings = await prisma.riskFinding.findMany({
    where: {
      organizationId: session.organizationId,
      ...statusWhere,
      ...(domainFilter   ? { domain: domainFilter } : {}),
      ...(severityFilter ? { severity: severityFilter } : {}),
    },
    orderBy: [{ severity: "desc" }, { lastReaffirmedAt: "desc" }],
    include: {
      _count:  { select: { evidence: true, actions: true, historyEvents: true } },
      actions: { where: { status: { in: ["PROPOSED", "APPROVED", "IN_PROGRESS"] } }, orderBy: { createdAt: "desc" }, take: 3 },
    },
    take: 200,
  })

  // Separate actionable from informational (insufficient-data)
  const actionable    = findings.filter(f => f.severity !== "INFO")
  const informational = findings.filter(f => f.severity === "INFO")

  return NextResponse.json({ findings: actionable, informationalFindings: informational })
}

export async function PATCH(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!["ADMIN", "MANAGER"].includes(session.role)) {
    return NextResponse.json({ error: "Forbidden — only ADMIN and MANAGER can update finding status" }, { status: 403 })
  }

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  const body = await request.json() as { id: string; status: string; note?: string }
  const { id, status, note } = body

  const finding = await prisma.riskFinding.findFirst({
    where: { id, organizationId: session.organizationId },
    select: { id: true, status: true, severity: true, dedupKey: true },
  })
  if (!finding) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const allowed = ALLOWED_STATUS_TRANSITIONS[finding.status] ?? []
  if (!allowed.includes(status)) {
    return NextResponse.json({
      error: `Cannot transition from ${finding.status} to ${status}`,
    }, { status: 400 })
  }

  // Extra guard: RESOLVED requires a note for CRITICAL findings
  if (status === "RESOLVED" && finding.severity === "CRITICAL" && !note?.trim()) {
    return NextResponse.json({
      error: "Critical findings require a resolution note documenting how the risk was verified as resolved.",
    }, { status: 400 })
  }

  await recordHumanStatusChange(
    finding.id,
    session.organizationId,
    finding.status,
    status,
    session.userId,
    session.name ?? session.email,
    note,
  )

  const updated = await prisma.riskFinding.findUnique({ where: { id } })
  return NextResponse.json({ finding: updated })
}
