import { redirect, notFound } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { cn } from "@/lib/utils"
import { Clock, CheckCircle2, Truck, Wrench, ThumbsUp, AlertTriangle } from "lucide-react"
import { Header } from "@/components/layout/header"
import { AssistanceDetailClient } from "@/components/assistance/assistance-detail-client"

export const dynamic = "force-dynamic"

export default async function AssistanceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) redirect("/login")

  const { id } = await params

  const request = await prisma.assistanceRequest.findFirst({
    where: { id, orgId: session.organizationId },
    include: {
      requestedBy: { select: { id: true, name: true } },
      responder:   { select: { id: true, name: true } },
      location:    { select: { id: true, name: true } },
      department:  { select: { id: true, name: true } },
      asset:       { select: { id: true, name: true } },
    },
  })

  if (!request) notFound()

  const isManager   = ["ADMIN", "MANAGER", "SUPERVISOR"].includes(session.role)
  const isRequestor = request.requestedById === session.userId

  if (!isManager && !isRequestor) redirect("/assistance")

  return (
    <div>
      <Header title="Assistance Request" />
      <div className="max-w-2xl mx-auto px-4 py-6">
        <AssistanceDetailClient
          request={JSON.parse(JSON.stringify(request))}
          userId={session.userId}
          isManager={isManager}
          isRequestor={isRequestor}
        />
      </div>
    </div>
  )
}
