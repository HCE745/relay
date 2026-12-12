import { NextRequest, NextResponse } from "next/server"
import { getSalesSession } from "@/lib/sales-auth"
import { prisma } from "@/lib/prisma"

// Shared ownership check: can this sales user act on this email?
async function canActOnEmail(info: Awaited<ReturnType<typeof getSalesSession>>, emailId: string) {
  if (!info) return null
  const email = await prisma.crmEmail.findUnique({ where: { id: emailId } })
  if (!email) return null
  if (info.isSuperAdmin || info.isManager) return email
  // Reps can only act on emails in their own threads
  const isMyThread = await prisma.crmEmail.findFirst({
    where: {
      sentBySalesUserId: info.salesUserId,
      ...(email.threadId ? { threadId: email.threadId } : { contactEmail: email.contactEmail ?? undefined }),
    },
    select: { id: true },
  })
  return isMyThread ? email : null
}

// PATCH /api/sales/emails/[id]
// Supported actions: set_sentiment, mark_read, set_followup, mark_followup_done
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const info = await getSalesSession()
  if (!info) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const body   = await req.json() as {
    action:       string
    sentiment?:   string
    followUpDate?: string | null
  }

  if (body.action === "set_sentiment") {
    const valid = ["positive", "neutral", "negative", null]
    if (!valid.includes(body.sentiment ?? null)) {
      return NextResponse.json({ error: "Invalid sentiment value" }, { status: 400 })
    }
    const email = await canActOnEmail(info, id)
    if (!email) return NextResponse.json({ error: "Not found or Forbidden" }, { status: 404 })
    if (email.direction !== "received") {
      return NextResponse.json({ error: "Sentiment only applies to received emails" }, { status: 400 })
    }
    const updated = await prisma.crmEmail.update({
      where: { id },
      data:  { sentiment: body.sentiment ?? null },
    })
    return NextResponse.json({ sentiment: updated.sentiment })
  }

  if (body.action === "mark_read") {
    const email = await canActOnEmail(info, id)
    if (!email) return NextResponse.json({ error: "Not found or Forbidden" }, { status: 404 })
    await prisma.crmEmail.update({ where: { id }, data: { isRead: true } })
    return NextResponse.json({ ok: true })
  }

  if (body.action === "set_followup") {
    const email = await canActOnEmail(info, id)
    if (!email) return NextResponse.json({ error: "Not found or Forbidden" }, { status: 404 })
    const followUpDate = body.followUpDate ? new Date(body.followUpDate) : null
    await prisma.crmEmail.update({ where: { id }, data: { followUpDate, followUpDoneAt: null } })
    return NextResponse.json({ ok: true })
  }

  if (body.action === "mark_followup_done") {
    const email = await canActOnEmail(info, id)
    if (!email) return NextResponse.json({ error: "Not found or Forbidden" }, { status: 404 })
    await prisma.crmEmail.update({ where: { id }, data: { followUpDoneAt: new Date() } })
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 })
}
