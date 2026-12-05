/**
 * GET   /api/risk-intelligence/regulatory/references/[id]  — single reference
 * PATCH /api/risk-intelligence/regulatory/references/[id]  — update (admin only)
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params

  const ref = await prisma.regulatoryReference.findUnique({
    where: { id },
    include: {
      findings: {
        where: { status: { in: ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"] } },
        select: { id: true, severity: true, status: true, organizationId: true },
      },
    },
  })

  if (!ref) return NextResponse.json({ error: "Not found" }, { status: 404 })

  // Scope findings to the requesting org
  const scopedFindings = ref.findings.filter(f => f.organizationId === session.organizationId)
  return NextResponse.json({ reference: { ...ref, findings: scopedFindings } })
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden — admin only" }, { status: 403 })
  }

  const { id } = await params
  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const existing = await prisma.regulatoryReference.findUnique({ where: { id }, select: { id: true } })
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const {
    requirementSummary, applicabilityConditions, relevantOperationalCircumstances,
    officialSourceUrl, secondarySourceUrl, lastVerifiedAt, referenceVersion,
    verificationStatus, isSuperseded, supersededById, notes,
  } = body as Record<string, unknown>

  const data: Record<string, unknown> = {}
  if (requirementSummary !== undefined)              data.requirementSummary              = requirementSummary
  if (applicabilityConditions !== undefined)         data.applicabilityConditions         = applicabilityConditions
  if (relevantOperationalCircumstances !== undefined) data.relevantOperationalCircumstances = relevantOperationalCircumstances
  if (officialSourceUrl !== undefined)               data.officialSourceUrl               = officialSourceUrl
  if (secondarySourceUrl !== undefined)              data.secondarySourceUrl              = secondarySourceUrl
  if (lastVerifiedAt !== undefined)                  data.lastVerifiedAt                  = new Date(lastVerifiedAt as string)
  if (referenceVersion !== undefined)                data.referenceVersion                = referenceVersion
  if (verificationStatus !== undefined)              data.verificationStatus              = verificationStatus
  if (isSuperseded !== undefined)                    data.isSuperseded                    = isSuperseded
  if (supersededById !== undefined)                  data.supersededById                  = supersededById
  if (notes !== undefined)                           data.notes                           = notes

  const updated = await prisma.regulatoryReference.update({ where: { id }, data })
  return NextResponse.json({ reference: updated })
}
