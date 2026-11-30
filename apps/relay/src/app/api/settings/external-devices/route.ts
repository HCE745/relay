export const dynamic = "force-dynamic"

import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { randomBytes } from "crypto"
import { hash } from "bcryptjs"
import { prisma } from "@/lib/prisma"
import { getSession } from "@/lib/session"
import { normalizeCredential, computeCredentialIndex } from "@/lib/credential-hmac"

// GET /api/settings/external-devices — list all external devices for the org
export async function GET(_req: NextRequest) {
  const session = await getSession()
  if (!session)                     return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "ADMIN")     return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const devices = await prisma.externalDevice.findMany({
    where:   { organizationId: session.organizationId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, name: true, description: true, deviceType: true,
      locationId: true, departmentId: true, stationId: true,
      permittedCategories: true, rateLimitPerMinute: true,
      isActive: true, createdAt: true, revokedAt: true,
      location:   { select: { id: true, name: true } },
      department: { select: { id: true, name: true } },
      _count:     { select: { events: true } },
    },
  })

  return NextResponse.json({ devices })
}

// POST /api/settings/external-devices — register a new external device, returns raw token ONCE
export async function POST(req: NextRequest) {
  const session = await getSession()
  if (!session)                     return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "ADMIN")     return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const body = await req.json() as {
    name?:                string
    description?:         string
    deviceType?:          string
    locationId?:          string | null
    departmentId?:        string | null
    stationId?:           string | null
    permittedCategories?: string[]
    rateLimitPerMinute?:  number
  }

  if (!body.name?.trim()) {
    return NextResponse.json({ error: "name is required" }, { status: 400 })
  }

  const validTypes = ["BUTTON", "ANDON", "GATEWAY", "MES", "TIME_CLOCK", "OTHER"]
  const deviceType = validTypes.includes(body.deviceType ?? "") ? body.deviceType! : "OTHER"

  // Validate FK references belong to org
  if (body.locationId) {
    const loc = await prisma.location.findFirst({
      where: { id: body.locationId, organizationId: session.organizationId },
    })
    if (!loc) return NextResponse.json({ error: "Invalid locationId" }, { status: 400 })
  }
  if (body.departmentId) {
    const dept = await prisma.department.findFirst({
      where: { id: body.departmentId, organizationId: session.organizationId },
    })
    if (!dept) return NextResponse.json({ error: "Invalid departmentId" }, { status: 400 })
  }

  const rawToken   = randomBytes(32).toString("hex")
  const tokenIndex = computeCredentialIndex(normalizeCredential(rawToken))
  const tokenHash  = await hash(rawToken, 12)

  const device = await prisma.externalDevice.create({
    data: {
      organizationId:      session.organizationId,
      name:                body.name.trim(),
      description:         body.description?.trim() ?? null,
      deviceType,
      locationId:          body.locationId   ?? null,
      departmentId:        body.departmentId ?? null,
      stationId:           body.stationId    ?? null,
      tokenIndex,
      tokenHash,
      permittedCategories: body.permittedCategories ?? [],
      rateLimitPerMinute:  body.rateLimitPerMinute ?? 60,
    },
  })

  // Raw token returned ONCE — not stored; admin must copy it now
  return NextResponse.json(
    { ok: true, deviceId: device.id, token: rawToken },
    { status: 201 },
  )
}
