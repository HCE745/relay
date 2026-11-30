import mqtt, { MqttClient } from "mqtt"
import { RelayClient } from "../relay-client"
import { DedupCache } from "../dedup"
import { mapEvent } from "../event-mapper"
import type { MqttConfig } from "../config"
import { createLogger } from "../logger"

const log = createLogger("mqtt")

export class MqttConnector {
  private client: MqttClient | null = null
  private config: MqttConfig
  private relay: RelayClient
  private dedup: DedupCache
  private faultTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private reconnectDelay = 1000

  constructor(config: MqttConfig, relay: RelayClient, dedup: DedupCache) {
    this.config = config
    this.relay = relay
    this.dedup = dedup
  }

  connect(): void {
    log.info(`Connecting to MQTT broker: ${this.config.brokerUrl}`)

    this.client = mqtt.connect(this.config.brokerUrl, {
      clientId: this.config.clientId || `relay-gateway-${Date.now()}`,
      username: this.config.username,
      password: this.config.password,
      reconnectPeriod: 0, // We handle reconnect manually
      clean: true,
    })

    this.client.on("connect", () => {
      log.info("MQTT connected")
      this.reconnectDelay = 1000
      this.subscribe()
    })

    this.client.on("message", (topic, messageBuffer) => {
      this.handleMessage(topic, messageBuffer)
    })

    this.client.on("error", (err) => {
      log.error(`MQTT error: ${err.message}`)
    })

    this.client.on("close", () => {
      log.warn(`MQTT disconnected, reconnecting in ${this.reconnectDelay}ms`)
      setTimeout(() => {
        this.reconnectDelay = Math.min(this.reconnectDelay * 2, 60000)
        this.connect()
      }, this.reconnectDelay)
    })

    this.client.on("offline", () => {
      log.warn("MQTT client offline")
    })
  }

  private subscribe(): void {
    if (!this.client) return
    for (const sub of this.config.subscriptions) {
      this.client.subscribe(sub.topic, { qos: sub.qos ?? 1 }, (err) => {
        if (err) log.error(`Failed to subscribe to ${sub.topic}: ${err.message}`)
        else log.info(`Subscribed to ${sub.topic}`)
      })
    }
  }

  private handleMessage(topic: string, messageBuffer: Buffer): void {
    let value: unknown
    const raw = messageBuffer.toString("utf-8")
    try {
      value = JSON.parse(raw)
    } catch {
      value = raw
    }

    for (const sub of this.config.subscriptions) {
      if (!topicMatches(sub.topic, topic)) continue

      const event = {
        protocol: "mqtt",
        source: topic,
        value,
        timestamp: Date.now(),
        meta: typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined,
      }

      const issue = mapEvent(event, sub.mappings)
      if (!issue) continue

      const dedupKey = DedupCache.buildKey("mqtt", topic, value)
      if (this.dedup.isDuplicate(dedupKey, issue.idempotencyWindow)) {
        log.debug(`Duplicate MQTT event suppressed: ${topic}`)
        continue
      }

      this.relay.report(issue).catch((err: Error) =>
        log.error(`Failed to report MQTT event: ${err.message}`)
      )
    }
  }

  status(): object {
    return {
      connected: this.client?.connected ?? false,
      brokerUrl: this.config.brokerUrl,
      subscriptions: this.config.subscriptions.map((s) => s.topic),
    }
  }

  close(): void {
    this.client?.end(true)
  }
}

function topicMatches(pattern: string, topic: string): boolean {
  const regex = pattern
    .replace(/[.+*?^${}()|[\]\\]/g, (c) => (c === "+" || c === "#" ? c : `\\${c}`))
    .replace(/\+/g, "[^/]+")
    .replace(/#$/, ".*")
  return new RegExp(`^${regex}$`).test(topic)
}
