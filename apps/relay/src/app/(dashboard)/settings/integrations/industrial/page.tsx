import { redirect } from "next/navigation"
import { Header } from "@/components/layout/header"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { IndustrialDownloadCenter } from "./industrial-client"

export const dynamic = "force-dynamic"

export default async function IndustrialIntegrationsPage() {
  const session = await getSession()
  if (!session) redirect("/login")
  if (session.role !== "ADMIN") redirect("/settings")

  const devices = await prisma.externalDevice.findMany({
    where: { organizationId: session.organizationId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      deviceType: true,
      integrationPackage: true,
      softwareVersion: true,
      manufacturer: true,
      model: true,
      lastHeartbeatAt: true,
      isActive: true,
      createdAt: true,
    },
  })

  return (
    <div>
      <Header title="Industrial & Device Integrations" />
      <div className="p-6">
        <IndustrialDownloadCenter
          devices={devices.map(d => ({
            id: d.id,
            name: d.name,
            deviceType: d.deviceType,
            integrationPackage: d.integrationPackage,
            softwareVersion: d.softwareVersion,
            manufacturer: d.manufacturer,
            model: d.model,
            lastHeartbeatAt: d.lastHeartbeatAt?.toISOString() ?? null,
            isActive: d.isActive,
            createdAt: d.createdAt.toISOString(),
          }))}
        />
      </div>
    </div>
  )
}
