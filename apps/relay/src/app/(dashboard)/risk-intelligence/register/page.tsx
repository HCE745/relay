import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { RiskRegisterClient } from "./risk-register-client"

export const dynamic = "force-dynamic"

export default async function RiskRegisterPage({ searchParams }: { searchParams: { status?: string; severity?: string; domain?: string } }) {
  const session = await getSession()
  if (!session) redirect("/login")

  const statusFilter   = searchParams.status
  const severityFilter = searchParams.severity
  const domainFilter   = searchParams.domain

  const includeStatuses = statusFilter
    ? [statusFilter]
    : ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION", "STALE"]

  const findings = await prisma.riskFinding.findMany({
    where: {
      organizationId: session.organizationId,
      status:         { in: includeStatuses },
      ...(severityFilter ? { severity: severityFilter } : {}),
      ...(domainFilter   ? { domain: domainFilter } : {}),
    },
    orderBy: [{ severity: "desc" }, { status: "asc" }, { lastReaffirmedAt: "desc" }],
    include: { _count: { select: { evidence: true, actions: true } } },
    take: 500,
  })

  return (
    <RiskRegisterClient
      findings={findings.map(f => ({
        id:               f.id,
        domain:           f.domain,
        subdomain:        f.subdomain,
        title:            f.title,
        description:      f.description,
        severity:         f.severity,
        status:           f.status,
        dataSufficient:   f.dataSufficient,
        dataPointCount:   f.dataPointCount,
        regulatoryRef:    f.regulatoryRef,
        firstDetectedAt:  f.firstDetectedAt.toISOString(),
        lastReaffirmedAt: f.lastReaffirmedAt.toISOString(),
        staleSince:       f.staleSince?.toISOString() ?? null,
        evidenceCount:    f._count.evidence,
        actionCount:      f._count.actions,
      }))}
      orgId={session.organizationId}
    />
  )
}
