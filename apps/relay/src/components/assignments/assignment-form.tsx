"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Plus, X } from "lucide-react"

interface SelectOption { id: string; name?: string; title?: string; role?: string }

interface Props {
  users:      { id: string; name: string; role: string }[]
  issues:     SelectOption[]
  assets:     SelectOption[]
  vendors:    SelectOption[]
  sops:       SelectOption[]
  templates?: { id: string; name: string }[]
  initial?: {
    title?: string; description?: string; priority?: string; assigneeId?: string
    startDate?: string; dueDate?: string; linkedIssueId?: string; linkedAssetId?: string
    linkedVendorId?: string; linkedSopId?: string; notes?: string
    requiresCompletionNote?: boolean; requiresCompletionPhoto?: boolean
    approvalRequired?: boolean
  }
  editId?: string
}

const PRIORITIES = ["low", "medium", "high", "critical"] as const

export function AssignmentForm({ users, issues, assets, vendors, sops, templates, initial, editId }: Props) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError]   = useState("")

  const [form, setForm] = useState({
    title:          initial?.title          ?? "",
    description:    initial?.description    ?? "",
    priority:       initial?.priority       ?? "medium",
    assigneeId:     initial?.assigneeId     ?? "",
    startDate:      initial?.startDate      ?? "",
    dueDate:        initial?.dueDate        ?? "",
    linkedIssueId:  initial?.linkedIssueId  ?? "",
    linkedAssetId:  initial?.linkedAssetId  ?? "",
    linkedVendorId: initial?.linkedVendorId ?? "",
    linkedSopId:    initial?.linkedSopId    ?? "",
    notes:          initial?.notes          ?? "",
    requiresCompletionNote:  initial?.requiresCompletionNote  ?? false,
    requiresCompletionPhoto: initial?.requiresCompletionPhoto ?? false,
    approvalRequired:        initial?.approvalRequired        ?? false,
    templateId:     "",
  })

  const [participantIds, setParticipantIds] = useState<string[]>([])
  const [subtasks, setSubtasks]             = useState<string[]>([])
  const [newSubtask, setNewSubtask]         = useState("")

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(p => ({ ...p, [k]: e.target.value }))

  const setCheck = (k: "requiresCompletionNote" | "requiresCompletionPhoto" | "approvalRequired") =>
    (e: React.ChangeEvent<HTMLInputElement>) => setForm(p => ({ ...p, [k]: e.target.checked }))

  function addSubtask() {
    if (!newSubtask.trim()) return
    setSubtasks(p => [...p, newSubtask.trim()])
    setNewSubtask("")
  }

  function removeSubtask(i: number) { setSubtasks(p => p.filter((_, j) => j !== i)) }

  function toggleParticipant(id: string) {
    setParticipantIds(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id])
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError("")
    try {
      const body = {
        ...form,
        linkedIssueId:  form.linkedIssueId  || undefined,
        linkedAssetId:  form.linkedAssetId  || undefined,
        linkedVendorId: form.linkedVendorId || undefined,
        linkedSopId:    form.linkedSopId    || undefined,
        startDate:      form.startDate      || undefined,
        dueDate:        form.dueDate        || undefined,
        description:    form.description    || undefined,
        notes:          form.notes          || undefined,
        templateId:     form.templateId     || undefined,
        participantIds: participantIds.length > 0 ? participantIds : undefined,
        subtasks:       subtasks.length > 0 ? subtasks.map((t, i) => ({ title: t, sortOrder: i })) : undefined,
      }

      const url    = editId ? `/api/assignments/${editId}` : "/api/assignments"
      const method = editId ? "PATCH" : "POST"
      const res    = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const json   = await res.json() as { assignment?: { id: string }; error?: string }
      if (!res.ok) { setError(json.error ?? "Failed to save"); return }
      router.push(`/assignments/${json.assignment?.id ?? ""}`)
      router.refresh()
    } catch {
      setError("Network error")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Title *</label>
        <input
          value={form.title} onChange={set("title")} required
          placeholder="What needs to be done?"
          className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Description</label>
        <textarea
          value={form.description} onChange={set("description")} rows={3}
          placeholder="Additional details..."
          className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Assignee *</label>
          <select
            value={form.assigneeId} onChange={set("assigneeId")} required
            className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">Select person...</option>
            {users.map(u => (
              <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Priority</label>
          <select
            value={form.priority} onChange={set("priority")}
            className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Start Date</label>
          <input
            type="datetime-local" value={form.startDate} onChange={set("startDate")}
            className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Due Date</label>
          <input
            type="datetime-local" value={form.dueDate} onChange={set("dueDate")}
            className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      <div className="border-t border-gray-100 dark:border-gray-700 pt-4">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">Link to (optional)</p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Issue</label>
            <select value={form.linkedIssueId} onChange={set("linkedIssueId")}
              className="w-full px-2.5 py-1.5 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">None</option>
              {issues.map(i => <option key={i.id} value={i.id}>{i.title}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Asset</label>
            <select value={form.linkedAssetId} onChange={set("linkedAssetId")}
              className="w-full px-2.5 py-1.5 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">None</option>
              {assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Vendor</label>
            <select value={form.linkedVendorId} onChange={set("linkedVendorId")}
              className="w-full px-2.5 py-1.5 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">None</option>
              {vendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">SOP</label>
            <select value={form.linkedSopId} onChange={set("linkedSopId")}
              className="w-full px-2.5 py-1.5 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">None</option>
              {sops.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </div>
        </div>
      </div>

      {/* Template picker */}
      {(templates ?? []).length > 0 && (
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">From Template</label>
          <select value={form.templateId} onChange={set("templateId")}
            className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">None</option>
            {(templates ?? []).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
      )}

      {/* Additional participants */}
      {!editId && users.length > 0 && (
        <div className="border-t border-gray-100 dark:border-gray-700 pt-4">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Additional Participants</p>
          <div className="flex flex-wrap gap-2">
            {users.filter(u => u.id !== form.assigneeId).map(u => (
              <button
                key={u.id} type="button"
                onClick={() => toggleParticipant(u.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  participantIds.includes(u.id)
                    ? "bg-blue-100 dark:bg-blue-900/40 border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300"
                    : "bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:border-blue-300"
                }`}
              >
                {u.name}
              </button>
            ))}
          </div>
          {participantIds.length > 0 && (
            <p className="text-xs text-gray-400 mt-1">{participantIds.length} additional participant{participantIds.length !== 1 ? "s" : ""}</p>
          )}
        </div>
      )}

      {/* Subtask builder */}
      {!editId && (
        <div className="border-t border-gray-100 dark:border-gray-700 pt-4">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Checklist Items</p>
          {subtasks.map((t, i) => (
            <div key={i} className="flex items-center gap-2 mb-1.5">
              <span className="flex-1 text-sm text-gray-700 dark:text-gray-300 px-3 py-1.5 bg-gray-50 dark:bg-gray-700 rounded-lg">{t}</span>
              <button type="button" onClick={() => removeSubtask(i)} className="text-gray-400 hover:text-red-500">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          <div className="flex gap-2 mt-1">
            <input
              value={newSubtask} onChange={e => setNewSubtask(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addSubtask() } }}
              placeholder="Add checklist item..."
              className="flex-1 px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button type="button" onClick={addSubtask} className="px-3 py-2 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 rounded-lg hover:bg-gray-200 dark:hover:bg-gray-600">
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Completion requirements */}
      <div className="border-t border-gray-100 dark:border-gray-700 pt-4 space-y-2">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Completion Requirements</p>
        <label className="flex items-center gap-3 cursor-pointer">
          <input type="checkbox" checked={form.requiresCompletionNote} onChange={setCheck("requiresCompletionNote")} className="rounded" />
          <span className="text-sm text-gray-700 dark:text-gray-300">Require completion note</span>
        </label>
        <label className="flex items-center gap-3 cursor-pointer">
          <input type="checkbox" checked={form.requiresCompletionPhoto} onChange={setCheck("requiresCompletionPhoto")} className="rounded" />
          <span className="text-sm text-gray-700 dark:text-gray-300">Require completion photo</span>
        </label>
        <label className="flex items-center gap-3 cursor-pointer">
          <input type="checkbox" checked={form.approvalRequired} onChange={setCheck("approvalRequired")} className="rounded" />
          <span className="text-sm text-gray-700 dark:text-gray-300">Require manager approval when complete</span>
        </label>
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Notes</label>
        <textarea
          value={form.notes} onChange={set("notes")} rows={2}
          placeholder="Internal notes..."
          className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div className="flex gap-3 pt-2">
        <button
          type="submit" disabled={saving}
          className="flex-1 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors disabled:opacity-50"
        >
          {saving ? "Saving..." : editId ? "Save Changes" : "Create Assignment"}
        </button>
        <button type="button" onClick={() => router.back()}
          className="px-4 py-2.5 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 rounded-lg text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
