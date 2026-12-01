# Relay Development Backlog

_Last updated: 2026-12-01_

This document is the single source of outstanding development work. It is updated after each deployment and must not be used to initiate development without explicit authorization.

---

## Deployed: Website Analytics v2 — Engagement + Sales CRM Access (45903b6, 2026-12-01)

**Website Analytics v2**
- Migration 0081: 7 new columns on WebsiteVisit (hostname, os, engagementMs, previousPage, isEntry, isInternal, exclusionReason) + 2 indexes
- Visibility-aware engagement tracking: sendBeacon on tab hide/unload; pauses when tab is backgrounded
- POST `/api/track/engagement`: idempotent update (only increases, capped at 1h); returns visitId
- POST `/api/track/pageview` now awaits create + returns visitId; adds OS parsing, internal detection, entry detection
- Internal traffic exclusion: INTERNAL_IPS env var, relay_internal=1 cookie, session= cookie (customers + CRM users), .vercel.app preview hosts
- GET/POST/DELETE `/api/track/internal-opt-out`: persistent browser-level opt-out cookie (1yr)
- GET `/api/sales/website-analytics`: full analytics accessible to all CRM roles (not super-admin-only); bounce rate, avg engagement, entry pages, conversion funnel, previous-period comparison, OS breakdown
- GET `/api/sales/website-analytics/sessions/[sessionId]`: chronological session detail view
- POST `/api/sales/website-analytics/exclude`: superAdmin-only bulk internal marking
- `/sales/website-analytics` dashboard and `/sales/website-analytics/sessions/[id]` detail pages
- Website Analytics nav item added to sales CRM sidebar (Globe icon)

**Verification (production)**
- visitId returned from pageview; hostname and os written to DB ✓
- engagementMs updates via sendBeacon ✓
- Authenticated session (session= cookie) → isInternal=true, exclusionReason=authenticated_session ✓
- All analytics routes → 307 redirect for unauthenticated requests ✓

---

## Deployed: Website Analytics + Integration Catalog (1ed8b6c + 86bc090, 2026-12-01)

**Website Visitor Analytics**
- First-party pseudonymous tracking: visitorId/sessionId via sha256(ip:ua:day/hour) — raw IP never stored
- Bot detection rejects crawlers/scanners before DB write
- POST `/api/track/pageview`: fire-and-forget, Vercel geo headers, normalized referrer, relay_track cookie attribution
- WebsiteTracker client component (usePathname) in root layout, skips /super-admin, /api, /sales paths
- CRM analytics dashboard at `/super-admin/crm/analytics`: KPIs, daily timeseries, top pages, referrers, countries, devices, browsers, new vs returning, attribution
- GET `/api/super-admin/crm/website-analytics`: 15 parallel Prisma queries; superAdmin auth required
- GET `/api/super-admin/crm/prospects/attribution`: per-prospect link click + website visit history
- WebsiteVisit model; migration 0080 applied to production 2026-12-01

**Integration Catalog**
- All 6 Allen-Bradley packages now visible and downloadable: edge-gateway v1.1.0 + 5 HMI template packages
- Status `source_available` added (downloadable source, hardware validation pending)
- Download button uses JS fetch → signed URL redirect (was: plain anchor opening JSON in tab)
- GitHub Actions `ab-packages` job uploads all 5 AB ZIPs automatically on push; edge-gateway job updated to upload ZIP
- TD5 resolved: all 6 ZIPs confirmed uploaded to Supabase Storage (CI HTTP 200)

---

## Deployed: Allen-Bradley Integration v1.1.1 (744994a, 2026-12-01)

**Industrial Gateway — EtherNet/IP + Local HMI**
- EtherNet/IP CIP connector for ControlLogix/CompactLogix/Micro800 (`ethernet-ip` v2.0.0, MIT)
- Local HMI web interface at `GET /hmi`: one-touch category buttons, suggestions tab
- Per-IP rate limiting, duplicate prevention, configurable IP allowlist (`hmi.allowedNetworks`)
- PCCC protocol (SLC 500, MicroLogix 1000, PLC-5) documented as unsupported limitation
- Notification dispatch fixed: `/api/ext/v1/report` now calls `autoRouteIssue` + `dispatchNotificationRules` + push notifications after issue creation

**HMI Integration Templates**
- 5 Allen-Bradley packages: FT View ME (.xfd/.gob/.L5X), FT View SE (.xml), PV800/CCW (.xfd), PV5000/View Designer (.vpd), FT Optix (C# NetLogic)
- All labeled "SOURCE FILE — Not runtime-tested on physical hardware"
- ZIP packages in `packages/edge-gateway/dist/` with SHA256 checksums in PACKAGE_REGISTRY

**Infrastructure**
- No migration; gateway + download center changes only
- Supabase Storage upload: completed via GitHub Actions CI (see above)

---

## Deployed: Phase II Stage 1 — Operational Execution (e21fe4e, 2026-11-30)

**Assignment depth**
- Subtask checklists with inline toggle
- Multiple participants (owner + participants)
- Acknowledge workflow (assignee bell button)
- Manager approval workflow with approve/reject modal
- Start date, completion note/photo requirements, approval gate
- Assignment templates (create, apply at assignment creation)
- Recurrence (spawn via cron, daily/weekly/monthly/custom)

**Digital Andon (Assistance Requests)**
- One-touch category request: Maintenance, Quality, Materials, Supervisor, Safety, IT, Other
- Full status workflow: pending → acknowledged → en_route → in_progress → resolved
- Auto-routing via existing RoutingRule infrastructure + supervisor fallback
- Response and resolution time tracking
- Escalation cron: safety at 5 min, all others at 15 min

**Unified Operational Inbox**
- Aggregates assignments, issues, assistance requests, pending approvals, overdue
- Filter tabs: All / Mine / Approvals / Overdue
- Priority + overdue sorting

**Infrastructure**
- Migration 0079 applied to production 2026-11-30
- Vercel crons: assignment-reminders (every 30m), assistance-escalation (every 5m)
- Inbox and Assistance added to nav and all role access configs

---

## Outstanding Backlog

### High priority

**P1 — Test infrastructure repair**
The Jest test suite has a pre-existing Babel parse error affecting 57+ test suites (SyntaxError on `using` keyword and optional chaining in TypeScript). None of these failures were introduced by Phase II Stage 1. The root cause is a Babel/Jest version mismatch (`@babel/parser` does not support all TypeScript 5.x syntax used in the test files). Resolution requires upgrading `@babel/parser` and `@babel/preset-typescript` or switching to `ts-jest` for the transform.
- **Files affected:** `src/__tests__/*.test.ts` — all test files share the parse failure
- **Blocker:** No new feature or regression tests can run until this is resolved
- **Suggested fix:** `npm install --save-dev @babel/core@^7.24 @babel/parser@^7.24 @babel/preset-typescript@^7.24 ts-jest` and update `jest.config.js` transform

**P2 — Operational analytics (Phase II Stage 2)**
Not yet scoped or authorized. Would extend the analytics module with:
- Assignment completion rate by department / assignee
- Assistance request volume and response-time trends
- Overdue rate and escalation frequency
- Recurrence on-time delivery tracking
Requires additional DB aggregation queries and analytics-dashboard widgets. Do not begin without explicit authorization.

---

### Medium priority

**M1 — Assistance requests: location/workstation pre-population**
The `AssistanceRequestButton` modal does not pre-populate `locationId`, `workstation`, or `assetId` from the user's profile or URL context. A user scanning a machine QR code should have those fields auto-filled. The QR code flow already passes `?assetId=` and `?locationId=` params to various pages; extending it to `/assistance?assetId=X` would pre-populate the request.

**M2 — Assignment templates: full CRUD UI**
The templates API (`/api/assignment-templates`) is complete. There is no management UI yet — templates can only be created via the API or seeded. A templates management page under `/settings/templates` or `/assignments/templates` is needed for managers to create, edit, and deactivate templates.

**M3 — Recurrence management UI**
`AssignmentRecurrence` records can be created via API but there is no UI for creating or editing them. A recurrence editor (frequency, interval, days-of-week, end date) should be added to the assignment form for managers.

**M4 — Inbox unread badge in sidebar**
The sidebar nav item for Inbox has no live unread/action count badge. The `/api/inbox` response already returns `counts.total`, `counts.approvals`, `counts.unacknowledged`. Surfacing a badge in the sidebar requires either a lightweight client-side poll or a server component wrapper on the layout.

**M5 — Assistance completion photo requirement**
`requiresCompletionPhoto` is wired through the schema and API but the UI does not currently enforce photo upload on the completion flow. The photo upload mechanism exists on issues; it needs to be plumbed into the assignment completion path.

---

### Low priority / deferred

**L1 — Participant notifications**
When an assignment is created with additional participants, they receive no notification. The API creates the `AssignmentParticipant` records but does not dispatch push notifications or in-app notifications to participant users. Straightforward addition to `POST /api/assignments`.

**L2 — Subtask re-ordering UI**
Subtasks have a `sortOrder` field but the detail UI does not support drag-to-reorder. Currently order is set only at creation time.

**L3 — Recurrence pause / resume**
`AssignmentRecurrence.isActive` can be toggled via API PATCH but there is no UI for it.

**L4 — Assistance request history / analytics per category**
No reporting on assistance request volume, category breakdown, or response times exists yet. This is a natural extension of M2 above and should be coordinated with the Phase II Stage 2 analytics work.

---

## Explicitly Out of Scope

Per the Phase II specification, the following will not be built in this product area:

- Production scheduling
- Inventory management
- Payroll or timekeeping
- Workforce scheduling
- Full maintenance management (CMMS)
- Project budgeting or Gantt charts
- Comprehensive quality management systems
- Additional manufacturer-specific integrations

Assistance requests must not be represented as emergency notification systems, certified safety controls, or replacements for required industrial safety equipment.

---

## Infrastructure / Technical Debt

**TD1 — Jest/Babel parse errors** (see P1 above — highest priority)

**TD2 — `packages/database` migration** (monorepo phase 6)
The monorepo migration (apps/relay, apps/cleaning) is complete through Phase 5. Phase 6 (extracting `packages/database` with shared Prisma schema tooling) is deferred. Each app still maintains its own Prisma schema.

**TD3 — Vercel cron authentication**
Cron routes use `CRON_SECRET` bearer token auth. If `CRON_SECRET` is unset in production, the crons return 401 silently. Confirm the env var is set in the Vercel project dashboard.

**TD4 — `Attachment.assignmentId` back-reference**
Migration 0079 adds `assignmentId` to `Attachment` but the existing attachment upload flow does not set it. File attachments added from the assignment detail view will not be linked until the upload endpoint is updated to accept and store `assignmentId`.

**TD5 — Integration package storage upload** ✓ RESOLVED 2026-12-01
All 6 ZIPs uploaded to Supabase Storage via GitHub Actions `ab-packages` + `edge-gateway` jobs. Download Center returns signed URLs for all packages. Future releases auto-upload on push to main.
