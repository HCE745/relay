import { SerialPort, ReadlineParser } from "serialport"
import { RelayClient } from "../relay-client"
import { DedupCache } from "../dedup"
import { mapEvent } from "../event-mapper"
import type { SerialConfig } from "../config"
import { createLogger } from "../logger"

const log = createLogger("serial")

export class SerialConnector {
  private configs: SerialConfig[]
  private relay: RelayClient
  private dedup: DedupCache
  private ports: SerialPort[] = []

  constructor(configs: SerialConfig[], relay: RelayClient, dedup: DedupCache) {
    this.configs = configs
    this.relay = relay
    this.dedup = dedup
  }

  connect(): void {
    for (const cfg of this.configs) {
      this.openPort(cfg)
    }
  }

  private openPort(cfg: SerialConfig): void {
    log.info(`Opening serial port ${cfg.port} at ${cfg.baudRate || 9600} baud`)

    const port = new SerialPort({
      path: cfg.port,
      baudRate: cfg.baudRate || 9600,
      dataBits: cfg.dataBits || 8,
      stopBits: cfg.stopBits || 1,
      parity: cfg.parity || "none",
      autoOpen: false,
    })

    const parser = port.pipe(new ReadlineParser({ delimiter: "\n" }))

    port.open((err) => {
      if (err) {
        log.error(`Failed to open serial port ${cfg.port}: ${err.message}`)
        setTimeout(() => this.openPort(cfg), 5000)
        return
      }
      log.info(`Serial port ${cfg.port} opened`)
    })

    parser.on("data", (line: string) => {
      const trimmed = line.trim()
      if (!trimmed) return

      let value: unknown = trimmed
      try {
        value = JSON.parse(trimmed)
      } catch {
        // Keep as string if not JSON
      }

      const event = {
        protocol: "serial",
        source: cfg.port,
        value,
        timestamp: Date.now(),
      }

      const issue = mapEvent(event, cfg.mappings)
      if (!issue) return

      const dedupKey = DedupCache.buildKey("serial", cfg.port, value)
      if (this.dedup.isDuplicate(dedupKey, issue.idempotencyWindow)) return

      this.relay.report(issue).catch((err: Error) =>
        log.error(`Failed to report serial event: ${err.message}`)
      )
    })

    port.on("error", (err) => {
      log.error(`Serial port error on ${cfg.port}: ${err.message}`)
    })

    port.on("close", () => {
      log.warn(`Serial port ${cfg.port} closed, reopening...`)
      setTimeout(() => this.openPort(cfg), 3000)
    })

    this.ports.push(port)
  }

  status(): object {
    return {
      portCount: this.ports.length,
      ports: this.ports.map((p) => ({ path: p.path, isOpen: p.isOpen })),
    }
  }

  close(): void {
    for (const p of this.ports) p.close()
  }
}
