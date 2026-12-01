import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { createHash } from "crypto"

export const dynamic = "force-dynamic"

const BOT_RE = /bot|crawler|spider|scanner|preview|security|validator|archiver|bytespider|facebookexternal|whatsapp|slack|telegram|discord|python|ruby|curl|wget|java\/|go-http|axios|node-fetch|check|probe|monitor|pingdom|uptimerobot|HeadlessChrome|PhantomJS|Puppeteer|Playwright|Selenium/i

const DEMO_PAGES = new Set(["/demo", "/demo-video", "/book-demo", "/"])

function parseBrowser(ua: string): string {
  if (/Edg\//i.test(ua))         return "Edge"
  if (/OPR\/|Opera/i.test(ua))   return "Opera"
  if (/Firefox\//i.test(ua))     return "Firefox"
  if (/Chrome\//i.test(ua))      return "Chrome"
  if (/Safari\//i.test(ua))      return "Safari"
  return "Other"
}

function parseDevice(ua: string): string {
  if (/Mobi|Android|iPhone|iPod/i.test(ua)) return "mobile"
  if (/iPad|Tablet/i.test(ua))              return "tablet"
  return "desktop"
}

function parseOs(ua: string): string {
  if (/Windows NT/i.test(ua))                    return "Windows"
  if (/Macintosh|Mac OS X/i.test(ua))            return "macOS"
  if (/iPhone|iPad|iPod/i.test(ua))              return "iOS"
  if (/Android/i.test(ua))                       return "Android"
  if (/CrOS/i.test(ua))                          return "Chrome OS"
  if (/Linux/i.test(ua))                         return "Linux"
  return "Other"
}

function normalizeReferrer(ref: string | null): string | null {
  if (!ref) return null
  try {
    return new URL(ref).hostname.replace(/^www\./, "")
  } catch {
    return null
  }
}

function normalizePage(url: string): string {
  try {
    const p = new URL(url).pathname.replace(/\/+$/, "") || "/"
    return p.length > 200 ? p.slice(0, 200) : p
  } catch {
    return url.length > 200 ? url.slice(0, 200) : url
  }
}

function extractHostname(url: string): string | null {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}

function detectInternal(
  req: NextRequest,
  ip: string,
): { isInternal: boolean; exclusionReason: string | null } {
  // Configured IP exclusion list
  const internalIps = (process.env.INTERNAL_IPS ?? "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean)
  if (internalIps.includes(ip)) {
    return { isInternal: true, exclusionReason: "internal_ip" }
  }

  const cookieHeader = req.headers.get("cookie") ?? ""

  // Persistent browser opt-out
  if (cookieHeader.includes("relay_internal=1")) {
    return { isInternal: true, exclusionReason: "opted_out" }
  }

  // Authenticated session (customers + CRM users share the same cookie name)
  if (/(?:^|;\s*)session=/.test(cookieHeader)) {
    return { isInternal: true, exclusionReason: "authenticated_session" }
  }

  // Vercel preview deployments (not production)
  const host = req.headers.get("host") ?? ""
  if (host.endsWith(".vercel.app")) {
    return { isInternal: true, exclusionReason: "preview_deployment" }
  }

  return { isInternal: false, exclusionReason: null }
}

export async function POST(req: NextRequest) {
  try {
    const ua = req.headers.get("user-agent") ?? ""
    if (BOT_RE.test(ua)) return NextResponse.json({ ok: true })

    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      req.headers.get("x-real-ip") ??
      "unknown"

    const country = req.headers.get("x-vercel-ip-country") ?? null
    const region  = req.headers.get("x-vercel-ip-country-region") ?? null
    const rawCity = req.headers.get("x-vercel-ip-city")
    const city    = rawCity ? decodeURIComponent(rawCity) : null

    const today     = new Date().toISOString().slice(0, 10)
    const hour      = new Date().toISOString().slice(0, 13)
    const visitorId = createHash("sha256").update(`${ip}:${ua}:${today}`).digest("hex").slice(0, 32)
    const sessionId = createHash("sha256").update(`${ip}:${ua}:${hour}`).digest("hex").slice(0, 32)

    let body: {
      page?: string; referrer?: string; previousPage?: string
      utmSource?: string; utmMedium?: string; utmCampaign?: string
      utmContent?: string; utmTerm?: string; trackingToken?: string
    }
    try {
      body = await req.json() as typeof body
    } catch {
      return NextResponse.json({ ok: false }, { status: 400 })
    }

    const page       = normalizePage(body.page ?? "/")
    const hostname   = extractHostname(body.page ?? "")
    const isDemoPage = DEMO_PAGES.has(page)
    const { isInternal, exclusionReason } = detectInternal(req, ip)

    // Entry = first pageview of this session
    const isEntry = !(await prisma.websiteVisit.findFirst({
      where:  { sessionId },
      select: { id: true },
    }))

    const visit = await prisma.websiteVisit.create({
      data: {
        visitorId, sessionId, page, isDemoPage, hostname,
        referrer:        normalizeReferrer(body.referrer ?? null),
        previousPage:    body.previousPage ? normalizePage(body.previousPage) : null,
        utmSource:       body.utmSource   ?? null,
        utmMedium:       body.utmMedium   ?? null,
        utmCampaign:     body.utmCampaign ?? null,
        utmContent:      body.utmContent  ?? null,
        utmTerm:         body.utmTerm     ?? null,
        country, region, city,
        deviceType:      parseDevice(ua),
        browser:         parseBrowser(ua),
        os:              parseOs(ua),
        trackingToken:   body.trackingToken ?? null,
        isEntry,
        isBot:           false,
        isInternal,
        exclusionReason,
      },
      select: { id: true },
    })

    return NextResponse.json({ ok: true, visitId: visit.id })
  } catch (err) {
    console.error("[track/pageview] error:", err)
    return NextResponse.json({ ok: true })
  }
}
