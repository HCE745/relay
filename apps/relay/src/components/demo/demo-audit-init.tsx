/**
 * Server component that transparently backfills audit events for partially or
 * fully-unseeded demo orgs on dashboard page load. Wrapped in <Suspense> in
 * the layout so it streams without blocking the initial page render.
 *
 * Uses issue.findFirst({ auditEvents: { none: {} } }) to detect partial
 * population — skips the work if every issue already has at least one event.
 *
 * skipDuplicates: true in createMany makes concurrent renders safe; a race
 * between two page loads produces no duplicate events.
 */

import { backfillDemoAuditEvents, backfillDemoInvestigationData } from "@/lib/audit-event-backfill"
import { prisma } from "@/lib/prisma"

interface Props {
  organizationId: string
}

export async function DemoAuditInit({ organizationId }: Props) {
  try {
    // Fast existence check: returns null if every issue already has an audit event
    const unseeded = await prisma.issue.findFirst({
      where: { organizationId, auditEvents: { none: {} } },
      select: { id: true },
    })
    if (unseeded) {
      await backfillDemoAuditEvents(organizationId)
      await backfillDemoInvestigationData(organizationId, { limit: 10 })
    }
  } catch {
    // Non-fatal: never block the page render for missing audit events
  }
  return null
}
