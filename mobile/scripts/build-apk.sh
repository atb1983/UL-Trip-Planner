#!/usr/bin/env bash
# build-apk.sh — one-command Android debug APK build for the mobile shell.
#
# Why this exists: the repo's system default JDK is often Java 8, but AGP 8.x
# requires JDK 17+. Homebrew JDKs live outside /Library/Java/JavaVirtualMachines,
# so /usr/libexec/java_home cannot find them. This script probes for a JDK 17+
# (validating the version of every candidate), writes local.properties when
# missing or stale, then runs the Gradle wrapper.
#
# Usage:
#   bash scripts/build-apk.sh                 # assembleDebug (default)
#   bash scripts/build-apk.sh assembleRelease # pass any Gradle task through
#
# Output APK: android/app/build/outputs/apk/debug/app-debug.apk
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"

# --- 1. Locate a JDK 17+ ------------------------------------------------------
# Accepts a JDK home; echoes it only if its java reports a major version >= 17.
valid_jdk() {
  local home="$1"
  [[ -n "$home" && -x "$home/bin/java" ]] || return 1
  "$home/bin/java" -version 2>&1 | grep -qE 'version "([2-9][0-9]|1[7-9])(\.|")' \
    || return 1
  return 0
}

find_java() {
  # Explicitly set JAVA_HOME wins, but only if it is actually 17+ (a global
  # JAVA_HOME pointing at the default Java 8 is exactly what we must escape).
  if valid_jdk "${JAVA_HOME:-}"; then
    echo "$JAVA_HOME"
    return 0
  fi
  # Homebrew JDKs (not visible to java_home on macOS).
  for cand in \
    /opt/homebrew/opt/openjdk@23/libexec/openjdk.jdk/Contents/Home \
    /opt/homebrew/opt/openjdk@22/libexec/openjdk.jdk/Contents/Home \
    /opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home \
    /opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home \
    /opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home \
    /usr/local/opt/openjdk@23/libexec/openjdk.jdk/Contents/Home \
    /usr/local/opt/openjdk/libexec/openjdk.jdk/Contents/Home
  do
    if valid_jdk "$cand"; then
      echo "$cand"
      return 0
    fi
  done
  # macOS java_home with an explicit 17+ minimum (guaranteed versioned).
  if command -v /usr/libexec/java_home >/dev/null 2>&1; then
    local found
    if found="$(/usr/libexec/java_home -v 17+ 2>/dev/null)"; then
      echo "$found"
      return 0
    fi
  fi
  # Portable fallback: any `java` on PATH (validated like the rest).
  if command -v java >/dev/null 2>&1; then
    local real_home
    if real_home="$(dirname "$(dirname "$(command -v java)")")" && valid_jdk "$real_home"; then
      echo "$real_home"
      return 0
    fi
  fi
  return 1
}

JAVA_HOME="$(find_java)" || {
  echo "error: no JDK 17+ found. Install one, e.g." >&2
  echo "  brew install openjdk@23" >&2
  echo "then retry." >&2
  exit 1
}
export JAVA_HOME
export PATH="$JAVA_HOME/bin:$PATH"
echo "Using JDK: $("$JAVA_HOME/bin/java" -version 2>&1 | head -1)"

# --- 2. Ensure the Android SDK location --------------------------------------
SDK_DIR="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [[ ! -d "$SDK_DIR" ]]; then
  echo "error: Android SDK not found at $SDK_DIR" >&2
  echo "Install it (brew install --cask android-commandlinetools + sdkmanager), then retry." >&2
  exit 1
fi
export ANDROID_HOME="$SDK_DIR"

# Reconcile local.properties: write when missing, rewrite when stale.
if [[ -f "$ANDROID_DIR/local.properties" ]] \
   && grep -q "^sdk.dir=$SDK_DIR$" "$ANDROID_DIR/local.properties"; then
  echo "local.properties ok (sdk.dir=$SDK_DIR)"
else
  echo "sdk.dir=$SDK_DIR" > "$ANDROID_DIR/local.properties"
  echo "wrote local.properties -> sdk.dir=$SDK_DIR"
fi

# --- 3. Build ------------------------------------------------------------------
TASK="${1:-assembleDebug}"
echo "== Running ./gradlew $TASK =="
(cd "$ANDROID_DIR" && ./gradlew "$TASK")

# --- 4. Report ------------------------------------------------------------------
if [[ "$TASK" == "assembleDebug" || "$TASK" == "assemble" ]]; then
  APK="$ANDROID_DIR/app/build/outputs/apk/debug/app-debug.apk"
  if [[ -f "$APK" ]]; then
    echo
    echo "✅ APK ready: $APK ($(du -h "$APK" | cut -f1))"
  fi
fi
