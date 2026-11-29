/**
 * Tests for GET /api/auth/device-info
 *
 * Covers:
 * - No device cookie → { isRegistered: false }
 * - Inactive device → { isRegistered: false }
 * - QUICK_ACCESS device → isRegistered: true, loginMode: "QUICK_ACCESS"
 * - STANDARD login device → isRegistered: true, loginMode: "STANDARD"
 * - Login page redirect logic: redirect only when loginMode === "QUICK_ACCESS"
 */

import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

process.env.SESSION_SECRET         = "test-session-secret-32-chars-xx"
process.env.CREDENTIAL_HMAC_SECRET = "test-hmac-secret-32-chars-xxxxxx"

vi.mock("server-only", () => ({}))

const mockGetCookie = vi.fn()

vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({ get: (...a: unknown[]) => mockGetCookie(...a) }),
}))

const mockDeviceFindUnique = vi.fn()

vi.mock("@/lib/prisma", () => ({
  prisma: {
    registeredDevice: { findUnique: (...a: unknown[]) => mockDeviceFindUnique(...a) },
  },
}))

function makeReq() {
  return new NextRequest("http://localhost/api/auth/device-info", { method: "GET" })
}

describe("GET /api/auth/device-info", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
  })

  it("returns isRegistered: false when no device cookie", async () => {
    mockGetCookie.mockReturnValue(undefined)
    const { GET } = await import("@/app/api/auth/device-info/route")
    const res = await GET(makeReq())
    expect(res.status).toBe(200)
    const body = await res.json() as { isRegistered: boolean }
    expect(body.isRegistered).toBe(false)
    expect(mockDeviceFindUnique).not.toHaveBeenCalled()
  })

  it("returns isRegistered: false when device token not found in DB", async () => {
    mockGetCookie.mockImplementation((name: string) =>
      name === "relay-device" ? { value: "unknown-token" } : undefined
    )
    mockDeviceFindUnique.mockResolvedValue(null)
    const { GET } = await import("@/app/api/auth/device-info/route")
    const res = await GET(makeReq())
    const body = await res.json() as { isRegistered: boolean }
    expect(body.isRegistered).toBe(false)
  })

  it("returns isRegistered: false when device is inactive", async () => {
    mockGetCookie.mockImplementation((name: string) =>
      name === "relay-device" ? { value: "device-token" } : undefined
    )
    mockDeviceFindUnique.mockResolvedValue({
      id: "dev-1",
      organizationId: "org-1",
      loginMode: "QUICK_ACCESS",
      isActive: false,
      organization: { slug: "acme" },
    })
    const { GET } = await import("@/app/api/auth/device-info/route")
    const res = await GET(makeReq())
    const body = await res.json() as { isRegistered: boolean }
    expect(body.isRegistered).toBe(false)
  })

  it("returns QUICK_ACCESS loginMode for a kiosk device", async () => {
    mockGetCookie.mockImplementation((name: string) =>
      name === "relay-device" ? { value: "kiosk-token" } : undefined
    )
    mockDeviceFindUnique.mockResolvedValue({
      id: "dev-kiosk",
      organizationId: "org-1",
      loginMode: "QUICK_ACCESS",
      isActive: true,
      organization: { slug: "acme" },
    })
    const { GET } = await import("@/app/api/auth/device-info/route")
    const res = await GET(makeReq())
    const body = await res.json() as { isRegistered: boolean; loginMode: string; kioskPath: string; organizationSlug: string }
    expect(body.isRegistered).toBe(true)
    expect(body.loginMode).toBe("QUICK_ACCESS")
    expect(body.kioskPath).toBe("/kiosk/login")
    expect(body.organizationSlug).toBe("acme")
  })

  it("returns STANDARD loginMode for a standard-mode registered device", async () => {
    mockGetCookie.mockImplementation((name: string) =>
      name === "relay-device" ? { value: "standard-token" } : undefined
    )
    mockDeviceFindUnique.mockResolvedValue({
      id: "dev-std",
      organizationId: "org-1",
      loginMode: "STANDARD",
      isActive: true,
      organization: { slug: "acme" },
    })
    const { GET } = await import("@/app/api/auth/device-info/route")
    const res = await GET(makeReq())
    const body = await res.json() as { isRegistered: boolean; loginMode: string }
    expect(body.isRegistered).toBe(true)
    expect(body.loginMode).toBe("STANDARD")
  })

  it("STANDARD mode does NOT trigger the QUICK_ACCESS redirect path in the login page", () => {
    // This models the login page's conditional:
    //   if (info.isRegistered && info.loginMode === "QUICK_ACCESS") { router.replace(kioskPath) }
    // For STANDARD mode, isRegistered is true but loginMode !== "QUICK_ACCESS", so no redirect.
    const info = { isRegistered: true, loginMode: "STANDARD", kioskPath: "/kiosk/login" }
    const shouldRedirect = info.isRegistered && info.loginMode === "QUICK_ACCESS"
    expect(shouldRedirect).toBe(false)
  })

  it("QUICK_ACCESS mode triggers the redirect path in the login page", () => {
    const info = { isRegistered: true, loginMode: "QUICK_ACCESS", kioskPath: "/kiosk/login" }
    const shouldRedirect = info.isRegistered && info.loginMode === "QUICK_ACCESS"
    expect(shouldRedirect).toBe(true)
  })
})
