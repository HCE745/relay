"use client"

import { useState, useEffect, useCallback } from "react"
import { Header } from "@/components/layout/header"
import Link from "next/link"
import { ChevronLeft, Plus, Cpu, Trash2, Copy, Check, AlertTriangle, Loader2, ChevronDown, ChevronUp, Eye, EyeOff } from "lucide-react"

const DEVICE_TYPES = [
  { value: "BUTTON",     label: "Push Button" },
  { value: "ANDON",      label: "Andon System" },
  { value: "GATEWAY",    label: "Gateway / Bridge" },
  { value: "MES",        label: "MES Adapter" },
  { value: "TIME_CLOCK", label: "Time Clock" },
  { value: "OTHER",      label: "Other" },
]

const CATEGORIES = [
  "EQUIPMENT_BREAKDOWN", "MAINTENANCE", "SAFETY", "SUPPLY_SHORTAGE",
  "FACILITY", "VEHICLE", "INJURY", "EMPLOYEE", "GENERAL",
]

interface ExtDevice {
  id: string
  name: string
  description?: string | null
  deviceType: string
  stationId?: string | null
  permittedCategories: string[]
  rateLimitPerMinute: number
  isActive: boolean
  createdAt: string
  revokedAt?: string | null
  location?:   { id: string; name: string } | null
  department?: { id: string; name: string } | null
  _count: { events: number }
}

function TokenReveal({ token }: { token: string }) {
  const [copied, setCopied] = useState(false)
  const [visible, setVisible] = useState(false)

  async function copy() {
    try { await navigator.clipboard.writeText(token) } catch { /* ignore */ }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="mt-3 p-3 bg-amber-900/20 border border-amber-700/40 rounded-xl">
      <p className="text-xs text-amber-400 font-medium mb-2">
        ⚠ Copy this token now — it will not be shown again.
      </p>
      <div className="flex gap-2 items-center">
        <code className="flex-1 text-xs font-mono text-amber-200 break-all bg-black/30 rounded-lg px-2 py-1.5 select-all">
          {visible ? token : "••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••"}
        </code>
        <button
          onClick={() => setVisible(v => !v)}
          className="p-1.5 text-amber-400 hover:text-amber-200 rounded-lg hover:bg-amber-900/30 transition-colors shrink-0"
          title={visible ? "Hide" : "Show"}
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
        <button
          onClick={copy}
          className="p-1.5 text-amber-400 hover:text-amber-200 rounded-lg hover:bg-amber-900/30 transition-colors shrink-0"
          title="Copy token"
        >
          {copied ? <Check className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>
      <p className="text-xs text-amber-500/70 mt-2">
        Use as: <code className="text-amber-300">Authorization: Bearer &lt;token&gt;</code>
      </p>
    </div>
  )
}

function AddDeviceForm({ onCreated }: { onCreated: (token: string) => void }) {
  const [name,       setName]       = useState("")
  const [desc,       setDesc]       = useState("")
  const [type,       setType]       = useState("OTHER")
  const [cats,       setCats]       = useState<string[]>([])
  const [rateLimit,  setRateLimit]  = useState(60)
  const [saving,     setSaving]     = useState(false)
  const [error,      setError]      = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true); setError(null)
    try {
      const res = await fetch("/api/settings/external-devices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), description: desc.trim() || null, deviceType: type, permittedCategories: cats, rateLimitPerMinute: rateLimit }),
      })
      const d = await res.json()
      if (!res.ok) { setError(d.error ?? "Failed to create device"); return }
      onCreated(d.token)
    } finally { setSaving(false) }
  }

  function toggleCat(cat: string) {
    setCats(prev => prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat])
  }

  return (
    <form onSubmit={submit} className="space-y-4 p-4 bg-gray-800/50 rounded-xl border border-gray-700">
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="block text-xs font-medium text-gray-400 mb-1.5">Device Name *</label>
          <input value={name} onChange={e => setName(e.target.value)} required placeholder="Line 3 Andon Button"
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-400 mb-1.5">Type</label>
          <select value={type} onChange={e => setType(e.target.value)}
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500">
            {DEVICE_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-400 mb-1.5">Rate Limit (req/min)</label>
          <input type="number" min={1} max={600} value={rateLimit} onChange={e => setRateLimit(Number(e.target.value))}
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500" />
        </div>
        <div className="col-span-2">
          <label className="block text-xs font-medium text-gray-400 mb-1.5">Description (optional)</label>
          <input value={desc} onChange={e => setDesc(e.target.value)} placeholder="Location or purpose"
            className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-blue-500" />
        </div>
      </div>
      <div>
        <label className="block text-xs font-medium text-gray-400 mb-2">
          Permitted Categories
          <span className="ml-1 text-gray-600 font-normal">(empty = all categories)</span>
        </label>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map(cat => (
            <button key={cat} type="button" onClick={() => toggleCat(cat)}
              className={`px-2 py-0.5 text-[11px] rounded-full border transition-colors ${
                cats.includes(cat)
                  ? "bg-blue-600/20 border-blue-500/50 text-blue-300"
                  : "bg-gray-800 border-gray-700 text-gray-500 hover:border-gray-600"
              }`}>
              {cat.replace(/_/g, " ")}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving || !name.trim()}
          className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors">
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Register Device
        </button>
      </div>
    </form>
  )
}

export default function ExternalDevicesPage() {
  const [devices,     setDevices]     = useState<ExtDevice[]>([])
  const [loading,     setLoading]     = useState(true)
  const [error,       setError]       = useState<string | null>(null)
  const [creating,    setCreating]    = useState(false)
  const [newToken,    setNewToken]    = useState<string | null>(null)
  const [expandedId,  setExpandedId]  = useState<string | null>(null)
  const [deletingId,  setDeletingId]  = useState<string | null>(null)
  const [confirmId,   setConfirmId]   = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/external-devices")
      if (res.ok) { const d = await res.json(); setDevices(d.devices ?? []) }
      else setError("Failed to load devices")
    } catch { setError("Failed to load devices") }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { void load() }, [load])

  async function handleDelete(id: string) {
    setDeletingId(id)
    try {
      const res = await fetch(`/api/settings/external-devices/${id}`, { method: "DELETE" })
      if (!res.ok) { setError("Failed to revoke device"); return }
      await load()
      setConfirmId(null)
    } finally { setDeletingId(null) }
  }

  function handleCreated(token: string) {
    setCreating(false)
    setNewToken(token)
    void load()
  }

  if (loading) {
    return (
      <div>
        <Header title="External Devices" />
        <div className="p-6 flex items-center justify-center min-h-64">
          <Loader2 className="w-5 h-5 animate-spin text-gray-500" />
        </div>
      </div>
    )
  }

  return (
    <div>
      <Header title="External Devices" />
      <div className="p-6 max-w-2xl">
        <div className="flex items-center justify-between mb-6">
          <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-300 transition-colors">
            <ChevronLeft className="w-4 h-4" />
            Back to Settings
          </Link>
          {!creating && (
            <button
              onClick={() => { setCreating(true); setNewToken(null) }}
              className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-lg transition-colors"
            >
              <Plus className="w-4 h-4" />
              Register Device
            </button>
          )}
        </div>

        <div className="mb-5 p-4 bg-blue-900/10 border border-blue-800/30 rounded-xl">
          <p className="text-sm text-blue-300 font-medium mb-1">Industrial / External Device API</p>
          <p className="text-xs text-gray-400">
            Register Andon buttons, gateway boxes, MES adapters, time clocks, and other devices that
            submit issue reports programmatically. Each device gets a unique bearer token.
            Use <code className="text-blue-300">POST /api/ext/v1/report</code> with{" "}
            <code className="text-blue-300">Authorization: Bearer &lt;token&gt;</code>.
          </p>
        </div>

        {error && (
          <div className="flex items-center gap-2 bg-red-900/20 border border-red-800/50 rounded-xl px-4 py-3 mb-4 text-xs text-red-400">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
            <button onClick={() => setError(null)} className="ml-auto text-red-500 hover:text-red-300">×</button>
          </div>
        )}

        {creating && (
          <div className="mb-5">
            <AddDeviceForm onCreated={handleCreated} />
            <button onClick={() => setCreating(false)} className="mt-2 text-xs text-gray-500 hover:text-gray-300">Cancel</button>
          </div>
        )}

        {newToken && (
          <div className="mb-5">
            <TokenReveal token={newToken} />
          </div>
        )}

        {devices.length === 0 && !creating ? (
          <div className="text-center py-16">
            <Cpu className="w-12 h-12 text-gray-700 mx-auto mb-3" />
            <p className="text-gray-500 mb-1 text-sm">No external devices registered</p>
            <button onClick={() => setCreating(true)} className="text-xs text-blue-500 hover:text-blue-400">
              Register your first device →
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {devices.map(d => (
              <div key={d.id} className={`bg-gray-900 border rounded-xl overflow-hidden ${d.isActive ? "border-gray-800" : "border-gray-800/40 opacity-60"}`}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-800 flex items-center justify-center shrink-0">
                    <Cpu className="w-4 h-4 text-gray-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-white text-sm truncate">{d.name}</p>
                      <span className={`text-[9px] px-1.5 py-0.5 rounded-full border shrink-0 ${
                        d.isActive ? "bg-green-900/20 border-green-700/40 text-green-400" : "bg-gray-800 border-gray-700 text-gray-500"
                      }`}>{d.isActive ? "Active" : "Revoked"}</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-gray-800 border border-gray-700 text-gray-500 shrink-0">
                        {DEVICE_TYPES.find(t => t.value === d.deviceType)?.label ?? d.deviceType}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 truncate">
                      {d._count.events} event{d._count.events !== 1 ? "s" : ""} · {d.rateLimitPerMinute} req/min
                      {d.location ? ` · ${d.location.name}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {d.isActive && (
                      <>
                        {confirmId === d.id ? (
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-red-400">Revoke?</span>
                            <button onClick={() => handleDelete(d.id)} disabled={deletingId === d.id}
                              className="p-1 text-red-400 hover:text-red-300 hover:bg-red-900/20 rounded-lg transition-colors">
                              {deletingId === d.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <span className="text-[10px] font-medium">Yes</span>}
                            </button>
                            <button onClick={() => setConfirmId(null)} className="p-1 text-gray-500 hover:text-gray-300 hover:bg-gray-800 rounded-lg transition-colors">
                              <span className="text-[10px]">No</span>
                            </button>
                          </div>
                        ) : (
                          <button onClick={() => setConfirmId(d.id)} title="Revoke"
                            className="p-1.5 text-gray-500 hover:text-red-400 hover:bg-red-900/20 rounded-lg transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                    <button onClick={() => setExpandedId(v => v === d.id ? null : d.id)}
                      className="p-1.5 text-gray-500 hover:text-gray-200 hover:bg-gray-800 rounded-lg transition-colors">
                      {expandedId === d.id ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                {expandedId === d.id && (
                  <div className="border-t border-gray-800 px-4 pb-3 pt-3 space-y-2">
                    {d.description && <p className="text-xs text-gray-400">{d.description}</p>}
                    <div className="text-xs text-gray-500 font-mono break-all">
                      <span className="text-gray-600">Device ID: </span>{d.id}
                    </div>
                    {d.permittedCategories.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        <span className="text-xs text-gray-600">Permitted: </span>
                        {d.permittedCategories.map(c => (
                          <span key={c} className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-800 border border-gray-700 text-gray-400">
                            {c.replace(/_/g, " ")}
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="text-xs text-gray-600">
                      Registered {new Date(d.createdAt).toLocaleDateString()}
                      {d.revokedAt ? ` · Revoked ${new Date(d.revokedAt).toLocaleDateString()}` : ""}
                    </p>
                    <div className="mt-2">
                      <p className="text-xs text-gray-600 mb-1">Terminal reporting URL:</p>
                      <code className="text-[11px] text-blue-300 break-all">
                        /terminal/[your-org-slug]?token=[device-token]
                      </code>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
