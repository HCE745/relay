#!/usr/bin/env node
// Prepare the CleanWare SaaS subscription catalog (products + recurring prices)
// in a Stripe account, idempotently, and print the env-var -> price-id mapping.
//
// Mirrors src/lib/subscription/plans.ts. Reuses existing prices by lookup_key, so
// re-running is safe and never duplicates. Prints NO secret — not the API key,
// not any webhook secret (price IDs are not secrets).
//
// Usage (test):  STRIPE_KEY=sk_test_... node scripts/stripe-billing-catalog.mjs
//       (live):  STRIPE_KEY=sk_live_... node scripts/stripe-billing-catalog.mjs
//       preview: add --dry-run (no writes)
//
// After running, set the printed STRIPE_BILLING_PRICE_* vars in the target
// environment (e.g. `vercel env add ...`), then register the webhook (see the
// activation checklist in the task report).

const KEY = process.env.STRIPE_KEY
if (!KEY) { console.error("ERROR: set STRIPE_KEY (sk_test_... or sk_live_...)"); process.exit(1) }
const MODE = KEY.startsWith("sk_live_") ? "LIVE" : KEY.startsWith("sk_test_") ? "TEST" : "UNKNOWN"
const DRY = process.argv.includes("--dry-run")
const API = "https://api.stripe.com/v1"

// Pricing mirrors plans.ts (amounts in cents). currency USD. recurring.
const PLANS = [
  { code: "SOLO", name: "CleanWare Solo", monthly: 4900, annual: 49980,
    base: { monthly: "STRIPE_BILLING_PRICE_SOLO_MONTHLY", annual: "STRIPE_BILLING_PRICE_SOLO_ANNUAL" }, seat: null },
  { code: "ESSENTIALS", name: "CleanWare Essentials", monthly: 9900, annual: 100980,
    base: { monthly: "STRIPE_BILLING_PRICE_ESSENTIALS_MONTHLY", annual: "STRIPE_BILLING_PRICE_ESSENTIALS_ANNUAL" },
    seat: { monthly: 500, annual: 5100, env: { monthly: "STRIPE_BILLING_PRICE_ESSENTIALS_SEAT_MONTHLY", annual: "STRIPE_BILLING_PRICE_ESSENTIALS_SEAT_ANNUAL" } } },
  { code: "PROFESSIONAL", name: "CleanWare Professional", monthly: 19900, annual: 202980,
    base: { monthly: "STRIPE_BILLING_PRICE_PROFESSIONAL_MONTHLY", annual: "STRIPE_BILLING_PRICE_PROFESSIONAL_ANNUAL" },
    seat: { monthly: 400, annual: 4080, env: { monthly: "STRIPE_BILLING_PRICE_PROFESSIONAL_SEAT_MONTHLY", annual: "STRIPE_BILLING_PRICE_PROFESSIONAL_SEAT_ANNUAL" } } },
]

async function sx(path, method = "GET", form) {
  const opts = { method, headers: { authorization: `Bearer ${KEY}` } }
  if (form) { opts.headers["content-type"] = "application/x-www-form-urlencoded"; opts.body = new URLSearchParams(form).toString() }
  const r = await fetch(`${API}${path}`, opts)
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${j?.error?.message || ""}`)
  return j
}

// Find a price by lookup_key, else create it (with its product).
async function ensureProduct(code, name) {
  const key = `cleanware_${code.toLowerCase()}`
  const found = await sx(`/products/search?query=${encodeURIComponent(`metadata['cleanware_plan']:'${code}'`)}`)
  if (found.data?.[0]) return found.data[0].id
  if (DRY) return `(would create product ${name})`
  const p = await sx(`/products`, "POST", { name, "metadata[cleanware_plan]": code, "metadata[managed_by]": "cleanware-catalog" })
  return p.id
}
async function ensurePrice(productId, lookupKey, amount, interval) {
  const existing = await sx(`/prices?lookup_keys[]=${encodeURIComponent(lookupKey)}&active=true&limit=1`)
  if (existing.data?.[0]) return { id: existing.data[0].id, reused: true }
  if (DRY) return { id: `(would create ${lookupKey} = $${(amount/100).toFixed(2)}/${interval})`, reused: false }
  const price = await sx(`/prices`, "POST", {
    product: productId, currency: "usd", unit_amount: String(amount),
    "recurring[interval]": interval, lookup_key: lookupKey, transfer_lookup_key: "true",
    "metadata[managed_by]": "cleanware-catalog",
  })
  return { id: price.id, reused: false }
}

;(async () => {
  console.log(`\nStripe catalog prep — mode: ${MODE}${DRY ? " (DRY RUN, no writes)" : ""}\n`)
  if (MODE === "UNKNOWN") { console.error("Key is not sk_test_/sk_live_; aborting."); process.exit(1) }
  const mapping = {}
  for (const plan of PLANS) {
    const productId = await ensureProduct(plan.code, plan.name)
    for (const interval of ["month", "year"]) {
      const slot = interval === "month" ? "monthly" : "annual"
      const lk = plan.base[slot].toLowerCase()
      const res = await ensurePrice(productId, lk, plan[slot], interval)
      mapping[plan.base[slot]] = res.id
      console.log(`  ${res.reused ? "reuse" : "create"}  ${plan.base[slot].padEnd(46)} $${(plan[slot]/100).toFixed(2)}/${interval}`)
      if (plan.seat) {
        const slk = plan.seat.env[slot].toLowerCase()
        const sres = await ensurePrice(productId, slk, plan.seat[slot], interval)
        mapping[plan.seat.env[slot]] = sres.id
        console.log(`  ${sres.reused ? "reuse" : "create"}  ${plan.seat.env[slot].padEnd(46)} $${(plan.seat[slot]/100).toFixed(2)}/${interval} per seat`)
      }
    }
  }
  console.log(`\n==== Set these env vars (${MODE}) ====`)
  for (const [k, v] of Object.entries(mapping)) console.log(`${k}=${v}`)
  console.log(`\nNext: set STRIPE_BILLING_SECRET_KEY to this ${MODE} key, then register the webhook (see report).`)
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1) })
