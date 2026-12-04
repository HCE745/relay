import { redirect, notFound } from "next/navigation"
import { getSession } from "@/lib/session"
import { prisma } from "@/lib/prisma"
import { format } from "date-fns"
import { computeResponseMetrics, auditEventLabel } from "@/lib/issue-audit"
import { ISSUE_STATUS, ISSUE_PRIORITY, ISSUE_CATEGORY } from "@/lib/constants"
import { AuditReportControls } from "./controls"

export const dynamic = "force-dynamic"

export default async function AuditReportPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession()
  if (!session) redirect("/login")
  const { id } = await params

  const issue = await prisma.issue.findFirst({
    where: { id, organizationId: session.organizationId },
    include: {
      reportedBy: { select: { id: true, name: true, email: true } },
      assignedTo: { select: { id: true, name: true, email: true } },
      location: true,
      department: true,
      asset: true,
      vendor: true,
      comments: {
        where: { isInternal: false },
        include: { author: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      },
      history: { orderBy: { createdAt: "asc" } },
      escalations: { orderBy: { createdAt: "asc" } },
      sop: { select: { id: true, title: true } },
      auditEvents: { orderBy: { createdAt: "asc" } },
      attachments: { orderBy: { createdAt: "asc" } },
    },
  })

  if (!issue) notFound()

  const org = await prisma.organization.findUnique({
    where: { id: session.organizationId },
    select: { name: true },
  })

  const firstAssignedEvent = issue.auditEvents.find(e => e.eventType === "ASSIGNED" || e.eventType === "ROUTED")
  const assignedAt = firstAssignedEvent ? new Date(firstAssignedEvent.createdAt) : null

  // TTA: use issue.acknowledgedAt first; fall back to first ACKNOWLEDGED audit event
  const acknowledgedAt =
    issue.acknowledgedAt ??
    (issue.auditEvents.find(e => e.eventType === "ACKNOWLEDGED")?.createdAt
      ? new Date(issue.auditEvents.find(e => e.eventType === "ACKNOWLEDGED")!.createdAt)
      : null)

  const reopeningCount = issue.auditEvents.filter(e => e.eventType === "REOPENED").length
  const wasReopened = reopeningCount > 0

  // Final resolution: last RESOLVED event after all REOPENED events
  const resolvedEvents = issue.auditEvents.filter(e => e.eventType === "RESOLVED")
  const finalResolutionEvent = resolvedEvents.length > 0 ? resolvedEvents[resolvedEvents.length - 1] : null
  const finalResolvedAt = finalResolutionEvent
    ? new Date(finalResolutionEvent.createdAt)
    : issue.resolvedAt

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

  // Merge timeline from audit events (preferred) + history fallback
  type TimelineRow = { ts: Date; label: string; description: string; prev?: string | null; next?: string | null; actor?: string | null }
  const timeline: TimelineRow[] = issue.auditEvents.length > 0
    ? issue.auditEvents.map(e => ({
        ts: new Date(e.createdAt),
        label: auditEventLabel(e.eventType),
        description: e.description,
        prev: e.previousValue,
        next: e.newValue,
        actor: e.actorName,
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
    issue.preventativeActions
  )

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Incident Report — {issue.title}</title>
        <style>{`
          @media print {
            @page { margin: 1.5cm; }
            .no-print { display: none !important; }
            .page-break { page-break-before: always; }
          }
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111; font-size: 13px; line-height: 1.5; margin: 0; padding: 32px; max-width: 860px; margin: auto; }
          h1 { font-size: 20px; font-weight: 700; margin: 0 0 4px; }
          h2 { font-size: 14px; font-weight: 600; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; margin: 24px 0 12px; }
          h3 { font-size: 12px; font-weight: 600; margin: 0 0 4px; color: #374151; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th { text-align: left; padding: 6px 10px; background: #f9fafb; border: 1px solid #e5e7eb; font-weight: 600; color: #374151; }
          td { padding: 6px 10px; border: 1px solid #e5e7eb; vertical-align: top; }
          .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 16px 0; }
          .meta-cell { }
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
          .metric { min-width: 120px; }
          .metric .metric-val { font-size: 18px; font-weight: 700; }
          .metric .metric-label { font-size: 11px; color: #6b7280; }
          .timeline-item { padding: 6px 0 6px 16px; border-left: 2px solid #e5e7eb; margin-bottom: 2px; }
          .tl-label { font-weight: 600; font-size: 12px; }
          .tl-desc { font-size: 12px; color: #374151; }
          .tl-meta { font-size: 11px; color: #9ca3af; }
          .field-block { margin-bottom: 14px; }
          .header-bar { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
          .print-btn { background: #2563eb; color: white; border: none; padding: 8px 16px; border-radius: 6px; cursor: pointer; font-size: 13px; }
          footer { margin-top: 40px; padding-top: 12px; border-top: 1px solid #e5e7eb; font-size: 11px; color: #9ca3af; }
        `}</style>
      </head>
      <body>
        <div className="no-print" style={{ marginBottom: 24, display: "flex", justifyContent: "flex-end" }}>
          <AuditReportControls issueId={issue.id} />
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
            <div>Report generated: {format(new Date(), "PPpp")}</div>
            <div>Incident ID: {issue.id}</div>
          </div>
        </div>

        {/* Meta */}
        <h2>Incident Details</h2>
        <div className="meta-grid">
          <div className="meta-cell"><div className="label">Category</div><div className="value">{ISSUE_CATEGORY[issue.category as keyof typeof ISSUE_CATEGORY] ?? issue.category}</div></div>
          <div className="meta-cell"><div className="label">Reported by</div><div className="value">{issue.reportedBy.name}</div></div>
          <div className="meta-cell"><div className="label">Submitted</div><div className="value">{format(new Date(issue.createdAt), "PPpp")}</div></div>
          <div className="meta-cell"><div className="label">Assigned to</div><div className="value">{issue.assignedTo?.name ?? "Unassigned"}</div></div>
          {issue.location && <div className="meta-cell"><div className="label">Location</div><div className="value">{issue.location.name}</div></div>}
          {issue.department && <div className="meta-cell"><div className="label">Department</div><div className="value">{issue.department.name}</div></div>}
          {issue.resolvedAt && <div className="meta-cell"><div className="label">{wasReopened ? "Initial Resolution" : "Resolved"}</div><div className="value">{format(new Date(issue.resolvedAt), "PPpp")}</div></div>}
          {wasReopened && finalResolvedAt && <div className="meta-cell"><div className="label">Final Resolution</div><div className="value">{format(new Date(finalResolvedAt), "PPpp")}</div></div>}
          {issue.verifiedAt && <div className="meta-cell"><div className="label">Verified</div><div className="value">{format(new Date(issue.verifiedAt), "PPpp")}</div></div>}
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
            [wasReopened ? "Time to Final Resolution" : "Time to Resolution", metrics.timeToResolution],
            ["Total Open Duration", metrics.totalOpenDuration],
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
        {hasInvestigation && (
          <>
            <h2>Investigation &amp; Root Cause</h2>
            {issue.circumstancesDescription && (
              <div className="field-block">
                <h3>Circumstances</h3>
                <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.circumstancesDescription}</p>
              </div>
            )}
            {issue.contributingFactors && (
              <div className="field-block">
                <h3>Contributing Factors</h3>
                <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.contributingFactors}</p>
              </div>
            )}
            {issue.suspectedRootCause && (
              <div className="field-block">
                <h3>Root Cause</h3>
                <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.suspectedRootCause}</p>
              </div>
            )}
            {issue.containmentActions && (
              <div className="field-block">
                <h3>Containment Actions</h3>
                <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.containmentActions}</p>
              </div>
            )}
            {issue.preventativeActions && (
              <div className="field-block">
                <h3>Preventative Actions</h3>
                <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.preventativeActions}</p>
              </div>
            )}
            {issue.verificationNote && (
              <div className="field-block">
                <h3>Verification Note</h3>
                <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{issue.verificationNote}</p>
              </div>
            )}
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
                <div className="tl-meta">
                  {format(entry.ts, "PPpp")}
                  {entry.actor && ` · ${entry.actor}`}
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
                  <th style={{ width: "15%" }}>Author</th>
                  <th style={{ width: "20%" }}>Date</th>
                  <th>Comment</th>
                </tr>
              </thead>
              <tbody>
                {issue.comments.map(c => (
                  <tr key={c.id}>
                    <td>{c.author.name}</td>
                    <td>{format(new Date(c.createdAt), "PP p")}</td>
                    <td style={{ whiteSpace: "pre-wrap" }}>{c.content}</td>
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
                  <th style={{ width: "15%" }}>Type</th>
                  <th style={{ width: "15%" }}>Size</th>
                  <th>Attached</th>
                </tr>
              </thead>
              <tbody>
                {issue.attachments.map(att => (
                  <tr key={att.id}>
                    <td>{att.filename}</td>
                    <td>{(att.mimeType.split("/")[1] ?? att.mimeType).toUpperCase()}</td>
                    <td>{att.size > 0 ? `${Math.round(att.size / 1024)} KB` : "—"}</td>
                    <td>{format(new Date(att.createdAt), "PP p")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <footer>
          <div>Relay · Incident Report · {org?.name}</div>
          <div>Generated {format(new Date(), "PPpp")} · Incident {issue.id}</div>
        </footer>

        <script dangerouslySetInnerHTML={{ __html: `
          document.querySelectorAll('.print-btn').forEach(btn => {
            btn.addEventListener('click', () => window.print())
          })
        `}} />
      </body>
    </html>
  )
}
