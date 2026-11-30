// Terminal reporting interface — lightweight, embedded-browser compatible.
//
// Designed for use inside HMI/SCADA/MES embedded browsers (FactoryTalk View SE,
// WinCC, Ignition, TwinCAT HMI, EcoStruxure, InTouch, GOT Series, NA Series,
// Pro-face GP4000, mapp View, Weintek EasyBuilder).
//
// Characteristics:
//   - No client-side framework dependency; plain HTML form with minimal JS
//   - Works in legacy embedded browsers (IE11-class Trident, old WebKit)
//   - No popups, no dialogs, no session storage, no service worker
//   - Iframe-embeddable: no X-Frame-Options / CSP frame-ancestors restriction from this page
//   - POST submits to /api/issues via authenticated session (employee must be logged in),
//     OR uses an external device token if configured via URL param ?token=<raw>
//   - Minimal JS: form submit only, no React, no bundled JS required
//
// URL: /terminal/[orgSlug]?token=<device-token>  (device mode, no login required)
//      /terminal/[orgSlug]                        (session mode, employee must be logged in)
//
// IMPORTANT: This interface is for issue reporting only. It is NOT an emergency
// notification system, safety interlock, or replacement for required industrial
// safety equipment.

import { notFound } from "next/navigation"
import { prisma } from "@/lib/prisma"

interface PageProps {
  params: Promise<{ orgSlug: string }>
  searchParams: Promise<{ token?: string; compact?: string }>
}

export default async function TerminalPage({ params, searchParams }: PageProps) {
  const { orgSlug } = await params
  const { token: rawToken, compact } = await searchParams

  const org = await prisma.organization.findUnique({
    where: { slug: orgSlug },
    select: { id: true, name: true, logo: true },
  })
  if (!org) notFound()

  const isCompact = compact === "1"

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
        <title>Report Issue — {org.name}</title>
        <style>{`
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
            font-size: 16px;
            background: #0f172a;
            color: #e2e8f0;
            min-height: 100vh;
            display: flex;
            flex-direction: column;
            align-items: center;
            padding: ${isCompact ? "12px 12px" : "24px 16px"};
          }
          .card {
            background: #1e293b;
            border: 1px solid #334155;
            border-radius: 12px;
            padding: ${isCompact ? "16px" : "24px"};
            width: 100%;
            max-width: 480px;
          }
          .header {
            margin-bottom: ${isCompact ? "12px" : "20px"};
            display: flex;
            align-items: center;
            gap: 10px;
          }
          .header h1 {
            font-size: ${isCompact ? "16px" : "20px"};
            font-weight: 700;
            color: #f1f5f9;
          }
          .header .org { font-size: 12px; color: #64748b; margin-top: 2px; }
          .dot {
            width: 8px; height: 8px;
            background: #10b981; border-radius: 50%;
            flex-shrink: 0; margin-left: auto;
          }
          label {
            display: block;
            font-size: 12px;
            font-weight: 600;
            color: #94a3b8;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            margin-bottom: 6px;
          }
          input, textarea, select {
            width: 100%;
            background: #0f172a;
            border: 1px solid #334155;
            border-radius: 8px;
            padding: 10px 12px;
            font-size: 15px;
            color: #f1f5f9;
            outline: none;
            transition: border-color 0.15s;
            font-family: inherit;
          }
          input:focus, textarea:focus, select:focus {
            border-color: #3b82f6;
          }
          textarea { resize: vertical; min-height: ${isCompact ? "72px" : "96px"}; }
          select option { background: #1e293b; }
          .field { margin-bottom: ${isCompact ? "12px" : "16px"}; }
          button[type=submit] {
            width: 100%;
            padding: ${isCompact ? "10px" : "13px"};
            background: #3b82f6;
            color: #fff;
            border: none;
            border-radius: 8px;
            font-size: 16px;
            font-weight: 600;
            cursor: pointer;
            margin-top: ${isCompact ? "4px" : "8px"};
            font-family: inherit;
          }
          button[type=submit]:hover { background: #2563eb; }
          button[type=submit]:disabled { background: #334155; cursor: not-allowed; }
          #status {
            margin-top: 12px;
            padding: 10px 14px;
            border-radius: 8px;
            font-size: 14px;
            display: none;
          }
          #status.ok  { background: #064e3b; color: #6ee7b7; border: 1px solid #065f46; }
          #status.err { background: #450a0a; color: #fca5a5; border: 1px solid #7f1d1d; }
          .required { color: #f87171; margin-left: 2px; }
          .notice {
            font-size: 11px;
            color: #475569;
            margin-top: ${isCompact ? "12px" : "20px"};
            text-align: center;
            line-height: 1.4;
          }
        `}</style>
      </head>
      <body>
        <div className="card">
          <div className="header">
            <div>
              <h1>Report Issue</h1>
              <div className="org">{org.name}</div>
            </div>
            <span className="dot" id="dot" title="Connected" />
          </div>

          <form id="form">
            <div className="field">
              <label htmlFor="title">Issue Title <span className="required">*</span></label>
              <input
                id="title"
                name="title"
                type="text"
                placeholder="Describe the problem briefly"
                maxLength={200}
                required
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>

            <div className="field">
              <label htmlFor="category">Category</label>
              <select id="category" name="category">
                <option value="GENERAL">General</option>
                <option value="EQUIPMENT_BREAKDOWN">Equipment Breakdown</option>
                <option value="MAINTENANCE">Maintenance</option>
                <option value="SAFETY">Safety Hazard</option>
                <option value="SUPPLY_SHORTAGE">Supply Shortage</option>
                <option value="FACILITY">Facility</option>
                <option value="INJURY">Injury</option>
                <option value="VEHICLE">Vehicle</option>
                <option value="EMPLOYEE">Employee</option>
              </select>
            </div>

            {!isCompact && (
              <div className="field">
                <label htmlFor="description">Details (optional)</label>
                <textarea
                  id="description"
                  name="description"
                  placeholder="Additional details, location within facility, steps taken…"
                  maxLength={2000}
                />
              </div>
            )}

            <button type="submit" id="submit-btn">Submit Issue</button>
            <div id="status" />
          </form>

          <p className="notice">
            For life-threatening emergencies, call 911 immediately.
            This form is for non-emergency issue reporting only.
          </p>
        </div>

        <script dangerouslySetInnerHTML={{ __html: `
(function() {
  var form = document.getElementById('form');
  var btn  = document.getElementById('submit-btn');
  var statusEl = document.getElementById('status');
  var token = ${rawToken ? JSON.stringify(rawToken) : "null"};
  var orgSlug = ${JSON.stringify(orgSlug)};

  function showStatus(msg, isError) {
    statusEl.textContent = msg;
    statusEl.className = isError ? 'err' : 'ok';
    statusEl.style.display = 'block';
  }

  function uuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      var r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  form.addEventListener('submit', function(e) {
    e.preventDefault();
    var title = document.getElementById('title').value.trim();
    var category = document.getElementById('category').value;
    var descEl = document.getElementById('description');
    var description = descEl ? descEl.value.trim() : '';

    if (!title) { showStatus('Title is required.', true); return; }

    btn.disabled = true;
    btn.textContent = 'Submitting…';
    statusEl.style.display = 'none';

    var url, headers, body;
    if (token) {
      url = '/api/ext/v1/report';
      headers = {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token,
        'Idempotency-Key': uuid(),
      };
      body = JSON.stringify({ title: title, category: category, description: description || undefined });
    } else {
      url = '/api/issues';
      headers = { 'Content-Type': 'application/json' };
      body = JSON.stringify({ title: title, category: category, description: description || undefined });
    }

    fetch(url, { method: 'POST', headers: headers, body: body })
      .then(function(r) {
        return r.json().then(function(d) { return { ok: r.ok, status: r.status, data: d }; });
      })
      .then(function(result) {
        if (result.ok) {
          showStatus('Issue reported. Thank you.', false);
          form.reset();
        } else {
          var msg = (result.data && result.data.error) ? result.data.error : 'Submission failed. Please try again.';
          showStatus(msg, true);
        }
      })
      .catch(function() {
        showStatus('Network error. Please check your connection.', true);
      })
      .finally(function() {
        btn.disabled = false;
        btn.textContent = 'Submit Issue';
      });
  });
})();
        ` }} />
      </body>
    </html>
  )
}
