import { NextRequest, NextResponse } from "next/server"

export const dynamic = "force-dynamic"

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

export async function POST(_req: NextRequest) {
  const res = NextResponse.json({ ok: true, isInternal: true })
  res.cookies.set("relay_internal", "1", {
    maxAge:   ONE_YEAR_SECONDS,
    path:     "/",
    sameSite: "lax",
    httpOnly: false, // must be readable by JS for opt-out confirmation
    secure:   process.env.NODE_ENV === "production",
  })
  return res
}

export async function GET(req: NextRequest) {
  const cookies = req.headers.get("cookie") ?? ""
  const isInternal = cookies.includes("relay_internal=1")
  return NextResponse.json({ isInternal })
}

export async function DELETE(_req: NextRequest) {
  const res = NextResponse.json({ ok: true, isInternal: false })
  res.cookies.set("relay_internal", "", { maxAge: 0, path: "/" })
  return res
}
