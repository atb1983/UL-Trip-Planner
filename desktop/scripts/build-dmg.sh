#!/usr/bin/env bash
set -euo pipefail

# build-dmg.sh — One-command macOS DMG build for the Trip Dialed desktop shell.
# Mirrors mobile/scripts/build-apk.sh: auto-checks prerequisites, runs the
# packager, then prints the artifact path (with an integrity check).
#
# Usage:
#   bash scripts/build-dmg.sh             unsigned dev DMG   (npm run dmg)
#   bash scripts/build-dmg.sh --release   signed + notarized (npm run dmg:release)
#
# --release (Phase 2) additionally requires:
#   - a "Developer ID Application" identity installed in the keychain (see
#     desktop/README.md → "Signing & notarization (Phase 2)");
#   - one Apple notarization credential set (checked below). Credential
#     values are read from the environment by electron-builder and never
#     echoed by this script.

RELEASE_MODE=0
if [[ "${1:-}" == "--release" ]]; then
  RELEASE_MODE=1
elif [[ -n "${1:-}" ]]; then
  echo "error: unknown argument '$1' — expected nothing or --release" >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RELEASE_DIR="$ROOT_DIR/release"

# The DMG target depends on macOS tooling (hdiutil); other platforms should
# use the desktop CI workflow (.github/workflows/desktop.yml).
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "error: the DMG target requires macOS (hdiutil). Build on a Mac or use the desktop CI workflow." >&2
  exit 1
fi

# engines: node >= 22.12.0 — gate on major*100+minor so 22.0–22.11 are rejected.
NODE_MINOR="$(node -p 'Number(process.versions.node.split(".")[0]) * 100 + Number(process.versions.node.split(".")[1])')"
if (( NODE_MINOR < 2212 )); then
  echo "error: node >= 22.12 required (found $(node -v))" >&2
  exit 1
fi

# electron-builder is a devDependency of this package only.
if [[ ! -x "$ROOT_DIR/node_modules/.bin/electron-builder" ]]; then
  echo "error: electron-builder not installed — run 'npm install' in desktop/ first" >&2
  exit 1
fi

# ── Phase 2 release-mode gate (signing + notarization) ─────────────────────
BUILDER_ARGS=(--mac dmg)
if (( RELEASE_MODE )); then
  # 1. A Developer ID Application identity must be in the keychain. The Apple
  #    Development identity alone cannot distribute a Gatekeeper-clean app,
  #    and electron-builder would otherwise silently skip signing.
  IDENTITIES="$(security find-identity -v -p codesigning 2>/dev/null || true)"
  if ! echo "$IDENTITIES" | grep -q 'Developer ID Application'; then
    # Non-interactive shells may not list the login keychain by default.
    IDENTITIES="$(security find-identity -v -p codesigning "$HOME/Library/Keychains/login.keychain-db" 2>/dev/null || true)"
  fi
  if ! echo "$IDENTITIES" | grep -q 'Developer ID Application'; then
    echo "error: --release requires a 'Developer ID Application' identity in the keychain." >&2
    echo "       Create it at developer.apple.com/account/resources/certificates and install" >&2
    echo "       the downloaded .cer (double-click) — see desktop/README.md →" >&2
    echo "       'Signing & notarization (Phase 2)'." >&2
    echo "       Run without --release for an unsigned dev DMG." >&2
    exit 1
  fi

  # 2. One Apple notarization credential set must be present (electron-builder
  #    reads these env vars itself; the script only checks presence).
  if [[ -n "${APPLE_API_KEY:-}" && -n "${APPLE_API_KEY_ID:-}" && -n "${APPLE_API_ISSUER:-}" ]]; then
    NOTARIZE_CREDS="App Store Connect API key"
  elif [[ -n "${APPLE_ID:-}" && -n "${APPLE_APP_SPECIFIC_PASSWORD:-}" && -n "${APPLE_TEAM_ID:-}" ]]; then
    NOTARIZE_CREDS="Apple ID + app-specific password"
  elif [[ -n "${APPLE_KEYCHAIN:-}" && -n "${APPLE_KEYCHAIN_PROFILE:-}" ]]; then
    NOTARIZE_CREDS="keychain profile"
  else
    echo "error: --release requires Apple notarization credentials. Set one of:" >&2
    echo "       - APPLE_API_KEY, APPLE_API_KEY_ID, APPLE_API_ISSUER (App Store Connect API key — recommended)" >&2
    echo "       - APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_TEAM_ID" >&2
    echo "       - APPLE_KEYCHAIN, APPLE_KEYCHAIN_PROFILE" >&2
    echo "       See desktop/README.md → 'Signing & notarization (Phase 2)'." >&2
    exit 1
  fi
  BUILDER_ARGS+=(-c.mac.notarize=true)
  echo "▸ Release mode: signing with the keychain Developer ID + notarizing via ${NOTARIZE_CREDS}."
fi

# Once a Developer ID identity is installed, electron-builder auto-signs even
# in dev mode — but without notarization Gatekeeper still blocks the result.
# Warn instead of silently producing a "signed but blocked" DMG.
if (( ! RELEASE_MODE )) && security find-identity -v -p codesigning 2>/dev/null | grep -q 'Developer ID Application'; then
  echo "⚠️  A Developer ID identity is installed — this build will be SIGNED but NOT notarized."
  echo "    Gatekeeper will still warn on first launch. Use 'npm run dmg:release' for a"
  echo "    distributable DMG."
fi

# Remember when the build started so we never report a stale pre-existing DMG.
BUILD_START="$(date +%s)"

cd "$ROOT_DIR"

echo "▸ Building Trip Dialed DMG (electron-builder ${BUILDER_ARGS[*]})…"
"$ROOT_DIR/node_modules/.bin/electron-builder" "${BUILDER_ARGS[@]}"

# Report the newest DMG — but only if the build actually produced it (an old
# leftover in release/ must not pass as a false success).
DMG="$(ls -t "$RELEASE_DIR"/*.dmg 2>/dev/null | head -1 || true)"
if [[ -z "$DMG" ]] || (( "$(stat -f %m "$DMG")" < BUILD_START )); then
  echo "error: build finished but no fresh .dmg was produced under $RELEASE_DIR" >&2
  exit 1
fi

echo
echo "✅ DMG ready:"
echo "   $DMG"
echo "   size:    $(du -h "$DMG" | cut -f1)"

# Best-effort integrity check (hdiutil verify is macOS-native).
if command -v hdiutil >/dev/null 2>&1; then
  if hdiutil verify "$DMG" >/dev/null 2>&1; then
    echo "   checksum: valid"
  else
    echo "   checksum: hdiutil verify failed — treat the artifact as suspect" >&2
    exit 1
  fi
fi

# ── Release-mode verification: Gatekeeper acceptance + stapled notarization ─
if (( RELEASE_MODE )); then
  # Locate the app dynamically — electron-builder outputs to mac-arm64 on
  # Apple Silicon and mac on Intel.
  APP="$(find "$RELEASE_DIR" -maxdepth 2 -type d -name 'Trip Dialed.app' -print | head -1 || true)"
  echo
  echo "▸ Verifying signature + notarization…"
  if [[ -d "$APP" ]] && spctl -a -t open --context context:primary-signature -vv "$APP" >/dev/null 2>&1; then
    echo "   Gatekeeper: accepted (identified developer, notarized)"
  else
    echo "   Gatekeeper: spctl rejected '$APP' — signing/notarization failed or Apple is still processing." >&2
    exit 1
  fi
  if xcrun stapler validate "$DMG" >/dev/null 2>&1; then
    echo "   notarization: ticket stapled to the DMG"
  else
    echo "   notarization: DMG ticket not found — notarization may still be processing." >&2
    echo "   Re-run later, or staple manually: xcrun stapler staple \"$DMG\"" >&2
    exit 1
  fi
fi
