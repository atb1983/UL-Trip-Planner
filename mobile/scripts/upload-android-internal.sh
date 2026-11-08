#!/usr/bin/env bash
# Upload an Android App Bundle to Google Play Internal testing.
#
# Safe by default: validates required config and never prints secrets.
# Requires:
#   - a signed release AAB (npm run bundle:release:full)
#   - Google Play service account JSON key with release access
#   - first app/version may need an initial manual upload in Play Console
#
# Env vars:
#   GOOGLE_PLAY_SERVICE_ACCOUNT_JSON  path to service account JSON (required)
#   ANDROID_PACKAGE_NAME              defaults to com.tripdialed.mobile
#   ANDROID_AAB_PATH                  defaults to android/app/build/outputs/bundle/release/app-release.aab
#   ANDROID_RELEASE_STATUS            draft|completed (default: completed)
#   ANDROID_RELEASE_NOTES             optional release notes text
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
AAB_PATH="${ANDROID_AAB_PATH:-$ANDROID_DIR/app/build/outputs/bundle/release/app-release.aab}"
PKG="${ANDROID_PACKAGE_NAME:-com.tripdialed.mobile}"
JSON_KEY="${GOOGLE_PLAY_SERVICE_ACCOUNT_JSON:-}"
STATUS="${ANDROID_RELEASE_STATUS:-completed}"
NOTES="${ANDROID_RELEASE_NOTES:-Internal test build}"

if ! command -v fastlane >/dev/null 2>&1; then
  echo "error: fastlane not found. Install with: brew install fastlane" >&2
  echo "Or use RubyGems/bundler in mobile/ if you prefer project-local fastlane." >&2
  exit 1
fi

if [[ -z "$JSON_KEY" ]]; then
  echo "error: GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is required (path to Play service account JSON)." >&2
  exit 1
fi
if [[ ! -f "$JSON_KEY" ]]; then
  echo "error: GOOGLE_PLAY_SERVICE_ACCOUNT_JSON file not found: $JSON_KEY" >&2
  exit 1
fi
if [[ ! -f "$AAB_PATH" ]]; then
  echo "error: AAB not found: $AAB_PATH" >&2
  echo "Build a signed release bundle first: (cd mobile && npm run bundle:release:full)" >&2
  exit 1
fi

case "$STATUS" in
  draft|completed) ;;
  *) echo "error: ANDROID_RELEASE_STATUS must be draft or completed"; exit 1 ;;
esac

echo "Uploading $AAB_PATH"
echo "  package=$PKG track=internal status=$STATUS"
fastlane supply \
  --json_key "$JSON_KEY" \
  --package_name "$PKG" \
  --aab "$AAB_PATH" \
  --track internal \
  --release_status "$STATUS" \
  --skip_upload_metadata true \
  --skip_upload_images true \
  --skip_upload_screenshots true \
  --skip_upload_changelogs false
