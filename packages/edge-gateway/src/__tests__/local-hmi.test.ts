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

// ── Shared servers ────────────────────────────────────────────────────────────

const PORT = 13799
const PORT2 = 13800
const PORT3 = 13801
let server: http.Server
let server2: http.Server
let server3: http.Server  // restricted IP allowlist

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("LocalHmiConnector", () => {
  before(async () => {
    const { LocalHmiConnector } = await import("../connectors/local-hmi")

    // Server 1: higher rate limit so test volume doesn't trigger it
    const app = express()
    const hmi = new LocalHmiConnector(makeConfig({ hmi: { rateLimitPerMinute: 30 } }), mockRelay as unknown as import("../relay-client").RelayClient)
    hmi.register(app)
    server = await new Promise<http.Server>((r) => {
      const s = app.listen(PORT, () => r(s))
    })

    // Server 2: custom orgSlug
    const app2 = express()
    const hmi2 = new LocalHmiConnector(
      makeConfig({ orgSlug: "press-line-7" }),
      mockRelay as unknown as import("../relay-client").RelayClient,
    )
    hmi2.register(app2)
    server2 = await new Promise<http.Server>((r) => {
      const s = app2.listen(PORT2, () => r(s))
    })

    // Server 3: IP allowlist that blocks 127.0.0.1
    const app3 = express()
    const hmi3 = new LocalHmiConnector(
      makeConfig({ hmi: { allowedNetworks: ["192.168.99.0/24"] } }),
      mockRelay as unknown as import("../relay-client").RelayClient,
    )
    hmi3.register(app3)
    server3 = await new Promise<http.Server>((r) => {
      const s = app3.listen(PORT3, () => r(s))
    })
  })

  after(async () => {
    server.closeAllConnections()
    server2.closeAllConnections()
    server3.closeAllConnections()
    await Promise.all([
      new Promise<void>((r) => server.close(() => r())),
      new Promise<void>((r) => server2.close(() => r())),
      new Promise<void>((r) => server3.close(() => r())),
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

  it("safety submits with high priority", async () => {
    lastReportedPayload = null; reportShouldFail = false
    await request("POST", `http://localhost:${PORT}/hmi/api/request`, {
      category: "safety",
    })
    await new Promise((r) => setTimeout(r, 150))
    const payload = lastReportedPayload as { priority: string }
    assert.strictEqual(payload?.priority, "high")
  })

  it("it submits with normal priority", async () => {
    lastReportedPayload = null; reportShouldFail = false
    await request("POST", `http://localhost:${PORT}/hmi/api/request`, {
      category: "it",
    })
    await new Promise((r) => setTimeout(r, 150))
    const payload = lastReportedPayload as { priority: string }
    assert.strictEqual(payload?.priority, "normal")
  })

  it("note is included in reported payload", async () => {
    lastReportedPayload = null; reportShouldFail = false
    await request("POST", `http://localhost:${PORT}/hmi/api/request`, {
      category: "supervisor",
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

  it("POST /hmi/api/suggestion with text returns captured status", async () => {
    lastReportedPayload = null; reportShouldFail = false
    const res = await request("POST", `http://localhost:${PORT}/hmi/api/suggestion`, {
      text: "We should label the tool storage bins more clearly",
    })
    assert.strictEqual(res.status, 200)
    const body = res.data as { id: string; status: string }
    assert.strictEqual(body.status, "captured")
    assert.ok(typeof body.id === "string")
  })

  it("POST /hmi/api/suggestion with empty text returns 400", async () => {
    const res = await request("POST", `http://localhost:${PORT}/hmi/api/suggestion`, { text: "" })
    assert.strictEqual(res.status, 400)
  })

  it("submitted suggestion is eventually retrievable by id", async () => {
    lastReportedPayload = null; reportShouldFail = false
    const post = await request("POST", `http://localhost:${PORT}/hmi/api/suggestion`, {
      text: "Add a water station near press line 3",
    })
    const { id } = post.data as { id: string }

    await new Promise((r) => setTimeout(r, 150))

    const get = await request("GET", `http://localhost:${PORT}/hmi/api/suggestion/${id}`)
    assert.strictEqual(get.status, 200)
    const data = get.data as { id: string; cloudConfirmed: boolean }
    assert.strictEqual(data.id, id)
    assert.strictEqual(data.cloudConfirmed, true)
  })

  it("POST /hmi/api/request returns 403 when source IP is not in allowedNetworks", async () => {
    const res = await request("POST", `http://localhost:${PORT3}/hmi/api/request`, {
      category: "maintenance",
    })
    assert.strictEqual(res.status, 403)
  })
})
