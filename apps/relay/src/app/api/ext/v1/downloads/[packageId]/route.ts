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
    sha256: "1063cfd15c2f413974302535e430b78c796b1c70828650f33042564e574ee65e",
    releaseNotes: "Initial release. Requires WinCC Unified V17+.",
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
    releaseNotes: "HTTP connector configuration. Import via Tulip workspace connector settings.",
  },
  "edge-gateway": {
    filename: "relay-edge-gateway-1.1.0.tar.gz",
    version: "1.1.0",
    channel: "stable",
    sha256: null,
    releaseNotes: "v1.1.0: Added EtherNet/IP (CIP) connector for ControlLogix/CompactLogix/Micro800, local HMI web interface. MQTT, OPC-UA, Modbus TCP/RTU, HTTP webhook, MTConnect, serial connectors retained. Requires Node.js 18+.",
  },
  "ab-ftview-me-templates": {
    filename: "relay-ab-ftview-me-templates-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: null,
    releaseNotes: "FT View ME display templates (.xfd), Global Objects (.gob), and Logix tag definitions (.L5X) for PanelView Plus 6/7. Import into FT View Studio ME.",
  },
  "ab-ftview-se-components": {
    filename: "relay-ab-ftview-se-components-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: null,
    releaseNotes: "FT View SE faceplate library for distributed/PC-based PanelView SE installations. Import into FT View Studio SE.",
  },
  "ab-pv800-templates": {
    filename: "relay-ab-pv800-templates-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: null,
    releaseNotes: "PanelView 800 screen template (.xfd) for Connected Components Workbench 13.0+. Supports Micro800 and MicroLogix 1400 controllers.",
  },
  "ab-pv5000-templates": {
    filename: "relay-ab-pv5000-templates-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: null,
    releaseNotes: "PanelView 5000 view source (.vpd) for Studio 5000 View Designer 5.0+. ControlLogix/CompactLogix tag bindings included. Requires View Designer license to compile.",
  },
  "ab-ftoptix-integration": {
    filename: "relay-ab-ftoptix-integration-1.0.0.zip",
    version: "1.0.0",
    channel: "stable",
    sha256: null,
    releaseNotes: "FactoryTalk Optix NetLogic C# script. Submits one-touch requests to the local gateway HTTP API. Requires FT Optix 1.4+ and gateway v1.1.0+.",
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
