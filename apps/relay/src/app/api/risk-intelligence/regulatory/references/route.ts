/**
 * GET  /api/risk-intelligence/regulatory/references  — list reference library
 * POST /api/risk-intelligence/regulatory/references  — add reference (super admin only)
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { listReferences } from "@/lib/risk-intelligence/regulatory-reference-service"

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
  const jurisdiction       = searchParams.get("jurisdiction") ?? undefined
  const verificationStatus = searchParams.get("verificationStatus") ?? undefined
  const includeSuperseded  = searchParams.get("includeSuperseded") === "true"
  const page  = Math.max(1, parseInt(searchParams.get("page")  ?? "1", 10))
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "50", 10)))

  const result = await listReferences({ jurisdiction, verificationStatus, includeSuperseded, page, limit })
  return NextResponse.json(result)
}

export async function POST(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  // Only super admins (role === "SUPER_ADMIN" in session, or ADMIN with explicit guard)
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden — admin only" }, { status: 403 })
  }

  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const {
    country, jurisdiction, jurisdictionType, regulatoryAuthority,
    industryApplicability, standardIdentifier, officialTitle,
    requirementSummary, applicabilityConditions, relevantOperationalCircumstances,
    officialSourceUrl, secondarySourceUrl, relatedDomains,
    effectiveDate, lastVerifiedAt, referenceVersion, dedupTag, notes,
  } = body as Record<string, unknown>

  const required = [
    "standardIdentifier", "officialTitle", "requirementSummary",
    "applicabilityConditions", "relevantOperationalCircumstances",
    "officialSourceUrl", "relatedDomains", "lastVerifiedAt", "dedupTag",
    "regulatoryAuthority",
  ] as const

  for (const field of required) {
    if (!(body as Record<string, unknown>)[field]) {
      return NextResponse.json({ error: `Missing required field: ${field}` }, { status: 400 })
    }
  }

  // Prevent AI-generated citations
  const refNote = "Reference added by admin. Verify all details against official sources before marking VERIFIED."

  const ref = await prisma.regulatoryReference.create({
    data: {
      country:                         (country as string)                 ?? "US",
      jurisdiction:                    (jurisdiction as string)            ?? "FEDERAL",
      jurisdictionType:                (jurisdictionType as string)        ?? "FEDERAL_OSHA",
      regulatoryAuthority:             regulatoryAuthority as string,
      industryApplicability:           (industryApplicability as string)   ?? "GENERAL_INDUSTRY",
      standardIdentifier:              standardIdentifier as string,
      officialTitle:                   officialTitle as string,
      requirementSummary:              requirementSummary as string,
      applicabilityConditions:         applicabilityConditions as string,
      relevantOperationalCircumstances: relevantOperationalCircumstances as string,
      officialSourceUrl:               officialSourceUrl as string,
      secondarySourceUrl:              secondarySourceUrl as string | undefined,
      relatedDomains:                  relatedDomains as string,
      effectiveDate:                   effectiveDate ? new Date(effectiveDate as string) : undefined,
      lastVerifiedAt:                  new Date(lastVerifiedAt as string),
      referenceVersion:                (referenceVersion as string) ?? "1.0",
      verificationStatus:              "PENDING_REVIEW",
      isSuperseded:                    false,
      dedupTag:                        dedupTag as string,
      notes:                           notes ? `${notes as string}\n\n${refNote}` : refNote,
    },
  })

  return NextResponse.json({ reference: ref }, { status: 201 })
}
