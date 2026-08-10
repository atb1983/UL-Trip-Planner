#!/usr/bin/env bash
# push-mobile-tag.sh — create and push a mobile release tag to trigger the
# GitHub Actions Android APK workflow.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE_PKG="$ROOT_DIR/mobile/package.json"

if [[ ! -f "$MOBILE_PKG" ]]; then
  echo "error: $MOBILE_PKG not found" >&2
  exit 1
fi

VERSION=$(node -p "require('./mobile/package.json').version")
TAG="mobile/v$VERSION"

echo "== Mobile version: $VERSION =="
echo "== Creating tag: $TAG =="

if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null 2>&1; then
  echo "error: tag $TAG already exists" >&2
  exit 1
fi

git tag "$TAG"
git push origin "$TAG"

echo
echo "✅ Pushed tag $TAG — GitHub Actions will build and release the APK."
