"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

const TABS = [
  { href: "/risk-intelligence",             label: "Overview" },
  { href: "/risk-intelligence/register",    label: "Risk Register" },
  { href: "/risk-intelligence/domains",     label: "Domains" },
  { href: "/risk-intelligence/trends",      label: "Trends" },
  { href: "/risk-intelligence/actions",     label: "Actions" },
  { href: "/risk-intelligence/regulatory",  label: "Regulatory" },
  { href: "/risk-intelligence/assessments", label: "Assessments" },
]

export function RiskIntelligenceNav() {
  const pathname = usePathname()

  return (
    <div className="border-b border-gray-200 bg-white sticky top-0 z-10">
      <div className="max-w-6xl mx-auto px-4">
        <nav className="flex gap-1 overflow-x-auto scrollbar-none" aria-label="Risk Intelligence sections">
          {TABS.map(tab => {
            const isActive = tab.href === "/risk-intelligence"
              ? pathname === "/risk-intelligence"
              : pathname.startsWith(tab.href)
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={`whitespace-nowrap px-3 py-3 text-sm font-medium border-b-2 transition-colors ${
                  isActive
                    ? "border-red-500 text-red-700"
                    : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
                }`}
              >
                {tab.label}
              </Link>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
