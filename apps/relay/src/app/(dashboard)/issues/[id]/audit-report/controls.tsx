"use client"

import { useState } from "react"

export function AuditReportControls({ issueId }: { issueId: string }) {
  const [downloading, setDownloading] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function fetchPdfBlob(): Promise<Blob> {
    const res = await fetch(`/api/issues/${issueId}/audit-report`)
    if (!res.ok) {
      const text = await res.text()
      throw new Error(text || `HTTP ${res.status}`)
    }
    return res.blob()
  }

  async function handlePrint() {
    setPrinting(true)
    setError(null)
    try {
      const blob = await fetchPdfBlob()
      const url = URL.createObjectURL(blob)
      const win = window.open(url, "_blank")
      if (!win) throw new Error("Pop-up blocked — allow pop-ups for this site and try again.")
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Print failed")
    } finally {
      setPrinting(false)
    }
  }

  async function handleDownloadPdf() {
    setDownloading(true)
    setError(null)
    try {
      const blob = await fetchPdfBlob()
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
        onClick={handlePrint}
        disabled={printing}
      >
        {printing ? "Opening…" : "Print"}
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
