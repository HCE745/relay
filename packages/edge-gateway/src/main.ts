#!/usr/bin/env node
import "dotenv/config"
import { Command } from "commander"
import { loadConfig } from "./config"
import { RelayClient } from "./relay-client"
import { DedupCache } from "./dedup"
import { StatusServer } from "./status-server"
import { MqttConnector } from "./connectors/mqtt"
import { OpcUaConnector } from "./connectors/opcua"
import { ModbusConnector } from "./connectors/modbus"
import { HttpWebhookConnector } from "./connectors/http-webhook"
import { SerialConnector } from "./connectors/serial"
import { MTConnectConnector } from "./connectors/mtconnect"
import { EtherNetIpConnector } from "./connectors/ethernet-ip"
import { LocalHmiConnector } from "./connectors/local-hmi"
import { createLogger } from "./logger"

const log = createLogger("main")

const program = new Command()
program
  .name("relay-gateway")
  .description("Relay Edge Gateway — connects industrial equipment to the Relay cloud platform")
  .version("1.0.0")
  .option("-c, --config <path>", "Path to relay-gateway.json config file")
  .option("-p, --port <number>", "Status server port (overrides config)")
  .parse()

const opts = program.opts<{ config?: string; port?: string }>()

async function main() {
  log.info("Relay Edge Gateway starting...")

  let config
  try {
    config = loadConfig(opts.config)
    if (opts.port) config.port = parseInt(opts.port, 10)
  } catch (err) {
    log.error(`Configuration error: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }

  log.info(`API URL: ${config.apiUrl}`)
  log.info(`Status port: ${config.port}`)

  // Initialize core services
  const relayClient = new RelayClient(
    config.apiUrl,
    config.deviceToken,
    config.queue,
    config.queue.drainIntervalMs
  )

  const dedup = new DedupCache(config.dedup.windowSeconds)
  const statusServer = new StatusServer()
  statusServer.registerRelayClient(() => relayClient.status())

  // Start protocol connectors based on config
  const { protocols } = config

  if (protocols.mqtt) {
    const connector = new MqttConnector(protocols.mqtt, relayClient, dedup)
    connector.connect()
    statusServer.registerConnector("mqtt", () => connector.status())
    log.info("MQTT connector started")
  }

  if (protocols.opcua) {
    const connector = new OpcUaConnector(protocols.opcua, relayClient, dedup)
    await connector.connect()
    statusServer.registerConnector("opcua", () => connector.status())
    log.info("OPC UA connector started")
  }

  if (protocols.modbus && protocols.modbus.length > 0) {
    const connector = new ModbusConnector(protocols.modbus, relayClient, dedup)
    await connector.connect()
    statusServer.registerConnector("modbus", () => connector.status())
    log.info("Modbus connector started")
  }

  if (protocols.httpWebhook) {
    const connector = new HttpWebhookConnector(protocols.httpWebhook, relayClient, dedup)
    connector.register(statusServer.getApp())
    statusServer.registerConnector("http-webhook", () => ({ enabled: true, path: protocols.httpWebhook?.path || "/webhook" }))
    log.info("HTTP webhook connector registered")
  }

  if (protocols.serial && protocols.serial.length > 0) {
    const connector = new SerialConnector(protocols.serial, relayClient, dedup)
    connector.connect()
    statusServer.registerConnector("serial", () => connector.status())
    log.info("Serial connector started")
  }

  if (protocols.mtconnect && protocols.mtconnect.length > 0) {
    const connector = new MTConnectConnector(protocols.mtconnect, relayClient, dedup)
    await connector.connect()
    statusServer.registerConnector("mtconnect", () => connector.status())
    log.info("MTConnect connector started")
  }

  if (protocols.ethernetip && protocols.ethernetip.controllers.length > 0) {
    const connector = new EtherNetIpConnector(protocols.ethernetip, relayClient, dedup)
    await connector.connect()
    statusServer.registerConnector("ethernet-ip", () => connector.status())
    log.info("EtherNet/IP connector started")
  }

  // Local HMI interface (enabled by default; serves operator-facing request buttons)
  const localHmi = new LocalHmiConnector(config, relayClient)
  localHmi.register(statusServer.getApp())
  statusServer.registerConnector("local-hmi", () => localHmi.status())
  log.info("Local HMI interface registered at /hmi")

  // Start status/webhook HTTP server
  statusServer.listen(config.port)

  // Send initial heartbeat, then every 5 minutes
  relayClient.heartbeat().catch(() => undefined)
  const heartbeatTimer = setInterval(
    () => relayClient.heartbeat().catch(() => undefined),
    5 * 60 * 1000,
  )
  heartbeatTimer.unref()

  log.info("Relay Edge Gateway running. Send SIGTERM or SIGINT to stop.")

  // Graceful shutdown
  const shutdown = async () => {
    log.info("Shutting down...")
    clearInterval(heartbeatTimer)
    statusServer.close()
    await relayClient.drainQueue()
    relayClient.close()
    process.exit(0)
  }

  process.on("SIGTERM", shutdown)
  process.on("SIGINT", shutdown)
}

main().catch((err) => {
  console.error("Fatal error:", err)
  process.exit(1)
})
