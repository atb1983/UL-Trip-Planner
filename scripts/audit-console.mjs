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
 *   - src/vendor/ (generated third-party bundles)
 *   - public/ (generated)
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const SOURCE_EXTS = new Set(['.mjs', '.js', '.html']);
const SKIP_DIRS = new Set(['node_modules', 'public', 'proposal', 'scripts', 'docs', '.git', '.freebuff', 'vendor']);
const SKIP_FILES = new Set(['test', 'tests', 'spec']);
const ALLOWED_CONSOLE_FILES = new Set([
  'src/utils/Logger.mjs',       // Canonical logger
  'src/utils/BootLog.mjs',      // Boot-time logging
]);

let violations = 0;
let warnings = 0;

/**
 * ROOT-relative path with FORWARD slashes.
 *
 * `path.join` yields backslashes on Windows, so the old
 * `filePath.replace(ROOT + '/', '')` never stripped the prefix there: `rel`
 * became an absolute path, which broke BOTH the `ALLOWED_CONSOLE_FILES`
 * lookup (the sanctioned Logger/BootLog seams were reported as violations)
 * and the `SKIP_FILES` name check. Normalizing here keeps the audit
 * platform-independent — on POSIX the result is unchanged.
 */
function toRelPath(filePath) {
  return filePath.slice(ROOT.length).replace(/^[\\/]+/, '').split(/[\\/]/).join('/');
}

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

// Lines containing this marker are documented legacy seams that legitimately
// need bare console output before the Logger module is available (e.g. the
// index-shell boot-log mirror that defines window.__bootLog in the <head>
// before Logger.mjs loads). They are exempt from the blocking/warning scan.
// The exemption is line-based and intended SOLELY for pre-Logger boot seams:
// do not use it to excuse application logging — migrate to Logger.* instead.
// NOTE (pre-existing audit gap): the patterns below do not match
// `window.console.log(...)`; the ESLint `no-restricted-syntax` rule in
// eslint.config.mjs covers the `src/**/*.mjs` subset, and `window.console.warn`
// is a sanctioned channel anyway.
const LINE_ALLOW_MARKER = '// console-seam';

function countMatches(content, regex) {
  let count = 0;
  for (const line of content.split('\n')) {
    if (line.includes(LINE_ALLOW_MARKER)) continue;
    const matches = line.match(regex);
    if (matches) count += matches.length;
  }
  return count;
}

function scanBlocking(rel, content) {
  for (const { regex, name } of BLOCKING_PATTERNS) {
    const n = countMatches(content, regex);
    for (let i = 0; i < n; i++) {
      console.error(`[BLOCK] ${rel}: ${name}() — replace with Logger.* or remove`);
      violations++;
    }
  }
}

function scanWarnings(rel, content) {
  for (const { regex, name } of WARNING_PATTERNS) {
    const n = countMatches(content, regex);
    for (let i = 0; i < n; i++) {
      console.warn(`[WARN] ${rel}: ${name}() — consider Logger.info() instead`);
      warnings++;
    }
  }
}

walk(join(ROOT, 'src'), (filePath) => {
  const rel = toRelPath(filePath);
  if (shouldSkipPath(rel)) return;
  if (ALLOWED_CONSOLE_FILES.has(rel)) return;

  let content;
  try { content = readFileSync(filePath, 'utf-8'); } catch (_) { return; }

  scanBlocking(rel, content);
  scanWarnings(rel, content);
});

// Also scan server/
walk(join(ROOT, 'server'), (filePath) => {
  const rel = toRelPath(filePath);
  if (shouldSkipPath(rel)) return;

  let content;
  try { content = readFileSync(filePath, 'utf-8'); } catch (_) { return; }

  for (const { regex, name } of BLOCKING_PATTERNS) {
    const n = countMatches(content, regex);
    for (let i = 0; i < n; i++) {
      console.error(`[BLOCK] ${rel}: ${name}() — replace with structured logging`);
      violations++;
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
