"use client"

import { useEffect, useRef } from "react"
import { usePathname, useSearchParams } from "next/navigation"

const SKIP_PREFIXES = ["/super-admin", "/sales", "/api", "/(dashboard)"]
const MAX_ENGAGEMENT_MS = 3_600_000

export function WebsiteTracker() {
  const pathname     = usePathname()
  const searchParams = useSearchParams()

  // Persist visitId and engagement state across renders
  const visitIdRef      = useRef<string | null>(null)
  const startMsRef      = useRef<number>(0)
  const totalEngRef     = useRef<number>(0)
  const hiddenRef       = useRef<boolean>(false)
  const prevPathnameRef = useRef<string | null>(null)

  useEffect(() => {
    if (typeof window === "undefined") return
    if (SKIP_PREFIXES.some(p => pathname.startsWith(p))) return

    const cookies = document.cookie.split(";").map(c => c.trim())

    // Respect persistent internal opt-out
    if (cookies.some(c => c === "relay_internal=1")) return

    // Skip preview deployments (non-production Vercel)
    const host = window.location.hostname
    if (host.endsWith(".vercel.app") && host !== "app.getrelay.software") return

    const previousPage = prevPathnameRef.current ?? undefined
    const utmSource    = searchParams.get("utm_source")   ?? undefined
    const utmMedium    = searchParams.get("utm_medium")   ?? undefined
    const utmCampaign  = searchParams.get("utm_campaign") ?? undefined
    const utmContent   = searchParams.get("utm_content")  ?? undefined
    const utmTerm      = searchParams.get("utm_term")     ?? undefined

    const trackingToken = cookies.find(c => c.startsWith("relay_track="))?.split("=")[1] ?? undefined

    // Reset engagement counters for this page
    visitIdRef.current  = null
    startMsRef.current  = Date.now()
    totalEngRef.current = 0
    hiddenRef.current   = document.hidden

    fetch("/api/track/pageview", {
      method:    "POST",
      headers:   { "Content-Type": "application/json" },
      body:      JSON.stringify({
        page: window.location.href, referrer: document.referrer || undefined,
        previousPage, utmSource, utmMedium, utmCampaign, utmContent, utmTerm, trackingToken,
      }),
      keepalive: true,
    })
      .then(r => r.ok ? r.json() : null)
      .then((d: { visitId?: string } | null) => {
        if (d?.visitId) visitIdRef.current = d.visitId
      })
      .catch(() => null)

    function sendEngagement() {
      const vid = visitIdRef.current
      if (!vid) return
      const ms = Math.min(
        totalEngRef.current + (hiddenRef.current ? 0 : Date.now() - startMsRef.current),
        MAX_ENGAGEMENT_MS,
      )
      if (ms <= 0) return
      navigator.sendBeacon(
        "/api/track/engagement",
        JSON.stringify({ visitId: vid, engagementMs: ms }),
      )
    }

    function onVisibilityChange() {
      const now = Date.now()
      if (document.hidden) {
        if (!hiddenRef.current) {
          totalEngRef.current += now - startMsRef.current
          hiddenRef.current = true
        }
        sendEngagement()
      } else {
        startMsRef.current = now
        hiddenRef.current  = false
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange)
    window.addEventListener("beforeunload", sendEngagement)

    // Record this page as the previous page for the next navigation
    prevPathnameRef.current = pathname

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange)
      window.removeEventListener("beforeunload", sendEngagement)
      sendEngagement()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, searchParams])

  return null
}
