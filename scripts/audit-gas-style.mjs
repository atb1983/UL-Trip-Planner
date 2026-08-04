#!/usr/bin/env node
/**
 * audit-gas-style.mjs — "no more GAS-style code" gate.
 * =====================================================
 *
 * AGENTS.md §4.6: the Google Apps Script-style architecture is sunset-bound
 * and no new GAS-style code may be added. This gate makes that policy
 * mechanical. It scans every .html file under src/ and counts markers per
 * file:
 *
 *   - gasIncludes:  `<?!= include(...)` scriptlet directives that inline a
 *                   component/script into a CLASSIC context (no enclosing
 *                   `<script type="module">`). This is the GAS-style
 *                   pattern — .html components with inline style/script,
 *                   classic-global bridges, scriptlet evaluation.
 *   - esmIncludes:  `<?!= include('....mjs')` directives inside a
 *                   `<script type="module">` block. This is the SANCTIONED
 *                   ESM include path (index-shell uses it for
 *                   ChromeMounts.mjs / InspectorSlot.mjs / panels) — the
 *                   migration target. Tracked for visibility, NOT gated.
 *   - classicScripts: classic executable <script> blocks (no type attribute,
 *                   or type="text/javascript" / "application/javascript").
 *                   ESM `<script type="module">` and non-executable types
 *                   (application/json, text/template, …) are NOT counted.
 *
 * The baseline file (scripts/gas-style-baseline.json) records the current
 * per-file counts. The gate FAILS when a file's gasIncludes or
 * classicScripts grow, or a brand-new file introduces them (i.e. new
 * GAS-style code), and passes when counts only shrink. After a deliberate
 * migration that reduces counts, run `--update` to record the new (lower)
 * baseline.
 *
 * Usage:
 *   node scripts/audit-gas-style.mjs            # gate — exit 1 on violations
 *   node scripts/audit-gas-style.mjs --update   # rewrite the baseline file
 *   node scripts/audit-gas-style.mjs --json     # print a machine-readable summary
 *
 * Exit code: 0 when no new GAS-style code is present, 1 on violations.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.join(__dirname, '..');
const SRC_DIR = path.join(PROJECT_ROOT, 'src');
const BASELINE_PATH = path.join(__dirname, 'gas-style-baseline.json');

const MODULE_TYPE_RE = /\btype\s*=\s*["']module["']/i;

/** True when a <script> open tag is a classic executable script (the legacy
 *  surface the gate protects against). ESM module + data/template types are
 *  excluded. */
function isClassicScript(tag) {
  const typeMatch = tag.match(/\btype\s*=\s*["']([^"']*)["']/i);
  if (!typeMatch) return true; // no type attribute → classic
  const type = typeMatch[1].trim().toLowerCase();
  return type === '' || type === 'text/javascript' || type === 'application/javascript';
}

/** Count GAS-style markers in one .html file.
 *
 *  Uses a browser-faithful sequential tokenizer: outside a script, every
 *  `<script ...>` open tag enters script context (script content is raw text
 *  until the FIRST `</script>`, exactly as browsers parse it — literal
 *  `<script` text inside JS strings is ignored because we're already inside
 *  the region). Includes are classified by their enclosing context: inside a
 *  `<script type="module">` block = sanctioned ESM path (not gated);
 *  anywhere else = GAS-style (gated).
 *
 *  Returns { gasIncludes, esmIncludes, classicScripts }. */
function scanFile(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');

  // Tokenizer handles three raw-text contexts the way HTML actually parses:
  // script content (raw until the FIRST </script>), HTML comments (raw until
  // -->), and plain HTML. Literal <script> text inside comments or inside
  // script content must not open a new region.
  const TOKEN_RE = /<!--|<script\b[^>]*>|<\/script>|-->|<\?!= include\(/gi;

  let state = 'html'; // 'html' | 'comment' | 'script'
  let scriptIsModule = false;
  let gasIncludes = 0;
  let esmIncludes = 0;
  let classicScripts = 0;
  let m;
  TOKEN_RE.lastIndex = 0;
  while ((m = TOKEN_RE.exec(src))) {
    const tok = m[0];
    if (state === 'html') {
      if (tok === '<!--') {
        state = 'comment';
      } else if (tok.charAt(1) === 's') { // <script ...> open
        state = 'script';
        scriptIsModule = MODULE_TYPE_RE.test(tok);
        if (isClassicScript(tok)) classicScripts += 1;
      } else if (tok.charAt(1) === '?') { // <?!= include( at HTML level
        gasIncludes += 1;
      }
    } else if (state === 'comment') {
      if (tok === '-->') state = 'html';
      // Everything else inside a comment is raw text — ignored.
    } else { // state === 'script' — raw text until the first </script>
      if (tok === '</script>') {
        state = 'html';
      } else if (tok.charAt(1) === '?') { // <?!= include( inside a script
        if (scriptIsModule) esmIncludes += 1;
        else gasIncludes += 1;
      }
      // <script open tokens inside script content are ignored (phantom opens).
    }
  }

  return { gasIncludes, esmIncludes, classicScripts };
}

/** Recursively collect .html files under a directory. */
function walkHtmlFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      walkHtmlFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

function readBaseline() {
  if (!fs.existsSync(BASELINE_PATH)) return { version: 1, updated: '', files: {} };
  try {
    return JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  } catch (_) {
    return { version: 1, updated: '', files: {} };
  }
}

function main() {
  const args = process.argv.slice(2);
  const update = args.includes('--update');
  const jsonOnly = args.includes('--json');

  const files = walkHtmlFiles(SRC_DIR);
  const current = {};
  for (const abs of files) {
    const rel = path.relative(PROJECT_ROOT, abs).split(path.sep).join('/');
    const counts = scanFile(abs);
    if (counts.gasIncludes > 0 || counts.classicScripts > 0) current[rel] = counts;
  }

  if (update) {
    const baseline = {
      version: 1,
      updated: new Date().toISOString(),
      files: Object.fromEntries(
        Object.entries(current)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([rel, counts]) => [rel, {
            gasIncludes: counts.gasIncludes,
            classicScripts: counts.classicScripts,
            esmIncludes: counts.esmIncludes
          }])
      )
    };
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(baseline, null, 2) + '\n', 'utf8');
    const sum = (k) => Object.values(baseline.files).reduce((n, c) => n + c[k], 0);
    console.log(`[audit:gas-style] baseline updated — ${Object.keys(baseline.files).length} files, ` +
      `${sum('gasIncludes')} GAS includes, ${sum('classicScripts')} classic <script> blocks, ` +
      `${sum('esmIncludes')} ESM module includes (not gated).`);
    return;
  }

  const baseline = readBaseline();
  const violations = [];
  const shrunk = [];
  for (const [rel, counts] of Object.entries(current).sort(([a], [b]) => a.localeCompare(b))) {
    const base = baseline.files[rel];
    if (!base) {
      if (counts.gasIncludes > 0 || counts.classicScripts > 0) {
        violations.push(`${rel}: NEW file introduces GAS-style markers (gasIncludes=${counts.gasIncludes}, classicScripts=${counts.classicScripts})`);
      }
      continue;
    }
    if (counts.gasIncludes > base.gasIncludes) {
      violations.push(`${rel}: GAS include directives GREW ${base.gasIncludes} → ${counts.gasIncludes}`);
    }
    if (counts.classicScripts > base.classicScripts) {
      violations.push(`${rel}: classic <script> blocks GREW ${base.classicScripts} → ${counts.classicScripts}`);
    }
    if (counts.gasIncludes < base.gasIncludes || counts.classicScripts < base.classicScripts) {
      shrunk.push(rel);
    }
  }

  if (jsonOnly) {
    console.log(JSON.stringify({ violations, shrunk, baselineFiles: Object.keys(baseline.files).length }, null, 2));
    return;
  }

  const sum = (k) => Object.values(current).reduce((n, c) => n + c[k], 0);
  console.log(`[audit:gas-style] src/ .html files: ${files.length} | ` +
    `GAS includes: ${sum('gasIncludes')} | classic <script> blocks: ${sum('classicScripts')} | ` +
    `ESM module includes: ${sum('esmIncludes')} (not gated)`);
  if (shrunk.length) {
    console.log(`[audit:gas-style] reduced (run --update to record): ${shrunk.join(', ')}`);
  }
  if (violations.length) {
    for (const v of violations) console.error(`✗ ${v}`);
    console.error('[audit:gas-style] FAIL — new GAS-style code detected. Migrate it to the ESM path instead (AGENTS.md §4.6).');
    process.exit(1);
  }
  console.log('[audit:gas-style] OK — no new GAS-style code.');
}

main();
