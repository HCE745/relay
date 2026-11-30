import {
  OPCUAClient,
  MessageSecurityMode,
  SecurityPolicy,
  AttributeIds,
  ClientSubscription,
  TimestampsToReturn,
  MonitoringParametersOptions,
  ClientMonitoredItem,
  DataValue,
  resolveNodeId,
} from "node-opcua"
import { RelayClient } from "../relay-client"
import { DedupCache } from "../dedup"
import { mapEvent } from "../event-mapper"
import type { OpcUaConfig } from "../config"
import { createLogger } from "../logger"

const log = createLogger("opcua")

export class OpcUaConnector {
  private config: OpcUaConfig
  private relay: RelayClient
  private dedup: DedupCache
  private client: OPCUAClient | null = null
  private subscription: ClientSubscription | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private reconnectDelay = 2000

  constructor(config: OpcUaConfig, relay: RelayClient, dedup: DedupCache) {
    this.config = config
    this.relay = relay
    this.dedup = dedup
  }

  async connect(): Promise<void> {
    log.info(`Connecting to OPC UA server: ${this.config.endpointUrl}`)

    this.client = OPCUAClient.create({
      applicationName: "RelayEdgeGateway",
      connectionStrategy: { maxRetry: 0 },
      securityMode: MessageSecurityMode.None,
      securityPolicy: SecurityPolicy.None,
      endpointMustExist: false,
    })

    this.client.on("connection_lost", () => {
      log.warn("OPC UA connection lost")
      this.scheduleReconnect()
    })

    try {
      await this.client.connect(this.config.endpointUrl)
      this.reconnectDelay = 2000

      const session = await this.client.createSession(
        this.config.username
          ? { userName: this.config.username, password: this.config.password }
          : undefined
      )

      this.subscription = await session.createSubscription2({
        requestedPublishingInterval: this.config.pollingInterval || 1000,
        requestedMaxKeepAliveCount: 20,
        maxNotificationsPerPublish: 1000,
        publishingEnabled: true,
        priority: 10,
      })

      log.info(`OPC UA session created, subscribing to ${this.config.nodes.length} nodes`)

      for (const nodeDef of this.config.nodes) {
        const params: MonitoringParametersOptions = {
          samplingInterval: this.config.pollingInterval || 1000,
          discardOldest: true,
          queueSize: 10,
        }

        const item = await ClientMonitoredItem.create(
          this.subscription,
          { nodeId: resolveNodeId(nodeDef.nodeId), attributeId: AttributeIds.Value },
          params,
          TimestampsToReturn.Both
        )

        item.on("changed", (dataValue: DataValue) => {
          this.handleChange(nodeDef.nodeId, nodeDef.displayName || nodeDef.nodeId, dataValue, nodeDef.mappings)
        })

        log.info(`Monitoring OPC UA node: ${nodeDef.nodeId}`)
      }
    } catch (err) {
      log.error(`OPC UA connection failed: ${err instanceof Error ? err.message : String(err)}`)
      this.scheduleReconnect()
    }
  }

  private handleChange(nodeId: string, displayName: string, dataValue: DataValue, mappings: import("../config").MappingRule[]): void {
    const value = dataValue.value?.value

    const event = {
      protocol: "opcua",
      source: nodeId,
      value,
      timestamp: dataValue.sourceTimestamp?.getTime() || Date.now(),
      meta: { displayName, statusCode: dataValue.statusCode?.value },
    }

    const issue = mapEvent(event, mappings)
    if (!issue) return

    const dedupKey = DedupCache.buildKey("opcua", nodeId, value)
    if (this.dedup.isDuplicate(dedupKey, issue.idempotencyWindow)) {
      log.debug(`Duplicate OPC UA event suppressed: ${nodeId}`)
      return
    }

    this.relay.report(issue).catch((err: Error) =>
      log.error(`Failed to report OPC UA event: ${err.message}`)
    )
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, 60000)
      log.info(`Reconnecting to OPC UA in ${this.reconnectDelay}ms`)
      await this.connect()
    }, this.reconnectDelay)
  }

  status(): object {
    return {
      connected: this.client != null,
      endpointUrl: this.config.endpointUrl,
      nodes: this.config.nodes.map((n) => n.nodeId),
    }
  }

  async close(): Promise<void> {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    if (this.subscription) await this.subscription.terminate()
    if (this.client) await this.client.disconnect()
  }
}
