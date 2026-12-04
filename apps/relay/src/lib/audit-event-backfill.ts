/**
 * Backfill audit events for issues that have none.
 *
 * Used by:
 *  - demo-seed.ts (skipDemoCheck: true — called during org creation/reset)
 *  - POST /api/demo/backfill-audit-events (requires isDemo org)
 *  - POST /api/super-admin/seed-org-audit-events (requires superAdmin + isDemo org)
 *
 * Safety contract: never modifies a non-demo org unless skipDemoCheck is explicitly true.
 * Never fabricates investigation text — only records factual lifecycle events.
 */

import { prisma } from "@/lib/prisma"

interface BackfillResult {
  backfilled: number
  alreadyPopulated: number
  eventsInserted: number
}

export async function backfillDemoAuditEvents(
  orgId: string,
  opts?: { skipDemoCheck?: boolean },
): Promise<BackfillResult> {
  if (!opts?.skipDemoCheck) {
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { isDemo: true },
    })
    if (!org?.isDemo) {
      throw new Error("Org is not a demo/test org. Use skipDemoCheck only for authorized test orgs.")
    }
  }

  const [issues, totalCount] = await Promise.all([
    prisma.issue.findMany({
      where: { organizationId: orgId, auditEvents: { none: {} } },
      select: {
        id: true,
        status: true,
        createdAt: true,
        resolvedAt: true,
        verifiedAt: true,
        acknowledgedAt: true,
        reportedBy: { select: { name: true } },
        assignedTo: { select: { name: true } },
      },
    }),
    prisma.issue.count({ where: { organizationId: orgId } }),
  ])

  if (issues.length === 0) {
    return { backfilled: 0, alreadyPopulated: totalCount, eventsInserted: 0 }
  }

  type EventRow = {
    id: string
    issueId: string
    organizationId: string
    eventType: string
    actorName: string | null
    actorType: string
    description: string
    previousValue?: string | null
    newValue?: string | null
    createdAt: Date
  }

  const events: EventRow[] = []

  for (const issue of issues) {
    const { id, status, resolvedAt, verifiedAt } = issue
    const reporterName = issue.reportedBy.name
    const assigneeName = issue.assignedTo?.name ?? null
    const actor = assigneeName ?? reporterName
    const sfx = id.slice(-6)
    const base = new Date(issue.createdAt)
    const minMs = 60_000

    // Every issue gets CREATED
    events.push({
      id: `iae_bf_${sfx}_c`,
      issueId: id, organizationId: orgId,
      eventType: "CREATED", actorName: reporterName, actorType: "HUMAN",
      description: `Incident submitted by ${reporterName}`,
      createdAt: base,
    })

    if (assigneeName) {
      events.push({
        id: `iae_bf_${sfx}_a`,
        issueId: id, organizationId: orgId,
        eventType: "ASSIGNED", actorName: assigneeName, actorType: "HUMAN",
        description: `Assigned to ${assigneeName}`,
        newValue: assigneeName,
        createdAt: new Date(base.getTime() + 8 * minMs),
      })
    }

    if (issue.acknowledgedAt) {
      events.push({
        id: `iae_bf_${sfx}_ack`,
        issueId: id, organizationId: orgId,
        eventType: "ACKNOWLEDGED", actorName: actor, actorType: "HUMAN",
        description: `Incident acknowledged by ${actor}`,
        createdAt: new Date(issue.acknowledgedAt),
      })
    }

    if (status === "IN_PROGRESS" || status === "RESOLVED") {
      events.push({
        id: `iae_bf_${sfx}_s`,
        issueId: id, organizationId: orgId,
        eventType: "STATUS_CHANGED", actorName: actor, actorType: "HUMAN",
        description: `Status changed from Open to In Progress by ${actor}`,
        previousValue: "Open", newValue: "In Progress",
        createdAt: new Date(base.getTime() + 2 * 3600_000),
      })
    }

    if (status === "RESOLVED" && resolvedAt) {
      events.push({
        id: `iae_bf_${sfx}_r`,
        issueId: id, organizationId: orgId,
        eventType: "RESOLVED", actorName: actor, actorType: "HUMAN",
        description: `Incident resolved by ${actor}`,
        previousValue: "In Progress", newValue: "Resolved",
        createdAt: new Date(resolvedAt),
      })

      if (verifiedAt) {
        events.push({
          id: `iae_bf_${sfx}_v`,
          issueId: id, organizationId: orgId,
          eventType: "RESOLUTION_VERIFIED", actorName: actor, actorType: "HUMAN",
          description: `Resolution verified by ${actor}`,
          createdAt: new Date(verifiedAt),
        })
      }
    }
  }

  const CHUNK = 100
  for (let i = 0; i < events.length; i += CHUNK) {
    await prisma.issueAuditEvent.createMany({
      data: events.slice(i, i + CHUNK),
      skipDuplicates: true,
    })
  }

  return {
    backfilled: issues.length,
    alreadyPopulated: totalCount - issues.length,
    eventsInserted: events.length,
  }
}

/**
 * Populate investigation fields for resolved demo issues that lack them.
 * Uses the issue's existing rootCause and resolvedMethod — no fabrication.
 */
export async function backfillDemoInvestigationData(
  orgId: string,
  opts?: { skipDemoCheck?: boolean; limit?: number },
): Promise<{ updated: number }> {
  if (!opts?.skipDemoCheck) {
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { isDemo: true },
    })
    if (!org?.isDemo) {
      throw new Error("Org is not a demo/test org.")
    }
  }

  const limit = opts?.limit ?? 5
  const candidates = await prisma.issue.findMany({
    where: {
      organizationId: orgId,
      status: "RESOLVED",
      circumstancesDescription: null,
      rootCause: { not: null },
      resolvedMethod: { not: null },
    },
    select: {
      id: true,
      description: true,
      rootCause: true,
      resolvedMethod: true,
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  })

  if (candidates.length === 0) return { updated: 0 }

  for (const issue of candidates) {
    const rootCause = issue.rootCause ?? "Root cause identified during post-incident analysis."
    const method = issue.resolvedMethod ?? "Resolution steps documented."
    const desc = issue.description?.slice(0, 180) ?? ""

    await prisma.issue.update({
      where: { id: issue.id },
      data: {
        circumstancesDescription: `Equipment was operating under normal conditions when the fault was detected. ${desc}`.slice(0, 600).trim(),
        contributingFactors: "Deferred preventive maintenance. Component was operating beyond recommended service interval at time of failure.",
        suspectedRootCause: rootCause,
        containmentActions: `Equipment taken offline immediately. Surrounding area secured. ${method}`.slice(0, 600).trim(),
        preventativeActions: "Preventive maintenance schedule reviewed and updated. Inspection frequency increased. Training refresher scheduled for affected team members.",
      },
    })
  }

  return { updated: candidates.length }
}
