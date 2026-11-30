// Unified Operational Inbox — aggregates everything an employee or supervisor
// needs to act on: assignments, issues, assistance requests, and unread notifications.
//
// Returns lightweight item cards; clients link through to individual detail pages.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

type InboxItemType =
  | "assignment"
  | "issue"
  | "assistance_request"
  | "needs_approval"
  | "overdue_assignment"

interface InboxItem {
  id:          string
  type:        InboxItemType
  title:       string
  subtitle?:   string
  priority:    "low" | "medium" | "high" | "critical" | "urgent"
  status:      string
  dueAt?:      Date | null
  createdAt:   Date
  href:        string
  isOverdue:   boolean
  isAcknowledged: boolean
  meta?: Record<string, unknown>
}

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const filter = searchParams.get("filter") ?? "all" // all | mine | approvals | overdue

  const now   = new Date()
  const items: InboxItem[] = []
  const isManager = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)

  // ── 1. My active assignments ───────────────────────────────────────────────
  if (filter === "all" || filter === "mine") {
    const myAssignments = await prisma.assignment.findMany({
      where: {
        orgId:     session.organizationId,
        assigneeId: session.userId,
        status:    { notIn: ["completed", "cancelled"] },
      },
      include: {
        assignedBy:  { select: { name: true } },
        linkedIssue: { select: { title: true } },
        _count:      { select: { subtasks: true } },
        subtasks:    { select: { completedAt: true } },
      },
      orderBy: [{ priority: "desc" }, { dueDate: "asc" }],
      take: 50,
    })

    for (const a of myAssignments) {
      const isOverdue = !!(a.dueDate && a.dueDate < now)
      const subtaskDone  = a.subtasks.filter(s => s.completedAt).length
      const subtaskTotal = a.subtasks.length
      items.push({
        id:            a.id,
        type:          isOverdue ? "overdue_assignment" : "assignment",
        title:         a.title,
        subtitle:      a.assignedBy?.name ? `Assigned by ${a.assignedBy.name}` : undefined,
        priority:      (a.priority ?? "medium") as InboxItem["priority"],
        status:        a.status,
        dueAt:         a.dueDate,
        createdAt:     a.createdAt,
        href:          `/assignments/${a.id}`,
        isOverdue,
        isAcknowledged: !!a.acknowledgedAt,
        meta: {
          subtaskDone,
          subtaskTotal,
          approvalRequired: a.approvalRequired,
          requiresCompletionNote:  a.requiresCompletionNote,
          requiresCompletionPhoto: a.requiresCompletionPhoto,
        },
      })
    }
  }

  // ── 2. Issues assigned to me ───────────────────────────────────────────────
  if (filter === "all" || filter === "mine") {
    const myIssues = await prisma.issue.findMany({
      where: {
        organizationId: session.organizationId,
        assignedToId:   session.userId,
        status:         { notIn: ["RESOLVED", "CLOSED"] },
      },
      select: {
        id:         true,
        title:      true,
        priority:   true,
        status:     true,
        dueDate:    true,
        createdAt:  true,
        acknowledgedAt: true,
      },
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      take: 30,
    })

    for (const issue of myIssues) {
      const isOverdue = !!(issue.dueDate && issue.dueDate < now)
      items.push({
        id:            issue.id,
        type:          "issue",
        title:         issue.title,
        priority:      normalizePriority(issue.priority),
        status:        issue.status,
        dueAt:         issue.dueDate,
        createdAt:     issue.createdAt,
        href:          `/issues/${issue.id}`,
        isOverdue,
        isAcknowledged: !!issue.acknowledgedAt,
      })
    }
  }

  // ── 3. Pending assistance requests (I can respond to) ─────────────────────
  if (isManager && (filter === "all" || filter === "mine")) {
    const openRequests = await prisma.assistanceRequest.findMany({
      where: {
        orgId:  session.organizationId,
        status: { notIn: ["resolved", "cancelled"] },
      },
      include: {
        requestedBy: { select: { name: true } },
        location:    { select: { name: true } },
      },
      orderBy: { createdAt: "asc" },
      take: 20,
    })

    for (const r of openRequests) {
      const catLabel = formatCategory(r.category)
      items.push({
        id:            r.id,
        type:          "assistance_request",
        title:         `${catLabel} assistance requested`,
        subtitle:      `${r.requestedBy?.name}${r.location ? ` · ${r.location.name}` : ""}${r.workstation ? ` · ${r.workstation}` : ""}`,
        priority:      r.category === "safety" ? "critical" : "high",
        status:        r.status,
        createdAt:     r.createdAt,
        href:          `/assistance/${r.id}`,
        isOverdue:     (now.getTime() - r.createdAt.getTime()) > 15 * 60 * 1000, // 15 min
        isAcknowledged: !!r.acknowledgedAt,
        meta: { category: r.category, employeeNote: r.employeeNote },
      })
    }
  }

  // ── 4. Assignments needing my approval ────────────────────────────────────
  if (isManager && (filter === "all" || filter === "approvals")) {
    const needsApproval = await prisma.assignment.findMany({
      where: {
        orgId:            session.organizationId,
        approvalRequired: true,
        status:           "completed" as never,
        approvedAt:       null,
      },
      include: {
        assignee: { select: { name: true } },
      },
      orderBy: { completedAt: "asc" },
      take: 20,
    })

    for (const a of needsApproval) {
      items.push({
        id:            a.id,
        type:          "needs_approval",
        title:         a.title,
        subtitle:      `Completed by ${a.assignee?.name} — awaiting your approval`,
        priority:      (a.priority ?? "medium") as InboxItem["priority"],
        status:        "pending_approval",
        dueAt:         a.dueDate,
        createdAt:     a.completedAt ?? a.createdAt,
        href:          `/assignments/${a.id}`,
        isOverdue:     false,
        isAcknowledged: true,
      })
    }
  }

  // ── 5. Manager view: unacknowledged assignments overdue ────────────────────
  if (isManager && filter === "overdue") {
    const overdueAssignments = await prisma.assignment.findMany({
      where: {
        orgId:   session.organizationId,
        dueDate: { lt: now },
        status:  { notIn: ["completed", "cancelled"] as never[] },
      },
      include: {
        assignee: { select: { name: true } },
      },
      orderBy: { dueDate: "asc" },
      take: 50,
    })

    for (const a of overdueAssignments) {
      items.push({
        id:            a.id,
        type:          "overdue_assignment",
        title:         a.title,
        subtitle:      `Assigned to ${a.assignee?.name}`,
        priority:      (a.priority ?? "medium") as InboxItem["priority"],
        status:        a.status,
        dueAt:         a.dueDate,
        createdAt:     a.createdAt,
        href:          `/assignments/${a.id}`,
        isOverdue:     true,
        isAcknowledged: !!a.acknowledgedAt,
      })
    }
  }

  // Sort: overdue+critical first, then due date, then createdAt
  items.sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1
    const pa = priorityScore(a.priority)
    const pb = priorityScore(b.priority)
    if (pa !== pb) return pb - pa
    if (a.dueAt && b.dueAt) return a.dueAt.getTime() - b.dueAt.getTime()
    if (a.dueAt) return -1
    if (b.dueAt) return 1
    return b.createdAt.getTime() - a.createdAt.getTime()
  })

  const counts = {
    total:        items.length,
    overdue:      items.filter(i => i.isOverdue).length,
    approvals:    items.filter(i => i.type === "needs_approval").length,
    assistance:   items.filter(i => i.type === "assistance_request").length,
    unacknowledged: items.filter(i => !i.isAcknowledged && i.type === "assignment").length,
  }

  return NextResponse.json({ items, counts })
}

function priorityScore(p: string): number {
  return { critical: 4, high: 3, urgent: 3, medium: 2, low: 1 }[p] ?? 2
}

function normalizePriority(raw: string): InboxItem["priority"] {
  const normalized = raw.toLowerCase()
  if (["critical", "high", "medium", "low"].includes(normalized)) return normalized as InboxItem["priority"]
  return "medium"
}

function formatCategory(cat: string): string {
  const labels: Record<string, string> = {
    maintenance: "Maintenance", quality: "Quality", materials: "Materials",
    supervisor: "Supervisor", safety: "Safety", it: "IT", other: "General",
  }
  return labels[cat] ?? cat
}
