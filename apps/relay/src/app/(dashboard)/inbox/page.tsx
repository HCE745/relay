import { redirect } from "next/navigation"
import Link from "next/link"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { cn } from "@/lib/utils"
import {
  Clock, AlertTriangle, CheckCircle2, XCircle, Bell, ThumbsUp,
  ClipboardCheck, AlertCircle, Inbox, Filter,
} from "lucide-react"
import { Header } from "@/components/layout/header"

export const dynamic = "force-dynamic"

type Priority = "low" | "medium" | "high" | "critical" | "urgent"
type ItemType = "assignment" | "issue" | "assistance_request" | "needs_approval" | "overdue_assignment"

interface InboxItem {
  id: string; type: ItemType; title: string; subtitle?: string
  priority: Priority; status: string; dueAt?: Date | null; createdAt: Date
  href: string; isOverdue: boolean; isAcknowledged: boolean
  meta?: Record<string, unknown>
}

const PRIORITY_DOT: Record<string, string> = {
  critical: "bg-red-500",
  high:     "bg-orange-500",
  urgent:   "bg-orange-500",
  medium:   "bg-yellow-400",
  low:      "bg-gray-300",
}

const TYPE_ICON: Record<ItemType, React.ElementType> = {
  assignment:          ClipboardCheck,
  issue:               AlertCircle,
  assistance_request:  Bell,
  needs_approval:      ThumbsUp,
  overdue_assignment:  AlertTriangle,
}

const TYPE_LABEL: Record<ItemType, string> = {
  assignment:          "Assignment",
  issue:               "Issue",
  assistance_request:  "Assistance Request",
  needs_approval:      "Needs Approval",
  overdue_assignment:  "Overdue",
}

function priorityScore(p: string): number {
  return { critical: 4, high: 3, urgent: 3, medium: 2, low: 1 }[p] ?? 2
}

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>
}) {
  const session = await getSession()
  if (!session) redirect("/login")

  const sp     = await searchParams
  const filter = (sp.filter ?? "all") as "all" | "mine" | "approvals" | "overdue"

  const isManager = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)
  const now       = new Date()
  const items: InboxItem[] = []

  // 1. My active assignments
  if (filter === "all" || filter === "mine") {
    const myAssignments = await prisma.assignment.findMany({
      where: {
        orgId:     session.organizationId,
        assigneeId: session.userId,
        status:    { notIn: ["completed", "cancelled"] as never[] },
      },
      include: {
        assignedBy: { select: { name: true } },
        subtasks:   { select: { completedAt: true } },
      },
      orderBy: [{ priority: "desc" as never }, { dueDate: "asc" }],
      take: 50,
    })

    for (const a of myAssignments) {
      const isOverdue    = !!(a.dueDate && a.dueDate < now)
      const subtaskDone  = a.subtasks.filter(s => s.completedAt).length
      const subtaskTotal = a.subtasks.length
      items.push({
        id:            a.id,
        type:          isOverdue ? "overdue_assignment" : "assignment",
        title:         a.title,
        subtitle:      a.assignedBy?.name ? `Assigned by ${a.assignedBy.name}` : undefined,
        priority:      (a.priority ?? "medium") as Priority,
        status:        a.status,
        dueAt:         a.dueDate,
        createdAt:     a.createdAt,
        href:          `/assignments/${a.id}`,
        isOverdue,
        isAcknowledged: !!(a as Record<string, unknown>).acknowledgedAt,
        meta:          { subtaskDone, subtaskTotal, approvalRequired: a.approvalRequired },
      })
    }
  }

  // 2. Issues assigned to me
  if (filter === "all" || filter === "mine") {
    const myIssues = await prisma.issue.findMany({
      where: {
        organizationId: session.organizationId,
        assignedToId:   session.userId,
        status:         { notIn: ["RESOLVED", "CLOSED"] },
      },
      select: {
        id: true, title: true, priority: true, status: true,
        dueDate: true, createdAt: true, acknowledgedAt: true,
      },
      orderBy: [{ priority: "desc" as never }, { createdAt: "desc" }],
      take: 30,
    })

    for (const issue of myIssues) {
      const isOverdue = !!(issue.dueDate && issue.dueDate < now)
      items.push({
        id:        issue.id, type: "issue", title: issue.title,
        priority:  (issue.priority?.toLowerCase() as Priority) ?? "medium",
        status:    issue.status, dueAt: issue.dueDate, createdAt: issue.createdAt,
        href:      `/issues/${issue.id}`, isOverdue,
        isAcknowledged: !!issue.acknowledgedAt,
      })
    }
  }

  // 3. Open assistance requests (managers)
  if (isManager && (filter === "all" || filter === "mine")) {
    const openRequests = await prisma.assistanceRequest.findMany({
      where: { orgId: session.organizationId, status: { notIn: ["resolved", "cancelled"] as never[] } },
      include: {
        requestedBy: { select: { name: true } },
        location:    { select: { name: true } },
      },
      orderBy: { createdAt: "asc" },
      take: 20,
    })

    for (const r of openRequests) {
      const catLabels: Record<string, string> = { maintenance: "Maintenance", quality: "Quality", materials: "Materials", supervisor: "Supervisor", safety: "Safety", it: "IT", other: "General" }
      const catLabel = catLabels[r.category as string] ?? (r.category as string)
      items.push({
        id:            r.id,
        type:          "assistance_request",
        title:         `${catLabel} assistance requested`,
        subtitle:      `${r.requestedBy?.name}${r.location ? ` · ${r.location.name}` : ""}`,
        priority:      (r.category as string) === "safety" ? "critical" : "high",
        status:        r.status as string,
        createdAt:     r.createdAt,
        href:          `/assistance/${r.id}`,
        isOverdue:     (now.getTime() - r.createdAt.getTime()) > 15 * 60 * 1000,
        isAcknowledged: !!(r as Record<string, unknown>).acknowledgedAt,
        meta:          { category: r.category },
      })
    }
  }

  // 4. Assignments needing approval
  if (isManager && (filter === "all" || filter === "approvals")) {
    const needsApproval = await prisma.assignment.findMany({
      where: {
        orgId:            session.organizationId,
        approvalRequired: true,
        status:           "completed" as never,
        approvedAt:       null,
      },
      include: { assignee: { select: { name: true } } },
      orderBy: { completedAt: "asc" },
      take: 20,
    })

    for (const a of needsApproval) {
      items.push({
        id:            a.id,
        type:          "needs_approval",
        title:         a.title,
        subtitle:      `Completed by ${a.assignee?.name} — awaiting approval`,
        priority:      (a.priority ?? "medium") as Priority,
        status:        "pending_approval",
        dueAt:         a.dueDate,
        createdAt:     (a as Record<string, unknown>).completedAt as Date ?? a.createdAt,
        href:          `/assignments/${a.id}`,
        isOverdue:     false,
        isAcknowledged: true,
      })
    }
  }

  // 5. Manager overdue view
  if (isManager && filter === "overdue") {
    const overdueAssignments = await prisma.assignment.findMany({
      where: {
        orgId:   session.organizationId,
        dueDate: { lt: now },
        status:  { notIn: ["completed", "cancelled"] as never[] },
      },
      include: { assignee: { select: { name: true } } },
      orderBy: { dueDate: "asc" },
      take: 50,
    })

    for (const a of overdueAssignments) {
      items.push({
        id:            a.id, type: "overdue_assignment", title: a.title,
        subtitle:      `Assigned to ${a.assignee?.name}`,
        priority:      (a.priority ?? "medium") as Priority,
        status:        a.status, dueAt: a.dueDate, createdAt: a.createdAt,
        href:          `/assignments/${a.id}`, isOverdue: true,
        isAcknowledged: !!(a as Record<string, unknown>).acknowledgedAt,
      })
    }
  }

  // Sort: overdue+critical first, then due date
  items.sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1
    if (priorityScore(a.priority) !== priorityScore(b.priority)) return priorityScore(b.priority) - priorityScore(a.priority)
    if (a.dueAt && b.dueAt) return a.dueAt.getTime() - b.dueAt.getTime()
    if (a.dueAt) return -1
    if (b.dueAt) return 1
    return b.createdAt.getTime() - a.createdAt.getTime()
  })

  const counts = {
    all:       items.length,
    overdue:   items.filter(i => i.isOverdue).length,
    approvals: items.filter(i => i.type === "needs_approval").length,
    assistance: items.filter(i => i.type === "assistance_request").length,
  }

  const filters: { key: string; label: string; count: number }[] = [
    { key: "all",       label: "All",         count: counts.all },
    { key: "mine",      label: "Mine",         count: 0 },
    ...(isManager ? [
      { key: "approvals", label: "Approvals",   count: counts.approvals },
      { key: "overdue",   label: "Overdue",     count: counts.overdue },
    ] : []),
  ]

  return (
    <div>
      <Header title="Inbox" />
      <div className="max-w-3xl mx-auto px-4 py-6">
        {/* Summary badges */}
        {(counts.overdue > 0 || counts.approvals > 0 || counts.assistance > 0) && (
          <div className="flex flex-wrap gap-2 mb-5">
            {counts.overdue > 0 && (
              <span className="flex items-center gap-1.5 px-3 py-1 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 rounded-full text-xs font-medium">
                <AlertTriangle className="w-3 h-3" /> {counts.overdue} overdue
              </span>
            )}
            {counts.approvals > 0 && (
              <span className="flex items-center gap-1.5 px-3 py-1 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 rounded-full text-xs font-medium">
                <ThumbsUp className="w-3 h-3" /> {counts.approvals} pending approval
              </span>
            )}
            {counts.assistance > 0 && (
              <span className="flex items-center gap-1.5 px-3 py-1 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 rounded-full text-xs font-medium">
                <Bell className="w-3 h-3" /> {counts.assistance} assistance request{counts.assistance !== 1 ? "s" : ""}
              </span>
            )}
          </div>
        )}

        {/* Filter tabs */}
        <div className="flex gap-1 mb-5 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl">
          {filters.map(f => (
            <Link
              key={f.key}
              href={`/inbox?filter=${f.key}`}
              className={cn(
                "flex-1 py-1.5 px-2 text-center text-sm font-medium rounded-lg transition-colors",
                filter === f.key
                  ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm"
                  : "text-gray-500 hover:text-gray-700 dark:hover:text-gray-300",
              )}
            >
              {f.label}
              {f.count > 0 && (
                <span className="ml-1.5 inline-flex items-center justify-center w-4 h-4 text-xs bg-blue-600 text-white rounded-full">
                  {f.count > 9 ? "9+" : f.count}
                </span>
              )}
            </Link>
          ))}
        </div>

        {/* Items */}
        {items.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <Inbox className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="text-sm">Your inbox is clear.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {items.map(item => {
              const Icon = TYPE_ICON[item.type]
              const meta = item.meta as { subtaskDone?: number; subtaskTotal?: number } | undefined
              return (
                <Link key={item.id} href={item.href}
                  className={cn(
                    "flex items-start gap-3 p-4 rounded-xl border transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/60",
                    item.isOverdue
                      ? "bg-red-50/50 dark:bg-red-900/10 border-red-200 dark:border-red-800"
                      : item.type === "needs_approval"
                        ? "bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-800"
                        : item.type === "assistance_request"
                          ? "bg-blue-50/50 dark:bg-blue-900/10 border-blue-200 dark:border-blue-800"
                          : "bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700",
                  )}
                >
                  <div className="flex-shrink-0 mt-0.5">
                    <Icon className={cn("w-5 h-5",
                      item.isOverdue        ? "text-red-500"           :
                      item.type === "needs_approval"     ? "text-amber-500"        :
                      item.type === "assistance_request" ? "text-blue-500"         :
                      "text-gray-400"
                    )} />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start gap-2">
                      <span className="font-medium text-gray-900 dark:text-white text-sm leading-snug flex-1">{item.title}</span>
                      <div className={cn("w-2 h-2 rounded-full mt-1 flex-shrink-0", PRIORITY_DOT[item.priority])} />
                    </div>
                    {item.subtitle && (
                      <p className="text-xs text-gray-500 mt-0.5">{item.subtitle}</p>
                    )}
                    <div className="flex items-center gap-3 mt-1.5 text-xs text-gray-400">
                      <span className="capitalize">{TYPE_LABEL[item.type]}</span>
                      {item.dueAt && (
                        <span className={item.isOverdue ? "text-red-500 font-medium" : ""}>
                          Due {new Date(item.dueAt).toLocaleDateString()}
                        </span>
                      )}
                      {meta && meta.subtaskTotal && meta.subtaskTotal > 0 && (
                        <span>{meta.subtaskDone}/{meta.subtaskTotal} tasks</span>
                      )}
                      {!item.isAcknowledged && item.type === "assignment" && (
                        <span className="text-blue-500 font-medium">Unacknowledged</span>
                      )}
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
