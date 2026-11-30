/**
 * Integration tests for the External Device Reporting API.
 *
 * These tests run against the REAL local PostgreSQL database
 * (relay_stage2 at localhost:5432) with no mocks.
 *
 * Verified:
 *  - Concurrent requests with the same idempotency key produce exactly one
 *    issue, one SUCCESS event, and both return the same issueId.
 *  - A revoked device's credentials are rejected at the HTTP level (403),
 *    not just reflected in DB state.
 *
 * Run with:
 *   dotenv -e .env.test.local -- npx vitest run src/__tests__/external-device-integration.test.ts
 */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest"
import { PrismaClient } from "@/generated/prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { NextRequest } from "next/server"
import { hash } from "bcryptjs"
import { createHmac } from "crypto"

// server-only throws in non-Next environments; stub it out so credential-hmac loads
vi.mock("server-only", () => ({}))

// ── Skip gracefully when DATABASE_URL is not set ──────────────────────────
// These tests require a real PostgreSQL database.
// Run with: DATABASE_URL=... CREDENTIAL_HMAC_SECRET=... npx vitest run ...
const TEST_DB_URL = process.env.DATABASE_URL ?? ""
const HAS_DB = Boolean(TEST_DB_URL)

// Provide the route handler with our test-DB prisma client.
// vi.mock is hoisted, so use a getter that reads prismaProxy.client which is
// populated after testPrisma is constructed below.
const prismaProxy = vi.hoisted(() => ({ client: null as PrismaClient | null }))
vi.mock("@/lib/prisma", () => ({ get prisma() { return prismaProxy.client } }))

// Construct the test-only Prisma client targeting the local test database.
// Guard construction because PrismaPg throws when connectionString is empty.
const testPrisma = HAS_DB
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: TEST_DB_URL, max: 2 }) })
  : (null as unknown as InstanceType<typeof PrismaClient>)

// Point the proxy at the constructed client
if (HAS_DB) prismaProxy.client = testPrisma

// ── HMAC helpers (must match src/lib/credential-hmac.ts) ─────────────────
const HMAC_SECRET = process.env.CREDENTIAL_HMAC_SECRET ?? "test-hmac-secret-32chars-xxxxxxx"

function computeTokenIndex(rawToken: string): string {
  return createHmac("sha256", HMAC_SECRET).update(rawToken).digest("hex")
}

// ── Seed data IDs (cleaned up after each test run) ───────────────────────
const TEST_ORG_ID     = "test-ext-int-org-001"
const TEST_USER_ID    = "test-ext-int-usr-001"
const TEST_DEVICE_ID  = "test-ext-int-dev-001"
const TEST_DEVICE2_ID = "test-ext-int-dev-002"

const RAW_TOKEN   = "inttest-token-active-xxxxxxxxxxxxxxxx"
const RAW_TOKEN2  = "inttest-token-revoke-xxxxxxxxxxxxxxxx"

// ── Test bootstrap ────────────────────────────────────────────────────────

async function upsertTestOrg() {
  await testPrisma.organization.upsert({
    where:  { id: TEST_ORG_ID },
    create: {
      id:                 TEST_ORG_ID,
      name:               "Integration Test Org",
      slug:               "int-test-ext-org-001",
      subscriptionStatus: "active",
      plan:               "professional",
    },
    update: { subscriptionStatus: "active" },
  })
}

async function upsertTestUser() {
  await testPrisma.user.upsert({
    where:  { id: TEST_USER_ID },
    create: {
      id:             TEST_USER_ID,
      email:          "inttest-admin@relay-test.local",
      name:           "Integration Test Admin",
      role:           "ADMIN",
      isActive:       true,
      organizationId: TEST_ORG_ID,
      password:       "not-used-in-test",
    },
    update: { isActive: true, role: "ADMIN" },
  })
}

async function createTestDevice(id: string, rawToken: string, overrides: Record<string, unknown> = {}) {
  const tokenIndex = computeTokenIndex(rawToken)
  const tokenHash  = await hash(rawToken, 10)
  await testPrisma.externalDevice.upsert({
    where:  { id },
    create: {
      id,
      organizationId:     TEST_ORG_ID,
      name:               `Integration Test Device ${id}`,
      deviceType:         "ANDON",
      tokenIndex,
      tokenHash,
      permittedCategories: [],
      rateLimitPerMinute: 60,
      isActive:           true,
      ...overrides,
    },
    update: { isActive: true, revokedAt: null, tokenIndex, tokenHash, ...overrides },
  })
}

async function cleanupTestData() {
  // Delete in FK-safe order
  await testPrisma.externalDeviceEvent.deleteMany({
    where: { deviceId: { in: [TEST_DEVICE_ID, TEST_DEVICE2_ID] } },
  })
  await testPrisma.issue.deleteMany({
    where: { externalDeviceId: { in: [TEST_DEVICE_ID, TEST_DEVICE2_ID] } },
  })
  await testPrisma.externalDevice.deleteMany({
    where: { id: { in: [TEST_DEVICE_ID, TEST_DEVICE2_ID] } },
  })
  await testPrisma.user.deleteMany({ where: { id: TEST_USER_ID } })
  await testPrisma.organization.deleteMany({ where: { id: TEST_ORG_ID } })
}

// ── Route handler (real, no mocks) ────────────────────────────────────────
// Import after env is set so prisma picks up DATABASE_URL
import { POST as reportPost } from "@/app/api/ext/v1/report/route"

function makeReq(token: string, body: Record<string, unknown>, idempotencyKey: string): NextRequest {
  return new NextRequest("http://localhost/api/ext/v1/report", {
    method: "POST",
    headers: {
      "content-type":    "application/json",
      "authorization":   `Bearer ${token}`,
      "idempotency-key": idempotencyKey,
      "x-forwarded-for": "127.0.0.1",
    },
    body: JSON.stringify(body),
  })
}

// ── Tests ──────────────────────────────────────────────────────────────────

beforeAll(async () => {
  if (!HAS_DB) return
  await testPrisma.$connect()
  await cleanupTestData()
  await upsertTestOrg()
  await upsertTestUser()
  await createTestDevice(TEST_DEVICE_ID, RAW_TOKEN)
  await createTestDevice(TEST_DEVICE2_ID, RAW_TOKEN2)
})

afterAll(async () => {
  if (!HAS_DB) return
  await cleanupTestData()
  await testPrisma.$disconnect()
})

describe.skipIf(!HAS_DB)("concurrent idempotency — real DB", () => {
  it("produces exactly one issue and one event when two requests race with the same key", async () => {
    const ikey = `itest-concurrent-${Date.now()}`
    const payload = { title: "Concurrent Test Issue", category: "GENERAL" }

    // Fire both requests simultaneously
    const [r1, r2] = await Promise.all([
      reportPost(makeReq(RAW_TOKEN, payload, ikey)),
      reportPost(makeReq(RAW_TOKEN, payload, ikey)),
    ])

    const b1 = await r1.json() as { ok: boolean; issueId: string; duplicate?: boolean }
    const b2 = await r2.json() as { ok: boolean; issueId: string; duplicate?: boolean }

    // Both must succeed
    expect(r1.status).toSatisfy((s: number) => s === 200 || s === 201)
    expect(r2.status).toSatisfy((s: number) => s === 200 || s === 201)

    // Both must report ok
    expect(b1.ok).toBe(true)
    expect(b2.ok).toBe(true)

    // Both must return the SAME issue ID
    expect(b1.issueId).toBeTruthy()
    expect(b1.issueId).toBe(b2.issueId)

    // Exactly one of them is the winner (201), the other is a duplicate (200)
    const statuses = [r1.status, r2.status].sort()
    expect(statuses).toEqual([200, 201])

    // DB: exactly one issue created by this device for this key
    const issues = await testPrisma.issue.findMany({
      where: { externalDeviceId: TEST_DEVICE_ID },
    })
    // Filter to just those with the matching title from this run
    const thisRunIssues = issues.filter(i => i.title === "Concurrent Test Issue")
    expect(thisRunIssues).toHaveLength(1)
    expect(thisRunIssues[0].id).toBe(b1.issueId)

    // DB: exactly one SUCCESS event for this key
    const events = await testPrisma.externalDeviceEvent.findMany({
      where: { deviceId: TEST_DEVICE_ID, idempotencyKey: ikey },
    })
    expect(events).toHaveLength(1)
    expect(events[0].outcome).toBe("SUCCESS")
    expect(events[0].createdIssueId).toBe(b1.issueId)
  })
})

describe.skipIf(!HAS_DB)("revoked device — real DB", () => {
  it("rejects credentials after revocation with 403", async () => {
    // Confirm device is active before revoking
    const before = await testPrisma.externalDevice.findUnique({ where: { id: TEST_DEVICE2_ID } })
    expect(before?.isActive).toBe(true)

    // Revoke the device
    await testPrisma.externalDevice.update({
      where: { id: TEST_DEVICE2_ID },
      data:  { isActive: false, revokedAt: new Date() },
    })

    // Attempt to report with the still-valid raw token
    const req = makeReq(RAW_TOKEN2, { title: "Should be rejected" }, `itest-revoke-${Date.now()}`)
    const res = await reportPost(req)

    expect(res.status).toBe(403)
    const body = await res.json() as { error: string }
    expect(body.error).toMatch(/inactive/i)
  })
})
