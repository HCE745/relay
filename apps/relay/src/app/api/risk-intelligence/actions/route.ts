/**
 * GET  /api/risk-intelligence/actions  — list actions (filterable by status/priority/domain)
 * POST /api/risk-intelligence/actions  — create a new action for a finding
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { createAction } from "@/lib/risk-intelligence/action-service"
import type { ActionStatus, ActionPriority, ActionSource } from "@/lib/risk-intelligence/types"

export const dynamic = "force-dynamic"

function requireRiskEnabled(role: string) {
  if (role === "SUPERVISOR") return false
  return true
}

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!requireRiskEnabled(session.role)) {
    return NextResponse.json({ error: "Supervisor-scoped access not yet available." }, { status: 403 })
  }

  const org = await prisma.organization.findUnique({
    where:  { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const status   = searchParams.get("status")?.split(",").filter(Boolean)   // e.g. AWAITING_AUTH,APPROVED
  const priority = searchParams.get("priority")?.split(",").filter(Boolean)
  const domain   = searchParams.get("domain")
  const findingId = searchParams.get("findingId")
  const page     = Math.max(1, parseInt(searchParams.get("page") ?? "1"))
  const limit    = Math.min(100, parseInt(searchParams.get("limit") ?? "50"))
  const skip     = (page - 1) * limit

  const where: Record<string, unknown> = { organizationId: session.organizationId }
  if (status?.length)   where.status   = { in: status }
  if (priority?.length) where.priority = { in: priority }
  if (findingId)        where.findingId = findingId

  const [actions, total] = await Promise.all([
    prisma.riskPreventiveAction.findMany({
      where,
      include: {
        finding: {
          select: {
            id: true,
            domain: true,
            title: true,
            severity: true,
            status: true,
          },
        },
        effectivenessRecord: {
          select: {
            id: true,
            monitoringStatus: true,
            monitoringPeriodEndsAt: true,
            implementationDate: true,
          },
        },
      },
      orderBy: [
        { createdAt: "desc" },
      ],
      skip,
      take: limit,
    }),
    prisma.riskPreventiveAction.count({ where }),
  ])

  // Apply domain filter post-join (domain is on the finding)
  const filtered = domain
    ? actions.filter(a => a.finding.domain === domain)
    : actions

  return NextResponse.json({
    actions: filtered,
    total,
    page,
    limit,
    hasMore: skip + limit < total,
  })
}

export async function POST(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!["ADMIN", "MANAGER"].includes(session.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const org = await prisma.organization.findUnique({
    where:  { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })
  if (!org?.risk_intelligence_enabled) {
    return NextResponse.json({ error: "Feature not enabled" }, { status: 403 })
  }

  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const {
    findingId,
    title,
    description,
    priority,
    source,
    aiRecommendation,
    dueDate,
    successCriteria,
    monitoringPeriodDays,
  } = body as {
    findingId?: string
    title?: string
    description?: string
    priority?: ActionPriority
    source?: ActionSource
    aiRecommendation?: Record<string, unknown>
    dueDate?: string
    successCriteria?: string
    monitoringPeriodDays?: number
  }

  if (!findingId || !title) {
    return NextResponse.json({ error: "findingId and title are required" }, { status: 400 })
  }

  try {
    const action = await createAction(session, {
      findingId,
      title,
      description,
      priority,
      source,
      aiRecommendation,
      dueDate: dueDate ? new Date(dueDate) : undefined,
      successCriteria,
      monitoringPeriodDays,
    })
    return NextResponse.json({ action }, { status: 201 })
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown error"
    return NextResponse.json({ error: msg }, { status: 400 })
  }
}
