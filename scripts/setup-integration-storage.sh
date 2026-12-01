#!/usr/bin/env bash
# setup-integration-storage.sh
#
# Creates the Supabase Storage bucket for integration packages and uploads all
# built artifacts. Run once after first build, then again after each release.
#
# Requirements:
#   - SUPABASE_URL       e.g. https://triqgaeffsjvbgxlawom.supabase.co
#   - SUPABASE_SERVICE_ROLE_KEY  (from Supabase dashboard → Settings → API → service_role key)
#
# Usage:
#   SUPABASE_URL=https://... SUPABASE_SERVICE_ROLE_KEY=... bash scripts/setup-integration-storage.sh
#   OR source your .env.local first:
#   export $(grep -E "^SUPABASE" apps/relay/.env.local | xargs) && bash scripts/setup-integration-storage.sh

set -euo pipefail

BUCKET="integration-packages"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ -z "${SUPABASE_URL:-}" ]]; then
  echo "ERROR: SUPABASE_URL is not set"
  exit 1
fi
if [[ -z "${SUPABASE_SERVICE_ROLE_KEY:-}" ]]; then
  echo "ERROR: SUPABASE_SERVICE_ROLE_KEY is not set"
  exit 1
fi

AUTH_HEADER="Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}"
STORAGE_API="${SUPABASE_URL}/storage/v1"

# ── Create bucket ─────────────────────────────────────────────────────────────
echo "Creating bucket '${BUCKET}'..."
HTTP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
  "${STORAGE_API}/bucket" \
  -H "${AUTH_HEADER}" \
  -H "Content-Type: application/json" \
  -d "{\"id\": \"${BUCKET}\", \"name\": \"${BUCKET}\", \"public\": false, \"fileSizeLimit\": 104857600}")

if [[ "$HTTP_STATUS" == "200" ]] || [[ "$HTTP_STATUS" == "409" ]]; then
  echo "Bucket ready (status: ${HTTP_STATUS})"
else
  echo "ERROR: Failed to create bucket (HTTP ${HTTP_STATUS})"
  exit 1
fi

# ── Upload function ───────────────────────────────────────────────────────────
upload_file() {
  local LOCAL_PATH="$1"
  local STORAGE_PATH="$2"
  local CONTENT_TYPE="${3:-application/octet-stream}"

  if [[ ! -f "$LOCAL_PATH" ]]; then
    echo "  SKIP (not built): $LOCAL_PATH"
    return
  fi

  echo "  Uploading $STORAGE_PATH..."
  HTTP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
    "${STORAGE_API}/object/${BUCKET}/${STORAGE_PATH}" \
    -H "${AUTH_HEADER}" \
    -H "Content-Type: ${CONTENT_TYPE}" \
    -H "x-upsert: true" \
    --data-binary "@${LOCAL_PATH}")

  if [[ "$HTTP_STATUS" == "200" ]]; then
    echo "  OK: ${STORAGE_PATH}"
  else
    echo "  ERROR: HTTP ${HTTP_STATUS} for ${STORAGE_PATH}"
  fi
}

# ── Upload packages ───────────────────────────────────────────────────────────

echo ""
echo "=== WinCC Unified CWC ==="
upload_file \
  "${REPO_ROOT}/packages/integrations/wincc-unified/dist/relay-wincc-unified-cwc-1.0.0.zip" \
  "stable/wincc-unified-cwc/relay-wincc-unified-cwc-1.0.0.zip" \
  "application/zip"

echo ""
echo "=== Tulip Connector ==="
# Build Tulip dist if not already built
if [[ ! -f "${REPO_ROOT}/packages/integrations/tulip-connector/dist/relay-tulip-connector-1.0.0.json" ]]; then
  mkdir -p "${REPO_ROOT}/packages/integrations/tulip-connector/dist"
  cp "${REPO_ROOT}/packages/integrations/tulip-connector/relay-connector.json" \
     "${REPO_ROOT}/packages/integrations/tulip-connector/dist/relay-tulip-connector-1.0.0.json"
fi
upload_file \
  "${REPO_ROOT}/packages/integrations/tulip-connector/dist/relay-tulip-connector-1.0.0.json" \
  "stable/tulip-connector/relay-tulip-connector-1.0.0.json" \
  "application/json"

echo ""
echo "=== Edge Gateway v1.1.0 ==="
upload_file \
  "${REPO_ROOT}/packages/edge-gateway/dist/relay-edge-gateway-1.1.0.zip" \
  "stable/edge-gateway/relay-edge-gateway-1.1.0.zip" \
  "application/zip"

echo ""
echo "=== Allen-Bradley FT View ME Templates ==="
upload_file \
  "${REPO_ROOT}/packages/edge-gateway/dist/relay-ab-ftview-me-templates-1.0.0.zip" \
  "stable/ab-ftview-me-templates/relay-ab-ftview-me-templates-1.0.0.zip" \
  "application/zip"

echo ""
echo "=== Allen-Bradley FT View SE Components ==="
upload_file \
  "${REPO_ROOT}/packages/edge-gateway/dist/relay-ab-ftview-se-components-1.0.0.zip" \
  "stable/ab-ftview-se-components/relay-ab-ftview-se-components-1.0.0.zip" \
  "application/zip"

echo ""
echo "=== Allen-Bradley PanelView 800 Templates ==="
upload_file \
  "${REPO_ROOT}/packages/edge-gateway/dist/relay-ab-pv800-templates-1.0.0.zip" \
  "stable/ab-pv800-templates/relay-ab-pv800-templates-1.0.0.zip" \
  "application/zip"

echo ""
echo "=== Allen-Bradley PanelView 5000 Templates ==="
upload_file \
  "${REPO_ROOT}/packages/edge-gateway/dist/relay-ab-pv5000-templates-1.0.0.zip" \
  "stable/ab-pv5000-templates/relay-ab-pv5000-templates-1.0.0.zip" \
  "application/zip"

echo ""
echo "=== Allen-Bradley FT Optix Integration ==="
upload_file \
  "${REPO_ROOT}/packages/edge-gateway/dist/relay-ab-ftoptix-integration-1.0.0.zip" \
  "stable/ab-ftoptix-integration/relay-ab-ftoptix-integration-1.0.0.zip" \
  "application/zip"

echo ""
echo "=== Node-RED Package ==="
upload_file \
  "${REPO_ROOT}/packages/node-red-relay/dist/node-red-contrib-relay-1.0.0.tgz" \
  "stable/node-red-contrib-relay/node-red-contrib-relay-1.0.0.tgz" \
  "application/gzip"

echo ""
echo "=== Android APK ==="
upload_file \
  "${REPO_ROOT}/apps/relay/android/dist/relay-android-1.0.3.apk" \
  "stable/android-apk/relay-android-1.0.3.apk" \
  "application/vnd.android.package-archive"

echo ""
echo "=== Checksums ==="
# Upload sha256 checksum files alongside each package
for DIST_DIR in \
  "${REPO_ROOT}/packages/integrations/wincc-unified/dist" \
  "${REPO_ROOT}/packages/integrations/tulip-connector/dist" \
  "${REPO_ROOT}/packages/edge-gateway/dist" \
  "${REPO_ROOT}/packages/node-red-relay/dist"; do
  if [[ -f "${DIST_DIR}/checksums.sha256" ]]; then
    PKG_DIR=$(basename "$(dirname "$DIST_DIR")")
    upload_file "${DIST_DIR}/checksums.sha256" "stable/${PKG_DIR}/checksums.sha256" "text/plain"
  fi
done

echo ""
echo "Done. Set in your environment (.env.local / Vercel):"
echo "  SUPABASE_URL=${SUPABASE_URL}"
echo "  SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>"
echo ""
echo "Test a signed URL:"
echo "  curl -s -X POST '${STORAGE_API}/object/sign/${BUCKET}/stable/edge-gateway/relay-edge-gateway-1.0.0.tar.gz' \\"
echo "       -H '${AUTH_HEADER}' -H 'Content-Type: application/json' \\"
echo "       -d '{\"expiresIn\": 60}'"
