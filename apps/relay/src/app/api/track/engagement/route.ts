import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

const MAX_ENGAGEMENT_MS = 3_600_000 // 1 hour cap

export async function POST(req: NextRequest) {
  try {
    let body: { visitId?: string; engagementMs?: number }
    try {
      body = await req.json() as typeof body
    } catch {
      return NextResponse.json({ ok: false }, { status: 400 })
    }

    const { visitId, engagementMs } = body
    if (!visitId || typeof engagementMs !== "number" || engagementMs <= 0) {
      return NextResponse.json({ ok: true })
    }

    const capped = Math.min(Math.round(engagementMs), MAX_ENGAGEMENT_MS)

    // Only increase — never decrease already-recorded engagement
    await prisma.$executeRaw`
      UPDATE "WebsiteVisit"
      SET "engagementMs" = ${capped}
      WHERE "id" = ${visitId} AND "engagementMs" < ${capped}
    `

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[track/engagement]", err)
    return NextResponse.json({ ok: true })
  }
}
