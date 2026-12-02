import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { createHash } from "crypto"

export const dynamic = "force-dynamic"

// Allowed origins for cross-origin tracking requests (marketing site)
const ALLOWED_ORIGINS = new Set([
  "https://getrelay.software",
  "https://www.getrelay.software",
])

// When source=app, only these routes are legitimate public marketing pages to track
const APP_ALLOWED_PAGES = new Set([
  "/",
  "/demo",
  "/demo-video",
  "/book-demo",
  "/tour",
  "/subscribe",
  "/register",
  "/onboarding",
])

const BOT_RE = /bot|crawler|spider|scanner|preview|security|validator|archiver|bytespider|facebookexternal|whatsapp|slack|telegram|discord|python|ruby|curl|wget|java\/|go-http|axios|node-fetch|check|probe|monitor|pingdom|uptimerobot|HeadlessChrome|PhantomJS|Puppeteer|Playwright|Selenium/i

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

function detectSource(hostname: string | null, origin: string | null): "marketing_site" | "app" | "unknown" {
  const h = hostname ?? ""
  if (h === "getrelay.software" || h === "www.getrelay.software") return "marketing_site"
  if (origin && ALLOWED_ORIGINS.has(origin)) return "marketing_site"
  if (h === "app.getrelay.software") return "app"
  if (h === "") return "unknown"
  return "unknown"
}

function detectInternal(
  req: NextRequest,
  ip: string,
  source: string,
  page: string,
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

  // Persistent browser opt-out (set by CRM exclusion toggle)
  if (cookieHeader.includes("relay_internal=1")) {
    return { isInternal: true, exclusionReason: "opted_out" }
  }

  // For app.getrelay.software: treat authenticated sessions as internal
  // The Relay session cookie is named "session"
  if (source === "app" && /(?:^|;\s*)session=/.test(cookieHeader)) {
    return { isInternal: true, exclusionReason: "authenticated_session" }
  }

  // For app source: only allowed public pages pass through
  if (source === "app") {
    const basePage = page.split("?")[0] ?? ""
    const isAllowed = APP_ALLOWED_PAGES.has(basePage) ||
      basePage.startsWith("/onboarding") ||
      basePage.startsWith("/report/") ||
      basePage.startsWith("/survey/") ||
      basePage === "/subscribe"
    if (!isAllowed) {
      return { isInternal: true, exclusionReason: "app_internal_route" }
    }
  }

  // Vercel preview deployments (not production)
  const host = req.headers.get("host") ?? ""
  if (host.endsWith(".vercel.app")) {
    return { isInternal: true, exclusionReason: "preview_deployment" }
  }

  return { isInternal: false, exclusionReason: null }
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin")
  const cors = corsHeaders(origin)

  try {
    const ua = req.headers.get("user-agent") ?? ""
    if (BOT_RE.test(ua)) return NextResponse.json({ ok: true }, { headers: cors })

    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      req.headers.get("x-real-ip") ??
      "unknown"

    const country = req.headers.get("x-vercel-ip-country") ?? null
    const region  = req.headers.get("x-vercel-ip-country-region") ?? null
    const rawCity = req.headers.get("x-vercel-ip-city")
    const city    = rawCity ? decodeURIComponent(rawCity) : null
    const latRaw  = req.headers.get("x-vercel-ip-latitude")
    const lonRaw  = req.headers.get("x-vercel-ip-longitude")
    const lat     = latRaw  ? parseFloat(latRaw)  : null
    const lon     = lonRaw  ? parseFloat(lonRaw)  : null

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
      return NextResponse.json({ ok: false }, { status: 400, headers: cors })
    }

    const page       = normalizePage(body.page ?? "/")
    const hostname   = extractHostname(body.page ?? "")
    const source     = detectSource(hostname, origin)
    const isDemoPage = ["/demo", "/demo-video", "/book-demo", "/"].includes(page)
    const { isInternal, exclusionReason } = detectInternal(req, ip, source, page)

    // Entry = first pageview of this session
    const isEntry = !(await prisma.websiteVisit.findFirst({
      where:  { sessionId },
      select: { id: true },
    }))

    const visit = await prisma.websiteVisit.create({
      data: {
        visitorId, sessionId, page, isDemoPage, hostname, source,
        referrer:        normalizeReferrer(body.referrer ?? null),
        previousPage:    body.previousPage ? normalizePage(body.previousPage) : null,
        utmSource:       body.utmSource   ?? null,
        utmMedium:       body.utmMedium   ?? null,
        utmCampaign:     body.utmCampaign ?? null,
        utmContent:      body.utmContent  ?? null,
        utmTerm:         body.utmTerm     ?? null,
        country, region, city,
        lat:             (lat != null && !isNaN(lat)) ? lat : null,
        lon:             (lon != null && !isNaN(lon)) ? lon : null,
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

    // Fire async org/ASN enrichment — do not await (keeps response fast)
    if (!isInternal && ip !== "unknown") {
      const enrichUrl = new URL("/api/track/enrich", req.url)
      fetch(enrichUrl.toString(), {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visitId: visit.id, ip, lat, lon, country, region, city }),
      }).catch(() => {})
    }

    return NextResponse.json({ ok: true, visitId: visit.id }, { headers: cors })
  } catch (err) {
    console.error("[track/pageview] error:", err)
    return NextResponse.json({ ok: true }, { headers: cors })
  }
}
