/**
 * audit-syntax.mjs — run `node -c` on every .mjs file under src/.
 * ===================================================================
 * Catches stray braces, missing commas, orphaned closing parens,
 * and other syntax errors BEFORE they reach the browser at runtime.
 *
 * Usage:
 *   node scripts/audit-syntax.mjs          # full scan
 *   node scripts/audit-syntax.mjs --staged # only git-staged .mjs files
 *   node scripts/audit-syntax.mjs <file>   # single file
 *
 * Exit 0 = all clean.  Exit 1 = at least one syntax error.
 */

import { execSync } from 'child_process';
import { readdirSync, statSync, existsSync } from 'fs';
import { join, relative, extname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..');
const SRC = join(ROOT, 'src');

// ── Collect .mjs files ──────────────────────────────────────────────

function collectMjsFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  const entries = readdirSync(dir);
  for (const e of entries) {
    const full = join(dir, e);
    try {
      const st = statSync(full);
      if (st.isDirectory()) {
        if (e !== 'node_modules' && !e.startsWith('.')) collectMjsFiles(full, out);
      } else if (extname(e) === '.mjs') {
        out.push(full);
      }
    } catch (_) { /* skip unreadable */ }
  }
  return out;
}

function getStagedFiles() {
  try {
    const out = execSync('git diff --cached --name-only --diff-filter=ACM', { cwd: ROOT, encoding: 'utf8' });
    return out.trim().split('\n').filter(f => f.endsWith('.mjs')).map(f => join(ROOT, f));
  } catch (_) { return []; }
}

// ── Main ─────────────────────────────────────────────────────────────

const target = process.argv[2];
let files;

if (target === '--staged') {
  files = getStagedFiles();
} else if (target && existsSync(target)) {
  files = [target];
} else if (target) {
  console.error(`⚠️  File not found: ${target}`);
  process.exit(1);
} else {
  files = collectMjsFiles(SRC);
}

if (files.length === 0) {
  console.log('✅ No .mjs files to check.');
  process.exit(0);
}

console.log(`🔍 Checking syntax of ${files.length} .mjs file(s)...\n`);

let failures = 0;

for (const f of files) {
  try {
    execSync(`node -c "${f}"`, { stdio: 'pipe', encoding: 'utf8' });
  } catch (err) {
    failures++;
    const rel = relative(ROOT, f);
    const stderr = (err.stderr || err.message || '').replace(ROOT, '').trim();
    // Extract just the error message, skip the stack
    const msg = stderr.split('\n')[0] || stderr;
    console.error(`  ❌ ${rel}: ${msg}`);
  }
}

console.log('');
if (failures === 0) {
  console.log(`✅ All ${files.length} file(s) passed syntax check.`);
  process.exit(0);
} else {
  console.error(`❌ ${failures} file(s) have syntax errors. Fix them before committing.`);
  process.exit(1);
}
