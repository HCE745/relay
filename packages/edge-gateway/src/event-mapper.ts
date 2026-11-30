import type { MappingRule } from "./config"

export interface RawEvent {
  protocol: string
  source: string      // topic / nodeId / register address
  value: unknown
  timestamp: number
  meta?: Record<string, unknown>
}

export interface RelayIssuePayload {
  title: string
  description?: string
  category?: string
  priority?: string
  locationId?: string
  departmentId?: string
  stationId?: string
  idempotencyWindow?: number
}

/** Interpolate {value}, {source}, {protocol}, {$topic[N]} into a template string. */
function interpolate(template: string, event: RawEvent): string {
  return template
    .replace(/\{value\}/g, String(event.value))
    .replace(/\{source\}/g, event.source)
    .replace(/\{protocol\}/g, event.protocol)
    .replace(/\{\$topic\[(\d+)\]\}/g, (_, i) => {
      const parts = event.source.split("/")
      return parts[parseInt(i, 10)] ?? ""
    })
    .replace(/\{meta\.([^}]+)\}/g, (_, key) => {
      return String((event.meta ?? {})[key] ?? "")
    })
}

/** Evaluate a simple match expression against a value. */
function matchesValue(
  matcher: Record<string, unknown> | unknown,
  value: unknown
): boolean {
  if (matcher === undefined || matcher === null) return true
  if (typeof matcher !== "object" || Array.isArray(matcher)) {
    return value === matcher
  }

  const m = matcher as Record<string, unknown>
  if ("$eq" in m) return value === m["$eq"]
  if ("$ne" in m) return value !== m["$ne"]
  if ("$gt" in m) return typeof value === "number" && value > (m["$gt"] as number)
  if ("$gte" in m) return typeof value === "number" && value >= (m["$gte"] as number)
  if ("$lt" in m) return typeof value === "number" && value < (m["$lt"] as number)
  if ("$lte" in m) return typeof value === "number" && value <= (m["$lte"] as number)
  if ("$in" in m) return Array.isArray(m["$in"]) && m["$in"].includes(value)
  if ("$regex" in m) {
    return typeof value === "string" && new RegExp(String(m["$regex"])).test(value)
  }
  // Plain equality for plain objects
  return JSON.stringify(value) === JSON.stringify(matcher)
}

/** Returns the first matching rule's issue payload, or null if none match. */
export function mapEvent(
  event: RawEvent,
  rules: MappingRule[]
): RelayIssuePayload | null {
  for (const rule of rules) {
    const { match, issue } = rule

    if (match) {
      if (match.topic && !topicMatches(match.topic, event.source)) continue
      if (match.value !== undefined && !matchesValue(match.value, event.value)) continue
      if (match.path) {
        const nested = getPath(event.meta ?? {}, match.path)
        if (!nested) continue
      }
    }

    return {
      title: interpolate(issue.title, event),
      description: issue.description ? interpolate(issue.description, event) : undefined,
      category: issue.category,
      priority: issue.priority,
      locationId: issue.locationId,
      departmentId: issue.departmentId,
      stationId: issue.stationId,
      idempotencyWindow: issue.idempotencyWindow,
    }
  }
  return null
}

/** MQTT-style single-level (+) and multi-level (#) wildcard matching. */
function topicMatches(pattern: string, topic: string): boolean {
  const regex = pattern
    .replace(/[.+*?^${}()|[\]\\]/g, (c) => (c === "+" || c === "#" ? c : `\\${c}`))
    .replace(/\+/g, "[^/]+")
    .replace(/#$/, ".*")
  return new RegExp(`^${regex}$`).test(topic)
}

function getPath(obj: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => {
    if (typeof o === "object" && o !== null) return (o as Record<string, unknown>)[k]
    return undefined
  }, obj)
}
