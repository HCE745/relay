# FactoryTalk Optix — Relay Integration

**Version:** 1.2.0  
**Compatible with:** FactoryTalk Optix 1.4+ (Studio, Runtime, OptixPanel)  
**Validation status:** Source file. Requires FT Optix Studio for compilation and project import. Emulator testing requires network access from the Studio host to a running Relay Edge Gateway.

---

## Two distribution packages

| Package | Filename | Use when |
|---|---|---|
| **Complete project** *(recommended)* | `relay-ab-ftoptix-project-1.2.0.zip` | First time — open directly in Studio, no assembly required |
| **Source only** | `relay-ab-ftoptix-integration-1.2.0.zip` | Adding to an existing FT Optix project |

**Using the complete project package:** unzip, then open `RelayPanel.optix` in FT Optix Studio via **File → Open Project**. The screen, buttons, variables, NetLogic, and all event bindings are pre-configured. Skip to Step 4 (configure variables), then Step 8 (test in emulator).

---

## Overview

This integration adds a one-touch request panel to any FT Optix project. Operators press a category button (Machine Down, Maintenance, Quality, Materials, Supervisor, Safety); the NetLogic posts the request to your on-premises Relay Edge Gateway over local HTTP. No cloud credentials are stored in the HMI project.

**Files in the source package**

| File | Purpose |
|---|---|
| `RelayNetLogic.cs` | C# NetLogic script — attach to a screen in Studio |
| `INSTALL.md` | This guide |

**Files in the project package**

| File | Purpose |
|---|---|
| `RelayPanel.optix` | FT Optix project descriptor (open this in Studio) |
| `RelayPanel.optix.design` | Studio design metadata |
| `Nodes/RelayPanel.yaml` | Project root |
| `Nodes/UI/UI.yaml` | RelayRequests screen: 6 buttons, status label, note field, GatewayOnline checkbox |
| `Nodes/NetLogic/NetLogic.yaml` | RelayNetLogic node with 12 ExportVariables |
| `ProjectFiles/NetSolution/RelayNetLogic.cs` | C# NetLogic implementation |

---

## Prerequisites

- FactoryTalk Optix Studio 1.4 or later (browser-based, via FactoryTalk Hub)
- Relay Edge Gateway installed and reachable on the same LAN (or localhost for initial testing)
- Gateway running version 1.1.0 or later (supports `/hmi/api/request` and `/health`)

---

## Step 1 — Create a new FT Optix project

1. Open **FactoryTalk Optix Studio** → **New project**.
2. Choose **Blank** template, name it `RelayPanel`.
3. Under **Target runtime**, select your panel model (or **Emulator** for local testing).

---

## Step 2 — Add a Screen

1. In the **Project tree** (left sidebar), right-click **UI** → **Add Screen**.
2. Name it `RelayRequests`.
3. Set Width/Height to match your display (e.g. 1024×768 for most panel PCs).

---

## Step 3 — Add the NetLogic node

1. In the Project tree, right-click your new screen **RelayRequests** → **Add NetLogic** → **C# code**.
2. Name the node `RelayNetLogic`.
3. In the **Code editor** (bottom panel), **delete all existing content** and paste the full contents of `RelayNetLogic.cs`.
4. Click **Build** (hammer icon in toolbar). The build output panel should show no errors.

> **If you see `VariableChangeEventHandler not found`:** verify you are on FT Optix 1.4+. Earlier versions used a different event delegate name. The script's `Register()` helper uses the standard `IUAVariable.VariableChange` event.

---

## Step 4 — Configure variables

After building, Studio automatically creates the `[ExportVariable]` properties as child nodes of `RelayNetLogic`. Set their default values:

| Variable | Default value | Notes |
|---|---|---|
| `GatewayUrl` | `http://192.168.1.100:3000` | Replace with your gateway's LAN address |
| `MachineName` | `Line 3` | Shown in the Relay notification |
| `TriggerMachineDown` | `false` | Do not change — written by button |
| `TriggerMaintenance` | `false` | — |
| `TriggerQuality` | `false` | — |
| `TriggerMaterials` | `false` | — |
| `TriggerSupervisor` | `false` | — |
| `TriggerSafety` | `false` | — |
| `IssueNote` | *(empty)* | Optional; cleared after each submission |
| `StatusText` | *(empty)* | Read-only: shows "Ready", "Sending…", "Sent: …" |
| `GatewayOnline` | `false` | Read-only: updated by health-check every 30 s |

---

## Step 5 — Add buttons

Add one Button widget per category. For each:

1. Drag a **Button** from the toolbox onto the screen.
2. Label it (e.g. "Machine Down").
3. In the button's **Events** panel, add a **Mouse Released** (or **Press Released**) action of type **Set Variable**.
4. Set the target variable to `RelayNetLogic.TriggerMachineDown` and the value to `true`.
5. Repeat for the other five categories.

> The NetLogic immediately writes `false` back to the trigger variable after detecting the press, so the button is ready for another press after each request.

---

## Step 6 — Add status feedback (recommended)

1. Add a **Label** widget. Bind its **Text** property → `RelayNetLogic.StatusText`.
2. Add an **Indicator** (LED) widget. Bind its **Value** property → `RelayNetLogic.GatewayOnline`.
   - Green = gateway reachable; Red/grey = offline or health check pending.

---

## Step 7 — Add optional note field

If you want operators to add a free-text note:

1. Add a **TextBox** widget.
2. Bind its **Text** property (bidirectional) → `RelayNetLogic.IssueNote`.
3. Place it above or below the category buttons.

---

## Step 8 — Test in the Emulator

### Configure an HMI auth token (required before exposing the gateway)

Before connecting the FT Optix emulator to the gateway from outside the LAN, generate a bearer token and configure both sides. This ensures only the authorized HMI can call the gateway — unauthenticated requests are rejected with HTTP 401.

**On the gateway host:**

```bash
# 1. Generate a random 32-byte token
openssl rand -hex 32
# Example output: a3f9e2c1d4b8071e6f5a2c9d0e3b7f1a4d6c8e2f0b9a1c3d5e7f9b1d3e5a7c9b

# 2. Add it to your gateway .env file (create one if it doesn't exist)
echo 'HMI_AUTH_TOKEN=<paste your token here>' >> .env

# 3. Restart the gateway so it picks up the new env var
npm start   # or however you run the gateway
```

**In FT Optix Studio:**

After building the project, set the `HmiApiToken` ExportVariable to the same token value:

1. In the Project tree, select **RelayNetLogic**.
2. In the **Variables** panel, find `HmiApiToken`.
3. Set its **Value** to the token you generated.

The NetLogic automatically sends `Authorization: Bearer <token>` with every request. If the token is left blank, the authorization header is omitted — this is correct for local LAN testing where the gateway is unreachable from outside.

---

### Network considerations (cloud-hosted Studio + local gateway)

If you are running FT Optix Studio via **FactoryTalk Hub in a browser** and your Relay Edge Gateway is installed locally, the **emulator runs inside the Hub's cloud container**, not on your machine. The emulator cannot reach `localhost` or a LAN address on your workstation directly.

You need a way to route traffic from the cloud container to your local gateway. Because the gateway is now protected by the auth token, any routable URL is acceptable — an unauthorized request returns 401 regardless of whether the URL is guessable.

| Approach | Notes |
|---|---|
| **SSH reverse tunnel** | `ssh -R 3000:localhost:3000 user@your-public-ssh-host` — traffic exits your SSH host and is forwarded to local port 3000. Requires a machine with a public IP you control. |
| **Named Cloudflare Tunnel (free account)** | `cloudflared tunnel run` with a named tunnel — stable subdomain, persists across restarts. Requires a free Cloudflare account. |
| **Deploy gateway on a cloud VM** | Install the Relay Edge Gateway on any cloud VM with a public or VPN-routable address. This is the recommended production topology. |
| **Run Studio locally** | FT Optix Studio can run as a local desktop application. The emulator then runs on your machine and reaches `localhost:3000` directly — no tunnel needed. |

> **Do not expose your PLC network.** Only the gateway's HTTP port (default 3000) is required for this integration. The EtherNet/IP port and the rest of the LAN must not be reachable from the tunnel endpoint.

### Running the emulator

1. Click **Start emulation** (play button in toolbar).
2. Navigate to the **RelayRequests** screen.
3. Watch the status indicator — it should turn green within 30 seconds if the gateway is reachable.
4. Press a category button.
5. The `StatusText` label should cycle: **"Sending…"** → **"Sent: Machine Down"** → **"Ready"** (after 5 s).
6. Confirm the request appears in your Relay dashboard.

### Expected log output (FT Optix log viewer)

```
[Info]  RelayNetLogic: Request submitted: [machine_down] machine=Line 3
```

If you see warnings instead, check:
- `GatewayUrl` value is correct and the tunnel/VM is running
- Gateway `/health` endpoint returns HTTP 200
- Gateway device token is provisioned

---

## Step 9 — Export as a reusable Library (optional)

Once the panel is working, you can share it across projects as an FT Optix Library (`.almx`):

1. Right-click the **RelayRequests** screen in the project tree → **Export to Library**.
2. Name the library `RelayPanel`, version `1.1.0`.
3. Studio exports `RelayPanel.almx`.
4. To import into another project: **Tools → Library Manager → Import Library**.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Build error: missing namespace | FT Optix version < 1.4 | Upgrade Studio |
| StatusText shows "Offline" immediately | Gateway unreachable | Check `GatewayUrl` and network path |
| StatusText shows "Error 401" | HMI auth token mismatch | Ensure `HmiApiToken` in Studio matches `HMI_AUTH_TOKEN` in gateway `.env`; restart the gateway after changing `.env` |
| StatusText shows "Timeout" | Tunnel/VPN too slow | Increase `HttpClient.Timeout` in the script (line ~79) |
| Button press does nothing | Trigger variable not bound to button | Re-check Step 5 — verify target variable path |
| Duplicate requests | Pressed button multiple times within 3 s | Expected behavior — deduplication guard is active |
| `GatewayOnline` stays false | Health check not reaching `/health` | Confirm gateway is running and URL is correct |

---

## Gateway API

The gateway endpoint this integration calls:

```
POST {GatewayUrl}/hmi/api/request
Content-Type: application/json

{
  "category": "machine_down",
  "source":   "ftoptix",
  "machine":  "Line 3",
  "note":     "optional free text"
}
```

Valid `category` values: `machine_down`, `maintenance`, `quality`, `materials`, `supervisor`, `safety`

The gateway returns HTTP 200 on success. Any non-2xx response is logged as a warning.

---

## Security notes

- The NetLogic uses a single shared `HttpClient` instance (static field) — correct for `BaseNetLogic` lifetime management in FT Optix.
- No Relay Cloud credentials are stored in the HMI project. The gateway holds the device token and authenticates with Relay Cloud independently.
- **HMI bearer token**: set `HMI_AUTH_TOKEN` on the gateway and `HmiApiToken` in Studio (see Step 8) to require `Authorization: Bearer <token>` on all HMI API requests. Do this whenever the gateway is reachable from outside the LAN. Unauthenticated requests return HTTP 401.
- The `HmiApiToken` value is stored in the FT Optix project file. Treat it as a shared secret — rotate it if the project file is distributed or the token is compromised.
