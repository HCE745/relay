/**
 * Unit tests for credential-hmac.ts
 *
 * Covers:
 * - normalizeCredential: trims whitespace only; preserves case, leading zeros, all characters
 * - computeCredentialIndex: deterministic, HMAC-SHA256, different inputs → different outputs
 * - maskCredential: "***" + last min(4, n-3) chars; short values → "***"
 * - Credential uniqueness model: same value + same secret → same index (org-scoped lookup)
 */

import { describe, it, expect, vi } from "vitest"

vi.mock("server-only", () => ({}))

process.env.CREDENTIAL_HMAC_SECRET = "test-hmac-secret-32-chars-xxxxxx"

import { normalizeCredential, computeCredentialIndex, maskCredential } from "@/lib/credential-hmac"

// ── normalizeCredential ───────────────────────────────────────────────────────

describe("normalizeCredential", () => {
  it("trims leading and trailing whitespace", () => {
    expect(normalizeCredential("  abc  ")).toBe("abc")
    expect(normalizeCredential("\tabc\n")).toBe("abc")
  })

  it("preserves internal case — not lowercased", () => {
    expect(normalizeCredential("AbC123")).toBe("AbC123")
    expect(normalizeCredential("UPPER")).toBe("UPPER")
    expect(normalizeCredential("lower")).toBe("lower")
  })

  it("preserves leading zeros", () => {
    expect(normalizeCredential("00123")).toBe("00123")
    expect(normalizeCredential("0001")).toBe("0001")
  })

  it("preserves alphanumeric characters unchanged", () => {
    const code = "aB3Xz9"
    expect(normalizeCredential(code)).toBe(code)
  })

  it("preserves empty string as empty string", () => {
    expect(normalizeCredential("")).toBe("")
    expect(normalizeCredential("   ")).toBe("")
  })

  it("access code is NOT numeric-only forced — alphanumeric preserved", () => {
    // Access codes are alphanumeric by spec; ensure normalization doesn't strip letters
    const accessCode = "K7mR2p"
    expect(normalizeCredential(accessCode)).toBe("K7mR2p")
  })
})

// ── computeCredentialIndex ────────────────────────────────────────────────────

describe("computeCredentialIndex", () => {
  it("returns a hex string of 64 characters (SHA-256 output)", () => {
    const idx = computeCredentialIndex("test-value")
    expect(typeof idx).toBe("string")
    expect(idx).toMatch(/^[0-9a-f]{64}$/)
  })

  it("is deterministic — same input produces same output", () => {
    const a = computeCredentialIndex("EMP-001")
    const b = computeCredentialIndex("EMP-001")
    expect(a).toBe(b)
  })

  it("different inputs produce different indices", () => {
    const a = computeCredentialIndex("EMP-001")
    const b = computeCredentialIndex("EMP-002")
    expect(a).not.toBe(b)
  })

  it("case-sensitive — 'ABC' and 'abc' are distinct", () => {
    const upper = computeCredentialIndex("ABC")
    const lower = computeCredentialIndex("abc")
    expect(upper).not.toBe(lower)
  })

  it("leading zeros preserved — '001' and '1' produce different indices", () => {
    const withZero = computeCredentialIndex("001")
    const without  = computeCredentialIndex("1")
    expect(withZero).not.toBe(without)
  })

  it("org-scoped lookup model: same value under same HMAC key → same index (database can use exact match)", () => {
    // This models the lookup: WHERE credentialIndex = ? AND organizationId = ?
    // Both sides compute the same HMAC, so the lookup is O(1)
    const enrolled = computeCredentialIndex(normalizeCredential("  K7mR2p  "))
    const login    = computeCredentialIndex(normalizeCredential("K7mR2p"))
    expect(enrolled).toBe(login)
  })
})

// ── maskCredential ────────────────────────────────────────────────────────────

describe("maskCredential", () => {
  it("returns '***' for a 3-character or shorter value", () => {
    expect(maskCredential("abc")).toBe("***")
    expect(maskCredential("ab")).toBe("***")
    expect(maskCredential("a")).toBe("***")
    expect(maskCredential("")).toBe("***")
  })

  it("shows last 4 chars with *** prefix for a value > 7 chars", () => {
    expect(maskCredential("12345678")).toBe("***5678")
    expect(maskCredential("abcdefgh")).toBe("***efgh")
  })

  it("for a 7-char value, shows last 4 chars", () => {
    expect(maskCredential("1234567")).toBe("***4567")
  })

  it("for a 4-char value shows only 1 char (n-3=1 < 4)", () => {
    expect(maskCredential("abcd")).toBe("***d")
  })

  it("for a 5-char value shows last 2 chars", () => {
    expect(maskCredential("abcde")).toBe("***de")
  })

  it("for a 6-char value shows last 3 chars", () => {
    expect(maskCredential("abcdef")).toBe("***def")
  })

  it("employee credential masking is consistent with spec: last min(4, n-3) chars", () => {
    // 6-char alphanumeric access code → *** + last 3
    expect(maskCredential("K7mR2p")).toBe("***R2p")
    // Employee ID with leading zeros — n=5, tail=min(4,2)=2 → last 2 chars
    expect(maskCredential("00123")).toBe("***23")
  })
})
