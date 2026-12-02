"use client"

import { useState } from "react"
import { ChevronDown, ChevronUp, FileSearch } from "lucide-react"

interface InvestigationSectionProps {
  issueId: string
  canEdit: boolean
  circumstancesDescription: string | null
  contributingFactors: string | null
  suspectedRootCause: string | null
  containmentActions: string | null
  preventativeActions: string | null
  verifiedAt: Date | null
  verificationNote: string | null
  resolvedAt: Date | null
}

function FieldRow({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return (
    <div>
      <div className="text-xs font-medium text-gray-500 mb-1">{label}</div>
      <p className="text-sm text-gray-800 whitespace-pre-wrap">{value}</p>
    </div>
  )
}

function EditableField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
}) {
  return (
    <div>
      <label className="text-xs font-medium text-gray-500 block mb-1">{label}</label>
      <textarea
        className="w-full text-sm border border-gray-200 rounded-md px-3 py-2 text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
        rows={2}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  )
}

export function InvestigationSection({
  issueId,
  canEdit,
  circumstancesDescription,
  contributingFactors,
  suspectedRootCause,
  containmentActions,
  preventativeActions,
  verifiedAt,
  verificationNote,
  resolvedAt,
}: InvestigationSectionProps) {
  const [expanded, setExpanded] = useState(
    !!(circumstancesDescription || contributingFactors || suspectedRootCause || containmentActions || preventativeActions)
  )
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    circumstancesDescription: circumstancesDescription ?? "",
    contributingFactors: contributingFactors ?? "",
    suspectedRootCause: suspectedRootCause ?? "",
    containmentActions: containmentActions ?? "",
    preventativeActions: preventativeActions ?? "",
  })
  const [saved, setSaved] = useState(false)

  const hasData = !!(circumstancesDescription || contributingFactors || suspectedRootCause || containmentActions || preventativeActions)

  async function handleSave() {
    setSaving(true)
    try {
      await fetch(`/api/issues/${issueId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      })
      setSaved(true)
      setEditing(false)
      setTimeout(() => setSaved(false), 2000)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4">
      <button
        className="w-full flex items-center justify-between gap-2 text-left"
        onClick={() => setExpanded(v => !v)}
      >
        <div className="flex items-center gap-2">
          <FileSearch className="w-4 h-4 text-indigo-500" />
          <span className="text-sm font-medium text-gray-900">Investigation &amp; Root Cause</span>
          {!hasData && <span className="text-xs text-gray-400">(not yet recorded)</span>}
        </div>
        {expanded ? <ChevronUp className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />}
      </button>

      {expanded && (
        <div className="mt-4 space-y-4">
          {!editing ? (
            <>
              {hasData ? (
                <div className="space-y-3">
                  <FieldRow label="Circumstances" value={circumstancesDescription} />
                  <FieldRow label="Contributing Factors" value={contributingFactors} />
                  <FieldRow label="Suspected / Confirmed Root Cause" value={suspectedRootCause} />
                  <FieldRow label="Containment Actions" value={containmentActions} />
                  <FieldRow label="Preventative Actions" value={preventativeActions} />
                  {verificationNote && (
                    <FieldRow label="Verification Note" value={verificationNote} />
                  )}
                </div>
              ) : (
                <p className="text-xs text-gray-400">No investigation details recorded yet.</p>
              )}
              {canEdit && (
                <button
                  onClick={() => setEditing(true)}
                  className="text-xs text-blue-600 hover:text-blue-700 font-medium"
                >
                  {hasData ? "Edit" : "Record investigation details"}
                </button>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <EditableField
                label="Circumstances"
                value={form.circumstancesDescription}
                onChange={v => setForm(f => ({ ...f, circumstancesDescription: v }))}
                placeholder="Describe what happened and how the incident came about…"
              />
              <EditableField
                label="Contributing Factors"
                value={form.contributingFactors}
                onChange={v => setForm(f => ({ ...f, contributingFactors: v }))}
                placeholder="List factors that contributed to the incident…"
              />
              <EditableField
                label="Suspected / Confirmed Root Cause"
                value={form.suspectedRootCause}
                onChange={v => setForm(f => ({ ...f, suspectedRootCause: v }))}
                placeholder="Root cause or best current hypothesis…"
              />
              <EditableField
                label="Containment Actions"
                value={form.containmentActions}
                onChange={v => setForm(f => ({ ...f, containmentActions: v }))}
                placeholder="Actions taken immediately to contain the issue…"
              />
              <EditableField
                label="Preventative Actions"
                value={form.preventativeActions}
                onChange={v => setForm(f => ({ ...f, preventativeActions: v }))}
                placeholder="Long-term actions to prevent recurrence…"
              />
              <div className="flex items-center gap-3">
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="text-xs bg-blue-600 text-white px-3 py-1.5 rounded-md hover:bg-blue-700 disabled:opacity-50"
                >
                  {saving ? "Saving…" : "Save"}
                </button>
                <button
                  onClick={() => setEditing(false)}
                  className="text-xs text-gray-500 hover:text-gray-700"
                >
                  Cancel
                </button>
                {saved && <span className="text-xs text-green-600">Saved</span>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
