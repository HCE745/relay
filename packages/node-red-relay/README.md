# node-red-contrib-relay

Node-RED nodes for the [Relay](https://app.getrelay.software) industrial reporting platform. Create Relay issues from any Node-RED data source: MQTT alarms, OPC UA tags, Modbus registers, HTTP webhooks, or any other Node-RED input.

## Installation

In your Node-RED user directory:

```bash
npm install node-red-contrib-relay
```

Or via the Node-RED Palette Manager: search for `node-red-contrib-relay`.

## Nodes

### relay-config
Configuration node storing your Relay device credentials. Add one per Relay device token.

| Field | Description |
|---|---|
| Name | Display name for this connection |
| API URL | Relay API endpoint (default: `https://app.getrelay.software`) |
| Device Token | Bearer token from Settings → External Devices in Relay |

### relay-report
Reports an issue to Relay. Accepts a message and creates an issue.

**Input message properties:**

| Property | Type | Description |
|---|---|---|
| `msg.payload.title` | string | Issue title (**required**, or use `msg.topic`) |
| `msg.payload.category` | string | Issue category (overrides node default) |
| `msg.payload.priority` | string | Issue priority (overrides node default) |
| `msg.payload.description` | string | Optional longer description |
| `msg.payload.idempotencyKey` | string | Dedup key (auto-generated from `msg._msgid` if omitted) |
| `msg.payload.locationId` | string | Relay location ID |
| `msg.payload.stationId` | string | Free-text station identifier |

**Outputs:**
1. **Success**: `msg.payload = { ok: true, issueId: "...", duplicate: false }`
2. **Error**: `msg.error = { statusCode: 500, message: "..." }`

**Categories:** `EQUIPMENT_BREAKDOWN`, `MAINTENANCE`, `SAFETY`, `SUPPLY_SHORTAGE`, `GENERAL`, `FACILITY`, `VEHICLE`, `EMPLOYEE`, `INJURY`

**Priorities:** `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`

### relay-status
Polls Relay for open issues on a configurable interval or when triggered by an input message.

> **Note:** The Relay Issues read API is not yet available. This node currently returns stub data and will be updated when the API ships.

## Example flow

Import `examples/example-flow.json` for a working example that:
1. Subscribes to MQTT topic `factory/alarms/#`
2. Maps the alarm payload to a Relay issue
3. Reports the issue to Relay via relay-report
4. Logs success/error to the debug panel

## Important notices

- The relay-report node creates Relay issues for visibility and response coordination. It is **not** an emergency notification system, safety interlock, or replacement for required industrial safety equipment.
- The idempotencyKey property prevents duplicate issues when the same event fires multiple times. Use a stable key (e.g. machine ID + alarm code) for automatic deduplication.
