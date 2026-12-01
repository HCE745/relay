import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

const ALLOWED_ORIGINS = new Set([
  "https://getrelay.software",
  "https://www.getrelay.software",
])

const MAX_ENGAGEMENT_MS = 3_600_000 // 1 hour cap

function corsHeaders(origin: string | null): HeadersInit {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {}
  return {
    "Access-Control-Allow-Origin":  origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  }
}

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin")
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    return new NextResponse(null, { status: 204, headers: corsHeaders(origin) })
  }
  return new NextResponse(null, { status: 204 })
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin")
  const cors = corsHeaders(origin)

  try {
    let body: { visitId?: string; engagementMs?: number }
    try {
      body = await req.json() as typeof body
    } catch {
      return NextResponse.json({ ok: false }, { status: 400, headers: cors })
    }

    const { visitId, engagementMs } = body
    if (!visitId || typeof engagementMs !== "number" || engagementMs <= 0) {
      return NextResponse.json({ ok: true }, { headers: cors })
    }

    const capped = Math.min(Math.round(engagementMs), MAX_ENGAGEMENT_MS)

    // Only increase — never decrease already-recorded engagement
    await prisma.$executeRaw`
      UPDATE "WebsiteVisit"
      SET "engagementMs" = ${capped}
      WHERE "id" = ${visitId} AND "engagementMs" < ${capped}
    `

    return NextResponse.json({ ok: true }, { headers: cors })
  } catch (err) {
    console.error("[track/engagement]", err)
    return NextResponse.json({ ok: true }, { headers: cors })
  }
}
