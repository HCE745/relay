/**
 * Regression tests for the audit event backfill API endpoints.
 *
 * Covers:
 * - Demo backfill endpoint: auth, isDemo guard, success response
 * - Super-admin seed endpoint: requires superAdmin, isDemo guard, success response
 */

import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    organization: { findUnique: vi.fn() },
  },
}))
vi.mock("@/lib/audit-event-backfill", () => ({
  backfillDemoAuditEvents:        vi.fn(),
  backfillDemoInvestigationData:  vi.fn(),
}))

import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import {
  backfillDemoAuditEvents,
  backfillDemoInvestigationData,
} from "@/lib/audit-event-backfill"
import type { MockInstance } from "vitest"

const mockGetSession    = getSession as unknown as MockInstance
const mockBackfill      = backfillDemoAuditEvents as unknown as MockInstance
const mockInvestigation = backfillDemoInvestigationData as unknown as MockInstance

function adminSession(overrides: Record<string, unknown> = {}) {
  return {
    userId: "u-1", organizationId: "org-1", role: "ADMIN",
    name: "Admin", email: "a@b.com", onboardingCompleted: true,
    ...overrides,
  }
}

// ── POST /api/demo/backfill-audit-events ────────────────────────────────────

describe("POST /api/demo/backfill-audit-events", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
  })

  it("returns 401 when not authenticated", async () => {
    mockGetSession.mockResolvedValue(null)
    const { POST } = await import("@/app/api/demo/backfill-audit-events/route")
    const res = await POST()
    expect(res.status).toBe(401)
  })

  it("returns 403 for non-demo org", async () => {
    mockGetSession.mockResolvedValue(adminSession())
    ;(prisma.organization.findUnique as unknown as MockInstance).mockResolvedValue({ isDemo: false })

    const { POST } = await import("@/app/api/demo/backfill-audit-events/route")
    const res = await POST()
    expect(res.status).toBe(403)
  })

  it("returns 200 with counts for demo org", async () => {
    mockGetSession.mockResolvedValue(adminSession())
    ;(prisma.organization.findUnique as unknown as MockInstance).mockResolvedValue({ isDemo: true })
    mockBackfill.mockResolvedValue({ backfilled: 42, alreadyPopulated: 5, eventsInserted: 100 })
    mockInvestigation.mockResolvedValue({ updated: 4 })

    const { POST } = await import("@/app/api/demo/backfill-audit-events/route")
    const res = await POST()
    expect(res.status).toBe(200)
    const body = await res.json() as Record<string, unknown>
    expect(body.ok).toBe(true)
    expect(body.backfilled).toBe(42)
    expect(body.eventsInserted).toBe(100)
    expect(body.investigationUpdated).toBe(4)
  })
})

// ── POST /api/super-admin/seed-org-audit-events ─────────────────────────────

describe("POST /api/super-admin/seed-org-audit-events", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
  })

  it("returns 401 when not super-admin", async () => {
    mockGetSession.mockResolvedValue(adminSession())
    const { POST } = await import("@/app/api/super-admin/seed-org-audit-events/route")
    const req = new NextRequest("http://localhost", { method: "POST", body: JSON.stringify({ orgId: "org-1" }) })
    const res = await POST(req)
    expect(res.status).toBe(401)
  })

  it("returns 403 when org is not isDemo", async () => {
    mockGetSession.mockResolvedValue({ ...adminSession(), superAdmin: true, superAdminId: "sa-1" })
    ;(prisma.organization.findUnique as unknown as MockInstance).mockResolvedValue({
      id: "org-1", name: "Real Customer Corp", isDemo: false,
    })

    const { POST } = await import("@/app/api/super-admin/seed-org-audit-events/route")
    const req = new NextRequest("http://localhost", { method: "POST", body: JSON.stringify({ orgId: "org-1" }) })
    const res = await POST(req)
    expect(res.status).toBe(403)
    const body = await res.json() as Record<string, unknown>
    expect(body.error).toMatch(/not flagged as a demo/)
  })

  it("returns 200 with org details for demo org", async () => {
    mockGetSession.mockResolvedValue({ ...adminSession(), superAdmin: true, superAdminId: "sa-1" })
    ;(prisma.organization.findUnique as unknown as MockInstance).mockResolvedValue({
      id: "org-acme", name: "Acme Manufacturing", isDemo: true,
    })
    mockBackfill.mockResolvedValue({ backfilled: 20, alreadyPopulated: 2, eventsInserted: 55 })
    mockInvestigation.mockResolvedValue({ updated: 5 })

    const { POST } = await import("@/app/api/super-admin/seed-org-audit-events/route")
    const req = new NextRequest("http://localhost", { method: "POST", body: JSON.stringify({ orgId: "org-acme" }) })
    const res = await POST(req)
    expect(res.status).toBe(200)
    const body = await res.json() as Record<string, unknown>
    expect(body.ok).toBe(true)
    expect(body.orgName).toBe("Acme Manufacturing")
    expect(body.backfilled).toBe(20)
    expect(body.investigationUpdated).toBe(5)
  })

  it("returns 400 when orgId is missing", async () => {
    mockGetSession.mockResolvedValue({ ...adminSession(), superAdmin: true, superAdminId: "sa-1" })

    const { POST } = await import("@/app/api/super-admin/seed-org-audit-events/route")
    const req = new NextRequest("http://localhost", { method: "POST", body: JSON.stringify({}) })
    const res = await POST(req)
    expect(res.status).toBe(400)
  })
})
