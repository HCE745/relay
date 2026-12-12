export const dynamic = "force-dynamic"

import { NextRequest, NextResponse } from "next/server"
import { getSalesSession } from "@/lib/sales-auth"
import { prisma } from "@/lib/prisma"

// GET /api/sales/contacts?q=
// Returns ProspectContact records for the calling user, with prospect company name and
// ownership indicators. Used by email-compose autocomplete.
//
// Managers/SA: all contacts (excluding demo prospects)
// Reps: contacts from their assigned companies + contacts directly assigned to them
export async function GET(req: NextRequest) {
  const info = await getSalesSession()
  if (!info) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const q = new URL(req.url).searchParams.get("q")?.trim() ?? ""

  const nameFilter = q
    ? {
        OR: [
          { name:  { contains: q, mode: "insensitive" as const } },
          { email: { contains: q, mode: "insensitive" as const } },
          { prospect: { companyName: { contains: q, mode: "insensitive" as const } } },
        ],
      }
    : {}

  const scopeFilter = info.isManager || info.isSuperAdmin
    ? { prospect: { NOT: { assignedTo: { isDemo: true } } } }
    : {
        OR: [
          // Contacts in companies assigned to this rep
          { prospect: { assignedToId: info.salesUserId } },
          // Contacts directly assigned to this rep (even from shared companies)
          { assignedToId: info.salesUserId },
        ],
      }

  const contacts = await prisma.prospectContact.findMany({
    where: {
      email: { not: null },
      ...scopeFilter,
      ...nameFilter,
    },
    select: {
      id:    true,
      name:  true,
      email: true,
      title: true,
      assignedToId: true,
      assignedTo:   { select: { id: true, name: true } },
      prospect: {
        select: {
          id:          true,
          companyName: true,
          assignedToId: true,
          assignedTo:   { select: { id: true, name: true } },
        },
      },
    },
    orderBy: [
      { prospect: { companyName: "asc" } },
      { name: "asc" },
    ],
    take: 300,
  })

  return NextResponse.json({
    contacts: contacts.map(c => ({
      id:           c.id,
      contactName:  c.name,
      contactEmail: c.email!,
      companyName:  c.prospect.companyName,
      prospectId:   c.prospect.id,
      title:        c.title ?? null,
      // ownership indicators
      assignedToId:   c.assignedToId ?? null,
      assignedToName: c.assignedTo?.name ?? null,
      companyOwnerId:   c.prospect.assignedToId ?? null,
      companyOwnerName: c.prospect.assignedTo?.name ?? null,
    })),
  })
}
