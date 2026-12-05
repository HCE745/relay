/**
 * GET   /api/risk-intelligence/effectiveness/[id]  — single effectiveness record
 * PATCH /api/risk-intelligence/effectiveness/[id]  — update monitoring status and observations
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import type { EffectivenessStatus } from "@/lib/risk-intelligence/types"
import { notifyRecurrenceDetected } from "@/lib/risk-intelligence/risk-notifications"

export const dynamic = "force-dynamic"

const VALID_STATUSES: EffectivenessStatus[] = [
  "NOT_YET_IMPLEMENTED",
  "IMPLEMENTATION_COMPLETED",
  "AWAITING_VERIFICATION",
  "UNDER_MONITORING",
  "IMPROVEMENT_OBSERVED",
  "NO_MEANINGFUL_IMPROVEMENT",
  "RECURRENCE_DETECTED",
  "INSUFFICIENT_EVIDENCE",
]

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params

  const record = await prisma.riskEffectivenessRecord.findFirst({
    where: { id, organizationId: session.organizationId },
    include: {
      action: {
        select: {
          id: true, title: true, status: true, dueDate: true, completedAt: true,
          authorizedAt: true, assignmentId: true,
        },
      },
      finding: {
        select: {
          id: true, domain: true, title: true, severity: true, status: true,
        },
      },
    },
  })

  if (!record) return NextResponse.json({ error: "Not found" }, { status: 404 })

  return NextResponse.json({ record })
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!["ADMIN", "MANAGER"].includes(session.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const { id } = await params
  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const {
    monitoringStatus,
    implementationDate,
    verificationDate,
    monitoringPeriodDays,
    expectedImprovement,
    measurableIndicators,
    successCriteria,
    observedImprovement,
    observedDeteriorationNote,
    recurrenceNote,
    assessmentLimitationsNote,
    managementVerificationNote,
    originalCondition,
    preInterventionBaseline,
  } = body as {
    monitoringStatus?: string
    implementationDate?: string
    verificationDate?: string
    monitoringPeriodDays?: number
    expectedImprovement?: string
    measurableIndicators?: unknown[]
    successCriteria?: string
    observedImprovement?: string
    observedDeteriorationNote?: string
    recurrenceNote?: string
    assessmentLimitationsNote?: string
    managementVerificationNote?: string
    originalCondition?: string
    preInterventionBaseline?: Record<string, unknown>
  }

  if (monitoringStatus && !VALID_STATUSES.includes(monitoringStatus as EffectivenessStatus)) {
    return NextResponse.json({ error: `Invalid monitoringStatus: ${monitoringStatus}` }, { status: 400 })
  }

  const existing = await prisma.riskEffectivenessRecord.findFirst({
    where: { id, organizationId: session.organizationId },
    select: { id: true, findingId: true, actionId: true },
  })
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  // Compute monitoringPeriodEndsAt when implementationDate + monitoringPeriodDays both given
  let monitoringPeriodEndsAt: Date | undefined
  if (implementationDate && monitoringPeriodDays) {
    const start = new Date(implementationDate)
    monitoringPeriodEndsAt = new Date(start.getTime() + monitoringPeriodDays * 24 * 60 * 60 * 1000)
  }

  const data: Record<string, unknown> = {}
  if (monitoringStatus)              data.monitoringStatus            = monitoringStatus
  if (implementationDate)            data.implementationDate          = new Date(implementationDate)
  if (verificationDate)              data.verificationDate            = new Date(verificationDate)
  if (monitoringPeriodDays)          data.monitoringPeriodDays        = monitoringPeriodDays
  if (monitoringPeriodEndsAt)        data.monitoringPeriodEndsAt      = monitoringPeriodEndsAt
  if (expectedImprovement)           data.expectedImprovement         = expectedImprovement
  if (measurableIndicators)          data.measurableIndicators        = measurableIndicators
  if (successCriteria)               data.successCriteria             = successCriteria
  if (observedImprovement)           data.observedImprovement         = observedImprovement
  if (observedDeteriorationNote)     data.observedDeteriorationNote   = observedDeteriorationNote
  if (recurrenceNote)                data.recurrenceNote              = recurrenceNote
  if (assessmentLimitationsNote)     data.assessmentLimitationsNote   = assessmentLimitationsNote
  if (originalCondition)             data.originalCondition           = originalCondition
  if (preInterventionBaseline)       data.preInterventionBaseline     = preInterventionBaseline
  if (managementVerificationNote) {
    data.managementVerificationNote  = managementVerificationNote
    data.managementVerifiedById      = session.userId
    data.managementVerifiedAt        = new Date()
  }

  const updated = await prisma.riskEffectivenessRecord.update({
    where: { id },
    data,
  })

  // If recurrence detected — fire a notification and re-open the finding
  if (monitoringStatus === "RECURRENCE_DETECTED") {
    const finding = await prisma.riskFinding.findUnique({
      where:  { id: existing.findingId },
      select: { id: true, title: true, status: true },
    })
    if (finding) {
      void notifyRecurrenceDetected(session.organizationId, finding.id, finding.title).catch(() => {})
      // Re-open the finding if it had been resolved or stale
      if (["RESOLVED", "STALE"].includes(finding.status)) {
        await prisma.riskFinding.update({
          where: { id: finding.id },
          data:  { status: "OPEN" },
        })
      }
    }
  }

  return NextResponse.json({ record: updated })
}
