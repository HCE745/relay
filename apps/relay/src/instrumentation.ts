import * as Sentry from "@sentry/nextjs"

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("../sentry.server.config")

    // Seed audit events for any isDemo orgs that have issues but no audit history.
    // Runs once per cold start; idempotent — skips orgs that already have events.
    const { seedAllDemoOrgsOnStartup } = await import("./lib/audit-event-backfill")
    void seedAllDemoOrgsOnStartup()
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config")
  }
}

// Automatically capture all App Router request errors (Next.js 15+)
export const onRequestError = Sentry.captureRequestError
