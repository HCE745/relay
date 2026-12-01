"use client"

import { useState } from "react"
import { Download, Package, Cpu, Wifi, WifiOff, ChevronDown, ChevronRight, ExternalLink, AlertCircle, CheckCircle, Clock, Beaker, Info } from "lucide-react"
import { formatDistanceToNow } from "date-fns"

// ── Types ─────────────────────────────────────────────────────────────────────

interface DeviceRow {
  id: string
  name: string
  deviceType: string
  integrationPackage: string | null
  softwareVersion: string | null
  manufacturer: string | null
  model: string | null
  lastHeartbeatAt: string | null
  isActive: boolean
  createdAt: string
}

interface IntegrationPackage {
  id: string
  name: string
  category: string
  platform: string
  manufacturer: string
  description: string
  version: string
  status: "available" | "simulation_tested" | "beta" | "source_available" | "pending_validation" | "approval_required" | "unavailable"
  filesize?: string
  releaseDate?: string
  documentation?: string
  installInstructions: string
  supportedVersions: string
  prerequisites?: string
  deviceType: string
}

// ── Integration catalog ───────────────────────────────────────────────────────

const PACKAGES: IntegrationPackage[] = [
  {
    id: "wincc-unified-cwc",
    name: "Relay Report — WinCC Unified",
    category: "HMI / SCADA",
    platform: "Siemens WinCC Unified",
    manufacturer: "Siemens",
    description: "Custom Web Control (CWC) for WinCC Unified V17+. Embeds the Relay issue reporting interface as a native HMI widget with full/compact/andon modes.",
    version: "1.0.0",
    status: "simulation_tested",
    filesize: "18 KB",
    releaseDate: "2026-11-29",
    installInstructions: "Install via TIA Portal → Options → Custom Web Controls → Install. Requires WinCC Unified V17+.",
    supportedVersions: "WinCC Unified V17, V18, V19",
    deviceType: "WINCC_CWC",
  },
  {
    id: "ignition-module",
    name: "Relay — Ignition Module",
    category: "HMI / SCADA",
    platform: "Inductive Automation Ignition",
    manufacturer: "Inductive Automation",
    description: "Ignition Gateway module adding system.relay scripting functions. Report issues from tag change scripts, alarm pipelines, and timer scripts with one line of Python.",
    version: "1.0.0",
    status: "approval_required",
    filesize: "—",
    releaseDate: "2026-11-29",
    installInstructions: "Install via Ignition Gateway → Config → Modules → Install or Upgrade. Unsigned — requires 'Allow Unsigned Modules' enabled in Gateway settings, or Inductive Automation signing approval.",
    supportedVersions: "Ignition 8.1.0+",
    deviceType: "IGNITION",
  },
  {
    id: "tulip-connector",
    name: "Relay Connector — Tulip",
    category: "MES",
    platform: "Tulip",
    manufacturer: "Tulip Interfaces",
    description: "HTTP connector configuration reference for Tulip. Use the included JSON as a field-by-field guide to manually create the Relay connector in your Tulip workspace.",
    version: "1.0.0",
    status: "simulation_tested",
    filesize: "2 KB",
    releaseDate: "2026-11-29",
    installInstructions: "Tulip does NOT support JSON connector import. Configure manually: Settings → Connectors → Create Connector → HTTP. Base URL: https://app.getrelay.software/api/ext/v1. Auth header: Authorization: Bearer {deviceToken}. Add reportIssue function (POST /report with title, category, stationId body fields). The included relay-connector.json is a configuration reference only.",
    supportedVersions: "All Tulip versions",
    deviceType: "TULIP",
  },
  {
    id: "edge-gateway",
    name: "Relay Edge Gateway",
    category: "Gateway",
    platform: "Windows / Linux / Docker",
    manufacturer: "Generic",
    description: "Standalone gateway application. Connects industrial equipment via EtherNet/IP CIP, MQTT, OPC UA, Modbus TCP/RTU, and HTTP to Relay Cloud. Supports ControlLogix, CompactLogix, and Micro800 PLCs via EtherNet/IP. Includes local HMI web interface, offline queue, and auto-reconnect.",
    version: "1.1.0",
    status: "source_available",
    filesize: "12 KB",
    releaseDate: "2026-12-01",
    installInstructions: "Run with Node.js 18+ or Docker. Copy relay-gateway.json.example to relay-gateway.json and configure your device token and protocol settings. For EtherNet/IP: set plc.host and plc.port (default 44818). For Windows service: run scripts/install-service.ps1.",
    supportedVersions: "Node.js 18+, Docker, Windows, Linux, ARM (Raspberry Pi)",
    prerequisites: "For EtherNet/IP: Rockwell ControlLogix, CompactLogix, or Micro800 PLC reachable on the network. PCCC (SLC 500, MicroLogix 1000, PLC-5) not supported.",
    deviceType: "GATEWAY",
  },
  {
    id: "node-red-contrib-relay",
    name: "node-red-contrib-relay",
    category: "Automation",
    platform: "Node-RED",
    manufacturer: "Generic",
    description: "Node-RED contribution package. Adds relay-config, relay-report, and relay-status nodes for issue reporting from any Node-RED flow.",
    version: "1.0.0",
    status: "simulation_tested",
    filesize: "—",
    releaseDate: "2026-11-29",
    installInstructions: "Download the .tgz package, then install locally: npm install /path/to/node-red-contrib-relay-1.0.0.tgz — or upload via Node-RED Menu → Manage Palette → Upload .tgz. This package is NOT published to the npm registry; palette manager search will not find it.",
    supportedVersions: "Node-RED 3.0+, Node.js 18+",
    deviceType: "NODE_RED",
  },
  {
    id: "siemens-ie-app",
    name: "Relay — Siemens Industrial Edge App",
    category: "IIoT",
    platform: "Siemens Industrial Edge",
    manufacturer: "Siemens",
    description: "Industrial Edge application package. Deploys as a container on Siemens IEM-compatible Edge devices.",
    version: "—",
    status: "pending_validation",
    installInstructions: "Requires Siemens Industrial Edge Management System (IEM). App signing requires Siemens approval.",
    supportedVersions: "IEM V1.5+",
    deviceType: "GATEWAY",
  },
  {
    id: "ab-ftview-me-templates",
    name: "Relay Templates — FactoryTalk View ME",
    category: "HMI / SCADA",
    platform: "Rockwell FactoryTalk View ME",
    manufacturer: "Rockwell Automation",
    description: "Display templates for FactoryTalk View ME. Includes pre-built Relay issue reporting screens (.xfd), global connections (.gob), and an Add-On Instruction for structured data type integration (.L5X). Designed for PanelView Plus 6/7.",
    version: "1.0.0",
    status: "source_available",
    filesize: "12 KB",
    releaseDate: "2026-12-01",
    installInstructions: "Import .xfd files via FactoryTalk View ME Studio: File → Import. Import .L5X Add-On Instruction via Studio 5000 Logix Designer: Tools → Add-On Instructions → Import. Compilation requires licensed FactoryTalk View ME Studio.",
    supportedVersions: "FactoryTalk View ME v9.0+, PanelView Plus 6, PanelView Plus 7",
    prerequisites: "FactoryTalk View ME Studio license, Studio 5000 Logix Designer (for .L5X AOI import). Physical hardware compilation not tested — source provided for adaptation.",
    deviceType: "OTHER",
  },
  {
    id: "ab-ftview-se-components",
    name: "Relay Components — FactoryTalk View SE",
    category: "HMI / SCADA",
    platform: "Rockwell FactoryTalk View SE",
    manufacturer: "Rockwell Automation",
    description: "Faceplate component library for FactoryTalk View SE. Includes relay-issue-report and relay-andon-button faceplates as reusable XML components, ready to import into an existing FactoryTalk View SE application.",
    version: "1.0.0",
    status: "source_available",
    filesize: "7 KB",
    releaseDate: "2026-12-01",
    installInstructions: "Import .xml faceplate definitions via FactoryTalk View SE Studio: File → Import → Faceplates. Configure the RELAY_API_URL and RELAY_DEVICE_TOKEN parameters after import.",
    supportedVersions: "FactoryTalk View SE v11+",
    prerequisites: "FactoryTalk View SE Studio license. Physical hardware compilation not tested — source provided for adaptation.",
    deviceType: "OTHER",
  },
  {
    id: "ab-pv800-templates",
    name: "Relay Templates — PanelView 800",
    category: "HMI / SCADA",
    platform: "Rockwell PanelView 800 / Connected Components Workbench",
    manufacturer: "Rockwell Automation",
    description: "Screen templates for PanelView 800 terminals. Includes issue reporting and category selection screens (.xfd) designed for use with Connected Components Workbench (CCW).",
    version: "1.0.0",
    status: "source_available",
    filesize: "7 KB",
    releaseDate: "2026-12-01",
    installInstructions: "Import .xfd files via Connected Components Workbench: Import → Existing Screen. Configure RELAY_DEVICE_TOKEN tag value after import.",
    supportedVersions: "PanelView 800 (all sizes), CCW v13+",
    prerequisites: "Connected Components Workbench license. Physical hardware compilation not tested — source provided for adaptation.",
    deviceType: "OTHER",
  },
  {
    id: "ab-pv5000-templates",
    name: "Relay Templates — PanelView 5310/5510",
    category: "HMI / SCADA",
    platform: "Rockwell PanelView 5310/5510 / View Designer",
    manufacturer: "Rockwell Automation",
    description: "View Designer project source for PanelView 5310 and 5510 terminals. Includes relay-report and relay-status popup views as a .vpd project file, using EtherNet/IP data tags for issue submission.",
    version: "1.0.0",
    status: "source_available",
    filesize: "7 KB",
    releaseDate: "2026-12-01",
    installInstructions: "Open .vpd source in View Designer, configure the RELAY_GATEWAY_IP tag to point to your edge gateway, then download to the PanelView terminal.",
    supportedVersions: "PanelView 5310, PanelView 5510, View Designer v5+",
    prerequisites: "View Designer license, Relay Edge Gateway on the same EtherNet/IP network. Physical hardware compilation not tested — source provided for adaptation.",
    deviceType: "OTHER",
  },
  {
    id: "ab-ftoptix-project",
    name: "Relay Panel — FactoryTalk Optix (Complete Project)",
    category: "HMI / SCADA",
    platform: "Rockwell FactoryTalk Optix",
    manufacturer: "Rockwell Automation",
    description: "Complete FT Optix project — open directly in Studio, no manual assembly required. Includes pre-built RelayRequests screen with 6 category buttons, status label, GatewayOnline indicator, and note field. All variables, event bindings, and NetLogic are pre-configured. Set GatewayUrl, MachineName, and optionally HmiApiToken, then deploy.",
    version: "1.2.0",
    status: "source_available",
    filesize: "18 KB",
    releaseDate: "2026-12-01",
    installInstructions: "Unzip, open RelayPanel.optix in FT Optix Studio via File → Open Project. Set GatewayUrl (Edge Gateway LAN address), MachineName, and HmiApiToken (if the gateway has HMI_AUTH_TOKEN configured) in the Variables panel. Build and run the emulator. See INSTALL.md Step 8 for secure tunnel setup when using cloud-hosted Studio.",
    supportedVersions: "FactoryTalk Optix 1.4+ (Studio, Runtime, OptixPanel)",
    prerequisites: "FactoryTalk Optix Studio (via FactoryTalk Hub or local install). Relay Edge Gateway on the same LAN. For cloud-hosted Studio emulator testing: configure HmiApiToken and use a tunnel (SSH reverse tunnel, named Cloudflare Tunnel, or cloud VM).",
    deviceType: "OTHER",
  },
  {
    id: "ab-ftoptix-integration",
    name: "Relay NetLogic — FactoryTalk Optix (Source Only)",
    category: "HMI / SCADA",
    platform: "Rockwell FactoryTalk Optix",
    manufacturer: "Rockwell Automation",
    description: "RelayNetLogic.cs source file for adding Relay reporting to an existing FT Optix project. Includes HmiApiToken bearer auth support, periodic gateway health check, and duplicate-submission guard. Use the Complete Project package instead if starting from scratch.",
    version: "1.2.0",
    status: "source_available",
    filesize: "9 KB",
    releaseDate: "2026-12-01",
    installInstructions: "In FT Optix Studio: add a NetLogic node to your panel, paste RelayNetLogic.cs, Build. Set GatewayUrl, MachineName, and optionally HmiApiToken in the Variables panel. Bind each TriggerXxx variable to a button (Mouse Released → Set Variable → true). See INSTALL.md for the complete step-by-step guide.",
    supportedVersions: "FactoryTalk Optix 1.4+ (Studio, Runtime, OptixPanel)",
    prerequisites: "FactoryTalk Optix Studio (via FactoryTalk Hub or local install). Relay Edge Gateway on the same LAN. For cloud-hosted Studio: configure HmiApiToken and use a tunnel (see INSTALL.md).",
    deviceType: "OTHER",
  },
  {
    id: "beckhoff-twincat",
    name: "Relay Control — Beckhoff TwinCAT HMI",
    category: "HMI / SCADA",
    platform: "Beckhoff TwinCAT HMI",
    manufacturer: "Beckhoff",
    description: "TwinCAT HMI custom control (.hmicontrol package) — planned. No package is currently available. Contact Relay support if you need TwinCAT HMI integration.",
    version: "—",
    status: "unavailable",
    installInstructions: "No package available. This entry is a placeholder — TwinCAT HMI integration has not been built. Contact Relay if you need this integration.",
    supportedVersions: "TwinCAT HMI 1.12+ (planned)",
    deviceType: "OTHER",
  },
  {
    id: "sap-dm",
    name: "Relay — SAP Digital Manufacturing",
    category: "MES",
    platform: "SAP Digital Manufacturing",
    manufacturer: "SAP",
    description: "SAP Digital Manufacturing shop floor integration — planned. No package is currently available.",
    version: "—",
    status: "unavailable",
    installInstructions: "No package available. This entry is a placeholder. Contact Relay if you need this integration.",
    supportedVersions: "SAP Digital Manufacturing Cloud 2024+ (planned)",
    deviceType: "MES",
  },
  {
    id: "android-sdk",
    name: "Relay Android SDK",
    category: "Mobile / Kiosk",
    platform: "Android",
    manufacturer: "Generic",
    description: "Android SDK for industrial kiosks and tablets. RelayClient posts requests to Relay Cloud or Edge Gateway. RelayAndonButton is a drop-in XML widget for one-touch Andon buttons with spinner, success/failure flash, and duplicate-press cooldown.",
    version: "1.0.0",
    status: "source_available",
    filesize: "—",
    releaseDate: "2026-12-01",
    installInstructions: "Copy RelayClient.java and RelayAndonButton.java into your Android project (package: software.getrelay.android). Add INTERNET permission to AndroidManifest.xml. Initialize: new RelayClient(context, deviceToken). For Edge Gateway: new RelayClient(context, token, 'http://192.168.x.x:3000'). No external dependencies required.",
    supportedVersions: "Android API 21+ (Android 5.0+)",
    prerequisites: "Android Studio (Arctic Fox or later) or Gradle CLI. Add INTERNET permission to AndroidManifest.xml. No physical device testing has been performed.",
    deviceType: "OTHER",
  },
]

const STATUS_CONFIG = {
  available: { label: "Available", color: "text-green-700 bg-green-50 border-green-200", Icon: CheckCircle },
  simulation_tested: { label: "Simulation Tested", color: "text-blue-700 bg-blue-50 border-blue-200", Icon: Beaker },
  beta: { label: "Beta", color: "text-purple-700 bg-purple-50 border-purple-200", Icon: Beaker },
  source_available: { label: "Source Available", color: "text-indigo-700 bg-indigo-50 border-indigo-200", Icon: Download },
  pending_validation: { label: "Pending Hardware Validation", color: "text-amber-700 bg-amber-50 border-amber-200", Icon: Clock },
  approval_required: { label: "Manufacturer Approval Required", color: "text-orange-700 bg-orange-50 border-orange-200", Icon: AlertCircle },
  unavailable: { label: "Unavailable", color: "text-gray-500 bg-gray-50 border-gray-200", Icon: Info },
}

const CATEGORIES = ["All", "HMI / SCADA", "MES", "Gateway", "Automation", "IIoT", "Mobile / Kiosk"]

// ── Components ────────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: IntegrationPackage["status"] }) {
  const cfg = STATUS_CONFIG[status]
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${cfg.color}`}>
      <cfg.Icon className="w-3 h-3" />
      {cfg.label}
    </span>
  )
}

function PackageCard({ pkg }: { pkg: IntegrationPackage }) {
  const [expanded, setExpanded] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const canDownload = ["available", "simulation_tested", "beta", "source_available"].includes(pkg.status)

  async function handleDownload() {
    if (downloading) return
    setDownloading(true)
    try {
      const res = await fetch(`/api/ext/v1/downloads/${pkg.id}`)
      if (!res.ok) throw new Error(`Download failed: ${res.status}`)
      const data = await res.json() as { url?: string; error?: string }
      if (data.url) {
        window.location.href = data.url
      } else {
        console.error("Download error:", data.error)
      }
    } catch (err) {
      console.error("Download failed:", err)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="border border-gray-200 rounded-xl overflow-hidden hover:border-gray-300 transition-colors">
      <button
        onClick={() => setExpanded(e => !e)}
        className="w-full text-left p-4 flex items-start gap-3 hover:bg-gray-50 transition-colors"
      >
        <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center shrink-0">
          <Package className="w-5 h-5 text-gray-500" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <div>
              <div className="font-medium text-sm text-gray-900">{pkg.name}</div>
              <div className="text-xs text-gray-500 mt-0.5">{pkg.platform} · {pkg.manufacturer}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <StatusBadge status={pkg.status} />
              {expanded ? <ChevronDown className="w-4 h-4 text-gray-400" /> : <ChevronRight className="w-4 h-4 text-gray-400" />}
            </div>
          </div>
          <p className="text-xs text-gray-600 mt-1.5 line-clamp-2">{pkg.description}</p>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-gray-100 p-4 bg-gray-50 space-y-3">
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
            <div>
              <span className="text-gray-500">Version</span>
              <div className="font-medium text-gray-800 mt-0.5">{pkg.version}</div>
            </div>
            {pkg.filesize && (
              <div>
                <span className="text-gray-500">Package size</span>
                <div className="font-medium text-gray-800 mt-0.5">{pkg.filesize}</div>
              </div>
            )}
            <div className="col-span-2">
              <span className="text-gray-500">Supported versions</span>
              <div className="font-medium text-gray-800 mt-0.5">{pkg.supportedVersions}</div>
            </div>
            {pkg.prerequisites && (
              <div className="col-span-2">
                <span className="text-gray-500">Prerequisites</span>
                <div className="text-gray-700 mt-0.5">{pkg.prerequisites}</div>
              </div>
            )}
            <div className="col-span-2">
              <span className="text-gray-500">Installation</span>
              <div className="text-gray-700 mt-0.5">{pkg.installInstructions}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            {canDownload ? (
              <button
                onClick={handleDownload}
                disabled={downloading}
                className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                {downloading ? "Preparing…" : `Download ${pkg.version}`}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 bg-gray-100 text-gray-400 rounded-lg cursor-not-allowed">
                <Download className="w-3.5 h-3.5" />
                Not yet available
              </span>
            )}
            <a
              href={`/settings/external-devices`}
              className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 border border-gray-200 hover:bg-white text-gray-600 rounded-lg transition-colors"
            >
              <Cpu className="w-3.5 h-3.5" />
              Register Device
            </a>
          </div>
        </div>
      )}
    </div>
  )
}

function DeviceLifecycleRow({ device }: { device: DeviceRow }) {
  const isOnline = device.lastHeartbeatAt &&
    Date.now() - new Date(device.lastHeartbeatAt).getTime() < 10 * 60 * 1000

  return (
    <div className="flex items-center gap-3 py-3 border-b border-gray-100 last:border-0">
      <div className={`w-2 h-2 rounded-full shrink-0 ${isOnline ? "bg-green-500" : device.isActive ? "bg-gray-300" : "bg-red-400"}`} />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-gray-900 truncate">{device.name}</div>
        <div className="text-xs text-gray-500 mt-0.5">
          {device.integrationPackage || device.deviceType}
          {device.softwareVersion && ` v${device.softwareVersion}`}
          {device.manufacturer && ` · ${device.manufacturer}`}
          {device.model && ` ${device.model}`}
        </div>
      </div>
      <div className="text-right shrink-0">
        <div className="text-xs font-medium text-gray-700">
          {isOnline ? (
            <span className="flex items-center gap-1 text-green-700"><Wifi className="w-3 h-3" /> Online</span>
          ) : device.isActive ? (
            <span className="flex items-center gap-1 text-gray-500"><WifiOff className="w-3 h-3" /> Offline</span>
          ) : (
            <span className="text-red-500">Revoked</span>
          )}
        </div>
        {device.lastHeartbeatAt && (
          <div className="text-xs text-gray-400 mt-0.5">
            {formatDistanceToNow(new Date(device.lastHeartbeatAt), { addSuffix: true })}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export function IndustrialDownloadCenter({ devices }: { devices: DeviceRow[] }) {
  const [category, setCategory] = useState("All")
  const [search, setSearch] = useState("")

  const filtered = PACKAGES.filter(p => {
    if (category !== "All" && p.category !== category) return false
    if (search) {
      const q = search.toLowerCase()
      return p.name.toLowerCase().includes(q) ||
             p.platform.toLowerCase().includes(q) ||
             p.manufacturer.toLowerCase().includes(q) ||
             p.description.toLowerCase().includes(q)
    }
    return true
  })

  const registeredCount = devices.length
  const onlineCount = devices.filter(d =>
    d.lastHeartbeatAt && Date.now() - new Date(d.lastHeartbeatAt).getTime() < 10 * 60 * 1000
  ).length

  return (
    <div className="max-w-4xl space-y-8">

      {/* Overview */}
      <div>
        <h2 className="text-base font-semibold text-gray-900 mb-1">Industrial & Device Integrations</h2>
        <p className="text-sm text-gray-600">
          Download integration packages for HMIs, SCADA systems, MES platforms, and gateway devices.
          Connect industrial equipment to Relay using MQTT, OPC UA, Modbus, Node-RED, or platform-specific modules.
        </p>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "Available Packages", value: PACKAGES.filter(p => ["available", "simulation_tested", "beta", "source_available"].includes(p.status)).length, sub: "ready to download" },
          { label: "Registered Devices", value: registeredCount, sub: "in your organization" },
          { label: "Online Now", value: onlineCount, sub: "last seen < 10 min" },
        ].map(s => (
          <div key={s.label} className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="text-2xl font-bold text-gray-900">{s.value}</div>
            <div className="text-sm font-medium text-gray-700 mt-0.5">{s.label}</div>
            <div className="text-xs text-gray-500 mt-0.5">{s.sub}</div>
          </div>
        ))}
      </div>

      {/* Package catalog */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-gray-900">Integration Packages</h3>
          <a
            href="/settings/external-devices"
            className="text-xs text-blue-600 hover:underline flex items-center gap-1"
          >
            Manage Devices <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        {/* Filters */}
        <div className="flex gap-2 flex-wrap mb-4">
          <input
            type="text"
            placeholder="Search platforms, manufacturers…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="flex-1 min-w-48 text-sm border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          />
          <div className="flex gap-1 flex-wrap">
            {CATEGORIES.map(cat => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                  category === cat
                    ? "bg-blue-600 text-white border-blue-600"
                    : "border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Status legend */}
        <div className="flex gap-3 flex-wrap mb-4 text-xs text-gray-500">
          {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
            <span key={key} className="flex items-center gap-1">
              <cfg.Icon className="w-3 h-3" />
              {cfg.label}
            </span>
          ))}
        </div>

        <div className="space-y-2">
          {filtered.map(pkg => <PackageCard key={pkg.id} pkg={pkg} />)}
          {filtered.length === 0 && (
            <div className="text-center py-10 text-sm text-gray-500">No packages match your search.</div>
          )}
        </div>
      </div>

      {/* Registered devices */}
      {devices.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-gray-900 mb-3">Registered Devices</h3>
          <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100">
            {devices.map(d => <DeviceLifecycleRow key={d.id} device={d} />)}
          </div>
        </div>
      )}

      {/* Notice */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-800">
        <div className="flex gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Important:</strong> Industrial reporting via Relay is for issue tracking and operational visibility only.
            It is not an emergency notification system, safety interlock, or replacement for required industrial safety equipment.
            Packages marked <em>Simulation Tested</em> have been validated against the Relay API but have not been tested on physical hardware.
            Packages marked <em>Source Available</em> are provided as source files for adaptation — they require licensed engineering software to compile and have not been runtime-tested on physical hardware.
            Do not use for safety-critical applications without independent validation.
          </div>
        </div>
      </div>
    </div>
  )
}
