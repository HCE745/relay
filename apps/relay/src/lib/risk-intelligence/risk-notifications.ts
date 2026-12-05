// Risk Intelligence notification helpers.
// Reuses the existing Notification model and sendPushNotification infrastructure.
// All notifications are deduplicated: same type + same subject within 24 h is skipped.

import { prisma } from "@/lib/prisma"
import { sendPushNotification } from "@/lib/push-notifications"

const DEDUP_WINDOW_MS = 24 * 60 * 60 * 1000 // 24 hours

// ── Types ─────────────────────────────────────────────────────────────────────

type RiskNotificationType =
  | "RISK_CRITICAL_FINDING"
  | "RISK_ACTION_AWAITING_AUTH"
  | "RISK_ACTION_ASSIGNED"
  | "RISK_ACTION_OVERDUE"
  | "RISK_EFFECTIVENESS_REVIEW_DUE"
  | "RISK_RECURRENCE_DETECTED"

interface NotifyRecipient {
  id: string
  name: string
}

interface NotifyPayload {
  organizationId: string
  type: RiskNotificationType
  subjectId: string    // finding or action id — used for dedup
  title: string
  message: string
  recipients: NotifyRecipient[]
  url?: string
}

// ── Core dispatch ─────────────────────────────────────────────────────────────

async function dispatch(payload: NotifyPayload) {
  const cutoff = new Date(Date.now() - DEDUP_WINDOW_MS)

  // Check for recent duplicate notifications per recipient
  const recentByUser = await prisma.notification.findMany({
    where: {
      organizationId: payload.organizationId,
      type:           payload.type,
      // Store the subject id in the issueId field for dedup (nullable Text)
      issueId:        payload.subjectId,
      createdAt:      { gte: cutoff },
      userId:         { in: payload.recipients.map(r => r.id) },
    },
    select: { userId: true },
  })

  const alreadyNotified = new Set(recentByUser.map(n => n.userId))
  const needsNotification = payload.recipients.filter(r => !alreadyNotified.has(r.id))
  if (!needsNotification.length) return

  await prisma.notification.createMany({
    data: needsNotification.map(r => ({
      userId:         r.id,
      organizationId: payload.organizationId,
      issueId:        payload.subjectId,
      type:           payload.type,
      title:          payload.title,
      message:        payload.message,
    })),
    skipDuplicates: true,
  })

  if (payload.url) {
    for (const r of needsNotification) {
      void sendPushNotification(r.id, payload.title, payload.message, { url: payload.url })
        .catch(() => {}) // push is best-effort
    }
  }
}

// ── Load managers and admins for an org ───────────────────────────────────────

async function loadManagersAndAdmins(organizationId: string): Promise<NotifyRecipient[]> {
  return prisma.user.findMany({
    where: {
      organizationId,
      isActive: true,
      role: { in: ["ADMIN", "MANAGER"] },
    },
    select: { id: true, name: true },
  })
}

// ── Public notification helpers ───────────────────────────────────────────────

export async function notifyCriticalFinding(
  organizationId: string,
  findingId: string,
  findingTitle: string,
) {
  const recipients = await loadManagersAndAdmins(organizationId)
  if (!recipients.length) return

  await dispatch({
    organizationId,
    type:       "RISK_CRITICAL_FINDING",
    subjectId:  findingId,
    title:      "Critical Risk Finding Detected",
    message:    `A new critical risk finding requires immediate attention: "${findingTitle}"`,
    recipients,
    url:        `/risk-intelligence/register/${findingId}`,
  })
}

export async function notifyActionAwaitingAuth(
  organizationId: string,
  actionId: string,
  actionTitle: string,
) {
  const recipients = await loadManagersAndAdmins(organizationId)
  if (!recipients.length) return

  await dispatch({
    organizationId,
    type:       "RISK_ACTION_AWAITING_AUTH",
    subjectId:  actionId,
    title:      "Risk Action Awaiting Authorization",
    message:    `A preventative action requires your authorization: "${actionTitle}"`,
    recipients,
    url:        `/risk-intelligence/actions`,
  })
}

export async function notifyActionAssigned(
  organizationId: string,
  actionId: string,
  actionTitle: string,
  assigneeId: string,
) {
  const assignee = await prisma.user.findFirst({
    where: { id: assigneeId, organizationId, isActive: true },
    select: { id: true, name: true },
  })
  if (!assignee) return

  await dispatch({
    organizationId,
    type:       "RISK_ACTION_ASSIGNED",
    subjectId:  actionId,
    title:      "Risk Action Assigned to You",
    message:    `You have been assigned a risk preventative action: "${actionTitle}"`,
    recipients: [assignee],
    url:        `/risk-intelligence/actions`,
  })
}

export async function notifyOverdueActions(organizationId: string) {
  const overdueActions = await prisma.riskPreventiveAction.findMany({
    where: {
      organizationId,
      status:  { in: ["APPROVED", "IN_PROGRESS"] },
      dueDate: { lt: new Date() },
    },
    select: { id: true, title: true, assigneeUserId: true },
  })
  if (!overdueActions.length) return

  const managers = await loadManagersAndAdmins(organizationId)

  for (const action of overdueActions) {
    // Notify managers
    await dispatch({
      organizationId,
      type:       "RISK_ACTION_OVERDUE",
      subjectId:  action.id,
      title:      "Risk Action Overdue",
      message:    `A risk preventative action is overdue: "${action.title}"`,
      recipients: managers,
      url:        `/risk-intelligence/actions`,
    })

    // Notify assignee if set
    if (action.assigneeUserId) {
      const assignee = await prisma.user.findFirst({
        where:  { id: action.assigneeUserId, organizationId, isActive: true },
        select: { id: true, name: true },
      })
      if (assignee) {
        await dispatch({
          organizationId,
          type:       "RISK_ACTION_OVERDUE",
          subjectId:  action.id,
          title:      "Your Risk Action Is Overdue",
          message:    `A risk action assigned to you is overdue: "${action.title}"`,
          recipients: [assignee],
          url:        `/risk-intelligence/actions`,
        })
      }
    }
  }
}

export async function notifyEffectivenessReviewsDue(organizationId: string) {
  const dueRecords = await prisma.riskEffectivenessRecord.findMany({
    where: {
      organizationId,
      monitoringStatus:    "UNDER_MONITORING",
      monitoringPeriodEndsAt: { lt: new Date() },
    },
    select: { id: true, actionId: true, action: { select: { title: true } } },
  })
  if (!dueRecords.length) return

  const managers = await loadManagersAndAdmins(organizationId)

  for (const record of dueRecords) {
    await dispatch({
      organizationId,
      type:       "RISK_EFFECTIVENESS_REVIEW_DUE",
      subjectId:  record.id,
      title:      "Risk Effectiveness Review Due",
      message:    `Monitoring period has ended for: "${record.action?.title ?? "a risk action"}". Please verify results.`,
      recipients: managers,
      url:        `/risk-intelligence/actions`,
    })
  }
}

export async function notifyRecurrenceDetected(
  organizationId: string,
  findingId: string,
  findingTitle: string,
) {
  const recipients = await loadManagersAndAdmins(organizationId)
  if (!recipients.length) return

  await dispatch({
    organizationId,
    type:       "RISK_RECURRENCE_DETECTED",
    subjectId:  findingId,
    title:      "Risk Recurrence Detected",
    message:    `A previously addressed risk condition has recurred: "${findingTitle}"`,
    recipients,
    url:        `/risk-intelligence/register/${findingId}`,
  })
}
