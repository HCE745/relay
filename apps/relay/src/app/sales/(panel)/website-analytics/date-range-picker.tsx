"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useState, useEffect } from "react"
import { Calendar } from "lucide-react"

export function DateRangePicker({
  currentRange,
  currentView,
}: {
  currentRange: string
  currentView: string
}) {
  const router       = useRouter()
  const searchParams = useSearchParams()

  const [from, setFrom] = useState(searchParams.get("from") ?? "")
  const [to,   setTo]   = useState(searchParams.get("to") ?? "")
  const [open, setOpen] = useState(currentRange === "custom")

  useEffect(() => {
    if (currentRange !== "custom") {
      setFrom("")
      setTo("")
      setOpen(false)
    } else {
      setOpen(true)
    }
  }, [currentRange])

  function apply() {
    if (!from || !to) return
    const params = new URLSearchParams({ range: "custom", view: currentView, from, to })
    router.push(`/sales/website-analytics?${params.toString()}`)
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        onClick={() => setOpen(o => !o)}
        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
          currentRange === "custom"
            ? "bg-indigo-600 text-white"
            : "bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-white"
        }`}
      >
        <Calendar className="w-3 h-3" />
        {currentRange === "custom" && from && to ? `${from} – ${to}` : "Custom"}
      </button>
      {open && (
        <div className="flex items-center gap-2 mt-1 bg-gray-900 border border-gray-700 rounded-xl px-3 py-2 shadow-lg">
          <label className="text-xs text-gray-500">From</label>
          <input
            type="date"
            value={from}
            onChange={e => setFrom(e.target.value)}
            max={to || undefined}
            className="bg-gray-800 text-gray-200 text-xs border border-gray-700 rounded-lg px-2 py-1 focus:outline-none focus:border-indigo-500"
          />
          <label className="text-xs text-gray-500">To</label>
          <input
            type="date"
            value={to}
            onChange={e => setTo(e.target.value)}
            min={from || undefined}
            max={new Date().toISOString().slice(0, 10)}
            className="bg-gray-800 text-gray-200 text-xs border border-gray-700 rounded-lg px-2 py-1 focus:outline-none focus:border-indigo-500"
          />
          <button
            onClick={apply}
            disabled={!from || !to}
            className="px-3 py-1 text-xs bg-indigo-600 text-white rounded-lg hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Apply
          </button>
        </div>
      )}
    </div>
  )
}
