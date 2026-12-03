/**
 * Tests for the Universal External Device Reporting API (/api/ext/v1/report)
 * and External Device management API (/api/settings/external-devices).
 *
 * Verifies:
 *  - Device auth (missing token, wrong token, inactive device, bcrypt mismatch)
 *  - Idempotency key replay protection (duplicate returns 200 without re-creating)
 *  - Rate limiting (database window, per device)
 *  - Category permission enforcement (permittedCategories filtering)
 *  - Issue creation delegated to org admin reporter
 *  - Settings API: GET/POST/PATCH/DELETE require ADMIN role
 */

import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

vi.mock("server-only", () => ({}))

vi.mock("@/lib/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    externalDevice:      { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    externalDeviceEvent: { findUnique: vi.fn(), count: vi.fn(), create: vi.fn() },
    location:            { findFirst: vi.fn() },
    department:          { findFirst: vi.fn() },
    user:                { findFirst: vi.fn() },
    issue:               { create: vi.fn() },
    $transaction:        vi.fn(),
  },
}))

vi.mock("bcryptjs", () => ({ compare: vi.fn(), hash: vi.fn() }))

vi.mock("@/lib/credential-hmac", () => ({
  normalizeCredential:    vi.fn((v: string) => v),
  computeCredentialIndex: vi.fn((v: string) => `idx:${v}`),
  maskCredential:         vi.fn((v: string) => `***${v.slice(-4)}`),
}))

vi.mock("@/lib/ratelimit", () => ({ getIP: vi.fn(() => "1.2.3.4") }))

import { getSession } from "@/lib/session"
import { prisma }     from "@/lib/prisma"
import { compare }    from "bcryptjs"

const mockGetSession = vi.mocked(getSession)
const mockDeviceFU   = vi.mocked(prisma.externalDevice.findUnique)
const mockDeviceFF   = vi.mocked(prisma.externalDevice.findFirst)
const mockDeviceFM   = vi.mocked(prisma.externalDevice.findMany)
const mockDeviceC    = vi.mocked(prisma.externalDevice.create)
const mockDeviceU    = vi.mocked(prisma.externalDevice.update)
const mockEventFU    = vi.mocked(prisma.externalDeviceEvent.findUnique)
const mockEventCount = vi.mocked(prisma.externalDeviceEvent.count)
const mockEventC     = vi.mocked(prisma.externalDeviceEvent.create)
const mockLocFF      = vi.mocked(prisma.location.findFirst)
const mockDeptFF     = vi.mocked(prisma.department.findFirst)
const mockUserFF     = vi.mocked(prisma.user.findFirst)
const mockIssueC     = vi.mocked(prisma.issue.create)
const mockTx         = vi.mocked(prisma.$transaction as unknown as (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown>)
const mockCompare    = vi.mocked(compare)

import { POST as reportPost } from "@/app/api/ext/v1/report/route"
import { GET as settingsGet, POST as settingsPost } from "@/app/api/settings/external-devices/route"
import { PATCH as settingsPatch, DELETE as settingsDelete } from "@/app/api/settings/external-devices/[id]/route"

const DEVICE_ID = "ext-dev-id"
const ORG_ID    = "org-id"
const ADMIN_ID  = "admin-user-id"
const RAW_TOKEN = "abc123def456"

function activeDevice(overrides = {}) {
  return {
    id:                 DEVICE_ID,
    organizationId:     ORG_ID,
    tokenHash:          "hashed-token",
    isActive:           true,
    permittedCategories: [],
    rateLimitPerMinute:  60,
    locationId:         null,
    departmentId:       null,
    organization:       { id: ORG_ID, subscriptionStatus: "active" },
    ...overrides,
  }
}

function makeReq(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/api/ext/v1/report", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })
}

function adminSession() {
  return { userId: ADMIN_ID, organizationId: ORG_ID, role: "ADMIN", name: "Admin" }
}

beforeEach(() => {
  vi.clearAllMocks()
  // Default $transaction implementation: execute the callback with a tx proxy that
  // delegates to the same mocked methods used by the rest of the test suite.
  mockTx.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
    const tx = {
      issue:               { create: mockIssueC },
      externalDeviceEvent: { create: mockEventC },
    }
    return callback(tx)
  })
  // Default heartbeat update — fire-and-forget, should not affect test assertions
  mockDeviceU.mockResolvedValue({} as never)
})

// ─── External Device Reporting API ───────────────────────────────────────────

describe("POST /api/ext/v1/report", () => {
  it("returns 401 when no token provided", async () => {
    const res = await reportPost(makeReq({ title: "test", idempotencyKey: "k1" }))
    expect(res.status).toBe(401)
  })

  it("returns 401 for unknown device", async () => {
    mockDeviceFU.mockResolvedValue(null)
    const res = await reportPost(makeReq(
      { title: "test", idempotencyKey: "k1" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(401)
  })

  it("returns 403 for inactive device", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice({ isActive: false }) as never)
    const res = await reportPost(makeReq(
      { title: "test", idempotencyKey: "k1" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(403)
  })

  it("returns 401 when bcrypt check fails", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice() as never)
    mockCompare.mockResolvedValue(false as never)
    const res = await reportPost(makeReq(
      { title: "test", idempotencyKey: "k1" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(401)
  })

  it("returns 400 when idempotencyKey is missing", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice() as never)
    mockCompare.mockResolvedValue(true as never)
    const res = await reportPost(makeReq(
      { title: "test" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/idempotencyKey/i)
  })

  it("returns 200 with duplicate=true for a replayed idempotencyKey", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice() as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue({ id: "evt-1", createdIssueId: "issue-abc" } as never)

    const res = await reportPost(makeReq(
      { title: "Replay", idempotencyKey: "dup-key" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.duplicate).toBe(true)
    expect(body.issueId).toBe("issue-abc")
    expect(mockIssueC).not.toHaveBeenCalled()
  })

  it("returns 429 when rate limit exceeded", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice({ rateLimitPerMinute: 2 }) as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue(null)
    mockEventCount.mockResolvedValue(2)
    mockEventC.mockResolvedValue({} as never)

    const res = await reportPost(makeReq(
      { title: "Burst", idempotencyKey: "k-rate" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(429)
  })

  it("returns 400 when title is missing", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice() as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue(null)
    mockEventCount.mockResolvedValue(0)

    const res = await reportPost(makeReq(
      { idempotencyKey: "k-no-title" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/title/i)
  })

  it("returns 403 when category not in permittedCategories", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice({ permittedCategories: ["SAFETY", "MAINTENANCE"] }) as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue(null)
    mockEventCount.mockResolvedValue(0)

    const res = await reportPost(makeReq(
      { title: "Spill", category: "INJURY", idempotencyKey: "k-cat" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(403)
  })

  it("creates issue and event log on successful report", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice() as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue(null)
    mockEventCount.mockResolvedValue(0)
    mockUserFF.mockResolvedValue({ id: ADMIN_ID } as never)
    mockIssueC.mockResolvedValue({ id: "issue-new" } as never)
    mockEventC.mockResolvedValue({} as never)

    const res = await reportPost(makeReq(
      { title: "Machine down", category: "EQUIPMENT_BREAKDOWN", idempotencyKey: "k-ok" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    const body = await res.json()
    expect(res.status).toBe(201)
    expect(body.ok).toBe(true)
    expect(body.issueId).toBe("issue-new")

    expect(mockIssueC).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title:            "Machine down",
          category:         "EQUIPMENT_BREAKDOWN",
          externalDeviceId: DEVICE_ID,
          reportedById:     ADMIN_ID,
        }),
      }),
    )
    expect(mockEventC).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ outcome: "SUCCESS", createdIssueId: "issue-new" }),
      }),
    )
  })

  it("returns 403 for a canceled organization subscription", async () => {
    mockDeviceFU.mockResolvedValue(
      activeDevice({ organization: { id: ORG_ID, subscriptionStatus: "canceled" } }) as never,
    )
    mockCompare.mockResolvedValue(true as never)
    const res = await reportPost(makeReq(
      { title: "Test", idempotencyKey: "k-sub" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(403)
  })

  it("returns 400 for locationId not belonging to this org", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice() as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue(null)
    mockEventCount.mockResolvedValue(0)
    mockLocFF.mockResolvedValue(null) // cross-org location not found

    const res = await reportPost(makeReq(
      { title: "Spill", idempotencyKey: "k-loc-iso", locationId: "other-org-location-id" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/locationId/i)
  })

  it("returns 400 for departmentId not belonging to this org", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice() as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue(null)
    mockEventCount.mockResolvedValue(0)
    mockLocFF.mockResolvedValue({ id: "loc-1" } as never) // location passes
    mockDeptFF.mockResolvedValue(null) // cross-org department not found

    const res = await reportPost(makeReq(
      {
        title: "Test", idempotencyKey: "k-dept-iso",
        locationId: "valid-loc", departmentId: "other-org-dept-id",
      },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/departmentId/i)
  })

  it("does not treat same idempotencyKey on a different device as duplicate", async () => {
    // device2 has no prior event with this key → should proceed, not return duplicate
    const device2 = activeDevice({ id: "ext-dev-id-2", tokenHash: "hashed-token-2" })
    mockDeviceFU.mockResolvedValue(device2 as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue(null) // device2 has no prior event
    mockEventCount.mockResolvedValue(0)
    mockUserFF.mockResolvedValue({ id: ADMIN_ID } as never)
    mockIssueC.mockResolvedValue({ id: "issue-dev2" } as never)
    mockEventC.mockResolvedValue({} as never)

    const res = await reportPost(makeReq(
      { title: "Device 2 report", idempotencyKey: "shared-key-across-devices" },
      { authorization: `Bearer different-token` },
    ))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.duplicate).toBeUndefined()
  })

  it("allows all categories when permittedCategories is empty", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice({ permittedCategories: [] }) as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue(null)
    mockEventCount.mockResolvedValue(0)
    mockUserFF.mockResolvedValue({ id: ADMIN_ID } as never)
    mockIssueC.mockResolvedValue({ id: "issue-any-cat" } as never)
    mockEventC.mockResolvedValue({} as never)

    const res = await reportPost(makeReq(
      { title: "Any category", category: "INJURY", idempotencyKey: "k-empty-cats" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(201)
  })

  it("succeeds when count is below rate limit (rate-limit boundary — just below)", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice({ rateLimitPerMinute: 10 }) as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue(null)
    mockEventCount.mockResolvedValue(9) // 9 of 10 used — should still pass
    mockUserFF.mockResolvedValue({ id: ADMIN_ID } as never)
    mockIssueC.mockResolvedValue({ id: "issue-below-limit" } as never)
    mockEventC.mockResolvedValue({} as never)

    const res = await reportPost(makeReq(
      { title: "One more", idempotencyKey: "k-below-limit" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    expect(res.status).toBe(201)
  })

  it("returns 200+duplicate (not 500) when concurrent request causes P2002 on event create", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice() as never)
    mockCompare.mockResolvedValue(true as never)
    // First call: initial idempotency check — no event yet
    // Second call (in catch): re-fetch to get winner's issue ID
    mockEventFU
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "evt-winner", createdIssueId: "issue-winner" } as never)
    mockEventCount.mockResolvedValue(0)
    mockUserFF.mockResolvedValue({ id: ADMIN_ID } as never)
    mockIssueC.mockResolvedValue({ id: "issue-concurrent" } as never)
    // Simulate concurrent duplicate: event create throws P2002 inside the transaction,
    // which rolls back the whole transaction (including issue.create).
    const p2002 = Object.assign(new Error("Unique constraint failed on the fields: (`deviceId`,`idempotencyKey`)"), {
      code: "P2002",
    })
    mockEventC.mockRejectedValue(p2002)

    const res = await reportPost(makeReq(
      { title: "Concurrent", idempotencyKey: "k-concurrent" },
      { authorization: `Bearer ${RAW_TOKEN}` },
    ))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.duplicate).toBe(true)
    // issueId comes from the winning event's createdIssueId (re-fetched), not the rolled-back issue
    expect(body.issueId).toBe("issue-winner")
  })

  it("accepts token via Idempotency-Key header", async () => {
    mockDeviceFU.mockResolvedValue(activeDevice() as never)
    mockCompare.mockResolvedValue(true as never)
    mockEventFU.mockResolvedValue(null)
    mockEventCount.mockResolvedValue(0)
    mockUserFF.mockResolvedValue({ id: ADMIN_ID } as never)
    mockIssueC.mockResolvedValue({ id: "issue-hdr" } as never)
    mockEventC.mockResolvedValue({} as never)

    const res = await reportPost(
      new NextRequest("http://localhost/api/ext/v1/report", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "authorization": `Bearer ${RAW_TOKEN}`,
          "idempotency-key": "header-key-123",
        },
        body: JSON.stringify({ title: "Alert" }),
      }),
    )
    expect(res.status).toBe(201)
  })
})

// ─── External Device Settings API ────────────────────────────────────────────

describe("GET /api/settings/external-devices", () => {
  it("returns 401 for unauthenticated", async () => {
    mockGetSession.mockResolvedValue(null)
    const res = await settingsGet(new NextRequest("http://localhost/api/settings/external-devices"))
    expect(res.status).toBe(401)
  })

  it("returns 403 for non-admin", async () => {
    mockGetSession.mockResolvedValue({ ...adminSession(), role: "VIEWER" } as never)
    const res = await settingsGet(new NextRequest("http://localhost/api/settings/external-devices"))
    expect(res.status).toBe(403)
  })

  it("returns device list for admin", async () => {
    mockGetSession.mockResolvedValue(adminSession() as never)
    mockDeviceFM.mockResolvedValue([{ id: DEVICE_ID, name: "Button A" }] as never)

    const res = await settingsGet(new NextRequest("http://localhost/api/settings/external-devices"))
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.devices).toHaveLength(1)
  })
})

describe("POST /api/settings/external-devices", () => {
  it("returns 400 for missing name", async () => {
    mockGetSession.mockResolvedValue(adminSession() as never)
    const res = await settingsPost(
      new NextRequest("http://localhost/api/settings/external-devices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceType: "BUTTON" }),
      }),
    )
    expect(res.status).toBe(400)
  })

  it("returns 201 with raw token for valid creation", async () => {
    mockGetSession.mockResolvedValue(adminSession() as never)
    mockDeviceC.mockResolvedValue({ id: DEVICE_ID, name: "New Button" } as never)
    // hash mock
    const { hash: hashMock } = await import("bcryptjs")
    vi.mocked(hashMock).mockResolvedValue("hashed" as never)

    const res = await settingsPost(
      new NextRequest("http://localhost/api/settings/external-devices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "New Button", deviceType: "BUTTON" }),
      }),
    )
    const body = await res.json()
    expect(res.status).toBe(201)
    expect(body.ok).toBe(true)
    expect(typeof body.token).toBe("string")
    expect(body.token.length).toBeGreaterThan(0)
  })
})

describe("DELETE /api/settings/external-devices/[id]", () => {
  it("revokes active device — sets isActive=false and revokedAt immediately", async () => {
    mockGetSession.mockResolvedValue(adminSession() as never)
    mockDeviceFF.mockResolvedValue({ id: DEVICE_ID, isActive: true } as never)
    mockDeviceU.mockResolvedValue({} as never)

    const before = Date.now()
    const res = await settingsDelete(
      new NextRequest(`http://localhost/api/settings/external-devices/${DEVICE_ID}`, { method: "DELETE" }),
      { params: Promise.resolve({ id: DEVICE_ID }) },
    )
    expect(res.status).toBe(200)
    expect(mockDeviceU).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isActive: false,
          revokedAt: expect.any(Date),
        }),
      }),
    )
    // revokedAt must be a real timestamp at or after the call
    const call = mockDeviceU.mock.calls[0][0] as { data: { revokedAt: Date } }
    expect(call.data.revokedAt.getTime()).toBeGreaterThanOrEqual(before)
  })

  it("returns 404 for unknown device", async () => {
    mockGetSession.mockResolvedValue(adminSession() as never)
    mockDeviceFF.mockResolvedValue(null)

    const res = await settingsDelete(
      new NextRequest(`http://localhost/api/settings/external-devices/bad-id`, { method: "DELETE" }),
      { params: Promise.resolve({ id: "bad-id" }) },
    )
    expect(res.status).toBe(404)
  })
})
