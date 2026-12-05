import type { Metadata, Viewport } from "next"
import { cookies } from "next/headers"
import { Playfair_Display } from "next/font/google"
import { THEME_COOKIE, normalizeTheme, MODE_COOKIE, normalizeMode } from "@/lib/theme"
import "./globals.css"
import { BRAND } from "@/lib/brand"

// Victorian-theme display face (titles/headings only). preload:false means the
// files are fetched only when an element actually uses the family — i.e. only for
// users on the Victorian theme. Default-theme users download zero extra font
// bytes, and the Victorian body/tables/forms keep the app's system sans (fast,
// highly legible), so the only added web font is this one display face:
// Playfair Display, a high-contrast Victorian Didone, at a single weight.
const playfair = Playfair_Display({
  weight: ["700"],
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
  preload: false,
})

export const metadata: Metadata = {
  title: BRAND.name,
  description: "Cleaning ERP & Field Service",
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Per-user theme + light/dark mode from cookies, applied server-side so there's
  // no flash. "system" defers to the OS via a prefers-color-scheme media query.
  const jar = await cookies()
  const theme = normalizeTheme(jar.get(THEME_COOKIE)?.value)
  const mode = normalizeMode(jar.get(MODE_COOKIE)?.value)
  return (
    <html lang="en" data-theme={theme} data-mode={mode} className={playfair.variable}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  )
}
