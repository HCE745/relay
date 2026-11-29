/**
 * Unit tests for staged-credentials.ts lifecycle functions.
 *
 * Covers:
 * - stageCredentialsForInvitation: happy path (creates lookup + staged records)
 * - stageCredentialsForInvitation: SingleCodeLookup collision → throws "collision:TYPE:masked"
 * - stageCredentialsForInvitation: StagedCredential collision → throws "collision:TYPE:masked"
 * - applyStagedCredentials: no staged records → early return
 * - applyStagedCredentials: BADGE → creates EmployeeBadge
 * - applyStagedCredentials: EMPLOYEE_ID → updates User.employeeId + upserts EmployeeCredential
 * - applyStagedCredentials: ACCESS_CODE → upserts EmployeeCredential with hash
 * - applyStagedCredentials: deletes staged records after promotion
 * - releaseStagedCredentials: no staged records → no-op
 * - releaseStagedCredentials: releases both SingleCodeLookup and StagedCredential
 * - cleanupExpiredStagedCredentials: no expired records → no-op
 * - cleanupExpiredStagedCredentials: batch-releases expired invitations
 */

import { describe, it, expect, vi, beforeEach } from "vitest"

process.env.SESSION_SECRET         = "test-session-secret-32-chars-xx"
process.env.CREDENTIAL_HMAC_SECRET = "test-hmac-secret-32-chars-xxxxxx"

vi.mock("server-only", () => ({}))

vi.mock("bcryptjs", () => ({
  hash: vi.fn().mockResolvedValue("hashed-value"),
}))

// ── Prisma transaction mock ───────────────────────────────────────────────────

const mockSingleLookupFindUnique = vi.fn()
const mockSingleLookupCreate     = vi.fn()
const mockSingleLookupDeleteMany = vi.fn()
const mockStagedFindFirst        = vi.fn()
const mockStagedFindMany         = vi.fn()
const mockStagedCreate           = vi.fn()
const mockStagedDeleteMany       = vi.fn()
const mockBadgeCreate            = vi.fn()
const mockEmpCredUpsert          = vi.fn()
const mockUserUpdate             = vi.fn()
const mockTxFn                   = vi.fn()

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: (...a: unknown[]) => mockTxFn(...a),
    stagedCredential: {
      findMany:  (...a: unknown[]) => mockStagedFindMany(...a),
      deleteMany: (...a: unknown[]) => mockStagedDeleteMany(...a),
    },
    singleCodeLookup: {
      deleteMany: (...a: unknown[]) => mockSingleLookupDeleteMany(...a),
    },
  },
}))

// tx mock — passed to functions as the transaction object
function makeFakeTx() {
  return {
    singleCodeLookup: {
      findUnique:  (...a: unknown[]) => mockSingleLookupFindUnique(...a),
      create:      (...a: unknown[]) => mockSingleLookupCreate(...a),
      deleteMany:  (...a: unknown[]) => mockSingleLookupDeleteMany(...a),
    },
    stagedCredential: {
      findFirst:   (...a: unknown[]) => mockStagedFindFirst(...a),
      findMany:    (...a: unknown[]) => mockStagedFindMany(...a),
      create:      (...a: unknown[]) => mockStagedCreate(...a),
      deleteMany:  (...a: unknown[]) => mockStagedDeleteMany(...a),
    },
    employeeBadge: {
      create: (...a: unknown[]) => mockBadgeCreate(...a),
    },
    employeeCredential: {
      upsert: (...a: unknown[]) => mockEmpCredUpsert(...a),
    },
    user: {
      update: (...a: unknown[]) => mockUserUpdate(...a),
    },
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockSingleLookupFindUnique.mockResolvedValue(null)
  mockStagedFindFirst.mockResolvedValue(null)
  mockSingleLookupCreate.mockResolvedValue({})
  mockStagedCreate.mockResolvedValue({})
  mockStagedDeleteMany.mockResolvedValue({ count: 0 })
  mockSingleLookupDeleteMany.mockResolvedValue({ count: 0 })
  mockBadgeCreate.mockResolvedValue({})
  mockEmpCredUpsert.mockResolvedValue({})
  mockUserUpdate.mockResolvedValue({})
})

// ── stageCredentialsForInvitation ─────────────────────────────────────────────

describe("stageCredentialsForInvitation", () => {
  it("creates SingleCodeLookup + StagedCredential for each credential", async () => {
    const { stageCredentialsForInvitation } = await import("@/lib/staged-credentials")
    const tx = makeFakeTx()
    await stageCredentialsForInvitation(tx as never, {
      organizationId: "org-1",
      invitationId:   "inv-1",
      expiresAt:      new Date(Date.now() + 86400000),
      credentials:    [{ credentialType: "EMPLOYEE_ID", rawValue: "EMP-001" }],
    })
    expect(mockSingleLookupCreate).toHaveBeenCalledOnce()
    expect(mockStagedCreate).toHaveBeenCalledOnce()
    expect(mockStagedCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        invitationId:    "inv-1",
        organizationId:  "org-1",
        credentialType:  "EMPLOYEE_ID",
        rawValue:        expect.any(String),
      }),
    }))
  })

  it("stores rawValue for EMPLOYEE_ID (needed for User.employeeId at acceptance)", async () => {
    const { stageCredentialsForInvitation } = await import("@/lib/staged-credentials")
    const tx = makeFakeTx()
    await stageCredentialsForInvitation(tx as never, {
      organizationId: "org-1",
      invitationId:   "inv-1",
      expiresAt:      new Date(Date.now() + 86400000),
      credentials:    [{ credentialType: "EMPLOYEE_ID", rawValue: "EMP-001" }],
    })
    expect(mockStagedCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ rawValue: expect.any(String) }),
    }))
  })

  it("stores null rawValue for ACCESS_CODE (secret not stored plaintext)", async () => {
    const { stageCredentialsForInvitation } = await import("@/lib/staged-credentials")
    const tx = makeFakeTx()
    await stageCredentialsForInvitation(tx as never, {
      organizationId: "org-1",
      invitationId:   "inv-1",
      expiresAt:      new Date(Date.now() + 86400000),
      credentials:    [{ credentialType: "ACCESS_CODE", rawValue: "ABC123" }],
    })
    expect(mockStagedCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ rawValue: null }),
    }))
  })

  it("throws collision error when SingleCodeLookup entry already exists", async () => {
    const { stageCredentialsForInvitation } = await import("@/lib/staged-credentials")
    mockSingleLookupFindUnique.mockResolvedValue({ credentialIndex: "some-idx" })
    const tx = makeFakeTx()
    await expect(
      stageCredentialsForInvitation(tx as never, {
        organizationId: "org-1",
        invitationId:   "inv-1",
        expiresAt:      new Date(Date.now() + 86400000),
        credentials:    [{ credentialType: "BADGE", rawValue: "BADGE-TOKEN" }],
      })
    ).rejects.toThrow(/collision/)
    // SingleCodeLookup create should NOT have been called
    expect(mockSingleLookupCreate).not.toHaveBeenCalled()
  })

  it("throws collision error when StagedCredential already holds the same index", async () => {
    const { stageCredentialsForInvitation } = await import("@/lib/staged-credentials")
    mockStagedFindFirst.mockResolvedValue({ credentialIndex: "some-idx" })
    const tx = makeFakeTx()
    await expect(
      stageCredentialsForInvitation(tx as never, {
        organizationId: "org-1",
        invitationId:   "inv-2",
        expiresAt:      new Date(Date.now() + 86400000),
        credentials:    [{ credentialType: "ACCESS_CODE", rawValue: "ABC123" }],
      })
    ).rejects.toThrow(/collision/)
  })

  it("collision error message names the credential type", async () => {
    const { stageCredentialsForInvitation } = await import("@/lib/staged-credentials")
    mockSingleLookupFindUnique.mockResolvedValue({ credentialIndex: "x" })
    const tx = makeFakeTx()
    await expect(
      stageCredentialsForInvitation(tx as never, {
        organizationId: "org-1",
        invitationId:   "inv-1",
        expiresAt:      new Date(),
        credentials:    [{ credentialType: "EMPLOYEE_ID", rawValue: "EMP-999" }],
      })
    ).rejects.toThrow(/EMPLOYEE_ID/)
  })
})

// ── applyStagedCredentials ────────────────────────────────────────────────────

describe("applyStagedCredentials", () => {
  it("returns without error when no staged records exist", async () => {
    const { applyStagedCredentials } = await import("@/lib/staged-credentials")
    mockStagedFindMany.mockResolvedValue([])
    const tx = makeFakeTx()
    await expect(
      applyStagedCredentials(tx as never, { organizationId: "org-1", invitationId: "inv-1", userId: "u-1" })
    ).resolves.toBeUndefined()
    expect(mockBadgeCreate).not.toHaveBeenCalled()
    expect(mockEmpCredUpsert).not.toHaveBeenCalled()
  })

  it("creates EmployeeBadge for BADGE credential", async () => {
    const { applyStagedCredentials } = await import("@/lib/staged-credentials")
    mockStagedFindMany.mockResolvedValue([{
      credentialType: "BADGE",
      credentialIndex: "idx-badge",
      credentialHash:  "hashed",
      maskedDisplay:   "***",
      rawValue:        null,
    }])
    const tx = makeFakeTx()
    await applyStagedCredentials(tx as never, { organizationId: "org-1", invitationId: "inv-1", userId: "u-1" })
    expect(mockBadgeCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        userId:          "u-1",
        organizationId:  "org-1",
        badgeType:       "THIRD_PARTY",
        credentialIndex: "idx-badge",
        isActive:        true,
      }),
    }))
  })

  it("updates User.employeeId and upserts EmployeeCredential for EMPLOYEE_ID", async () => {
    const { applyStagedCredentials } = await import("@/lib/staged-credentials")
    mockStagedFindMany.mockResolvedValue([{
      credentialType:  "EMPLOYEE_ID",
      credentialIndex: "idx-empid",
      credentialHash:  "hashed",
      maskedDisplay:   "EMP***",
      rawValue:        "EMP-001",
    }])
    const tx = makeFakeTx()
    await applyStagedCredentials(tx as never, { organizationId: "org-1", invitationId: "inv-1", userId: "u-1" })
    expect(mockUserUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "u-1" },
      data:  expect.objectContaining({ employeeId: "EMP-001" }),
    }))
    expect(mockEmpCredUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ employeeIdEnabled: true }),
      update: expect.objectContaining({ employeeIdEnabled: true }),
    }))
  })

  it("upserts EmployeeCredential for ACCESS_CODE", async () => {
    const { applyStagedCredentials } = await import("@/lib/staged-credentials")
    mockStagedFindMany.mockResolvedValue([{
      credentialType:  "ACCESS_CODE",
      credentialIndex: "idx-code",
      credentialHash:  "hashed-code",
      maskedDisplay:   "ABC***",
      rawValue:        null,
    }])
    const tx = makeFakeTx()
    await applyStagedCredentials(tx as never, { organizationId: "org-1", invitationId: "inv-1", userId: "u-1" })
    expect(mockEmpCredUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ accessCodeEnabled: true, accessCodeIndex: "idx-code", accessCodeHash: "hashed-code" }),
      update: expect.objectContaining({ accessCodeEnabled: true, accessCodeIndex: "idx-code", accessCodeHash: "hashed-code" }),
    }))
    expect(mockUserUpdate).not.toHaveBeenCalled()
  })

  it("deletes all staged records after promotion (SingleCodeLookup entries remain)", async () => {
    const { applyStagedCredentials } = await import("@/lib/staged-credentials")
    mockStagedFindMany.mockResolvedValue([{
      credentialType: "BADGE", credentialIndex: "idx-b", credentialHash: "h", maskedDisplay: "***", rawValue: null,
    }])
    const tx = makeFakeTx()
    await applyStagedCredentials(tx as never, { organizationId: "org-1", invitationId: "inv-1", userId: "u-1" })
    expect(mockStagedDeleteMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ invitationId: "inv-1", organizationId: "org-1" }),
    }))
    // SingleCodeLookup NOT deleted by applyStagedCredentials
    expect(mockSingleLookupDeleteMany).not.toHaveBeenCalled()
  })
})

// ── releaseStagedCredentials ──────────────────────────────────────────────────

describe("releaseStagedCredentials", () => {
  it("is a no-op when no staged records exist", async () => {
    const { releaseStagedCredentials } = await import("@/lib/staged-credentials")
    mockStagedFindMany.mockResolvedValue([])
    const tx = makeFakeTx()
    await releaseStagedCredentials(tx as never, { organizationId: "org-1", invitationId: "inv-1" })
    expect(mockSingleLookupDeleteMany).not.toHaveBeenCalled()
    expect(mockStagedDeleteMany).not.toHaveBeenCalled()
  })

  it("removes both SingleCodeLookup entries and StagedCredential records", async () => {
    const { releaseStagedCredentials } = await import("@/lib/staged-credentials")
    mockStagedFindMany.mockResolvedValue([
      { credentialIndex: "idx-a" },
      { credentialIndex: "idx-b" },
    ])
    const tx = makeFakeTx()
    await releaseStagedCredentials(tx as never, { organizationId: "org-1", invitationId: "inv-1" })
    expect(mockSingleLookupDeleteMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        organizationId:  "org-1",
        credentialIndex: { in: ["idx-a", "idx-b"] },
      }),
    }))
    expect(mockStagedDeleteMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ invitationId: "inv-1", organizationId: "org-1" }),
    }))
  })
})

// ── cleanupExpiredStagedCredentials ───────────────────────────────────────────

describe("cleanupExpiredStagedCredentials", () => {
  it("is a no-op when no expired staged credentials exist", async () => {
    mockStagedFindMany.mockResolvedValue([])
    mockTxFn.mockResolvedValue([])
    const { cleanupExpiredStagedCredentials } = await import("@/lib/staged-credentials")
    await cleanupExpiredStagedCredentials()
    expect(mockTxFn).not.toHaveBeenCalled()
  })

  it("calls prisma.$transaction for each expired invitation group", async () => {
    mockStagedFindMany.mockResolvedValue([
      { organizationId: "org-1", invitationId: "inv-expired-1", credentialIndex: "idx-x" },
      { organizationId: "org-1", invitationId: "inv-expired-1", credentialIndex: "idx-y" },
    ])
    mockTxFn.mockResolvedValue([])
    const { cleanupExpiredStagedCredentials } = await import("@/lib/staged-credentials")
    await cleanupExpiredStagedCredentials()
    // One transaction per unique invitationId
    expect(mockTxFn).toHaveBeenCalledOnce()
  })
})
