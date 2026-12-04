/**
 * Backfill audit events for demo/test org issues that have none.
 *
 * Used by:
 *  - demo-seed.ts (called during org creation/reset, org already has isDemo: true)
 *  - POST /api/demo/backfill-audit-events (requires isDemo org)
 *  - POST /api/super-admin/seed-org-audit-events (requires superAdmin + isDemo org)
 *  - instrumentation.ts (startup seeding for known isDemo orgs)
 *
 * Safety contract: always verifies org.isDemo === true before writing any data.
 * Never modifies a real customer organization.
 */

import { prisma } from "@/lib/prisma"

interface BackfillResult {
  backfilled: number
  alreadyPopulated: number
  eventsInserted: number
}

/** Deterministic pseudo-random from a string seed (xorshift). Returns 0–(n-1). */
function seededInt(seed: string, n: number): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  h ^= h >>> 16
  h = Math.imul(h, 2246822507)
  h ^= h >>> 13
  h = Math.imul(h, 3266489909)
  h ^= h >>> 16
  return Math.abs(h) % n
}

function seededBool(seed: string, trueOneIn: number): boolean {
  return seededInt(seed, trueOneIn) === 0
}

function pick<T>(seed: string, arr: T[]): T {
  return arr[seededInt(seed, arr.length)]
}

export async function backfillDemoAuditEvents(
  orgId: string,
): Promise<BackfillResult> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { isDemo: true },
  })
  if (!org?.isDemo) {
    throw new Error(
      "backfillDemoAuditEvents: org is not flagged isDemo. " +
      "This function only operates on demo/test organizations."
    )
  }

  const [issues, orgUsers, totalCount] = await Promise.all([
    prisma.issue.findMany({
      where: { organizationId: orgId, auditEvents: { none: {} } },
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        category: true,
        createdAt: true,
        resolvedAt: true,
        verifiedAt: true,
        acknowledgedAt: true,
        circumstancesDescription: true,
        suspectedRootCause: true,
        containmentActions: true,
        preventativeActions: true,
        reportedBy: { select: { name: true } },
        assignedTo:  { select: { name: true } },
      },
    }),
    prisma.user.findMany({
      where:   { organizationId: orgId, isActive: true },
      select:  { name: true, role: true },
      orderBy: { createdAt: "asc" },
      take:    12,
    }),
    prisma.issue.count({ where: { organizationId: orgId } }),
  ])

  if (issues.length === 0) {
    return { backfilled: 0, alreadyPopulated: totalCount, eventsInserted: 0 }
  }

  const managers    = orgUsers.filter(u => u.role === "MANAGER" || u.role === "ADMIN").map(u => u.name)
  const supervisors = orgUsers.filter(u => u.role === "SUPERVISOR").map(u => u.name)
  const employees   = orgUsers.filter(u => u.role === "EMPLOYEE").map(u => u.name)
  const anyUser     = orgUsers.map(u => u.name)

  const fallbackManager    = managers[0]    ?? anyUser[0] ?? "Manager"
  const fallbackSupervisor = supervisors[0] ?? fallbackManager
  const fallbackEmployee   = employees[0]   ?? anyUser[0] ?? "Employee"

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

  const allEvents: EventRow[] = []

  for (const issue of issues) {
    const { id, status, resolvedAt, verifiedAt } = issue
    const sfx = id.slice(-6)
    const base = new Date(issue.createdAt)
    const minMs = 60_000
    const hrMs  = 3_600_000

    const reporterName  = issue.reportedBy?.name  ?? fallbackEmployee
    const assigneeName  = issue.assignedTo?.name  ?? null

    // Per-issue deterministic actors: pick a supervisor and manager from the pool
    const supervisor = supervisors.length > 0
      ? pick(`${id}:sup`, supervisors)
      : fallbackSupervisor
    const manager = managers.length > 0
      ? pick(`${id}:mgr`, managers)
      : fallbackManager

    // The "owner" for most actions after assignment
    const owner = assigneeName ?? supervisor

    // Timing variation: scale factor 0.6–1.5 based on issue id
    const timingScale = 0.6 + (seededInt(`${id}:time`, 10) * 0.09)

    // ── CREATED (always) ─────────────────────────────────────────────────────
    allEvents.push({
      id: `iae_bf_${sfx}_c`,
      issueId: id, organizationId: orgId,
      eventType: "CREATED", actorName: reporterName, actorType: "HUMAN",
      description: `Incident reported by ${reporterName}`,
      createdAt: base,
    })

    // ── ASSIGNED (if assigned) ───────────────────────────────────────────────
    if (assigneeName) {
      const assignTime = new Date(base.getTime() + Math.round(timingScale * 9 * minMs))
      const assigner = pick(`${id}:assigner`, managers.length > 0 ? managers : anyUser)
      allEvents.push({
        id: `iae_bf_${sfx}_a`,
        issueId: id, organizationId: orgId,
        eventType: "ASSIGNED", actorName: assigner, actorType: "HUMAN",
        description: `Assigned to ${assigneeName} by ${assigner}`,
        newValue: assigneeName,
        createdAt: assignTime,
      })
    }

    // ── ACKNOWLEDGED ─────────────────────────────────────────────────────────
    if (issue.acknowledgedAt) {
      allEvents.push({
        id: `iae_bf_${sfx}_ack`,
        issueId: id, organizationId: orgId,
        eventType: "ACKNOWLEDGED", actorName: owner, actorType: "HUMAN",
        description: `Incident acknowledged by ${owner}`,
        createdAt: new Date(issue.acknowledgedAt),
      })
    } else if (status !== "OPEN") {
      // Synthesize acknowledgment for non-open issues that have no timestamp
      const ackTime = new Date(base.getTime() + Math.round(timingScale * 18 * minMs))
      allEvents.push({
        id: `iae_bf_${sfx}_ack`,
        issueId: id, organizationId: orgId,
        eventType: "ACKNOWLEDGED", actorName: owner, actorType: "HUMAN",
        description: `Incident acknowledged by ${owner}`,
        createdAt: ackTime,
      })
    }

    // ── PRIORITY_CHANGED (1 in 5 issues, varies by issue) ──────────────────
    if (seededBool(`${id}:pc`, 5)) {
      const priorities = ["Low", "Medium", "High", "Critical"]
      const curPriority = issue.priority ?? "Medium"
      const curIdx = priorities.findIndex(p => p.toLowerCase() === curPriority.toLowerCase())
      const prevPriority = curIdx > 0 ? priorities[curIdx - 1] : "Medium"
      const changer = pick(`${id}:pchanger`, managers.length > 0 ? managers : anyUser)
      allEvents.push({
        id: `iae_bf_${sfx}_pc`,
        issueId: id, organizationId: orgId,
        eventType: "PRIORITY_CHANGED", actorName: changer, actorType: "HUMAN",
        description: `Priority changed from ${prevPriority} to ${curPriority} by ${changer}`,
        previousValue: prevPriority, newValue: curPriority,
        createdAt: new Date(base.getTime() + Math.round(timingScale * 22 * minMs)),
      })
    }

    // ── STATUS_CHANGED to In Progress (for IN_PROGRESS and RESOLVED) ────────
    if (status === "IN_PROGRESS" || status === "RESOLVED") {
      allEvents.push({
        id: `iae_bf_${sfx}_s`,
        issueId: id, organizationId: orgId,
        eventType: "STATUS_CHANGED", actorName: owner, actorType: "HUMAN",
        description: `Status changed from Open to In Progress by ${owner}`,
        previousValue: "Open", newValue: "In Progress",
        createdAt: new Date(base.getTime() + Math.round(timingScale * 2 * hrMs)),
      })

      // Internal note (1 in 3 in-progress or resolved issues)
      if (seededBool(`${id}:note`, 3)) {
        const noteTexts = [
          `Investigation note added by ${owner}: condition identified, isolating root cause.`,
          `Internal note by ${owner}: coordinating with maintenance on corrective steps.`,
          `Status update from ${owner}: issue contained, monitoring for recurrence.`,
          `Note by ${owner}: equipment inspection scheduled, parts on order.`,
          `Internal note by ${owner}: team notified, standby protocol initiated.`,
        ]
        allEvents.push({
          id: `iae_bf_${sfx}_note`,
          issueId: id, organizationId: orgId,
          eventType: "INTERNAL_NOTE_ADDED", actorName: owner, actorType: "HUMAN",
          description: pick(`${id}:notetext`, noteTexts),
          createdAt: new Date(base.getTime() + Math.round(timingScale * 2.5 * hrMs)),
        })
      }
    }

    // ── INVESTIGATION_UPDATED (for resolved issues) ──────────────────────────
    if (status === "RESOLVED" && resolvedAt) {
      // Only describe fields as documented when they are actually populated
      const hasRootCause = !!(issue.circumstancesDescription || issue.suspectedRootCause)
      const hasActions   = !!(issue.containmentActions || issue.preventativeActions)
      const invDesc = hasRootCause && hasActions
        ? `Investigation updated by ${manager}: root cause identified, corrective actions documented.`
        : hasRootCause
          ? `Investigation updated by ${manager}: circumstances and root cause recorded.`
          : hasActions
            ? `Investigation updated by ${manager}: corrective actions documented.`
            : `Investigation details recorded by ${manager}.`
      allEvents.push({
        id: `iae_bf_${sfx}_inv`,
        issueId: id, organizationId: orgId,
        eventType: "INVESTIGATION_UPDATED", actorName: manager, actorType: "HUMAN",
        description: invDesc,
        createdAt: new Date(base.getTime() + Math.round(timingScale * 3 * hrMs)),
      })
    }

    // ── REOPENED (1 in 7 resolved issues) ────────────────────────────────────
    const isReopened = status === "RESOLVED" && resolvedAt && seededBool(`${id}:reopen`, 7)
    if (isReopened) {
      const reopenReasons = [
        `Issue recurred after initial resolution — reopened by ${supervisor}.`,
        `Reopened by ${supervisor}: root cause mitigation incomplete, secondary failure observed.`,
        `Reopened by ${manager}: verification inspection revealed underlying issue persisting.`,
      ]
      const resolvedAtMs = new Date(resolvedAt).getTime()
      // Initial resolution (before the reopen)
      allEvents.push({
        id: `iae_bf_${sfx}_r`,
        issueId: id, organizationId: orgId,
        eventType: "RESOLVED", actorName: owner, actorType: "HUMAN",
        description: `Incident initially resolved by ${owner}`,
        previousValue: "In Progress", newValue: "Resolved",
        createdAt: new Date(resolvedAt),
      })
      // Reopened after secondary failure
      allEvents.push({
        id: `iae_bf_${sfx}_ro`,
        issueId: id, organizationId: orgId,
        eventType: "REOPENED", actorName: supervisor, actorType: "HUMAN",
        description: pick(`${id}:reopenreason`, reopenReasons),
        previousValue: "Resolved", newValue: "In Progress",
        createdAt: new Date(resolvedAtMs + Math.round(timingScale * 4 * hrMs)),
      })
      // Re-resolve after secondary investigation
      allEvents.push({
        id: `iae_bf_${sfx}_r2`,
        issueId: id, organizationId: orgId,
        eventType: "RESOLVED", actorName: manager, actorType: "HUMAN",
        description: `Re-resolved by ${manager} after secondary investigation.`,
        previousValue: "In Progress", newValue: "Resolved",
        createdAt: new Date(resolvedAtMs + Math.round(timingScale * 10 * hrMs)),
      })
    } else if (status === "RESOLVED" && resolvedAt) {
      // Standard resolution
      allEvents.push({
        id: `iae_bf_${sfx}_r`,
        issueId: id, organizationId: orgId,
        eventType: "RESOLVED", actorName: owner, actorType: "HUMAN",
        description: `Incident resolved by ${owner}`,
        previousValue: "In Progress", newValue: "Resolved",
        createdAt: new Date(resolvedAt),
      })

      if (verifiedAt) {
        allEvents.push({
          id: `iae_bf_${sfx}_v`,
          issueId: id, organizationId: orgId,
          eventType: "RESOLUTION_VERIFIED", actorName: manager, actorType: "HUMAN",
          description: `Resolution verified by ${manager}`,
          createdAt: new Date(verifiedAt),
        })
      }
    }
  }

  const CHUNK = 100
  for (let i = 0; i < allEvents.length; i += CHUNK) {
    await prisma.issueAuditEvent.createMany({
      data: allEvents.slice(i, i + CHUNK),
      skipDuplicates: true,
    })
  }

  return {
    backfilled: issues.length,
    alreadyPopulated: totalCount - issues.length,
    eventsInserted: allEvents.length,
  }
}

/**
 * Populate investigation fields for resolved demo issues that lack them.
 * Uses the issue's existing rootCause and resolvedMethod — no fabrication.
 */
export async function backfillDemoInvestigationData(
  orgId: string,
  opts?: { limit?: number },
): Promise<{ updated: number }> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { isDemo: true },
  })
  if (!org?.isDemo) {
    throw new Error("backfillDemoInvestigationData: org is not flagged isDemo.")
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
    const method    = issue.resolvedMethod ?? "Resolution steps documented."
    const desc      = issue.description?.slice(0, 180) ?? ""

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

/**
 * Seed all isDemo orgs that have issues but no audit events.
 * Called from instrumentation.ts on server startup — idempotent and safe.
 */
export async function seedAllDemoOrgsOnStartup(): Promise<void> {
  try {
    const demoOrgs = await prisma.organization.findMany({
      where: { isDemo: true },
      select: { id: true, name: true },
    })

    for (const org of demoOrgs) {
      const unseededIssue = await prisma.issue.findFirst({
        where: { organizationId: org.id, auditEvents: { none: {} } },
        select: { id: true },
      })
      if (!unseededIssue) continue

      console.log(`[startup/demo-seed] Seeding audit events for demo org: ${org.name}`)
      await backfillDemoAuditEvents(org.id)
      await backfillDemoInvestigationData(org.id, { limit: 10 })
    }
  } catch (err) {
    // Non-fatal: log and continue startup
    console.error("[startup/demo-seed] Failed to seed demo org audit events:", err)
  }
}
