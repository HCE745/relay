import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { generateAuditReportPdf } from "@/lib/audit-report-pdf"

export const dynamic = "force-dynamic"

const AUTHORIZED_INTERNAL_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR"]

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const session = await getSession()
  if (!session) return new NextResponse("Unauthorized", { status: 401 })

  const { id } = await params
  const includePhotos = req.nextUrl.searchParams.get("includePhotos") === "true"

  // Internal notes visible to managers and above, not employees
  const canSeeInternal = AUTHORIZED_INTERNAL_ROLES.includes(session.role)

  const issue = await prisma.issue.findFirst({
    where: { id, organizationId: session.organizationId },
    include: {
      reportedBy: { select: { id: true, name: true, email: true } },
      assignedTo: { select: { id: true, name: true, email: true } },
      location: true,
      department: true,
      asset: true,
      vendor: true,
      sop: { select: { id: true, title: true } },
      comments: {
        where: canSeeInternal ? {} : { isInternal: false },
        include: { author: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      },
      history: { orderBy: { createdAt: "asc" } },
      escalations: { orderBy: { createdAt: "asc" } },
      auditEvents: { orderBy: { createdAt: "asc" } },
      attachments: { orderBy: { createdAt: "asc" } },
      assignments: {
        orderBy: { createdAt: "asc" },
        include: {
          assignee:   { select: { name: true } },
          assignedBy: { select: { name: true } },
          subtasks:   { orderBy: { sortOrder: "asc" }, select: { title: true, completedAt: true } },
        },
      },
      conversation: {
        include: {
          messages: {
            where:   { isDeleted: false },
            include: { sender: { select: { name: true, role: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  })

  if (!issue) return new NextResponse("Not Found", { status: 404 })

  // Detect anonymous submission: first audit event actorType === "ANONYMOUS"
  const isAnonymousSubmission = issue.auditEvents.some(
    e => e.eventType === "CREATED" && e.actorType === "ANONYMOUS",
  )

  // Look up verifier name if set
  let verifierName: string | null = null
  if (issue.verifiedById) {
    const verifier = await prisma.user.findUnique({
      where: { id: issue.verifiedById },
      select: { name: true },
    })
    verifierName = verifier?.name ?? null
  }

  const [org, imageDataMap] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: session.organizationId },
      select: { name: true, isDemo: true },
    }),
    // Fetch image bytes for photo appendix when requested
    includePhotos
      ? fetchImageAttachments(issue.attachments)
      : Promise.resolve(new Map<string, Buffer>()),
  ])

  const chatMessages = issue.conversation?.messages ?? []

  const pdfBytes = await generateAuditReportPdf(
    { ...issue, verifierName, isAnonymousSubmission, chatMessages },
    org?.name ?? "",
    { isDemo: org?.isDemo ?? false, includePhotos, imageDataMap },
  )
  const filename = `incident-report-${issue.id}.pdf`

  return new NextResponse(Buffer.from(pdfBytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  })
}

async function fetchImageAttachments(
  attachments: { id: string; url: string; mimeType: string }[],
): Promise<Map<string, Buffer>> {
  const imageMap = new Map<string, Buffer>()
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN

  const imageAttachments = attachments.filter(a =>
    a.mimeType === "image/jpeg" || a.mimeType === "image/jpg" || a.mimeType === "image/png",
  )

  await Promise.all(
    imageAttachments.map(async (att) => {
      try {
        const headers: Record<string, string> = {}
        if (blobToken && att.url.includes("blob.vercel-storage.com")) {
          headers["Authorization"] = `Bearer ${blobToken}`
        }
        const res = await fetch(att.url, { headers })
        if (!res.ok) return
        const buf = Buffer.from(await res.arrayBuffer())
        imageMap.set(att.id, buf)
      } catch {
        // Skip inaccessible images gracefully
      }
    }),
  )

  return imageMap
}
