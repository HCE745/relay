"use client"

import { useState } from "react"
import Link from "next/link"
import { CheckCircle2, XCircle, Loader2 } from "lucide-react"

interface Props {
  ipPrefix:            string
  ipOrg:               string | null
  currentMatchStatus:  string | null
  currentProspectId:   string | null
  currentProspectName: string | null
}

export function OrgMatchPanel({ ipPrefix, ipOrg, currentMatchStatus, currentProspectId, currentProspectName }: Props) {
  const [status,       setStatus]       = useState(currentMatchStatus)
  const [prospectId,   setProspectId]   = useState(currentProspectId)
  const [prospectName, setProspectName] = useState(currentProspectName)
  const [loading,      setLoading]      = useState(false)
  const [error,        setError]        = useState<string | null>(null)
  const [inputId,      setInputId]      = useState("")

  async function runAction(action: "confirm" | "reject" | "clear", pid?: string) {
    setLoading(true)
    setError(null)
    try {
      const res  = await fetch("/api/sales/website-analytics/org-match", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ action, ipPrefix, prospectId: pid }),
      })
      const data = await res.json() as { ok?: boolean; error?: string; record?: { matchStatus: string | null; matchedProspectId: string | null } }
      if (!res.ok || data.error) {
        setError(data.error ?? "Request failed")
      } else {
        setStatus(data.record?.matchStatus ?? null)
        if (action === "confirm" && pid) {
          setProspectId(pid)
          // Prospect name shown as ID until page reload; user can follow the link
          setProspectName(null)
        } else if (action === "reject" || action === "clear") {
          setProspectId(null)
          setProspectName(null)
        }
      }
    } catch (e) {
      setError(String(e))
    } finally {
      setLoading(false)
    }
  }

  if (status === "confirmed" && prospectId) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-sm text-emerald-300">Confirmed match</span>
        </div>
        <Link href={`/sales/prospects/${prospectId}`} className="text-xs text-indigo-400 hover:text-indigo-300">
          {prospectName ?? prospectId}
        </Link>
        <button
          onClick={() => runAction("clear")}
          disabled={loading}
          className="text-xs text-gray-600 hover:text-gray-400 flex items-center gap-1 mt-1"
        >
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : null} Clear match
        </button>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>
    )
  }

  if (status === "rejected") {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <XCircle className="w-4 h-4 text-gray-600 shrink-0" />
          <span className="text-sm text-gray-500">Match rejected</span>
        </div>
        <button
          onClick={() => runAction("clear")}
          disabled={loading}
          className="text-xs text-gray-600 hover:text-gray-400 flex items-center gap-1"
        >
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : null} Clear
        </button>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>
    )
  }

  // No match yet — offer to confirm or reject
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">
        {ipOrg
          ? <>Link <span className="text-gray-300">{ipOrg}</span> to a CRM prospect.</>
          : "Link this network to a CRM prospect."
        }
      </p>
      <div className="flex gap-2">
        <input
          type="text"
          value={inputId}
          onChange={e => setInputId(e.target.value)}
          placeholder="Prospect ID…"
          className="bg-gray-800 border border-gray-700 text-gray-300 text-xs rounded-lg px-3 py-1.5 w-44 focus:outline-none focus:border-indigo-500 font-mono"
        />
        <button
          onClick={() => inputId.trim() && runAction("confirm", inputId.trim())}
          disabled={loading || !inputId.trim()}
          className="text-xs px-3 py-1.5 bg-indigo-900/40 text-indigo-300 border border-indigo-800/40 rounded-lg hover:bg-indigo-900/60 disabled:opacity-50 flex items-center gap-1"
        >
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
          Confirm
        </button>
      </div>
      <div className="flex gap-3 items-center">
        <button
          onClick={() => runAction("reject")}
          disabled={loading}
          className="text-xs text-gray-600 hover:text-gray-400 flex items-center gap-1"
        >
          <XCircle className="w-3 h-3" /> Mark as not a prospect
        </button>
        <Link href="/sales/prospects/new" className="text-xs text-indigo-500 hover:text-indigo-400">
          + Create prospect
        </Link>
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}
