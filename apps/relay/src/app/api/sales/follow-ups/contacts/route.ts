export const dynamic = "force-dynamic"

import { NextResponse } from "next/server"
import { getSalesSession } from "@/lib/sales-auth"
import { prisma } from "@/lib/prisma"

// GET /api/sales/follow-ups/contacts
// Returns open CRM tasks that are linked to contacts assigned to the calling rep.
// Managers/SA see all contact-linked open tasks.
export async function GET() {
  const info = await getSalesSession()
  if (!info) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const isManager = info.isManager || info.isSuperAdmin

  const tasks = await prisma.crmTask.findMany({
    where: {
      completedAt: null,
      contactId:   { not: null },
      contact: isManager
        ? undefined
        : { assignedToId: info.salesUserId },
    },
    include: {
      contact:    { select: { id: true, name: true, email: true, assignedToId: true, assignedTo: { select: { id: true, name: true } } } },
      prospect:   { select: { id: true, companyName: true, assignedToId: true } },
      assignedTo: { select: { id: true, name: true } },
    },
    orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
  })

  return NextResponse.json({ tasks })
}
