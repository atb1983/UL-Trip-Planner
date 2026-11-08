#!/usr/bin/env bash
# Build and upload iOS app to TestFlight (internal testing track).
#
# Requires macOS + Xcode, Apple Developer Program access, and valid signing.
# Credentials (choose one):
#   APP_STORE_CONNECT_API_KEY_PATH  path to .p8 API key file (recommended)
#   APP_STORE_CONNECT_KEY_ID        API key ID
#   APP_STORE_CONNECT_ISSUER_ID     issuer ID
# or:
#   APP_STORE_CONNECT_USERNAME / APP_STORE_CONNECT_PASSWORD (app-specific password)
#
# Env vars:
#   IOS_WORKSPACE      default: ios/App/App.xcworkspace
#   IOS_SCHEME         default: App
#   IOS_CONFIGURATION  default: Release
#   IOS_ARCHIVE_PATH   default: ios/build/App.xcarchive
#   IOS_EXPORT_PATH    default: ios/build/export
#   IOS_EXPORT_OPTIONS default: ios/ExportOptions.internal.plist
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

WORKSPACE="${IOS_WORKSPACE:-ios/App/App.xcworkspace}"
SCHEME="${IOS_SCHEME:-App}"
CONFIG="${IOS_CONFIGURATION:-Release}"
ARCHIVE="${IOS_ARCHIVE_PATH:-ios/build/App.xcarchive}"
EXPORT_PATH="${IOS_EXPORT_PATH:-ios/build/export}"
EXPORT_OPTIONS="${IOS_EXPORT_OPTIONS:-ios/ExportOptions.internal.plist}"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "error: iOS/TestFlight upload requires macOS + Xcode." >&2
  exit 1
fi
if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "error: xcodebuild not found. Install Xcode command line tools/full Xcode." >&2
  exit 1
fi
if ! command -v xcrun >/dev/null 2>&1; then
  echo "error: xcrun not found." >&2
  exit 1
fi
if [[ ! -e "$WORKSPACE" ]]; then
  echo "error: workspace not found: $WORKSPACE" >&2
  echo "Run: (cd mobile && npm run add:ios && npm run sync:ios) if iOS project is not initialized." >&2
  exit 1
fi
if [[ ! -f "$EXPORT_OPTIONS" ]]; then
  echo "error: export options plist not found: $EXPORT_OPTIONS" >&2
  exit 1
fi

mkdir -p "$(dirname "$ARCHIVE")" "$EXPORT_PATH"

echo "== Building web assets =="
npm run build:web
echo "== Syncing Capacitor iOS =="
npx cap sync ios

echo "== Archiving $SCHEME ($CONFIG) =="
xcodebuild \
  -workspace "$WORKSPACE" \
  -scheme "$SCHEME" \
  -configuration "$CONFIG" \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
  archive

echo "== Exporting/uploading via $EXPORT_OPTIONS =="
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE" \
  -exportOptionsPlist "$EXPORT_OPTIONS" \
  -exportPath "$EXPORT_PATH" \
  -allowProvisioningUpdates

echo "If export options destination=upload succeeded, the build was uploaded to App Store Connect."
echo "Add internal testers in App Store Connect/TestFlight (Internal Testing)."
