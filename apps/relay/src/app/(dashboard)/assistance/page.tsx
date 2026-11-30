import { redirect } from "next/navigation"
import Link from "next/link"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { cn } from "@/lib/utils"
import {
  Wrench, CheckCircle2, AlertTriangle, Users, Package,
  HelpCircle, Globe, Settings, Bell,
} from "lucide-react"
import { Header } from "@/components/layout/header"
import { AssistanceRequestButton } from "@/components/assistance/assistance-request-button"

export const dynamic = "force-dynamic"

const CATEGORY_CONFIG: Record<string, { label: string; icon: React.ElementType; color: string; bg: string }> = {
  maintenance: { label: "Maintenance",  icon: Wrench,        color: "text-orange-600 dark:text-orange-400", bg: "bg-orange-50 dark:bg-orange-900/20 border-orange-200 dark:border-orange-800" },
  quality:     { label: "Quality",      icon: CheckCircle2,  color: "text-green-600 dark:text-green-400",   bg: "bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800" },
  materials:   { label: "Materials",    icon: Package,       color: "text-blue-600 dark:text-blue-400",     bg: "bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800" },
  supervisor:  { label: "Supervisor",   icon: Users,         color: "text-purple-600 dark:text-purple-400", bg: "bg-purple-50 dark:bg-purple-900/20 border-purple-200 dark:border-purple-800" },
  safety:      { label: "Safety",       icon: AlertTriangle, color: "text-red-600 dark:text-red-400",       bg: "bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800" },
  it:          { label: "IT Support",   icon: Settings,      color: "text-gray-600 dark:text-gray-400",     bg: "bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700" },
  other:       { label: "Other",        icon: HelpCircle,    color: "text-gray-500 dark:text-gray-400",     bg: "bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700" },
}

const STATUS_COLOR: Record<string, string> = {
  pending:     "bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400",
  acknowledged:"bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  en_route:    "bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-400",
  in_progress: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  resolved:    "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  cancelled:   "bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-500",
}

export default async function AssistancePage() {
  const session = await getSession()
  if (!session) redirect("/login")

  const isManager = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)

  const myOpenRequests = await prisma.assistanceRequest.findMany({
    where: {
      orgId:        session.organizationId,
      requestedById: session.userId,
      status:       { notIn: ["resolved", "cancelled"] as never[] },
    },
    orderBy: { createdAt: "desc" },
    take: 5,
  })

  const managedRequests = isManager ? await prisma.assistanceRequest.findMany({
    where: {
      orgId:  session.organizationId,
      status: { notIn: ["resolved", "cancelled"] as never[] },
    },
    include: {
      requestedBy: { select: { name: true } },
      location:    { select: { name: true } },
      responder:   { select: { name: true } },
    },
    orderBy: { createdAt: "asc" },
    take: 50,
  }) : []

  const categories = Object.entries(CATEGORY_CONFIG)

  return (
    <div>
      <Header title="Assistance" />
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-8">

        {/* Category grid — employee taps one to request help */}
        <div>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Request Assistance</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {categories.map(([key, cfg]) => {
              const Icon = cfg.icon
              return (
                <AssistanceRequestButton
                  key={key}
                  category={key}
                  label={cfg.label}
                  icon={<Icon className={cn("w-6 h-6", cfg.color)} />}
                  bg={cfg.bg}
                />
              )
            })}
          </div>
          <p className="text-xs text-gray-400 mt-3">
            Tap a category to request assistance. Your supervisor will be notified immediately.
            Assistance requests are not a substitute for required safety procedures or emergency services.
          </p>
        </div>

        {/* My open requests */}
        {myOpenRequests.length > 0 && (
          <div>
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">My Open Requests</h2>
            <div className="space-y-2">
              {myOpenRequests.map(r => {
                const cfg = CATEGORY_CONFIG[r.category as string] ?? CATEGORY_CONFIG.other
                const Icon = cfg.icon
                return (
                  <Link key={r.id} href={`/assistance/${r.id}`}
                    className="flex items-center gap-3 p-3.5 bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                  >
                    <Icon className={cn("w-4 h-4", cfg.color)} />
                    <span className="flex-1 text-sm font-medium text-gray-900 dark:text-white">{cfg.label} assistance</span>
                    <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium", STATUS_COLOR[r.status as string])}>
                      {(r.status as string).replace("_", " ")}
                    </span>
                  </Link>
                )
              })}
            </div>
          </div>
        )}

        {/* Managed view */}
        {isManager && managedRequests.length > 0 && (
          <div>
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">
              Active Requests ({managedRequests.length})
            </h2>
            <div className="space-y-2">
              {managedRequests.map(r => {
                const cfg  = CATEGORY_CONFIG[r.category as string] ?? CATEGORY_CONFIG.other
                const Icon = cfg.icon
                const ageMin = Math.round((Date.now() - r.createdAt.getTime()) / 60000)
                return (
                  <Link key={r.id} href={`/assistance/${r.id}`}
                    className={cn(
                      "flex items-start gap-3 p-4 rounded-xl border transition-colors hover:opacity-90",
                      ageMin > 15 && r.status === "pending"
                        ? "bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-800"
                        : "bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700",
                    )}
                  >
                    <Icon className={cn("w-5 h-5 mt-0.5 flex-shrink-0", cfg.color)} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start gap-2">
                        <span className="font-medium text-sm text-gray-900 dark:text-white flex-1">
                          {cfg.label}
                          {r.location ? ` · ${r.location.name}` : ""}
                        </span>
                        <span className={cn("px-2 py-0.5 rounded-full text-xs font-medium flex-shrink-0", STATUS_COLOR[r.status as string])}>
                          {(r.status as string).replace("_", " ")}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-xs text-gray-400">
                        <span>{r.requestedBy?.name}</span>
                        <span>·</span>
                        <span className={ageMin > 15 && r.status === "pending" ? "text-red-500 font-medium" : ""}>
                          {ageMin}m ago
                        </span>
                        {r.responder && <span>· {r.responder.name} responding</span>}
                      </div>
                    </div>
                  </Link>
                )
              })}
            </div>
          </div>
        )}

        {isManager && managedRequests.length === 0 && (
          <div className="text-center py-8 text-gray-400">
            <Bell className="w-8 h-8 mx-auto mb-2 opacity-30" />
            <p className="text-sm">No active assistance requests.</p>
          </div>
        )}
      </div>
    </div>
  )
}
