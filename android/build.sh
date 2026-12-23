#!/usr/bin/env bash
# Build helper for the Seclusa Notes APK (offline, no INTERNET permission).
# Keeps Gradle, JDK, Android SDK, and signing keystores strictly inside ambr3-dev.
# The web app is copied from apps/notes at build time; never edit it here.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"

source "$WORKSPACE_ROOT/tools/env.sh"

if [ -x "$WORKSPACE_ROOT/tools/android-studio/android-studio/jbr/bin/java" ]; then
  export JAVA_HOME="$WORKSPACE_ROOT/tools/android-studio/android-studio/jbr"
  export PATH="$JAVA_HOME/bin:$PATH"
fi

export ANDROID_USER_HOME="$SCRIPT_DIR/.android-home"
mkdir -p "$ANDROID_USER_HOME" "$WORKSPACE_ROOT/.tmp/gradle-tmp"
export GRADLE_OPTS="${GRADLE_OPTS:-} -Djava.io.tmpdir=$WORKSPACE_ROOT/.tmp/gradle-tmp"

echo "sdk.dir=$ANDROID_HOME" > "$SCRIPT_DIR/local.properties"

mkdir -p "$SCRIPT_DIR/keystore"
if [ ! -f "$SCRIPT_DIR/keystore/debug.keystore" ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair \
    -keystore "$SCRIPT_DIR/keystore/debug.keystore" \
    -storepass "seclusa-debug-keystore" \
    -keypass "seclusa-debug-keystore" \
    -alias "seclusa" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Seclusa Notes Debug, OU=Seclusa, O=ambr3, L=Unspecified, ST=Unspecified, C=XX" \
    >/dev/null 2>&1
fi

GRADLE_BIN="$WORKSPACE_ROOT/tools/gradle/wrapper/dists/gradle-9.5.0-all/aca6g93cdtcf0oapcfka748qh/gradle-9.5.0/bin/gradle"
if [ ! -x "$GRADLE_BIN" ]; then
  GRADLE_BIN="$(find "$WORKSPACE_ROOT/tools/gradle/wrapper/dists" -name gradle -type f -perm -u+x | sort -V | tail -1)"
fi

if [ $# -eq 0 ]; then
  set -- --offline assembleDebug
elif [ "$1" = "release" ]; then
  shift
  if [ -z "${SECLUSA_KS_PASS:-}" ]; then
    read -rsp "Release keystore password: " SECLUSA_KS_PASS
    echo ""
    export SECLUSA_KS_PASS
  fi
  if [ ! -f "$SCRIPT_DIR/keystore/release.keystore" ]; then
    "$JAVA_HOME/bin/keytool" -genkeypair \
      -keystore "$SCRIPT_DIR/keystore/release.keystore" \
      -storepass "$SECLUSA_KS_PASS" \
      -keypass "${SECLUSA_KEY_PASS:-$SECLUSA_KS_PASS}" \
      -alias "${SECLUSA_KEY_ALIAS:-seclusa}" \
      -keyalg RSA -keysize 2048 -validity 10000 \
      -dname "CN=Seclusa Notes, OU=Seclusa, O=ambr3, L=Unspecified, ST=Unspecified, C=XX" \
      >/dev/null 2>&1
    echo "Created new keystore at $SCRIPT_DIR/keystore/release.keystore — back it up safely!"
  fi
  set -- --offline assembleRelease "$@"
fi

cd "$SCRIPT_DIR"
exec "$GRADLE_BIN" "$@"
