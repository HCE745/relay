"use client"

import { useState } from "react"
import { AlertTriangle, Trash2, ShieldOff, ShieldCheck, RotateCcw } from "lucide-react"

interface CleanupStat {
  reason: string
  count: number
}

interface Props {
  cleanupStats: CleanupStat[]
}

const REASON_LABELS: Record<string, string> = {
  internal_ip:          "Internal IP address",
  opted_out:            "Browser opted out (relay_internal=1)",
  authenticated_session: "Authenticated Relay user",
  preview_deployment:   "Vercel preview deployment",
  app_internal_route:   "App internal route (not public marketing)",
  manual_exclusion:     "Manually excluded",
  pre_tracker_install:  "Before tracker was installed",
  none:                 "Unknown reason",
}

export function AnalyticsCleanupPanel({ cleanupStats }: Props) {
  const [loading, setLoading]   = useState<string | null>(null)
  const [result, setResult]     = useState<string | null>(null)
  const [error, setError]       = useState<string | null>(null)
  const [beforeDate, setBeforeDate] = useState("")
  const [sessionId, setSessionId]   = useState("")

  const totalExcluded = cleanupStats.reduce((s, r) => s + r.count, 0)

  async function runAction(action: string, extra: Record<string, string> = {}) {
    setLoading(action)
    setResult(null)
    setError(null)
    try {
      const res = await fetch("/api/super-admin/crm/website-analytics/cleanup", {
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

  async function toggleOptOut(optOut: boolean) {
    setLoading("opt_out")
    setResult(null)
    setError(null)
    try {
      const method = optOut ? "POST" : "DELETE"
      const res = await fetch("/api/track/internal-opt-out", { method })
      if (res.ok) {
        setResult(optOut ? "This browser is now excluded from analytics." : "This browser is now included in analytics.")
      } else {
        setError("Failed to update opt-out status.")
      }
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Exclusion summary */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-gray-300 mb-3">
          Current Exclusion Summary
          <span className="ml-2 text-xs text-gray-500 font-normal">({totalExcluded.toLocaleString()} total excluded records)</span>
        </h3>
        {cleanupStats.length === 0 ? (
          <p className="text-gray-500 text-sm">No excluded records.</p>
        ) : (
          <ul className="space-y-1.5">
            {cleanupStats.map(s => (
              <li key={s.reason} className="flex items-center gap-3 text-sm">
                <span className="text-gray-400 flex-1">{REASON_LABELS[s.reason] ?? s.reason}</span>
                <span className="tabular-nums text-gray-500 text-xs">{s.count.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* This browser exclusion */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-gray-300 mb-1">This Browser</h3>
        <p className="text-xs text-gray-500 mb-3">
          Excludes this browser across getrelay.software and app.getrelay.software by setting a relay_internal=1 cookie.
        </p>
        <div className="flex items-center gap-3">
          <button
            onClick={() => toggleOptOut(true)}
            disabled={loading === "opt_out"}
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium bg-red-900/40 text-red-300 border border-red-800/40 rounded-lg hover:bg-red-900/60 disabled:opacity-50"
          >
            <ShieldOff className="w-3.5 h-3.5" />
            Exclude this browser
          </button>
          <button
            onClick={() => toggleOptOut(false)}
            disabled={loading === "opt_out"}
            className="flex items-center gap-2 px-3 py-2 text-xs font-medium bg-green-900/40 text-green-300 border border-green-800/40 rounded-lg hover:bg-green-900/60 disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Re-include this browser
          </button>
        </div>
      </div>

      {/* Bulk cleanup actions */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-5">
        <h3 className="text-sm font-semibold text-gray-300">Bulk Data Cleanup</h3>

        {/* Backfill source */}
        <div className="border-t border-gray-800 pt-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-gray-200">Re-derive source from hostname</p>
              <p className="text-xs text-gray-500 mt-0.5">
                Updates all &apos;unknown&apos; source records based on hostname. Also marks app internal routes as excluded.
                Run this once after deploying migration 0082.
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
        </div>

        {/* Mark all app records internal */}
        <div className="border-t border-gray-800 pt-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-gray-200">Mark all app.getrelay.software records as internal</p>
              <p className="text-xs text-gray-500 mt-0.5">
                Excludes all visits from app.getrelay.software that were recorded before the tracker was restricted.
                Preserves marketing site visits.
              </p>
            </div>
            <button
              onClick={() => runAction("mark_app_internal")}
              disabled={!!loading}
              className="shrink-0 flex items-center gap-2 px-3 py-2 text-xs font-medium bg-amber-900/40 text-amber-300 border border-amber-800/40 rounded-lg hover:bg-amber-900/60 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {loading === "mark_app_internal" ? "Running…" : "Exclude all app records"}
            </button>
          </div>
        </div>

        {/* Mark before date */}
        <div className="border-t border-gray-800 pt-4">
          <p className="text-sm font-medium text-gray-200 mb-1">Reset analytics reporting start date</p>
          <p className="text-xs text-gray-500 mb-3">
            Mark all records before this date as internal. Use this to exclude pre-tracker data once the
            WordPress tracker is installed and confirmed working.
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
              {loading === "mark_before" ? "Running…" : "Exclude records before this date"}
            </button>
          </div>
        </div>

        {/* Exclude session by ID */}
        <div className="border-t border-gray-800 pt-4">
          <p className="text-sm font-medium text-gray-200 mb-1">Exclude a specific session</p>
          <p className="text-xs text-gray-500 mb-3">
            Enter a sessionId from the recent visits table to retroactively exclude it.
          </p>
          <div className="flex items-center gap-3">
            <input
              type="text"
              value={sessionId}
              onChange={e => setSessionId(e.target.value)}
              placeholder="sessionId..."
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
      </div>

      {/* Result / Error */}
      {result && (
        <div className="flex items-center gap-2 text-sm text-green-400 bg-green-950/30 border border-green-800/30 rounded-lg px-4 py-3">
          <span>{result}</span>
          <span className="text-xs text-green-600 ml-1">Reload the page to see updated statistics.</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 text-sm text-red-400 bg-red-950/30 border border-red-800/30 rounded-lg px-4 py-3">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  )
}
