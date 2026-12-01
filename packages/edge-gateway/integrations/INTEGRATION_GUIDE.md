# Relay Allen-Bradley Integration Guide

> **Safety notice** — Relay is for operational communication only.  
> It is **not** a replacement for emergency stops, safety alarms, or SIL-rated circuits.  
> The Relay Edge Gateway reads PLC data and **never writes to PLCs, modifies machine logic,
> controls machinery, or interacts with safety systems.**

---

## Supported equipment

| Family | Models | Protocol | Gateway support |
|---|---|---|---|
| PanelView Plus 6 / 7 Standard | 2711P-T6, T7, T9, T10, T12 | FT View ME display project | Template import |
| PanelView Plus 7 Performance | 2711P-T7C, T9W, T12W (browser-capable) | Local HMI web UI | Automatic via gateway |
| PanelView Plus 7 Standard | 2711P series (non-browser) | FT View ME template | Template import |
| FactoryTalk View SE | PC/server runtime | FT View SE faceplate library | Library import |
| FactoryTalk OptixPanel / FT Optix | 2711R-T10T, PC-based | C# NetLogic script | Script import |
| PanelView 800 | 2711R-T4T, T7T, T10T | CCW screen template | CCW import |
| PanelView 5310 / 5510 | 2715-T12CD, T15CD | View Designer template (.vpd) | View Designer import |
| ControlLogix | 1756-L85E, L84E, etc. | EtherNet/IP CIP | Native gateway connector |
| CompactLogix | 1769-L33ER, L36ERM, etc. | EtherNet/IP CIP | Native gateway connector |
| Micro800 | 2080-LC50, LC30 | EtherNet/IP CIP | Native gateway connector |
| MicroLogix 1400 | 1766-L32BXB, L32AWA | EtherNet/IP CIP (limited) | Native connector (verify firmware) |
| SLC 500 | 1747-L40C, L40E | PCCC via DHRIO / 1761-NET-ENI | Use Modbus TCP gateway module |
| MicroLogix 1000/1100 | 1761-L32BWA | PCCC | Local HMI only (see Section 3) |
| PLC-5 | 1785-L80B | PCCC via 1761-NET-ENI | Use Modbus TCP gateway module |

---

## Section 1 — EtherNet/IP gateway connector (ControlLogix / CompactLogix / Micro800)

### How it works

The gateway polls configurable BOOL tags on the controller using the CIP Symbolic Tag
Read service (EtherNet/IP). When a tag transitions to `TRUE`, the gateway creates an
issue in Relay, then waits for the PLC program to reset the tag.

The gateway is **read-only**. It never writes to PLC memory.

### 1.1 — Add Relay tags to your Logix program

1. Import `integrations/ftview-me/RELAY_TagList.L5X` into Logix Designer:
   - Controller Tags panel → right-click → Import → select `RELAY_TagList.L5X`.
   - Tags are added at controller scope.
2. Wire each tag using a one-shot latch (see the sample rung in the .L5X file comments).
3. The PLC program must **reset** the tag within ~2 seconds so the gateway reads
   exactly one TRUE transition per button press.

### 1.2 — Configure the gateway

Copy `config-examples/relay-gateway.ethernetip.json` and edit:

```json
{
  "deviceToken": "REPLACE_WITH_YOUR_DEVICE_TOKEN",
  "protocols": {
    "ethernetip": {
      "controllers": [
        {
          "name": "Line3_CLX",
          "host": "192.168.10.10",
          "slot": 0,
          "pollInterval": 1000,
          "tags": [
            {
              "name": "RelayMachineDown",
              "mappings": [
                {
                  "match": { "value": true },
                  "issue": {
                    "title": "Machine Down: Line 3",
                    "category": "machine_down",
                    "priority": "high"
                  }
                }
              ]
            }
          ]
        }
      ]
    }
  }
}
```

**Device token**: Settings → Integrations → Edge Gateway in your Relay admin panel.

**Slot**: Use `0` for CompactLogix and Micro800. For ControlLogix, the slot number
is the chassis backplane slot of the Logix processor module.

### 1.3 — PCCC devices (SLC 500, MicroLogix 1000, PLC-5)

The `ethernet-ip` CIP library does **not** support PCCC (the protocol used by SLC 500,
MicroLogix 1000/1100, and PLC-5). Three options:

| Option | How |
|---|---|
| A. Modbus TCP gateway module | Add a ProSoft or HMS AnyBus Modbus TCP module to the chassis. Configure Modbus in `relay-gateway.json` under `protocols.modbus`. |
| B. 1761-NET-ENI adapter | The 1761-NET-ENI bridges PCCC over EtherNet/IP, but CIP Symbolic addressing is not available. Use option A. |
| C. Local HMI web interface | For operator-driven requests only (no automated tag reading). See Section 3. |

---

## Section 2 — HMI display templates

### FT View ME (PanelView Plus 6 / 7 Standard)

**Package**: `ab-ftview-me-templates` (download from Settings → Integrations → Downloads)

Files:
- `RELAY_Display_MachineRequests.xfd` — main one-touch request display
- `RELAY_Display_IssueEntry.xfd` — text entry for detailed issue reporting
- `RELAY_GlobalObject.gob` — reusable button Global Object library
- `RELAY_TagList.L5X` — Logix tag definitions (also used by EtherNet/IP connector)

Installation:
1. Open your `.med` project in FT View Studio Machine Edition.
2. Displays → Add Component Into Application → select `.xfd` files.
3. Global Objects → Import → select `RELAY_GlobalObject.gob`.
4. Update all tag connections to match your project's controller shortcut / tag path.
5. Add navigation to the `RELAY_MachineRequests` display from your main menu.
6. Download the updated project to the PanelView terminal.

**Manufacturer-dependent step**: FT View ME Studio 10.0+ is required to compile
and download the project to the PanelView terminal. The `.xfd` XML source files
are fully readable and importable but require FT View Studio to produce the
runtime `.mer` file.

### FT View SE (distributed/PC-based)

**Package**: `ab-ftview-se-components`

Installation:
1. In FT View Studio SE, open your display library.
2. Import `RELAY_SE_FaceplateLibrary.xml`.
3. Drag `Relay_RequestFaceplate` onto any display.
4. Set the `TagPrefix` connection property (e.g. `[MyController]`).

### PanelView 800 / Connected Components Workbench

**Package**: `ab-pv800-templates`

Installation:
1. Open your CCW 13.0+ project.
2. File → Import → HMI Screen → `RELAY_PV800_Screen.xfd`.
3. Verify tag connections point to your Micro800 or MicroLogix controller.
4. Add navigation from your main menu, then download to the terminal.

**Manufacturer-dependent step**: CCW 13.0+ is required to compile the screen
into a runtime-compatible format for downloading to the PanelView 800 terminal.

### PanelView 5000 / Studio 5000 View Designer

**Package**: `ab-pv5000-templates`

Installation:
1. Open your View Designer project (Studio 5000 View Designer 5.0+).
2. Views → Import → `RELAY_PV5000_View.vpd`.
3. Verify tag bindings in the imported view.
4. Add navigation, then download to the PanelView 5310/5510 terminal.

**Manufacturer-dependent step**: Studio 5000 View Designer 5.0+ and a valid license
are required to compile `.vpd` source into the `.vpx` runtime project.

### FactoryTalk Optix

**Package**: `ab-ftoptix-integration`

The Optix integration calls the **local gateway HTTP API** (`/hmi/api/request`),
not the Relay cloud directly. No cloud credentials are stored in the Optix project.

Installation:
1. In FT Optix Studio 1.4+, add a **NetLogic** node to your project.
2. Import `RelayNetLogic.cs` (or paste its contents into the NetLogic editor).
3. In the NetLogic Variables panel, set:
   - `GatewayUrl` → `http://192.168.1.100:3000` (gateway LAN address and port)
   - `MachineName` → descriptive name shown in Relay issues
4. Bind `TriggerMachineDown`, `TriggerMaintenance`, etc. to your buttons or PLC tags.
5. Publish the project to the OptixPanel / runtime PC.

---

## Section 3 — Local HMI web interface

The gateway serves a one-touch web interface at `http://<gateway-ip>:3000/hmi`.

**Browser-capable PanelViews** (PanelView Plus 7 Performance, FactoryTalk OptixPanel)
can open this URL directly. No HMI project change is required.

**How it works**:
- Operator taps a category button (Machine Down, Maintenance, Quality, etc.).
- An optional free-text note field is available but not required.
- The browser POSTs to `/hmi/api/request` on the gateway — **not to the cloud**.
- The gateway relays the request to Relay using the stored device token.
- The page shows "Captured locally" immediately, then updates to "Confirmed by cloud"
  once the gateway receives a successful response.

**Security**:
- The gateway URL is local (LAN only); cloud credentials are not exposed to the browser.
- No operator authentication is required (one-touch, as spec'd).
- Relay does not represent the submission as a named employee; it appears as a
  gateway device request.

**PanelView Plus 7 Performance** setup:
1. Ensure the terminal is on the same network as the gateway.
2. Add a "Web Browser" display to your FT View ME project.
3. Set the initial URL to `http://<gateway-ip>:3000/hmi`.
4. Navigate to that display for one-touch reporting.

---

## Section 4 — Gateway installation

### Linux / Docker

**Docker** (recommended for server or industrial PC):
```bash
docker run -d --name relay-gateway \
  --restart unless-stopped \
  -p 3000:3000 \
  -v /etc/relay-gateway:/config \
  -e RELAY_DEVICE_TOKEN=your-token \
  ghcr.io/relay-hq/edge-gateway:1.1.0
```

**npm global install**:
```bash
npm install -g @relay/edge-gateway@1.1.0
relay-gateway --config /etc/relay-gateway/relay-gateway.json
```

**systemd service** (Linux):
```ini
[Unit]
Description=Relay Edge Gateway
After=network.target

[Service]
ExecStart=/usr/bin/relay-gateway --config /etc/relay-gateway/relay-gateway.json
Restart=always
RestartSec=5
User=relay
WorkingDirectory=/var/lib/relay-gateway

[Install]
WantedBy=multi-user.target
```

### Windows

**NSSM** (recommended):
```powershell
# Run as Administrator
.\integrations\windows-service\Install-RelayGateway.ps1 -DeviceToken "your-token"
```

**node-windows** (alternative):
```powershell
.\integrations\windows-service\Install-RelayGateway-node-windows.ps1 -DeviceToken "your-token"
```

Both scripts:
- Verify Node.js 18+
- Write a default config to `C:\relay-gateway\relay-gateway.json`
- Register a Windows service (auto-start, restart on crash)
- Log to `C:\relay-gateway\logs\`

---

## Section 5 — Verification

After installation, check:

1. **Gateway health**: `curl http://localhost:3000/health` → `{"ok":true}`
2. **Gateway status**: `curl http://localhost:3000/status` — shows connected connectors
3. **Local HMI**: Open `http://localhost:3000/hmi` in a browser — tap a button, observe
   "Request captured locally" then "Confirmed by cloud"
4. **EtherNet/IP**: Gateway status shows `"ethernet-ip": {"controllers":{"Line3_CLX":{"connected":true}}}`
5. **Relay dashboard**: The issue appears in the Relay app within 1–2 seconds of the button press.

---

## Limitations and known constraints

| Constraint | Detail |
|---|---|
| PCCC devices (SLC 500, PLC-5, MicroLogix 1000/1100) | Not supported by EtherNet/IP connector. Use Modbus TCP module or local HMI. |
| FT View ME / CCW / View Designer compilation | Requires licensed engineering software (Rockwell Automation). Source files are provided; compilation step is manufacturer-dependent. |
| Cloud confirmation on local HMI | "Confirmed by cloud" only appears if the gateway has internet connectivity at request time. Requests are queued locally and retried for up to 10 attempts if the cloud is unreachable. |
| Employee identity | Requests submitted via gateway (EtherNet/IP tags or local HMI) appear in Relay as the device, not a named employee. This is by design — no terminal-side authentication is required for one-touch operation. |
| Safety systems | Relay is operational communication only. Never wire Relay tags to safety relays, E-stop circuits, or any SIL-rated system. |
