"use client"

import { useEffect } from "react"
import { usePathname, useSearchParams } from "next/navigation"

// Paths that should never be tracked (authenticated app sections)
const SKIP_PREFIXES = ["/super-admin", "/sales", "/api", "/(dashboard)"]

export function WebsiteTracker() {
  const pathname     = usePathname()
  const searchParams = useSearchParams()

  useEffect(() => {
    if (typeof window === "undefined") return
    if (SKIP_PREFIXES.some(p => pathname.startsWith(p))) return

    const utmSource   = searchParams.get("utm_source")   ?? undefined
    const utmMedium   = searchParams.get("utm_medium")   ?? undefined
    const utmCampaign = searchParams.get("utm_campaign") ?? undefined
    const utmContent  = searchParams.get("utm_content")  ?? undefined
    const utmTerm     = searchParams.get("utm_term")     ?? undefined

    const trackingToken = document.cookie
      .split(";")
      .map(c => c.trim())
      .find(c => c.startsWith("relay_track="))
      ?.split("=")[1] ?? undefined

    fetch("/api/track/pageview", {
      method:    "POST",
      headers:   { "Content-Type": "application/json" },
      body:      JSON.stringify({
        page:     window.location.href,
        referrer: document.referrer || undefined,
        utmSource, utmMedium, utmCampaign, utmContent, utmTerm, trackingToken,
      }),
      keepalive: true,
    }).catch(() => null)
  }, [pathname, searchParams])

  return null
}
