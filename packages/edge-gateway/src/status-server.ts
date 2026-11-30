import express from "express"
import type { Server } from "http"
import { createLogger } from "./logger"

const log = createLogger("status-server")

export interface ConnectorStatus {
  name: string
  status: () => object
}

export class StatusServer {
  private app: express.Application
  private server: Server | null = null
  private connectors: ConnectorStatus[] = []
  private relayClientStatus: (() => object) | null = null
  private startTime = Date.now()

  constructor() {
    this.app = express()
    this.app.disable("x-powered-by")
    this.registerRoutes()
  }

  registerConnector(name: string, statusFn: () => object): void {
    this.connectors.push({ name, status: statusFn })
  }

  registerRelayClient(statusFn: () => object): void {
    this.relayClientStatus = statusFn
  }

  /** Returns the Express app so other connectors (e.g. HTTP webhook) can mount routes. */
  getApp(): express.Application {
    return this.app
  }

  private registerRoutes(): void {
    this.app.get("/status", (_req, res) => {
      const connectorStatuses: Record<string, object> = {}
      for (const c of this.connectors) {
        try {
          connectorStatuses[c.name] = c.status()
        } catch {
          connectorStatuses[c.name] = { error: "Status unavailable" }
        }
      }

      res.json({
        ok: true,
        version: process.env.npm_package_version || "1.0.0",
        uptimeSeconds: Math.floor((Date.now() - this.startTime) / 1000),
        connectors: connectorStatuses,
        relay: this.relayClientStatus?.() ?? {},
      })
    })

    this.app.get("/health", (_req, res) => {
      res.json({ ok: true })
    })
  }

  listen(port: number): void {
    this.server = this.app.listen(port, () => {
      log.info(`Status server listening on port ${port}`)
    })
  }

  close(): void {
    this.server?.close()
  }
}
