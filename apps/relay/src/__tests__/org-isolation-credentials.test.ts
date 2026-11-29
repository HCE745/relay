/**
 * Org isolation + credential resolution tests
 *
 * Covers:
 * - Device cookie org is absolute: body organizationSlug is ignored when a valid
 *   relay-device cookie is present (even if slug differs from device org)
 * - Credential lookup is strictly org-scoped: a credential that exists in org-B
 *   is never found when authenticating against org-A
 * - Body slug does not "leak" across org boundaries when device cookie sets the org
 */

import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

process.env.SESSION_SECRET          = "test-session-secret-32-chars-xx"
process.env.CREDENTIAL_HMAC_SECRET  = "test-hmac-secret-32-chars-xxxxxx"

vi.mock("server-only", () => ({}))
vi.mock("@hce/auth", () => ({
  signJwt:          vi.fn().mockResolvedValue("mock.jwt.token"),
  verifyJwt:        vi.fn(),
  encodeSecret:     vi.fn((s: string) => s),
  setSessionCookie: vi.fn().mockResolvedValue(undefined),
  getSessionToken:  vi.fn(),
  deleteSessionCookie: vi.fn(),
}))

const mockGetCookie = vi.fn().mockReturnValue(undefined)
const mockCookies   = vi.fn().mockResolvedValue({ get: (...a: unknown[]) => mockGetCookie(...a) })
vi.mock("next/headers", () => ({
  cookies: (...a: unknown[]) => mockCookies(...a),
}))

const mockOrgFindUnique    = vi.fn()
const mockEmpCredFindFirst = vi.fn()
const mockBadgeFindFirst   = vi.fn()
const mockUserFindUnique   = vi.fn()
const mockDeviceFindUnique = vi.fn()
const mockDeviceUpdate     = vi.fn()
const mockAuditCreate      = vi.fn().mockResolvedValue({})

vi.mock("@/lib/prisma", () => ({
  prisma: {
    organization:       { findUnique: (...a: unknown[]) => mockOrgFindUnique(...a) },
    employeeCredential: { findFirst:  (...a: unknown[]) => mockEmpCredFindFirst(...a) },
    employeeBadge:      { findFirst:  (...a: unknown[]) => mockBadgeFindFirst(...a) },
    user:               { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    registeredDevice:   {
      findUnique: (...a: unknown[]) => mockDeviceFindUnique(...a),
      update:     (...a: unknown[]) => mockDeviceUpdate(...a),
    },
    authAuditLog:       { create:     (...a: unknown[]) => mockAuditCreate(...a) },
  },
}))

vi.mock("@/lib/ratelimit", () => ({
  checkLimit: vi.fn().mockResolvedValue(null),
  getIP:      vi.fn().mockReturnValue("127.0.0.1"),
  limiters:   { employeeLogin: null, employeeLoginDevice: null, employeeLoginOrg: null },
}))

vi.mock("bcryptjs", () => ({
  compare: vi.fn().mockImplementation((_raw: string, hash: string) =>
    Promise.resolve(hash === "VALID_HASH")
  ),
}))

import { POST } from "@/app/api/auth/employee/route"

const ORG_A = { id: "org-a", subscriptionStatus: "active" }
const ORG_B = { id: "org-b", subscriptionStatus: "active" }

const USER_ORG_A = {
  id: "u-1", email: "alice@acme.com", name: "Alice", role: "EMPLOYEE",
  organizationId: "org-a", isActive: true, employeeSessionVersion: 0,
}

const DEVICE_ORG_A = {
  id: "dev-1", organizationId: "org-a", isActive: true,
  sessionVersion: 0, loginMode: "QUICK_ACCESS",
  permittedMethods: [],
  inactivityTimeoutSeconds: null, maxSessionDurationSeconds: null,
  disableInactivityTimeout: false, disableMaxSessionDuration: false,
}

function makeReq(body: Record<string, unknown>, deviceCookie?: string) {
  mockGetCookie.mockImplementation((name: string) =>
    name === "relay-device" && deviceCookie ? { value: deviceCookie } : undefined
  )
  return new NextRequest("http://localhost/api/auth/employee", {
    method: "POST",
    body:   JSON.stringify(body),
    headers: { "content-type": "application/json" },
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  mockAuditCreate.mockResolvedValue({})
  mockCookies.mockResolvedValue({ get: (...a: unknown[]) => mockGetCookie(...a) })
  mockGetCookie.mockReturnValue(undefined)
  mockOrgFindUnique.mockResolvedValue(ORG_A)
  mockEmpCredFindFirst.mockResolvedValue(null)
  mockBadgeFindFirst.mockResolvedValue(null)
  mockUserFindUnique.mockResolvedValue(USER_ORG_A)
  mockDeviceFindUnique.mockResolvedValue(null)
  mockDeviceUpdate.mockResolvedValue({})
})

describe("org isolation — device cookie overrides body slug", () => {
  it("authenticates against device org-a when body slug is for org-b", async () => {
    // Device is registered to org-a; body slug says org-b — org-a must win
    mockDeviceFindUnique.mockResolvedValue(DEVICE_ORG_A)
    mockEmpCredFindFirst.mockImplementation(({ where }: { where: Record<string, unknown> }) => {
      if ((where as Record<string, unknown>).employeeIdEnabled) return Promise.resolve({ userId: "u-1" })
      return Promise.resolve(null)
    })
    // org lookup for auth policy (device path uses org-a id)
    mockOrgFindUnique.mockResolvedValue({ authPolicyConfig: null })

    // Note: organizationSlug points to org-b — but device cookie points to org-a
    const res = await POST(makeReq({ credential: "EMP001", organizationSlug: "org-b" }, "device-token-org-a"))
    expect(res.status).toBe(200)
    const body = await res.json() as { ok: boolean }
    expect(body.ok).toBe(true)
  })

  it("credential lookup uses device org-a, not the body slug org", async () => {
    // We capture which organizationId was used in the credential lookup
    mockDeviceFindUnique.mockResolvedValue(DEVICE_ORG_A)

    const capturedOrgIds: string[] = []
    mockEmpCredFindFirst.mockImplementation(({ where }: { where: Record<string, unknown> }) => {
      capturedOrgIds.push((where as Record<string, unknown>).organizationId as string)
      if ((where as Record<string, unknown>).employeeIdEnabled) return Promise.resolve({ userId: "u-1" })
      return Promise.resolve(null)
    })
    mockOrgFindUnique.mockResolvedValue({ authPolicyConfig: null })

    await POST(makeReq({ credential: "EMP001", organizationSlug: "org-b" }, "device-token-org-a"))

    // Every credential lookup must use org-a (from the device), never org-b
    expect(capturedOrgIds.length).toBeGreaterThan(0)
    for (const orgId of capturedOrgIds) {
      expect(orgId).toBe("org-a")
      expect(orgId).not.toBe("org-b")
    }
  })

  it("returns 400 when device cookie is stale and no slug provided", async () => {
    mockDeviceFindUnique.mockResolvedValue(null)  // stale/unknown device
    const res = await POST(makeReq({ credential: "EMP001" }, "unknown-device"))
    expect(res.status).toBe(400)
  })
})

describe("org isolation — credential scoping", () => {
  it("credential from org-b is not found when looking up in org-a", async () => {
    // The employee belongs to org-a; the lookup uses org-a. Even if a credential
    // with the same value existed in org-b, it must not match.
    mockEmpCredFindFirst.mockImplementation(({ where }: { where: Record<string, unknown> }) => {
      // Only return a match for org-b (simulating a credential in the wrong org)
      if ((where as Record<string, unknown>).organizationId === "org-b") {
        return Promise.resolve({ userId: "u-other" })
      }
      return Promise.resolve(null)
    })
    mockOrgFindUnique.mockResolvedValue(ORG_A)

    const res = await POST(makeReq({ credential: "EMP001", organizationSlug: "org-a" }))
    expect(res.status).toBe(401)
  })

  it("user org mismatch returns 401 even when credential found", async () => {
    // Credential lookup returns a user, but that user belongs to a different org
    mockEmpCredFindFirst.mockImplementation(({ where }: { where: Record<string, unknown> }) => {
      if ((where as Record<string, unknown>).employeeIdEnabled) return Promise.resolve({ userId: "u-1" })
      return Promise.resolve(null)
    })
    // User is in org-b, but we're authenticating against org-a
    mockUserFindUnique.mockResolvedValue({ ...USER_ORG_A, organizationId: "org-b" })
    mockOrgFindUnique
      .mockResolvedValueOnce(ORG_A)
      .mockResolvedValueOnce({ authPolicyConfig: null })

    const res = await POST(makeReq({ credential: "EMP001", organizationSlug: "org-a" }))
    expect(res.status).toBe(401)
  })

  it("successful auth scopes session to the resolved org", async () => {
    mockEmpCredFindFirst.mockImplementation(({ where }: { where: Record<string, unknown> }) => {
      if ((where as Record<string, unknown>).employeeIdEnabled) return Promise.resolve({ userId: "u-1" })
      return Promise.resolve(null)
    })
    mockOrgFindUnique
      .mockResolvedValueOnce(ORG_A)
      .mockResolvedValueOnce({ authPolicyConfig: null })

    const res = await POST(makeReq({ credential: "EMP001", organizationSlug: "org-a" }))
    expect(res.status).toBe(200)
  })
})
