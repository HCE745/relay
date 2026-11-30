// Supabase Storage client using REST API — no @supabase/supabase-js needed.
// Used for the integration package download center distribution.

const SUPABASE_URL     = process.env.SUPABASE_URL ?? ""
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ""

export const DOWNLOADS_BUCKET = "integration-packages"

export interface StoragePackage {
  path: string        // e.g. "stable/wincc-unified-cwc/relay-wincc-unified-cwc-1.0.0.zip"
  expiresIn?: number  // signed URL expiry in seconds (default 3600)
}

export async function getSignedDownloadUrl(pkg: StoragePackage): Promise<string | null> {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return null

  const expiresIn = pkg.expiresIn ?? 3600
  const url = `${SUPABASE_URL}/storage/v1/object/sign/${DOWNLOADS_BUCKET}/${pkg.path}`

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ expiresIn }),
    })
    if (!res.ok) return null
    const data = await res.json() as { signedURL?: string }
    if (!data.signedURL) return null
    return `${SUPABASE_URL}/storage/v1${data.signedURL}`
  } catch {
    return null
  }
}

export async function listPackageVersions(prefix: string): Promise<string[]> {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return []

  const url = `${SUPABASE_URL}/storage/v1/object/list/${DOWNLOADS_BUCKET}`
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ prefix, limit: 100 }),
    })
    if (!res.ok) return []
    const data = await res.json() as { name: string }[]
    return Array.isArray(data) ? data.map((f) => f.name) : []
  } catch {
    return []
  }
}
