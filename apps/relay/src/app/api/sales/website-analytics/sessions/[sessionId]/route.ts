import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getSalesSession } from "@/lib/sales-auth"

export const dynamic = "force-dynamic"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
) {
  const session = await getSalesSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { sessionId } = await params

  const visits = await prisma.websiteVisit.findMany({
    where:   { sessionId, isInternal: false, isBot: false },
    orderBy: { createdAt: "asc" },
    select:  {
      id: true, page: true, referrer: true, country: true, city: true, region: true,
      deviceType: true, browser: true, os: true, engagementMs: true,
      utmSource: true, utmMedium: true, utmCampaign: true, utmContent: true, utmTerm: true,
      trackingToken: true, isDemoPage: true, isEntry: true, previousPage: true,
      hostname: true, createdAt: true,
    },
  })

  return NextResponse.json({ sessionId, visits })
}
