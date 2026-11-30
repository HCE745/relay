import Database from "better-sqlite3"
import path from "path"
import fs from "fs"
import { createLogger } from "./logger"

const log = createLogger("offline-queue")

export interface QueuedEvent {
  id: number
  payload: string
  attempts: number
  createdAt: number
  lastAttempt: number
}

export interface QueueConfig {
  dbPath: string
  maxSize: number
  maxAttempts: number
}

export class OfflineQueue {
  private db: Database.Database
  private config: QueueConfig

  constructor(config: QueueConfig) {
    this.config = config
    const dir = path.dirname(path.resolve(config.dbPath))
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
    this.db = new Database(config.dbPath)
    this.db.pragma("journal_mode = WAL")
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        payload     TEXT    NOT NULL,
        attempts    INTEGER NOT NULL DEFAULT 0,
        createdAt   INTEGER NOT NULL,
        lastAttempt INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS dead_letters (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        payload     TEXT    NOT NULL,
        attempts    INTEGER NOT NULL,
        createdAt   INTEGER NOT NULL,
        failedAt    INTEGER NOT NULL,
        lastError   TEXT
      );
    `)
  }

  enqueue(payload: object): boolean {
    const count = (this.db.prepare("SELECT COUNT(*) as n FROM events").get() as { n: number }).n
    if (count >= this.config.maxSize) {
      log.warn(`Offline queue full (${count}/${this.config.maxSize}), dropping event`)
      return false
    }
    this.db.prepare(
      "INSERT INTO events (payload, createdAt) VALUES (?, ?)"
    ).run(JSON.stringify(payload), Date.now())
    return true
  }

  peek(limit = 20): QueuedEvent[] {
    return this.db
      .prepare("SELECT * FROM events WHERE attempts < ? ORDER BY createdAt ASC LIMIT ?")
      .all(this.config.maxAttempts, limit) as QueuedEvent[]
  }

  markSuccess(id: number): void {
    this.db.prepare("DELETE FROM events WHERE id = ?").run(id)
  }

  markFailed(id: number, error?: string): void {
    const event = this.db.prepare("SELECT * FROM events WHERE id = ?").get(id) as QueuedEvent | undefined
    if (!event) return

    const nextAttempts = event.attempts + 1
    if (nextAttempts >= this.config.maxAttempts) {
      this.db.transaction(() => {
        this.db.prepare(
          "INSERT INTO dead_letters (payload, attempts, createdAt, failedAt, lastError) VALUES (?, ?, ?, ?, ?)"
        ).run(event.payload, nextAttempts, event.createdAt, Date.now(), error || null)
        this.db.prepare("DELETE FROM events WHERE id = ?").run(id)
      })()
      log.warn(`Event ${id} moved to dead letter queue after ${nextAttempts} attempts`)
    } else {
      this.db.prepare(
        "UPDATE events SET attempts = ?, lastAttempt = ? WHERE id = ?"
      ).run(nextAttempts, Date.now(), id)
    }
  }

  size(): number {
    return (this.db.prepare("SELECT COUNT(*) as n FROM events").get() as { n: number }).n
  }

  deadLetterSize(): number {
    return (this.db.prepare("SELECT COUNT(*) as n FROM dead_letters").get() as { n: number }).n
  }

  close(): void {
    this.db.close()
  }
}
