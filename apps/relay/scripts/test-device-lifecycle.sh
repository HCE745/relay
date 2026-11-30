#!/usr/bin/env bash
# Production External Device API — Full Lifecycle Smoke Test
#
# Usage:
#   RELAY_DEVICE_TOKEN=<token> ./scripts/test-device-lifecycle.sh
#   RELAY_DEVICE_TOKEN=<token> RELAY_API_URL=https://app.getrelay.software ./scripts/test-device-lifecycle.sh
#
# Obtain a device token by:
#   1. Log in to https://app.getrelay.software/settings/external-devices as ADMIN
#   2. Add a new device (type: OTHER, name: "Smoke Test Device")
#   3. Copy the token shown — it is only displayed once
#   4. Run this script with that token
#   5. After confirming the script passes, delete the test device from the UI
#
# What this tests:
#   1. Successful issue creation (201)
#   2. Idempotency — same key returns existing issueId (200)
#   3. Revocation check is NOT tested here (requires admin API; check via UI after revoking)
#
# This script does NOT require access to CREDENTIAL_HMAC_SECRET.
# It uses the raw device token obtained from the Relay admin UI.
#
# Exit codes: 0 = all tests passed, 1 = one or more tests failed

set -euo pipefail

RELAY_API_URL="${RELAY_API_URL:-https://app.getrelay.software}"
TOKEN="${RELAY_DEVICE_TOKEN:-}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

pass() { echo -e "${GREEN}✓ PASS${NC}  $1"; }
fail() { echo -e "${RED}✗ FAIL${NC}  $1"; FAILURES=$((FAILURES + 1)); }
info() { echo -e "${YELLOW}      ${NC}  $1"; }

FAILURES=0
IKEY="smoke-$(date +%s)-$$"

echo ""
echo "Relay External Device API — Lifecycle Smoke Test"
echo "================================================="
echo "API URL : ${RELAY_API_URL}"
echo "Token   : ${TOKEN:0:12}... (first 12 chars)"
echo "IKey    : ${IKEY}"
echo ""

if [ -z "$TOKEN" ]; then
  echo -e "${RED}ERROR: RELAY_DEVICE_TOKEN is not set.${NC}"
  echo "       Run: RELAY_DEVICE_TOKEN=<token> $0"
  exit 1
fi

# ── Test A: Missing token → 401 ──────────────────────────────────────────────
echo "A: Missing bearer token → 401"
RESP=$(curl -s -o /tmp/relay-smoke-a.json -w "%{http_code}" \
  -X POST "${RELAY_API_URL}/api/ext/v1/report" \
  -H "Content-Type: application/json" \
  -d '{"title":"Test"}')
BODY=$(cat /tmp/relay-smoke-a.json)
if [ "$RESP" = "401" ]; then
  pass "HTTP 401 returned for missing token"
else
  fail "Expected 401, got $RESP. Body: $BODY"
fi

# ── Test B: Invalid token → 401 ──────────────────────────────────────────────
echo "B: Invalid bearer token → 401"
RESP=$(curl -s -o /tmp/relay-smoke-b.json -w "%{http_code}" \
  -X POST "${RELAY_API_URL}/api/ext/v1/report" \
  -H "Authorization: Bearer totally-invalid-token-xxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{"title":"Test"}')
BODY=$(cat /tmp/relay-smoke-b.json)
if [ "$RESP" = "401" ]; then
  pass "HTTP 401 returned for invalid token"
else
  fail "Expected 401, got $RESP. Body: $BODY"
fi

# ── Test C: Valid token, create issue (201) ───────────────────────────────────
echo "C: Create issue with valid token → 201"
PAYLOAD=$(printf '{"title":"Smoke Test Issue — %s","category":"GENERAL","description":"Automated smoke test. Safe to delete."}' "$(date -u +%Y-%m-%dT%H:%M:%SZ)")
RESP=$(curl -s -o /tmp/relay-smoke-c.json -w "%{http_code}" \
  -X POST "${RELAY_API_URL}/api/ext/v1/report" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: ${IKEY}" \
  -d "$PAYLOAD")
BODY=$(cat /tmp/relay-smoke-c.json)
if [ "$RESP" = "201" ]; then
  ISSUE_ID=$(echo "$BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('issueId',''))" 2>/dev/null || echo "")
  if [ -n "$ISSUE_ID" ]; then
    pass "HTTP 201 — issue created: $ISSUE_ID"
  else
    fail "HTTP 201 but no issueId in response. Body: $BODY"
  fi
else
  fail "Expected 201, got $RESP. Body: $BODY"
  ISSUE_ID=""
fi

# ── Test D: Idempotency — same key → 200 with same issueId ───────────────────
echo "D: Repeat request with same idempotency key → 200 (duplicate)"
RESP2=$(curl -s -o /tmp/relay-smoke-d.json -w "%{http_code}" \
  -X POST "${RELAY_API_URL}/api/ext/v1/report" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: ${IKEY}" \
  -d "$PAYLOAD")
BODY2=$(cat /tmp/relay-smoke-d.json)
if [ "$RESP2" = "200" ]; then
  ISSUE_ID2=$(echo "$BODY2" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('issueId',''))" 2>/dev/null || echo "")
  DUPLICATE=$(echo "$BODY2" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('duplicate',''))" 2>/dev/null || echo "")
  if [ "$ISSUE_ID2" = "$ISSUE_ID" ] && [ "$DUPLICATE" = "True" ]; then
    pass "HTTP 200 — duplicate=true, same issueId: $ISSUE_ID2"
  elif [ "$ISSUE_ID2" = "$ISSUE_ID" ]; then
    pass "HTTP 200 — same issueId: $ISSUE_ID2 (duplicate flag: $DUPLICATE)"
  else
    fail "Idempotency broken: got issueId=$ISSUE_ID2 (expected $ISSUE_ID). Body: $BODY2"
  fi
else
  fail "Expected 200 for duplicate, got $RESP2. Body: $BODY2"
fi

# ── Test E: Different idempotency key → new 201 ──────────────────────────────
echo "E: Different idempotency key → 201 (new issue)"
IKEY2="${IKEY}-b"
RESP3=$(curl -s -o /tmp/relay-smoke-e.json -w "%{http_code}" \
  -X POST "${RELAY_API_URL}/api/ext/v1/report" \
  -H "Authorization: Bearer ${TOKEN}" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: ${IKEY2}" \
  -d "$PAYLOAD")
BODY3=$(cat /tmp/relay-smoke-e.json)
if [ "$RESP3" = "201" ]; then
  ISSUE_ID3=$(echo "$BODY3" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('issueId',''))" 2>/dev/null || echo "")
  if [ -n "$ISSUE_ID3" ] && [ "$ISSUE_ID3" != "$ISSUE_ID" ]; then
    pass "HTTP 201 — new issue created: $ISSUE_ID3"
    info "Created 2 test issues: $ISSUE_ID and $ISSUE_ID3 — delete via admin UI"
  else
    fail "Expected new issueId, got: $ISSUE_ID3"
  fi
else
  fail "Expected 201, got $RESP3. Body: $BODY3"
fi

# ── Test F: Health endpoint ───────────────────────────────────────────────────
echo "F: Health endpoint → 200"
RESP4=$(curl -s -o /tmp/relay-smoke-f.json -w "%{http_code}" \
  "${RELAY_API_URL}/api/health")
BODY4=$(cat /tmp/relay-smoke-f.json)
if [ "$RESP4" = "200" ]; then
  pass "HTTP 200 — health OK. Body: $BODY4"
else
  fail "Expected 200, got $RESP4. Body: $BODY4"
fi

# ── Summary ───────────────────────────────────────────────────────────────────
echo ""
echo "================================================="
if [ "$FAILURES" -eq 0 ]; then
  echo -e "${GREEN}All tests passed.${NC}"
  echo ""
  echo "IMPORTANT: Delete the smoke test issues via the Relay admin UI:"
  echo "  → https://app.getrelay.software/issues (filter by 'Smoke Test Issue')"
  echo "  → Or use the API if you have admin session credentials"
  exit 0
else
  echo -e "${RED}${FAILURES} test(s) failed.${NC}"
  exit 1
fi
