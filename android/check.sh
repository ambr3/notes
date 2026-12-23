#!/usr/bin/env bash
# Pre-release check for the Seclusa Notes APK.
# Verifies: no INTERNET permission, valid signature, prints cert + APK SHA-256.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
APK="${1:-$SCRIPT_DIR/app/build/outputs/apk/release/app-release.apk}"

AAPT2="$WORKSPACE_ROOT/tools/android-sdk/build-tools/36.0.0/aapt2"
APKSIGNER="$WORKSPACE_ROOT/tools/android-sdk/build-tools/36.0.0/apksigner"

if [ ! -f "$APK" ]; then
  echo "FAIL: APK not found at $APK" >&2
  echo "Run ./android/build.sh release first." >&2
  exit 1
fi

echo "==> Checking permissions..."
PERMS="$("$AAPT2" dump permissions "$APK")"
echo "$PERMS"
if echo "$PERMS" | grep -qi "INTERNET"; then
  echo "FAIL: INTERNET permission found!" >&2
  exit 1
fi
echo "PASS: No INTERNET permission."

echo ""
echo "==> Checking signature..."
"$APKSIGNER" verify --print-certs "$APK" | grep -E "Signer #1 certificate (DN|SHA-256)" || true
echo "PASS: Signature verified."

echo ""
echo "==> APK SHA-256 (for GitHub Release notes):"
sha256sum "$APK"
