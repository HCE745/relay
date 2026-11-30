import crypto from "crypto"

interface DedupEntry {
  key: string
  expiresAt: number
}

/**
 * In-memory dedup window. Keys expire after windowSeconds.
 * Tracks per-mapping dedup windows independently.
 */
export class DedupCache {
  private cache = new Map<string, number>()
  private defaultWindow: number

  constructor(defaultWindowSeconds: number) {
    this.defaultWindow = defaultWindowSeconds * 1000
    // Prune expired entries every 5 minutes
    setInterval(() => this.prune(), 5 * 60 * 1000).unref()
  }

  /**
   * Returns true if this event is a duplicate (already seen within the window).
   * Side effect: records the event if not a duplicate.
   */
  isDuplicate(key: string, windowSeconds?: number): boolean {
    const existing = this.cache.get(key)
    if (existing && Date.now() < existing) return true

    const window = (windowSeconds ?? 0) * 1000 || this.defaultWindow
    this.cache.set(key, Date.now() + window)
    return false
  }

  /**
   * Build a stable dedup key from protocol + topic/nodeId + serialized value.
   */
  static buildKey(protocol: string, source: string, value: unknown): string {
    const payload = `${protocol}:${source}:${JSON.stringify(value)}`
    return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 32)
  }

  private prune(): void {
    const now = Date.now()
    for (const [key, expiry] of this.cache) {
      if (now >= expiry) this.cache.delete(key)
    }
  }

  size(): number {
    return this.cache.size
  }
}
