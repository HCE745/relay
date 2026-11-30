import axios from "axios"
import { RelayClient } from "../relay-client"
import { DedupCache } from "../dedup"
import { mapEvent } from "../event-mapper"
import type { MtConnectConfig } from "../config"
import { createLogger } from "../logger"

const log = createLogger("mtconnect")

interface MTConnectEvent {
  dataItemId: string
  type: string
  value: unknown
  timestamp: string
}

export class MTConnectConnector {
  private configs: MtConnectConfig[]
  private relay: RelayClient
  private dedup: DedupCache
  private timers: ReturnType<typeof setInterval>[] = []

  constructor(configs: MtConnectConfig[], relay: RelayClient, dedup: DedupCache) {
    this.configs = configs
    this.relay = relay
    this.dedup = dedup
  }

  async connect(): Promise<void> {
    for (const cfg of this.configs) {
      this.startPolling(cfg)
    }
  }

  private startPolling(cfg: MtConnectConfig): void {
    const interval = cfg.pollInterval || 5000
    log.info(`MTConnect polling ${cfg.agentUrl} every ${interval}ms`)

    const timer = setInterval(async () => {
      try {
        // Poll the MTConnect agent's /current endpoint (XML or JSON)
        const res = await axios.get(`${cfg.agentUrl}/current`, {
          headers: { Accept: "application/json" },
          timeout: 5000,
        })

        const events = this.parseEvents(res.data)
        for (const ev of events) {
          const event = {
            protocol: "mtconnect",
            source: ev.dataItemId,
            value: ev.value,
            timestamp: new Date(ev.timestamp).getTime() || Date.now(),
            meta: { type: ev.type },
          }

          const issue = mapEvent(event, cfg.mappings)
          if (!issue) continue

          const dedupKey = DedupCache.buildKey("mtconnect", ev.dataItemId, ev.value)
          if (this.dedup.isDuplicate(dedupKey, issue.idempotencyWindow)) continue

          await this.relay.report(issue).catch((err: Error) =>
            log.error(`Failed to report MTConnect event: ${err.message}`)
          )
        }
      } catch (err) {
        log.error(`MTConnect poll error: ${err instanceof Error ? err.message : String(err)}`)
      }
    }, interval)

    this.timers.push(timer)
  }

  /**
   * Parse MTConnect JSON response into a flat list of data item events.
   * MTConnect JSON structure varies by agent implementation; this handles the common shape.
   */
  private parseEvents(data: unknown): MTConnectEvent[] {
    const events: MTConnectEvent[] = []
    if (!data || typeof data !== "object") return events

    const traverse = (obj: unknown, path: string): void => {
      if (!obj || typeof obj !== "object") return
      const record = obj as Record<string, unknown>

      if (
        "dataItemId" in record &&
        "value" in record &&
        "timestamp" in record
      ) {
        events.push({
          dataItemId: String(record["dataItemId"]),
          type: String(record["type"] ?? ""),
          value: record["value"],
          timestamp: String(record["timestamp"]),
        })
        return
      }

      for (const [k, v] of Object.entries(record)) {
        if (typeof v === "object" && v !== null) {
          traverse(v, `${path}.${k}`)
        }
      }
    }

    traverse(data, "")
    return events
  }

  status(): object {
    return {
      agentCount: this.configs.length,
      agents: this.configs.map((c) => c.agentUrl),
    }
  }

  close(): void {
    for (const t of this.timers) clearInterval(t)
  }
}
