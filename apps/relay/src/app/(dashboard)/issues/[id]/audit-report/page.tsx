import { redirect, notFound } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { format } from "date-fns"
import { computeResponseMetrics, auditEventLabel } from "@/lib/issue-audit"
import { ISSUE_STATUS, ISSUE_PRIORITY, ISSUE_CATEGORY } from "@/lib/constants"
import { AuditReportControls } from "./controls"

export const dynamic = "force-dynamic"

const AUTHORIZED_INTERNAL_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR"]

/** Format a Date as "MMM d, yyyy h:mm aa UTC". */
function fmtTs(d: Date | string | null | undefined): string {
  if (!d) return "—"
  return format(new Date(d), "PPp") + " UTC"
}

/** Compute cumulative open duration in ms, correctly accounting for reopened periods. */
function computeAdjustedOpenDurationMs(
  createdAt: Date,
  resolvedAt: Date | null,
  auditEvents: { eventType: string; createdAt: Date }[],
): number {
  const relevant = [...auditEvents]
    .filter(e => e.eventType === "RESOLVED" || e.eventType === "REOPENED")
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())

  if (relevant.length === 0) {
    return (resolvedAt ?? new Date()).getTime() - createdAt.getTime()
  }

  let total = 0
  let openSince = createdAt.getTime()
  let closed = false

  for (const e of relevant) {
    const ts = new Date(e.createdAt).getTime()
    if (e.eventType === "RESOLVED" && !closed) {
      total += ts - openSince
      closed = true
    } else if (e.eventType === "REOPENED" && closed) {
      openSince = ts
      closed = false
    }
  }
  if (!closed) total += (resolvedAt ?? new Date()).getTime() - openSince
  return total
}

function fmtDurationMs(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60)    return `${s}s`
  if (s < 3600)  return `${Math.floor(s / 60)}m ${s % 60}s`
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`
}

export default async function AuditReportPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) redirect("/login")
  const { id } = await params

  const canSeeInternal = AUTHORIZED_INTERNAL_ROLES.includes(session.role)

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
        where: canSeeInternal ? {} : { isInternal: false },
        include: { author: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      },
      history: { orderBy: { createdAt: "asc" } },
      escalations: { orderBy: { createdAt: "asc" } },
      auditEvents: { orderBy: { createdAt: "asc" } },
      attachments: { orderBy: { createdAt: "asc" } },
      assignments: {
        orderBy: { createdAt: "asc" },
        include: {
          assignee:   { select: { name: true } },
          assignedBy: { select: { name: true } },
          subtasks:   { orderBy: { sortOrder: "asc" }, select: { title: true, completedAt: true } },
        },
      },
      conversation: {
        include: {
          messages: {
            where:   { isDeleted: false },
            include: { sender: { select: { name: true, role: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  })

  if (!issue) notFound()

  // Detect anonymous submission: first audit event actorType === "ANONYMOUS"
  const isAnonymousSubmission = issue.auditEvents.some(
    e => e.eventType === "CREATED" && e.actorType === "ANONYMOUS",
  )

  const [org, verifier] = await Promise.all([
    prisma.organization.findUnique({ where: { id: session.organizationId }, select: { name: true } }),
    issue.verifiedById
      ? prisma.user.findUnique({ where: { id: issue.verifiedById }, select: { name: true } })
      : Promise.resolve(null),
  ])

  const firstAssignedEvent = issue.auditEvents.find(e => e.eventType === "ASSIGNED" || e.eventType === "ROUTED")
  const assignedAt = firstAssignedEvent ? new Date(firstAssignedEvent.createdAt) : null

  const acknowledgedAt =
    issue.acknowledgedAt ??
    (issue.auditEvents.find(e => e.eventType === "ACKNOWLEDGED")?.createdAt
      ? new Date(issue.auditEvents.find(e => e.eventType === "ACKNOWLEDGED")!.createdAt)
      : null)

  const reopeningCount = issue.auditEvents.filter(e => e.eventType === "REOPENED").length
  const wasReopened = reopeningCount > 0

  const resolvedEvents = issue.auditEvents.filter(e => e.eventType === "RESOLVED")
  const finalResolutionEvent = resolvedEvents.length > 0 ? resolvedEvents[resolvedEvents.length - 1] : null
  const finalResolvedAt = finalResolutionEvent
    ? new Date(finalResolutionEvent.createdAt)
    : issue.resolvedAt

  const adjustedOpenMs = computeAdjustedOpenDurationMs(
    new Date(issue.createdAt),
    finalResolvedAt,
    issue.auditEvents.map(e => ({ eventType: e.eventType, createdAt: new Date(e.createdAt) })),
  )

  const metrics = computeResponseMetrics({
    createdAt: issue.createdAt,
    acknowledgedAt,
    assignedAt,
    escalatedAt: issue.lastEscalatedAt,
    resolvedAt: finalResolvedAt,
    verifiedAt: issue.verifiedAt,
    escalationCount: issue.escalationLevel,
    ownershipChanges: 0,
    overdueActions: 0,
  })

  type TimelineRow = { ts: Date; label: string; description: string; prev?: string | null; next?: string | null; actor?: string | null; actorType?: string }
  const timeline: TimelineRow[] = issue.auditEvents.length > 0
    ? issue.auditEvents.map(e => ({
        ts: new Date(e.createdAt),
        label: auditEventLabel(e.eventType),
        description: e.description,
        prev: e.previousValue,
        next: e.newValue,
        actor: e.actorName,
        actorType: e.actorType,
      }))
    : issue.history.map(h => ({
        ts: new Date(h.createdAt),
        label: h.field.replace(/([A-Z])/g, " $1"),
        description: `${h.oldValue ?? "—"} → ${h.newValue ?? "—"}`,
      }))

  const hasInvestigation = !!(
    issue.circumstancesDescription ||
    issue.contributingFactors ||
    issue.suspectedRootCause ||
    issue.containmentActions ||
    issue.preventativeActions ||
    issue.verificationNote
  )

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Incident Report — {issue.title}</title>
        <style>{`
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111; font-size: 13px; line-height: 1.5; margin: 0; padding: 32px; max-width: 860px; margin: auto; }
          h1 { font-size: 20px; font-weight: 700; margin: 0 0 4px; }
          h2 { font-size: 14px; font-weight: 600; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; margin: 24px 0 12px; }
          h3 { font-size: 12px; font-weight: 600; margin: 0 0 4px; color: #374151; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th { text-align: left; padding: 6px 10px; background: #f9fafb; border: 1px solid #e5e7eb; font-weight: 600; color: #374151; }
          td { padding: 6px 10px; border: 1px solid #e5e7eb; vertical-align: top; }
          .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 16px 0; }
          .label { font-size: 11px; color: #6b7280; }
          .value { font-weight: 500; }
          .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; }
          .badge-open { background: #eff6ff; color: #1d4ed8; }
          .badge-resolved { background: #f0fdf4; color: #15803d; }
          .badge-escalated { background: #fef2f2; color: #b91c1c; }
          .badge-high { background: #fef2f2; color: #dc2626; }
          .badge-critical { background: #fef2f2; color: #991b1b; }
          .badge-medium { background: #fffbeb; color: #d97706; }
          .badge-low { background: #f0fdf4; color: #16a34a; }
          .metric-row { display: flex; gap: 24px; flex-wrap: wrap; margin: 12px 0; }
          .metric { min-width: 110px; }
          .metric .metric-val { font-size: 18px; font-weight: 700; }
          .metric .metric-label { font-size: 11px; color: #6b7280; }
          .timeline-item { padding: 6px 0 6px 16px; border-left: 2px solid #e5e7eb; margin-bottom: 2px; }
          .tl-label { font-weight: 600; font-size: 12px; }
          .tl-desc { font-size: 12px; color: #374151; }
          .tl-change { font-size: 11px; color: #6b7280; font-family: monospace; }
          .tl-meta { font-size: 11px; color: #9ca3af; }
          .field-block { margin-bottom: 14px; }
          .header-bar { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
          .print-btn { background: #2563eb; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; font-size: 13px; }
          .internal-note { background: #fefce8; border-left: 3px solid #ca8a04; }
          .work-order { border: 1px solid #e5e7eb; border-radius: 6px; padding: 10px 12px; margin-bottom: 10px; }
          .work-order-header { font-weight: 600; font-size: 13px; }
          .work-order-meta { font-size: 11px; color: #6b7280; margin-top: 2px; }
          .subtask-list { margin: 6px 0 0 12px; font-size: 12px; }
          .subtask-done { color: #15803d; }
          .subtask-todo { color: #6b7280; }
          footer { margin-top: 40px; padding-top: 12px; border-top: 1px solid #e5e7eb; font-size: 11px; color: #9ca3af; }
        `}</style>
      </head>
      <body>
        <div className="no-print" style={{ marginBottom: 24, display: "flex", justifyContent: "flex-end" }}>
          <AuditReportControls issueId={issue.id} hasAttachments={issue.attachments.length > 0} />
        </div>

        {/* Header */}
        <div className="header-bar">
          <div>
            <div style={{ fontSize: 11, color: "#6b7280", marginBottom: 2 }}>
              {org?.name} · Incident Report
            </div>
            <h1>{issue.title}</h1>
            <div style={{ marginTop: 6, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <span className={`badge badge-${issue.status.toLowerCase()}`}>
                {ISSUE_STATUS[issue.status as keyof typeof ISSUE_STATUS] ?? issue.status}
              </span>
              <span className={`badge badge-${issue.priority.toLowerCase()}`}>
                {ISSUE_PRIORITY[issue.priority as keyof typeof ISSUE_PRIORITY] ?? issue.priority}
              </span>
              {issue.isEscalated && <span className="badge badge-escalated">Escalated L{issue.escalationLevel}</span>}
            </div>
          </div>
          <div style={{ textAlign: "right", fontSize: 11, color: "#6b7280" }}>
            <div>Report generated: {fmtTs(new Date())}</div>
            <div>Incident ID: {issue.id}</div>
          </div>
        </div>

        {/* Meta */}
        <h2>Incident Details</h2>
        <div className="meta-grid">
          <div className="meta-cell"><div className="label">Category</div><div className="value">{ISSUE_CATEGORY[issue.category as keyof typeof ISSUE_CATEGORY] ?? issue.category}</div></div>
          <div className="meta-cell"><div className="label">Reported by</div><div className="value">{isAnonymousSubmission ? "(anonymous)" : issue.reportedBy.name}</div></div>
          <div className="meta-cell"><div className="label">Submitted</div><div className="value">{fmtTs(issue.createdAt)}</div></div>
          <div className="meta-cell"><div className="label">Assigned to</div><div className="value">{issue.assignedTo?.name ?? "Unassigned"}</div></div>
          {issue.location && <div className="meta-cell"><div className="label">Location</div><div className="value">{issue.location.name}</div></div>}
          {issue.department && <div className="meta-cell"><div className="label">Department</div><div className="value">{issue.department.name}</div></div>}
          {issue.asset && <div className="meta-cell"><div className="label">Asset</div><div className="value">{issue.asset.name}</div></div>}
          {issue.vendor && <div className="meta-cell"><div className="label">Vendor</div><div className="value">{issue.vendor.name}</div></div>}
          {issue.sop && <div className="meta-cell"><div className="label">SOP Reference</div><div className="value">{issue.sop.title}</div></div>}
          {issue.resolvedAt && <div className="meta-cell"><div className="label">{wasReopened ? "Initial Resolution" : "Resolved"}</div><div className="value">{fmtTs(issue.resolvedAt)}</div></div>}
          {wasReopened && finalResolvedAt && <div className="meta-cell"><div className="label">Final Resolution</div><div className="value">{fmtTs(finalResolvedAt)}</div></div>}
          {issue.verifiedAt && <div className="meta-cell"><div className="label">Verified</div><div className="value">{fmtTs(issue.verifiedAt)}</div></div>}
          {verifier && <div className="meta-cell"><div className="label">Verified By</div><div className="value">{verifier.name}</div></div>}
        </div>
        {issue.description && (
          <div className="field-block">
            <div className="label">Description</div>
            <div style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{issue.description}</div>
          </div>
        )}

        {/* Response Metrics */}
        <h2>Response Metrics</h2>
        <div className="metric-row">
          {[
            ["Time to Acknowledgment", metrics.timeToAcknowledgment],
            ["Time to Assignment", metrics.timeToAssignment],
            [wasReopened ? "Total Active Duration" : "Time to Resolution",
             wasReopened ? fmtDurationMs(adjustedOpenMs) : metrics.timeToResolution],
            ["Calendar Open Duration", metrics.totalOpenDuration],
            ["Escalations", metrics.escalationCount],
            ["Reopenings", reopeningCount],
          ].map(([label, val]) => (
            <div key={label as string} className="metric">
              <div className="metric-val">{val ?? "—"}</div>
              <div className="metric-label">{label}</div>
            </div>
          ))}
        </div>

        {/* Investigation */}
        <h2>Investigation &amp; Root Cause</h2>
        {hasInvestigation ? (
          <>
            {issue.circumstancesDescription && (
              <div className="field-block"><h3>Circumstances</h3><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.circumstancesDescription}</p></div>
            )}
            {issue.contributingFactors && (
              <div className="field-block"><h3>Contributing Factors</h3><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.contributingFactors}</p></div>
            )}
            {issue.suspectedRootCause && (
              <div className="field-block"><h3>Root Cause</h3><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.suspectedRootCause}</p></div>
            )}
            {issue.containmentActions && (
              <div className="field-block"><h3>Containment Actions</h3><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.containmentActions}</p></div>
            )}
            {issue.preventativeActions && (
              <div className="field-block"><h3>Preventative Actions</h3><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.preventativeActions}</p></div>
            )}
            {issue.verificationNote && (
              <div className="field-block"><h3>Verification Note</h3><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.verificationNote}</p></div>
            )}
          </>
        ) : (
          <p style={{ color: "#9ca3af", fontSize: 12 }}>Not recorded.</p>
        )}

        {/* Linked Work Orders */}
        {issue.assignments.length > 0 && (
          <>
            <h2>Linked Work Orders</h2>
            {issue.assignments.map(asgn => (
              <div key={asgn.id} className="work-order">
                <div className="work-order-header">
                  {asgn.title}
                  <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 400, color: "#6b7280" }}>
                    [{asgn.status.replace(/_/g, " ").toUpperCase()}]
                  </span>
                </div>
                <div className="work-order-meta">
                  Assigned to: <strong>{asgn.assignee.name}</strong> · By: {asgn.assignedBy.name}
                  {asgn.dueDate && <> · Due: {fmtTs(asgn.dueDate)}</>}
                  {asgn.completedAt && <> · Completed: {fmtTs(asgn.completedAt)}</>}
                </div>
                {asgn.description && <p style={{ margin: "4px 0 0", fontSize: 12 }}>{asgn.description}</p>}
                {asgn.notes && <p style={{ margin: "4px 0 0", fontSize: 12 }}><strong>Notes:</strong> {asgn.notes}</p>}
                {asgn.subtasks.length > 0 && (
                  <div className="subtask-list">
                    {asgn.subtasks.map((sub, i) => (
                      <div key={i} className={sub.completedAt ? "subtask-done" : "subtask-todo"}>
                        {sub.completedAt ? "✓" : "○"} {sub.title}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </>
        )}

        {/* Audit Timeline */}
        <h2>Audit Timeline</h2>
        {timeline.length > 0 ? (
          <div>
            {timeline.map((entry, i) => (
              <div key={i} className="timeline-item">
                <div className="tl-label">{entry.label}</div>
                <div className="tl-desc">{entry.description}</div>
                {(entry.prev || entry.next) && (
                  <div className="tl-change">{entry.prev ?? "—"} → {entry.next ?? "—"}</div>
                )}
                <div className="tl-meta">
                  {fmtTs(entry.ts)}
                  {" · "}
                  {entry.actorType === "ANONYMOUS"
                    ? "(anonymous)"
                    : entry.actor ?? "(system)"}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ color: "#9ca3af", fontSize: 12 }}>No audit events recorded.</p>
        )}

        {/* Comments */}
        {issue.comments.length > 0 && (
          <>
            <h2>Comments</h2>
            <table>
              <thead>
                <tr>
                  <th style={{ width: "14%" }}>Author</th>
                  <th style={{ width: "22%" }}>Date</th>
                  <th style={{ width: "10%" }}>Type</th>
                  <th>Comment</th>
                </tr>
              </thead>
              <tbody>
                {issue.comments.map(c => (
                  <tr key={c.id} className={c.isInternal ? "internal-note" : undefined}>
                    <td>{c.author.name}</td>
                    <td>{fmtTs(c.createdAt)}</td>
                    <td>{c.isInternal ? "Internal" : "Public"}</td>
                    <td style={{ whiteSpace: "pre-wrap" }}>{c.content}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {/* Team Communications */}
        {issue.conversation && issue.conversation.messages.length > 0 && (
          <>
            <h2>Team Communications</h2>
            <table>
              <thead>
                <tr>
                  <th style={{ width: "22%" }}>Sender</th>
                  <th style={{ width: "22%" }}>Date</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {issue.conversation.messages.map(msg => (
                  <tr key={msg.id}>
                    <td>{msg.sender.name} <span style={{ color: "#6b7280", fontSize: 11 }}>({msg.sender.role.toLowerCase()})</span></td>
                    <td>{fmtTs(msg.createdAt)}</td>
                    <td style={{ whiteSpace: "pre-wrap" }}>{msg.body}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {/* Attachments */}
        {issue.attachments.length > 0 && (
          <>
            <h2>Supporting Evidence</h2>
            <table>
              <thead>
                <tr>
                  <th style={{ width: "40%" }}>File Name</th>
                  <th style={{ width: "14%" }}>Type</th>
                  <th style={{ width: "12%" }}>Size</th>
                  <th>Attached</th>
                </tr>
              </thead>
              <tbody>
                {issue.attachments.map(att => (
                  <tr key={att.id}>
                    <td>{att.filename}</td>
                    <td>{(att.mimeType.split("/")[1] ?? att.mimeType).toUpperCase()}</td>
                    <td>{att.size > 0 ? `${Math.round(att.size / 1024)} KB` : "—"}</td>
                    <td>{fmtTs(att.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <footer>
          <div>Relay · Incident Report · {org?.name}</div>
          <div>Generated {fmtTs(new Date())} · Incident {issue.id}</div>
        </footer>
      </body>
    </html>
  )
}
