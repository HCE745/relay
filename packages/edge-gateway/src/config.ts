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

export interface GatewayConfig {
  deviceToken: string
  apiUrl: string
  orgSlug?: string
  port: number
  protocols: {
    mqtt?: MqttConfig
    opcua?: OpcUaConfig
    modbus?: ModbusDevice[]
    serial?: SerialConfig[]
    httpWebhook?: HttpWebhookConfig
    mtconnect?: MtConnectConfig[]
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
  }

  return merged
}
