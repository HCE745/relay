import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getSalesSession } from "@/lib/sales-auth"

export const dynamic = "force-dynamic"

// POST /api/sales/website-analytics/org-match
// CRM matching for IP-identified organizations.
// Actions: confirm | reject | clear
// All CRM users may confirm/reject. Creating a prospect uses existing CRM flows.

export async function POST(req: NextRequest) {
  const session = await getSalesSession()
  if (!session) return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  let body: {
    action:     "confirm" | "reject" | "clear"
    ipPrefix:   string
    prospectId?: string
  }
  try {
    body = await req.json() as typeof body
  } catch {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 })
  }

  const { action, ipPrefix, prospectId } = body
  if (!ipPrefix) return NextResponse.json({ error: "ipPrefix required" }, { status: 400 })

  const salesUserId = session.salesUserId === "sa" ? null : session.salesUserId
  const now         = new Date()

  if (action === "confirm") {
    if (!prospectId) return NextResponse.json({ error: "prospectId required for confirm" }, { status: 400 })
    const prospect = await prisma.prospect.findUnique({ where: { id: prospectId }, select: { id: true, companyName: true } })
    if (!prospect) return NextResponse.json({ error: "Prospect not found" }, { status: 404 })

    const updated = await prisma.ipEnrichmentCache.update({
      where: { ipPrefix },
      data: {
        matchedProspectId: prospectId,
        matchStatus:       "confirmed",
        matchedBy:         salesUserId,
        matchedAt:         now,
      },
      select: { id: true, ipOrg: true, matchStatus: true, matchedProspectId: true },
    })
    return NextResponse.json({ ok: true, record: updated })
  }

  if (action === "reject") {
    const updated = await prisma.ipEnrichmentCache.update({
      where: { ipPrefix },
      data: {
        matchedProspectId: null,
        matchStatus:       "rejected",
        matchedBy:         salesUserId,
        matchedAt:         now,
      },
      select: { id: true, matchStatus: true },
    })
    return NextResponse.json({ ok: true, record: updated })
  }

  if (action === "clear") {
    const updated = await prisma.ipEnrichmentCache.update({
      where: { ipPrefix },
      data: {
        matchedProspectId: null,
        matchStatus:       null,
        matchedBy:         null,
        matchedAt:         null,
      },
      select: { id: true, matchStatus: true },
    })
    return NextResponse.json({ ok: true, record: updated })
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 })
}
