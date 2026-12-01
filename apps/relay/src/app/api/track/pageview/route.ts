import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { createHash } from "crypto"

export const dynamic = "force-dynamic"

const BOT_RE = /bot|crawler|spider|scanner|preview|security|validator|archiver|bytespider|facebookexternal|whatsapp|slack|telegram|discord|python|ruby|curl|wget|java\/|go-http|axios|node-fetch|check|probe|monitor|pingdom|uptimerobot|HeadlessChrome|PhantomJS|Puppeteer|Playwright|Selenium/i

const DEMO_PAGES = new Set(["/demo", "/demo-video", "/book-demo", "/"])

function parseBrowser(ua: string): string {
  if (/Edg\//i.test(ua))              return "Edge"
  if (/OPR\/|Opera/i.test(ua))        return "Opera"
  if (/Firefox\//i.test(ua))          return "Firefox"
  if (/Chrome\//i.test(ua))           return "Chrome"
  if (/Safari\//i.test(ua))           return "Safari"
  return "Other"
}

function parseDevice(ua: string): string {
  if (/Mobi|Android|iPhone|iPod/i.test(ua)) return "mobile"
  if (/iPad|Tablet/i.test(ua))              return "tablet"
  return "desktop"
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
      page?: string; referrer?: string
      utmSource?: string; utmMedium?: string; utmCampaign?: string
      utmContent?: string; utmTerm?: string; trackingToken?: string
    }
    try {
      body = await req.json() as typeof body
    } catch {
      return NextResponse.json({ ok: false }, { status: 400 })
    }

    const page      = normalizePage(body.page ?? "/")
    const isDemoPage = DEMO_PAGES.has(page)

    prisma.websiteVisit.create({
      data: {
        visitorId, sessionId, page, isDemoPage,
        referrer:      normalizeReferrer(body.referrer ?? null),
        utmSource:     body.utmSource   ?? null,
        utmMedium:     body.utmMedium   ?? null,
        utmCampaign:   body.utmCampaign ?? null,
        utmContent:    body.utmContent  ?? null,
        utmTerm:       body.utmTerm     ?? null,
        country, region, city,
        deviceType:    parseDevice(ua),
        browser:       parseBrowser(ua),
        trackingToken: body.trackingToken ?? null,
        isBot:         false,
      },
    }).catch((err) => console.error("[track/pageview]", err))

    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error("[track/pageview] error:", err)
    return NextResponse.json({ ok: true })
  }
}
