// Wraps the Vercel Web Analytics REST API.
// Returns available:false for all metrics if VERCEL_TOKEN or VERCEL_PROJECT_ID
// is not set, or if the project does not have Web Analytics enabled on its plan.

const PROJECT_ID = process.env.VERCEL_PROJECT_ID ?? ""
const TOKEN      = process.env.VERCEL_TOKEN       ?? ""
const TEAM_ID    = process.env.VERCEL_TEAM_ID     ?? "team_i6ryjLUO1IA79lR3eClG8o0H"

export type VercelAnalyticsResult = {
  available:    boolean
  pageviews:    number | null
  visitors:     number | null
  timeseries:   Array<{ date: string; pageviews: number; visitors: number }> | null
  topPages:     Array<{ page: string; pageviews: number }> | null
  topReferrers: Array<{ referrer: string; pageviews: number }> | null
  topCountries: Array<{ country: string; pageviews: number }> | null
}

const EMPTY: VercelAnalyticsResult = {
  available: false, pageviews: null, visitors: null,
  timeseries: null, topPages: null, topReferrers: null, topCountries: null,
}

export async function getVercelAnalytics(from: string, to: string): Promise<VercelAnalyticsResult> {
  if (!TOKEN || !PROJECT_ID) return EMPTY

  const base = `https://vercel.com/api/web-analytics/${PROJECT_ID}`
  const qs   = `?from=${from}&to=${to}&teamId=${TEAM_ID}`

  async function get(path: string) {
    try {
      const res = await fetch(`${base}${path}${qs}`, {
        headers: { Authorization: `Bearer ${TOKEN}` },
        next:    { revalidate: 300 },
      })
      if (!res.ok) return null
      return res.json()
    } catch {
      return null
    }
  }

  try {
    const [stats, timeseries, pages, referrers, countries] = await Promise.all([
      get("/stats"),
      get("/timeseries"),
      get("/pages"),
      get("/referrers"),
      get("/countries"),
    ])

    if (!stats) return EMPTY

    return {
      available:    true,
      pageviews:    stats.pageviews ?? null,
      visitors:     stats.visitors  ?? null,
      timeseries:   timeseries ?? null,
      topPages:     pages     ?? null,
      topReferrers: referrers ?? null,
      topCountries: countries ?? null,
    }
  } catch {
    return EMPTY
  }
}
