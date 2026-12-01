import { PLC } from "ethernet-ip"
import { RelayClient } from "../relay-client"
import { DedupCache } from "../dedup"
import { mapEvent } from "../event-mapper"
import type { EtherNetIpConfig, EtherNetIpController, EtherNetIpTag } from "../config"
import { createLogger } from "../logger"

const log = createLogger("ethernet-ip")

interface ControllerState {
  plc: InstanceType<typeof PLC>
  connected: boolean
  timers: ReturnType<typeof setInterval>[]
  reconnectTimer: ReturnType<typeof setTimeout> | null
  reconnectDelay: number
}

export class EtherNetIpConnector {
  private config: EtherNetIpConfig
  private relay: RelayClient
  private dedup: DedupCache
  private states = new Map<string, ControllerState>()

  constructor(config: EtherNetIpConfig, relay: RelayClient, dedup: DedupCache) {
    this.config = config
    this.relay = relay
    this.dedup = dedup
    // Pre-populate states so status() reflects all configured controllers before connect()
    for (const ctrl of config.controllers) {
      this.states.set(ctrl.name, {
        plc: new PLC(),
        connected: false,
        timers: [],
        reconnectTimer: null,
        reconnectDelay: 2000,
      })
    }
  }

  async connect(): Promise<void> {
    for (const controller of this.config.controllers) {
      await this.startController(controller)
    }
  }

  private async startController(controller: EtherNetIpController): Promise<void> {
    // Reuse the state pre-created in constructor (or create if somehow missing)
    const state = this.states.get(controller.name) ?? {
      plc: new PLC(),
      connected: false,
      timers: [],
      reconnectTimer: null,
      reconnectDelay: 2000,
    }
    this.states.set(controller.name, state)
    await this.connectController(controller, state)
  }

  private async connectController(
    controller: EtherNetIpController,
    state: ControllerState,
  ): Promise<void> {
    log.info(`EtherNet/IP connecting to ${controller.name} at ${controller.host}`)

    try {
      await state.plc.connect(controller.host, { slot: controller.slot ?? 0 })
      state.connected = true
      state.reconnectDelay = 2000
      log.info(`EtherNet/IP connected: ${controller.name} (${controller.host})`)

      for (const tag of controller.tags) {
        this.startTagPolling(controller, state, tag)
      }
    } catch (err) {
      log.error(
        `EtherNet/IP connection failed for ${controller.name}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      )
      this.scheduleReconnect(controller, state)
    }
  }

  private startTagPolling(
    controller: EtherNetIpController,
    state: ControllerState,
    tag: EtherNetIpTag,
  ): void {
    const interval = tag.pollInterval ?? controller.pollInterval ?? 1000
    let lastRawValue: unknown = Symbol("unset")

    const timer = setInterval(async () => {
      if (!state.connected) return

      try {
        const value = await state.plc.read(tag.name)

        // Only process when value changes
        if (value === lastRawValue) return
        lastRawValue = value

        const displayName = tag.displayName ?? tag.name
        const event = {
          protocol: "ethernet-ip",
          source: `${controller.host}/${tag.name}`,
          value,
          timestamp: Date.now(),
          meta: { controllerName: controller.name, tagName: tag.name, displayName },
        }

        const issue = mapEvent(event, tag.mappings)
        if (!issue) return

        const dedupKey = DedupCache.buildKey("ethernet-ip", `${controller.host}/${tag.name}`, value)
        if (this.dedup.isDuplicate(dedupKey, issue.idempotencyWindow)) {
          log.debug(`Duplicate EtherNet/IP event suppressed: ${tag.name}`)
          return
        }

        await this.relay.report(issue).catch((reportErr: Error) =>
          log.error(`Failed to report EtherNet/IP event: ${reportErr.message}`),
        )
      } catch (err) {
        log.warn(
          `EtherNet/IP read failed for ${controller.name}/${tag.name}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        )
        // Connection-level errors trigger reconnect; tag-level errors (not found) are logged only
        const msg = err instanceof Error ? err.message : String(err)
        if (/connection|socket|timeout|ECONNREFUSED|ETIMEDOUT/i.test(msg)) {
          state.connected = false
          this.clearTagTimers(state)
          try {
            await state.plc.disconnect()
          } catch {
            // ignore
          }
          this.scheduleReconnect(controller, state)
        }
      }
    }, interval)

    state.timers.push(timer)
  }

  private clearTagTimers(state: ControllerState): void {
    for (const t of state.timers) clearInterval(t)
    state.timers = []
  }

  private scheduleReconnect(controller: EtherNetIpController, state: ControllerState): void {
    if (state.reconnectTimer) return

    state.reconnectTimer = setTimeout(async () => {
      state.reconnectTimer = null
      state.plc = new PLC()
      await this.connectController(controller, state)
    }, state.reconnectDelay)

    state.reconnectDelay = Math.min(state.reconnectDelay * 2, 60_000)
    log.info(
      `EtherNet/IP reconnecting ${controller.name} in ${state.reconnectDelay / 1000}s...`,
    )
  }

  status(): object {
    const controllers: Record<string, object> = {}
    for (const [name, state] of this.states) {
      controllers[name] = { connected: state.connected }
    }
    return { controllers }
  }

  async close(): Promise<void> {
    for (const [, state] of this.states) {
      if (state.reconnectTimer) clearTimeout(state.reconnectTimer)
      this.clearTagTimers(state)
      if (state.connected) {
        try {
          await state.plc.disconnect()
        } catch {
          // ignore
        }
      }
    }
  }
}
