# FactoryTalk Optix — Relay Integration

**Version:** 1.1.0  
**Compatible with:** FactoryTalk Optix 1.4+ (Studio, Runtime, OptixPanel)  
**Validation status:** Source file. Requires FT Optix Studio for compilation. Emulator testing requires network access from the Studio host to a running Relay Edge Gateway.

---

## Overview

This integration adds a one-touch request panel to any FT Optix project. Operators press a category button (Machine Down, Maintenance, Quality, Materials, Supervisor, Safety); the NetLogic posts the request to your on-premises Relay Edge Gateway over local HTTP. No cloud credentials are stored in the HMI project.

**Files in this package**

| File | Purpose |
|---|---|
| `RelayNetLogic.cs` | C# NetLogic script — attach to a panel in Studio |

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

### Network considerations (cloud-hosted Studio + local gateway)

If you are running FT Optix Studio via **FactoryTalk Hub in a browser** and your Relay Edge Gateway is installed locally, the **emulator runs inside the Hub's cloud container**, not on your machine. The emulator therefore cannot reach `localhost` or a LAN address on your workstation directly.

**Options to bridge this gap:**

| Approach | How |
|---|---|
| **A — cloudflared quick tunnel (recommended for initial testing)** | No account required. See exact steps below. |
| **B — SSH reverse tunnel** | Run `ssh -R 3000:localhost:3000 user@your-ssh-relay`. Requires an accessible SSH host. |
| **C — Spin up gateway in cloud VM** | Install the Relay Edge Gateway on a cloud VM with a public or VPN-routable address. This is the production topology for cloud-emulator testing. |
| **D — Download and run Studio locally** | FactoryTalk Optix Studio can run as a local desktop application. In that configuration the emulator runs on your machine and can reach `localhost:3000` directly. |

### Option A — cloudflared quick tunnel (no account required)

This creates a temporary public HTTPS URL that proxies to your local gateway. The URL is randomly generated and disappears when you close the terminal.

```bash
# 1. Download cloudflared (Linux x64 — adjust for your OS)
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 \
     -o cloudflared && chmod +x cloudflared

# 2. Make sure your Relay Edge Gateway is running locally on port 3000
#    (verify: curl http://localhost:3000/health  should return {"status":"ok"})

# 3. Start the tunnel — no login required
./cloudflared tunnel --url http://localhost:3000
```

The command prints a line like:
```
Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):
https://abc123def456.trycloudflare.com
```

4. Copy that URL (e.g. `https://abc123def456.trycloudflare.com`).
5. In FT Optix Studio, set the `GatewayUrl` variable to that URL — **no trailing slash**.
6. The emulator will now reach your local gateway through the tunnel.

> **Security:** the tunnel URL is unguessable and expires when you close the terminal. It exposes only port 3000 of `localhost` — not your PLC network or EtherNet/IP port. For extended testing, use Cloudflare Tunnel with a named tunnel (requires a free Cloudflare account) or deploy the gateway behind a VPN.

> Do not expose your production PLC network or the gateway's EtherNet/IP port. The Relay gateway's HTTP port (default 3000) is the only port needed for this integration.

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
| StatusText shows "Error 401" | Gateway device token not provisioned | Configure device token in gateway `.env` |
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
- No authentication credentials are stored in the HMI project. The gateway authenticates to Relay Cloud separately.
- If you require mutual authentication between the panel and the gateway, add a bearer token in `BuildJson()` and validate it in the gateway's `/hmi/api/request` route.
