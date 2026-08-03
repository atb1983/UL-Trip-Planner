/**
 * audit-console.mjs — PR-R5.5
 * ==========================
 * Scans production source for bare console.* calls.
 *
 * Blocking violations (exit 1):
 *   - console.log() in production source (not tests, not proposal, not scripts)
 *   - console.debug() same
 *
 * Warning-only (exit 0):
 *   - console.warn() — acceptable for operational warnings
 *   - console.error() — acceptable for error reporting
 *   - console.info() — borderline; warn but don't block
 *
 * Excludes:
 *   - *.tests.* files
 *   - test-* files
 *   - proposal/ directory
 *   - scripts/ directory
 *   - docs/ directory
 *   - node_modules/
 *   - public/ (generated)
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const SOURCE_EXTS = new Set(['.mjs', '.js', '.html']);
const SKIP_DIRS = new Set(['node_modules', 'public', 'proposal', 'scripts', 'docs', '.git', '.freebuff']);
const SKIP_FILES = new Set(['test', 'tests', 'spec']);
const ALLOWED_CONSOLE_FILES = new Set([
  'src/utils/Logger.mjs',       // Canonical logger
  'src/utils/BootLog.mjs',      // Boot-time logging
]);

let violations = 0;
let warnings = 0;

function shouldSkipPath(filePath) {
  const parts = filePath.split('/');
  for (const part of parts) {
    if (SKIP_DIRS.has(part)) return true;
  }
  const base = filePath.split('/').pop();
  for (const skip of SKIP_FILES) {
    if (base.includes(`.${skip}.`)) return true;
    if (base.startsWith(`${skip}-`)) return true;
  }
  return false;
}

function walk(dir, callback) {
  let entries;
  try { entries = readdirSync(dir); } catch (_) { return; }
  for (const entry of entries) {
    const full = join(dir, entry);
    let st;
    try { st = statSync(full); } catch (_) { continue; }
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(entry)) walk(full, callback);
    } else if (st.isFile() && SOURCE_EXTS.has(extname(entry))) {
      callback(full);
    }
  }
}

const BLOCKING_PATTERNS = [
  { regex: /\bconsole\.log\s*\(/g, name: 'console.log' },
  { regex: /\bconsole\.debug\s*\(/g, name: 'console.debug' },
];

const WARNING_PATTERNS = [
  { regex: /\bconsole\.info\s*\(/g, name: 'console.info' },
];

walk(join(ROOT, 'src'), (filePath) => {
  const rel = filePath.replace(ROOT + '/', '');
  if (shouldSkipPath(rel)) return;
  if (ALLOWED_CONSOLE_FILES.has(rel)) return;

  let content;
  try { content = readFileSync(filePath, 'utf-8'); } catch (_) { return; }

  for (const { regex, name } of BLOCKING_PATTERNS) {
    const matches = content.match(regex);
    if (matches) {
      for (const _match of matches) {
        console.error(`[BLOCK] ${rel}: ${name}() — replace with Logger.* or remove`);
        violations++;
      }
    }
  }

  for (const { regex, name } of WARNING_PATTERNS) {
    const matches = content.match(regex);
    if (matches) {
      for (const _match of matches) {
        console.warn(`[WARN] ${rel}: ${name}() — consider Logger.info() instead`);
        warnings++;
      }
    }
  }
});

// Also scan server/
walk(join(ROOT, 'server'), (filePath) => {
  const rel = filePath.replace(ROOT + '/', '');
  if (shouldSkipPath(rel)) return;

  let content;
  try { content = readFileSync(filePath, 'utf-8'); } catch (_) { return; }

  for (const { regex, name } of BLOCKING_PATTERNS) {
    const matches = content.match(regex);
    if (matches) {
      for (const _match of matches) {
        console.error(`[BLOCK] ${rel}: ${name}() — replace with structured logging`);
        violations++;
      }
    }
  }
});

console.log(`\n${violations} blocking violations, ${warnings} warnings`);

if (violations > 0) {
  console.log('\nRun with --summary-only to see just the count.');
  console.log('These should be migrated to src/utils/Logger.mjs (browser) or structured JSON logging (server).');
  process.exit(1);
}

console.log('Console audit: clean');
process.exit(0);
