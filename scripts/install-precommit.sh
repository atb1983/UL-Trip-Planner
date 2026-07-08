#!/usr/bin/env bash
# scripts/install-precommit.sh
# ----------------------------
# One-time installer: wires scripts/hooks/pre-commit into .git/hooks/pre-commit
# so every `git commit` runs the inline-script checker on staged .html files.
#
# Safe to re-run: refuses to clobber an existing pre-commit hook that wasn't
# created by this installer. Use --force to overwrite (the old hook is backed
# up to pre-commit.backup-<timestamp>).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
HOOK_SRC="$SCRIPT_DIR/hooks/pre-commit"
HOOK_DST="$PROJECT_ROOT/.git/hooks/pre-commit"
BACKUP_TS="$(date +%Y%m%d%H%M%S)"

FORCE=0
for arg in "$@"; do
  case "$arg" in
    --force|-f) FORCE=1 ;;
    -h|--help)
      cat <<EOF
Usage: bash scripts/install-precommit.sh [--force]

  Wires scripts/hooks/pre-commit into .git/hooks/pre-commit (symlink).
  Refuses to overwrite an existing non-symlink pre-commit hook unless --force
  is passed (in which case the existing hook is backed up first).
EOF
      exit 0
      ;;
  esac
done

# Sanity: is this a git repo?
if [ ! -d "$PROJECT_ROOT/.git" ]; then
  echo "error: $PROJECT_ROOT/.git not found. Run from a git repo." >&2
  exit 1
fi

# Make sure the source hook is executable.
chmod +x "$HOOK_SRC"

mkdir -p "$PROJECT_ROOT/.git/hooks"

# Case 1: no existing hook — create the symlink.
if [ ! -e "$HOOK_DST" ]; then
  ln -s "../../scripts/hooks/pre-commit" "$HOOK_DST"
  echo "Installed: $HOOK_DST -> ../../scripts/hooks/pre-commit"
  exit 0
fi

# Case 2: existing hook is already a symlink to ours — nothing to do.
if [ -L "$HOOK_DST" ]; then
  TARGET="$(readlink "$HOOK_DST")"
  if [ "$TARGET" = "../../scripts/hooks/pre-commit" ]; then
    echo "Already installed (symlink points to scripts/hooks/pre-commit). Nothing to do."
    exit 0
  fi
fi

# Case 3: existing hook is something else — refuse unless --force.
if [ "$FORCE" -eq 0 ]; then
  echo "error: $HOOK_DST already exists and is not managed by this installer." >&2
  echo "       Pass --force to back it up and overwrite." >&2
  exit 1
fi

BACKUP="$PROJECT_ROOT/.git/hooks/pre-commit.backup-$BACKUP_TS"
mv "$HOOK_DST" "$BACKUP"
ln -s "../../scripts/hooks/pre-commit" "$HOOK_DST"
echo "Backed up existing hook to $BACKUP"
echo "Installed: $HOOK_DST -> ../../scripts/hooks/pre-commit"
