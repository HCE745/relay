/**
 * Regulatory Reference Library service — Phase IV.
 *
 * Loads, queries, and maintains the verified regulatory reference library.
 * References are pre-seeded in migration 0090 and can be updated by super admins.
 *
 * Security constraints:
 * - Only verified (verificationStatus="VERIFIED") references are used by the AI analyzer.
 * - AI output is validated against the library before being persisted.
 * - Superseded references are never surfaced as active library entries.
 * - Do not populate the library using AI-generated citations.
 */

import { prisma } from "@/lib/prisma"

export interface RegulatoryReferenceRecord {
  id:                              string
  country:                         string
  jurisdiction:                    string
  jurisdictionType:                string
  regulatoryAuthority:             string
  industryApplicability:           string
  standardIdentifier:              string
  officialTitle:                   string
  requirementSummary:              string
  applicabilityConditions:         string
  relevantOperationalCircumstances: string
  officialSourceUrl:               string
  secondarySourceUrl:              string | null
  relatedDomains:                  string
  effectiveDate:                   Date | null
  lastVerifiedAt:                  Date
  referenceVersion:                string
  verificationStatus:              string
  isSuperseded:                    boolean
  supersededById:                  string | null
  dedupTag:                        string
  notes:                           string | null
  createdAt:                       Date
  updatedAt:                       Date
}

/** Load all active (non-superseded, verified) references for use by the AI analyzer. */
export async function loadActiveReferences(
  jurisdiction = "FEDERAL",
  industryApplicability = "GENERAL_INDUSTRY",
): Promise<RegulatoryReferenceRecord[]> {
  return prisma.regulatoryReference.findMany({
    where: {
      isSuperseded: false,
      verificationStatus: "VERIFIED",
      OR: [
        { jurisdiction, industryApplicability },
        { jurisdiction, industryApplicability: "ALL_INDUSTRIES" },
        { jurisdiction: "FEDERAL", industryApplicability },
        { jurisdiction: "FEDERAL", industryApplicability: "ALL_INDUSTRIES" },
      ],
    },
    orderBy: [{ jurisdiction: "asc" }, { standardIdentifier: "asc" }],
  }) as unknown as RegulatoryReferenceRecord[]
}

/** Look up a single reference by ID — used to validate AI output. */
export async function getReferenceById(id: string): Promise<RegulatoryReferenceRecord | null> {
  return prisma.regulatoryReference.findUnique({
    where: { id },
  }) as unknown as Promise<RegulatoryReferenceRecord | null>
}

/** Build a compact summary of a reference for inclusion in an AI prompt. */
export function formatReferenceForPrompt(ref: RegulatoryReferenceRecord): string {
  return [
    `ID: ${ref.id}`,
    `Standard: ${ref.standardIdentifier}`,
    `Title: ${ref.officialTitle}`,
    `Authority: ${ref.regulatoryAuthority} | Jurisdiction: ${ref.jurisdiction} | Applicability: ${ref.industryApplicability}`,
    `Summary: ${ref.requirementSummary}`,
    `Applies when: ${ref.applicabilityConditions}`,
    `Operational signals: ${ref.relevantOperationalCircumstances}`,
  ].join("\n")
}

/** Validate that all referenceIds in AI output exist in the library.
 *  Returns the set of valid IDs (invalid ones are silently dropped). */
export async function validateReferenceIds(candidateIds: string[]): Promise<Set<string>> {
  if (candidateIds.length === 0) return new Set()
  const found = await prisma.regulatoryReference.findMany({
    where: {
      id: { in: candidateIds },
      isSuperseded: false,
      verificationStatus: "VERIFIED",
    },
    select: { id: true },
  })
  return new Set(found.map(r => r.id))
}

/** List all references for the admin UI (paginated). */
export async function listReferences(opts: {
  jurisdiction?: string
  verificationStatus?: string
  includeSuperseded?: boolean
  page?: number
  limit?: number
} = {}): Promise<{ references: RegulatoryReferenceRecord[]; total: number }> {
  const { jurisdiction, verificationStatus, includeSuperseded = false, page = 1, limit = 50 } = opts
  const where = {
    ...(jurisdiction         && { jurisdiction }),
    ...(verificationStatus   && { verificationStatus }),
    ...(!includeSuperseded   && { isSuperseded: false }),
  }
  const [references, total] = await Promise.all([
    prisma.regulatoryReference.findMany({
      where,
      orderBy: [{ jurisdiction: "asc" }, { standardIdentifier: "asc" }],
      skip:  (page - 1) * limit,
      take:  limit,
    }),
    prisma.regulatoryReference.count({ where }),
  ])
  return { references: references as unknown as RegulatoryReferenceRecord[], total }
}
