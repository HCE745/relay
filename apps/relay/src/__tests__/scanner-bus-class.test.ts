/**
 * Tests for the ScannerBus class (browser-environment singleton).
 *
 * Uses jsdom so typeof window !== "undefined", which causes scannerBus to be
 * a live ScannerBus instance rather than null.
 *
 * Covers:
 * - register() returns an unregister function
 * - unregister() removes the handler so it no longer fires
 * - emit() dispatches in reverse registration order (most-recently-registered first)
 * - handler returning true stops propagation (earlier-registered handler not called)
 * - handler returning void/undefined continues propagation
 * - multiple independent handlers all receive the event
 * - prefix/suffix stripping for KEYBOARD_WEDGE source
 * - prefix/suffix stripping for FOCUSED_FIELD source
 * - no prefix/suffix stripping for CAMERA source
 * - empty value after stripping does not dispatch
 * - configureScannerBus updates scanner config
 */

// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach } from "vitest"
import { scannerBus, configureScannerBus, type ScanEvent } from "@/lib/scanner-bus"

// Reset config to defaults between tests
beforeEach(() => {
  configureScannerBus({ mode: "WEDGE_AUTO", intervalMs: 30, minLength: 4, prefix: "", suffix: "" })
})

describe("ScannerBus — registration and dispatch", () => {
  it("register() returns an unregister function", () => {
    const handler = vi.fn()
    const unregister = scannerBus.register(handler)
    expect(typeof unregister).toBe("function")
    unregister()
  })

  it("registered handler receives emitted events", () => {
    const handler = vi.fn()
    const unregister = scannerBus.register(handler)
    scannerBus.emit({ value: "SCAN123", source: "CAMERA" })
    expect(handler).toHaveBeenCalledOnce()
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ value: "SCAN123", source: "CAMERA" }))
    unregister()
  })

  it("unregistered handler no longer receives events", () => {
    const handler = vi.fn()
    const unregister = scannerBus.register(handler)
    unregister()
    scannerBus.emit({ value: "SCAN123", source: "CAMERA" })
    expect(handler).not.toHaveBeenCalled()
  })

  it("dispatches in reverse registration order (most-recently-registered first)", () => {
    const order: number[] = []
    const h1 = scannerBus.register(() => { order.push(1) })
    const h2 = scannerBus.register(() => { order.push(2) })
    const h3 = scannerBus.register(() => { order.push(3) })
    scannerBus.emit({ value: "SCAN", source: "MANUAL" })
    expect(order).toEqual([3, 2, 1])
    h1(); h2(); h3()
  })

  it("handler returning true stops propagation — earlier handlers not called", () => {
    const h1 = vi.fn()
    const h2 = vi.fn(() => true as const)
    const h3 = vi.fn()
    const u1 = scannerBus.register(h1)
    const u2 = scannerBus.register(h2)   // most recent → fires first
    const u3 = scannerBus.register(h3)   // even more recent → fires before h2
    scannerBus.emit({ value: "SCAN", source: "MANUAL" })
    // h3 fires (most recent), h2 fires and returns true, h1 never fires
    expect(h3).toHaveBeenCalledOnce()
    expect(h2).toHaveBeenCalledOnce()
    expect(h1).not.toHaveBeenCalled()
    u1(); u2(); u3()
  })

  it("handler returning void continues propagation to all earlier handlers", () => {
    const calls: string[] = []
    const u1 = scannerBus.register(() => { calls.push("h1") })
    const u2 = scannerBus.register(() => { calls.push("h2") /* implicit undefined */ })
    const u3 = scannerBus.register(() => { calls.push("h3") })
    scannerBus.emit({ value: "SCAN", source: "MANUAL" })
    expect(calls).toEqual(["h3", "h2", "h1"])
    u1(); u2(); u3()
  })
})

describe("ScannerBus — prefix/suffix stripping", () => {
  it("strips prefix and suffix from KEYBOARD_WEDGE events", () => {
    configureScannerBus({ prefix: ">", suffix: "<" })
    const handler = vi.fn()
    const unregister = scannerBus.register(handler)
    scannerBus.emit({ value: ">ABC123<", source: "KEYBOARD_WEDGE" })
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ value: "ABC123" }))
    unregister()
  })

  it("strips prefix and suffix from FOCUSED_FIELD events", () => {
    configureScannerBus({ prefix: ">>", suffix: "<<" })
    const handler = vi.fn()
    const unregister = scannerBus.register(handler)
    scannerBus.emit({ value: ">>TOKEN<<", source: "FOCUSED_FIELD" })
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ value: "TOKEN" }))
    unregister()
  })

  it("does NOT strip prefix/suffix from CAMERA events", () => {
    configureScannerBus({ prefix: ">", suffix: "<" })
    const handler = vi.fn()
    const unregister = scannerBus.register(handler)
    scannerBus.emit({ value: ">RAW<", source: "CAMERA" })
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ value: ">RAW<" }))
    unregister()
  })

  it("does NOT strip prefix/suffix from MANUAL events", () => {
    configureScannerBus({ prefix: ">", suffix: "<" })
    const handler = vi.fn()
    const unregister = scannerBus.register(handler)
    scannerBus.emit({ value: ">RAW<", source: "MANUAL" })
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ value: ">RAW<" }))
    unregister()
  })

  it("skips dispatch when value is empty after stripping", () => {
    configureScannerBus({ prefix: ">>", suffix: "<<" })
    const handler = vi.fn()
    const unregister = scannerBus.register(handler)
    scannerBus.emit({ value: ">><<", source: "KEYBOARD_WEDGE" })
    expect(handler).not.toHaveBeenCalled()
    unregister()
  })

  it("handles suffix-only strip correctly", () => {
    configureScannerBus({ prefix: "", suffix: "\r" })
    const handler = vi.fn()
    const unregister = scannerBus.register(handler)
    scannerBus.emit({ value: "BADGE-TOKEN\r", source: "KEYBOARD_WEDGE" })
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ value: "BADGE-TOKEN" }))
    unregister()
  })
})

describe("ScannerBus — event value passed through", () => {
  it("forwards source field unchanged", () => {
    const events: ScanEvent[] = []
    const unregister = scannerBus.register((e) => { events.push(e) })
    scannerBus.emit({ value: "QR-DATA", source: "CAMERA" })
    expect(events[0].source).toBe("CAMERA")
    unregister()
  })
})
