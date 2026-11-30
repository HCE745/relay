"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { cn } from "@/lib/utils"
import { Loader2 } from "lucide-react"

interface Props {
  category:  string
  label:     string
  icon:      React.ReactNode
  bg:        string
}

export function AssistanceRequestButton({ category, label, icon, bg }: Props) {
  const router       = useRouter()
  const [sending, setSending] = useState(false)
  const [note, setNote]       = useState("")
  const [showNote, setShowNote] = useState(false)

  async function submit() {
    setSending(true)
    try {
      const res = await fetch("/api/assistance-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, employeeNote: note || undefined }),
      })
      if (res.ok) {
        const { request } = await res.json() as { request: { id: string } }
        router.push(`/assistance/${request.id}`)
        router.refresh()
      }
    } finally {
      setSending(false)
      setShowNote(false)
      setNote("")
    }
  }

  return (
    <>
      <button
        onClick={() => setShowNote(true)}
        className={cn(
          "flex flex-col items-center gap-2.5 p-5 rounded-xl border text-center transition-transform active:scale-95 hover:scale-[1.02]",
          bg,
        )}
      >
        {icon}
        <span className="text-sm font-semibold text-gray-800 dark:text-white">{label}</span>
      </button>

      {showNote && (
        <div className="fixed inset-0 bg-black/60 flex items-end sm:items-center justify-center z-50 p-4" onClick={() => setShowNote(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl p-6 w-full max-w-sm shadow-xl" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1">{label}</h3>
            <p className="text-sm text-gray-500 mb-4">Add an optional note to help the responder.</p>
            <textarea
              value={note}
              onChange={e => setNote(e.target.value)}
              rows={3}
              autoFocus
              placeholder={`Describe the ${label.toLowerCase()} issue (optional)...`}
              className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-blue-500 mb-4"
            />
            <div className="flex gap-3">
              <button
                onClick={submit}
                disabled={sending}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-blue-600 text-white rounded-xl text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
              >
                {sending && <Loader2 className="w-4 h-4 animate-spin" />}
                Send Request
              </button>
              <button
                onClick={() => setShowNote(false)}
                className="px-4 py-2.5 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 rounded-xl text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
