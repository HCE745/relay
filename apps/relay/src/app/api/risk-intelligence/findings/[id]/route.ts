/**
 * GET /api/risk-intelligence/findings/[id]
 * Returns a single finding with full evidence chain, history events, and active actions.
 */

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  if (session.role === "SUPERVISOR") {
    return NextResponse.json({ error: "Supervisor-scoped access not yet available." }, { status: 403 })
  }

  const { id } = await params

  const finding = await prisma.riskFinding.findFirst({
    where: { id, organizationId: session.organizationId },
    include: {
      evidence:      { orderBy: { capturedAt: "desc" } },
      actions:       { orderBy: { createdAt: "desc" } },
      historyEvents: { orderBy: { createdAt: "asc" } },
    },
  })

  if (!finding) return NextResponse.json({ error: "Not found" }, { status: 404 })

  return NextResponse.json({ finding })
}
