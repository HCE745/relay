import { computeResponseMetrics } from "@/lib/issue-audit"
import { Clock, TrendingUp, CheckCircle2, AlertTriangle, Shield } from "lucide-react"

interface ResponseMetricsProps {
  createdAt: Date
  acknowledgedAt?: Date | null
  resolvedAt?: Date | null
  verifiedAt?: Date | null
  escalationCount: number
  lastEscalatedAt?: Date | null
  assignedAt?: Date | null
}

function MetricCell({ label, value, icon: Icon, highlight }: {
  label: string
  value: string | number | null
  icon: React.ComponentType<{ className?: string }>
  highlight?: "good" | "warn" | "none"
}) {
  const color = highlight === "good" ? "text-green-600" : highlight === "warn" ? "text-amber-600" : "text-gray-800"
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1 text-xs text-gray-400">
        <Icon className="w-3 h-3" />
        {label}
      </div>
      <div className={`text-sm font-semibold ${color}`}>{value ?? "—"}</div>
    </div>
  )
}

export function ResponseMetrics({
  createdAt,
  acknowledgedAt,
  resolvedAt,
  verifiedAt,
  escalationCount,
  lastEscalatedAt,
  assignedAt,
}: ResponseMetricsProps) {
  const metrics = computeResponseMetrics({
    createdAt,
    acknowledgedAt,
    assignedAt,
    escalatedAt: lastEscalatedAt,
    resolvedAt,
    verifiedAt,
    escalationCount,
    ownershipChanges: 0,
    overdueActions: 0,
  })

  return (
    <div className="bg-gray-50 rounded-lg border border-gray-200 p-4">
      <div className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-3">Response Metrics</div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3">
        <MetricCell
          label="Time to Acknowledgment"
          value={metrics.timeToAcknowledgment as string | null}
          icon={Clock}
          highlight={metrics.timeToAcknowledgment ? "good" : "none"}
        />
        <MetricCell
          label="Time to Assignment"
          value={metrics.timeToAssignment as string | null}
          icon={Clock}
        />
        <MetricCell
          label="Time to Resolution"
          value={metrics.timeToResolution as string | null}
          icon={CheckCircle2}
          highlight={metrics.isResolved ? "good" : "none"}
        />
        <MetricCell
          label="Total Open Duration"
          value={metrics.totalOpenDuration as string | null}
          icon={TrendingUp}
        />
        <MetricCell
          label="Escalations"
          value={metrics.escalationCount as number}
          icon={AlertTriangle}
          highlight={metrics.escalationCount as number > 0 ? "warn" : "none"}
        />
        {!!metrics.isVerified && (
          <MetricCell
            label="Verified After Resolution"
            value={metrics.timeToVerification as string | null}
            icon={Shield}
            highlight="good"
          />
        )}
      </div>
    </div>
  )
}
