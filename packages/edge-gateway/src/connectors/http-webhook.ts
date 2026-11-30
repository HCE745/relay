import express, { Request, Response } from "express"
import crypto from "crypto"
import { RelayClient } from "../relay-client"
import { DedupCache } from "../dedup"
import { mapEvent } from "../event-mapper"
import type { HttpWebhookConfig } from "../config"
import { createLogger } from "../logger"

const log = createLogger("http-webhook")

export class HttpWebhookConnector {
  private config: HttpWebhookConfig
  private relay: RelayClient
  private dedup: DedupCache

  constructor(config: HttpWebhookConfig, relay: RelayClient, dedup: DedupCache) {
    this.config = config
    this.relay = relay
    this.dedup = dedup
  }

  /**
   * Register the webhook route on the provided Express app.
   * The gateway's status server will call this to mount the endpoint.
   */
  register(app: express.Application): void {
    const webhookPath = this.config.path || "/webhook"
    log.info(`Registering webhook endpoint at POST ${webhookPath}`)

    app.post(
      webhookPath,
      express.json({ limit: "1mb" }),
      (req: Request, res: Response): void => {
        // Verify HMAC signature if secret is configured
        if (this.config.secret) {
          const sig = req.headers["x-relay-signature"] as string | undefined
          if (!sig || !this.verifySignature(req.body, sig)) {
            res.status(401).json({ error: "Invalid webhook signature" })
            return
          }
        }

        const payload = req.body as Record<string, unknown>
        const topic = (payload["topic"] as string) || (payload["event"] as string) || "webhook"
        const value = payload["value"] ?? payload["data"] ?? payload

        const event = {
          protocol: "http",
          source: topic,
          value,
          timestamp: Date.now(),
          meta: payload,
        }

        const issue = mapEvent(event, this.config.mappings)
        if (!issue) {
          res.json({ ok: true, matched: false })
          return
        }

        const dedupKey = DedupCache.buildKey("http", topic, value)
        if (this.dedup.isDuplicate(dedupKey, issue.idempotencyWindow)) {
          log.debug(`Duplicate webhook event suppressed: ${topic}`)
          res.json({ ok: true, duplicate: true })
          return
        }

        this.relay
          .report(issue)
          .then((result) => res.json(result))
          .catch((err: Error) => {
            log.error(`Webhook report failed: ${err.message}`)
            res.status(500).json({ error: "Failed to report event" })
          })
      }
    )
  }

  private verifySignature(body: unknown, signature: string): boolean {
    const mac = crypto
      .createHmac("sha256", this.config.secret!)
      .update(JSON.stringify(body))
      .digest("hex")
    return crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(signature))
  }
}
