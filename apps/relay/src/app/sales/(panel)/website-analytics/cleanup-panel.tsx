"use client"

import { useState } from "react"
import { AlertTriangle, Trash2, RotateCcw } from "lucide-react"

interface CleanupStat {
  reason: string
  count: number
}

interface Props {
  cleanupStats: CleanupStat[]
}

const REASON_LABELS: Record<string, string> = {
  internal_ip:           "Internal IP address",
  opted_out:             "Browser opted out (relay_internal=1)",
  authenticated_session: "Authenticated Relay user",
  preview_deployment:    "Vercel preview deployment",
  app_internal_route:    "App route (not public marketing)",
  manual_exclusion:      "Manually excluded",
  pre_tracker_install:   "Before tracker was installed",
  none:                  "Unknown reason",
}

export function AnalyticsCleanupPanel({ cleanupStats }: Props) {
  const [loading, setLoading]       = useState<string | null>(null)
  const [result, setResult]         = useState<string | null>(null)
  const [error, setError]           = useState<string | null>(null)
  const [beforeDate, setBeforeDate] = useState("")
  const [sessionId, setSessionId]   = useState("")

  const totalExcluded = cleanupStats.reduce((s, r) => s + r.count, 0)

  async function runAction(action: string, extra: Record<string, string> = {}) {
    setLoading(action)
    setResult(null)
    setError(null)
    try {
      const res  = await fetch("/api/sales/website-analytics/cleanup", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ action, ...extra }),
      })
      const data = await res.json() as { ok?: boolean; updated?: number; error?: string }
      if (!res.ok || data.error) {
        setError(data.error ?? "Request failed")
      } else {
        setResult(
          data.updated !== undefined
            ? `Done — ${data.updated.toLocaleString()} record${data.updated !== 1 ? "s" : ""} updated.`
            : "Done."
        )
      }
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(null)
    }
  }

  return (
    <div className="space-y-5">
      {/* Exclusion summary */}
      <div className="bg-gray-800/40 rounded-xl p-4">
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">
          Excluded records — {totalExcluded.toLocaleString()} total
        </p>
        {cleanupStats.length === 0 ? (
          <p className="text-gray-500 text-sm">No excluded records.</p>
        ) : (
          <ul className="space-y-1">
            {cleanupStats.map(s => (
              <li key={s.reason} className="flex items-center gap-3 text-sm">
                <span className="text-gray-400 flex-1">{REASON_LABELS[s.reason] ?? s.reason}</span>
                <span className="tabular-nums text-gray-500 text-xs">{s.count.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Re-derive source */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-gray-200">Re-derive source from hostname</p>
          <p className="text-xs text-gray-500 mt-0.5">
            Updates all unknown source records based on hostname, and marks app-only routes as excluded.
          </p>
        </div>
        <button
          onClick={() => runAction("backfill_source")}
          disabled={!!loading}
          className="shrink-0 flex items-center gap-2 px-3 py-2 text-xs font-medium bg-indigo-900/40 text-indigo-300 border border-indigo-800/40 rounded-lg hover:bg-indigo-900/60 disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {loading === "backfill_source" ? "Running…" : "Run backfill"}
        </button>
      </div>

      {/* Mark all app records internal */}
      <div className="flex items-start justify-between gap-4 pt-3 border-t border-gray-800">
        <div>
          <p className="text-sm font-medium text-gray-200">Mark all app.getrelay.software records internal</p>
          <p className="text-xs text-gray-500 mt-0.5">
            Excludes all visits from app.getrelay.software. Run once to clean historical data recorded before the tracker was restricted.
          </p>
        </div>
        <button
          onClick={() => runAction("mark_app_internal")}
          disabled={!!loading}
          className="shrink-0 flex items-center gap-2 px-3 py-2 text-xs font-medium bg-amber-900/40 text-amber-300 border border-amber-800/40 rounded-lg hover:bg-amber-900/60 disabled:opacity-50"
        >
          <Trash2 className="w-3.5 h-3.5" />
          {loading === "mark_app_internal" ? "Running…" : "Exclude app records"}
        </button>
      </div>

      {/* Reset start date */}
      <div className="pt-3 border-t border-gray-800">
        <p className="text-sm font-medium text-gray-200 mb-1">Reset reporting start date</p>
        <p className="text-xs text-gray-500 mb-3">
          Mark all records before this date as internal (pre-tracker exclusion).
        </p>
        <div className="flex items-center gap-3">
          <input
            type="date"
            value={beforeDate}
            onChange={e => setBeforeDate(e.target.value)}
            className="bg-gray-800 border border-gray-700 text-gray-300 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500"
          />
          <button
            onClick={() => beforeDate && runAction("mark_before", { before: beforeDate })}
            disabled={!!loading || !beforeDate}
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium bg-amber-900/40 text-amber-300 border border-amber-800/40 rounded-lg hover:bg-amber-900/60 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {loading === "mark_before" ? "Running…" : "Exclude records before date"}
          </button>
        </div>
      </div>

      {/* Exclude session */}
      <div className="pt-3 border-t border-gray-800">
        <p className="text-sm font-medium text-gray-200 mb-1">Exclude a specific session</p>
        <div className="flex items-center gap-3">
          <input
            type="text"
            value={sessionId}
            onChange={e => setSessionId(e.target.value)}
            placeholder="sessionId…"
            className="bg-gray-800 border border-gray-700 text-gray-300 text-sm rounded-lg px-3 py-2 w-72 focus:outline-none focus:border-indigo-500 font-mono"
          />
          <button
            onClick={() => sessionId && runAction("exclude_session", { sessionId })}
            disabled={!!loading || !sessionId}
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium bg-red-900/40 text-red-300 border border-red-800/40 rounded-lg hover:bg-red-900/60 disabled:opacity-50"
          >
            {loading === "exclude_session" ? "Running…" : "Exclude session"}
          </button>
        </div>
      </div>

      {result && (
        <div className="text-sm text-green-400 bg-green-950/30 border border-green-800/30 rounded-lg px-4 py-3">
          {result} <span className="text-xs text-green-600 ml-1">Reload the page to see updated statistics.</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 text-sm text-red-400 bg-red-950/30 border border-red-800/30 rounded-lg px-4 py-3">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}
    </div>
  )
}
