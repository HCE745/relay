import { NextRequest, NextResponse } from "next/server"
import { jwtVerify } from "jose"
import type { SessionPayload } from "@/lib/session"
import { checkLimit, getIP, limiters } from "@/lib/ratelimit"
import { WE_BLOCKED_PATHS } from "@/lib/wash-essentials-config"

const SECRET = new TextEncoder().encode(
  process.env.SESSION_SECRET ?? "relay-secret-key-change-in-production-32ch"
)

// Completely public — no session needed
const PUBLIC_PATHS = [
  "/login",
  "/register",
  "/api/auth",
  "/invite",
  "/api/invite",
  "/api/pwa-icon",
  "/icon",
  "/apple-icon",
  "/manifest.webmanifest",
  // Super admin login page and all SA API routes (they self-guard internally)
  "/super-admin/login",
  "/api/super-admin",
  // Sales login page + its dedicated API route
  "/sales/login",
  "/api/sales/login",
  // Sales invite — new user sets password via emailed link; must be public
  "/sales/invite",
  "/api/sales/invite",
  // Open tracking pixel + click event recording — must be reachable without login
  "/api/track",
  // Link click redirects — must be public so email recipients can follow tracked links
  "/t/",
  // Demo system — unauthenticated start + self-guarded APIs
  "/demo",
  "/tour",
  "/tour-wash",
  "/api/demo",
  // MCP server — handles its own auth via OAuth + bearer tokens
  "/api/mcp",
  // Cron jobs — called by Vercel scheduler without a session; self-guard with CRON_SECRET
  "/api/cron",
  // Stripe and other service webhooks — verified by signature, not session
  "/api/webhooks",
  // QR report submissions — public endpoint for anonymous reporters
  "/api/report",
  // Survey response submissions — public endpoint for survey respondents
  "/api/survey",
  // Customer feedback widget — public endpoint (also guarded by API key in handler)
  "/api/feedback",
  // Health check — no auth, used by uptime monitors and load balancers
  "/api/health",
  // Account deletion — required by app store policies, no login needed
  "/account/delete",
  "/api/account/delete-request",
  // Kiosk Quick Access login — employee-facing page, uses its own session mechanism
  // (relay-employee-session), not the standard admin session cookie.
  // The dashboard page handles its own auth check via /api/auth/me.
  "/kiosk",
  // Terminal reporting interface — session auth handled inside the route
  "/terminal",
  // External Device Reporting API — uses bearer token auth, not session cookies
  "/api/ext/v1",
]

// Authenticated but bypass onboarding/billing guards
const ONBOARDING_PATHS = ["/onboarding",  "/api/onboarding", "/api/ai"]
const BILLING_PATHS    = ["/billing",     "/api/billing"]

// Paths not included in the Wash Essentials product line.
// Source of truth: src/lib/wash-essentials-config.ts — do not duplicate here.
const WASH_ESSENTIALS_BLOCKED = WE_BLOCKED_PATHS
// Super admin API routes guard themselves; middleware just lets them through
const SA_API_PATHS     = ["/api/super-admin"]

// API paths excluded from global rate limiting
const RATE_LIMIT_EXEMPT = ["/api/webhooks", "/api/cron", "/monitoring-tunnel"]

// HTTP methods that modify server state (must be blocked during CRM rep impersonation)
const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])

// Sales routes always permitted even during impersonation (logout/exit paths)
const IMPERSONATION_EXEMPT_SALES = new Set([
  "/api/sales/logout",
  "/api/sales/auth/logout",
])

// Stamp the relay-vm cookie onto a successful (non-redirect) response when
// ?videomode=true or ?videomode=false is present in the URL.
function applyVideoMode(response: NextResponse, param: string | null): NextResponse {
  if (param === "true") {
    response.cookies.set("relay-vm", "1", {
      path: "/",
      maxAge: 7200,
      sameSite: "lax",
      httpOnly: false,
    })
  } else if (param === "false") {
    response.cookies.delete("relay-vm")
  }
  return response
}

export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl
  const vmParam = searchParams.get("videomode")

  // ── MCP Dynamic Client Registration fallback ──────────────────────────────
  // Claude.ai POSTs to /register (root path) for OAuth DCR. Rewrite it to the
  // actual MCP registration endpoint before any route matching fires.
  // IMPORTANT: Next.js server actions also POST to the page URL (/register)
  // but always include the `Next-Action` header. MCP DCR clients never send it.
  // Check for that header to avoid intercepting the user registration form.
  if (
    pathname === "/register" &&
    (request.method === "POST" || request.method === "OPTIONS") &&
    !request.headers.has("Next-Action")
  ) {
    console.error("[proxy] MCP DCR rewrite:", request.method, "/register → /api/mcp/oauth/register")
    return NextResponse.rewrite(new URL("/api/mcp/oauth/register", request.url))
  }

  // ── Global rate limit (500 req/min per IP) on all API routes ─────────────
  if (
    pathname.startsWith("/api/") &&
    !RATE_LIMIT_EXEMPT.some((p) => pathname.startsWith(p))
  ) {
    const blocked = await checkLimit(
      limiters.global,
      `global:${getIP(request)}`,
      "Too many requests. Please slow down.",
    )
    if (blocked) return blocked
  }

  // ── Fully public ─────────────────────────────────────────────────────────
  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    return applyVideoMode(NextResponse.next(), vmParam)
  }

  // ── Require a valid session for everything else ───────────────────────────
  const token = request.cookies.get("session")?.value
  if (!token) {
    if (pathname.startsWith("/super-admin")) {
      return NextResponse.redirect(new URL("/super-admin/login", request.url))
    }
    if (pathname.startsWith("/sales")) {
      return NextResponse.redirect(new URL("/sales/login", request.url))
    }
    return NextResponse.redirect(new URL("/login", request.url))
  }

  let session: SessionPayload
  try {
    const { payload } = await jwtVerify(token, SECRET)
    session = payload as unknown as SessionPayload
  } catch {
    if (pathname.startsWith("/super-admin")) {
      return NextResponse.redirect(new URL("/super-admin/login", request.url))
    }
    if (pathname.startsWith("/sales")) {
      return NextResponse.redirect(new URL("/sales/login", request.url))
    }
    return NextResponse.redirect(new URL("/login", request.url))
  }

  // ── Super admin panel routing ──────────────────────────────────────────────
  if (pathname.startsWith("/super-admin")) {
    // Only super admin sessions may access the panel
    if (!session.superAdmin) {
      return NextResponse.redirect(new URL("/super-admin/login", request.url))
    }
    return applyVideoMode(NextResponse.next(), vmParam)
  }

  // ── Sales section — super admin or authenticated sales user ─────────────────
  if (pathname.startsWith("/sales") || pathname.startsWith("/api/sales")) {
    if (!session.superAdmin && !session.salesUserId) {
      return NextResponse.redirect(new URL("/sales/login", request.url))
    }

    // Block all state-mutating requests on /api/sales/* during CRM rep impersonation.
    // The JWT is already verified above (jwtVerify with SECRET), so session.crmImpersonatedSalesUserId
    // is authentic.  Logout/exit paths are exempted so the SA can always leave.
    if (
      pathname.startsWith("/api/sales/") &&
      MUTATION_METHODS.has(request.method) &&
      !IMPERSONATION_EXEMPT_SALES.has(pathname) &&
      session.crmImpersonatedSalesUserId
    ) {
      return NextResponse.json(
        { error: "This action is not permitted during CRM rep impersonation. Exit impersonation first." },
        { status: 403 },
      )
    }

    return applyVideoMode(NextResponse.next(), vmParam)
  }

  // Super admins (not impersonating) must stay inside /super-admin
  if (session.superAdmin && !session.impersonatedBy) {
    return NextResponse.redirect(new URL("/super-admin", request.url))
  }

  // Super admin API routes self-guard; let them through
  if (SA_API_PATHS.some((p) => pathname.startsWith(p))) {
    return applyVideoMode(NextResponse.next(), vmParam)
  }

  // ── Impersonation sessions bypass all app-level restrictions ──────────────
  if (session.impersonatedBy) {
    return applyVideoMode(NextResponse.next(), vmParam)
  }

  // ── Onboarding guard ──────────────────────────────────────────────────────
  if (ONBOARDING_PATHS.some((p) => pathname.startsWith(p))) {
    return applyVideoMode(NextResponse.next(), vmParam)
  }
  if (session.onboardingCompleted === false) {
    return NextResponse.redirect(new URL("/onboarding", request.url))
  }

  // ── Trial / billing guard ─────────────────────────────────────────────────
  if (BILLING_PATHS.some((p) => pathname.startsWith(p))) {
    return applyVideoMode(NextResponse.next(), vmParam)
  }
  const trialExpired =
    session.trialEndsAt &&
    new Date(session.trialEndsAt) < new Date() &&
    session.subscriptionStatus !== "active"

  if (trialExpired) {
    return NextResponse.redirect(new URL("/billing", request.url))
  }

  const trialNotStarted =
    session.subscriptionStatus === "trialing" &&
    session.trialStartDate &&
    new Date(session.trialStartDate) > new Date()

  if (trialNotStarted) {
    return NextResponse.redirect(new URL("/billing", request.url))
  }

  // ── Wash Essentials path guard ────────────────────────────────────────────
  // Demo sessions bypass this restriction so the tour can showcase all features
  // regardless of which productLine the demo org was seeded with.
  if (
    session.productLine === "WASH_ESSENTIALS" &&
    !session.isDemo &&
    WASH_ESSENTIALS_BLOCKED.some((p) => pathname.startsWith(p))
  ) {
    return NextResponse.redirect(new URL("/dashboard", request.url))
  }

  return applyVideoMode(NextResponse.next(), vmParam)
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
}
