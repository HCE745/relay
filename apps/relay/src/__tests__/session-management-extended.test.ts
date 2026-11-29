/**
 * Extended session management tests — covers cases not in scanner-bus-phase3.test.ts.
 *
 * Covers:
 * - maxSessionDuration independent of inactivity: session expired at hard cap even
 *   when inactivity is disabled (continuous activity but hit hard cap)
 * - disableMaxSessionDuration independently: inactivity still active when only max is disabled
 * - disableInactivityTimeout independently: maxDuration still active when only inactivity is disabled
 * - device maxSessionDuration override: device value replaces org maxDuration
 * - resolveSessionPolicy: both values null when both disabled
 * - extendEmployeeSession: returns extended=false when ONLY maxSessionDuration is set (no inactivity)
 * - extendEmployeeSession: extended=true and newExpiresAtMs set when session within all limits
 * - Heartbeat endpoint: GET /api/auth/me returns user info but does NOT extend session
 * - Logout endpoint: POST /api/auth/logout clears session
 */

import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

process.env.SESSION_SECRET         = "test-session-secret-32-chars-xx"
process.env.CREDENTIAL_HMAC_SECRET = "test-hmac-secret-32-chars-xxxxxx"

vi.mock("server-only", () => ({}))

vi.mock("@hce/auth", () => ({
  signJwt:             vi.fn().mockResolvedValue("mock.jwt.token"),
  verifyJwt:           vi.fn(),
  encodeSecret:        vi.fn((s: string) => s),
  setSessionCookie:    vi.fn().mockResolvedValue(undefined),
  getSessionToken:     vi.fn(),
  deleteSessionCookie: vi.fn(),
}))

const mockGetSession = vi.fn()
const mockDeleteSession = vi.fn()
vi.mock("@/lib/session", () => ({
  getSession:    (...a: unknown[]) => mockGetSession(...a),
  deleteSession: (...a: unknown[]) => mockDeleteSession(...a),
}))

const mockUserFindUnique = vi.fn()
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
  },
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.resetModules()
})

// ── resolveSessionPolicy — independent disable flags ─────────────────────────

describe("resolveSessionPolicy — independent disable flags", () => {
  it("disableMaxSessionDuration alone leaves inactivity active", async () => {
    const { resolveSessionPolicy } = await import("@/lib/employee-session")
    const result = resolveSessionPolicy(
      { permittedMethods: ["EMPLOYEE_ID"], inactivityTimeoutSeconds: 1800, maxSessionDurationSeconds: 7200, disableInactivityTimeout: false, disableMaxSessionDuration: true },
      null
    )
    expect(result.inactivityTimeoutSeconds).toBe(1800)
    expect(result.maxSessionDurationSeconds).toBeNull()
  })

  it("disableInactivityTimeout alone leaves maxDuration active", async () => {
    const { resolveSessionPolicy } = await import("@/lib/employee-session")
    const result = resolveSessionPolicy(
      { permittedMethods: ["EMPLOYEE_ID"], inactivityTimeoutSeconds: 1800, maxSessionDurationSeconds: 7200, disableInactivityTimeout: true, disableMaxSessionDuration: false },
      null
    )
    expect(result.inactivityTimeoutSeconds).toBeNull()
    expect(result.maxSessionDurationSeconds).toBe(7200)
  })

  it("both disable flags yield both null", async () => {
    const { resolveSessionPolicy } = await import("@/lib/employee-session")
    const result = resolveSessionPolicy(
      { permittedMethods: ["BADGE"], inactivityTimeoutSeconds: 1800, maxSessionDurationSeconds: 7200, disableInactivityTimeout: true, disableMaxSessionDuration: true },
      null
    )
    expect(result.inactivityTimeoutSeconds).toBeNull()
    expect(result.maxSessionDurationSeconds).toBeNull()
  })

  it("device disableMaxSessionDuration overrides org maxDuration independently", async () => {
    const { resolveSessionPolicy } = await import("@/lib/employee-session")
    const result = resolveSessionPolicy(
      { permittedMethods: ["BADGE"], inactivityTimeoutSeconds: 1800, maxSessionDurationSeconds: 7200, disableInactivityTimeout: false, disableMaxSessionDuration: false },
      { inactivityTimeoutSeconds: null, maxSessionDurationSeconds: null, disableInactivityTimeout: false, disableMaxSessionDuration: true }
    )
    // Device disabled max duration → null; inactivity from org remains
    expect(result.maxSessionDurationSeconds).toBeNull()
    expect(result.inactivityTimeoutSeconds).toBe(1800)
  })

  it("device maxSessionDuration value replaces org value", async () => {
    const { resolveSessionPolicy } = await import("@/lib/employee-session")
    const result = resolveSessionPolicy(
      { permittedMethods: ["BADGE"], inactivityTimeoutSeconds: 1800, maxSessionDurationSeconds: 7200, disableInactivityTimeout: false, disableMaxSessionDuration: false },
      { inactivityTimeoutSeconds: null, maxSessionDurationSeconds: 3600, disableInactivityTimeout: false, disableMaxSessionDuration: false }
    )
    expect(result.maxSessionDurationSeconds).toBe(3600)
  })
})

// ── extendEmployeeSession — maxSessionDuration hard cap ───────────────────────

describe("extendEmployeeSession — maxSessionDuration independent of inactivity", () => {
  it("returns extended=false when ONLY maxSessionDuration is set and has expired (no inactivity)", async () => {
    const { extendEmployeeSession } = await import("@/lib/employee-session")
    const nowSecs = Math.floor(Date.now() / 1000)
    const session = {
      userId: "u1", email: "e@e.com", name: "E", role: "EMPLOYEE", organizationId: "o1",
      sessionType:              "employee",
      inactivityTimeoutSeconds: null,          // inactivity disabled
      sessionIssuedAt:          nowSecs - 3700, // issued 61+ min ago
      maxSessionDurationSeconds: 3600,          // 1-hour hard cap
    }
    const result = await extendEmployeeSession(session as never)
    // No inactivity timeout means heartbeat should return 401 (not renew),
    // AND the session is past its hard cap
    expect(result.extended).toBe(false)
  })

  it("extended=true when within both inactivity and maxDuration limits", async () => {
    const { setSessionCookie } = await import("@hce/auth")
    vi.mocked(setSessionCookie).mockClear()
    const { extendEmployeeSession } = await import("@/lib/employee-session")
    const nowSecs = Math.floor(Date.now() / 1000)
    const session = {
      userId: "u1", email: "e@e.com", name: "E", role: "EMPLOYEE", organizationId: "o1",
      sessionType:               "employee",
      inactivityTimeoutSeconds:  600,          // 10-min inactivity window
      sessionIssuedAt:           nowSecs - 60, // issued 1 min ago
      maxSessionDurationSeconds: 3600,         // 1-hour hard cap
    }
    const result = await extendEmployeeSession(session as never)
    expect(result.extended).toBe(true)
    expect(result.newExpiresAtMs).toBeGreaterThan(Date.now())
  })
})

// ── GET /api/auth/me — read-only, does NOT renew session ─────────────────────

describe("GET /api/auth/me", () => {
  it("returns 401 when not authenticated", async () => {
    mockGetSession.mockResolvedValue(null)
    const { GET } = await import("@/app/api/auth/me/route")
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it("returns user info without renewing the session", async () => {
    const { setSessionCookie } = await import("@hce/auth")
    vi.mocked(setSessionCookie).mockClear()
    mockGetSession.mockResolvedValue({
      userId: "u1", name: "Alice", email: "alice@co.com", role: "EMPLOYEE",
      organizationId: "org-1", sessionType: "employee",
    })
    const { GET } = await import("@/app/api/auth/me/route")
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json() as { name: string; role: string }
    expect(body.name).toBe("Alice")
    expect(body.role).toBe("EMPLOYEE")
    // GET /api/auth/me must NOT call setSessionCookie (read-only)
    expect(vi.mocked(setSessionCookie)).not.toHaveBeenCalled()
  })
})

// ── POST /api/auth/logout — clears session ────────────────────────────────────

describe("POST /api/auth/logout", () => {
  it("calls deleteSession and returns ok:true", async () => {
    mockGetSession.mockResolvedValue({
      userId: "u1", name: "Alice", role: "EMPLOYEE", organizationId: "org-1",
    })
    mockDeleteSession.mockResolvedValue(undefined)
    const { POST } = await import("@/app/api/auth/logout/route")
    const req = new NextRequest("http://localhost/api/auth/logout", { method: "POST" })
    const res = await POST(req)
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean }
    expect(body.ok).toBe(true)
    expect(mockDeleteSession).toHaveBeenCalledOnce()
  })
})
