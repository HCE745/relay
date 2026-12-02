import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getEnrichment, ipPrefix } from "@/lib/ip-enrichment"

export const dynamic = "force-dynamic"

// POST /api/track/enrich
// Called fire-and-forget from /api/track/pageview after creating a visit.
// Fetches IP enrichment (org/ASN/geo) and writes it back onto the visit record.
// Not authenticated — only reachable as an internal self-call.

export async function POST(req: NextRequest) {
  try {
    const body = await req.json() as {
      visitId: string
      ip:      string
      lat?:    number | null
      lon?:    number | null
      country?: string | null
      region?:  string | null
      city?:    string | null
    }

    const { visitId, ip, lat, lon, country, region, city } = body
    if (!visitId || !ip) return NextResponse.json({ ok: false }, { status: 400 })

    const prefix = ipPrefix(ip)
    if (!prefix) return NextResponse.json({ ok: false })

    const enrichment = await getEnrichment(ip, { country, region, city, lat, lon })
    if (!enrichment) return NextResponse.json({ ok: false })

    await prisma.websiteVisit.update({
      where: { id: visitId },
      data: {
        orgHint:       enrichment.rawOrg,
        ipOrg:         enrichment.ipOrg,
        networkType:   enrichment.networkType,
        orgConfidence: enrichment.orgConfidence,
        ipPrefix:      prefix,
        postalCode:    enrichment.postalCode,
        // Only overwrite lat/lon if not already set by Vercel headers
        ...(lat == null && enrichment.lat != null ? { lat: enrichment.lat } : {}),
        ...(lon == null && enrichment.lon != null ? { lon: enrichment.lon } : {}),
      },
    })

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[track/enrich] error:", err)
    return NextResponse.json({ ok: false })
  }
}
