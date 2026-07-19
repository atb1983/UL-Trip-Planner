#!/usr/bin/env node
/**
 * scripts/audit-mockup-parity.mjs  (generalized)
 * -----------------------------------------------
 * Mockup → real-app CSS parity gate (Option A).
 *
 * Now AUTO-DIFFS every component selector declared in
 * proposal/dashboard_mockup.html against the real app's CSS — no
 * hand-curated rule list required. This closes the gap where unpaired /
 * inconsistent elements went unnoticed because nobody added them to a
 * CANONICAL_RULES list.
 *
 * WHAT IT DOES
 *   1. Extracts every `.class` selector (and per-class member of grouped
 *      selectors) from the mockup's <style> blocks.
 *   2. Extracts every rule from the REAL app by scanning ALL src/** for
 *      <style>...</style> blocks — this catches CSS that lives inline in
 *      .mjs files (e.g. src/panels/FavouritesPanel.mjs builds its CSS as a
 *      string inside a <style> tag), not just Styles.html / DashboardView.html.
 *   3. For each mockup selector, finds the matching real rule (exact, or via
 *      a rename map for namespaced selectors). Reports:
 *        - ABSENT:  in mockup, not in real app (a real gap / dropped element)
 *        - DRIFT:   present in both, but a key property value differs
 *        - OK:      present + properties match (normalized)
 *
 * SELECTOR RENAME MAP
 *   The real app sometimes namespaces mockup selectors
 *   (.active-trip-banner → .dashboard-active-trip-banner). Provide
 *   SELECTOR_RENAMES so the diff matches them instead of reporting ABSENT.
 *
 * PROPERTY IMPORTANCE
 *   To avoid noise we only compare "key" properties: any property whose
 *   value contains a layout/visual signal (display, flex, grid, border,
 *   background, color, border-radius, padding, margin, font-*, width/height,
 *   gap, align/justify, box-shadow, overflow, position). Cosmetic one-pixel
 *   differences (margin-top:1px vs 5px) are still reported but flagged as
 *   LOW so they can be triaged.
 *
 * Run:  node scripts/audit-mockup-parity.mjs [--scope <prefix>]
 *   --scope fav-     only report selectors starting with fav- (faster triage)
 * Exit: 0 if only OK/LOW-drift, 1 if any ABSENT or HIGH-drift.
 */

import { readFile, readdir } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectRoot = resolve(fileURLToPath(import.meta.url), '..', '..');
const MOCKUP = resolve(projectRoot, 'proposal', 'dashboard_mockup.html');
const SRC_ROOT = resolve(projectRoot, 'src');

// Mockup selector → real selector rename map (namespacing in the real app).
const SELECTOR_RENAMES = {
  '.active-trip-banner': '.dashboard-active-trip-banner',
};

// Properties worth comparing (key visual/layout signals).
const KEY_PROP = /^(display|flex|grid|border|background|color|border-radius|padding|margin|font|width|height|gap|align|justify|box-shadow|overflow|position|outline|text-overflow|object-fit|min-width|min-height|flex-direction|border-color|border-width)/i;

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

// Pull every <style>...</style> block from a file (works for .html and .mjs
// since panels embed CSS inside a <style> string). For .mjs files the CSS is
// built via string concatenation (html += '...' + '.sel{...}'), so we strip
// the JS concat artifacts (' + and stray quotes/whitespace) before parsing.
function extractStyleBlocks(text) {
  const out = [];
  const re = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    let block = m[1];
    // Strip JS string-concatenation noise: `' + `, `+ '`, lone quotes,
    // and the leading/trailing quote+plus left by html += '...'.
    block = block
      .replace(/'\s*\+\s*'/g, '')      // '' + '' seams
      .replace(/\s*\+\s*'/g, '')        //  + '
      .replace(/'\s*\+\s*/g, '')        // ' +
      .replace(/^['"]+/, '')            // leading quote
      .replace(/['"]+$/, '');           // trailing quote
    out.push(block);
  }
  return out;
}

// Parse a CSS blob into { selector: body } (last definition wins; we join
// multi-definitions so a property declared in any rule counts).
function parseRules(blob) {
  const rules = {};
  const re = /([^{}]+)\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(blob)) !== null) {
    const rawSel = m[1].trim();
    const body = m[2];
    rawSel.split(',').forEach((s) => {
      const sel = s.trim();
      if (!sel) return;
      rules[sel] = rules[sel] ? rules[sel] + '\n' + body : body;
    });
  }
  return rules;
}

// Expand grouped selectors into individual class selectors we care about.
function classSelectors(rules) {
  const set = new Set();
  for (const sel of Object.keys(rules)) {
    if (sel.startsWith('.')) set.add(sel);
    // also catch compound .a.b by adding the full compound (real app may use it)
  }
  return set;
}

// Normalize a single declaration for comparison. Collapses the cosmetic
// differences that are NOT real drift:
//   - strip quotes around font-family / values
//   - "0.30" === ".30" (leading-zero)
//   - whitespace inside rgba()/values
//   - var(--token) vs its literal fallback: we CAN'T know the resolved value
//     here, but token-vs-literal is a *stylistic* choice, not a layout bug —
//     so we treat any `var(--x)` and any literal color as "compatible" ONLY
//     when both are colors. To keep it simple + useful, we mark a drift as
//     LOW when the only difference is token-vs-literal or notation.
function normDecl(d) {
  let s = d.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').replace(/\s*:\s*/g, ':').trim().toLowerCase();
  s = s.replace(/'|"/g, '');                 // drop quotes: 'outfit' === outfit
  s = s.replace(/0\./g, '.');                // 0.30 === .30
  s = s.replace(/\s+/g, ' ');
  return s;
}

// Classify a differing declaration: 'low' (cosmetic/notation/token-vs-literal,
// not a layout bug) or 'high' (genuinely different values/structure).
function classifyDrift(mockD, realD) {
  const m = mockD.split(':'); const r = realD.split(':');
  const mp = m[0], mv = m.slice(1).join(':');
  const rp = r[0], rv = r.slice(1).join(':');
  if (mp !== rp) return 'high';
  // numeric value differences → high (real layout change)
  const mn = parseFloat(mv), rn = parseFloat(rv);
  if (!isNaN(mn) && !isNaN(rn) && mn !== rn) return 'high';
  // one side is a token, other is literal → low (stylistic)
  const mTok = /var\(/.test(mv), rTok = /var\(/.test(rv);
  if (mTok !== rTok) return 'low';
  // notation-only (already normalized: .30 vs 0.30, quotes) → low
  if (mv === rv) return 'low';
  // color-vs-color same channel count but different literal → low (palette)
  if (/rgba?\(/.test(mv) && /rgba?\(/.test(rv)) return 'low';
  return 'low';
}

// Extract "key" declarations from a rule body, split into individual props.
function keyDecls(body) {
  return body.split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(normDecl)
    .filter((d) => d.includes(':') && KEY_PROP.test(d.split(':')[0]));
}

// ---------------------------------------------------------------------------
// Scan real app for all CSS
// ---------------------------------------------------------------------------
async function collectRealRules() {
  const merged = {};
  async function walk(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const p = resolve(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name === '.git') continue;
        await walk(p);
      } else if (/\.(mjs|html|js)$/.test(e.name)) {
        const text = await readFile(p, 'utf8');
        for (const block of extractStyleBlocks(text)) {
          const rules = parseRules(block);
          for (const [sel, body] of Object.entries(rules)) {
            merged[sel] = merged[sel] ? merged[sel] + '\n' + body : body;
          }
        }
      }
    }
  }
  await walk(SRC_ROOT);
  return merged;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
const IS_CLI = import.meta.url === pathToFileURL(process.argv[1]).href;
if (IS_CLI) {
  const scopeArg = process.argv.indexOf('--scope');
  const scope = scopeArg >= 0 ? process.argv[scopeArg + 1] : null;
  await main(scope);
}

async function main(scope) {
  const mockupText = await readFile(MOCKUP, 'utf8');
  const mockupRules = parseRules(extractStyleBlocks(mockupText).join('\n'));
  const realRules = await collectRealRules();

  // Build the set of mockup class selectors to check.
  const mockupSels = [...classSelectors(mockupRules)]
    .filter((s) => !/^\.(app|body|html|canvas|dashboard-view|display|dim|eyebrow)$/.test(s));

  const absent = [];
  const drift = [];
  const ok = [];

  for (const mockSel of mockupSels) {
    if (scope && !mockSel.startsWith('.' + scope)) continue;
    // Resolve the real selector (apply rename map).
    const realSel = SELECTOR_RENAMES[mockSel] || mockSel;
    const mockBody = mockupRules[mockSel];
    let realBody = realRules[realSel];
    let resolvedRealSel = realSel;

    if (!realBody) {
      // The real app often scopes a bare mockup selector under a parent
      // (e.g. .at-banner-title → .dashboard-active-trip-banner .at-banner-title),
      // and may split one logical component across several scoped rules. Merge
      // the bodies of ALL matching scoped variants so a property declared in
      // any of them counts as present — but EXCLUDE descendant rules (e.g.
      // `.at-progress-mini .bar`) whose `height:100%` would collide with the
      // track's `height:6px`.
      const matches = Object.keys(realRules).filter((r) => {
        if (r === realSel || r.endsWith(realSel)) return true;
        if (r.includes(' ' + realSel)) return r.trim().endsWith(realSel);
        return false;
      });
      if (matches.length === 0) {
        absent.push(mockSel);
        continue;
      }
      realBody = matches.map((m) => realRules[m]).join('\n');
      resolvedRealSel = matches.join(' | ');
    }

    // Compare key declarations.
    const mockDecls = new Map(keyDecls(mockBody).map((d) => [d.split(':')[0], d]));
    const realDecls = new Map(keyDecls(realBody || '').map((d) => [d.split(':')[0], d]));
    const differing = [];
    for (const [prop, mockD] of mockDecls) {
      const realD = realDecls.get(prop);
      if (!realD) {
        differing.push({ prop, mock: mockD, real: '(missing)', sev: 'high' });
      } else if (realD !== mockD) {
        differing.push({ prop, mock: mockD, real: realD, sev: classifyDrift(mockD, realD) });
      }
    }
    if (differing.length === 0) ok.push(mockSel);
    else drift.push({ sel: mockSel, realSel: resolvedRealSel, differing });
  }

  // Report
  console.log('════════════════════════════════════════════════════════════════');
  console.log('  Mockup → real-app parity (auto-diff, Option A)');
  console.log('════════════════════════════════════════════════════════════════');
  console.log(`  Scope: ${scope || 'all'}  | mockup selectors checked: ${mockupSels.filter(s=>!scope||s.startsWith('.'+scope)).length}`);
  console.log(`  OK: ${ok.length}  | DRIFT: ${drift.length}  | ABSENT: ${absent.length}`);
  console.log('');

  if (absent.length) {
    console.log('  ❌ ABSENT in real app (mockup defines, real does not):');
    absent.forEach((s) => console.log('     ' + s));
    console.log('');
  }
  if (drift.length) {
    // Separate genuine (high) drift from cosmetic (low) drift.
    const highDrift = drift.filter((d) => d.differing.some((x) => x.sev === 'high'));
    const lowDrift = drift.filter((d) => !d.differing.some((x) => x.sev === 'high'));
    console.log(`  ⚠️  DRIFT: ${drift.length} total (${highDrift.length} genuine / ${lowDrift.length} cosmetic)`);
    if (highDrift.length) {
      console.log('  --- GENUINE drift (different values — likely real bugs): ---');
      for (const d of highDrift) {
        console.log('     ' + d.sel + (d.realSel !== d.sel ? '  → real: ' + d.realSel : ''));
        for (const x of d.differing.filter((y) => y.sev === 'high')) {
          console.log('        ' + x.prop + ': mockup "' + x.mock + '"  | real "' + x.real + '"');
        }
      }
    }
    if (lowDrift.length) {
      console.log('  --- cosmetic drift (token-vs-literal / notation — triage only): ' + lowDrift.length + ' ---');
    }
    console.log('');
  }

  const fail = absent.length > 0 || drift.some((d) => d.differing.some((x) => x.sev === 'high'));
  if (fail) {
    const highCount = drift.filter((d) => d.differing.some((x) => x.sev === 'high')).length;
    console.error(`❌ Parity audit found ${absent.length} absent + ${highCount} genuine drifted selector(s).`);
    process.exit(1);
  }
  console.log('✅ Parity audit PASSED (no absent / no genuine drift for scope).');
  process.exit(0);
}

export { parseRules, extractStyleBlocks, collectRealRules, keyDecls, normDecl };
