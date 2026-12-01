import express from "express"
import crypto from "crypto"
import type { GatewayConfig } from "../config"
import type { RelayClient } from "../relay-client"
import { createLogger } from "../logger"

const log = createLogger("local-hmi")

const CATEGORIES = [
  { id: "machine_down", label: "Machine Down", emoji: "🛑", color: "#dc2626" },
  { id: "maintenance", label: "Maintenance", emoji: "🔧", color: "#d97706" },
  { id: "quality", label: "Quality Issue", emoji: "🔍", color: "#7c3aed" },
  { id: "materials", label: "Materials / Parts", emoji: "📦", color: "#2563eb" },
  { id: "supervisor", label: "Supervisor", emoji: "👷", color: "#0891b2" },
  { id: "safety", label: "Safety Concern", emoji: "⚠️", color: "#b45309" },
  { id: "it", label: "IT / Controls", emoji: "💻", color: "#475569" },
  { id: "other", label: "Other Request", emoji: "💬", color: "#6b7280" },
] as const

type CategoryId = (typeof CATEGORIES)[number]["id"]

interface LocalRequest {
  id: string
  category: CategoryId
  note: string | null
  submittedAt: number
  /** null = not yet attempted; true = confirmed by cloud; false = locally queued */
  cloudConfirmed: boolean | null
  issueId: string | null
}

interface LocalSuggestion {
  id: string
  text: string
  submittedAt: number
  cloudConfirmed: boolean | null
  issueId: string | null
}

// ── IPv4 CIDR helper ─────────────────────────────────────────────────────────
// Only handles IPv4. IPv6 loopback (::1) is mapped to 127.0.0.1.
function ipToInt(ip: string): number {
  const parts = ip.split(".")
  return (
    ((parseInt(parts[0], 10) & 0xff) << 24) |
    ((parseInt(parts[1], 10) & 0xff) << 16) |
    ((parseInt(parts[2], 10) & 0xff) << 8) |
    (parseInt(parts[3], 10) & 0xff)
  )
}

function normalizeIp(ip: string): string {
  if (ip === "::1" || ip === "::ffff:127.0.0.1") return "127.0.0.1"
  if (ip.startsWith("::ffff:")) return ip.slice(7)
  return ip
}

function isIpAllowed(rawIp: string, allowedNetworks: string[]): boolean {
  if (allowedNetworks.length === 0) return true
  const ip = normalizeIp(rawIp)
  for (const entry of allowedNetworks) {
    if (entry.includes("/")) {
      const [base, bits] = entry.split("/")
      const prefix = parseInt(bits, 10)
      if (isNaN(prefix) || prefix < 0 || prefix > 32) continue
      const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
      try {
        const ipInt = ipToInt(ip) >>> 0
        const baseInt = ipToInt(base) >>> 0
        if ((ipInt & mask) === (baseInt & mask)) return true
      } catch {
        continue
      }
    } else {
      if (normalizeIp(entry) === ip) return true
    }
  }
  return false
}

export class LocalHmiConnector {
  private config: GatewayConfig
  private relay: RelayClient
  private recentRequests: LocalRequest[] = []
  private recentSuggestions: LocalSuggestion[] = []

  // Per-IP rate limit: maps ip -> array of recent timestamps (ms)
  private ipTimestamps: Map<string, number[]> = new Map()
  // Dedup: maps `${ip}:${category}` -> last submission timestamp
  private dedupCache: Map<string, number> = new Map()

  constructor(config: GatewayConfig, relay: RelayClient) {
    this.config = config
    this.relay = relay
  }

  private getClientIp(req: express.Request): string {
    const forwarded = req.headers["x-forwarded-for"]
    if (typeof forwarded === "string") return normalizeIp(forwarded.split(",")[0].trim())
    return normalizeIp(req.socket?.remoteAddress ?? "unknown")
  }

  private checkToken(req: express.Request, res: express.Response): boolean {
    const token = this.config.hmi?.authToken
    if (!token) return true
    const auth = req.headers["authorization"]
    if (auth === `Bearer ${token}`) return true
    log.warn(`Local HMI: rejected request — invalid or missing HMI_AUTH_TOKEN`)
    res.status(401).json({ error: "Unauthorized — HMI auth token required" })
    return false
  }

  private checkAllowed(req: express.Request, res: express.Response): boolean {
    const allowedNetworks = this.config.hmi?.allowedNetworks ?? []
    if (allowedNetworks.length === 0) return true
    const ip = this.getClientIp(req)
    if (isIpAllowed(ip, allowedNetworks)) return true
    log.warn(`Local HMI: rejected request from ${ip} — not in allowedNetworks`)
    res.status(403).json({ error: "Access denied" })
    return false
  }

  private checkRateLimit(req: express.Request, res: express.Response): boolean {
    const limit = this.config.hmi?.rateLimitPerMinute ?? 10
    const ip = this.getClientIp(req)
    const now = Date.now()
    const windowMs = 60_000
    let timestamps = this.ipTimestamps.get(ip) ?? []
    timestamps = timestamps.filter((t) => now - t < windowMs)
    if (timestamps.length >= limit) {
      log.warn(`Local HMI: rate limit hit for ${ip}`)
      res.status(429).json({ error: "Too many requests. Please wait a moment." })
      return false
    }
    timestamps.push(now)
    this.ipTimestamps.set(ip, timestamps)
    return true
  }

  private checkDuplicate(req: express.Request, res: express.Response, key: string): boolean {
    const windowSecs = this.config.hmi?.dedupWindowSeconds ?? 30
    const dedupKey = `${this.getClientIp(req)}:${key}`
    const last = this.dedupCache.get(dedupKey)
    if (last !== undefined && Date.now() - last < windowSecs * 1000) {
      res.status(429).json({ error: "Duplicate submission — please wait before submitting again.", duplicate: true })
      return false
    }
    this.dedupCache.set(dedupKey, Date.now())
    return true
  }

  register(app: express.Application): void {
    // Serve the operator UI
    app.get("/hmi", (req, res) => {
      if (!this.checkToken(req, res)) return
      res.setHeader("Content-Type", "text/html; charset=utf-8")
      res.send(this.buildHtmlPage())
    })

    // API: submit an assistance request (one-touch buttons)
    app.post("/hmi/api/request", express.json({ limit: "8kb" }), async (req, res) => {
      if (!this.checkToken(req, res)) return
      if (!this.checkAllowed(req, res)) return
      if (!this.checkRateLimit(req, res)) return

      const category = req.body?.category as string | undefined
      const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : null

      if (!category || !CATEGORIES.find((c) => c.id === category)) {
        res.status(400).json({ error: "Invalid category" })
        return
      }

      if (!this.checkDuplicate(req, res, `req:${category}`)) return

      const cat = CATEGORIES.find((c) => c.id === category)!
      const machineName = this.config.orgSlug || "Machine"

      const request: LocalRequest = {
        id: crypto.randomUUID(),
        category: category as CategoryId,
        note,
        submittedAt: Date.now(),
        cloudConfirmed: null,
        issueId: null,
      }

      this.recentRequests.unshift(request)
      if (this.recentRequests.length > 100) this.recentRequests.length = 100

      log.info(`Local HMI request: [${category}]${note ? ` "${note}"` : ""}`)

      res.json({
        id: request.id,
        status: "captured",
        message: "Request captured locally. Sending to Relay...",
      })

      setImmediate(async () => {
        try {
          const result = await this.relay.report({
            title: `${cat.label}: ${machineName}`,
            description: note ?? undefined,
            category: category,
            priority: category === "machine_down" || category === "safety" ? "high" : "normal",
          })
          request.cloudConfirmed = result.ok
          request.issueId = result.issueId
          log.info(`Local HMI request ${request.id} cloud result: ok=${result.ok} issueId=${result.issueId}`)
        } catch (err) {
          request.cloudConfirmed = false
          log.error(`Local HMI request ${request.id} cloud error: ${err instanceof Error ? err.message : String(err)}`)
        }
      })
    })

    // API: check status of a previous request (polled by the UI)
    app.get("/hmi/api/request/:id", (req, res) => {
      const r = this.recentRequests.find((x) => x.id === req.params.id)
      if (!r) {
        res.status(404).json({ error: "Not found" })
        return
      }
      res.json({
        id: r.id,
        category: r.category,
        cloudConfirmed: r.cloudConfirmed,
        issueId: r.issueId,
        submittedAt: r.submittedAt,
      })
    })

    // API: submit a suggestion (free-text employee feedback)
    app.post("/hmi/api/suggestion", express.json({ limit: "8kb" }), async (req, res) => {
      if (!this.checkToken(req, res)) return
      if (!this.checkAllowed(req, res)) return
      if (!this.checkRateLimit(req, res)) return

      const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 1000) : ""
      if (!text) {
        res.status(400).json({ error: "Suggestion text is required" })
        return
      }

      if (!this.checkDuplicate(req, res, `suggestion:${text.slice(0, 50)}`)) return

      const machineName = this.config.orgSlug || "Machine"

      const suggestion: LocalSuggestion = {
        id: crypto.randomUUID(),
        text,
        submittedAt: Date.now(),
        cloudConfirmed: null,
        issueId: null,
      }

      this.recentSuggestions.unshift(suggestion)
      if (this.recentSuggestions.length > 50) this.recentSuggestions.length = 50

      log.info(`Local HMI suggestion: "${text.slice(0, 80)}..."`)

      res.json({
        id: suggestion.id,
        status: "captured",
        message: "Suggestion captured locally. Sending to Relay...",
      })

      setImmediate(async () => {
        try {
          const result = await this.relay.report({
            title: `Employee Suggestion: ${machineName}`,
            description: text,
            category: "general",
            priority: "low",
          })
          suggestion.cloudConfirmed = result.ok
          suggestion.issueId = result.issueId
          log.info(`Local HMI suggestion ${suggestion.id} cloud result: ok=${result.ok}`)
        } catch (err) {
          suggestion.cloudConfirmed = false
          log.error(`Local HMI suggestion ${suggestion.id} cloud error: ${err instanceof Error ? err.message : String(err)}`)
        }
      })
    })

    // API: check status of a previous suggestion
    app.get("/hmi/api/suggestion/:id", (req, res) => {
      const s = this.recentSuggestions.find((x) => x.id === req.params.id)
      if (!s) {
        res.status(404).json({ error: "Not found" })
        return
      }
      res.json({
        id: s.id,
        cloudConfirmed: s.cloudConfirmed,
        issueId: s.issueId,
        submittedAt: s.submittedAt,
      })
    })
  }

  status(): object {
    return {
      enabled: true,
      path: "/hmi",
      recentRequests: this.recentRequests.length,
      recentSuggestions: this.recentSuggestions.length,
    }
  }

  private buildHtmlPage(): string {
    const machineName = this.config.orgSlug ? `${this.config.orgSlug} — ` : ""
    const catButtons = CATEGORIES.map(
      (c) => `
      <button
        class="cat-btn"
        style="--btn-color:${c.color}"
        data-cat="${c.id}"
        aria-label="${c.label}"
      >
        <span class="emoji">${c.emoji}</span>
        <span class="label">${c.label}</span>
      </button>`,
    ).join("")

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no">
<title>${machineName}Relay Request Panel</title>
<style>
  *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
  :root{
    --bg:#111827;--surface:#1f2937;--border:#374151;
    --text:#f9fafb;--muted:#9ca3af;
    --green:#16a34a;--red:#dc2626;--yellow:#d97706;
  }
  body{background:var(--bg);color:var(--text);font-family:system-ui,sans-serif;
       min-height:100vh;display:flex;flex-direction:column;align-items:center;
       padding:env(safe-area-inset-top,0) env(safe-area-inset-right,0)
              env(safe-area-inset-bottom,0) env(safe-area-inset-left,0)}
  header{width:100%;background:var(--surface);border-bottom:1px solid var(--border);
         padding:16px 24px;display:flex;align-items:center;gap:12px}
  .logo{width:32px;height:32px;background:#3b82f6;border-radius:8px;
        display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px}
  h1{font-size:18px;font-weight:600}
  main{width:100%;max-width:800px;padding:0 16px 24px;flex:1}
  .tabs{display:flex;border-bottom:1px solid var(--border);margin-bottom:24px}
  .tab-btn{padding:14px 20px;font-size:14px;font-weight:500;border:none;
           background:none;color:var(--muted);cursor:pointer;border-bottom:2px solid transparent;
           margin-bottom:-1px;transition:color .15s,border-color .15s}
  .tab-btn.active{color:var(--text);border-bottom-color:#3b82f6}
  .tab-btn:hover:not(.active){color:var(--text)}
  .tab-panel{display:none}.tab-panel.active{display:block}
  h2{font-size:14px;font-weight:500;color:var(--muted);text-transform:uppercase;
     letter-spacing:.05em;margin-bottom:16px}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}
  .cat-btn{
    background:var(--surface);border:2px solid var(--border);border-radius:12px;
    padding:20px 16px;cursor:pointer;display:flex;flex-direction:column;
    align-items:center;gap:10px;transition:all .15s;min-height:100px
  }
  .cat-btn:hover,.cat-btn:focus{border-color:var(--btn-color);background:color-mix(in srgb,var(--btn-color) 15%,var(--surface));outline:none}
  .cat-btn:active{transform:scale(.97)}
  .cat-btn .emoji{font-size:28px}
  .cat-btn .label{font-size:13px;font-weight:500;text-align:center;line-height:1.3}
  .note-row{margin-top:20px;display:flex;flex-direction:column;gap:8px}
  .note-row label{font-size:13px;color:var(--muted)}
  textarea{width:100%;background:var(--surface);border:1px solid var(--border);
           border-radius:8px;color:var(--text);padding:10px 12px;font-size:14px;
           resize:vertical;min-height:60px;font-family:inherit}
  textarea:focus{outline:2px solid #3b82f6;border-color:transparent}
  .suggestion-row{display:flex;flex-direction:column;gap:12px}
  .suggestion-row p{font-size:13px;color:var(--muted);line-height:1.5}
  .suggestion-textarea{min-height:100px}
  .submit-btn{background:#3b82f6;color:#fff;border:none;border-radius:8px;
              padding:12px 24px;font-size:14px;font-weight:500;cursor:pointer;
              transition:background .15s;align-self:flex-start}
  .submit-btn:hover{background:#2563eb}
  .submit-btn:active{background:#1d4ed8}
  .status-banner{margin-top:20px;padding:14px 18px;border-radius:10px;
                 font-size:14px;display:none;line-height:1.5}
  .status-banner.local{background:color-mix(in srgb,var(--yellow) 20%,var(--surface));
                        border:1px solid var(--yellow);color:var(--text)}
  .status-banner.confirmed{background:color-mix(in srgb,var(--green) 20%,var(--surface));
                             border:1px solid var(--green);color:var(--text)}
  .status-banner.failed{background:color-mix(in srgb,var(--red) 20%,var(--surface));
                         border:1px solid var(--red);color:var(--text)}
  .spinner{display:inline-block;width:14px;height:14px;border:2px solid currentColor;
           border-top-color:transparent;border-radius:50%;animation:spin .6s linear infinite;
           vertical-align:middle;margin-right:6px}
  @keyframes spin{to{transform:rotate(360deg)}}
</style>
</head>
<body>
<header>
  <div class="logo">R</div>
  <h1>${machineName}Request Panel</h1>
</header>
<main>
  <div class="tabs">
    <button class="tab-btn active" data-tab="requests">Assistance</button>
    <button class="tab-btn" data-tab="suggestions">Suggestions</button>
  </div>

  <div id="tab-requests" class="tab-panel active">
    <h2>Select request type</h2>
    <div class="grid">${catButtons}</div>
    <div class="note-row">
      <label for="note">Optional note (leave blank for one-touch)</label>
      <textarea id="note" placeholder="Describe the issue…" rows="2"></textarea>
    </div>
    <div id="req-status" class="status-banner"></div>
  </div>

  <div id="tab-suggestions" class="tab-panel">
    <div class="suggestion-row">
      <h2>Submit a suggestion</h2>
      <p>Share an idea, improvement, or general feedback. Your input is sent to the operations team.</p>
      <textarea id="suggestion-text" class="suggestion-textarea" placeholder="Describe your suggestion or feedback…"></textarea>
      <button class="submit-btn" id="suggestion-submit">Submit Suggestion</button>
    </div>
    <div id="sug-status" class="status-banner"></div>
  </div>
</main>
<script>
(function(){
  // ── Tab switching ──────────────────────────────────────────────────────────
  document.querySelectorAll('.tab-btn').forEach(function(btn){
    btn.addEventListener('click', function(){
      var tab = this.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach(function(b){ b.classList.remove('active'); });
      document.querySelectorAll('.tab-panel').forEach(function(p){ p.classList.remove('active'); });
      this.classList.add('active');
      document.getElementById('tab-' + tab).classList.add('active');
    });
  });

  // ── Shared banner + poll helpers ───────────────────────────────────────────
  function showBanner(el, cls, html){
    el.className = 'status-banner ' + cls;
    el.innerHTML = html;
    el.style.display = 'block';
  }

  function pollStatus(url, el, pollTimer){
    return setInterval(function(){
      fetch(url)
        .then(function(r){ return r.json(); })
        .then(function(data){
          if(data.cloudConfirmed === true){
            clearInterval(pollTimer.ref);
            showBanner(el, 'confirmed', '&#10003; Confirmed by Relay cloud' +
              (data.issueId ? ' &mdash; #' + data.issueId.slice(0,8) : '') + '.');
          } else if(data.cloudConfirmed === false){
            clearInterval(pollTimer.ref);
            showBanner(el, 'failed', '&#9888; Captured locally but could not reach cloud. ' +
              'It will be retried automatically.');
          }
        })
        .catch(function(){ /* ignore poll errors */ });
    }, 1500);
  }

  // ── Assistance requests ────────────────────────────────────────────────────
  var reqBanner = document.getElementById('req-status');
  var noteField = document.getElementById('note');

  document.querySelectorAll('.cat-btn').forEach(function(btn){
    btn.addEventListener('click', function(){
      var cat = this.dataset.cat;
      var note = noteField.value.trim();
      showBanner(reqBanner, 'local', '<span class="spinner"></span> Sending request to Relay&hellip;');

      fetch('/hmi/api/request', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({category: cat, note: note || null})
      })
      .then(function(r){ return r.json(); })
      .then(function(data){
        if(data.error){
          showBanner(reqBanner, 'failed', '&#9888; ' + data.error);
          return;
        }
        noteField.value = '';
        showBanner(reqBanner, 'local', '<span class="spinner"></span> Request captured locally. Waiting for cloud confirmation&hellip;');
        var timer = {ref: null};
        timer.ref = pollStatus('/hmi/api/request/' + data.id, reqBanner, timer);
        setTimeout(function(){
          if(timer.ref){ clearInterval(timer.ref); timer.ref = null; }
        }, 20000);
      })
      .catch(function(){
        showBanner(reqBanner, 'failed', '&#9888; Could not reach gateway. Check network connection.');
      });
    });
  });

  // ── Suggestions ────────────────────────────────────────────────────────────
  var sugBanner = document.getElementById('sug-status');
  var sugText = document.getElementById('suggestion-text');

  document.getElementById('suggestion-submit').addEventListener('click', function(){
    var text = sugText.value.trim();
    if(!text){
      showBanner(sugBanner, 'failed', '&#9888; Please enter a suggestion before submitting.');
      return;
    }
    showBanner(sugBanner, 'local', '<span class="spinner"></span> Sending suggestion to Relay&hellip;');

    fetch('/hmi/api/suggestion', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({text: text})
    })
    .then(function(r){ return r.json(); })
    .then(function(data){
      if(data.error){
        showBanner(sugBanner, 'failed', '&#9888; ' + data.error);
        return;
      }
      sugText.value = '';
      showBanner(sugBanner, 'local', '<span class="spinner"></span> Suggestion captured. Waiting for cloud confirmation&hellip;');
      var timer = {ref: null};
      timer.ref = pollStatus('/hmi/api/suggestion/' + data.id, sugBanner, timer);
      setTimeout(function(){
        if(timer.ref){ clearInterval(timer.ref); timer.ref = null; }
      }, 20000);
    })
    .catch(function(){
      showBanner(sugBanner, 'failed', '&#9888; Could not reach gateway. Check network connection.');
    });
  });
})();
</script>
</body>
</html>`
  }
}
