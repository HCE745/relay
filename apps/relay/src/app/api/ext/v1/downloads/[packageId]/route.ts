export const dynamic = "force-dynamic"

// GET /api/ext/v1/downloads/[packageId]
//
// Package download endpoint for the Industrial Integration Download Center.
// Returns a redirect to the actual download artifact stored in Vercel Blob
// or GitHub Releases. Falls back to a 404 with instructions when a package
// is not yet available for download.
//
// Security: requires an authenticated admin session. Package downloads are
// not public — customers must be logged in to Relay to access them.

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"

// Package registry — maps package ID to download URL or null (not yet published)
// Downloads are served from GitHub Releases at:
//   https://github.com/[org]/relay/releases/download/pkg-{id}-v{version}/{filename}
// Until automated CI/CD publishes release artifacts, these return a 404 with instructions.
const PACKAGE_REGISTRY: Record<string, {
  filename: string
  version: string
  url: string | null  // null = not yet published
  sha256: string | null
}> = {
  "wincc-unified-cwc": {
    filename: "relay-wincc-unified-cwc-1.0.0.zip",
    version: "1.0.0",
    url: null, // Will be set when CI/CD publishes to GitHub Releases
    sha256: null,
  },
  "ignition-module": {
    filename: "relay-ignition-module-1.0.0.modl",
    version: "1.0.0",
    url: null,
    sha256: null,
  },
  "tulip-connector": {
    filename: "relay-tulip-connector-1.0.0.json",
    version: "1.0.0",
    url: null,
    sha256: null,
  },
  "edge-gateway": {
    filename: "relay-edge-gateway-1.0.0.tar.gz",
    version: "1.0.0",
    url: null,
    sha256: null,
  },
  "node-red-contrib-relay": {
    filename: "node-red-contrib-relay-1.0.0.tgz",
    version: "1.0.0",
    url: null,
    sha256: null,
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

  if (!pkg.url) {
    // Package exists but release artifact not yet published
    return NextResponse.json(
      {
        error: "Package not yet available for download",
        package: packageId,
        version: pkg.version,
        filename: pkg.filename,
        message: "This integration package is available in source form at https://github.com/[org]/relay/packages/integrations. Release artifacts are published via automated CI/CD.",
      },
      { status: 404 },
    )
  }

  // Redirect to the actual download URL
  // The redirect is temporary (302) so browsers re-check for new versions
  return NextResponse.redirect(pkg.url, { status: 302 })
}
