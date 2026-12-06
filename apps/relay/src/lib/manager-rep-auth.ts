import { getSalesSession, SalesSessionInfo } from "@/lib/sales-auth"
import { prisma } from "@/lib/prisma"

export interface ManagerRepViewInfo {
  session: SalesSessionInfo
  viewingRep: { id: string; name: string; email: string; role: string }
  isReadOnly: boolean
  isSelfView: boolean
}

/**
 * Authorize a manager's access to a specific rep's workspace.
 *
 * Rules:
 * - Caller must be admin_sales or super_admin.
 * - If repId === session.salesUserId, this is a self-view (manager viewing their own work);
 *   isReadOnly is false so they can take actions on their own prospects.
 * - Otherwise, target rep must have role "sales_rep" and be active.
 * - admin_sales may only view reps where rep.managerId === session.salesUserId.
 * - super_admin may view any rep.
 *
 * Returns null for any unauthorized or not-found case (treat as 403/404).
 */
export async function getManagerRepView(repId: string): Promise<ManagerRepViewInfo | null> {
  const session = await getSalesSession()
  if (!session) return null
  if (!session.isManager) return null

  // Self-view: manager accessing their own workspace directly (no impersonation needed).
  // isSuperAdmin users use salesUserId "sa" so they don't have a real rep record.
  if (!session.isSuperAdmin && repId === session.salesUserId) {
    const self = await prisma.salesUser.findUnique({
      where: { id: repId },
      select: { id: true, name: true, email: true, role: true, isActive: true },
    })
    if (!self || !self.isActive) return null
    return {
      session,
      viewingRep: { id: self.id, name: self.name, email: self.email, role: self.role },
      isReadOnly: false,
      isSelfView: true,
    }
  }

  const rep = await prisma.salesUser.findUnique({
    where: { id: repId },
    select: { id: true, name: true, email: true, role: true, isActive: true, managerId: true },
  })
  if (!rep || !rep.isActive) return null
  if (rep.role !== "sales_rep") return null

  // Managers may only view their assigned reps; super-admin is unrestricted.
  if (!session.isSuperAdmin) {
    if (rep.managerId !== session.salesUserId) return null
  }

  return {
    session,
    viewingRep: { id: rep.id, name: rep.name, email: rep.email, role: rep.role },
    isReadOnly: true,
    isSelfView: false,
  }
}
