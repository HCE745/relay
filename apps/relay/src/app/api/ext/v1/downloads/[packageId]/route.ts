export const dynamic = "force-dynamic"

// GET /api/ext/v1/downloads/[packageId]
//
// Package download endpoint for the Industrial Integration Download Center.
// Generates a short-lived signed URL to the artifact stored in Supabase Storage
// (bucket: integration-packages). Falls back to a 404 when the package has not
// yet been published.
//
// Security: requires an authenticated admin session.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { getSignedDownloadUrl, listPackageVersions } from "@/lib/supabase-storage"

interface PackageMeta {
  filename: string
  version: string
  channel: "stable" | "beta"
  sha256: string | null
  releaseNotes?: string
}

// Package registry — maps package ID to current release metadata.
// Storage path: {channel}/{packageId}/{filename}
const PACKAGE_REGISTRY: Record<string, PackageMeta> = {
  "wincc-unified-cwc": {
    filename: "relay-wincc-unified-cwc-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: "d956932887f1ebe777f754a9f71357b9da5ee5a5132250bd0f49ab226cb30297",
    releaseNotes: "v1.0.0 (updated): Fixed manifest.json — now uses Siemens CWC format (type: customWebControl, resources.entryPoint, dataType: STRING). Fixed property injection — replaced window.relayConfig with Siemens postMessage API (SiemensHMI.properties). Fixed event dispatch — fires SiemensHMI.event OnReported/OnError to WinCC. URL params still work for direct browser testing. Requires WinCC Unified V17+.",
  },
  "ignition-module": {
    filename: "relay-ignition-module-1.0.0.jar",
    version: "1.0.0",
    channel: "beta",
    sha256: null,
    releaseNotes: "Development build. Requires signing for production Ignition gateways.",
  },
  "tulip-connector": {
    filename: "relay-tulip-connector-1.0.0.json",
    version: "1.0.0",
    channel: "stable",
    sha256: null,
    releaseNotes: "HTTP connector configuration reference. Tulip does not support JSON import — configure manually via Tulip Settings → Connectors. See relay-connector.json for field values.",
  },
  "edge-gateway": {
    filename: "relay-edge-gateway-1.1.0.zip",
    version: "1.1.0",
    channel: "stable",
    sha256: "cdd23876c44993ea286aab50df1e3b77a06cac190777253d2b4fa5d46d1abe0f",
    releaseNotes: "v1.1.0: Added EtherNet/IP (CIP) connector for ControlLogix/CompactLogix/Micro800, local HMI web interface (rate-limited, IP allowlist, dedup, suggestions). Windows service installer scripts included. MQTT, OPC-UA, Modbus TCP/RTU, HTTP webhook, MTConnect, serial connectors retained. Requires Node.js 18+.",
  },
  "ab-ftview-me-templates": {
    filename: "relay-ab-ftview-me-templates-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: "c4bf315a11f484aac3f7f16165e83dee601b29d65f371f09b30517ef68a18b41",
    releaseNotes: "FT View ME display templates (.xfd), Global Objects (.gob), and Logix tag definitions (.L5X) for PanelView Plus 6/7. Source files — requires FT View Studio ME (licensed) to import. Not runtime-tested on hardware.",
  },
  "ab-ftview-se-components": {
    filename: "relay-ab-ftview-se-components-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: "7cb78e7dd2d4ca8efd6599471e94cfb49fd5cb87022a159dc0f3aa9acc0a472b",
    releaseNotes: "FT View SE faceplate library for distributed/PC-based PanelView SE installations. Source file — requires FT View Studio SE (licensed) to import. Not runtime-tested on hardware.",
  },
  "ab-pv800-templates": {
    filename: "relay-ab-pv800-templates-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: "566d58da3075120a525b353c63c270973c95b3c07c01bfe8a4607080f7a62d92",
    releaseNotes: "PanelView 800 screen template (.xfd) for Connected Components Workbench 13.0+. Supports Micro800 and MicroLogix 1400 controllers. Source file — requires CCW (licensed) to import. Not runtime-tested on hardware.",
  },
  "ab-pv5000-templates": {
    filename: "relay-ab-pv5000-templates-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: "512eab2e49ca57d2171a6c14b984a26f304a09c0fbc18569b899d02fb58ef1df",
    releaseNotes: "PanelView 5000 view source (.vpd) for Studio 5000 View Designer 5.0+. ControlLogix/CompactLogix tag bindings included. Source file — requires View Designer license to compile. Not runtime-tested on hardware.",
  },
  "ab-ftoptix-integration": {
    filename: "relay-ab-ftoptix-integration-1.2.0.zip",
    version: "1.2.0",
    channel: "stable",
    sha256: "3eed81d85072f78cb3839327ea006c8361de7717b80c744091aa3528148c1357",
    releaseNotes: "v1.2.0: Added HmiApiToken ExportVariable — when set, all HMI API requests include Authorization: Bearer <token> (supports gateway authToken config). Updated INSTALL.md: replaced cloudflared quick-tunnel with HmiApiToken secure procedure (openssl rand -hex 32 → HMI_AUTH_TOKEN env var → Studio HmiApiToken variable). Source file + INSTALL.md. Use ab-ftoptix-project for the complete importable Studio project.",
  },
  "ab-ftoptix-project": {
    filename: "relay-ab-ftoptix-project-1.2.0.zip",
    version: "1.2.0",
    channel: "stable",
    sha256: "458d9caad607e023fdb6f638df9b53f7bf9fabea8389c6b28019c19d264e895b",
    releaseNotes: "v1.2.0: Complete FT Optix project (RelayPanel.optix + all Nodes/ YAML). Open directly in Studio via File → Open Project — no manual screen assembly required. Includes 6 category buttons with MouseClickEvent bindings, StatusText label, GatewayOnline checkbox indicator, IssueNote DataInput, RelayNetLogic with 12 ExportVariables including HmiApiToken. RelayNetLogic.cs included in ProjectFiles/NetSolution/. Requires FT Optix Studio 1.4+.",
  },
  "android-sdk": {
    filename: "relay-android-sdk-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: "8c332fe15e06b03b925b1a8e115493875e8bb3b2612724b8ffb131d86945eed7",
    releaseNotes: "v1.0.0: RelayClient.java (HTTP POST to Relay Cloud or Edge Gateway, background threading, callback on main thread). RelayAndonButton.java (drop-in XML widget with spinner, success/fail flash, 3 s cooldown). No external dependencies. Android API 21+ (Android 5.0+). Fixed: ColorStateList uses API-1-compatible constructor; URL instantiation uses URI.toURL() (no deprecation warnings). Compiled clean against Android API 36 stubs. Source only — no pre-built AAR. Build with Android Studio or Gradle.",
  },
  "node-red-contrib-relay": {
    filename: "node-red-contrib-relay-1.0.0.tgz",
    version: "1.0.0",
    channel: "stable",
    sha256: "b00f4b0a0b88c150a270cfadd32bb5e669eaf72d7c223b8ead1eb3ebdade828f",
    releaseNotes: "relay-config, relay-report (2 outputs), relay-status (heartbeat) nodes.",
  },
  "android-apk": {
    filename: "relay-android-1.0.3.apk",
    version: "1.0.3",
    channel: "stable",
    sha256: "4d327646149a05562f7509f81dd7ee538a367b330f04c85d8a72c323cfde68e4",
    releaseNotes: "NFC badge scan, mobile reporting. versionCode 5. Direct APK — no Play Store required. Signed with the same certificate as all prior releases.",
  },
}

interface RouteParams {
  params: Promise<{ packageId: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 })
  }
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 })
  }

  const { packageId } = await params
  const pkg = PACKAGE_REGISTRY[packageId]

  if (!pkg) {
    return NextResponse.json({ error: "Package not found" }, { status: 404 })
  }

  // Try to get a signed URL from Supabase Storage
  const storagePath = `${pkg.channel}/${packageId}/${pkg.filename}`
  const signedUrl = await getSignedDownloadUrl({ path: storagePath, expiresIn: 3600 })

  if (!signedUrl) {
    // Storage not configured or file not yet uploaded
    return NextResponse.json(
      {
        error: "Package not yet available for download",
        package: packageId,
        version: pkg.version,
        filename: pkg.filename,
        channel: pkg.channel,
        sha256: pkg.sha256,
        releaseNotes: pkg.releaseNotes,
        message: "Run scripts/setup-integration-storage.sh to upload packages to Supabase Storage, or set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in your environment.",
      },
      { status: 404 },
    )
  }

  // Return JSON with signed URL + metadata (let the client initiate the download)
  // This avoids redirect chains and allows the UI to show checksum before downloading.
  const url = new URL(req.url)
  if (url.searchParams.get("redirect") === "1") {
    return NextResponse.redirect(signedUrl, { status: 302 })
  }

  return NextResponse.json({
    ok: true,
    package: packageId,
    version: pkg.version,
    filename: pkg.filename,
    channel: pkg.channel,
    sha256: pkg.sha256,
    releaseNotes: pkg.releaseNotes,
    url: signedUrl,
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  })
}

// GET /api/ext/v1/downloads/[packageId]/versions — list available versions from Storage
export async function HEAD(req: NextRequest, { params }: RouteParams) {
  const session = await getSession()
  if (!session) return new NextResponse(null, { status: 401 })

  const { packageId } = await params
  const pkg = PACKAGE_REGISTRY[packageId]
  if (!pkg) return new NextResponse(null, { status: 404 })

  const versions = await listPackageVersions(`${pkg.channel}/${packageId}/`)
  return new NextResponse(null, {
    status: 200,
    headers: {
      "X-Package-Versions": versions.length.toString(),
      "X-Latest-Version": pkg.version,
    },
  })
}
