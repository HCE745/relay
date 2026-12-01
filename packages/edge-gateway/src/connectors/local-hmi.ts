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

export class LocalHmiConnector {
  private config: GatewayConfig
  private relay: RelayClient
  /** In-memory log of recent requests (last 100). Not persisted across restarts. */
  private recentRequests: LocalRequest[] = []

  constructor(config: GatewayConfig, relay: RelayClient) {
    this.config = config
    this.relay = relay
  }

  register(app: express.Application): void {
    // Serve the operator UI
    app.get("/hmi", (_req, res) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8")
      res.send(this.buildHtmlPage())
    })

    // API: submit a request (called from the UI form via fetch)
    app.post("/hmi/api/request", express.json({ limit: "8kb" }), async (req, res) => {
      const category = req.body?.category as string | undefined
      const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : null

      if (!category || !CATEGORIES.find((c) => c.id === category)) {
        res.status(400).json({ error: "Invalid category" })
        return
      }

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

      // Respond immediately — cloud confirmation runs async
      res.json({
        id: request.id,
        status: "captured",
        message: "Request captured locally. Sending to Relay...",
      })

      // Submit to cloud asynchronously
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
  }

  status(): object {
    return {
      enabled: true,
      path: "/hmi",
      recentRequests: this.recentRequests.length,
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
  main{width:100%;max-width:800px;padding:24px 16px;flex:1}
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
  #status-banner{margin-top:20px;padding:14px 18px;border-radius:10px;
                 font-size:14px;display:none;line-height:1.5}
  #status-banner.local{background:color-mix(in srgb,var(--yellow) 20%,var(--surface));
                        border:1px solid var(--yellow);color:var(--text)}
  #status-banner.confirmed{background:color-mix(in srgb,var(--green) 20%,var(--surface));
                             border:1px solid var(--green);color:var(--text)}
  #status-banner.failed{background:color-mix(in srgb,var(--red) 20%,var(--surface));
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
  <h2>Select request type</h2>
  <div class="grid">${catButtons}</div>
  <div class="note-row">
    <label for="note">Optional note (leave blank for one-touch)</label>
    <textarea id="note" placeholder="Describe the issue…" rows="2"></textarea>
  </div>
  <div id="status-banner"></div>
</main>
<script>
(function(){
  var banner = document.getElementById('status-banner');
  var noteField = document.getElementById('note');
  var pendingId = null;
  var pollTimer = null;

  function showBanner(cls, html){
    banner.className = cls;
    banner.innerHTML = html;
    banner.style.display = 'block';
  }

  function pollStatus(id){
    fetch('/hmi/api/request/' + id)
      .then(function(r){ return r.json(); })
      .then(function(data){
        if(data.cloudConfirmed === true){
          clearInterval(pollTimer);
          pollTimer = null;
          showBanner('confirmed', '&#10003; Request confirmed by Relay cloud' +
            (data.issueId ? ' &mdash; Issue #' + data.issueId.slice(0,8) : '') + '.');
        } else if(data.cloudConfirmed === false){
          clearInterval(pollTimer);
          pollTimer = null;
          showBanner('failed', '&#9888; Request captured locally but could not reach cloud. ' +
            'It will be retried automatically.');
        }
        // null means still pending — keep polling
      })
      .catch(function(){ /* ignore poll errors */ });
  }

  document.querySelectorAll('.cat-btn').forEach(function(btn){
    btn.addEventListener('click', function(){
      var cat = this.dataset.cat;
      var note = noteField.value.trim();
      showBanner('local', '<span class="spinner"></span> Sending request to Relay&hellip;');

      fetch('/hmi/api/request', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({category: cat, note: note || null})
      })
      .then(function(r){ return r.json(); })
      .then(function(data){
        pendingId = data.id;
        noteField.value = '';
        showBanner('local', '<span class="spinner"></span> Request captured locally. Waiting for cloud confirmation&hellip;');
        if(pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(function(){ pollStatus(pendingId); }, 1500);
        // Auto-clear poll after 20s regardless
        setTimeout(function(){
          if(pollTimer){ clearInterval(pollTimer); pollTimer = null; }
        }, 20000);
      })
      .catch(function(err){
        showBanner('failed', '&#9888; Could not reach gateway. Check network connection.');
      });
    });
  });
})();
</script>
</body>
</html>`
  }
}
