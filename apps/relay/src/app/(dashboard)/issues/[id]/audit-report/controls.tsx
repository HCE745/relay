"use client"

import { useState } from "react"

export function AuditReportControls({ issueId }: { issueId: string }) {
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleDownloadPdf() {
    setDownloading(true)
    setError(null)
    try {
      const res = await fetch(`/api/issues/${issueId}/audit-report`)
      if (!res.ok) {
        const text = await res.text()
        throw new Error(text || `HTTP ${res.status}`)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `incident-report-${issueId}.pdf`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed")
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      {error && (
        <span style={{ fontSize: 12, color: "#dc2626" }}>{error}</span>
      )}
      <button
        className="print-btn"
        style={{ background: "#6b7280" }}
        onClick={() => window.print()}
      >
        Print
      </button>
      <button
        className="print-btn"
        onClick={handleDownloadPdf}
        disabled={downloading}
      >
        {downloading ? "Generating…" : "Download PDF"}
      </button>
    </div>
  )
}
