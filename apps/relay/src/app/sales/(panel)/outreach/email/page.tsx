"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import Link from "next/link"
import { cn } from "@/lib/utils"
import {
  Mail, Send, X, ChevronDown, Loader2, RefreshCw, ArrowLeft,
  ArrowUpRight, ArrowDownLeft, Search, Calendar, CheckCircle2, Clock, Eye, EyeOff,
  MapPin, Footprints, BarChart2, MousePointerClick,
  CheckSquare, Square, Download, FileText, Package, Filter, FlaskConical,
} from "lucide-react"
import { EmailActionMenu } from "@/components/crm/email-action-menu"

// ─── Types ────────────────────────────────────────────────────────────────────

interface CrmEmail {
  id:             string
  direction:      "sent" | "received"
  fromAddress:    string
  toAddress:      string
  subject:        string
  bodyHtml:       string
  bodyText:       string
  messageId:      string | null
  inReplyTo:      string | null
  threadId:       string | null
  sentAt:         string
  source:         string
  isRead:         boolean
  isArchived:     boolean
  contactEmail:   string
  followUpDate:   string | null
  followUpDoneAt: string | null
  stageNumber:    number | null
  openedAt:       string | null
  openCount:      number
  lastOpenedAt:   string | null
  sentiment:      string | null
  prospectId:     string | null
  demoCall:       { id: string; contactName: string; companyName: string } | null
  prospect:       { id: string; companyName: string } | null
}

interface Thread {
  key:              string
  subject:          string
  contactName:      string
  contactEmail:     string
  companyName:      string | null
  demoCallId:       string | null
  demoCall:         CrmEmail["demoCall"]
  prospect:         CrmEmail["prospect"]
  emails:           CrmEmail[]
  lastEmail:        CrmEmail
  hasUnread:        boolean
  lastSentStage:    number | null
  lastSentOpenedAt: string | null
  lastSentOpenCount:number
}

interface Template {
  id:      string
  name:    string
  subject: string
  body:    string
}

interface Contact {
  id:           string
  contactName:  string
  contactEmail: string
  companyName:  string
}

type Filter = "all" | "inbox" | "sent"
type DateRange = "all" | "30d" | "90d" | "custom"

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseDisplayName(address: string): string {
  const m = address.match(/^"?(.+?)"?\s*</)
  return m?.[1]?.trim() ?? address.split("@")[0] ?? address
}

function stripRe(subject: string) {
  return subject.replace(/^(re:\s*)+/i, "").trim()
}

function formatDate(iso: string): string {
  const d   = new Date(iso)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  }
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday"
  if (now.getTime() - d.getTime() < 7 * 86400000) {
    return d.toLocaleDateString([], { weekday: "short" })
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" })
}

function groupIntoThreads(emails: CrmEmail[]): Thread[] {
  const map = new Map<string, CrmEmail[]>()
  for (const e of emails) {
    const key = e.threadId ?? e.id
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(e)
  }
  const threads: Thread[] = []
  for (const [key, group] of map.entries()) {
    group.sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime())
    const last      = group[group.length - 1]!
    const dc        = group.find(e => e.demoCall)?.demoCall ?? null
    const prospect  = group.find(e => e.prospect)?.prospect ?? null
    const isSent    = last.direction === "sent"
    const raw       = isSent ? last.toAddress : last.fromAddress
    const name      = dc?.contactName ?? parseDisplayName(raw)
    const email     = isSent ? last.toAddress : (last.contactEmail || last.fromAddress)
    const compName  = prospect?.companyName ?? dc?.companyName ?? null
    const lastSent  = [...group].reverse().find(e => e.direction === "sent")
    threads.push({
      key,
      subject:          stripRe(group[0]!.subject),
      contactName:      name,
      contactEmail:     email,
      companyName:      compName,
      demoCallId:       dc?.id ?? null,
      demoCall:         dc,
      prospect,
      emails:           group,
      lastEmail:        last,
      hasUnread:        group.some(e => e.direction === "received" && !e.isRead),
      lastSentStage:    lastSent?.stageNumber ?? null,
      lastSentOpenedAt: lastSent?.openedAt ?? null,
      lastSentOpenCount:lastSent?.openCount ?? 0,
    })
  }
  threads.sort((a, b) => new Date(b.lastEmail.sentAt).getTime() - new Date(a.lastEmail.sentAt).getTime())
  return threads
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function SalesEmailPage() {
  const [emails,         setEmails]         = useState<CrmEmail[]>([])
  const [templates,      setTemplates]      = useState<Template[]>([])
  const [contacts,       setContacts]       = useState<Contact[]>([])
  const [loading,        setLoading]        = useState(true)
  const [syncing,        setSyncing]        = useState(false)
  const [syncMsg,        setSyncMsg]        = useState("")
  const [filter,         setFilter]         = useState<Filter>("all")
  const [selectedKey,    setSelectedKey]    = useState<string | null>(null)
  const [composing,      setComposing]      = useState(false)
  const [composeInitial, setComposeInitial] = useState<{ body?: string; subject?: string } | null>(null)
  const [searchQuery,    setSearchQuery]    = useState("")

  // Multi-select state
  const [checkedKeys,    setCheckedKeys]    = useState<Set<string>>(new Set())
  const [showBulkFilter, setShowBulkFilter] = useState(false)
  const [bulkDateRange,  setBulkDateRange]  = useState<DateRange>("all")
  const [bulkStartDate,  setBulkStartDate]  = useState("")
  const [bulkEndDate,    setBulkEndDate]    = useState("")
  const [bulkExporting,  setBulkExporting]  = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res  = await fetch("/api/sales/emails?all=true")
      const data = await res.json() as { emails: CrmEmail[] }
      setEmails(data.emails ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    fetch("/api/sales/templates")
      .then(r => r.json())
      .then(d => setTemplates((d as { templates: Template[] }).templates ?? []))
      .catch(() => null)
    // Contacts for autocomplete: dedicated contacts endpoint scoped by role
    // (reps see contacts from their companies + contacts assigned to them;
    //  managers/SA see all contacts — includes ownership indicators)
    fetch("/api/sales/contacts")
      .then(r => r.json())
      .then((d: { contacts?: Contact[] }) => setContacts(d.contacts ?? []))
      .catch(() => null)
  }, [load])

  async function syncImap() {
    setSyncing(true); setSyncMsg("")
    try {
      const res  = await fetch("/api/sales/imap-sync", { method: "POST" })
      const data = await res.json() as { result?: { synced: number }; error?: string }
      setSyncMsg(data.error ? `Error: ${data.error}` : `Synced ${data.result?.synced ?? 0} new emails`)
      void load()
    } finally {
      setSyncing(false)
    }
  }

  async function markThreadRead(thread: Thread) {
    const unread = thread.emails.filter(e => e.direction === "received" && !e.isRead)
    if (!unread.length) return
    await Promise.all(unread.map(e =>
      fetch(`/api/sales/emails/${e.id}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ action: "mark_read" }),
      })
    ))
    setEmails(prev => prev.map(e =>
      unread.some(u => u.id === e.id) ? { ...e, isRead: true } : e
    ))
  }

  const allThreads      = groupIntoThreads(emails)
  const threads         = filter === "inbox"
    ? allThreads.filter(t => t.emails.some(e => e.direction === "received"))
    : filter === "sent"
    ? allThreads.filter(t => t.emails.some(e => e.direction === "sent"))
    : allThreads
  const filteredThreads = searchQuery.trim()
    ? threads.filter(t => {
        const q = searchQuery.toLowerCase()
        return (
          t.subject.toLowerCase().includes(q) ||
          t.contactName.toLowerCase().includes(q) ||
          t.contactEmail.toLowerCase().includes(q) ||
          t.emails.some(e => e.bodyText?.toLowerCase().includes(q))
        )
      })
    : threads
  const selected = threads.find(t => t.key === selectedKey) ?? null

  function selectThread(t: Thread) {
    setSelectedKey(t.key)
    void markThreadRead(t)
  }

  // ── Multi-select helpers ────────────────────────────────────────────────────
  const allChecked  = filteredThreads.length > 0 && filteredThreads.every(t => checkedKeys.has(t.key))
  const someChecked = filteredThreads.some(t => checkedKeys.has(t.key))

  function toggleAll() {
    if (allChecked) {
      setCheckedKeys(new Set())
    } else {
      setCheckedKeys(new Set(filteredThreads.map(t => t.key)))
    }
  }

  function toggleKey(key: string) {
    setCheckedKeys(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function buildDateParams(): { startDate?: string; endDate?: string } {
    if (bulkDateRange === "all") return {}
    if (bulkDateRange === "30d") {
      const d = new Date(); d.setDate(d.getDate() - 30)
      return { startDate: d.toISOString().split("T")[0] }
    }
    if (bulkDateRange === "90d") {
      const d = new Date(); d.setDate(d.getDate() - 90)
      return { startDate: d.toISOString().split("T")[0] }
    }
    return { startDate: bulkStartDate || undefined, endDate: bulkEndDate || undefined }
  }

  async function bulkExport(format: "html" | "text" | "zip") {
    const keys = [...checkedKeys]
    if (keys.length === 0) return
    setBulkExporting(true)
    try {
      const dateParams = buildDateParams()
      const res = await fetch("/api/sales/emails/export", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ threadIds: keys, format, ...dateParams }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({ error: undefined })) as { error?: string }
        alert(`Export failed: ${d.error ?? res.status}`)
        return
      }
      const blob    = await res.blob()
      if (blob.size === 0) { alert("Export failed: server returned empty file"); return }
      const url     = URL.createObjectURL(blob)
      const a       = document.createElement("a")
      const cd      = res.headers.get("Content-Disposition") ?? ""
      const fnMatch = cd.match(/filename="([^"]+)"/)
      a.href        = url
      a.download    = fnMatch?.[1] ?? `relay-email-export.${format}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      alert(`Export error: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBulkExporting(false)
      setShowBulkFilter(false)
    }
  }

  function openCompose(initial?: { body?: string; subject?: string }) {
    setComposeInitial(initial ?? null)
    setComposing(true)
  }

  function handleForward(body: string, subject: string) {
    openCompose({ body, subject })
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* ── Bulk action toolbar ── */}
      {checkedKeys.size > 0 && (
        <div className="shrink-0 flex items-center gap-3 px-4 py-2.5 bg-emerald-900/30 border-b border-emerald-700/40">
          <span className="text-xs font-semibold text-emerald-300">
            {checkedKeys.size} thread{checkedKeys.size !== 1 ? "s" : ""} selected
          </span>
          <div className="flex items-center gap-1.5 ml-1 flex-wrap">
            <button
              onClick={() => void bulkExport("html")}
              disabled={bulkExporting}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-emerald-700/50 hover:bg-emerald-700/80 text-emerald-200 transition-colors disabled:opacity-50"
            >
              {bulkExporting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
              Download HTML
            </button>
            <button
              onClick={() => void bulkExport("text")}
              disabled={bulkExporting}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-blue-800/50 hover:bg-blue-800/80 text-blue-200 transition-colors disabled:opacity-50"
            >
              <FileText className="w-3 h-3" />
              Export as Text
            </button>
            <button
              onClick={() => void bulkExport("zip")}
              disabled={bulkExporting}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-purple-800/50 hover:bg-purple-800/80 text-purple-200 transition-colors disabled:opacity-50"
            >
              <Package className="w-3 h-3" />
              Export as ZIP
            </button>
            <div className="relative">
              <button
                onClick={() => setShowBulkFilter(v => !v)}
                className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg bg-gray-700/60 hover:bg-gray-700 text-gray-300 transition-colors"
              >
                <Filter className="w-3 h-3" />
                {bulkDateRange !== "all" ? "Date filtered" : "Date range"}
              </button>
              {showBulkFilter && (
                <div className="absolute left-0 top-full mt-1 z-50 bg-gray-800 border border-gray-700 rounded-xl shadow-2xl w-64 p-3">
                  <p className="text-[10px] text-gray-500 mb-2 uppercase tracking-wide">Date Range</p>
                  {(["all", "30d", "90d", "custom"] as DateRange[]).map(r => (
                    <label key={r} className="flex items-center gap-2 py-1 cursor-pointer text-sm text-gray-300 hover:text-white">
                      <input
                        type="radio"
                        name="dateRange"
                        value={r}
                        checked={bulkDateRange === r}
                        onChange={() => setBulkDateRange(r)}
                        className="accent-emerald-500"
                      />
                      {r === "all" ? "All time" : r === "30d" ? "Last 30 days" : r === "90d" ? "Last 90 days" : "Custom range"}
                    </label>
                  ))}
                  {bulkDateRange === "custom" && (
                    <div className="mt-2 space-y-1.5">
                      <input
                        type="date"
                        value={bulkStartDate}
                        onChange={e => setBulkStartDate(e.target.value)}
                        className="w-full text-xs bg-gray-700 border border-gray-600 rounded-lg px-2 py-1.5 text-white"
                        placeholder="Start date"
                      />
                      <input
                        type="date"
                        value={bulkEndDate}
                        onChange={e => setBulkEndDate(e.target.value)}
                        className="w-full text-xs bg-gray-700 border border-gray-600 rounded-lg px-2 py-1.5 text-white"
                        placeholder="End date"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          <button
            onClick={() => setCheckedKeys(new Set())}
            className="ml-auto text-xs text-gray-500 hover:text-gray-300 flex items-center gap-1 transition-colors"
          >
            <X className="w-3 h-3" />
            Clear
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0">

        {/* ── Thread list panel ── */}
        <div className={cn(
          "flex flex-col border-r border-gray-800 bg-gray-900",
          selected ? "hidden md:flex md:w-72 lg:w-80 shrink-0" : "flex-1 md:w-80 lg:w-96 shrink-0",
        )}>
          {/* Header */}
          <div className="px-4 py-3 border-b border-gray-800" data-tour="rep-link-tracking">
            <div className="flex items-center justify-between mb-3">
              <h1 className="text-base font-bold text-white">Email</h1>
              <div className="flex items-center gap-1.5">
                {syncMsg && <span className="text-[10px] text-gray-500 max-w-[100px] truncate">{syncMsg}</span>}
                <button
                  onClick={syncImap}
                  disabled={syncing}
                  title="Sync IMAP"
                  className="p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-gray-800 transition-colors disabled:opacity-40"
                >
                  <RefreshCw className={cn("w-3.5 h-3.5", syncing && "animate-spin")} />
                </button>
              </div>
            </div>
            <button
              onClick={() => openCompose()}
              className="w-full flex items-center justify-center gap-2 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              <Mail className="w-4 h-4" />
              Compose Email
            </button>
          </div>

          {/* Filter tabs */}
          <div className="flex border-b border-gray-800">
            {(["all", "inbox", "sent"] as Filter[]).map(f => (
              <button
                key={f}
                onClick={() => { setFilter(f); setSelectedKey(null) }}
                className={cn(
                  "flex-1 py-2 text-xs font-medium capitalize transition-colors",
                  filter === f
                    ? "text-white border-b-2 border-emerald-500"
                    : "text-gray-500 hover:text-gray-300",
                )}
              >
                {f === "all" ? "All" : f === "inbox" ? "Inbox" : "Sent"}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="px-3 py-2 border-b border-gray-800">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-gray-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search emails…"
                className="w-full pl-8 pr-7 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-sm text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 transition-colors"
              />
              {searchQuery && (
                <button onClick={() => setSearchQuery("")} className="absolute right-2 top-2 text-gray-500 hover:text-white transition-colors">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {searchQuery.trim() && (
              <p className="text-[11px] text-gray-500 mt-1.5 px-0.5">
                {filteredThreads.length} of {threads.length} match
              </p>
            )}
          </div>

          {/* Select-all row */}
          {filteredThreads.length > 0 && (
            <div className="flex items-center gap-2 px-4 py-1.5 border-b border-gray-800/60 bg-gray-900/80">
              <button
                onClick={toggleAll}
                className="flex items-center gap-1.5 text-[11px] text-gray-500 hover:text-gray-300 transition-colors"
              >
                {allChecked
                  ? <CheckSquare className="w-3.5 h-3.5 text-emerald-500" />
                  : someChecked
                  ? <CheckSquare className="w-3.5 h-3.5 text-emerald-400/60" />
                  : <Square className="w-3.5 h-3.5" />}
                {allChecked ? "Deselect all" : "Select all"}
              </button>
              {checkedKeys.size > 0 && (
                <span className="text-[10px] text-emerald-400 ml-auto">{checkedKeys.size} selected</span>
              )}
            </div>
          )}

          {/* Thread list */}
          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="w-5 h-5 text-gray-600 animate-spin" />
              </div>
            ) : filteredThreads.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
                <Mail className="w-10 h-10 text-gray-700 mb-3" />
                <p className="text-gray-500 text-sm">No emails yet</p>
                <button
                  onClick={() => openCompose()}
                  className="mt-3 text-xs text-emerald-500 hover:text-emerald-400"
                >
                  Compose your first email →
                </button>
              </div>
            ) : (
              <ul>
                {filteredThreads.map(t => (
                  <ThreadRow
                    key={t.key}
                    thread={t}
                    isSelected={selectedKey === t.key}
                    isChecked={checkedKeys.has(t.key)}
                    onClick={() => selectThread(t)}
                    onToggle={() => toggleKey(t.key)}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* ── Thread detail panel ── */}
        <div className={cn("flex-1 flex flex-col min-h-0", !selected && "hidden md:flex")}>
          {selected ? (
            <ThreadDetail
              thread={selected}
              onBack={() => setSelectedKey(null)}
              onReplySuccess={load}
              onEmailAction={load}
              onForward={handleForward}
            />
          ) : (
            <div className="flex flex-col items-center justify-center flex-1 text-center px-8">
              <div className="w-16 h-16 rounded-full bg-gray-800 flex items-center justify-center mb-4">
                <Mail className="w-7 h-7 text-gray-600" />
              </div>
              <p className="text-gray-500 text-sm">Select a conversation to read it</p>
            </div>
          )}
        </div>
      </div>

      {composing && (
        <ComposeModal
          templates={templates}
          contacts={contacts}
          initialBody={composeInitial?.body}
          initialSubject={composeInitial?.subject}
          onClose={() => { setComposing(false); setComposeInitial(null) }}
          onSent={() => { setComposing(false); setComposeInitial(null); void load() }}
        />
      )}
    </div>
  )
}

// ─── Thread row ───────────────────────────────────────────────────────────────

function ThreadRow({ thread, isSelected, isChecked, onClick, onToggle }: {
  thread:     Thread
  isSelected: boolean
  isChecked:  boolean
  onClick:    () => void
  onToggle:   () => void
}) {
  const preview = thread.lastEmail.bodyText.trim().slice(0, 80)
  const isSent  = thread.lastEmail.direction === "sent"

  return (
    <li
      className={cn(
        "flex items-start gap-2 px-3 py-3 cursor-pointer border-b border-gray-800/60 transition-colors group",
        isSelected
          ? "bg-emerald-600/20 border-l-2 border-l-emerald-500"
          : "hover:bg-gray-800/50 border-l-2 border-l-transparent",
      )}
    >
      {/* Checkbox — visible on hover or when checked */}
      <button
        onClick={e => { e.stopPropagation(); onToggle() }}
        className={cn(
          "shrink-0 mt-2.5 transition-opacity",
          isChecked ? "opacity-100" : "opacity-0 group-hover:opacity-100",
        )}
        title={isChecked ? "Deselect" : "Select"}
      >
        {isChecked
          ? <CheckSquare className="w-4 h-4 text-emerald-500" />
          : <Square className="w-4 h-4 text-gray-600" />}
      </button>

      <div className="flex items-start gap-2 flex-1 min-w-0" onClick={onClick}>
        <div className={cn(
          "shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold",
          isSent ? "bg-emerald-900/60 text-emerald-300" : "bg-blue-900/40 text-blue-300",
        )}>
          {thread.contactName.charAt(0).toUpperCase()}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2 mb-0.5">
            <span className={cn(
              "text-sm truncate",
              thread.hasUnread ? "text-white font-semibold" : "text-gray-300 font-medium",
            )}>
              {thread.contactName}
              {thread.companyName && (
                <span className="font-normal text-gray-500"> · {thread.companyName}</span>
              )}
            </span>
            <span className="text-[10px] text-gray-600 shrink-0">{formatDate(thread.lastEmail.sentAt)}</span>
          </div>
          <p className={cn("text-xs truncate mb-0.5", thread.hasUnread ? "text-gray-200" : "text-gray-500")}>
            {thread.subject || "(no subject)"}
          </p>
          <div className="flex items-center gap-2">
            <p className="text-[11px] text-gray-600 truncate flex-1">{preview}</p>
            {thread.lastSentOpenedAt ? (
              <span
                className="text-[10px] flex items-center gap-0.5 text-emerald-500 shrink-0"
                title={`Est. open — pixel fired ${thread.lastSentOpenCount > 1 ? `${thread.lastSentOpenCount}× · ` : ""}last ${new Date(thread.lastSentOpenedAt).toLocaleDateString()}. May include preview tools.`}
              >
                <Eye className="w-3 h-3" />
                {thread.lastSentOpenCount > 1 ? thread.lastSentOpenCount : ""}
              </span>
            ) : thread.emails.some(e => e.direction === "sent") ? (
              <span title="Not opened yet"><EyeOff className="w-3 h-3 text-gray-700 shrink-0" /></span>
            ) : null}
            {thread.lastSentStage != null && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-800 text-gray-500 shrink-0">
                S{thread.lastSentStage}
              </span>
            )}
          </div>
        </div>

        {thread.hasUnread && (
          <div className="shrink-0 mt-2 w-2 h-2 rounded-full bg-emerald-500" />
        )}
      </div>
    </li>
  )
}

// ─── Thread detail ────────────────────────────────────────────────────────────

// ─── Tour Engagement ──────────────────────────────────────────────────────────

interface TourEngagementData {
  hasEngagement:    boolean
  linkClicked:      boolean
  linkClickedAt:    string | null
  tourStarted:      boolean
  industrySelected: string | null
  stepsCompleted:   number
  totalSteps:       number
  tourCompleted:    boolean
  activeTimeSec:    number
  ctaClicked:       string | null
  ctaClickedLabel:  string | null
}

function fmtActiveSec(sec: number): string {
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s > 0 ? `${m}m ${s}s` : `${m}m`
}

function fmtRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const days = Math.floor(diff / 86400000)
  if (days === 0) return "today"
  if (days === 1) return "yesterday"
  if (days < 30) return `${days}d ago`
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" })
}

function TourEngagementBanner({ emailIds }: { emailIds: string[] }) {
  const [data, setData] = useState<TourEngagementData | null>(null)
  const ids = emailIds.join(",")

  useEffect(() => {
    if (!ids) return
    fetch(`/api/super-admin/crm/tour-engagement?emailIds=${ids}`)
      .then(r => r.json() as Promise<TourEngagementData>)
      .then(d => { if (d.hasEngagement) setData(d) })
      .catch(() => {})
  }, [ids])

  if (!data) return null

  const pctSteps = data.totalSteps > 0
    ? Math.round((data.stepsCompleted / data.totalSteps) * 100)
    : 0

  return (
    <div className="px-5 pt-3 shrink-0">
      <div className="bg-indigo-950/40 border border-indigo-700/40 rounded-xl p-4">
        {/* Header */}
        <div className="flex items-center gap-2 mb-3">
          <BarChart2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span className="text-xs font-semibold text-indigo-300 uppercase tracking-wide">Tour Engagement</span>
        </div>

        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
          {/* Link Clicked */}
          <div className="flex items-start gap-1.5">
            <MousePointerClick className="w-3 h-3 text-gray-500 mt-0.5 shrink-0" />
            <div>
              <span className="text-gray-500">Link Clicked</span>
              <span className={`ml-1.5 font-medium ${data.linkClicked ? "text-emerald-400" : "text-gray-600"}`}>
                {data.linkClicked ? "Yes" : "No"}
              </span>
              {data.linkClickedAt && (
                <span className="text-gray-600 ml-1">· {fmtRelative(data.linkClickedAt)}</span>
              )}
            </div>
          </div>

          {/* Tour Started */}
          <div className="flex items-start gap-1.5">
            <Footprints className="w-3 h-3 text-gray-500 mt-0.5 shrink-0" />
            <div>
              <span className="text-gray-500">Tour Started</span>
              <span className={`ml-1.5 font-medium ${data.tourStarted ? "text-emerald-400" : "text-gray-600"}`}>
                {data.tourStarted ? "Yes" : "No"}
              </span>
            </div>
          </div>

          {/* Industry */}
          {data.tourStarted && (
            <div className="flex items-start gap-1.5">
              <MapPin className="w-3 h-3 text-gray-500 mt-0.5 shrink-0" />
              <div>
                <span className="text-gray-500">Industry</span>
                <span className="ml-1.5 font-medium text-gray-200">
                  {data.industrySelected ?? "—"}
                </span>
              </div>
            </div>
          )}

          {/* Steps */}
          {data.tourStarted && (
            <div className="flex items-start gap-1.5">
              <BarChart2 className="w-3 h-3 text-gray-500 mt-0.5 shrink-0" />
              <div>
                <span className="text-gray-500">Steps</span>
                <span className="ml-1.5 font-medium text-gray-200">
                  {data.stepsCompleted} of {data.totalSteps}
                </span>
                {data.totalSteps > 0 && (
                  <span className="text-gray-600 ml-1">({pctSteps}%)</span>
                )}
              </div>
            </div>
          )}

          {/* Tour Completed */}
          {data.tourStarted && (
            <div className="flex items-start gap-1.5">
              <CheckCircle2 className="w-3 h-3 text-gray-500 mt-0.5 shrink-0" />
              <div>
                <span className="text-gray-500">Completed</span>
                <span className={`ml-1.5 font-medium ${data.tourCompleted ? "text-emerald-400" : "text-gray-500"}`}>
                  {data.tourCompleted ? "Yes" : "No"}
                </span>
              </div>
            </div>
          )}

          {/* Active Time */}
          {data.activeTimeSec > 0 && (
            <div className="flex items-start gap-1.5">
              <Clock className="w-3 h-3 text-gray-500 mt-0.5 shrink-0" />
              <div>
                <span className="text-gray-500">Active Time</span>
                <span className="ml-1.5 font-medium text-gray-200">{fmtActiveSec(data.activeTimeSec)}</span>
              </div>
            </div>
          )}

          {/* CTA */}
          {data.tourStarted && (
            <div className="flex items-start gap-1.5 col-span-2">
              <MousePointerClick className="w-3 h-3 text-gray-500 mt-0.5 shrink-0" />
              <div>
                <span className="text-gray-500">CTA Clicked</span>
                <span className={`ml-1.5 font-medium ${data.ctaClickedLabel ? "text-amber-400" : "text-gray-600"}`}>
                  {data.ctaClickedLabel ?? "None"}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────

function ThreadDetail({ thread, onBack, onReplySuccess, onEmailAction, onForward }: {
  thread:         Thread
  onBack:         () => void
  onReplySuccess: () => void
  onEmailAction?: () => void
  onForward?:     (body: string, subject: string) => void
}) {
  const [expanded,        setExpanded]        = useState<Record<string, boolean>>({})
  const [replyText,       setReplyText]       = useState("")
  const [sending,         setSending]         = useState(false)
  const [error,           setError]           = useState("")
  const [reminderEmailId, setReminderEmailId] = useState<string | null>(null)
  const [savingReminder,  setSavingReminder]  = useState(false)
  const [customDays,      setCustomDays]      = useState("")
  const [showCustom,      setShowCustom]      = useState(false)
  const [sentimentMap,    setSentimentMap]    = useState<Record<string, string | null>>({})
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const last = thread.emails[thread.emails.length - 1]
    if (last) setExpanded({ [last.id]: true })
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [thread.key])

  async function classifySentiment(emailId: string, value: string | null) {
    const prev = sentimentMap[emailId] ?? thread.emails.find(e => e.id === emailId)?.sentiment ?? null
    setSentimentMap(m => ({ ...m, [emailId]: value }))
    try {
      await fetch(`/api/sales/emails/${emailId}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ action: "set_sentiment", sentiment: value }),
      })
    } catch {
      setSentimentMap(m => ({ ...m, [emailId]: prev }))
    }
  }

  async function sendReply() {
    if (!replyText.trim()) return
    setSending(true); setError("")
    const last     = thread.emails[thread.emails.length - 1]!
    const replyTo  = last.direction === "received" ? last.fromAddress : last.toAddress
    const bodyHtml = `<p>${replyText.replace(/\n/g, "<br>")}</p>`
    try {
      const res = await fetch("/api/super-admin/crm/emails", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
          to:         replyTo,
          subject:    `Re: ${thread.subject}`,
          bodyHtml,
          inReplyTo:  last.messageId,
          threadId:   thread.key,
          demoCallId: thread.demoCallId,
        }),
      })
      if (!res.ok) {
        const d  = await res.json().catch(() => ({})) as { error?: string }
        setError(d.error ?? `Error ${res.status}`); return
      }
      setReplyText("")
      onReplySuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error")
    } finally {
      setSending(false)
    }
  }

  async function setReminderDays(emailId: string, days: number) {
    setSavingReminder(true)
    const due = new Date()
    due.setDate(due.getDate() + days)
    await fetch(`/api/sales/emails/${emailId}`, {
      method:  "PATCH",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ action: "set_followup", followUpDate: due.toISOString().split("T")[0] }),
    })
    setSavingReminder(false)
    setReminderEmailId(null)
    setShowCustom(false)
    setCustomDays("")
    onReplySuccess()
  }

  async function markReminderDone(emailId: string) {
    await fetch(`/api/sales/emails/${emailId}`, {
      method:  "PATCH",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({ action: "mark_followup_done" }),
    })
    onReplySuccess()
  }

  const lastEmail    = thread.emails[thread.emails.length - 1]!
  const replyAddr    = lastEmail.direction === "received" ? lastEmail.fromAddress : lastEmail.toAddress
  const sentEmailIds = thread.emails.filter(e => e.direction === "sent").map(e => e.id)

  const threadEmailsForExport = thread.emails.map(e => ({
    direction:   e.direction,
    fromAddress: e.fromAddress,
    toAddress:   e.toAddress,
    subject:     e.subject,
    bodyText:    e.bodyText ?? "",
    sentAt:      e.sentAt,
  }))

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-5 py-3.5 border-b border-gray-800 shrink-0">
        <button
          onClick={onBack}
          className="md:hidden p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-gray-800 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-white truncate">{thread.subject || "(no subject)"}</h2>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-xs text-gray-500 truncate">{thread.contactName}</span>
            {thread.prospect ? (
              <Link
                href={`/sales/prospects/${thread.prospect.id}`}
                className="text-[10px] text-emerald-400 hover:text-emerald-300 transition-colors shrink-0"
              >
                View Prospect →
              </Link>
            ) : thread.demoCall ? (
              <Link
                href={`/super-admin/crm/demo-calls/${thread.demoCall.id}`}
                className="text-[10px] text-emerald-400 hover:text-emerald-300 transition-colors shrink-0"
              >
                View full contact →
              </Link>
            ) : null}
          </div>
        </div>
        <span className="text-xs text-gray-600 shrink-0">
          {thread.emails.length} email{thread.emails.length !== 1 ? "s" : ""}
        </span>
      </div>

      {/* Tour engagement (lazy loaded — only shown when a tracked link was clicked) */}
      <TourEngagementBanner emailIds={sentEmailIds} />

      {/* Email list */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
        {thread.emails.map(email => {
          const isOpen  = expanded[email.id] ?? false
          const isSent  = email.direction === "sent"
          const sender  = isSent ? "You" : (email.demoCall?.contactName ?? parseDisplayName(email.fromAddress))
          const hasReminder  = email.followUpDate !== null
          const reminderDone = email.followUpDoneAt !== null
          const reminderOverdue = hasReminder && !reminderDone && new Date(email.followUpDate!) < new Date()

          return (
            <div key={email.id} className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <div
                className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-800/40 transition-colors"
                onClick={() => setExpanded(p => ({ ...p, [email.id]: !p[email.id] }))}
              >
                <div className={cn(
                  "shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold",
                  isSent ? "bg-emerald-900/60 text-emerald-300" : "bg-blue-900/40 text-blue-300",
                )}>
                  {sender.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-gray-200">{sender}</span>
                    {isSent
                      ? <ArrowUpRight  className="w-3 h-3 text-emerald-400" />
                      : <ArrowDownLeft className="w-3 h-3 text-blue-400" />}
                    {hasReminder && !reminderDone && (
                      <span className={cn(
                        "text-[10px] px-1.5 py-0.5 rounded-full font-medium",
                        reminderOverdue ? "bg-red-900/40 text-red-400" : "bg-yellow-900/30 text-yellow-400",
                      )}>
                        {reminderOverdue ? "reminder overdue" : `reminder ${new Date(email.followUpDate!).toLocaleDateString()}`}
                      </span>
                    )}
                    {reminderDone && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium bg-green-900/30 text-green-500">
                        reminder done
                      </span>
                    )}
                    {isSent && (
                      email.openedAt ? (
                        <span
                          className="text-[10px] flex items-center gap-1 px-1.5 py-0.5 rounded-full font-medium bg-emerald-900/40 text-emerald-400"
                          title={`Estimated open — pixel fired ${new Date(email.openedAt).toLocaleString()}${email.openCount > 1 ? ` · last ${new Date(email.lastOpenedAt!).toLocaleString()}` : ""}. May include email preview tools.`}
                        >
                          <Eye className="w-2.5 h-2.5" />
                          {email.openCount > 1 ? `Est. Open ${email.openCount}×` : "Est. Open"}
                        </span>
                      ) : (
                        <span className="text-[10px] flex items-center gap-1 text-gray-600">
                          <EyeOff className="w-2.5 h-2.5" />
                          Not opened
                        </span>
                      )
                    )}
                    {!isOpen && (
                      <span className="text-xs text-gray-600 truncate max-w-48">{email.bodyText.slice(0, 60)}</span>
                    )}
                  </div>
                  <p className="text-[10px] text-gray-600">
                    {isSent ? `To: ${email.toAddress}` : `From: ${email.fromAddress}`}
                    <span className="mx-1">·</span>
                    {new Date(email.sentAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
                <EmailActionMenu
                  emailId={email.id}
                  threadKey={thread.key}
                  subject={email.subject}
                  isArchived={email.isArchived ?? false}
                  onSuccess={() => { onEmailAction?.(); onReplySuccess() }}
                  onForward={onForward}
                  threadEmails={threadEmailsForExport}
                />
              </div>

              {isOpen && (
                <div className="px-4 pb-4 pt-1 border-t border-gray-800">
                  {email.bodyHtml ? (
                    <div
                      className="text-sm text-gray-300 leading-relaxed [&_a]:text-emerald-400 [&_ul]:list-disc [&_ul]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:border-gray-600 [&_blockquote]:pl-3 [&_blockquote]:text-gray-600 max-w-none"
                      dangerouslySetInnerHTML={{ __html: email.bodyHtml }}
                    />
                  ) : (
                    <pre className="text-sm text-gray-300 whitespace-pre-wrap leading-relaxed">{email.bodyText}</pre>
                  )}

                  {/* Sentiment classification — only on received emails */}
                  {!isSent && (() => {
                    const current = sentimentMap[email.id] !== undefined ? sentimentMap[email.id] : email.sentiment
                    return (
                      <div className="flex items-center gap-2 mt-4 flex-wrap">
                        <span className="text-[10px] text-gray-600 uppercase tracking-wider font-medium">Reply tone:</span>
                        {(["positive", "neutral", "negative"] as const).map(v => {
                          const isActive = current === v
                          const styles: Record<string, string> = {
                            positive: isActive ? "bg-emerald-700 text-white border-emerald-600" : "bg-gray-800 text-gray-400 border-gray-700 hover:border-emerald-700 hover:text-emerald-300",
                            neutral:  isActive ? "bg-gray-600 text-white border-gray-500"   : "bg-gray-800 text-gray-400 border-gray-700 hover:border-gray-500 hover:text-gray-200",
                            negative: isActive ? "bg-red-800 text-white border-red-700"      : "bg-gray-800 text-gray-400 border-gray-700 hover:border-red-700 hover:text-red-300",
                          }
                          const labels: Record<string, string> = { positive: "👍 Positive", neutral: "😐 Neutral", negative: "👎 Negative" }
                          return (
                            <button
                              key={v}
                              onClick={() => void classifySentiment(email.id, isActive ? null : v)}
                              className={`text-xs px-2.5 py-1 rounded-lg border transition-colors ${styles[v]}`}
                            >
                              {labels[v]}
                            </button>
                          )
                        })}
                        {current && (
                          <span className="text-[10px] text-gray-600 ml-1">click again to clear</span>
                        )}
                      </div>
                    )
                  })()}

                  {/* Reminder controls — only on sent emails */}
                  {isSent && (
                    <div className="flex items-center gap-2 mt-4 flex-wrap">
                      {!hasReminder ? (
                        reminderEmailId === email.id ? (
                          <>
                            <span className="text-xs text-gray-500">Remind in:</span>
                            {[3, 5, 7, 14, 30].map(d => (
                              <button
                                key={d}
                                onClick={() => setReminderDays(email.id, d)}
                                disabled={savingReminder}
                                className="text-xs px-2.5 py-1.5 bg-yellow-900/40 hover:bg-yellow-800/60 border border-yellow-800/50 text-yellow-300 rounded-lg transition-colors disabled:opacity-50"
                              >
                                {d}d
                              </button>
                            ))}
                            {showCustom ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min="1"
                                  max="365"
                                  value={customDays}
                                  onChange={e => setCustomDays(e.target.value)}
                                  placeholder="days"
                                  className="w-16 text-xs bg-gray-800 border border-gray-700 rounded-lg px-2 py-1.5 text-white"
                                />
                                <button
                                  onClick={() => { const d = parseInt(customDays); if (d > 0) void setReminderDays(email.id, d) }}
                                  disabled={savingReminder || !customDays}
                                  className="text-xs px-2 py-1.5 bg-yellow-700/60 hover:bg-yellow-700 text-yellow-200 rounded-lg disabled:opacity-50"
                                >
                                  Set
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => setShowCustom(true)}
                                className="text-xs px-2.5 py-1.5 bg-gray-800 hover:bg-gray-700 text-gray-400 rounded-lg transition-colors"
                              >
                                Custom
                              </button>
                            )}
                            <button onClick={() => { setReminderEmailId(null); setShowCustom(false) }} className="text-gray-500 hover:text-white ml-1">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => setReminderEmailId(email.id)}
                            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white transition-colors"
                          >
                            <Calendar className="w-3.5 h-3.5" />
                            Set Reminder
                          </button>
                        )
                      ) : !reminderDone ? (
                        <button
                          onClick={() => markReminderDone(email.id)}
                          className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-green-900/40 hover:bg-green-900/70 text-green-400 hover:text-green-300 transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Mark Reminder Done
                        </button>
                      ) : (
                        <span className="flex items-center gap-1.5 text-xs text-green-600">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Reminder done
                        </span>
                      )}
                      {hasReminder && !reminderDone && (
                        <span className="flex items-center gap-1 text-xs text-gray-600">
                          <Clock className="w-3 h-3" />
                          Due {new Date(email.followUpDate!).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      {/* Reply composer */}
      <div className="shrink-0 border-t border-gray-800 bg-gray-950 px-5 py-4">
        <p className="text-[10px] text-gray-600 mb-2">Reply to {replyAddr}</p>
        {error && <p className="text-xs text-red-400 mb-2">{error}</p>}
        <div className="flex items-end gap-3">
          <textarea
            value={replyText}
            onChange={e => setReplyText(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && e.metaKey) void sendReply() }}
            rows={3}
            placeholder="Write a reply… (⌘Enter to send)"
            className="flex-1 bg-gray-900 border border-gray-700 rounded-xl px-3 py-2.5 text-sm text-white placeholder-gray-600 resize-none focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            onClick={sendReply}
            disabled={sending || !replyText.trim()}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-sm font-medium rounded-xl transition-colors shrink-0"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Send
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Compose modal ────────────────────────────────────────────────────────────

function ComposeModal({ templates, contacts, initialBody, initialSubject, onClose, onSent }: {
  templates:      Template[]
  contacts:       Contact[]
  initialBody?:   string
  initialSubject?: string
  onClose:        () => void
  onSent:         () => void
}) {
  const [to,             setTo]             = useState("")
  const [subject,        setSubject]        = useState(initialSubject ?? "")
  const [body,           setBody]           = useState(initialBody ?? "")
  const [sending,        setSending]        = useState(false)
  const [error,          setError]          = useState("")
  const [showTpl,        setShowTpl]        = useState(false)
  const [showContacts,   setShowContacts]   = useState(false)
  const [abEnabled,      setAbEnabled]      = useState(false)
  const [abCampaignId,   setAbCampaignId]   = useState<string | null>(null)
  const [abVariant,      setAbVariant]      = useState<string | null>(null)
  const [abCampaigns,    setAbCampaigns]    = useState<Array<{ id: string; name: string; variants: Array<{ label: string; subject: string; body: string }> }>>([])
  const [abLoading,      setAbLoading]      = useState(false)
  const [insertingLink,  setInsertingLink]  = useState(false)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  function enableAbTesting() {
    setAbEnabled(true)
    if (abCampaigns.length === 0) {
      setAbLoading(true)
      fetch("/api/sales/ab-tests")
        .then(r => r.json())
        .then((data: Array<{ id: string; name: string; variants: Array<{ label: string; subject: string; body: string }> }>) => setAbCampaigns(data ?? []))
        .catch(() => null)
        .finally(() => setAbLoading(false))
    }
  }

  function selectAbVariant(campaignId: string, variant: string) {
    setAbCampaignId(campaignId)
    setAbVariant(variant)
    const campaign = abCampaigns.find(c => c.id === campaignId)
    const vData = campaign?.variants.find(v => v.label === variant)
    if (vData) {
      setSubject(vData.subject)
      setBody(vData.body)
    }
  }

  const filteredContacts = contacts.filter(c =>
    to.length >= 1 && (
      c.contactName.toLowerCase().includes(to.toLowerCase()) ||
      c.contactEmail.toLowerCase().includes(to.toLowerCase()) ||
      c.companyName.toLowerCase().includes(to.toLowerCase())
    )
  ).slice(0, 6)

  function applyTemplate(t: Template) {
    setSubject(t.subject)
    setBody(t.body)
    setShowTpl(false)
  }

  async function insertTrackedLink(destination: string) {
    setInsertingLink(true)
    try {
      const res  = await fetch("/api/sales/demo-link/create", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ email: to.trim() || null, destination }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string }
        setError(err.error ?? "Failed to generate tracked link")
        return
      }
      const { url } = await res.json() as { url: string }
      const ta = bodyRef.current
      if (ta) {
        const start = ta.selectionStart ?? body.length
        const end   = ta.selectionEnd   ?? body.length
        const next  = body.slice(0, start) + url + body.slice(end)
        setBody(next)
        // Restore cursor after the inserted URL
        setTimeout(() => {
          ta.selectionStart = start + url.length
          ta.selectionEnd   = start + url.length
          ta.focus()
        }, 0)
      } else {
        setBody(b => b ? `${b}\n\n${url}` : url)
      }
    } finally {
      setInsertingLink(false)
    }
  }

  function insertDemoLink() { return insertTrackedLink("/demo") }
  function insertWebsiteLink() { return insertTrackedLink("https://getrelay.software/") }

  async function handleSend() {
    if (!to.trim() || !subject.trim() || !body.trim()) {
      setError("To, Subject, and Body are required.")
      return
    }
    setSending(true); setError("")
    const bodyHtml = `<p>${body.replace(/\n\n/g, "</p><p>").replace(/\n/g, "<br>")}</p>`
    try {
      const payload: Record<string, unknown> = { to: to.trim(), subject: subject.trim(), bodyHtml }
      if (abEnabled && abCampaignId && abVariant) {
        payload.abTestCampaignId = abCampaignId
        payload.abTestGroup      = abVariant
      }
      const res = await fetch("/api/super-admin/crm/emails", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(payload),
      })
      if (!res.ok) {
        const d  = await res.json().catch(() => ({})) as { error?: string }
        setError(d.error ?? `Error ${res.status}`); return
      }
      onSent()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error")
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-800">
          <h2 className="text-sm font-semibold text-white">{initialBody ? "Forward Email Thread" : "New Email"}</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 space-y-3 border-b border-gray-800">
          {/* To */}
          <div className="relative">
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500 w-12 shrink-0">To</span>
              <input
                value={to}
                onChange={e => { setTo(e.target.value); setShowContacts(true) }}
                onFocus={() => setShowContacts(true)}
                onBlur={() => setTimeout(() => setShowContacts(false), 150)}
                placeholder="Email address or search contacts…"
                className="flex-1 bg-transparent text-sm text-white outline-none placeholder-gray-600"
              />
              {to && (
                <button onClick={() => { setTo(""); setShowContacts(false) }} className="text-gray-600 hover:text-white">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {showContacts && filteredContacts.length > 0 && (
              <div className="absolute left-14 right-0 top-full mt-1 bg-gray-800 border border-gray-700 rounded-xl shadow-xl z-10 overflow-hidden">
                {filteredContacts.map(c => (
                  <button
                    key={c.id}
                    onMouseDown={() => { setTo(c.contactEmail); setShowContacts(false) }}
                    className="w-full text-left flex items-center gap-2.5 px-3 py-2.5 hover:bg-gray-700 transition-colors border-b border-gray-700 last:border-0"
                  >
                    <div className="w-7 h-7 rounded-full bg-emerald-900/60 text-emerald-300 text-xs font-bold flex items-center justify-center shrink-0">
                      {c.contactName.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-white truncate">{c.contactName}</p>
                      <p className="text-xs text-gray-500 truncate">{c.contactEmail} · {c.companyName}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Subject */}
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500 w-12 shrink-0">Subject</span>
            <input
              value={subject}
              onChange={e => setSubject(e.target.value)}
              placeholder="Email subject"
              className="flex-1 bg-transparent text-sm text-white outline-none placeholder-gray-600"
            />
          </div>
        </div>

        {/* Templates + A/B testing */}
        {!initialBody && (
          <div className="px-5 py-2 border-b border-gray-800 space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative">
                <button
                  onClick={() => setShowTpl(v => !v)}
                  className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white transition-colors"
                >
                  Templates
                  <ChevronDown className="w-3 h-3" />
                </button>
                {showTpl && (
                  <div className="absolute left-0 top-full mt-1 w-64 bg-gray-800 border border-gray-700 rounded-xl shadow-xl z-10 overflow-hidden">
                    {templates.length === 0 ? (
                      <p className="text-xs text-gray-500 px-4 py-3">
                        No templates.{" "}
                        <Link href="/super-admin/crm/settings" className="text-emerald-400 hover:underline">
                          Add one in CRM Settings.
                        </Link>
                      </p>
                    ) : (
                      templates.map(t => (
                        <button
                          key={t.id}
                          onClick={() => applyTemplate(t)}
                          className="w-full text-left px-4 py-2.5 text-sm text-gray-200 hover:bg-gray-700 border-b border-gray-700 last:border-0"
                        >
                          {t.name}
                          <p className="text-xs text-gray-500 mt-0.5 truncate">{t.subject}</p>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
              {!abEnabled && (
                <button
                  onClick={enableAbTesting}
                  className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-emerald-400 transition-colors"
                >
                  <FlaskConical className="w-3 h-3" />
                  A/B Test
                </button>
              )}
              <button
                onClick={() => void insertDemoLink()}
                disabled={insertingLink}
                className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-blue-400 disabled:opacity-50 transition-colors"
              >
                {insertingLink ? <Loader2 className="w-3 h-3 animate-spin" /> : <MousePointerClick className="w-3 h-3" />}
                Insert Demo Link
              </button>
              <button
                onClick={() => void insertWebsiteLink()}
                disabled={insertingLink}
                className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-purple-400 disabled:opacity-50 transition-colors"
              >
                {insertingLink ? <Loader2 className="w-3 h-3 animate-spin" /> : <MousePointerClick className="w-3 h-3" />}
                Insert Website Link
              </button>
            </div>

            {/* A/B panel */}
            {abEnabled && (
              <div className="bg-gray-800/60 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                    <FlaskConical className="w-3 h-3" />
                    A/B Testing
                  </span>
                  <button onClick={() => { setAbEnabled(false); setAbCampaignId(null); setAbVariant(null) }} className="text-gray-500 hover:text-white">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {abLoading ? (
                  <div className="flex items-center gap-2 text-xs text-gray-500">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Loading campaigns...
                  </div>
                ) : abCampaigns.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    No A/B campaigns.{" "}
                    <Link href="/sales/outreach/ab-tests" className="text-emerald-400 hover:underline">
                      Create one first.
                    </Link>
                  </p>
                ) : (
                  <div className="space-y-2">
                    <select
                      value={abCampaignId ?? ""}
                      onChange={e => { setAbCampaignId(e.target.value || null); setAbVariant(null) }}
                      className="w-full text-xs bg-gray-700 border border-gray-600 rounded-lg px-2.5 py-1.5 text-gray-200 focus:outline-none"
                    >
                      <option value="">Select campaign...</option>
                      {abCampaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    {abCampaignId && (() => {
                      const campaign = abCampaigns.find(c => c.id === abCampaignId)
                      if (!campaign) return null
                      return (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] text-gray-500">Variant:</span>
                          {campaign.variants.map((v, i) => (
                            <button
                              key={v.label}
                              onClick={() => selectAbVariant(abCampaignId, v.label)}
                              className={`text-xs px-3 py-1 rounded-full font-semibold transition-colors ${
                                abVariant === v.label
                                  ? "text-white"
                                  : "bg-gray-700 text-gray-300 hover:bg-gray-600"
                              }`}
                              style={abVariant === v.label ? { backgroundColor: ["#3b82f6","#10b981","#f59e0b","#ef4444"][i] } : undefined}
                            >
                              {v.label}
                            </button>
                          ))}
                        </div>
                      )
                    })()}
                    {abVariant && (
                      <p className="text-[10px] text-gray-500">
                        Subject and body filled from variant {abVariant}. Edit freely — the variant tag will be appended.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <textarea
          ref={bodyRef}
          value={body}
          onChange={e => setBody(e.target.value)}
          placeholder={initialBody ? "" : "Write your email…"}
          rows={8}
          className="flex-1 px-5 py-4 bg-transparent text-sm text-gray-200 placeholder-gray-600 resize-none outline-none leading-relaxed"
        />

        {/* Footer */}
        <div className="px-5 py-3 border-t border-gray-800 flex items-center gap-3">
          {error ? (
            <p className="text-xs text-red-400 flex-1">{error}</p>
          ) : (
            <p className="text-xs text-gray-600 flex-1">Sends from will@getrelay.software</p>
          )}
          <button onClick={onClose} className="text-xs text-gray-500 hover:text-gray-300 px-3 py-1.5">
            Cancel
          </button>
          <button
            onClick={handleSend}
            disabled={sending}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            {sending ? "Sending…" : "Send Email"}
          </button>
        </div>
      </div>
    </div>
  )
}
