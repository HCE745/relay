export const dynamic = "force-dynamic"

// POST /api/ext/v1/heartbeat
//
// Dedicated device heartbeat endpoint. Updates lastHeartbeatAt and lastIpAddress
// without creating an issue. Used by integration packages to maintain device
// connectivity tracking independent of issue creation.
//
// Authentication: Bearer token (same as /api/ext/v1/report).
// Body: optional { softwareVersion, integrationPackage, capabilities }
// Response: { ok, deviceId, name, online, softwareVersion, integrationPackage }

import { NextRequest, NextResponse } from "next/server"
import { compare } from "bcryptjs"
import { prisma } from "@/lib/prisma"
import { normalizeCredential, computeCredentialIndex } from "@/lib/credential-hmac"
import { getIP } from "@/lib/ratelimit"

const LATEST_VERSIONS: Record<string, string> = {
  "WINCC_UNIFIED_CWC": "1.0.0",
  "EDGE_GATEWAY":      "1.0.0",
  "NODE_RED":          "1.0.0",
  "IGNITION":          "1.0.0",
  "TULIP":             "1.0.0",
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

  let tokenIndex: string
  try {
    tokenIndex = computeCredentialIndex(normalizeCredential(rawToken))
  } catch {
    return NextResponse.json({ error: "Invalid device token" }, { status: 401 })
  }

  const device = await prisma.externalDevice.findUnique({
    where: { tokenIndex },
    select: {
      id: true,
      name: true,
      isActive: true,
      tokenHash: true,
      organizationId: true,
      integrationPackage: true,
      softwareVersion: true,
      lastHeartbeatAt: true,
      organization: { select: { subscriptionStatus: true } },
    },
  })

  if (!device) {
    return NextResponse.json({ error: "Invalid device token" }, { status: 401 })
  }
  if (!device.isActive) {
    return NextResponse.json({ error: "Device is inactive" }, { status: 403 })
  }

  const tokenValid = await compare(rawToken, device.tokenHash)
  if (!tokenValid) {
    return NextResponse.json({ error: "Invalid device token" }, { status: 401 })
  }

  const sub = device.organization.subscriptionStatus
  if (sub === "canceled" || sub === "suspended" || sub === "expired") {
    return NextResponse.json({ error: "Organization subscription inactive" }, { status: 403 })
  }

  const ip = getIP(req)

  // Optional body fields that update device metadata
  let body: {
    softwareVersion?: string
    integrationPackage?: string
    capabilities?: unknown[]
  } = {}
  try {
    const text = await req.text()
    if (text) body = JSON.parse(text) as typeof body
  } catch {
    // empty body is fine
  }

  const updateData: Record<string, unknown> = {
    lastHeartbeatAt: new Date(),
    lastIpAddress: ip,
  }
  if (body.softwareVersion)    updateData.softwareVersion = body.softwareVersion
  if (body.integrationPackage) updateData.integrationPackage = body.integrationPackage
  if (Array.isArray(body.capabilities)) updateData.capabilities = body.capabilities

  await prisma.externalDevice.update({
    where: { id: device.id },
    data: updateData,
  })

  const pkg = (body.integrationPackage ?? device.integrationPackage ?? "").toUpperCase()
  const currentVersion = body.softwareVersion ?? device.softwareVersion ?? null
  const latestVersion  = LATEST_VERSIONS[pkg] ?? null
  const updateAvailable = currentVersion && latestVersion
    ? currentVersion !== latestVersion
    : false

  return NextResponse.json({
    ok: true,
    deviceId:           device.id,
    name:               device.name,
    online:             true,
    integrationPackage: body.integrationPackage ?? device.integrationPackage,
    softwareVersion:    currentVersion,
    latestVersion,
    updateAvailable,
  }, { status: 200 })
}
