"use client"

import { useEffect, useState } from "react"
import { ShieldOff, ShieldCheck, Loader2 } from "lucide-react"

export function BrowserOptOut() {
  const [excluded, setExcluded] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/track/internal-opt-out")
      .then(r => r.json())
      .then((d: { isInternal: boolean }) => setExcluded(d.isInternal))
      .catch(() => {})
  }, [])

  async function toggle(exclude: boolean) {
    setLoading(true)
    setMsg(null)
    try {
      const r = await fetch("/api/track/internal-opt-out", { method: exclude ? "POST" : "DELETE" })
      if (r.ok) {
        setExcluded(exclude)
        setMsg(exclude ? "This browser is now excluded from analytics." : "This browser is now included in analytics.")
      }
    } catch {
      setMsg("Request failed.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">
        Sets a <code className="text-gray-400">relay_internal=1</code> cookie across
        both <code className="text-gray-400">getrelay.software</code> and{" "}
        <code className="text-gray-400">app.getrelay.software</code> so your own
        browsing never appears in analytics.
      </p>
      <div className="flex items-center gap-3 flex-wrap">
        <button
          onClick={() => toggle(true)}
          disabled={loading || excluded === true}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-red-900/40 text-red-300 border border-red-800/40 hover:bg-red-900/60 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <ShieldOff className="w-3 h-3" />}
          Exclude this browser
        </button>
        <button
          onClick={() => toggle(false)}
          disabled={loading || excluded === false}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-green-900/40 text-green-300 border border-green-800/40 hover:bg-green-900/60 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <ShieldCheck className="w-3 h-3" />}
          Re-include this browser
        </button>
        <span className={`text-xs px-2 py-1 rounded-full ${
          excluded === null ? "text-gray-600 bg-gray-800" :
          excluded ? "text-red-300 bg-red-900/30" : "text-green-300 bg-green-900/30"
        }`}>
          {excluded === null ? "Checking…" : excluded ? "Currently excluded" : "Currently included"}
        </span>
      </div>
      {msg && <p className="text-xs text-gray-400">{msg}</p>}
    </div>
  )
}
