import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getSession } from "@/lib/session"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const session = await getSession()
  if (!session?.superAdmin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const prospectId = searchParams.get("prospectId")
  if (!prospectId) return NextResponse.json({ error: "prospectId required" }, { status: 400 })

  const linkClicks = await prisma.linkClick.findMany({
    where:   { prospectId },
    include: {
      contact:  { select: { id: true, name: true, email: true } },
      crmEmail: { select: { id: true, subject: true, sentAt: true } },
    },
    orderBy: { firstClickedAt: "desc" },
    take:    50,
  })

  return NextResponse.json({
    prospectId,
    linkClicks: linkClicks.map(c => ({
      id:             c.id,
      token:          c.token,
      clickCount:     c.clickCount,
      firstClickedAt: c.firstClickedAt,
      lastClickedAt:  c.lastClickedAt,
      destinationUrl: c.destinationUrl,
      isBotSuspected: c.isBotSuspected,
      contact:        c.contact,
      emailSubject:   c.crmEmail?.subject ?? null,
      emailSentAt:    c.crmEmail?.sentAt  ?? null,
    })),
  })
}
