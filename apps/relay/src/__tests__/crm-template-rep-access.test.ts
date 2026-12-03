/**
 * Tests for rep-owned email templates (migration 0076).
 *
 * Verifies:
 *  - sales_rep can create their own templates (POST sets createdByRepId)
 *  - sales_rep can edit and delete their own templates
 *  - sales_rep cannot edit or delete another rep's templates
 *  - sales_rep cannot edit or delete system templates
 *  - manager can create, edit and delete any non-system template
 *  - GET returns ownedByCurrentUser flag per template
 *  - GET returns isRep flag for frontend gating
 */

import { describe, it, expect, vi, beforeEach } from "vitest"
import { NextRequest } from "next/server"

vi.mock("server-only", () => ({}))

vi.mock("@/lib/session", () => ({
  getSession: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({
  prisma: {
    salesUser:         { findUnique: vi.fn() },
    crmEmailTemplate:  { findMany: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), findUnique: vi.fn() },
  },
}))

import { getSession } from "@/lib/session"
import { prisma }     from "@/lib/prisma"

const mockGetSession = vi.mocked(getSession)
const mockUserFind   = vi.mocked(prisma.salesUser.findUnique)
const mockTplMany    = vi.mocked(prisma.crmEmailTemplate.findMany)
const mockTplCreate  = vi.mocked(prisma.crmEmailTemplate.create)
const mockTplUpdate  = vi.mocked(prisma.crmEmailTemplate.update)
const mockTplDelete  = vi.mocked(prisma.crmEmailTemplate.delete)
const mockTplOne     = vi.mocked(prisma.crmEmailTemplate.findUnique)

const RACHEL_ID  = "rachel-id"
const OTHER_REP  = "other-rep-id"
const TEMPLATE_A = "tpl-rachel-own"
const TEMPLATE_B = "tpl-other-rep"
const TEMPLATE_S = "tpl-system"

function repSession(id: string) {
  return { superAdmin: false, salesUserId: id, salesUserRole: "sales_rep", name: "Rep" } as never
}
function managerSession() {
  return { superAdmin: false, salesUserId: "mgr-id", salesUserRole: "admin_sales", name: "Mgr" } as never
}
function repDbUser() {
  return { isActive: true, role: "sales_rep", name: "Rachel", isDemo: false } as never
}
function managerDbUser() {
  return { isActive: true, role: "admin_sales", name: "Manager", isDemo: false } as never
}

function makeReq(method: string, body?: unknown) {
  return new NextRequest("http://localhost/api/sales/templates", {
    method,
    ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}),
  })
}
function makeReqId(method: string, id: string, body?: unknown) {
  return new NextRequest(`http://localhost/api/sales/templates/${id}`, {
    method,
    ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}),
  })
}

import { GET, POST } from "@/app/api/sales/templates/route"
import { PATCH, DELETE } from "@/app/api/sales/templates/[id]/route"

beforeEach(() => { vi.clearAllMocks() })

// ─── GET ──────────────────────────────────────────────────────────────────────

describe("GET /api/sales/templates", () => {
  it("returns templates with ownedByCurrentUser for rep", async () => {
    mockGetSession.mockResolvedValue(repSession(RACHEL_ID))
    mockUserFind.mockResolvedValue(repDbUser())
    mockTplMany.mockResolvedValue([
      { id: TEMPLATE_A, name: "My tpl",   subject: "s1", body: "b1", isSystem: false, createdByRepId: RACHEL_ID, createdAt: new Date(), updatedAt: new Date() },
      { id: TEMPLATE_B, name: "Other tpl",subject: "s2", body: "b2", isSystem: false, createdByRepId: OTHER_REP, createdAt: new Date(), updatedAt: new Date() },
      { id: TEMPLATE_S, name: "System",   subject: "s3", body: "b3", isSystem: true,  createdByRepId: null,      createdAt: new Date(), updatedAt: new Date() },
    ] as never)

    const res  = await GET()
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.isRep).toBe(true)
    expect(body.isManager).toBe(false)

    const own = body.templates.find((t: { id: string }) => t.id === TEMPLATE_A)
    const other = body.templates.find((t: { id: string }) => t.id === TEMPLATE_B)
    const sys = body.templates.find((t: { id: string }) => t.id === TEMPLATE_S)

    expect(own.ownedByCurrentUser).toBe(true)
    expect(other.ownedByCurrentUser).toBe(false)
    expect(sys.ownedByCurrentUser).toBe(false)
  })

  it("returns isManager=true and ownedByCurrentUser=false for manager", async () => {
    mockGetSession.mockResolvedValue(managerSession())
    mockUserFind.mockResolvedValue(managerDbUser())
    mockTplMany.mockResolvedValue([
      { id: TEMPLATE_A, name: "t", subject: "s", body: "b", isSystem: false, createdByRepId: RACHEL_ID, createdAt: new Date(), updatedAt: new Date() },
    ] as never)

    const res  = await GET()
    const body = await res.json()
    expect(body.isManager).toBe(true)
    expect(body.isRep).toBe(false)
    expect(body.templates[0].ownedByCurrentUser).toBe(false) // manager has no currentRepId
  })
})

// ─── POST ─────────────────────────────────────────────────────────────────────

describe("POST /api/sales/templates", () => {
  it("rep can create template — createdByRepId set to their ID", async () => {
    mockGetSession.mockResolvedValue(repSession(RACHEL_ID))
    mockUserFind.mockResolvedValue(repDbUser())
    const created = { id: "new-tpl", name: "New", subject: "Sub", body: "Body", createdByRepId: RACHEL_ID, isSystem: false }
    mockTplCreate.mockResolvedValue(created as never)

    const res  = await POST(makeReq("POST", { name: "New", subject: "Sub", body: "Body" }))
    const body = await res.json()

    expect(res.status).toBe(201)
    expect(mockTplCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ name: "New", subject: "Sub", body: "Body", createdByRepId: RACHEL_ID }),
    })
    expect(body.template.id).toBe("new-tpl")
  })

  it("manager can create template — createdByRepId not set", async () => {
    mockGetSession.mockResolvedValue(managerSession())
    mockUserFind.mockResolvedValue(managerDbUser())
    mockTplCreate.mockResolvedValue({ id: "mgr-tpl" } as never)

    await POST(makeReq("POST", { name: "Mgr Tpl", subject: "s", body: "b" }))
    expect(mockTplCreate).toHaveBeenCalledWith({
      data: expect.not.objectContaining({ createdByRepId: expect.anything() }),
    })
  })

  it("returns 400 for missing fields", async () => {
    mockGetSession.mockResolvedValue(repSession(RACHEL_ID))
    mockUserFind.mockResolvedValue(repDbUser())
    const res = await POST(makeReq("POST", { name: "Only name" }))
    expect(res.status).toBe(400)
  })

  it("returns 401 for unauthenticated", async () => {
    mockGetSession.mockResolvedValue(null)
    const res = await POST(makeReq("POST", { name: "x", subject: "y", body: "z" }))
    expect(res.status).toBe(401)
  })
})

// ─── PATCH ────────────────────────────────────────────────────────────────────

describe("PATCH /api/sales/templates/[id]", () => {
  it("rep can edit their own template", async () => {
    mockGetSession.mockResolvedValue(repSession(RACHEL_ID))
    mockUserFind.mockResolvedValue(repDbUser())
    mockTplOne.mockResolvedValue({ id: TEMPLATE_A, createdByRepId: RACHEL_ID, isSystem: false } as never)
    mockTplUpdate.mockResolvedValue({ id: TEMPLATE_A, name: "Updated" } as never)

    const res = await PATCH(makeReqId("PATCH", TEMPLATE_A, { name: "Updated" }), { params: Promise.resolve({ id: TEMPLATE_A }) })
    expect(res.status).toBe(200)
  })

  it("rep cannot edit another rep's template", async () => {
    mockGetSession.mockResolvedValue(repSession(RACHEL_ID))
    mockUserFind.mockResolvedValue(repDbUser())
    mockTplOne.mockResolvedValue({ id: TEMPLATE_B, createdByRepId: OTHER_REP, isSystem: false } as never)

    const res = await PATCH(makeReqId("PATCH", TEMPLATE_B, { name: "Steal" }), { params: Promise.resolve({ id: TEMPLATE_B }) })
    expect(res.status).toBe(403)
    expect(mockTplUpdate).not.toHaveBeenCalled()
  })

  it("rep cannot edit a system template", async () => {
    mockGetSession.mockResolvedValue(repSession(RACHEL_ID))
    mockUserFind.mockResolvedValue(repDbUser())
    mockTplOne.mockResolvedValue({ id: TEMPLATE_S, createdByRepId: null, isSystem: true } as never)

    const res = await PATCH(makeReqId("PATCH", TEMPLATE_S, { name: "Steal" }), { params: Promise.resolve({ id: TEMPLATE_S }) })
    expect(res.status).toBe(403)
    expect(mockTplUpdate).not.toHaveBeenCalled()
  })

  it("manager can edit any non-system template", async () => {
    mockGetSession.mockResolvedValue(managerSession())
    mockUserFind.mockResolvedValue(managerDbUser())
    mockTplUpdate.mockResolvedValue({ id: TEMPLATE_B, name: "Manager edit" } as never)

    const res = await PATCH(makeReqId("PATCH", TEMPLATE_B, { name: "Manager edit" }), { params: Promise.resolve({ id: TEMPLATE_B }) })
    // Manager doesn't hit the ownership check path
    expect(mockTplOne).not.toHaveBeenCalled()
    expect(res.status).toBe(200)
  })
})

// ─── DELETE ───────────────────────────────────────────────────────────────────

describe("DELETE /api/sales/templates/[id]", () => {
  it("rep can delete their own template", async () => {
    mockGetSession.mockResolvedValue(repSession(RACHEL_ID))
    mockUserFind.mockResolvedValue(repDbUser())
    mockTplOne.mockResolvedValue({ id: TEMPLATE_A, createdByRepId: RACHEL_ID, isSystem: false } as never)
    mockTplDelete.mockResolvedValue({ id: TEMPLATE_A } as never)

    const res = await DELETE(makeReqId("DELETE", TEMPLATE_A), { params: Promise.resolve({ id: TEMPLATE_A }) })
    expect(res.status).toBe(200)
    expect(mockTplDelete).toHaveBeenCalledWith({ where: { id: TEMPLATE_A } })
  })

  it("rep cannot delete another rep's template", async () => {
    mockGetSession.mockResolvedValue(repSession(RACHEL_ID))
    mockUserFind.mockResolvedValue(repDbUser())
    mockTplOne.mockResolvedValue({ id: TEMPLATE_B, createdByRepId: OTHER_REP, isSystem: false } as never)

    const res = await DELETE(makeReqId("DELETE", TEMPLATE_B), { params: Promise.resolve({ id: TEMPLATE_B }) })
    expect(res.status).toBe(403)
    expect(mockTplDelete).not.toHaveBeenCalled()
  })

  it("rep cannot delete a system template", async () => {
    mockGetSession.mockResolvedValue(repSession(RACHEL_ID))
    mockUserFind.mockResolvedValue(repDbUser())
    mockTplOne.mockResolvedValue({ id: TEMPLATE_S, createdByRepId: null, isSystem: true } as never)

    const res = await DELETE(makeReqId("DELETE", TEMPLATE_S), { params: Promise.resolve({ id: TEMPLATE_S }) })
    expect(res.status).toBe(403)
    expect(mockTplDelete).not.toHaveBeenCalled()
  })

  it("manager can delete any non-system template regardless of owner", async () => {
    mockGetSession.mockResolvedValue(managerSession())
    mockUserFind.mockResolvedValue(managerDbUser())
    mockTplOne.mockResolvedValue({ id: TEMPLATE_A, createdByRepId: RACHEL_ID, isSystem: false } as never)
    mockTplDelete.mockResolvedValue({ id: TEMPLATE_A } as never)

    const res = await DELETE(makeReqId("DELETE", TEMPLATE_A), { params: Promise.resolve({ id: TEMPLATE_A }) })
    expect(res.status).toBe(200)
  })
})
