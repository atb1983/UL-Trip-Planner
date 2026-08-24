#!/usr/bin/env node
/**
 * scripts/audit-backup-artifacts.mjs — PR-R3.6
 * ==============================================
 *
 * Blocks backup artifacts from returning to the source tree.
 * Scans for: .bak files, backup* files, and any git-untracked
 * files matching known backup patterns.
 *
 * Exit 0: clean  |  Exit 1: violations found
 *
 * Usage: node scripts/audit-backup-artifacts.mjs
 *
 * Wired into: npm run audit:backup-artifacts
 * Referenced from: check:all (via package.json)
 */

import { readdirSync, statSync, existsSync } from 'fs';
import { join, relative, resolve } from 'path';
import { execSync } from 'child_process';

const PROJECT_ROOT = resolve(import.meta.dirname, '..');

// Patterns that should never appear in the source tree
const FORBIDDEN = [
  /\.bak\d*$/,    // .bak, .bak2, .bakN (GearOptimizerFullWidget.mjs.bak2 was missed
                   // by the old exact \.bak$ — the numeric suffix is just as much
                   // a backup artifact and must never return)
  /\.backup\d*$/,
  /\.orig$/,
  /\.old$/,
  /\.legacy$/,
  /~$/,
];

// Directories to skip (generated, dependencies, VCS)
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'public', '.freebuff',
]);

function walk(dir, violations) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    const relPath = relative(PROJECT_ROOT, fullPath);

    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith('.')) continue; // skip hidden dirs
      walk(fullPath, violations);
    } else if (entry.isFile()) {
      for (const pattern of FORBIDDEN) {
        if (pattern.test(entry.name)) {
          violations.push(relPath);
          break;
        }
      }
    }
  }
}

const violations = [];
walk(PROJECT_ROOT, violations);

if (violations.length > 0) {
  console.error('BACKUP ARTIFACTS FOUND in source tree:');
  for (const v of violations) {
    console.error(`  ${v}`);
  }
  console.error(`\n${violations.length} backup artifact(s) found. Delete them and rely on Git history for recovery.`);
  process.exit(1);
}

console.log('Backup artifact audit: clean (0 backup files in source tree)');
process.exit(0);
