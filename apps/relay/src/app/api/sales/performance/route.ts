import "server-only"
export const dynamic = "force-dynamic"

import { NextRequest, NextResponse } from "next/server"
import { getSalesSession } from "@/lib/sales-auth"
import { prisma } from "@/lib/prisma"
import { subDays, startOfDay, endOfDay } from "date-fns"

// GET /api/sales/performance?days=30&repId=xxx&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
//
// Returns performance metrics for the specified period.
// Managers/SA can filter to a specific rep or see all reps combined.
// Reps always see only their own metrics.

export async function GET(req: NextRequest) {
  const info = await getSalesSession()
  if (!info) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const daysParam      = searchParams.get("days")
  const repIdParam     = searchParams.get("repId")  // manager-only
  const startDateParam = searchParams.get("startDate")
  const endDateParam   = searchParams.get("endDate")

  // Resolve date range
  let rangeStart: Date
  let rangeEnd: Date
  if (startDateParam && endDateParam) {
    rangeStart = startOfDay(new Date(startDateParam))
    rangeEnd   = endOfDay(new Date(endDateParam))
  } else {
    const days = Math.min(Math.max(parseInt(daysParam ?? "30", 10), 1), 365)
    rangeEnd   = endOfDay(new Date())
    rangeStart = startOfDay(subDays(new Date(), days - 1))
  }

  const isManagerView = info.isManager || info.isSuperAdmin

  // Determine which rep(s) to query
  const repId: string | null = isManagerView
    ? (repIdParam ?? null)  // null = all reps
    : info.salesUserId

  // ── Fetch all active non-demo sales users (for manager "all reps" view) ─────
  const allReps = await prisma.salesUser.findMany({
    where: {
      isActive: true,
      isDemo:   false,
      ...(repId ? { id: repId } : {}),
    },
    select: { id: true, name: true, role: true },
    orderBy: { name: "asc" },
  })

  if (!isManagerView && allReps.length > 0 && !allReps.find(r => r.id === info.salesUserId)) {
    // Rep not found or inactive
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const repIds = allReps.map(r => r.id)
  const repFilter = repId ? { salesUserId: repId } : { salesUserId: { in: repIds } }

  // ── SalesDailyActivity aggregate ─────────────────────────────────────────────
  const dailyAgg = await prisma.salesDailyActivity.groupBy({
    by: ["salesUserId"],
    where: {
      ...repFilter,
      date: { gte: rangeStart, lte: rangeEnd },
    },
    _sum: {
      emailsSent:           true,
      followUpsWorked:      true,
      prospectsContacted:   true,
      prospectsAdded:       true,
      opportunitiesUpdated: true,
      tasksCompleted:       true,
      demosLogged:          true,
      timeInAppMinutes:     true,
    },
  })

  // ── Supplementary counts ──────────────────────────────────────────────────
  const prospectFilter = repId
    ? { assignedToId: repId }
    : { assignedToId: { in: repIds } }

  const opportunityFilter = repId
    ? { assignedToId: repId }
    : { assignedToId: { in: repIds } }

  const taskFilter = repId
    ? { assignedToId: repId }
    : { assignedToId: { in: repIds } }

  const [
    companiesResearched,
    opportunitiesCreatedRows,
    opportunitiesWonRows,
    overdueFollowUps,
    crmEmailsByRep,
    phoneActivities,
    demoCallsScheduled,
    demoCallsCompleted,
  ] = await Promise.all([
    // Companies with research updated in range
    prisma.prospect.count({
      where: {
        ...prospectFilter,
        dateResearched: { gte: rangeStart, lte: rangeEnd },
      },
    }),
    // Opportunities created in range, grouped by rep
    prisma.crmOpportunity.groupBy({
      by: ["assignedToId"],
      where: {
        ...opportunityFilter,
        createdAt: { gte: rangeStart, lte: rangeEnd },
      },
      _count: { id: true },
    }),
    // Opportunities won in range, grouped by rep
    prisma.crmOpportunity.groupBy({
      by: ["assignedToId"],
      where: {
        ...opportunityFilter,
        wonAt: { gte: rangeStart, lte: rangeEnd },
        stage: "Won",
      },
      _count: { id: true },
    }),
    // Overdue follow-ups (open tasks past due)
    prisma.crmTask.count({
      where: {
        ...taskFilter,
        completedAt: null,
        dueAt:       { lt: new Date() },
      },
    }),
    // Emails sent in range, grouped by rep (use sentBySalesUserId)
    prisma.crmEmail.groupBy({
      by: ["sentBySalesUserId"],
      where: {
        sentBySalesUserId: repId ? repId : { in: repIds },
        direction:         "sent",
        sentAt:            { gte: rangeStart, lte: rangeEnd },
      },
      _count: { id: true },
    }),
    // Phone/call activities in range, grouped by rep
    prisma.salesCrmActivity.groupBy({
      by: ["salesUserId"],
      where: {
        salesUserId: repId ? repId : { in: repIds },
        activityType: { in: ["CALL_ATTEMPTED", "CALL_CONNECTED", "CALL_VOICEMAIL"] },
        occurredAt:   { gte: rangeStart, lte: rangeEnd },
      },
      _count: { id: true },
    }),
    // Demo calls scheduled (createdAt in range) — from both DemoCall and demosLogged
    prisma.demoCall.groupBy({
      by: ["assignedToId"],
      where: {
        assignedToId: repId ? repId : { in: repIds },
        createdAt:    { gte: rangeStart, lte: rangeEnd },
      },
      _count: { id: true },
    }),
    // Demo calls completed in range (outcome set, not Scheduled/No-show)
    prisma.demoCall.groupBy({
      by: ["assignedToId"],
      where: {
        assignedToId: repId ? repId : { in: repIds },
        callStatus:   { in: ["Completed", "Won", "Lost", "Follow-Up"] },
        updatedAt:    { gte: rangeStart, lte: rangeEnd },
      },
      _count: { id: true },
    }),
  ])

  // ── Build per-rep stats ───────────────────────────────────────────────────
  type RepStats = {
    repId:                 string
    name:                  string
    role:                  string
    emailsSent:            number
    followUpsWorked:       number
    prospectsContacted:    number
    prospectsAdded:        number
    opportunitiesUpdated:  number
    tasksCompleted:        number
    demosLogged:           number
    timeInAppMinutes:      number
    companiesResearched:   number
    opportunitiesCreated:  number
    customersAcquired:     number
    overdueFollowUps:      number
    phoneActivities:       number
    crmEmailsSent:         number
    demoCallsScheduled:    number
    demoCallsCompleted:    number
  }

  const stats: RepStats[] = allReps.map(rep => {
    const daily   = dailyAgg.find(r => r.salesUserId === rep.id)
    const oppsCr  = opportunitiesCreatedRows.find(r => r.assignedToId === rep.id)
    const oppsWon = opportunitiesWonRows.find(r => r.assignedToId === rep.id)
    const emails  = crmEmailsByRep.find(r => r.sentBySalesUserId === rep.id)
    const phones  = phoneActivities.find(r => r.salesUserId === rep.id)
    const demSch  = demoCallsScheduled.find(r => r.assignedToId === rep.id)
    const demCmp  = demoCallsCompleted.find(r => r.assignedToId === rep.id)

    return {
      repId:                 rep.id,
      name:                  rep.name,
      role:                  rep.role,
      emailsSent:            daily?._sum.emailsSent           ?? 0,
      followUpsWorked:       daily?._sum.followUpsWorked      ?? 0,
      prospectsContacted:    daily?._sum.prospectsContacted   ?? 0,
      prospectsAdded:        daily?._sum.prospectsAdded       ?? 0,
      opportunitiesUpdated:  daily?._sum.opportunitiesUpdated ?? 0,
      tasksCompleted:        daily?._sum.tasksCompleted       ?? 0,
      demosLogged:           daily?._sum.demosLogged          ?? 0,
      timeInAppMinutes:      daily?._sum.timeInAppMinutes     ?? 0,
      companiesResearched:   0,  // filled below per-rep
      opportunitiesCreated:  oppsCr?._count.id  ?? 0,
      customersAcquired:     oppsWon?._count.id ?? 0,
      overdueFollowUps:      0,  // aggregate below
      phoneActivities:       phones?._count.id  ?? 0,
      crmEmailsSent:         emails?._count.id  ?? 0,
      demoCallsScheduled:    demSch?._count.id  ?? 0,
      demoCallsCompleted:    demCmp?._count.id  ?? 0,
    }
  })

  // Per-rep supplemental counts (research, overdue) — grouped queries above are aggregates
  // so we query them individually if repId is set, otherwise use totals for the team
  if (repId) {
    const resCount = await prisma.prospect.count({
      where: {
        assignedToId:   repId,
        dateResearched: { gte: rangeStart, lte: rangeEnd },
      },
    })
    const overdueCount = await prisma.crmTask.count({
      where: { assignedToId: repId, completedAt: null, dueAt: { lt: new Date() } },
    })
    if (stats[0]) {
      stats[0].companiesResearched = resCount
      stats[0].overdueFollowUps    = overdueCount
    }
  } else {
    // For the team view, companiesResearched and overdueFollowUps are totals
    // already computed; distribute across stats for display (team total on combined row)
    // We'll add them to a combined total
  }

  // ── Totals row ────────────────────────────────────────────────────────────
  const totals: Omit<RepStats, "repId" | "name" | "role"> = {
    emailsSent:           stats.reduce((s, r) => s + r.emailsSent,           0),
    followUpsWorked:      stats.reduce((s, r) => s + r.followUpsWorked,      0),
    prospectsContacted:   stats.reduce((s, r) => s + r.prospectsContacted,   0),
    prospectsAdded:       stats.reduce((s, r) => s + r.prospectsAdded,       0),
    opportunitiesUpdated: stats.reduce((s, r) => s + r.opportunitiesUpdated, 0),
    tasksCompleted:       stats.reduce((s, r) => s + r.tasksCompleted,       0),
    demosLogged:          stats.reduce((s, r) => s + r.demosLogged,          0),
    timeInAppMinutes:     stats.reduce((s, r) => s + r.timeInAppMinutes,     0),
    companiesResearched,
    opportunitiesCreated: stats.reduce((s, r) => s + r.opportunitiesCreated,  0),
    customersAcquired:    stats.reduce((s, r) => s + r.customersAcquired,     0),
    overdueFollowUps,
    phoneActivities:      stats.reduce((s, r) => s + r.phoneActivities,       0),
    crmEmailsSent:        stats.reduce((s, r) => s + r.crmEmailsSent,         0),
    demoCallsScheduled:   stats.reduce((s, r) => s + r.demoCallsScheduled,    0),
    demoCallsCompleted:   stats.reduce((s, r) => s + r.demoCallsCompleted,    0),
  }

  return NextResponse.json({
    reps:    allReps.map(r => ({ id: r.id, name: r.name, role: r.role })),
    stats,
    totals,
    range: {
      start: rangeStart.toISOString(),
      end:   rangeEnd.toISOString(),
    },
  })
}
