#!/usr/bin/env bash
# Upload an Android APK/AAB to Firebase App Distribution (free testing).
#
# Safe by default: validates required config and never prints secrets.
# Requires:
#   - Firebase project with App Distribution enabled for the Android app
#   - Firebase CLI installed (`npm i -g firebase-tools` or `brew install firebase-cli`)
#   - Service account JSON with Firebase App Distribution Admin role (or equivalent)
#
# Env vars:
#   FIREBASE_APP_ID                    Android Firebase app ID (required, e.g. 1:123:android:abc)
#   GOOGLE_APPLICATION_CREDENTIALS     path to service account JSON (required)
#   FIREBASE_ANDROID_ARTIFACT          defaults to android/app/build/outputs/apk/debug/app-debug.apk
#   FIREBASE_GROUPS                    optional tester group aliases (comma-separated)
#   FIREBASE_TESTERS                   optional tester emails (comma-separated)
#   FIREBASE_RELEASE_NOTES             optional release notes text
#   FIREBASE_RELEASE_NOTES_FILE        optional path to release notes file
#   FIREBASE_ENV_FILE                  optional local env file to source (gitignored). Defaults to
#                                      mobile/.env.firebase.local, then mobile/.env.firebase, mobile/.env, then repo-root .env when present.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_ROOT="$(cd "$ROOT_DIR/.." && pwd)"

# VS Code tasks run in fresh shells and do not inherit exports from other terminals.
# Source a local, gitignored env file when present (never print values).
if [[ -n "${FIREBASE_ENV_FILE:-}" && -f "$FIREBASE_ENV_FILE" ]]; then
  set -a; . "$FIREBASE_ENV_FILE"; set +a
elif [[ -f "$ROOT_DIR/.env.firebase.local" ]]; then
  set -a; . "$ROOT_DIR/.env.firebase.local"; set +a
elif [[ -f "$ROOT_DIR/.env.firebase" ]]; then
  set -a; . "$ROOT_DIR/.env.firebase"; set +a
elif [[ -f "$ROOT_DIR/.env" ]]; then
  set -a; . "$ROOT_DIR/.env"; set +a
elif [[ -f "$REPO_ROOT/.env" ]]; then
  set -a; . "$REPO_ROOT/.env"; set +a
fi

ARTIFACT="${FIREBASE_ANDROID_ARTIFACT:-$ROOT_DIR/android/app/build/outputs/apk/debug/app-debug.apk}"
APP_ID="${FIREBASE_APP_ID:-}"
CREDS="${GOOGLE_APPLICATION_CREDENTIALS:-}"

if ! command -v firebase >/dev/null 2>&1; then
  echo "error: firebase CLI not found. Install with: npm i -g firebase-tools" >&2
  exit 1
fi
if [[ -z "$APP_ID" ]]; then
  echo "error: FIREBASE_APP_ID is required (Firebase Android app id, e.g. 1:123456789:android:abcdef)." >&2
  exit 1
fi
if [[ -z "$CREDS" ]]; then
  echo "error: GOOGLE_APPLICATION_CREDENTIALS is required (path to Firebase service account JSON)." >&2
  exit 1
fi
if [[ ! -f "$CREDS" ]]; then
  echo "error: GOOGLE_APPLICATION_CREDENTIALS file not found: $CREDS" >&2
  exit 1
fi
if [[ ! -f "$ARTIFACT" ]]; then
  echo "error: artifact not found: $ARTIFACT" >&2
  echo "Build one first, e.g. (cd mobile && npm run apk:full) or set FIREBASE_ANDROID_ARTIFACT." >&2
  exit 1
fi

args=(appdistribution:distribute "$ARTIFACT" --app "$APP_ID")
if [[ -n "${FIREBASE_GROUPS:-}" ]]; then args+=(--groups "$FIREBASE_GROUPS"); fi
if [[ -n "${FIREBASE_TESTERS:-}" ]]; then args+=(--testers "$FIREBASE_TESTERS"); fi
if [[ -n "${FIREBASE_RELEASE_NOTES_FILE:-}" ]]; then
  args+=(--release-notes-file "$FIREBASE_RELEASE_NOTES_FILE")
elif [[ -n "${FIREBASE_RELEASE_NOTES:-}" ]]; then
  args+=(--release-notes "$FIREBASE_RELEASE_NOTES")
fi

echo "Uploading $ARTIFACT to Firebase App Distribution"
echo "  app=$APP_ID${FIREBASE_GROUPS:+ groups=$FIREBASE_GROUPS}${FIREBASE_TESTERS:+ testers=<set>}"
export GOOGLE_APPLICATION_CREDENTIALS="$CREDS"
firebase "${args[@]}"
