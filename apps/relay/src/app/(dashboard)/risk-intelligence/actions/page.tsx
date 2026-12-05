import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { ActionsClient } from "./actions-client"

export const dynamic = "force-dynamic"

export default async function ActionsPage() {
  const session = await getSession()
  if (!session) redirect("/login")

  const now = new Date()

  const [actions, users] = await Promise.all([
    prisma.riskPreventiveAction.findMany({
      where:   { organizationId: session.organizationId },
      orderBy: { createdAt: "desc" },
      include: {
        finding: {
          select: {
            id: true,
            title: true,
            severity: true,
            domain: true,
            status: true,
          },
        },
        effectivenessRecord: {
          select: {
            id: true,
            monitoringStatus: true,
            monitoringPeriodEndsAt: true,
            implementationDate: true,
            observedImprovement: true,
            recurrenceNote: true,
          },
        },
      },
      take: 500,
    }),
    // Load active users for assigning actions
    prisma.user.findMany({
      where: {
        organizationId: session.organizationId,
        isActive:       true,
        role:           { in: ["ADMIN", "MANAGER", "SUPERVISOR"] },
      },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    }),
  ])

  const isManager = ["ADMIN", "MANAGER"].includes(session.role)

  // Compute tab counts
  const awaitingAuth = actions.filter(a => a.status === "AWAITING_AUTH")
  const proposed     = actions.filter(a => a.status === "PROPOSED")
  const approved     = actions.filter(a => a.status === "APPROVED")
  const inProgress   = actions.filter(a => a.status === "IN_PROGRESS")
  const overdue      = actions.filter(a =>
    ["APPROVED", "IN_PROGRESS"].includes(a.status) &&
    a.dueDate !== null &&
    new Date(a.dueDate) < now
  )
  const awaitingVerification = actions.filter(a =>
    a.effectivenessRecord?.monitoringStatus === "AWAITING_VERIFICATION"
  )
  const underMonitoring = actions.filter(a =>
    a.effectivenessRecord?.monitoringStatus === "UNDER_MONITORING" ||
    a.effectivenessRecord?.monitoringStatus === "IMPLEMENTATION_COMPLETED"
  )
  const completed  = actions.filter(a => a.status === "COMPLETED")
  const dismissed  = actions.filter(a => ["DISMISSED", "REJECTED", "DEFERRED"].includes(a.status))

  // Serialize Date and Json fields for client component (Server Components cannot pass Date or Prisma.JsonValue)
  const serializedActions = actions.map(a => ({
    id:              a.id,
    title:           a.title,
    description:     a.description,
    status:          a.status,
    priority:        a.priority,
    source:          a.source,
    dueDate:         a.dueDate?.toISOString() ?? null,
    completedAt:     a.completedAt?.toISOString() ?? null,
    authorizedAt:    a.authorizedAt?.toISOString() ?? null,
    createdAt:       a.createdAt.toISOString(),
    assigneeUserId:  a.assigneeUserId,
    assignmentId:    a.assignmentId,
    dismissalReason: a.dismissalReason,
    investigationRequested: a.investigationRequested,
    investigationNote:      a.investigationNote,
    successCriteria:        a.successCriteria,
    monitoringPeriodDays:   a.monitoringPeriodDays,
    aiRecommendation: a.aiRecommendation as Record<string, unknown> | null,
    finding: a.finding,
    effectivenessRecord: a.effectivenessRecord ? {
      id:                     a.effectivenessRecord.id,
      monitoringStatus:       a.effectivenessRecord.monitoringStatus,
      monitoringPeriodEndsAt: a.effectivenessRecord.monitoringPeriodEndsAt?.toISOString() ?? null,
      implementationDate:     a.effectivenessRecord.implementationDate?.toISOString() ?? null,
      observedImprovement:    a.effectivenessRecord.observedImprovement,
      recurrenceNote:         a.effectivenessRecord.recurrenceNote,
    } : null,
  }))

  return (
    <ActionsClient
      actions={serializedActions}
      users={users}
      isManager={isManager}
      tabCounts={{
        awaitingAuth:       awaitingAuth.length,
        proposed:           proposed.length,
        active:             approved.length + inProgress.length,
        overdue:            overdue.length,
        awaitingVerification: awaitingVerification.length,
        monitoring:         underMonitoring.length,
        completed:          completed.length,
        dismissed:          dismissed.length,
      }}
    />
  )
}
