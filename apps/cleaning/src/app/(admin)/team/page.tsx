import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { canManageTeam, assignableRoles } from "@/lib/rbac"
import { orgHasCapability } from "@/lib/page-guards"
import { listUsers } from "@/lib/data/users"
import { countUserHeldItems } from "@/lib/data/custody"
import { PageHeader, UpgradeNotice } from "@/components/ui/placeholder"
import { EmptyState } from "@/components/ui/controls"
import { UsersIcon } from "@/components/ui/icons"
import { NewUserButton } from "@/components/team/team-dialogs"
import { TeamWorkspace } from "@/components/team/team-workspace"

export const dynamic = "force-dynamic"
const CAP = "workforce.employees"

export default async function TeamPage() {
  const session = await getSession()
  if (!session) redirect("/login")
  if (!canManageTeam(session.role)) redirect("/dashboard")
  if (!(await orgHasCapability(session.organizationId, CAP))) {
    return (
      <div>
        <PageHeader title="Team" />
        <UpgradeNotice capability={CAP} />
      </div>
    )
  }

  const users = await listUsers(session.organizationId)
  const roles = assignableRoles(session.role)
  // Custody held-counts, so offboarding sees who still holds keys/assets (Phase 36).
  const showHolds = await orgHasCapability(session.organizationId, "operations.accessControl")
  const heldCounts = showHolds
    ? Object.fromEntries(await Promise.all(users.map(async (u) => [u.id, await countUserHeldItems(session.organizationId, u.id)] as const)))
    : {}

  return (
    <div>
      <PageHeader title="Team" subtitle="Employees & user accounts" icon={<UsersIcon />} action={<NewUserButton roles={roles} />} />

      {users.length === 0 ? (
        <EmptyState
          icon={<UsersIcon />}
          title="No employees yet"
          description="Add your cleaners, supervisors and managers here to give them app access and let you assign them to jobs."
          action={<NewUserButton roles={roles} />}
        />
      ) : (
        <TeamWorkspace
          users={users.map((u) => ({
            id: u.id,
            name: u.name,
            email: u.email,
            phone: u.phone,
            role: u.role,
            isActive: u.isActive,
            employeeCode: u.employeeProfile?.employeeCode ?? null,
            payType: u.employeeProfile?.payType ?? null,
            payRate: u.employeeProfile?.payRate != null ? String(u.employeeProfile.payRate) : null,
            held: heldCounts[u.id] ?? 0,
          }))}
          roles={roles}
          showHolds={showHolds}
          sessionUserId={session.userId}
        />
      )}
    </div>
  )
}
