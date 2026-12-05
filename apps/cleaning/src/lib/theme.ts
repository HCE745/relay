// Presentation theme registry (v2 redesign). A theme is purely a brand-ramp token
// set (see globals.css); it shares the same surfaces, neutrals and component
// system. Preference is stored per browser in a cookie, read on the server in the
// root layout so the correct theme is applied with no flash.

export const THEMES = [
  { id: "default", label: "Original Teal", description: "The CleanWare identity — deep teal, used selectively.", swatches: ["#ffffff", "#0d9488", "#0f1b20"] },
  { id: "blue", label: "Corporate Blue", description: "Confident, enterprise blue accent.", swatches: ["#ffffff", "#2563eb", "#0f1b20"] },
  { id: "indigo", label: "Slate Indigo", description: "Cool indigo over neutral slate.", swatches: ["#ffffff", "#4f46e5", "#0f1b20"] },
  { id: "steel", label: "Midnight Steel", description: "Muted steel-blue, understated.", swatches: ["#ffffff", "#3f5e74", "#0f1b20"] },
  { id: "bronze", label: "Graphite & Bronze", description: "Warm bronze accent on graphite.", swatches: ["#ffffff", "#996c30", "#0f1b20"] },
  { id: "aubergine", label: "Aubergine Slate", description: "Deep plum over slate neutrals.", swatches: ["#ffffff", "#854b7e", "#0f1b20"] },
  { id: "carbon", label: "Carbon / Monochrome", description: "Restrained monochrome — minimal color.", swatches: ["#ffffff", "#525a5a", "#0f1b20"] },
  { id: "petrol", label: "Petrol Blue", description: "Deep petrol cyan.", swatches: ["#ffffff", "#0c7795", "#0f1b20"] },
] as const

export type ThemeId = (typeof THEMES)[number]["id"]
export const THEME_COOKIE = "cln-theme"
export const DEFAULT_THEME: ThemeId = "default"

/** Narrow an untrusted cookie value to a known theme id. */
export function normalizeTheme(value: string | undefined | null): ThemeId {
  return THEMES.some((t) => t.id === value) ? (value as ThemeId) : DEFAULT_THEME
}

// Light / Dark / System are independent of the color scheme (theme). A theme sets
// the brand ramp; a mode sets surfaces + the neutral ramp (see globals.css). Mode
// is stored in its own cookie and applied via data-mode on <html>. "system" leaves
// the decision to the OS through a prefers-color-scheme media query.
export const MODES = [
  { id: "light", label: "Light", description: "Bright surfaces — the default." },
  { id: "dark", label: "Dark", description: "Dimmed, low-glare surfaces." },
  { id: "system", label: "System", description: "Match your device setting." },
] as const

export type ModeId = (typeof MODES)[number]["id"]
export const MODE_COOKIE = "cln-mode"
export const DEFAULT_MODE: ModeId = "light"

/** Narrow an untrusted cookie value to a known mode id. */
export function normalizeMode(value: string | undefined | null): ModeId {
  return MODES.some((m) => m.id === value) ? (value as ModeId) : DEFAULT_MODE
}
