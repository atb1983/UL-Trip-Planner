#!/usr/bin/env bash
# Build an Android APK and publish it to GitHub Releases.
#
# Usage:
#   bash scripts/upload-android-github.sh [debug|release]
#
# - debug (default): builds a debug APK and publishes it as a pre-release.
# - release: builds a signed release APK and publishes/updates the latest release.
#
# The landing page links to:
#   https://github.com/<owner>/<repo>/releases/latest
# so only release mode marks the release as latest.
#
# Needs: gh CLI logged in (gh auth login or GH_TOKEN). Release mode needs
# Android signing env vars / keystore configured for mobile/android.
set -euo pipefail

MODE="${1:-debug}"
case "$MODE" in
  debug|release) ;;
  *) echo "usage: bash scripts/upload-android-github.sh [debug|release]" >&2; exit 2 ;;
esac

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_ROOT="$(cd "$ROOT_DIR/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
GRADLE="$ANDROID_DIR/app/build.gradle"

VERSION_CODE="$(grep -E 'versionCode[[:space:]]' "$GRADLE" | head -1 | sed -E 's/.*versionCode[[:space:]]+([0-9]+).*/\1/')"
VERSION_NAME="$(grep -E 'versionName[[:space:]]' "$GRADLE" | head -1 | sed -E 's/.*versionName[[:space:]]+"([^"]+)".*/\1/')"
VERSION_CODE="${VERSION_CODE:-1}"
VERSION_NAME="${VERSION_NAME:-1.0.0}"

if [ "$MODE" = "release" ]; then
  (cd "$ROOT_DIR" && npm run build:web && npx cap sync android && bash scripts/build-apk.sh assembleRelease)
  APK="$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk"
  TAG="v${VERSION_NAME}"
  ASSET="trip-dialed-android.apk"
  TITLE="Trip Dialed ${TAG} (build ${VERSION_CODE})"
  PRERELEASE=false
else
  (cd "$ROOT_DIR" && npm run build:web && npx cap sync android && bash scripts/build-apk.sh assembleDebug)
  APK="$ANDROID_DIR/app/build/outputs/apk/debug/app-debug.apk"
  TAG="android-debug-$(date +%Y%m%d-%H%M%S)"
  ASSET="trip-dialed-android-debug.apk"
  TITLE="Trip Dialed Android debug ${VERSION_NAME} (${TAG})"
  PRERELEASE=true
fi

if [ ! -f "$APK" ]; then
  echo "error: APK not found: $APK" >&2
  exit 1
fi

if ! command -v gh >/dev/null 2>&1; then
  echo "APK built: $APK" >&2
  echo "error: GitHub CLI (gh) not found. Install it: brew install gh" >&2
  exit 1
fi
if ! gh auth status >/dev/null 2>&1; then
  echo "APK built: $APK" >&2
  echo "error: gh is not logged in. Run: gh auth login (or set GH_TOKEN), then retry." >&2
  exit 1
fi

REPO="$(cd "$REPO_ROOT" && gh repo view --json nameWithOwner -q .nameWithOwner)"
STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR"' EXIT
cp "$APK" "$STAGE_DIR/$ASSET"
STAGED_APK="$STAGE_DIR/$ASSET"

NOTES="Trip Dialed Android APK (${MODE}).
Package: com.tripdialed.mobile
Version: ${VERSION_NAME} (build ${VERSION_CODE})

Download the APK from Assets below. Android may warn because this app is installed outside Google Play; if prompted, allow install from this source, then continue."

echo "Publishing ${ASSET} to ${REPO} (${TAG})..."
if gh release view "$TAG" -R "$REPO" >/dev/null 2>&1; then
  gh release upload "$TAG" "$STAGED_APK" -R "$REPO" --clobber
  if [ "$MODE" = "release" ]; then
    gh release edit "$TAG" -R "$REPO" --title "$TITLE" --notes "$NOTES" --latest
  fi
else
  if [ "$MODE" = "release" ]; then
    gh release create "$TAG" "$STAGED_APK" -R "$REPO" --title "$TITLE" --notes "$NOTES" --latest
  else
    gh release create "$TAG" "$STAGED_APK" -R "$REPO" --title "$TITLE" --notes "$NOTES" --prerelease --latest=false
  fi
fi

if [ "$MODE" = "release" ]; then
  echo "Published (latest): https://github.com/${REPO}/releases/latest"
else
  echo "Published (pre-release): https://github.com/${REPO}/releases/tag/${TAG}"
fi
