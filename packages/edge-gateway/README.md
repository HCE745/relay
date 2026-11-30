# Relay Edge Gateway

Connects industrial equipment and local automation systems to [Relay](https://app.getrelay.software) via MQTT, OPC UA, Modbus TCP/RTU, HTTP webhooks, MTConnect, and Serial RS-232/485.

## Supported protocols

| Protocol | Library | Use case |
|---|---|---|
| MQTT / Sparkplug B | `mqtt@5` | PLCs, sensors, Ignition, Node-RED |
| OPC UA | `node-opcua@2` | SCADA, Siemens, Rockwell, Beckhoff |
| Modbus TCP/RTU | `modbus-serial@8` | PLCs, drives, meters |
| HTTP Webhook | Express | Any system with outbound HTTP |
| MTConnect | HTTP polling | CNC machines, machining centers |
| Serial RS-232/485 | `serialport@12` | Legacy equipment, barcode readers |

## Requirements

- Node.js 18 or newer
- A Relay account with an External Device registered at Settings → External Devices
- The device bearer token from Relay (shown once at registration)

## Installation

```bash
npm install -g @relay/edge-gateway
```

Or run with Docker:

```bash
docker pull ghcr.io/hce-monorepo/relay-edge-gateway:latest
```

## Quick start

1. Create a `relay-gateway.json` config file (see `config-examples/`):

```json
{
  "deviceToken": "YOUR_DEVICE_TOKEN_HERE",
  "protocols": {
    "mqtt": {
      "brokerUrl": "mqtt://your-broker:1883",
      "subscriptions": [
        {
          "topic": "factory/+/fault",
          "mappings": [
            {
              "match": { "value": { "$ne": 0 } },
              "issue": {
                "title": "Equipment fault: {$topic[1]}",
                "category": "EQUIPMENT_BREAKDOWN",
                "priority": "HIGH",
                "idempotencyWindow": 300
              }
            }
          ]
        }
      ]
    }
  }
}
```

2. Start the gateway:

```bash
relay-gateway --config relay-gateway.json
```

3. Check status at `http://localhost:3000/status`

## Docker deployment

```bash
docker run -d \
  -v $(pwd)/relay-gateway.json:/data/relay-gateway.json:ro \
  -v relay-queue:/data \
  -p 3000:3000 \
  --restart unless-stopped \
  --name relay-gateway \
  ghcr.io/hce-monorepo/relay-edge-gateway:latest
```

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `RELAY_DEVICE_TOKEN` | _(required)_ | Bearer token from Relay device registration |
| `RELAY_API_URL` | `https://app.getrelay.software` | Relay API endpoint |
| `RELAY_ORG_SLUG` | _(optional)_ | Organization slug |
| `GATEWAY_PORT` | `3000` | Port for status server and HTTP webhook |
| `LOG_LEVEL` | `info` | Log level: `debug`, `info`, `warn`, `error` |

## Mapping rule reference

Each protocol connector uses mapping rules to decide when to create a Relay issue:

```json
{
  "match": {
    "topic": "factory/line1/fault",
    "value": { "$gt": 0 }
  },
  "issue": {
    "title": "Line 1 fault: {value}",
    "description": "Detected on {source} at {protocol}",
    "category": "EQUIPMENT_BREAKDOWN",
    "priority": "HIGH",
    "idempotencyWindow": 300
  }
}
```

**Match operators:** `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$regex`

**Title interpolation:** `{value}`, `{source}`, `{protocol}`, `{$topic[N]}`, `{meta.fieldName}`

**Categories:** `EQUIPMENT_BREAKDOWN`, `MAINTENANCE`, `SAFETY`, `SUPPLY_SHORTAGE`, `GENERAL`, `FACILITY`, `VEHICLE`, `EMPLOYEE`, `INJURY`

**Priorities:** `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`

**idempotencyWindow:** seconds during which the same event from the same source is treated as a duplicate (default: global dedup window)

## Offline queue

The gateway persists undelivered events in a SQLite database (`relay-gateway-queue.db`). Events are retried automatically when connectivity is restored. Up to 10,000 events are queued; after 10 failed attempts an event moves to the dead-letter table.

## Status endpoint

`GET http://localhost:3000/status` returns:

```json
{
  "ok": true,
  "version": "1.0.0",
  "uptimeSeconds": 3600,
  "connectors": {
    "mqtt": { "connected": true, "brokerUrl": "mqtt://...", "subscriptions": ["factory/+/fault"] }
  },
  "relay": {
    "queueSize": 0,
    "deadLetterSize": 0,
    "backoffUntil": null
  }
}
```

## Important notices

- Industrial reporting via the gateway creates Relay issues for visibility and response coordination. It is **not** an emergency notification system, safety interlock, or replacement for required industrial safety equipment.
- The gateway performs read-only monitoring. It does not write to PLCs, modify machine parameters, or send control commands.
- Configure your network so that only the gateway host can reach the Relay API; do not expose industrial equipment directly to the internet.
