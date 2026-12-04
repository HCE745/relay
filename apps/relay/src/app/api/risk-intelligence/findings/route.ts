/**
 * GET /api/risk-intelligence/findings
 * Lists Risk Register findings with optional status/domain filtering.
 *
 * PATCH /api/risk-intelligence/findings
 * Updates the status of a finding (ADMIN/MANAGER only).
 * Body: { id: string; status: RiskStatus; note?: string }
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const status = searchParams.get("status")
  const domain = searchParams.get("domain")

  const findings = await prisma.riskFinding.findMany({
    where: {
      organizationId: session.organizationId,
      ...(status ? { status } : {}),
      ...(domain  ? { domain } : {}),
    },
    orderBy: [{ severity: "desc" }, { lastReaffirmedAt: "desc" }],
    include: {
      _count:  { select: { evidence: true, actions: true } },
      actions: {
        where:   { status: { in: ["PROPOSED", "APPROVED", "IN_PROGRESS"] } },
        orderBy: { createdAt: "desc" },
        take:    3,
      },
    },
    take: 100,
  })

  return NextResponse.json({ findings })
}

export async function PATCH(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!["ADMIN", "MANAGER"].includes(session.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  const body = await request.json() as { id: string; status: string }
  const { id, status } = body

  const allowedStatuses = ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION", "RESOLVED", "FALSE_POSITIVE"]
  if (!allowedStatuses.includes(status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 })
  }

  const finding = await prisma.riskFinding.findFirst({
    where: { id, organizationId: session.organizationId },
  })
  if (!finding) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const updated = await prisma.riskFinding.update({
    where: { id },
    data: {
      status,
      ...(status === "RESOLVED"     ? { resolvedAt:     new Date() } : {}),
      ...(status === "ACKNOWLEDGED" ? { acknowledgedById: session.userId, acknowledgedAt: new Date() } : {}),
    },
  })

  return NextResponse.json({ finding: updated })
}
