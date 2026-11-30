import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { sendPushNotification } from "@/lib/push-notifications"
import { requireActiveSubscription } from "@/lib/subscription-guard"

export const dynamic = "force-dynamic"

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params

  const request = await prisma.assistanceRequest.findFirst({
    where: { id, orgId: session.organizationId },
    include: {
      requestedBy: { select: { id: true, name: true } },
      responder:   { select: { id: true, name: true } },
      location:    { select: { id: true, name: true } },
      department:  { select: { id: true, name: true } },
      asset:       { select: { id: true, name: true } },
    },
  })

  if (!request) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json({ request })
}

// Valid status transitions
const TRANSITIONS: Record<string, string[]> = {
  pending:     ["acknowledged", "cancelled"],
  acknowledged: ["en_route", "in_progress", "cancelled"],
  en_route:    ["in_progress", "cancelled"],
  in_progress: ["resolved", "cancelled"],
  resolved:    [],
  cancelled:   [],
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const deny = await requireActiveSubscription()
  if (deny) return deny

  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const body = await req.json() as {
    status?:       string
    responderId?:  string
    responderNote?: string
    resolvedNote?: string
  }

  const existing = await prisma.assistanceRequest.findFirst({
    where: { id, orgId: session.organizationId },
    include: { requestedBy: { select: { id: true, name: true } } },
  })
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 })

  // Requestor can cancel their own; supervisors/admins/managers can update status
  const isRequestor = existing.requestedById === session.userId
  const isResponder = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)
  if (!isRequestor && !isResponder) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const newStatus = body.status
  if (newStatus) {
    if (!isResponder && newStatus !== "cancelled") {
      return NextResponse.json({ error: "Only supervisors can update request status" }, { status: 403 })
    }
    const allowed = TRANSITIONS[existing.status] ?? []
    if (!allowed.includes(newStatus)) {
      return NextResponse.json({
        error: `Cannot transition from ${existing.status} to ${newStatus}`,
      }, { status: 400 })
    }
  }

  const now = new Date()
  const createdAt = existing.createdAt

  const updated = await prisma.assistanceRequest.update({
    where: { id },
    data: {
      ...(newStatus === "acknowledged" ? {
        status:              "acknowledged",
        acknowledgedAt:      now,
        responderId:         body.responderId ?? session.userId,
        responseTimeSeconds: Math.round((now.getTime() - createdAt.getTime()) / 1000),
      } : {}),
      ...(newStatus === "en_route" ? {
        status:      "en_route",
        enRouteAt:   now,
        responderId: body.responderId ?? existing.responderId ?? session.userId,
      } : {}),
      ...(newStatus === "in_progress" ? {
        status:       "in_progress",
        inProgressAt: now,
        responderId:  body.responderId ?? existing.responderId ?? session.userId,
        responderNote: body.responderNote ?? existing.responderNote,
      } : {}),
      ...(newStatus === "resolved" ? {
        status:              "resolved",
        resolvedAt:          now,
        resolvedNote:        body.resolvedNote,
        resolutionSeconds:   Math.round((now.getTime() - createdAt.getTime()) / 1000),
      } : {}),
      ...(newStatus === "cancelled" ? {
        status:      "cancelled",
        cancelledAt: now,
      } : {}),
      ...(body.responderNote !== undefined && !newStatus ? { responderNote: body.responderNote } : {}),
    },
    include: {
      requestedBy: { select: { id: true, name: true } },
      responder:   { select: { id: true, name: true } },
    },
  })

  // Notify requestor on acknowledgment and resolution
  if (newStatus === "acknowledged" || newStatus === "resolved") {
    const title   = newStatus === "acknowledged" ? "Help Is On The Way" : "Assistance Resolved"
    const message = newStatus === "acknowledged"
      ? `Your request was acknowledged by ${session.name}`
      : `Your assistance request has been resolved`

    await prisma.notification.create({
      data: {
        userId:         existing.requestedById,
        organizationId: session.organizationId,
        type:           newStatus === "acknowledged" ? "ASSISTANCE_ACKNOWLEDGED" : "ASSISTANCE_RESOLVED",
        title,
        message,
      },
    })

    sendPushNotification(existing.requestedById, title, message, {
      type:               `ASSISTANCE_${newStatus.toUpperCase()}`,
      assistanceRequestId: id,
    }).catch(() => {})
  }

  return NextResponse.json({ request: updated })
}
