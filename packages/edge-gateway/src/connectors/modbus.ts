import ModbusRTU from "modbus-serial"
import { RelayClient } from "../relay-client"
import { DedupCache } from "../dedup"
import { mapEvent } from "../event-mapper"
import type { ModbusDevice } from "../config"
import { createLogger } from "../logger"

const log = createLogger("modbus")

export class ModbusConnector {
  private devices: ModbusDevice[]
  private relay: RelayClient
  private dedup: DedupCache
  private timers: ReturnType<typeof setInterval>[] = []

  constructor(devices: ModbusDevice[], relay: RelayClient, dedup: DedupCache) {
    this.devices = devices
    this.relay = relay
    this.dedup = dedup
  }

  async connect(): Promise<void> {
    for (const device of this.devices) {
      this.startDevice(device)
    }
  }

  private async startDevice(device: ModbusDevice): Promise<void> {
    const client = new ModbusRTU()
    const reconnect = async () => {
      try {
        if (device.serialPort) {
          await client.connectRTUBuffered(device.serialPort, {
            baudRate: device.baudRate || 9600,
          })
        } else {
          await client.connectTCP(device.host || "127.0.0.1", { port: device.port || 502 })
        }
        client.setID(device.unitId || 1)
        log.info(`Modbus connected: ${device.host || device.serialPort}`)
      } catch (err) {
        log.error(`Modbus connection failed: ${err instanceof Error ? err.message : String(err)}`)
        setTimeout(reconnect, 5000)
        return
      }

      for (const reg of device.registers) {
        const interval = reg.pollInterval || 1000
        const timer = setInterval(async () => {
          try {
            let values: number[]

            if (reg.type === "holding") {
              const data = await client.readHoldingRegisters(reg.address, reg.length || 1)
              values = data.data
            } else if (reg.type === "input") {
              const data = await client.readInputRegisters(reg.address, reg.length || 1)
              values = data.data
            } else if (reg.type === "coil") {
              const data = await client.readCoils(reg.address, reg.length || 1)
              values = data.data.map((b: boolean) => (b ? 1 : 0))
            } else {
              const data = await client.readDiscreteInputs(reg.address, reg.length || 1)
              values = data.data.map((b: boolean) => (b ? 1 : 0))
            }

            const value = values.length === 1 ? values[0] : values

            const event = {
              protocol: "modbus",
              source: `${device.host || device.serialPort}:${reg.address}`,
              value,
              timestamp: Date.now(),
              meta: { address: reg.address, type: reg.type, displayName: reg.displayName },
            }

            const issue = mapEvent(event, reg.mappings)
            if (!issue) return

            const dedupKey = DedupCache.buildKey("modbus", String(reg.address), value)
            if (this.dedup.isDuplicate(dedupKey, issue.idempotencyWindow)) return

            await this.relay.report(issue)
          } catch (err) {
            log.error(`Modbus poll error on register ${reg.address}: ${err instanceof Error ? err.message : String(err)}`)
            // Attempt to reconnect on communication error
            clearInterval(timer)
            setTimeout(reconnect, 3000)
          }
        }, interval)
        this.timers.push(timer)
      }
    }

    await reconnect()
  }

  status(): object {
    return {
      deviceCount: this.devices.length,
      devices: this.devices.map((d) => ({ host: d.host, serialPort: d.serialPort, unitId: d.unitId })),
    }
  }

  close(): void {
    for (const t of this.timers) clearInterval(t)
  }
}
