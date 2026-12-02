/**
 * IP enrichment service — server-side only.
 * Uses IPinfo Lite API (free, unlimited, commercial OK with attribution) when IPINFO_TOKEN is set.
 * Lite provides: ASN number, org name, org domain, country. City/region/coords come from Vercel headers.
 * Caches results by /24 prefix in IpEnrichmentCache with a 7-day TTL.
 * Never stores raw IP addresses.
 * Attribution: Organization data powered by IPinfo (https://ipinfo.io)
 */

import { prisma } from "@/lib/prisma"

// Known hosting / cloud providers — visitors from these are "unidentified"
const HOSTING_PATTERNS = [
  /\b(amazon|aws|ec2|lightsail)\b/i,
  /\b(google|gcp|google cloud|google fiber)\b/i,
  /\b(microsoft|azure)\b/i,
  /\b(digitalocean|linode|vultr|hetzner|ovh|ovhcloud|leaseweb|limelight|fastly)\b/i,
  /\b(cloudflare|akamai|fastly|cdn77|cdnetworks|limelight)\b/i,
  /\b(rackspace|softlayer|zayo|cogent|hurricane electric|he\.net|level 3|lumen|centurylink)\b/i,
  /\b(ntt|telia|telnyx|GTT|crown castle)\b/i,
  /\b(choopa|vultr|quadranet|colocrossing|psychz)\b/i,
  /\bhostname\b.*\.(aws|azure|gcp|cloud)\b/i,
]

// Known residential ISPs — visitors from these are "unidentified"
const RESIDENTIAL_PATTERNS = [
  /\b(comcast|xfinity)\b/i,
  /\b(spectrum|charter|time warner|bright house)\b/i,
  /\b(cox communications)\b/i,
  /\b(frontier communications)\b/i,
  /\b(windstream)\b/i,
  /\b(mediacom)\b/i,
  /\b(wideopen west|wow!|wow internet)\b/i,
  /\b(optimum|altice|cablevision)\b/i,
  /\b(rcn broadband)\b/i,
  /\b(consolidated communications)\b/i,
  /\b(midcontinent|midco)\b/i,
  /\b(buckeye broadband)\b/i,
  /\b(armstrong cable)\b/i,
  /\b(gvtc)\b/i,
  /\b(great plains communications)\b/i,
  /\b(tds telecom)\b/i,
  /\b(centurylink|lumen technologies)\b/i,  // residential side
  /\bat&t internet\b/i,
  /\bverizon fios\b/i,
  /\bverizon online\b/i,
]

// Known mobile carriers — confidence "low" (NAT, shared)
const MOBILE_PATTERNS = [
  /\bt-mobile\b/i,
  /\bverizon wireless\b/i,
  /\bat&t mobility\b/i,
  /\bsprint\b/i,
  /\bus cellular\b/i,
  /\bboost mobile\b/i,
  /\bcricket wireless\b/i,
  /\bmetro by t-mobile\b/i,
  /\btmobile\b/i,
]

// Known VPN providers — visitors are "unidentified"
const VPN_PATTERNS = [
  /\b(nordvpn|expressvpn|mullvad|protonvpn|proton vpn|surfshark|private internet access|ipvanish|cyberghost|hotspot shield|tunnelbear|windscribe|purevpn)\b/i,
  /\bvpn\b.*\b(server|service|provider)\b/i,
]

export type NetworkType = "corporate" | "residential" | "mobile" | "hosting" | "vpn" | "unknown"
export type OrgConfidence = "high" | "medium" | "low" | "unidentified"

export interface EnrichmentResult {
  rawOrg:        string | null
  asn:           string | null
  asnOrg:        string | null
  ipOrg:         string | null
  networkType:   NetworkType
  orgConfidence: OrgConfidence
  country:       string | null
  region:        string | null
  city:          string | null
  postalCode:    string | null
  lat:           number | null
  lon:           number | null
}

/** Extract /24 prefix from an IP address (first 3 octets). */
export function ipPrefix(ip: string): string | null {
  // IPv4
  const v4 = ip.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/)
  if (v4) return v4[1]!
  // IPv6 — use first 48 bits (3 groups)
  if (ip.includes(":")) {
    const full = expandIPv6(ip)
    if (full) return full.split(":").slice(0, 3).join(":")
  }
  return null
}

function expandIPv6(ip: string): string | null {
  try {
    // Simple expansion: not needed for cache key — just use first 3 groups
    const parts = ip.split(":")
    return parts.slice(0, 3).join(":")
  } catch {
    return null
  }
}

/** Classify an ASN org string into network type + confidence. */
export function classifyOrg(rawOrg: string | null): {
  ipOrg:         string | null
  networkType:   NetworkType
  orgConfidence: OrgConfidence
} {
  if (!rawOrg) return { ipOrg: null, networkType: "unknown", orgConfidence: "unidentified" }

  // Strip ASN prefix: "AS15169 Google LLC" → "Google LLC"
  const stripped = rawOrg.replace(/^AS\d+\s+/, "").trim()
  if (!stripped) return { ipOrg: null, networkType: "unknown", orgConfidence: "unidentified" }

  if (VPN_PATTERNS.some(p => p.test(stripped)))
    return { ipOrg: stripped, networkType: "vpn", orgConfidence: "unidentified" }

  if (HOSTING_PATTERNS.some(p => p.test(stripped)))
    return { ipOrg: stripped, networkType: "hosting", orgConfidence: "unidentified" }

  if (MOBILE_PATTERNS.some(p => p.test(stripped)))
    return { ipOrg: stripped, networkType: "mobile", orgConfidence: "low" }

  if (RESIDENTIAL_PATTERNS.some(p => p.test(stripped)))
    return { ipOrg: stripped, networkType: "residential", orgConfidence: "unidentified" }

  // Looks corporate if it has business entity markers
  const isCorporate =
    /\b(llc|inc|corp|co\b|ltd|limited|corporation|industries|manufacturing|systems|technologies|solutions|services|group|holdings)\b/i.test(stripped) ||
    /\bco\./i.test(stripped)

  if (isCorporate)
    return { ipOrg: stripped, networkType: "corporate", orgConfidence: "medium" }

  // Unknown — has an org name but can't classify
  return { ipOrg: stripped, networkType: "unknown", orgConfidence: "low" }
}

/** Fetch enrichment from IPinfo Lite API. Returns null if token not configured or request fails. */
async function fetchIpInfo(ip: string): Promise<Partial<EnrichmentResult> | null> {
  const token = process.env.IPINFO_TOKEN
  if (!token) return null

  // Skip private/loopback IPs
  if (/^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.|::1$|^$)/.test(ip)) return null

  try {
    // IPinfo Lite API: free, unlimited, returns ASN + org + country.
    // City/region/coords are NOT in Lite — those come from Vercel geo headers.
    const url = `https://api.ipinfo.io/lite/${encodeURIComponent(ip)}?token=${token}`
    const res = await fetch(url, {
      signal: AbortSignal.timeout(3000),
      headers: { "Accept": "application/json" },
    })
    if (!res.ok) return null

    const data = await res.json() as {
      ip?:            string
      asn?:           string   // e.g. "AS15169"
      as_name?:       string   // e.g. "Google LLC"
      as_domain?:     string   // e.g. "google.com"
      country_code?:  string   // ISO 3166-1 alpha-2, e.g. "US"
      country?:       string   // e.g. "United States"
      continent_code?: string
      continent?:     string
    }

    if (!data.as_name && !data.asn) return null

    // Reconstruct rawOrg in "AS##### OrgName" format for classifyOrg compatibility
    const rawOrg = data.asn && data.as_name
      ? `${data.asn} ${data.as_name}`
      : (data.as_name ?? null)

    const { ipOrg, networkType, orgConfidence } = classifyOrg(rawOrg)

    return {
      rawOrg,
      asn:           data.asn      ?? null,
      asnOrg:        data.as_name  ?? null,
      ipOrg,
      networkType,
      orgConfidence,
      // Lite doesn't provide city/region/postal/coords — Vercel headers are the source for these
      country:    data.country_code ?? null,
      region:     null,
      city:       null,
      postalCode: null,
      lat:        null,
      lon:        null,
    }
  } catch {
    return null
  }
}

/**
 * Get enrichment for an IP, using the cache.
 * Returns cached result if fresh; fetches and caches if stale/missing.
 * Never throws — returns null on any error.
 */
export async function getEnrichment(
  ip: string,
  vercelGeo?: { country?: string | null; region?: string | null; city?: string | null; lat?: number | null; lon?: number | null },
): Promise<EnrichmentResult | null> {
  try {
    const prefix = ipPrefix(ip)
    if (!prefix) return null

    const now = new Date()

    // Try cache first
    const cached = await prisma.ipEnrichmentCache.findUnique({ where: { ipPrefix: prefix } })
    if (cached && cached.expiresAt > now) {
      return {
        rawOrg:        cached.rawOrg,
        asn:           cached.asn,
        asnOrg:        cached.asnOrg,
        ipOrg:         cached.ipOrg,
        networkType:   (cached.networkType as NetworkType) ?? "unknown",
        orgConfidence: (cached.orgConfidence as OrgConfidence) ?? "unidentified",
        country:       cached.country,
        region:        cached.region,
        city:          cached.city,
        postalCode:    cached.postalCode,
        lat:           cached.lat,
        lon:           cached.lon,
      }
    }

    // Fetch fresh data
    const fetched = await fetchIpInfo(ip)

    // Merge Vercel geo (always accurate) with fetched data (org-enriched)
    const result: EnrichmentResult = {
      rawOrg:        fetched?.rawOrg        ?? null,
      asn:           fetched?.asn           ?? null,
      asnOrg:        fetched?.asnOrg        ?? null,
      ipOrg:         fetched?.ipOrg         ?? null,
      networkType:   fetched?.networkType   ?? "unknown",
      orgConfidence: fetched?.orgConfidence ?? "unidentified",
      country:       vercelGeo?.country  ?? fetched?.country  ?? null,
      region:        vercelGeo?.region   ?? fetched?.region   ?? null,
      city:          vercelGeo?.city     ?? fetched?.city     ?? null,
      postalCode:    fetched?.postalCode ?? null,
      lat:           vercelGeo?.lat      ?? fetched?.lat      ?? null,
      lon:           vercelGeo?.lon      ?? fetched?.lon      ?? null,
    }

    // Upsert cache (7-day TTL)
    const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
    await prisma.ipEnrichmentCache.upsert({
      where:  { ipPrefix: prefix },
      create: { id: `ipc_${prefix.replace(/[.:]/g, "_")}_${Date.now()}`, ipPrefix: prefix, ...result, enrichedAt: now, expiresAt: expires },
      update: { ...result, enrichedAt: now, expiresAt: expires },
    })

    return result
  } catch {
    return null
  }
}

/**
 * Lightweight synchronous check — returns cached enrichment only (no fetch).
 * Used in the tracking endpoint to avoid blocking the response.
 */
export async function getCachedEnrichment(
  ip: string,
): Promise<EnrichmentResult | null> {
  try {
    const prefix = ipPrefix(ip)
    if (!prefix) return null
    const cached = await prisma.ipEnrichmentCache.findUnique({ where: { ipPrefix: prefix } })
    if (!cached || cached.expiresAt < new Date()) return null
    return {
      rawOrg:        cached.rawOrg,
      asn:           cached.asn,
      asnOrg:        cached.asnOrg,
      ipOrg:         cached.ipOrg,
      networkType:   (cached.networkType as NetworkType) ?? "unknown",
      orgConfidence: (cached.orgConfidence as OrgConfidence) ?? "unidentified",
      country:       cached.country,
      region:        cached.region,
      city:          cached.city,
      postalCode:    cached.postalCode,
      lat:           cached.lat,
      lon:           cached.lon,
    }
  } catch {
    return null
  }
}

/** Confidence display label. */
export function confidenceLabel(c: OrgConfidence | null): string {
  switch (c) {
    case "high":         return "High confidence"
    case "medium":       return "Medium confidence"
    case "low":          return "Low confidence"
    case "unidentified": return "Unidentified"
    default:             return "Unknown"
  }
}

/** Network type display label. */
export function networkTypeLabel(t: NetworkType | null): string {
  switch (t) {
    case "corporate":   return "Corporate network"
    case "residential": return "Residential ISP"
    case "mobile":      return "Mobile carrier"
    case "hosting":     return "Hosting / cloud"
    case "vpn":         return "VPN"
    default:            return "Unknown network"
  }
}
