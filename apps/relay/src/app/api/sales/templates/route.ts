export const dynamic = "force-dynamic"

import { NextRequest, NextResponse } from "next/server"
import { getSalesSession } from "@/lib/sales-auth"
import { prisma } from "@/lib/prisma"

export async function GET() {
  const info = await getSalesSession()
  if (!info) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const templates = await prisma.crmEmailTemplate.findMany({
    orderBy: [{ isSystem: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      subject: true,
      body: true,
      isSystem: true,
      createdByRepId: true,
      createdAt: true,
      updatedAt: true,
    },
  })

  const repId = info.isRep ? info.salesUserId : null

  return NextResponse.json({
    templates: templates.map(t => ({
      ...t,
      ownedByCurrentUser: repId !== null && t.createdByRepId === repId,
    })),
    isManager: info.isManager || info.isSuperAdmin,
    isRep: info.isRep,
    currentRepId: repId,
  })
}

export async function POST(req: NextRequest) {
  const info = await getSalesSession()
  if (!info) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { name, subject, body } = await req.json() as { name: string; subject: string; body: string }
  if (!name?.trim() || !subject?.trim() || !body?.trim()) {
    return NextResponse.json({ error: "name, subject, and body are required" }, { status: 400 })
  }

  const template = await prisma.crmEmailTemplate.create({
    data: {
      name: name.trim(),
      subject: subject.trim(),
      body: body.trim(),
      isSystem: false,
      // Rep-created templates are owned by the rep; manager/SA templates have no rep owner
      ...(info.isRep ? { createdByRepId: info.salesUserId } : {}),
    },
  })
  return NextResponse.json({ template }, { status: 201 })
}
