export const dynamic = "force-dynamic"

import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getSession } from "@/lib/session"

// PATCH /api/settings/external-devices/[id] — update name, description, settings
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session)                 return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const { id } = await params

  const device = await prisma.externalDevice.findFirst({
    where: { id, organizationId: session.organizationId },
  })
  if (!device) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const body = await req.json() as {
    name?:                string
    description?:         string
    locationId?:          string | null
    departmentId?:        string | null
    stationId?:           string | null
    permittedCategories?: string[]
    rateLimitPerMinute?:  number
    isActive?:            boolean
  }

  const updated = await prisma.externalDevice.update({
    where: { id },
    data: {
      ...(body.name       !== undefined ? { name:        body.name.trim()       } : {}),
      ...(body.description !== undefined ? { description: body.description?.trim() ?? null } : {}),
      ...(body.locationId  !== undefined ? { locationId:  body.locationId  ?? null } : {}),
      ...(body.departmentId !== undefined ? { departmentId: body.departmentId ?? null } : {}),
      ...(body.stationId   !== undefined ? { stationId:   body.stationId   ?? null } : {}),
      ...(body.permittedCategories !== undefined ? { permittedCategories: body.permittedCategories } : {}),
      ...(body.rateLimitPerMinute  !== undefined ? { rateLimitPerMinute:  body.rateLimitPerMinute  } : {}),
      ...(body.isActive    !== undefined ? { isActive: body.isActive } : {}),
    },
  })

  return NextResponse.json({ ok: true, device: updated })
}

// DELETE /api/settings/external-devices/[id] — revoke and deactivate device
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession()
  if (!session)                 return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (session.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 })

  const { id } = await params

  const device = await prisma.externalDevice.findFirst({
    where: { id, organizationId: session.organizationId },
  })
  if (!device) return NextResponse.json({ error: "Not found" }, { status: 404 })

  await prisma.externalDevice.update({
    where: { id },
    data: { isActive: false, revokedAt: new Date() },
  })

  return NextResponse.json({ ok: true })
}
