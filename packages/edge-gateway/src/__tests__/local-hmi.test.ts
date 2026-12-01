/**
 * Local HMI connector tests.
 * Uses Node 18+ built-in test runner.
 * Run: node --require ts-node/register --test src/__tests__/local-hmi.test.ts
 */

import { describe, it, before, after } from "node:test"
import assert from "node:assert/strict"
import express from "express"
import http from "node:http"
import type { GatewayConfig } from "../config"

// ── Stubs ─────────────────────────────────────────────────────────────────────

type MockReportResult = { ok: boolean; issueId: string; duplicate: boolean }
let lastReportedPayload: unknown = null
let reportShouldFail = false

const mockRelay = {
  async report(payload: unknown): Promise<MockReportResult> {
    lastReportedPayload = payload
    if (reportShouldFail) throw new Error("Cloud unavailable")
    return { ok: true, issueId: "mock-issue-id", duplicate: false }
  },
}

function makeConfig(overrides: Partial<GatewayConfig> = {}): GatewayConfig {
  return {
    deviceToken: "test-token",
    apiUrl: "http://localhost:4999",
    orgSlug: "test-line",
    port: 3000,
    protocols: {},
    dedup: { windowSeconds: 60 },
    queue: { maxSize: 1000, maxAttempts: 3, drainIntervalMs: 30000, dbPath: ":memory:" },
    ...overrides,
  }
}

// ── HTTP helper ───────────────────────────────────────────────────────────────

function request(
  method: "GET" | "POST",
  url: string,
  body?: unknown,
): Promise<{ status: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url)
    const reqBody = body ? JSON.stringify(body) : undefined
    const options: http.RequestOptions = {
      hostname: parsed.hostname,
      port: parseInt(parsed.port),
      path: parsed.pathname,
      method,
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Connection": "close",
        ...(reqBody ? { "Content-Length": Buffer.byteLength(reqBody).toString() } : {}),
      },
    }
    const req = http.request(options, (res) => {
      let raw = ""
      res.on("data", (d) => (raw += d))
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode ?? 0, data: JSON.parse(raw) })
        } catch {
          resolve({ status: res.statusCode ?? 0, data: raw })
        }
      })
    })
    req.on("error", reject)
    if (reqBody) req.write(reqBody)
    req.end()
  })
}

// ── Shared server (started once for the whole suite) ──────────────────────────

const PORT = 13799
const PORT2 = 13800
let server: http.Server
let server2: http.Server

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("LocalHmiConnector", () => {
  before(async () => {
    const { LocalHmiConnector } = await import("../connectors/local-hmi")

    const app = express()
    const hmi = new LocalHmiConnector(makeConfig(), mockRelay as unknown as import("../relay-client").RelayClient)
    hmi.register(app)
    server = await new Promise<http.Server>((r) => {
      const s = app.listen(PORT, () => r(s))
    })

    // Second server with custom orgSlug for the orgSlug test
    const app2 = express()
    const hmi2 = new LocalHmiConnector(
      makeConfig({ orgSlug: "press-line-7" }),
      mockRelay as unknown as import("../relay-client").RelayClient,
    )
    hmi2.register(app2)
    server2 = await new Promise<http.Server>((r) => {
      const s = app2.listen(PORT2, () => r(s))
    })
  })

  after(async () => {
    // closeAllConnections() terminates keep-alive connections immediately (Node 18.2+)
    server.closeAllConnections()
    server2.closeAllConnections()
    await Promise.all([
      new Promise<void>((r) => server.close(() => r())),
      new Promise<void>((r) => server2.close(() => r())),
    ])
  })

  it("GET /hmi returns HTML page", async () => {
    const res = await request("GET", `http://localhost:${PORT}/hmi`)
    assert.strictEqual(res.status, 200)
    assert.ok(typeof res.data === "string" && (res.data as string).includes("<!DOCTYPE html"))
  })

  it("POST /hmi/api/request with valid category returns captured status", async () => {
    lastReportedPayload = null; reportShouldFail = false
    const res = await request("POST", `http://localhost:${PORT}/hmi/api/request`, {
      category: "maintenance",
      note: "Conveyor belt slipping",
    })
    assert.strictEqual(res.status, 200)
    const body = res.data as { id: string; status: string }
    assert.strictEqual(body.status, "captured")
    assert.ok(typeof body.id === "string")
  })

  it("POST /hmi/api/request with invalid category returns 400", async () => {
    lastReportedPayload = null; reportShouldFail = false
    const res = await request("POST", `http://localhost:${PORT}/hmi/api/request`, {
      category: "not_a_real_category",
    })
    assert.strictEqual(res.status, 400)
  })

  it("POST /hmi/api/request with missing category returns 400", async () => {
    lastReportedPayload = null; reportShouldFail = false
    const res = await request("POST", `http://localhost:${PORT}/hmi/api/request`, {})
    assert.strictEqual(res.status, 400)
  })

  it("GET /hmi/api/request/:id returns 404 for unknown id", async () => {
    const res = await request("GET", `http://localhost:${PORT}/hmi/api/request/nonexistent-id`)
    assert.strictEqual(res.status, 404)
  })

  it("submitted request is eventually retrievable by id", async () => {
    lastReportedPayload = null; reportShouldFail = false
    const post = await request("POST", `http://localhost:${PORT}/hmi/api/request`, {
      category: "quality",
    })
    const { id } = post.data as { id: string }

    // Wait for async cloud dispatch
    await new Promise((r) => setTimeout(r, 150))

    const get = await request("GET", `http://localhost:${PORT}/hmi/api/request/${id}`)
    assert.strictEqual(get.status, 200)
    const data = get.data as { id: string; category: string; cloudConfirmed: boolean }
    assert.strictEqual(data.id, id)
    assert.strictEqual(data.category, "quality")
    assert.strictEqual(data.cloudConfirmed, true)
  })

  it("cloudConfirmed is false when relay report throws", async () => {
    lastReportedPayload = null; reportShouldFail = true
    const post = await request("POST", `http://localhost:${PORT}/hmi/api/request`, {
      category: "machine_down",
    })
    const { id } = post.data as { id: string }

    await new Promise((r) => setTimeout(r, 150))

    const get = await request("GET", `http://localhost:${PORT}/hmi/api/request/${id}`)
    const data = get.data as { cloudConfirmed: boolean }
    assert.strictEqual(data.cloudConfirmed, false)
  })

  it("machine_down submits with high priority", async () => {
    lastReportedPayload = null; reportShouldFail = false
    await request("POST", `http://localhost:${PORT}/hmi/api/request`, {
      category: "machine_down",
    })
    await new Promise((r) => setTimeout(r, 150))
    const payload = lastReportedPayload as { priority: string }
    assert.strictEqual(payload?.priority, "high")
  })

  it("maintenance submits with normal priority", async () => {
    lastReportedPayload = null; reportShouldFail = false
    await request("POST", `http://localhost:${PORT}/hmi/api/request`, {
      category: "maintenance",
    })
    await new Promise((r) => setTimeout(r, 150))
    const payload = lastReportedPayload as { priority: string }
    assert.strictEqual(payload?.priority, "normal")
  })

  it("note is included in reported payload", async () => {
    lastReportedPayload = null; reportShouldFail = false
    await request("POST", `http://localhost:${PORT}/hmi/api/request`, {
      category: "quality",
      note: "Measurement out of spec on station 4",
    })
    await new Promise((r) => setTimeout(r, 150))
    const payload = lastReportedPayload as { description: string }
    assert.strictEqual(payload?.description, "Measurement out of spec on station 4")
  })

  it("HTML page includes machine name from orgSlug", async () => {
    const res = await request("GET", `http://localhost:${PORT2}/hmi`)
    assert.ok((res.data as string).includes("press-line-7"))
  })
})
