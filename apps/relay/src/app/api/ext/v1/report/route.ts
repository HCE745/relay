export const dynamic = "force-dynamic"

// POST /api/ext/v1/report
//
// Universal External Device Reporting API for industrial devices (Andon buttons,
// gateway boxes, MES adapters, time clocks, etc.).
//
// Authentication: Bearer token in Authorization header or X-Device-Token header.
// The raw token is HMAC-indexed and bcrypt-verified against ExternalDevice.tokenHash.
//
// Idempotency: include an Idempotency-Key header or idempotencyKey in the body.
// Duplicate submissions with the same key return the original response without
// creating a second issue.
//
// Rate limiting: per-device, database-counted (last 60 seconds window).
//
// Security restrictions:
//   - Devices can only report categories listed in permittedCategories (empty = all).
//   - Device must be active (isActive=true, not revoked).
//   - No session creation; no employee auth bypass.
//   - Reporter is the org's first active admin (required FK on Issue.reportedById).
//   - Industrial reporting is not an emergency notification system or safety interlock.

import { NextRequest, NextResponse } from "next/server"
import { compare } from "bcryptjs"
import { prisma } from "@/lib/prisma"
import { normalizeCredential, computeCredentialIndex } from "@/lib/credential-hmac"
import { getIP } from "@/lib/ratelimit"
import { autoRouteIssue } from "@/lib/routing"
import { dispatchNotificationRules, parseNotificationRules } from "@/lib/notification-rules"
import { sendPushNotification } from "@/lib/push-notifications"
import { writeAuditEvent } from "@/lib/issue-audit"

const VALID_CATEGORIES = [
  "INJURY", "EQUIPMENT_BREAKDOWN", "MAINTENANCE", "SAFETY", "SUPPLY_SHORTAGE",
  "CUSTOMER_COMPLAINT", "CUSTOMER_REPORT", "FACILITY", "VEHICLE", "EMPLOYEE", "GENERAL",
]

// Prisma unique constraint violation code (P2002)
function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" && err !== null &&
    "code" in err && (err as { code: string }).code === "P2002"
  )
}

function extractToken(req: NextRequest): string | null {
  const auth = req.headers.get("authorization")
  if (auth?.startsWith("Bearer ")) return auth.slice(7).trim()
  const direct = req.headers.get("x-device-token")
  if (direct) return direct.trim()
  return null
}

export async function POST(req: NextRequest) {
  const rawToken = extractToken(req)
  if (!rawToken) {
    return NextResponse.json({ error: "Missing device token" }, { status: 401 })
  }

  // ── Authenticate device ───────────────────────────────────────────────────
  let tokenIndex: string
  try {
    tokenIndex = computeCredentialIndex(normalizeCredential(rawToken))
  } catch {
    return NextResponse.json({ error: "Invalid device token" }, { status: 401 })
  }

  const device = await prisma.externalDevice.findUnique({
    where: { tokenIndex },
    include: {
      organization: { select: { id: true, subscriptionStatus: true } },
    },
  })

  if (!device) {
    return NextResponse.json({ error: "Invalid device token" }, { status: 401 })
  }
  if (!device.isActive) {
    return NextResponse.json({ error: "Device is inactive" }, { status: 403 })
  }

  // bcrypt verify (timing-safe)
  const tokenValid = await compare(rawToken, device.tokenHash)
  if (!tokenValid) {
    return NextResponse.json({ error: "Invalid device token" }, { status: 401 })
  }

  // Check subscription status
  const sub = device.organization.subscriptionStatus
  if (sub === "canceled" || sub === "suspended" || sub === "expired") {
    return NextResponse.json({ error: "Organization subscription inactive" }, { status: 403 })
  }

  const ip = getIP(req)

  // ── Parse body ────────────────────────────────────────────────────────────
  let body: {
    idempotencyKey?: string
    title?: string
    description?: string
    category?: string
    priority?: string
    locationId?: string
    departmentId?: string
    stationId?: string
  }
  try {
    body = await req.json() as typeof body
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  // idempotency key: header takes precedence, then body
  const idempotencyKey =
    req.headers.get("idempotency-key")?.trim() ||
    body.idempotencyKey?.trim() ||
    null

  if (!idempotencyKey) {
    return NextResponse.json(
      { error: "idempotencyKey is required (body or Idempotency-Key header)" },
      { status: 400 },
    )
  }

  // ── Idempotency: replay protection ───────────────────────────────────────
  const existing = await prisma.externalDeviceEvent.findUnique({
    where: { deviceId_idempotencyKey: { deviceId: device.id, idempotencyKey } },
  })
  if (existing) {
    return NextResponse.json(
      { ok: true, issueId: existing.createdIssueId, duplicate: true },
      { status: 200 },
    )
  }

  // ── Rate limiting (advisory, database-window, per device) ───────────────
  // Uses a count over the last 60 seconds. Under high concurrency, up to
  // rateLimitPerMinute + N concurrent requests may succeed before the limit
  // is enforced (N = degree of concurrency). This is intentional — a strict
  // per-minute cap requires advisory locks or Redis, neither of which is
  // available in the base configuration.
  const oneMinuteAgo = new Date(Date.now() - 60_000)
  const recentCount = await prisma.externalDeviceEvent.count({
    where: {
      deviceId:  device.id,
      createdAt: { gte: oneMinuteAgo },
      outcome:   { in: ["SUCCESS", "DUPLICATE"] },
    },
  })
  if (recentCount >= device.rateLimitPerMinute) {
    // Swallow P2002: concurrent requests with the same idempotency key may
    // both reach this point; only one event row can exist per key.
    await prisma.externalDeviceEvent.create({
      data: {
        deviceId:        device.id,
        organizationId:  device.organizationId,
        idempotencyKey,
        payload:         body as object,
        outcome:         "RATE_LIMITED",
        ipAddress:       ip,
      },
    }).catch((err) => { if (!isUniqueViolation(err)) throw err })
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })
  }

  // ── Validate fields ───────────────────────────────────────────────────────
  const title = body.title?.trim()
  if (!title) {
    return NextResponse.json({ error: "title is required" }, { status: 400 })
  }
  if (title.length > 500) {
    return NextResponse.json({ error: "title too long (max 500 chars)" }, { status: 400 })
  }

  const rawCategory = body.category?.toUpperCase() ?? "GENERAL"
  const category = VALID_CATEGORIES.includes(rawCategory) ? rawCategory : "GENERAL"

  // Check permitted categories
  const permitted = Array.isArray(device.permittedCategories) ? device.permittedCategories as string[] : []
  if (permitted.length > 0 && !permitted.includes(category)) {
    return NextResponse.json(
      { error: `Category ${category} not permitted for this device` },
      { status: 403 },
    )
  }

  const rawPriority = body.priority?.toUpperCase() ?? "MEDIUM"
  const priority = ["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(rawPriority) ? rawPriority : "MEDIUM"

  // Validate locationId/departmentId belong to org
  const locationId = body.locationId ?? device.locationId ?? null
  const departmentId = body.departmentId ?? device.departmentId ?? null

  if (locationId) {
    const loc = await prisma.location.findFirst({
      where: { id: locationId, organizationId: device.organizationId },
    })
    if (!loc) {
      return NextResponse.json({ error: "Invalid locationId" }, { status: 400 })
    }
  }
  if (departmentId) {
    const dept = await prisma.department.findFirst({
      where: { id: departmentId, organizationId: device.organizationId },
    })
    if (!dept) {
      return NextResponse.json({ error: "Invalid departmentId" }, { status: 400 })
    }
  }

  // ── Resolve reporter (first active admin in org) ──────────────────────────
  // Issue.reportedById is a required FK referencing User. External device reports
  // use the org's first active admin as the reporter; externalDeviceId annotates
  // the issue as device-submitted.
  const reporter = await prisma.user.findFirst({
    where:   { organizationId: device.organizationId, role: "ADMIN", isActive: true },
    orderBy: { createdAt: "asc" },
    select:  { id: true },
  })
  if (!reporter) {
    await prisma.externalDeviceEvent.create({
      data: {
        deviceId:        device.id,
        organizationId:  device.organizationId,
        idempotencyKey,
        payload:         body as object,
        outcome:         "ERROR",
        errorMessage:    "No active admin in organization",
        ipAddress:       ip,
      },
    })
    return NextResponse.json({ error: "Organization configuration error" }, { status: 500 })
  }

  // ── Create issue + audit event atomically ────────────────────────────────
  // Both writes happen in a single transaction. If externalDeviceEvent.create
  // throws P2002 (concurrent request with the same idempotency key), the
  // entire transaction rolls back — including issue.create — so no orphan
  // issue is left in the database. The outer catch re-fetches the winning
  // event to return the correct issue ID.
  let issue: { id: string }
  try {
    issue = await prisma.$transaction(async (tx) => {
      const newIssue = await tx.issue.create({
        data: {
          title,
          description:      body.description?.trim() ?? null,
          status:           "OPEN",
          priority,
          category,
          organizationId:   device.organizationId,
          locationId:       locationId ?? null,
          departmentId:     departmentId ?? null,
          reportedById:     reporter.id,
          externalDeviceId: device.id,
        },
      })
      await tx.externalDeviceEvent.create({
        data: {
          deviceId:        device.id,
          organizationId:  device.organizationId,
          idempotencyKey,
          payload:         body as object,
          createdIssueId:  newIssue.id,
          outcome:         "SUCCESS",
          ipAddress:       ip,
        },
      })
      return newIssue
    })
  } catch (err) {
    if (isUniqueViolation(err)) {
      // The winning concurrent request already committed both issue and event.
      // Re-fetch to return the correct issue ID (our transaction was rolled back).
      const existing = await prisma.externalDeviceEvent.findUnique({
        where: { deviceId_idempotencyKey: { deviceId: device.id, idempotencyKey } },
      })
      return NextResponse.json(
        { ok: true, issueId: existing?.createdIssueId ?? null, duplicate: true },
        { status: 200 },
      )
    }
    await prisma.externalDeviceEvent.create({
      data: {
        deviceId:        device.id,
        organizationId:  device.organizationId,
        idempotencyKey:  `${idempotencyKey}-err-${Date.now()}`,
        payload:         body as object,
        outcome:         "ERROR",
        errorMessage:    String(err),
        ipAddress:       ip,
      },
    }).catch(() => undefined)
    return NextResponse.json({ error: "Failed to create issue" }, { status: 500 })
  }

  // Audit trail: record issue creation by external device (fire-and-forget)
  writeAuditEvent({
    issueId:        issue.id,
    organizationId: device.organizationId,
    eventType:      "CREATED",
    actorName:      device.name,
    actorType:      "SYSTEM",
    description:    `Incident reported by external device: ${device.name}`,
    newValue:       title,
  }).catch(() => {/* non-critical */})

  // Update heartbeat and last IP address (fire-and-forget — don't block response)
  prisma.externalDevice.update({
    where: { id: device.id },
    data:  { lastHeartbeatAt: new Date(), lastIpAddress: ip },
  }).catch(() => undefined)

  // ── Auto-routing + assignee notification (fire-and-forget) ──────────────
  void (async () => {
    try {
      const routing = await autoRouteIssue({
        organizationId: device.organizationId,
        category,
        priority,
        locationId:   locationId ?? null,
        departmentId: departmentId ?? null,
      })
      if (routing.userId) {
        await prisma.issue.update({
          where: { id: issue.id },
          data:  { assignedToId: routing.userId },
        })
        writeAuditEvent({
          issueId:        issue.id,
          organizationId: device.organizationId,
          eventType:      routing.ruleName ? "ROUTED" : "ASSIGNED",
          actorName:      "System",
          actorType:      "SYSTEM",
          description:    routing.ruleName
            ? `Auto-routed via rule "${routing.ruleName}"`
            : "Assigned to on-call responder",
          newValue:       routing.userId,
        }).catch(() => {/* non-critical */})
        await prisma.notification.create({
          data: {
            userId:         routing.userId,
            organizationId: device.organizationId,
            issueId:        issue.id,
            type:           "ISSUE_ASSIGNED",
            title:          "New Issue Assigned",
            message:        routing.ruleName
              ? `Auto-routed to you via rule "${routing.ruleName}": ${title}`
              : `You've been assigned issue: ${title}`,
          },
        })
        void sendPushNotification(
          routing.userId,
          "New Issue Assigned",
          routing.ruleName
            ? `Auto-routed via "${routing.ruleName}": ${title}`
            : `You've been assigned: ${title}`,
          { url: `/issues/${issue.id}`, issueId: issue.id },
        )
      }

      // Custom notification rules
      const org = await prisma.organization.findUnique({
        where:  { id: device.organizationId },
        select: { notificationRulesConfig: true },
      })
      const rules = parseNotificationRules(org?.notificationRulesConfig)
      if (rules.length > 0) {
        void dispatchNotificationRules({
          id:             issue.id,
          title,
          priority,
          category,
          locationId:     locationId ?? null,
          departmentId:   departmentId ?? null,
          organizationId: device.organizationId,
        }, rules)
      }
    } catch (err) {
      console.error("[ext/v1/report] Post-create dispatch failed for issue", issue.id, err)
    }
  })()

  return NextResponse.json({ ok: true, issueId: issue.id }, { status: 201 })
}
