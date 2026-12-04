import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { generateAuditReportPdf } from "@/lib/audit-report-pdf"

export const dynamic = "force-dynamic"

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const session = await getSession()
  if (!session) return new NextResponse("Unauthorized", { status: 401 })

  const { id } = await params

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
        where: { isInternal: false },
        include: { author: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      },
      history: { orderBy: { createdAt: "asc" } },
      escalations: { orderBy: { createdAt: "asc" } },
      auditEvents: { orderBy: { createdAt: "asc" } },
      attachments: { orderBy: { createdAt: "asc" } },
    },
  })

  if (!issue) return new NextResponse("Not Found", { status: 404 })

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { name: true, isDemo: true },
  })

  const pdfBytes = await generateAuditReportPdf(issue, org?.name ?? "", { isDemo: org?.isDemo ?? false })
  const filename = `incident-report-${issue.id}.pdf`

  return new NextResponse(Buffer.from(pdfBytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  })
}
