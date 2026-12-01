import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getSalesSession } from "@/lib/sales-auth"

export const dynamic = "force-dynamic"

export async function POST(req: NextRequest) {
  const session = await getSalesSession()
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  // Retrospective exclusion (by visitId/sessionId) is a data-modifying action
  // restricted to managers and super admins. All CRM users retain the ability
  // to exclude their own browsers via /api/track/internal-opt-out.
  if (!session.isManager) {
    return NextResponse.json({ error: "Forbidden — manager or admin required" }, { status: 403 })
  }

  let body: { visitId?: string; sessionId?: string }
  try {
    body = await req.json() as typeof body
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 })
  }

  const { visitId, sessionId } = body
  if (!visitId && !sessionId) {
    return NextResponse.json({ error: "visitId or sessionId required" }, { status: 400 })
  }

  const where = visitId ? { id: visitId } : { sessionId }

  const { count } = await prisma.websiteVisit.updateMany({
    where,
    data: { isInternal: true, exclusionReason: "manual_exclusion" },
  })

  return NextResponse.json({ ok: true, updated: count })
}
