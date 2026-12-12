export const dynamic = "force-dynamic"

import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; contactId: string }> },
) {
  const session = await getSession()
  if (!session?.superAdmin && !session?.salesUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { contactId } = await params
  const body = await req.json() as {
    name?:                string
    title?:               string
    email?:               string
    phone?:               string
    mobile?:              string
    verifiedPhone?:       string
    directEmail?:         string
    emailConfidenceScore?: number
    jobLevel?:            string
    department?:          string
    isPrimaryContact?:    boolean
    isDecisionMaker?:     boolean
    isChampion?:          boolean
    assignedToId?:        string | null
    linkedinUrl?:         string
    notes?:               string
    verify?:              boolean  // if true, set lastVerifiedAt = now
  }

  // Validate assignedToId if provided
  if (body.assignedToId !== undefined && body.assignedToId !== null) {
    const salesUser = await prisma.salesUser.findUnique({
      where: { id: body.assignedToId },
      select: { id: true, isActive: true },
    })
    if (!salesUser?.isActive) {
      return NextResponse.json({ error: "Invalid assignedToId" }, { status: 400 })
    }
  }

  const updated = await prisma.prospectContact.update({
    where: { id: contactId },
    data: {
      ...(body.name                !== undefined ? { name:                body.name }                : {}),
      ...(body.title               !== undefined ? { title:               body.title }               : {}),
      ...(body.email               !== undefined ? { email:               body.email }               : {}),
      ...(body.phone               !== undefined ? { phone:               body.phone || null }       : {}),
      ...(body.mobile              !== undefined ? { mobile:              body.mobile || null }      : {}),
      ...(body.verifiedPhone       !== undefined ? { verifiedPhone:       body.verifiedPhone }       : {}),
      ...(body.directEmail         !== undefined ? { directEmail:         body.directEmail }         : {}),
      ...(body.emailConfidenceScore !== undefined ? { emailConfidenceScore: body.emailConfidenceScore } : {}),
      ...(body.jobLevel            !== undefined ? { jobLevel:            body.jobLevel }            : {}),
      ...(body.department          !== undefined ? { department:          body.department }          : {}),
      ...(typeof body.isPrimaryContact === "boolean" ? { isPrimaryContact: body.isPrimaryContact } : {}),
      ...(typeof body.isDecisionMaker  === "boolean" ? { isDecisionMaker:  body.isDecisionMaker }  : {}),
      ...(typeof body.isChampion       === "boolean" ? { isChampion:       body.isChampion }       : {}),
      ...("assignedToId" in body ? { assignedToId: body.assignedToId ?? null } : {}),
      ...(body.linkedinUrl         !== undefined ? { linkedinUrl:         body.linkedinUrl }        : {}),
      ...(body.notes               !== undefined ? { notes:               body.notes }               : {}),
      ...(body.verify ? { lastVerifiedAt: new Date() } : {}),
    },
    include: { assignedTo: { select: { id: true, name: true } } },
  })

  return NextResponse.json(updated)
}
