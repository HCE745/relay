import { NextRequest, NextResponse } from "next/server"

export const dynamic = "force-dynamic"

const ALLOWED_ORIGINS = new Set([
  "https://getrelay.software",
  "https://www.getrelay.software",
  "https://app.getrelay.software",
])

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

function corsHeaders(origin: string | null): HeadersInit {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {}
  return {
    "Access-Control-Allow-Origin":  origin,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Credentials": "true",
    "Vary": "Origin",
  }
}

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin")
  return new NextResponse(null, { status: 204, headers: corsHeaders(origin) })
}

export async function GET(req: NextRequest) {
  const origin = req.headers.get("origin")
  const cookies = req.headers.get("cookie") ?? ""
  const isInternal = cookies.includes("relay_internal=1")
  return NextResponse.json({ isInternal }, { headers: corsHeaders(origin) })
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin")
  const res = NextResponse.json({ ok: true, isInternal: true }, { headers: corsHeaders(origin) })
  // Set for app subdomain
  res.cookies.set("relay_internal", "1", {
    maxAge:   ONE_YEAR_SECONDS,
    path:     "/",
    domain:   ".getrelay.software",  // covers both getrelay.software and app.getrelay.software
    sameSite: "lax",
    httpOnly: false,
    secure:   process.env.NODE_ENV === "production",
  })
  return res
}

export async function DELETE(req: NextRequest) {
  const origin = req.headers.get("origin")
  const res = NextResponse.json({ ok: true, isInternal: false }, { headers: corsHeaders(origin) })
  res.cookies.set("relay_internal", "", {
    maxAge: 0,
    path:   "/",
    domain: ".getrelay.software",
  })
  return res
}
