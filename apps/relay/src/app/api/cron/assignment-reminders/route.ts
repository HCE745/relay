// Cron: assignment-reminders
//
// Runs periodically (recommended: every 30–60 minutes via Vercel cron).
// Idempotent: stamps overdueReminderSentAt / escalatedAt to prevent duplicates.
//
// Two actions:
//   1. Overdue reminder — notify assignee + assigner when due date passes
//   2. Escalation — notify supervisor/admin when assignment is long overdue

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { sendPushNotification } from "@/lib/push-notifications"

export const dynamic = "force-dynamic"

const OVERDUE_REMINDER_HOURS = 1   // remind 1 hour after due date
const ESCALATION_HOURS       = 24  // escalate 24 hours after due date

export async function POST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const now = new Date()
  const reminderCutoff   = new Date(now.getTime() - OVERDUE_REMINDER_HOURS * 60 * 60 * 1000)
  const escalationCutoff = new Date(now.getTime() - ESCALATION_HOURS      * 60 * 60 * 1000)

  let reminded = 0, escalated = 0

  // ── Overdue reminders ──────────────────────────────────────────────────────
  const overdueForReminder = await prisma.assignment.findMany({
    where: {
      status:               { notIn: ["completed", "cancelled"] },
      dueDate:              { lte: reminderCutoff },
      overdueReminderSentAt: null,
    },
    include: {
      assignee:   { select: { id: true, name: true } },
      assignedBy: { select: { id: true, name: true } },
    },
    take: 100,
  })

  for (const a of overdueForReminder) {
    await prisma.assignment.update({
      where: { id: a.id },
      data:  { overdueReminderSentAt: now },
    })

    const title   = "Assignment Overdue"
    const message = `Your assignment "${a.title}" is overdue`

    await prisma.notification.createMany({
      data: [
        {
          userId:         a.assigneeId,
          organizationId: a.orgId,
          type:           "ASSIGNMENT_OVERDUE",
          title,
          message,
        },
        ...(a.assignedById !== a.assigneeId ? [{
          userId:         a.assignedById,
          organizationId: a.orgId,
          type:           "ASSIGNMENT_OVERDUE",
          title:          "Assignment Overdue (Assigned by You)",
          message:        `Assignment "${a.title}" assigned to ${a.assignee?.name} is overdue`,
        }] : []),
      ],
      skipDuplicates: true,
    })

    sendPushNotification(a.assigneeId, title, message, {
      type:         "ASSIGNMENT_OVERDUE",
      assignmentId: a.id,
    }).catch(() => {})

    reminded++
  }

  // ── Escalation ─────────────────────────────────────────────────────────────
  const overdueForEscalation = await prisma.assignment.findMany({
    where: {
      status:      { notIn: ["completed", "cancelled"] },
      dueDate:     { lte: escalationCutoff },
      escalatedAt: null,
      priority:    { in: ["high", "critical"] as never[] },
    },
    include: {
      assignee: { select: { id: true, name: true } },
    },
    take: 50,
  })

  for (const a of overdueForEscalation) {
    // Find supervisors / admins in the org
    const supervisors = await prisma.user.findMany({
      where: {
        organizationId: a.orgId,
        isActive:       true,
        role:           { in: ["ADMIN", "MANAGER", "SUPERVISOR"] },
        id:             { not: a.assigneeId },
      },
      select: { id: true },
      take: 5,
    })

    if (!supervisors.length) continue

    await prisma.assignment.update({
      where: { id: a.id },
      data:  { escalatedAt: now },
    })

    await prisma.notification.createMany({
      data: supervisors.map(u => ({
        userId:         u.id,
        organizationId: a.orgId,
        type:           "ASSIGNMENT_ESCALATED",
        title:          `[ESCALATION] ${a.priority?.toUpperCase()} assignment overdue`,
        message:        `"${a.title}" assigned to ${a.assignee?.name} has been overdue for over ${ESCALATION_HOURS} hours`,
      })),
      skipDuplicates: true,
    })

    for (const u of supervisors) {
      sendPushNotification(u.id, "[ESCALATION] Overdue Assignment", `"${a.title}" is overdue`, {
        type:         "ASSIGNMENT_ESCALATED",
        assignmentId: a.id,
      }).catch(() => {})
    }

    escalated++
  }

  // ── Recurrence: spawn due assignments ─────────────────────────────────────
  let spawned = 0
  const dueRecurrences = await prisma.assignmentRecurrence.findMany({
    where: {
      isActive:  true,
      nextRunAt: { lte: now },
    },
    take: 50,
  })

  for (const rec of dueRecurrences) {
    // Create the assignment
    const a = await prisma.assignment.create({
      data: {
        orgId:        rec.orgId,
        title:        rec.title,
        description:  rec.description,
        priority:     rec.priority,
        assigneeId:   rec.assigneeId,
        assignedById: rec.createdById,
        recurrenceId: rec.id,
        dueDate:      rec.dueDateOffsetDays > 0
          ? new Date(now.getTime() + rec.dueDateOffsetDays * 24 * 60 * 60 * 1000)
          : undefined,
      },
    })

    await prisma.assignmentStatusHistory.create({
      data: {
        assignmentId: a.id,
        toStatus:     "pending",
        changedById:  rec.createdById,
        note:         "Created by recurring schedule",
      },
    })

    // Notify assignee
    await prisma.notification.create({
      data: {
        userId:         rec.assigneeId,
        organizationId: rec.orgId,
        type:           "ASSIGNMENT_CREATED",
        title:          "New Recurring Assignment",
        message:        `Recurring task: ${rec.title}`,
      },
    })

    sendPushNotification(rec.assigneeId, "New Recurring Assignment", rec.title, {
      type:         "ASSIGNMENT_CREATED",
      assignmentId: a.id,
    }).catch(() => {})

    // Advance nextRunAt
    const nextRunAt = computeNextRun(rec)
    await prisma.assignmentRecurrence.update({
      where: { id: rec.id },
      data:  {
        nextRunAt,
        isActive: !rec.endsAt || nextRunAt <= rec.endsAt,
      },
    })

    spawned++
  }

  return NextResponse.json({ ok: true, reminded, escalated, spawned })
}

function computeNextRun(rec: { frequency: string; intervalDays: number; nextRunAt: Date; daysOfWeek: number[]; dayOfMonth: number | null }): Date {
  const base = new Date(rec.nextRunAt)

  if (rec.frequency === "daily") {
    return new Date(base.getTime() + rec.intervalDays * 24 * 60 * 60 * 1000)
  }

  if (rec.frequency === "weekly") {
    // Advance by 7 * intervalDays days (or until next matching day-of-week)
    const next = new Date(base.getTime() + 7 * 24 * 60 * 60 * 1000)
    if (!rec.daysOfWeek.length) return next
    // Find the next day-of-week that matches
    for (let i = 1; i <= 7; i++) {
      const candidate = new Date(base.getTime() + i * 24 * 60 * 60 * 1000)
      if (rec.daysOfWeek.includes(candidate.getDay())) return candidate
    }
    return next
  }

  if (rec.frequency === "monthly") {
    const next = new Date(base)
    next.setMonth(next.getMonth() + 1)
    if (rec.dayOfMonth) next.setDate(rec.dayOfMonth)
    return next
  }

  // custom: use intervalDays
  return new Date(base.getTime() + rec.intervalDays * 24 * 60 * 60 * 1000)
}
