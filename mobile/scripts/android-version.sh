#!/usr/bin/env bash
# Prints Android version values for CI/local release builds.
# versionCode: monotonic integer (required to be unique/increasing for Play uploads)
# versionName: human-friendly version (mobile package version by default)
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE_PKG="$ROOT_DIR/package.json"
VERSION_NAME="${ANDROID_VERSION_NAME:-}"

if [[ -z "$VERSION_NAME" ]]; then
  VERSION_NAME="$(node -p "require(process.argv[1]).version" "$MOBILE_PKG" 2>/dev/null || echo 1.0.0)"
fi

if [[ -n "${ANDROID_VERSION_CODE:-}" ]]; then
  VERSION_CODE="$ANDROID_VERSION_CODE"
else
  # GitHub run number is monotonic in Actions; locally fall back to UTC timestamp.
  if [[ -n "${GITHUB_RUN_NUMBER:-}" ]]; then
    VERSION_CODE="$GITHUB_RUN_NUMBER"
  else
    VERSION_CODE="$(date -u +%y%m%d%H%M)"
  fi
fi

case "${1:-export}" in
  export)
    echo "ANDROID_VERSION_CODE=$VERSION_CODE"
    echo "ANDROID_VERSION_NAME=$VERSION_NAME"
    ;;
  json)
    printf '{"versionCode":%s,"versionName":"%s"}\n' "$VERSION_CODE" "$VERSION_NAME"
    ;;
  *)
    echo "usage: $0 [export|json]" >&2
    exit 1
    ;;
esac
