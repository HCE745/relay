/**
 * Server component that transparently backfills audit events for demo orgs on
 * dashboard page load. Runs only when the org has zero audit events —  the
 * count query is O(1) on the index so the happy-path cost is negligible.
 *
 * This is a belt-and-suspenders complement to the instrumentation.ts startup
 * seed: it covers demo sessions created before the most recent deployment
 * and any edge case where the startup seed did not run.
 */

import { backfillDemoAuditEvents, backfillDemoInvestigationData } from "@/lib/audit-event-backfill"
import { prisma } from "@/lib/prisma"

interface Props {
  organizationId: string
}

export async function DemoAuditInit({ organizationId }: Props) {
  try {
    const hasEvents = await prisma.issueAuditEvent.count({
      where: { organizationId },
      take:  1,
    })
    if (hasEvents === 0) {
      await backfillDemoAuditEvents(organizationId)
      await backfillDemoInvestigationData(organizationId, { limit: 10 })
    }
  } catch {
    // Non-fatal: never block the page render for missing audit events
  }
  return null
}
