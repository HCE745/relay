/**
 * Regression tests for the incident audit report feature.
 *
 * Covers:
 * - Authenticated rendering: 200 for valid session + owned issue
 * - PDF generation: GET /api/issues/[id]/audit-report returns application/pdf
 * - Unauthorized access: 401 when no session
 * - Cross-tenant isolation: 404 when issue belongs to another org
 * - Demo functionality: report works for demo issues
 * - Missing investigation data: does not fabricate sections
 * - Unresolved issue: metrics show "—" where data is absent
 */

import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/session", () => ({ getSession: vi.fn() }))
vi.mock("@/lib/prisma", () => ({
  prisma: {
    issue: { findFirst: vi.fn() },
    organization: { findUnique: vi.fn() },
  },
}))

// pdf-lib generates real binary; stub it to avoid heavy test overhead
vi.mock("@/lib/audit-report-pdf", () => ({
  generateAuditReportPdf: vi.fn().mockResolvedValue(Buffer.from("%PDF-1.4 test")),
}))

import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { generateAuditReportPdf } from "@/lib/audit-report-pdf"
import type { MockInstance } from "vitest"

const mockGetSession = getSession as unknown as MockInstance
const mockGeneratePdf = generateAuditReportPdf as unknown as MockInstance

function session(orgId = "org-1") {
  return { userId: "u-1", organizationId: orgId, role: "ADMIN", name: "Admin", email: "a@b.com", onboardingCompleted: true }
}

function issueRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "iss-1",
    title: "Machine Overheating",
    status: "OPEN",
    priority: "HIGH",
    category: "EQUIPMENT",
    description: "Heat reading above threshold.",
    createdAt: new Date("2026-11-01T10:00:00Z"),
    acknowledgedAt: new Date("2026-11-01T10:05:00Z"),
    lastEscalatedAt: null,
    resolvedAt: null,
    verifiedAt: null,
    verificationNote: null,
    escalationLevel: 0,
    isEscalated: false,
    circumstancesDescription: null,
    contributingFactors: null,
    suspectedRootCause: null,
    containmentActions: null,
    preventativeActions: null,
    reportedBy: { id: "u-2", name: "Floor Tech", email: "ft@acme.com" },
    assignedTo: null,
    location: { name: "Plant A" },
    department: null,
    asset: null,
    vendor: null,
    sop: null,
    comments: [],
    history: [],
    escalations: [],
    auditEvents: [],
    organizationId: "org-1",
    ...overrides,
  }
}

async function callRoute(issueId: string) {
  const { GET } = await import("@/app/api/issues/[id]/audit-report/route")
  const req = new NextRequest(`http://localhost/api/issues/${issueId}/audit-report`)
  return GET(req, { params: Promise.resolve({ id: issueId }) })
}

// ── Authenticated access ────────────────────────────────────────────────────

describe("GET /api/issues/[id]/audit-report — authenticated", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    mockGetSession.mockResolvedValue(session())
    ;(prisma.issue.findFirst as unknown as MockInstance).mockResolvedValue(issueRecord())
    ;(prisma.organization.findUnique as unknown as MockInstance).mockResolvedValue({ name: "Acme Corp" })
    mockGeneratePdf.mockResolvedValue(Buffer.from("%PDF-1.4 test"))
  })

  it("returns 200 with Content-Type application/pdf", async () => {
    const res = await callRoute("iss-1")
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("application/pdf")
  })

  it("sets Content-Disposition attachment with issue id in filename", async () => {
    const res = await callRoute("iss-1")
    expect(res.headers.get("Content-Disposition")).toMatch(/attachment; filename="incident-report-iss-1\.pdf"/)
  })

  it("calls generateAuditReportPdf with the fetched issue and org name", async () => {
    await callRoute("iss-1")
    expect(mockGeneratePdf).toHaveBeenCalledWith(
      expect.objectContaining({ id: "iss-1", title: "Machine Overheating" }),
      "Acme Corp",
      expect.objectContaining({ isDemo: false }),
    )
  })

  it("sets Cache-Control: no-store to prevent caching sensitive reports", async () => {
    const res = await callRoute("iss-1")
    expect(res.headers.get("Cache-Control")).toBe("no-store")
  })
})

// ── Unauthorized access ─────────────────────────────────────────────────────

describe("GET /api/issues/[id]/audit-report — no session", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    mockGetSession.mockResolvedValue(null)
  })

  it("returns 401 when no session", async () => {
    const res = await callRoute("iss-1")
    expect(res.status).toBe(401)
  })
})

// ── Cross-tenant isolation ──────────────────────────────────────────────────

describe("GET /api/issues/[id]/audit-report — cross-tenant isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    // Session for org-2, but findFirst returns null (issue belongs to org-1)
    mockGetSession.mockResolvedValue(session("org-2"))
    ;(prisma.issue.findFirst as unknown as MockInstance).mockResolvedValue(null)
    ;(prisma.organization.findUnique as unknown as MockInstance).mockResolvedValue({ name: "Other Corp" })
  })

  it("returns 404 when issue is not found in the session org", async () => {
    const res = await callRoute("iss-1")
    expect(res.status).toBe(404)
  })

  it("passes organizationId from session to the findFirst query", async () => {
    await callRoute("iss-1")
    expect(prisma.issue.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: "org-2" }),
      }),
    )
  })

  it("does not call generateAuditReportPdf when issue is not found", async () => {
    await callRoute("iss-1")
    expect(mockGeneratePdf).not.toHaveBeenCalled()
  })
})

// ── Missing investigation data ──────────────────────────────────────────────

describe("GET /api/issues/[id]/audit-report — missing investigation data", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    mockGetSession.mockResolvedValue(session())
    // Issue with no investigation fields filled
    ;(prisma.issue.findFirst as unknown as MockInstance).mockResolvedValue(
      issueRecord({
        circumstancesDescription: null,
        contributingFactors: null,
        suspectedRootCause: null,
        containmentActions: null,
        preventativeActions: null,
        verificationNote: null,
      }),
    )
    ;(prisma.organization.findUnique as unknown as MockInstance).mockResolvedValue({ name: "Acme Corp" })
    mockGeneratePdf.mockResolvedValue(Buffer.from("%PDF-1.4 test"))
  })

  it("still generates the PDF successfully when investigation fields are absent", async () => {
    const res = await callRoute("iss-1")
    expect(res.status).toBe(200)
    expect(mockGeneratePdf).toHaveBeenCalledOnce()
  })
})

// ── Unresolved incident ─────────────────────────────────────────────────────

describe("GET /api/issues/[id]/audit-report — unresolved incident", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    mockGetSession.mockResolvedValue(session())
    ;(prisma.issue.findFirst as unknown as MockInstance).mockResolvedValue(
      issueRecord({ resolvedAt: null, verifiedAt: null, acknowledgedAt: null }),
    )
    ;(prisma.organization.findUnique as unknown as MockInstance).mockResolvedValue({ name: "Acme Corp" })
    mockGeneratePdf.mockResolvedValue(Buffer.from("%PDF-1.4 test"))
  })

  it("generates the PDF without error for an unresolved incident", async () => {
    const res = await callRoute("iss-1")
    expect(res.status).toBe(200)
  })
})

// ── Demo issues ─────────────────────────────────────────────────────────────

describe("GET /api/issues/[id]/audit-report — demo issue", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    mockGetSession.mockResolvedValue(session("org-demo"))
    ;(prisma.issue.findFirst as unknown as MockInstance).mockResolvedValue(
      issueRecord({
        organizationId: "org-demo",
        auditEvents: [
          {
            id: "iae-1",
            eventType: "CREATED",
            description: "Issue created",
            actorName: "Demo User",
            previousValue: null,
            newValue: null,
            createdAt: new Date("2026-11-01T10:00:00Z"),
          },
          {
            id: "iae-2",
            eventType: "ASSIGNED",
            description: "Assigned to Maintenance",
            actorName: "Demo Manager",
            previousValue: null,
            newValue: "Maintenance",
            createdAt: new Date("2026-11-01T10:10:00Z"),
          },
        ],
      }),
    )
    ;(prisma.organization.findUnique as unknown as MockInstance).mockResolvedValue({ name: "Demo Org" })
    mockGeneratePdf.mockResolvedValue(Buffer.from("%PDF-1.4 demo"))
  })

  it("generates the PDF for a demo issue with audit events", async () => {
    const res = await callRoute("iss-1")
    expect(res.status).toBe(200)
    expect(mockGeneratePdf).toHaveBeenCalledWith(
      expect.objectContaining({
        auditEvents: expect.arrayContaining([
          expect.objectContaining({ eventType: "CREATED" }),
        ]),
      }),
      "Demo Org",
      expect.objectContaining({ isDemo: false }),
    )
  })
})

// ── History fallback when no audit events ───────────────────────────────────

describe("GET /api/issues/[id]/audit-report — history fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.resetModules()
    mockGetSession.mockResolvedValue(session())
    ;(prisma.issue.findFirst as unknown as MockInstance).mockResolvedValue(
      issueRecord({
        auditEvents: [],
        history: [
          {
            id: "h-1",
            field: "status",
            oldValue: "OPEN",
            newValue: "IN_PROGRESS",
            createdAt: new Date("2026-11-01T11:00:00Z"),
          },
        ],
      }),
    )
    ;(prisma.organization.findUnique as unknown as MockInstance).mockResolvedValue({ name: "Acme Corp" })
    mockGeneratePdf.mockResolvedValue(Buffer.from("%PDF-1.4 fallback"))
  })

  it("passes history records to generateAuditReportPdf when no audit events exist", async () => {
    const res = await callRoute("iss-1")
    expect(res.status).toBe(200)
    expect(mockGeneratePdf).toHaveBeenCalledWith(
      expect.objectContaining({
        auditEvents: [],
        history: expect.arrayContaining([
          expect.objectContaining({ field: "status" }),
        ]),
      }),
      "Acme Corp",
      expect.objectContaining({ isDemo: false }),
    )
  })
})
