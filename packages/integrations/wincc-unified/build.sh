#!/usr/bin/env bash
# Build Relay WinCC Unified Custom Web Control ZIP package
# Output: dist/relay-wincc-unified-cwc-{version}.zip
set -euo pipefail

VERSION=$(grep '"version"' src/manifest.json | head -1 | sed 's/.*"\([0-9.]*\)".*/\1/')
OUTFILE="dist/relay-wincc-unified-cwc-${VERSION}.zip"

mkdir -p dist
rm -f "$OUTFILE"

# WinCC Unified CWC package structure:
#   <control-name>/
#     manifest.json
#     index.html
#     (optional: icons, additional assets)
TMPDIR=$(mktemp -d)
mkdir -p "${TMPDIR}/RelayReport"
cp src/manifest.json "${TMPDIR}/RelayReport/"
cp src/index.html    "${TMPDIR}/RelayReport/"

(cd "$TMPDIR" && zip -r - RelayReport) > "$OUTFILE"
rm -rf "$TMPDIR"

echo "Built: $OUTFILE"
echo "SHA256: $(sha256sum "$OUTFILE" | awk '{print $1}')"
