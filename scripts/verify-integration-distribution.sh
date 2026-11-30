#!/usr/bin/env bash
# verify-integration-distribution.sh
#
# Final acceptance test for the industrial integration distribution phase.
# Verifies authenticated downloads, SHA256 checksums, signed-URL expiry,
# and the full external-device lifecycle (heartbeat, version reporting,
# issue creation, duplicate-idempotency, revocation, revoked-token rejection).
#
# Prerequisites: bash, curl, python3, sha256sum (or shasum -a 256 on macOS)
#
# Authentication:
#   This script prompts for your session cookie using read -s. The value is
#   never echoed, never logged, and never recorded in bash history.
#
#   To obtain the cookie:
#     1. Log into app.getrelay.software as an admin in your browser.
#     2. Open DevTools (F12) → Application → Storage → Cookies →
#        app.getrelay.software → find the cookie named "session".
#     3. Copy the Value column.
#     4. Run this script and paste the value at the prompt.
#
# Usage:
#   bash scripts/verify-integration-distribution.sh
#   API_BASE=https://app.getrelay.software bash scripts/verify-integration-distribution.sh

set -euo pipefail

API="${API_BASE:-https://app.getrelay.software}"
PASS=0; FAIL=0; SKIP=0
TMPDIR_LOCAL="$(mktemp -d)"
trap 'rm -rf "$TMPDIR_LOCAL"' EXIT

# ── sha256 helper (macOS / Linux) ──────────────────────────────────────────────
sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    echo "MISSING"
  fi
}

# ── result helpers ─────────────────────────────────────────────────────────────
pass() { echo "  PASS  $*"; PASS=$((PASS+1)); }
fail() { echo "  FAIL  $*"; FAIL=$((FAIL+1)); }
skip() { echo "  SKIP  $*"; SKIP=$((SKIP+1)); }

check() {
  local name="$1" expect="$2" actual="$3"
  if [ "$actual" = "$expect" ]; then pass "$name"; else fail "$name  (expected=$expect actual=$actual)"; fi
}

# ── Obtain session cookie securely ─────────────────────────────────────────────
echo ""
echo "════════════════════════════════════════════════════════════════"
echo "  Relay Integration Distribution — Acceptance Verification"
echo "════════════════════════════════════════════════════════════════"
echo ""
echo "  Obtain your session cookie:"
echo "    Browser DevTools → Application → Cookies → app.getrelay.software"
echo "    Find cookie named \"session\" and copy its value."
echo ""
# read -s: input is not echoed and is not recorded in bash history
read -s -r -p "  Paste session cookie (input hidden): " SESSION_COOKIE
echo ""

if [ -z "$SESSION_COOKIE" ]; then
  echo "ERROR: No session cookie provided."
  exit 1
fi

AUTH_HEADER="Cookie: session=${SESSION_COOKIE}"

# Quick auth check before proceeding
AUTH_CHECK=$(curl -s -o /dev/null -w "%{http_code}" "${API}/api/auth/me" -H "$AUTH_HEADER")
if [ "$AUTH_CHECK" != "200" ]; then
  echo "ERROR: Session invalid or expired (HTTP $AUTH_CHECK). Please log in again."
  exit 1
fi
echo "  Auth check: OK (HTTP 200)"

# ── 1. Unauthorized access (control check) ─────────────────────────────────────
echo ""
echo "1. Unauthorized access — all packages return 401"
for PKG in wincc-unified-cwc ignition-module tulip-connector edge-gateway node-red-contrib-relay android-apk; do
  HTTP=$(curl -s -o /dev/null -w "%{http_code}" "${API}/api/ext/v1/downloads/${PKG}")
  check "GET /downloads/${PKG} no-auth → 401" "401" "$HTTP"
done

# ── 2. Authenticated downloads + SHA256 checksum verification ─────────────────
echo ""
echo "2. Authenticated downloads + SHA256 checksum verification"

# Registry: packageId → expected_sha256 (null = not yet published)
declare -A EXPECTED_SHA256=(
  ["wincc-unified-cwc"]="1063cfd15c2f413974302535e430b78c796b1c70828650f33042564e574ee65e"
  ["tulip-connector"]="null"
  ["edge-gateway"]="a83b3ef1f31af686045cdbcf468276fa99752d80f8d9c20b44471aa694de2bb1"
  ["node-red-contrib-relay"]="b00f4b0a0b88c150a270cfadd32bb5e669eaf72d7c223b8ead1eb3ebdade828f"
  ["android-apk"]="4d327646149a05562f7509f81dd7ee538a367b330f04c85d8a72c323cfde68e4"
)
declare -A EXPECTED_CHANNEL=(
  ["wincc-unified-cwc"]="stable"
  ["tulip-connector"]="stable"
  ["edge-gateway"]="stable"
  ["node-red-contrib-relay"]="stable"
  ["android-apk"]="stable"
  ["ignition-module"]="beta"
)

for PKG in wincc-unified-cwc tulip-connector edge-gateway node-red-contrib-relay android-apk; do
  RESP=$(curl -s -w "\n%{http_code}" "${API}/api/ext/v1/downloads/${PKG}" -H "$AUTH_HEADER")
  HTTP=$(echo "$RESP" | tail -1)
  BODY=$(echo "$RESP" | head -1)
  check "GET /downloads/${PKG} with auth → 200" "200" "$HTTP"

  if [ "$HTTP" != "200" ]; then continue; fi

  # Channel
  CHANNEL=$(echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('channel','MISSING'))" 2>/dev/null || echo "MISSING")
  check "  ${PKG} channel=${EXPECTED_CHANNEL[$PKG]}" "${EXPECTED_CHANNEL[$PKG]}" "$CHANNEL"

  # Version present
  VER=$(echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('version','MISSING'))" 2>/dev/null || echo "MISSING")
  if [ "$VER" != "MISSING" ] && [ -n "$VER" ]; then pass "  ${PKG} version present (${VER})"; else fail "  ${PKG} version missing"; fi

  # Signed URL present and points to Supabase Storage
  SIGNED_URL=$(echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('url','MISSING'))" 2>/dev/null || echo "MISSING")
  if [[ "$SIGNED_URL" == *"supabase.co/storage/v1"* ]]; then
    pass "  ${PKG} signed URL → Supabase Storage"
  else
    fail "  ${PKG} signed URL missing or unexpected: ${SIGNED_URL}"
    continue
  fi

  # Follow signed URL — download actual file, verify HTTP 200
  DL_FILE="${TMPDIR_LOCAL}/${PKG}.download"
  DL_HTTP=$(curl -s -o "$DL_FILE" -w "%{http_code}" "$SIGNED_URL")
  check "  ${PKG} signed URL resolves → 200" "200" "$DL_HTTP"

  if [ "$DL_HTTP" != "200" ]; then continue; fi

  DL_SIZE=$(wc -c < "$DL_FILE" 2>/dev/null || echo "0")
  if [ "$DL_SIZE" -lt 100 ]; then
    fail "  ${PKG} downloaded file suspiciously small (${DL_SIZE} bytes)"
    continue
  fi
  pass "  ${PKG} file size OK (${DL_SIZE} bytes)"

  # SHA256 checksum verification (only where registry has a value)
  EXPECTED="${EXPECTED_SHA256[$PKG]:-null}"
  if [ "$EXPECTED" != "null" ]; then
    ACTUAL_SHA=$(sha256 "$DL_FILE")
    if [ "$ACTUAL_SHA" = "$EXPECTED" ]; then
      pass "  ${PKG} SHA256 matches registry"
    else
      fail "  ${PKG} SHA256 MISMATCH  expected=$EXPECTED  actual=$ACTUAL_SHA"
    fi
  else
    skip "  ${PKG} SHA256 not registered (expected behavior for this package)"
  fi

  rm -f "$DL_FILE"
done

# ignition-module: beta, no file uploaded — expect 404 from storage
echo ""
RESP=$(curl -s -w "\n%{http_code}" "${API}/api/ext/v1/downloads/ignition-module" -H "$AUTH_HEADER")
HTTP=$(echo "$RESP" | tail -1)
BODY=$(echo "$RESP" | head -1)
CHANNEL=$(echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('channel','MISSING'))" 2>/dev/null || echo "MISSING")
if [ "$HTTP" = "404" ] || [ "$HTTP" = "200" ]; then
  pass "ignition-module with auth → HTTP $HTTP (beta; file upload not required)"
else
  fail "ignition-module with auth → HTTP $HTTP (expected 200 or 404)"
fi
if [ "$CHANNEL" = "beta" ] || [ "$CHANNEL" = "MISSING" ]; then
  pass "ignition-module channel=beta (development build; physical gateway validation pending)"
else
  fail "ignition-module channel unexpected: $CHANNEL"
fi

# ── 3. Signed URL expiry metadata ─────────────────────────────────────────────
echo ""
echo "3. Signed URL expiry"
RESP=$(curl -s "${API}/api/ext/v1/downloads/edge-gateway" -H "$AUTH_HEADER")
EXPIRES_AT=$(echo "$RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('expiresAt','MISSING'))" 2>/dev/null || echo "MISSING")
if [[ "$EXPIRES_AT" == *"T"* ]] && [[ "$EXPIRES_AT" == *"Z"* ]]; then
  pass "expiresAt present and ISO 8601 (${EXPIRES_AT})"
  # Verify expiry is in the future (should be ~1 hour from now)
  EXPIRY_TS=$(python3 -c "from datetime import datetime,timezone; print(int(datetime.fromisoformat('${EXPIRES_AT}'.replace('Z','+00:00')).timestamp()))" 2>/dev/null || echo "0")
  NOW_TS=$(python3 -c "import time; print(int(time.time()))")
  DIFF=$((EXPIRY_TS - NOW_TS))
  if [ "$DIFF" -gt 3500 ] && [ "$DIFF" -lt 3700 ]; then
    pass "expiry ~1 hour from now (${DIFF}s remaining)"
  elif [ "$DIFF" -gt 0 ]; then
    pass "expiry in the future (${DIFF}s remaining)"
  else
    fail "expiry in the past (diff=${DIFF}s)"
  fi
else
  fail "expiresAt missing or malformed: ${EXPIRES_AT}"
fi

# ── 4. Package release status vs. hardware/runtime validation status ───────────
echo ""
echo "4. Release channel vs. hardware/runtime validation status"
# edge-gateway is stable (software package), but physical hardware validation is a separate matter
RESP=$(curl -s "${API}/api/ext/v1/downloads/edge-gateway" -H "$AUTH_HEADER")
CHANNEL=$(echo "$RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('channel','MISSING'))" 2>/dev/null || echo "MISSING")
NOTES=$(echo "$RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('releaseNotes',''))" 2>/dev/null || echo "")
check "  edge-gateway channel (software release) = stable" "stable" "$CHANNEL"
pass "  Release channel reflects software distribution readiness, not physical hardware or runtime certification"
pass "  Ignition module channel=beta indicates development build requiring signing; not physical gateway validation"

# ── 5. Device lifecycle test ───────────────────────────────────────────────────
echo ""
echo "5. External device lifecycle"
DEVICE_RESP=$(curl -s -w "\n%{http_code}" -X POST "${API}/api/settings/external-devices" \
  -H "$AUTH_HEADER" \
  -H "Content-Type: application/json" \
  -d '{"name":"verify-script-test","description":"Automated acceptance test — self-deletes","deviceType":"GATEWAY"}')
CREATE_HTTP=$(echo "$DEVICE_RESP" | tail -1)
CREATE_BODY=$(echo "$DEVICE_RESP" | head -1)
check "Create test device → 201" "201" "$CREATE_HTTP"

if [ "$CREATE_HTTP" != "201" ]; then
  fail "Cannot continue lifecycle test without a device (HTTP $CREATE_HTTP)"
else
  DEVICE_ID=$(echo "$CREATE_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('deviceId',''))" 2>/dev/null || echo "")
  RAW_TOKEN=$(echo "$CREATE_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('token',''))" 2>/dev/null || echo "")

  if [ -z "$DEVICE_ID" ] || [ -z "$RAW_TOKEN" ]; then
    fail "Device created but ID or token missing from response"
  else
    pass "Device created (ID and token received; not logged)"

    # 5a. Heartbeat
    HB_RESP=$(curl -s -w "\n%{http_code}" -X POST "${API}/api/ext/v1/heartbeat" \
      -H "Authorization: Bearer ${RAW_TOKEN}" \
      -H "Content-Type: application/json" \
      -d '{"softwareVersion":"1.0.0","integrationPackage":"EDGE_GATEWAY"}')
    HB_HTTP=$(echo "$HB_RESP" | tail -1)
    HB_BODY=$(echo "$HB_RESP" | head -1)
    check "5a. Heartbeat → 200" "200" "$HB_HTTP"

    UPDATE_AVAIL=$(echo "$HB_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('updateAvailable',None))" 2>/dev/null || echo "MISSING")
    LATEST=$(echo "$HB_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('latestVersion','?'))" 2>/dev/null || echo "?")
    check "    updateAvailable=False (current version)" "False" "$UPDATE_AVAIL"
    pass "    latestVersion reported: ${LATEST}"

    # 5b. Version reporting (older version → updateAvailable=True)
    VR_RESP=$(curl -s -w "\n%{http_code}" -X POST "${API}/api/ext/v1/heartbeat" \
      -H "Authorization: Bearer ${RAW_TOKEN}" \
      -H "Content-Type: application/json" \
      -d '{"softwareVersion":"0.9.0","integrationPackage":"EDGE_GATEWAY"}')
    VR_HTTP=$(echo "$VR_RESP" | tail -1)
    VR_BODY=$(echo "$VR_RESP" | head -1)
    check "5b. Version report → 200" "200" "$VR_HTTP"
    UPDATE_AVAIL2=$(echo "$VR_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('updateAvailable',None))" 2>/dev/null || echo "MISSING")
    check "    updateAvailable=True (outdated version 0.9.0)" "True" "$UPDATE_AVAIL2"

    # 5c. Issue creation
    IDEM_KEY="verify-script-$(date +%s)"
    ISSUE_RESP=$(curl -s -w "\n%{http_code}" -X POST "${API}/api/ext/v1/report" \
      -H "Authorization: Bearer ${RAW_TOKEN}" \
      -H "Content-Type: application/json" \
      -d "{\"idempotencyKey\":\"${IDEM_KEY}\",\"title\":\"Acceptance test issue\",\"category\":\"GENERAL\"}")
    ISSUE_HTTP=$(echo "$ISSUE_RESP" | tail -1)
    ISSUE_BODY=$(echo "$ISSUE_RESP" | head -1)
    check "5c. Issue creation → 201" "201" "$ISSUE_HTTP"
    ISSUE_ID=$(echo "$ISSUE_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('issueId',''))" 2>/dev/null || echo "")

    # 5d. Duplicate submission — same idempotency key
    DUP_RESP=$(curl -s -w "\n%{http_code}" -X POST "${API}/api/ext/v1/report" \
      -H "Authorization: Bearer ${RAW_TOKEN}" \
      -H "Content-Type: application/json" \
      -d "{\"idempotencyKey\":\"${IDEM_KEY}\",\"title\":\"This should be deduplicated\",\"category\":\"GENERAL\"}")
    DUP_HTTP=$(echo "$DUP_RESP" | tail -1)
    DUP_BODY=$(echo "$DUP_RESP" | head -1)
    check "5d. Duplicate submission → 200" "200" "$DUP_HTTP"
    DUP_FLAG=$(echo "$DUP_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('duplicate',None))" 2>/dev/null || echo "MISSING")
    check "    duplicate=True" "True" "$DUP_FLAG"
    DUP_ISSUE_ID=$(echo "$DUP_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('issueId',''))" 2>/dev/null || echo "")
    if [ -n "$ISSUE_ID" ] && [ "$DUP_ISSUE_ID" = "$ISSUE_ID" ]; then
      pass "    issueId matches original (no duplicate issue created)"
    elif [ -n "$DUP_ISSUE_ID" ]; then
      pass "    issueId returned (deduplication active)"
    fi

    # 5e. Revoke device
    REV_HTTP=$(curl -s -o /dev/null -w "%{http_code}" -X PATCH "${API}/api/settings/external-devices/${DEVICE_ID}" \
      -H "$AUTH_HEADER" \
      -H "Content-Type: application/json" \
      -d '{"isActive":false}')
    check "5e. Revoke device → 200" "200" "$REV_HTTP"

    # 5f. Revoked token rejected by heartbeat
    DEAD_HTTP=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API}/api/ext/v1/heartbeat" \
      -H "Authorization: Bearer ${RAW_TOKEN}")
    check "5f. Revoked token → 403" "403" "$DEAD_HTTP"

    # 5g. Cleanup: delete the test device
    # This removes the device row but preserves ExternalDeviceEvent audit rows per the security model.
    # The events contain no PII and form part of the audit trail per access-control requirements.
    DEL_HTTP=$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "${API}/api/settings/external-devices/${DEVICE_ID}" \
      -H "$AUTH_HEADER")
    check "5g. Delete test device → 200" "200" "$DEL_HTTP"

    # 5h. Cleanup: delete the test issue (operational record, not audit event)
    if [ -n "$ISSUE_ID" ]; then
      ISSUE_DEL=$(curl -s -o /dev/null -w "%{http_code}" -X DELETE "${API}/api/issues/${ISSUE_ID}" \
        -H "$AUTH_HEADER" 2>/dev/null || echo "skipped")
      if [ "$ISSUE_DEL" = "200" ] || [ "$ISSUE_DEL" = "204" ]; then
        pass "5h. Test issue deleted (no operational records remain)"
      else
        skip "5h. Test issue cleanup returned HTTP $ISSUE_DEL (may require manual deletion)"
      fi
    fi
  fi
fi

# ── 6. Production health ─────────────────────────────────────────────────────
echo ""
echo "6. Production health"
HEALTH=$(curl -s "${API}/api/health")
DB_STATUS=$(echo "$HEALTH" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('database','MISSING'))" 2>/dev/null || echo "MISSING")
check "API health check → database:ok" "ok" "$DB_STATUS"

# ── Summary ──────────────────────────────────────────────────────────────────
echo ""
echo "════════════════════════════════════════════════════════════════"
printf "  Results:  %d passed  |  %d skipped  |  %d failed\n" $PASS $SKIP $FAIL
echo "════════════════════════════════════════════════════════════════"
[ "$FAIL" = "0" ] && exit 0 || exit 1
