/**
 * GET   /api/risk-intelligence/regulatory/findings/[id]  — single regulatory finding
 * PATCH /api/risk-intelligence/regulatory/findings/[id]  — management review update
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import type { RegulatoryManagementStatus } from "@/lib/risk-intelligence/types"

export const dynamic = "force-dynamic"

const VALID_MANAGEMENT_STATUSES: RegulatoryManagementStatus[] = [
  "PENDING_REVIEW",
  "UNDER_REVIEW",
  "REVIEWED",
  "DISMISSED",
  "ESCALATED_TO_COUNSEL",
]

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params

  const finding = await prisma.riskFinding.findFirst({
    where: {
      id,
      organizationId:        session.organizationId,
      domain:                "REGULATORY_AWARENESS",
      regulatoryReferenceId: { not: null },
    },
    include: {
      regulatoryReference: true,
      actions: {
        select: {
          id: true, title: true, status: true, priority: true,
          dueDate: true, assigneeUserId: true,
          effectivenessRecord: { select: { id: true, monitoringStatus: true } },
        },
      },
      historyEvents: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true, fromStatus: true, toStatus: true,
          actorName: true, actorType: true, note: true, createdAt: true,
        },
      },
    },
  })

  if (!finding) return NextResponse.json({ error: "Not found" }, { status: 404 })

  return NextResponse.json({ finding })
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

  const { regulatoryManagementStatus, regulatoryManagementNote, findingStatus } =
    body as {
      regulatoryManagementStatus?: string
      regulatoryManagementNote?: string
      findingStatus?: string
    }

  if (
    regulatoryManagementStatus &&
    !VALID_MANAGEMENT_STATUSES.includes(regulatoryManagementStatus as RegulatoryManagementStatus)
  ) {
    return NextResponse.json({ error: `Invalid regulatoryManagementStatus` }, { status: 400 })
  }

  const existing = await prisma.riskFinding.findFirst({
    where: {
      id,
      organizationId:        session.organizationId,
      domain:                "REGULATORY_AWARENESS",
      regulatoryReferenceId: { not: null },
    },
    select: { id: true },
  })
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const data: Record<string, unknown> = {}
  if (regulatoryManagementStatus) {
    data.regulatoryManagementStatus = regulatoryManagementStatus
    data.regulatoryReviewedAt       = new Date()
    data.regulatoryReviewedById     = session.userId
  }
  if (regulatoryManagementNote !== undefined) data.regulatoryManagementNote = regulatoryManagementNote
  if (findingStatus) data.status = findingStatus

  const updated = await prisma.riskFinding.update({ where: { id }, data })
  return NextResponse.json({ finding: updated })
}
