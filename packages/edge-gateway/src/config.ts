import fs from "fs"
import path from "path"
import dotenv from "dotenv"

dotenv.config()

export interface MqttSubscription {
  topic: string
  qos?: 0 | 1 | 2
  mappings: MappingRule[]
}

export interface MqttConfig {
  brokerUrl: string
  clientId?: string
  username?: string
  password?: string
  subscriptions: MqttSubscription[]
}

export interface OpcUaNode {
  nodeId: string
  displayName?: string
  mappings: MappingRule[]
}

export interface OpcUaConfig {
  endpointUrl: string
  username?: string
  password?: string
  nodes: OpcUaNode[]
  pollingInterval?: number
}

export interface ModbusDevice {
  host?: string
  port?: number
  serialPort?: string
  baudRate?: number
  unitId?: number
  registers: ModbusRegister[]
}

export interface ModbusRegister {
  address: number
  type: "holding" | "input" | "coil" | "discrete"
  length?: number
  displayName?: string
  mappings: MappingRule[]
  pollInterval?: number
}

export interface SerialConfig {
  port: string
  baudRate?: number
  dataBits?: 5 | 6 | 7 | 8
  stopBits?: 1 | 1.5 | 2
  parity?: "none" | "even" | "odd" | "mark" | "space"
  mappings: MappingRule[]
}

export interface HttpWebhookConfig {
  path?: string
  secret?: string
  mappings: MappingRule[]
}

export interface MtConnectConfig {
  agentUrl: string
  pollInterval?: number
  mappings: MappingRule[]
}

/** A single tag to read from an EtherNet/IP (Logix-class) controller. */
export interface EtherNetIpTag {
  /** Tag name as defined in the PLC program (e.g. "MachineFaultBit", "ConveyorSpeed"). */
  name: string
  displayName?: string
  /** Poll interval in milliseconds. Default: controller-level pollInterval or 1000. */
  pollInterval?: number
  mappings: MappingRule[]
}

/**
 * A single Allen-Bradley controller to connect to.
 * Supports ControlLogix, CompactLogix, and Micro800 via CIP symbolic tag reads.
 *
 * SLC 500, MicroLogix 1000/1100/1400, and PLC-5 use the PCCC protocol which
 * is not supported by the ethernet-ip library.  For those controllers, use
 * the Modbus TCP gateway module in the chassis if one is available, or the
 * local HMI interface (Section 3 of the integration guide) for operator-
 * initiated reporting.
 */
export interface EtherNetIpController {
  /** Controller name, used in log messages and status output. */
  name: string
  /** IP address or hostname of the controller. */
  host: string
  /** Backplane slot of the controller (ControlLogix only; 0 for CompactLogix/Micro800). */
  slot?: number
  /** Default poll interval in milliseconds for all tags on this controller. Default: 1000. */
  pollInterval?: number
  /** Tags to read from this controller. */
  tags: EtherNetIpTag[]
}

export interface EtherNetIpConfig {
  controllers: EtherNetIpController[]
}

export interface MappingRule {
  match?: {
    topic?: string
    value?: Record<string, unknown> | unknown
    path?: string
  }
  issue: {
    title: string
    description?: string
    category?: string
    priority?: string
    locationId?: string
    departmentId?: string
    stationId?: string
    idempotencyWindow?: number
  }
}

export interface HmiConfig {
  /** CIDR ranges or exact IPs permitted to access the HMI. Empty array = allow all. */
  allowedNetworks?: string[]
  /** Max requests (assistance + suggestions combined) per minute per source IP. Default: 10. */
  rateLimitPerMinute?: number
  /** Seconds within which a repeated category from the same IP is treated as a duplicate. Default: 30. */
  dedupWindowSeconds?: number
  /**
   * When set, all /hmi and /hmi/api/* requests must carry Authorization: Bearer <authToken>.
   * Set HMI_AUTH_TOKEN env var or configure in relay-gateway.json.
   * Use this when the gateway is reachable from outside the LAN (e.g. via a tunnel for emulator testing).
   */
  authToken?: string
}

export interface GatewayConfig {
  deviceToken: string
  apiUrl: string
  orgSlug?: string
  port: number
  hmi?: HmiConfig
  protocols: {
    mqtt?: MqttConfig
    opcua?: OpcUaConfig
    modbus?: ModbusDevice[]
    serial?: SerialConfig[]
    httpWebhook?: HttpWebhookConfig
    mtconnect?: MtConnectConfig[]
    ethernetip?: EtherNetIpConfig
  }
  dedup: {
    windowSeconds: number
  }
  queue: {
    maxSize: number
    maxAttempts: number
    drainIntervalMs: number
    dbPath: string
  }
}

const defaults: Partial<GatewayConfig> = {
  apiUrl: "https://app.getrelay.software",
  port: 3000,
  dedup: { windowSeconds: 60 },
  queue: {
    maxSize: 10000,
    maxAttempts: 10,
    drainIntervalMs: 30000,
    dbPath: "./relay-gateway-queue.db",
  },
}

export function loadConfig(configPath?: string): GatewayConfig {
  let fileConfig: Partial<GatewayConfig> = {}

  const resolvedPath = configPath
    || process.env.RELAY_GATEWAY_CONFIG
    || path.join(process.cwd(), "relay-gateway.json")

  if (fs.existsSync(resolvedPath)) {
    try {
      const raw = fs.readFileSync(resolvedPath, "utf-8")
      fileConfig = JSON.parse(raw)
    } catch (err) {
      throw new Error(`Failed to parse config file ${resolvedPath}: ${err}`)
    }
  }

  const deviceToken = process.env.RELAY_DEVICE_TOKEN || fileConfig.deviceToken
  if (!deviceToken) {
    throw new Error(
      "RELAY_DEVICE_TOKEN is required. Set it via environment variable or in relay-gateway.json."
    )
  }

  const merged: GatewayConfig = {
    ...defaults,
    ...fileConfig,
    deviceToken,
    apiUrl: process.env.RELAY_API_URL || fileConfig.apiUrl || defaults.apiUrl!,
    orgSlug: process.env.RELAY_ORG_SLUG || fileConfig.orgSlug,
    port: parseInt(process.env.GATEWAY_PORT || String(fileConfig.port || defaults.port!), 10),
    protocols: fileConfig.protocols || {},
    dedup: { ...defaults.dedup!, ...fileConfig.dedup },
    queue: { ...defaults.queue!, ...fileConfig.queue },
    hmi: {
      ...fileConfig.hmi,
      authToken: process.env.HMI_AUTH_TOKEN || fileConfig.hmi?.authToken,
    },
  }

  return merged
}
