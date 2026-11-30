# Relay Report — Siemens WinCC Unified Custom Web Control

Relay issue reporting embedded as a native Custom Web Control (CWC) in Siemens WinCC Unified. Operators can report equipment breakdowns, maintenance requests, and other issues directly from the HMI without leaving the SCADA screen.

## Requirements

- **Siemens WinCC Unified** V17 or later
- **Relay** account with External Device API access
- A device token generated via Relay admin panel → Settings → External Devices

## Installation

1. Download `relay-wincc-unified-cwc-{version}.zip` from the [Relay Downloads](https://app.getrelay.software/settings/integrations) page.
2. In TIA Portal, open your WinCC Unified project.
3. Go to **Options → Custom Web Controls**.
4. Click **Install** and select the ZIP file.
5. The **RelayReport** control appears in the toolbox.

## Configuration

Drag the **RelayReport** control onto an HMI screen. In the Properties panel, set:

| Property | Description | Example |
|---|---|---|
| `DeviceToken` | Bearer token from Relay (required) | `rlt_abc...` |
| `ApiUrl` | Relay API base URL | `https://app.getrelay.software` |
| `OrgName` | Displayed in the control header | `Plant A` |
| `StationId` | Workstation/machine name | `Line 3 — Station 7` |
| `LocationId` | Relay location ID | `clxyz123` |
| `DepartmentId` | Relay department ID | `cla456` |
| `Mode` | Display mode (see below) | `full` |
| `Categories` | Allowed categories (compact/andon) | `EQUIPMENT_BREAKDOWN,SAFETY` |
| `DefaultCategory` | Pre-selected category | `EQUIPMENT_BREAKDOWN` |

## Display Modes

| Mode | Description | Best for |
|---|---|---|
| `full` | Full form: title, category, priority, description | Operator workstations with keyboard |
| `compact` | Category quick-buttons + title field | Touch panels |
| `andon` | Category quick-buttons only — one tap submits | Andon boards, small panels |

## Events

The control fires a `postMessage` event to the parent frame when a report is submitted:
```json
{ "type": "relay:reported", "issueId": "clx..." }
```
Use WinCC Unified's JavaScript scripting to listen for this event and update HMI tags.

## Security

- The `DeviceToken` property should be stored in a WinCC Unified encrypted data source or tag, not hardcoded in the screen configuration.
- The control communicates only with the configured `ApiUrl` over HTTPS.
- It does not store credentials locally or transmit data to any other endpoint.

## Building from Source

```bash
cd packages/integrations/wincc-unified
bash build.sh
# Output: dist/relay-wincc-unified-cwc-{version}.zip
```

## Validation Status

- **Simulation tested**: Yes — control logic and API integration verified in browser.
- **Physical hardware validation pending**: WinCC Unified V17+ runtime testing on physical panel PC has not been performed. CWC manifest format is based on publicly available Siemens documentation.
- **Manufacturer approval**: Not required for custom web controls.
