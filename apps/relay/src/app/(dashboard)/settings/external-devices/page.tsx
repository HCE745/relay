import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { Header } from "@/components/layout/header"
import { ExternalDevicesClient } from "./external-devices-client"

export const dynamic = "force-dynamic"

export default async function ExternalDevicesPage() {
  const session = await getSession()
  if (!session) redirect("/login")
  if (session.role !== "ADMIN") redirect("/settings")

  return (
    <div>
      <Header title="External Devices" />
      <ExternalDevicesClient />
    </div>
  )
}
