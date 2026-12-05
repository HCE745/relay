"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Activity, ChevronRight, AlertTriangle, Clock } from "lucide-react"
import { DOMAIN_LABELS, type RiskDomain } from "@/lib/risk-intelligence/types"

type Finding = {
  id: string; domain: string; subdomain: string | null; title: string; description: string
  severity: string; status: string; dataSufficient: boolean; dataPointCount: number
  regulatoryRef: string | null; firstDetectedAt: string; lastReaffirmedAt: string
  staleSince: string | null; evidenceCount: number; actionCount: number
}

const SEV_ORDER: Record<string, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1, INFO: 0 }

const SEV_COLORS: Record<string, string> = {
  CRITICAL: "bg-red-100 text-red-800 border-red-200",
  HIGH:     "bg-orange-100 text-orange-800 border-orange-200",
  MEDIUM:   "bg-yellow-100 text-yellow-800 border-yellow-200",
  LOW:      "bg-blue-100 text-blue-800 border-blue-200",
  INFO:     "bg-gray-100 text-gray-600 border-gray-200",
}

const STATUS_COLORS: Record<string, string> = {
  OPEN:            "text-red-700",
  ACKNOWLEDGED:    "text-blue-700",
  IN_REMEDIATION:  "text-purple-700",
  STALE:           "text-amber-700",
  RESOLVED:        "text-emerald-700",
  FALSE_POSITIVE:  "text-gray-500",
}

export function RiskRegisterClient({ findings, orgId }: { findings: Finding[]; orgId: string }) {
  const router = useRouter()
  const [severityFilter, setSeverityFilter] = useState<string>("ALL")
  const [statusFilter, setStatusFilter]     = useState<string>("ACTIVE")
  const [updating, setUpdating]             = useState<string | null>(null)

  const filtered = findings.filter(f => {
    const sevOk = severityFilter === "ALL" || f.severity === severityFilter
    const statOk = statusFilter === "ALL"
      ? true
      : statusFilter === "ACTIVE" ? ["OPEN", "ACKNOWLEDGED", "IN_REMEDIATION"].includes(f.status)
      : statusFilter === "STALE"  ? f.status === "STALE"
      : f.status === statusFilter
    return sevOk && statOk
  }).sort((a, b) => (SEV_ORDER[b.severity] ?? 0) - (SEV_ORDER[a.severity] ?? 0))

  const counts = {
    CRITICAL: findings.filter(f => f.severity === "CRITICAL" && ["OPEN","ACKNOWLEDGED","IN_REMEDIATION"].includes(f.status)).length,
    HIGH:     findings.filter(f => f.severity === "HIGH" && ["OPEN","ACKNOWLEDGED","IN_REMEDIATION"].includes(f.status)).length,
    STALE:    findings.filter(f => f.status === "STALE").length,
  }

  const handleStatusChange = async (id: string, status: string) => {
    setUpdating(id)
    await fetch("/api/risk-intelligence/findings", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    })
    setUpdating(null)
    router.refresh()
  }

  return (
    <div className="py-6 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-lg font-semibold text-gray-900">Risk Register</h1>
          <p className="text-sm text-gray-500">All detected risk findings. CRITICAL findings require human authorization to close.</p>
        </div>
        <div className="flex gap-3 text-xs font-medium flex-wrap">
          {counts.CRITICAL > 0 && <span className="text-red-700 bg-red-50 border border-red-200 px-2 py-1 rounded">{counts.CRITICAL} critical</span>}
          {counts.HIGH > 0 && <span className="text-orange-700 bg-orange-50 border border-orange-200 px-2 py-1 rounded">{counts.HIGH} high</span>}
          {counts.STALE > 0 && <span className="text-amber-700 bg-amber-50 border border-amber-200 px-2 py-1 rounded">{counts.STALE} stale</span>}
        </div>
      </div>

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1">
          {["ALL", "ACTIVE", "STALE"].map(s => (
            <button key={s} onClick={() => setStatusFilter(s)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${statusFilter === s ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>
              {s === "ACTIVE" ? "Active" : s === "STALE" ? "Stale" : "All"}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1">
          {["ALL", "CRITICAL", "HIGH", "MEDIUM", "LOW"].map(s => (
            <button key={s} onClick={() => setSeverityFilter(s)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${severityFilter === s ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}>
              {s === "ALL" ? "All sev." : s}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-10 text-center">
          <Activity className="w-8 h-8 text-gray-300 mx-auto mb-2" />
          <p className="text-sm text-gray-500">No findings match the selected filters.</p>
        </div>
      ) : (
        <div className="space-y-1">
          {filtered.map(f => {
            const daysSince = Math.floor((Date.now() - new Date(f.firstDetectedAt).getTime()) / 86400000)
            return (
              <div key={f.id} className={`bg-white border rounded-lg overflow-hidden ${f.status === "STALE" ? "opacity-70" : ""}`}>
                <div className="flex items-start gap-3 px-4 py-3">
                  <div className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${
                    f.severity === "CRITICAL" ? "bg-red-500" : f.severity === "HIGH" ? "bg-orange-500" :
                    f.severity === "MEDIUM" ? "bg-yellow-500" : "bg-blue-400"
                  }`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-xs font-semibold px-1.5 py-0.5 rounded border ${SEV_COLORS[f.severity] ?? SEV_COLORS.INFO}`}>
                        {f.severity}
                      </span>
                      <span className="text-xs text-gray-500">{DOMAIN_LABELS[f.domain as RiskDomain] ?? f.domain}</span>
                      <span className={`text-xs font-medium ${STATUS_COLORS[f.status] ?? "text-gray-500"}`}>
                        {f.status === "IN_REMEDIATION" ? "In Remediation" : f.status}
                      </span>
                      {f.status === "STALE" && (
                        <span className="text-xs text-amber-600 flex items-center gap-0.5">
                          <Clock className="w-3 h-3" /> Not seen in latest run
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-medium text-gray-900 mt-1 leading-snug">{f.title}</p>
                    <div className="flex items-center gap-3 mt-0.5">
                      <span className="text-xs text-gray-400">First seen {daysSince}d ago</span>
                      {f.evidenceCount > 0 && <span className="text-xs text-gray-400">{f.evidenceCount} evidence</span>}
                      {f.actionCount > 0 && <span className="text-xs text-purple-500">{f.actionCount} actions</span>}
                      {f.regulatoryRef && <span className="text-xs text-blue-600">⚑ {f.regulatoryRef}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {f.severity !== "CRITICAL" && f.status === "OPEN" && (
                      <button onClick={() => handleStatusChange(f.id, "ACKNOWLEDGED")} disabled={updating === f.id}
                        className="text-xs px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded font-medium transition-colors">
                        Ack
                      </button>
                    )}
                    <Link href={`/risk-intelligence/register/${f.id}`}
                      className="text-xs px-2 py-1 bg-gray-50 hover:bg-gray-100 text-gray-700 border border-gray-200 rounded font-medium transition-colors flex items-center gap-1">
                      Detail <ChevronRight className="w-3 h-3" />
                    </Link>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {counts.STALE > 0 && statusFilter !== "STALE" && (
        <div className="text-center">
          <button onClick={() => setStatusFilter("STALE")} className="text-xs text-amber-600 hover:text-amber-700 underline">
            Show {counts.STALE} stale finding{counts.STALE > 1 ? "s" : ""} (not detected in latest run, not yet verified resolved)
          </button>
        </div>
      )}
    </div>
  )
}
