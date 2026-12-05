import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import Link from "next/link"
import { CheckCircle2, Clock, XCircle, Circle } from "lucide-react"

export const dynamic = "force-dynamic"

const STATUS_INFO: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  PROPOSED:    { label: "Proposed",    color: "text-gray-600",   icon: Circle },
  APPROVED:    { label: "Approved",    color: "text-blue-600",   icon: Clock },
  IN_PROGRESS: { label: "In Progress", color: "text-purple-600", icon: Clock },
  COMPLETED:   { label: "Completed",   color: "text-emerald-600",icon: CheckCircle2 },
  DEFERRED:    { label: "Deferred",    color: "text-yellow-600", icon: Clock },
  REJECTED:    { label: "Rejected",    color: "text-red-600",    icon: XCircle },
}

export default async function ActionsPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  const actions = await prisma.riskPreventiveAction.findMany({
    where:   { organizationId: session.organizationId },
    orderBy: { createdAt: "desc" },
    include: {
      finding: { select: { id: true, title: true, severity: true, domain: true } },
    },
    take: 200,
  })

  const grouped = {
    active:    actions.filter(a => ["PROPOSED", "APPROVED", "IN_PROGRESS"].includes(a.status)),
    completed: actions.filter(a => a.status === "COMPLETED"),
    other:     actions.filter(a => ["DEFERRED", "REJECTED"].includes(a.status)),
  }

  return (
    <div className="py-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-gray-900">Preventative Actions</h1>
          <p className="text-sm text-gray-500 mt-1">{grouped.active.length} active · {grouped.completed.length} completed</p>
        </div>
      </div>

      {actions.length === 0 && (
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-10 text-center">
          <p className="text-sm text-gray-500">No preventative actions yet. Create actions from individual findings.</p>
        </div>
      )}

      {["active", "completed", "other"].map(group => {
        const items = grouped[group as keyof typeof grouped]
        if (items.length === 0) return null
        return (
          <section key={group}>
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
              {group === "active" ? "Active Actions" : group === "completed" ? "Completed" : "Deferred / Rejected"}
            </h2>
            <div className="space-y-2">
              {items.map(a => {
                const info   = STATUS_INFO[a.status] ?? STATUS_INFO.PROPOSED
                const Icon   = info.icon
                const isOver = a.dueDate && new Date(a.dueDate) < new Date() && a.status !== "COMPLETED"
                return (
                  <div key={a.id} className="bg-white border border-gray-200 rounded-lg p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900">{a.title}</p>
                        {a.description && <p className="text-xs text-gray-500 mt-0.5">{a.description}</p>}
                        <div className="flex items-center gap-3 mt-2 flex-wrap">
                          <span className={`text-xs font-medium flex items-center gap-1 ${info.color}`}>
                            <Icon className="w-3 h-3" />{info.label}
                          </span>
                          {a.dueDate && (
                            <span className={`text-xs ${isOver ? "text-red-600 font-medium" : "text-gray-400"}`}>
                              {isOver ? "Overdue · " : "Due "}
                              {new Date(a.dueDate).toLocaleDateString()}
                            </span>
                          )}
                          <Link href={`/risk-intelligence/register/${a.finding.id}`} className="text-xs text-indigo-600 hover:text-indigo-700">
                            {a.finding.title.slice(0, 60)}{a.finding.title.length > 60 ? "…" : ""}
                          </Link>
                        </div>
                      </div>
                      {a.effectivenessScore !== null && (
                        <div className="text-right flex-shrink-0">
                          <p className="text-xs text-gray-500">Effectiveness</p>
                          <p className="text-sm font-bold text-gray-700">{Math.round(a.effectivenessScore * 100)}%</p>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
