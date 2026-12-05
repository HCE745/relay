/**
 * GET /api/risk-intelligence/regulatory/findings
 * Returns risk findings that have a regulatoryReferenceId (library-linked findings).
 * Optionally filtered by domain, severity, management status, referenceId.
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const org = await prisma.organization.findUnique({
    where:  { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const severity          = searchParams.get("severity")           ?? undefined
  const status            = searchParams.get("status")             ?? undefined
  const managementStatus  = searchParams.get("managementStatus")   ?? undefined
  const referenceId       = searchParams.get("referenceId")        ?? undefined
  const page  = Math.max(1, parseInt(searchParams.get("page")  ?? "1", 10))
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "50", 10)))

  const where = {
    organizationId:        session.organizationId,
    domain:                "REGULATORY_AWARENESS",
    regulatoryReferenceId: referenceId ?? { not: null },
    ...(severity         && { severity }),
    ...(status           && { status }),
    ...(managementStatus && { regulatoryManagementStatus: managementStatus }),
  }

  const [findings, total] = await Promise.all([
    prisma.riskFinding.findMany({
      where,
      include: {
        regulatoryReference: {
          select: {
            id: true,
            standardIdentifier: true,
            officialTitle: true,
            officialSourceUrl: true,
            regulatoryAuthority: true,
            jurisdiction: true,
            lastVerifiedAt: true,
            verificationStatus: true,
          },
        },
        actions: {
          where: { status: { in: ["AWAITING_AUTH", "APPROVED", "IN_PROGRESS"] } },
          select: { id: true, status: true, title: true },
        },
      },
      orderBy: [
        { severity: "desc" },
        { lastReaffirmedAt: "desc" },
      ],
      skip:  (page - 1) * limit,
      take:  limit,
    }),
    prisma.riskFinding.count({ where }),
  ])

  return NextResponse.json({ findings, total, page, limit })
}
