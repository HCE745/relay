/**
 * Read-only production smoke tests — public pages only.
 *
 * These tests make no state changes. They verify that the production deployment
 * serves expected pages with correct status codes and key UI landmarks.
 *
 * Run against production:
 *   BASE_URL=https://app.getrelay.software npx playwright test --config apps/relay/playwright.config.ts
 */

import { test, expect } from "@playwright/test"

// ── /login — standard login page ─────────────────────────────────────────────

test("GET /login — serves the login page", async ({ page }) => {
  const res = await page.goto("/login")
  expect(res?.status()).toBe(200)
})

test("/login — page title contains Relay or Login", async ({ page }) => {
  await page.goto("/login")
  const title = await page.title()
  expect(title.toLowerCase()).toMatch(/relay|login/i)
})

test("/login — email input is present for standard login", async ({ page }) => {
  await page.goto("/login")
  // Standard /login renders an email+password form for non-device browsers
  await expect(page.locator("input[type='email'], input[name='email']")).toBeVisible({ timeout: 8000 })
})

// ── /kiosk/login — employee kiosk login ──────────────────────────────────────

test("GET /kiosk/login — serves the kiosk login page (200 or redirect)", async ({ page }) => {
  const res = await page.goto("/kiosk/login")
  // May redirect to /login for unregistered devices, but should not 404 or 500
  expect([200, 301, 302, 303, 307, 308]).toContain(res?.status() ?? 200)
  // Final URL should be within the same origin
  expect(page.url()).toMatch(/app\.getrelay\.software/)
})

// ── /api/health — health endpoint ────────────────────────────────────────────

test("GET /api/health — returns 200", async ({ request }) => {
  const res = await request.get("/api/health")
  expect(res.status()).toBe(200)
})

// ── /dashboard — requires auth, should redirect ───────────────────────────────

test("GET /dashboard — unauthenticated request redirects to login", async ({ page }) => {
  await page.goto("/dashboard")
  // Should redirect to /login or similar — must not show dashboard content
  await page.waitForURL(/\/(login|auth|signin)/, { timeout: 8000 }).catch(() => {})
  const url = page.url()
  // Either redirected to login or we see a login form
  const hasLoginForm = await page.locator("input[type='email'], input[name='email']").count()
  const redirectedToLogin = /\/(login|auth|signin)/.test(url)
  expect(hasLoginForm > 0 || redirectedToLogin).toBe(true)
})

// ── /kiosk/dashboard — requires auth ─────────────────────────────────────────

test("GET /kiosk/dashboard — unauthenticated redirects to a login page", async ({ page }) => {
  await page.goto("/kiosk/dashboard")
  // May redirect to /kiosk/login (kiosk client redirect) or /login (middleware redirect)
  // depending on whether a device cookie is present. Either is correct.
  await page.waitForURL(/\/(kiosk\/)?login/, { timeout: 8000 }).catch(() => {})
  expect(page.url()).toMatch(/\/(login|kiosk\/login)/)
})
