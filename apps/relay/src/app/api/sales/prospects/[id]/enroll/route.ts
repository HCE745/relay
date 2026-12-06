import "server-only"
export const dynamic = "force-dynamic"

import { NextRequest, NextResponse } from "next/server"
import { getSalesSession } from "@/lib/sales-auth"
import { prisma } from "@/lib/prisma"
import { enrollInSequence, getDefaultSequence } from "@/lib/crm-sequences"

/**
 * POST /api/sales/prospects/[id]/enroll
 * Enroll a prospect contact in an outreach sequence directly (no DemoCall required).
 * Body: { contactId, sequenceId?, initialEmailId, mode? }
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const info = await getSalesSession()
  if (!info) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id: prospectId } = await params

  // Reps may only enroll their own prospects
  const prospect = await prisma.prospect.findUnique({
    where: { id: prospectId },
    select: { id: true, companyName: true, assignedToId: true },
  })
  if (!prospect) return NextResponse.json({ error: "Prospect not found" }, { status: 404 })
  if (info.isRep && prospect.assignedToId !== info.salesUserId) {
    return NextResponse.json({ error: "You can only enroll your own prospects" }, { status: 403 })
  }

  const body = await req.json() as {
    contactId:      string
    sequenceId?:    string
    initialEmailId: string
    mode?:          string
  }

  const { contactId, sequenceId, initialEmailId, mode = "review_before_send" } = body
  if (!contactId)      return NextResponse.json({ error: "contactId is required" }, { status: 400 })
  if (!initialEmailId) return NextResponse.json({ error: "initialEmailId is required" }, { status: 400 })

  // Look up the contact's email
  const contact = await prisma.prospectContact.findUnique({
    where: { id: contactId },
    select: { id: true, email: true, prospectId: true },
  })
  if (!contact || contact.prospectId !== prospectId) {
    return NextResponse.json({ error: "Contact not found on this prospect" }, { status: 404 })
  }
  if (!contact.email) {
    return NextResponse.json({ error: "Contact has no email address" }, { status: 400 })
  }

  // Resolve sequence
  let resolvedSequenceId = sequenceId
  if (!resolvedSequenceId) {
    const defaultSeq = await getDefaultSequence()
    if (!defaultSeq) return NextResponse.json({ error: "No active sequence found" }, { status: 404 })
    resolvedSequenceId = defaultSeq.id
  }

  const enrollment = await enrollInSequence({
    prospectId,
    contactEmail:   contact.email,
    sequenceId:     resolvedSequenceId,
    initialEmailId,
    mode,
  })

  if (!enrollment) {
    // null means suppressed or already enrolled
    const suppressed = await prisma.unsubscribeRecord.findUnique({
      where: { email: contact.email.toLowerCase() },
    })
    if (suppressed) {
      return NextResponse.json({ error: "Contact is on the suppression list", reason: suppressed.reason }, { status: 409 })
    }
    return NextResponse.json({ error: "Contact is already enrolled in an active sequence" }, { status: 409 })
  }

  return NextResponse.json({ enrollment }, { status: 201 })
}

/**
 * GET /api/sales/prospects/[id]/enroll
 * List active sequence enrollments for this prospect.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const info = await getSalesSession()
  if (!info) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id: prospectId } = await params

  const prospect = await prisma.prospect.findUnique({
    where: { id: prospectId },
    select: { id: true, assignedToId: true },
  })
  if (!prospect) return NextResponse.json({ error: "Prospect not found" }, { status: 404 })
  if (info.isRep && prospect.assignedToId !== info.salesUserId) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const enrollments = await prisma.crmEmailSequenceEnrollment.findMany({
    where: { prospectId },
    include: {
      sequence: { select: { id: true, name: true } },
      followUps: {
        where:   { status: "pending" },
        orderBy: { scheduledFor: "asc" },
        take:    1,
        select:  { id: true, stepNumber: true, scheduledFor: true },
      },
    },
    orderBy: { enrolledAt: "desc" },
  })

  return NextResponse.json({ enrollments })
}
