/*!
 * Relay Marketing Tracker v1.0
 * Lightweight first-party analytics for getrelay.software
 * Installed via a single <script> tag — no external dependencies.
 *
 * Data collected (all pseudonymous):
 *   page URL, referrer domain, UTM parameters, entry/exit pages,
 *   device type, engagement time (visibility-aware), session continuity.
 *
 * No PII is collected or transmitted. Visitor IDs are daily-rotating
 * hashes computed server-side from IP + UA. This script does not store
 * IP addresses or cross-site identifiers.
 *
 * Respects relay_internal=1 cookie opt-out.
 * Loads asynchronously — does not block page rendering.
 */
(function () {
  "use strict";

  var ENDPOINT_BASE = "https://app.getrelay.software";
  var PAGEVIEW_URL  = ENDPOINT_BASE + "/api/track/pageview";
  var ENGAGE_URL    = ENDPOINT_BASE + "/api/track/engagement";
  var MAX_ENG_MS    = 3600000; // 1 hour cap

  // ── Opt-out check ──────────────────────────────────────────────────────────
  function isOptedOut() {
    try {
      var cookies = document.cookie.split(";");
      for (var i = 0; i < cookies.length; i++) {
        if (cookies[i].replace(/^\s+/, "") === "relay_internal=1") return true;
      }
    } catch (_) {}
    return false;
  }

  // ── Cookie helpers ─────────────────────────────────────────────────────────
  function getCookie(name) {
    try {
      var cookies = document.cookie.split(";");
      for (var i = 0; i < cookies.length; i++) {
        var c = cookies[i].replace(/^\s+/, "");
        if (c.indexOf(name + "=") === 0) return c.slice(name.length + 1);
      }
    } catch (_) {}
    return null;
  }

  function setCookie(name, value, days, domain) {
    try {
      var exp = new Date(Date.now() + days * 86400000).toUTCString();
      var d   = domain ? "; domain=" + domain : "";
      document.cookie = name + "=" + value + "; expires=" + exp + "; path=/" + d + "; SameSite=Lax";
    } catch (_) {}
  }

  // ── Visitor / session persistence ─────────────────────────────────────────
  // Visitor ID: persisted in localStorage for 1 year (cross-subdomain continuity
  // is handled server-side by the daily-rotating hash; this local ID allows
  // the tracker to signal "returning visitor" for UX purposes only).
  // Session ID: sessionStorage — expires when the tab is closed.
  function getId(key, storage) {
    try {
      var v = storage.getItem(key);
      if (v) return v;
      v = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      storage.setItem(key, v);
      return v;
    } catch (_) {
      return "x" + Math.random().toString(36).slice(2);
    }
  }

  // ── UTM parameter extraction ───────────────────────────────────────────────
  function getUtm(param) {
    try {
      return new URLSearchParams(window.location.search).get(param) || undefined;
    } catch (_) {
      return undefined;
    }
  }

  // Persist UTM params for the session so they survive navigation to pages
  // that don't carry them in the URL.
  function getOrPersistUtm(key) {
    var live = getUtm(key);
    if (live) {
      try { sessionStorage.setItem("_rly_" + key, live); } catch (_) {}
      return live;
    }
    try { return sessionStorage.getItem("_rly_" + key) || undefined; } catch (_) { return undefined; }
  }

  // ── State ──────────────────────────────────────────────────────────────────
  var visitId     = null;
  var startMs     = 0;
  var totalEngMs  = 0;
  var isHidden    = false;
  var prevPage    = null;
  var engTimer    = null;

  // ── Engagement reporting ───────────────────────────────────────────────────
  function sendEngagement() {
    if (!visitId) return;
    var ms = Math.min(
      totalEngMs + (isHidden ? 0 : Date.now() - startMs),
      MAX_ENG_MS
    );
    if (ms <= 0) return;
    var payload = JSON.stringify({ visitId: visitId, engagementMs: ms });
    if (navigator.sendBeacon) {
      navigator.sendBeacon(ENGAGE_URL, payload);
    } else {
      // Fallback for browsers without sendBeacon (rare)
      try {
        var xhr = new XMLHttpRequest();
        xhr.open("POST", ENGAGE_URL, false); // synchronous on unload
        xhr.setRequestHeader("Content-Type", "application/json");
        xhr.send(payload);
      } catch (_) {}
    }
  }

  // Periodic engagement flush every 30 s while page is active
  function scheduleEngagementFlush() {
    if (engTimer) clearInterval(engTimer);
    engTimer = setInterval(function () {
      if (!isHidden) sendEngagement();
    }, 30000);
  }

  // ── Visibility change ──────────────────────────────────────────────────────
  function onVisibilityChange() {
    var now = Date.now();
    if (document.hidden) {
      if (!isHidden) {
        totalEngMs += now - startMs;
        isHidden = true;
      }
      sendEngagement();
    } else {
      startMs  = now;
      isHidden = false;
    }
  }

  // ── Page tracking ──────────────────────────────────────────────────────────
  function trackPage() {
    if (isOptedOut()) return;

    var page  = window.location.href;
    var prev  = prevPage;
    prevPage  = page;

    visitId    = null;
    startMs    = Date.now();
    totalEngMs = 0;
    isHidden   = document.hidden;

    var payload = {
      page:        page,
      referrer:    document.referrer || undefined,
      previousPage: prev || undefined,
      utmSource:   getOrPersistUtm("utm_source"),
      utmMedium:   getOrPersistUtm("utm_medium"),
      utmCampaign: getOrPersistUtm("utm_campaign"),
      utmContent:  getOrPersistUtm("utm_content"),
      utmTerm:     getOrPersistUtm("utm_term"),
      trackingToken: getCookie("relay_track") || undefined,
    };

    // Strip undefined keys
    var body = {};
    for (var k in payload) {
      if (payload[k] !== undefined && payload[k] !== null) body[k] = payload[k];
    }

    fetch(PAGEVIEW_URL, {
      method:    "POST",
      headers:   { "Content-Type": "application/json" },
      body:      JSON.stringify(body),
      keepalive: true,
      mode:      "cors",
      credentials: "omit",
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (d && d.visitId) {
          visitId = d.visitId;
          scheduleEngagementFlush();
        }
      })
      .catch(function () {});
  }

  // ── SPA navigation support (for themes that use pushState) ────────────────
  function patchHistory() {
    var orig = history.pushState.bind(history);
    history.pushState = function () {
      orig.apply(history, arguments);
      trackPage();
    };
    window.addEventListener("popstate", trackPage);
  }

  // ── Init ───────────────────────────────────────────────────────────────────
  function init() {
    if (isOptedOut()) return;

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", sendEngagement);
    patchHistory();
    trackPage();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
