"use client"

import { useState } from "react"

export function AuditReportControls({
  issueId,
  hasAttachments = false,
}: {
  issueId: string
  hasAttachments?: boolean
}) {
  const [downloading, setDownloading] = useState(false)
  const [downloadingWithPhotos, setDownloadingWithPhotos] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function fetchPdfBlob(includePhotos = false): Promise<Blob> {
    const url = includePhotos
      ? `/api/issues/${issueId}/audit-report?includePhotos=true`
      : `/api/issues/${issueId}/audit-report`
    const res = await fetch(url)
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

  async function handleDownloadPdf(includePhotos = false) {
    if (includePhotos) setDownloadingWithPhotos(true)
    else setDownloading(true)
    setError(null)
    try {
      const blob = await fetchPdfBlob(includePhotos)
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `incident-report-${issueId}${includePhotos ? "-with-photos" : ""}.pdf`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed")
    } finally {
      if (includePhotos) setDownloadingWithPhotos(false)
      else setDownloading(false)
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
        onClick={() => handleDownloadPdf(false)}
        disabled={downloading}
      >
        {downloading ? "Generating…" : "Download PDF"}
      </button>
      {hasAttachments && (
        <button
          className="print-btn"
          style={{ background: "#7c3aed" }}
          onClick={() => handleDownloadPdf(true)}
          disabled={downloadingWithPhotos}
          title="Download PDF with embedded photo evidence"
        >
          {downloadingWithPhotos ? "Generating…" : "PDF with Photos"}
        </button>
      )}
    </div>
  )
}
