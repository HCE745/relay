import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { Header } from "@/components/layout/header"
import { FeatureFlagGate } from "@/components/layout/feature-flag-gate"
import { RiskIntelligenceNav } from "./risk-intelligence-nav"

export const dynamic = "force-dynamic"

export default async function RiskIntelligenceLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession()
  if (!session) redirect("/login")

  const allowedRoles = ["ADMIN", "MANAGER"]
  if (!allowedRoles.includes(session.role)) {
    if (session.role === "SUPERVISOR") {
      return (
        <div>
          <Header title="Risk Intelligence" />
          <div className="max-w-2xl mx-auto px-4 py-12 text-center">
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-8">
              <p className="text-amber-900 font-semibold mb-2">Supervisor access coming soon</p>
              <p className="text-amber-700 text-sm">
                Supervisor-scoped Risk Intelligence access is in development. Your view will be scoped to your
                authorized locations and departments. Contact your manager for current risk findings.
              </p>
            </div>
          </div>
        </div>
      )
    }
    redirect("/dashboard")
  }

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { risk_intelligence_enabled: true },
  })

  if (!org?.risk_intelligence_enabled) {
    return (
      <div>
        <Header title="Risk Intelligence" />
        <FeatureFlagGate
          featureName="Risk Intelligence"
          description="Risk Intelligence continuously analyzes your operational data to surface safety risks, equipment failures, compliance gaps, and performance issues before they escalate. Contact support to enable this feature."
        />
      </div>
    )
  }

  return (
    <div>
      <Header title="Risk Intelligence" />
      <RiskIntelligenceNav />
      <div className="max-w-6xl mx-auto px-4 pb-10">
        {children}
      </div>
    </div>
  )
}
