import axios, { AxiosInstance } from "axios"
import crypto from "crypto"
import { OfflineQueue } from "./offline-queue"
import type { RelayIssuePayload } from "./event-mapper"
import { createLogger } from "./logger"
import type { QueueConfig } from "./offline-queue"

const log = createLogger("relay-client")

export interface ReportResult {
  ok: boolean
  issueId: string | null
  duplicate: boolean
}

interface QueuePayload extends RelayIssuePayload {
  idempotencyKey: string
}

export class RelayClient {
  private http: AxiosInstance
  private token: string
  private queue: OfflineQueue
  private drainTimer: ReturnType<typeof setInterval> | null = null
  private backoffUntil = 0

  constructor(apiUrl: string, deviceToken: string, queueConfig: QueueConfig, drainIntervalMs: number) {
    this.token = deviceToken
    this.queue = new OfflineQueue(queueConfig)
    this.http = axios.create({
      baseURL: apiUrl,
      timeout: 10000,
      headers: {
        Authorization: `Bearer ${deviceToken}`,
        "Content-Type": "application/json",
        "User-Agent": "relay-edge-gateway/1.0.0",
      },
    })

    this.drainTimer = setInterval(() => this.drainQueue(), drainIntervalMs)
    this.drainTimer.unref()
  }

  async report(payload: RelayIssuePayload, idempotencyKey?: string): Promise<ReportResult> {
    const key = idempotencyKey || crypto.randomUUID()

    if (Date.now() < this.backoffUntil) {
      log.warn(`In backoff period, queuing event (${Math.ceil((this.backoffUntil - Date.now()) / 1000)}s remaining)`)
      this.queue.enqueue({ ...payload, idempotencyKey: key })
      return { ok: false, issueId: null, duplicate: false }
    }

    try {
      const res = await this.http.post("/api/ext/v1/report", payload, {
        headers: { "Idempotency-Key": key },
      })

      if (res.status === 201) {
        log.info(`Issue created: ${res.data.issueId}`)
        return { ok: true, issueId: res.data.issueId, duplicate: false }
      }
      if (res.status === 200 && res.data.duplicate) {
        log.debug(`Duplicate event, existing issue: ${res.data.issueId}`)
        return { ok: true, issueId: res.data.issueId, duplicate: true }
      }

      log.warn(`Unexpected response status ${res.status}`)
      this.queue.enqueue({ ...payload, idempotencyKey: key })
      return { ok: false, issueId: null, duplicate: false }
    } catch (err) {
      if (axios.isAxiosError(err)) {
        const status = err.response?.status
        if (status === 429) {
          const retryAfter = parseInt(err.response?.headers["retry-after"] || "60", 10)
          this.backoffUntil = Date.now() + retryAfter * 1000
          log.warn(`Rate limited, backing off for ${retryAfter}s`)
          this.queue.enqueue({ ...payload, idempotencyKey: key })
          return { ok: false, issueId: null, duplicate: false }
        }
        if (status === 401 || status === 403) {
          log.error(`Authentication failed (${status}). Check RELAY_DEVICE_TOKEN.`)
          // Don't queue — credentials are wrong
          return { ok: false, issueId: null, duplicate: false }
        }
        if (status && status >= 400 && status < 500) {
          log.warn(`Client error ${status}: ${err.response?.data?.error ?? err.message}`)
          return { ok: false, issueId: null, duplicate: false }
        }
      }
      // Network error or 5xx — queue for later
      log.warn(`Network/server error, queuing event: ${err instanceof Error ? err.message : String(err)}`)
      this.queue.enqueue({ ...payload, idempotencyKey: key })
      return { ok: false, issueId: null, duplicate: false }
    }
  }

  async drainQueue(): Promise<void> {
    if (this.queue.size() === 0) return
    if (Date.now() < this.backoffUntil) return

    const events = this.queue.peek(10)
    log.info(`Draining ${events.length} queued events...`)

    for (const event of events) {
      let payload: QueuePayload
      try {
        payload = JSON.parse(event.payload) as QueuePayload
      } catch {
        this.queue.markFailed(event.id, "Invalid JSON payload")
        continue
      }

      const { idempotencyKey, ...issuePayload } = payload
      try {
        const res = await this.http.post("/api/ext/v1/report", issuePayload, {
          headers: { "Idempotency-Key": idempotencyKey },
        })
        if (res.status === 201 || (res.status === 200 && res.data.duplicate)) {
          this.queue.markSuccess(event.id)
          log.info(`Drained queued event ${event.id}: issue ${res.data.issueId}`)
        } else {
          this.queue.markFailed(event.id, `Status ${res.status}`)
        }
      } catch (err) {
        if (axios.isAxiosError(err) && err.response?.status === 429) {
          const retryAfter = parseInt(err.response?.headers["retry-after"] || "60", 10)
          this.backoffUntil = Date.now() + retryAfter * 1000
          log.warn(`Rate limited during drain, stopping (backoff ${retryAfter}s)`)
          this.queue.markFailed(event.id, "Rate limited")
          break
        }
        this.queue.markFailed(event.id, err instanceof Error ? err.message : String(err))
      }
    }
  }

  async heartbeat(softwareVersion?: string): Promise<boolean> {
    try {
      const res = await this.http.post("/api/ext/v1/heartbeat", {
        integrationPackage: "EDGE_GATEWAY",
        softwareVersion: softwareVersion ?? "1.0.0",
      })
      if (res.data?.updateAvailable) {
        log.info(`Update available: ${res.data.latestVersion} (installed: ${res.data.softwareVersion})`)
      }
      log.debug(`Heartbeat sent — device: ${res.data?.name ?? "unknown"}`)
      return true
    } catch (err) {
      if (axios.isAxiosError(err)) {
        const status = err.response?.status
        if (status === 401 || status === 403) {
          log.error(`Heartbeat auth failed (${status}). Check RELAY_DEVICE_TOKEN.`)
          return false
        }
      }
      log.warn(`Heartbeat failed: ${err instanceof Error ? err.message : String(err)}`)
      return false
    }
  }

  status() {
    return {
      queueSize: this.queue.size(),
      deadLetterSize: this.queue.deadLetterSize(),
      backoffUntil: this.backoffUntil > Date.now() ? new Date(this.backoffUntil).toISOString() : null,
    }
  }

  close(): void {
    if (this.drainTimer) clearInterval(this.drainTimer)
    this.queue.close()
  }
}
