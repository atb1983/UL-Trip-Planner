#!/usr/bin/env node
/**
 * scripts/audit-global-ownership.mjs — who owns a global?
 * ============================================================================
 *
 * WHY THIS EXISTS
 *
 * The import graph of this app is clean — measured: 470 files, 196 edges, ZERO
 * cycles, no layering violations, max fan-in 11. That is a good architecture,
 * and it is also a misleading one to stop at, because most of the coupling is
 * not in the import graph at all. It is in the NAMESPACE:
 *
 *   1,717 app globals written · 1,878 read · 4,623 cross-file read sites
 *   146 of those globals are written by MORE THAN ONE FILE
 *
 * A value with six writers has no owner. It is not "shared state, carefully
 * managed" — it is a global whose invariants nobody can state, because no single
 * place decides what it means. `lastApiResult` (6 writers, 32 readers) WAS the
 * app's central mutable cache and the reason a widget in D106 could read a
 * shape it had no contract with.
 *
 * The ESM layer is policed (window-namespace gates the SHELL writes; the
 * freshness manifest polices duplication). Nothing policed the namespace the
 * app actually runs on. This does, in the only way that works on a legacy tree:
 * **count, baseline, and fail on GROWTH.**
 *
 * WHAT IT MEASURES
 *
 * Writers per global name, counted as FILES (a global assigned in two branches
 * of one file is one owner, and is not debt). Comments are stripped first, or a
 * commented-out assignment reads as an owner. Platform/host names are excluded —
 * counting `localStorage` as an app global would be dishonest.
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 *
 * It does not migrate anything and it does not name owners. 146 split globals
 * is not a queue this gate can drain; it is a number that must stop growing while
 * the tree is worked down. That is the same bargain every other baselined gate
 * in this repo makes, and the reason they all carry an anti-no-op floor below —
 * an aggregate floor (the sweep must still find hundreds of globals; the split
 * count must not FALL by more than 5%) plus a set of per-file KNOWN PROBES.
 *
 * Why both: the aggregate floor was MEASURED being fooled. Renaming `window.`
 * to `winDoW.` in one file cost the sweep one global out of 1,717 and moved the
 * split count not at all, so the gate reported "no global gained a writer" and
 * passed — while that file had silently stopped publishing anything at all.
 * No total catches a regression bounded to one file; only a named (file,
 * global) probe does. See PROBES below.
 *
 * Usage:
 *   node scripts/audit-global-ownership.mjs            # gate (exit 1 on growth)
 *   node scripts/audit-global-ownership.mjs --json
 *   node scripts/audit-global-ownership.mjs --list 50
 *   node scripts/audit-global-ownership.mjs --update   # deliberate re-record
 *   node scripts/audit-global-ownership.mjs --probes   # list the KNOWN PROBES
 *
 * `--update` exists for a DELIBERATE reduction after real migration work. It is
 * never part of a build or a gate run, and re-recording to make a red gate green
 * without removing writers is the one thing this file must not be used for.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = path.join(ROOT, 'scripts', 'global-ownership-baseline.json');

/** The areas whose namespace is the browser's. `server/` is measured too (it
 *  shares the window-less Node path and any accidental `globalThis` writes), but
 *  the debt that matters is here. */
const AREAS = ['src', 'js', 'server'];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'vendor', '.freebuff', '.kilo']);

/**
 * Host/platform names. My parser cannot tell `window.location` from
 * `window.myAppThing`, and counting the platform's own surface as app globals
 * would inflate every number here by hundreds and make the report unreadable.
 * Anything in this set is not architecture.
 */
const PLATFORM = new Set([
  'localStorage', 'sessionStorage', 'addEventListener', 'removeEventListener', 'location',
  'console', 'document', 'navigator', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'requestAnimationFrame', 'cancelAnimationFrame', 'fetch', 'history', 'top', 'parent', 'self',
  'name', 'length', 'status', 'open', 'close', 'focus', 'blur', 'alert', 'confirm', 'prompt',
  'event', 'performance', 'crypto', 'URL', 'URLSearchParams', 'Image', 'CustomEvent', 'Event',
  'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'getComputedStyle', 'matchMedia',
  'postMessage', 'scrollTo', 'scrollBy', 'innerWidth', 'innerHeight', 'innerHeight', 'origin',
  'atob', 'btoa', 'queueMicrotask', 'structuredClone', 'AbortController', 'AbortSignal',
  'Intl', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Boolean', 'Date', 'Promise',
  'Map', 'Set', 'WeakMap', 'WeakSet', 'RegExp', 'Error', 'TypeError', 'RangeError', 'Symbol',
  'Proxy', 'Reflect', 'globalThis', 'window', 'undefined', 'NaN', 'Infinity', 'process',
  'Buffer', 'URLSearchParams', 'Headers', 'Request', 'Response', 'FormData', 'Blob', 'File',
  'FileReader', 'Notification', 'speechSynthesis', 'caches', 'indexedDB', 'WebSocket',
  'EventSource', 'Worker', 'SharedWorker', 'BroadcastChannel', 'MessageChannel', 'TextEncoder',
  'TextDecoder', 'DOMParser', 'XMLHttpRequest', 'Option', 'ImageData', 'Path2D', 'SVGSVGElement',
]);





/**
 * KNOWN PROBES — the fine net under the drop floor.
 *
 * The aggregate drop floor cannot see a per-file parser break, and that is not
 * a hypothesis. Proven on this very tree: renaming `window.` to `winDoW.` in
 * ONE file moved one file's worth of globals, so the app-global total fell by
 * 1 (1717 → 1716), the split count did not move at all (146 → 146), and the
 * gate reported "no global gained a writer" and exited 0 — while that file had
 * silently stopped publishing anything. No aggregate threshold catches a
 * bounded regression; only a per-file assertion does.
 *
 * So each probe names ONE (file, global) pair that the sweep must still
 * measure, chosen to span the shapes this parser has to survive: a classic
 * script inside HTML (the include pipeline's output shape), an ESM service, a
 * shared browser module, the served `/src/utils` mirrors, and the Node/server
 * path. Both single-writer and split globals are represented, because the two
 * fail differently.
 *
 * A probe failing means the sweep no longer sees a write that this tree really
 * has. If that write was REMOVED DELIBERATELY (a migration, which is the point
 * of this gate), retarget or delete the probe in the same change — the edit is
 * the deliberate act, never something to silence.
 */
const PROBES = [
  // classic <script> inside the built shell — the include pipeline's own shape
  { file: 'src/views/index-shell.html', global: '__bootLog', why: 'the head boot-log mirror' },
  { file: 'src/views/index-shell.html', global: 'globalGetWeatherEmoji', why: 'a shared include' },
  // ESM services and stores
  { file: 'src/services/GearKit.mjs', global: 'GearKit', why: 'the sanctioned gear vocabulary bridge' },
  { file: 'src/utils/GlobalLocationStore.mjs', global: 'globalLocationStore', why: 'the canonical location store' },
  { file: 'src/utils/Config.mjs', global: 'CONFIG', why: 'the served /src/utils mirror Config.mjs' },
  { file: 'src/components/WidgetsPanel.html', global: 'GearRepository', why: 'a widget-panel dependency seam' },
  { file: 'src/shell/chrome/ChromeMounts.mjs', global: '__topbarLastSync', why: 'topbar chrome state' },
  // a heavily-split global: measured from BOTH sides, so losing either writer
  // of a 6-writer value is a failure rather than a rounding change
  // RETARGETED, not deleted. These two probes used to assert that GearPackCore
  // and DashboardView were among lastApiResult's SIX writers — which is exactly
  // the debt. They now assert the OPPOSITE half of the migration: the single
  // owner is measured, so a future edit that re-adds a writer anywhere still
  // trips the growth check, and an edit that breaks the owner itself is caught
  // here. Deleting the probes would have made the migration look like a
  // measurement failure.
  { file: 'src/stores/lastApiResult.mjs', global: 'lastApiResult', why: 'the ONE owner after the 6→1 migration' },
  { file: 'src/stores/lastApiResult.mjs', global: 'ApiResults', why: 'the sanctioned bridge the five former writers call' },
  // the trip lifecycle — the same retarget, for the same reason as lastApiResult
  // above. The probe used to assert that ActiveTripView was one of SIX writers
  // of `isMissionLocked`, which is exactly the debt. It now asserts the OPPOSITE
  // half: the single owner is measured, so re-adding a writer anywhere still
  // trips the growth check, and breaking the owner itself is caught here.
  // `TripLifecycle` is probed with it because the bridge is what the five former
  // writers call — losing it would break them loudly, but measuring it is what
  // turns "loudly" into a gate.
  { file: 'src/stores/tripLifecycle.mjs', global: 'isMissionLocked', why: 'the ONE owner after the 6→1 migration' },
  { file: 'src/stores/tripLifecycle.mjs', global: 'TripLifecycle', why: 'the sanctioned bridge the five former writers call' },
  // the shared browser-module layer (js/, not src/)
  { file: 'js/api.service.mjs', global: 'API', why: 'the shared API client bridge' },
  // the Node/server path, where the same syntax means something different
  { file: 'server/build-legacy-pipeline.js', global: 'ADVENTURE_IMAGES', why: 'the include pipeline VM context' },
  { file: 'server/user-context.js', global: '__tdGetCurrentUser', why: 'the AsyncLocalStorage bridge' },
];
function walk(dirRel, out = []) {
  const abs = path.join(ROOT, dirRel);
  let ents;
  try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch (_) { return out; }
  for (const e of ents) {
    if (SKIP_DIRS.has(e.name) || e.name.startsWith('.')) continue;
    const rel = path.join(dirRel, e.name);
    if (e.isDirectory()) walk(rel, out);
    else if (/\.(mjs|js|html)$/.test(e.name) && !/\.tests\.js$/.test(e.name) && !/\.min\.js$/.test(e.name)) {
      out.push(rel);
    }
  }
  return out;
}

/** Comments out, so a commented-out assignment cannot read as an owner. Line
 *  comments are matched only where a `//` cannot be inside a URL or a regex —
 *  the conservative `[^:]` prefix, which under-strips rather than over-strips. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, '$1');
}

function collect() {
  const writers = new Map(); // global -> Set(files)
  const files = [];
  for (const area of AREAS) files.push(...walk(area));
  for (const rel of files) {
    let src;
    try { src = stripComments(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch (_) { continue; }
    // `window.X =` / `globalThis.X =` but NOT `==`, `===`, or `=>`.
    for (const m of src.matchAll(/(?:^|[^\w$.])(?:window|globalThis)\.([A-Za-z_$][\w$]*)\s*=(?![=>])/g)) {
      const g = m[1];
      if (PLATFORM.has(g)) continue;
      if (!writers.has(g)) writers.set(g, new Set());
      writers.get(g).add(rel);
    }
  }
  return { writers, fileCount: files.length };
}

function readBaseline() {
  try { return JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')); } catch (_) { return null; }
}

function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const listN = args.includes('--list') ? Number(args[args.indexOf('--list') + 1] || 50) : 0;

  const { writers, fileCount } = collect();

  if (args.includes('--probes')) {
    console.log('[audit-global-ownership] ' + PROBES.length + ' known probes (each must stay measured):');
    for (const p of PROBES) {
      const seen = writers.get(p.global);
      const ok = seen && seen.has(p.file);
      console.log('  ' + (ok ? '✓' : '✗') + '  ' + p.file.padEnd(44)
        + ' → window.' + p.global.padEnd(24) + (p.why || ''));
    }
    process.exit(0);
  }

  const current = {};
  for (const [g, files] of writers) if (files.size > 1) current[g] = files.size;

  const splitCount = Object.keys(current).length;
  const appGlobals = writers.size;

  // ── ANTI-NO-OP FLOOR ────────────────────────────────────────────────────
  // A sweep that suddenly finds nothing means the PARSER broke, not that the
  // debt vanished — and a gate that reports "0 split globals" after a refactor
  // that changed nothing is worse than no gate, because it retires the question.
  const parserAlive = writers.size > 200;
  if (!parserAlive) {
    console.error('[audit-global-ownership] the sweep found ' + writers.size
      + ' app globals, which cannot be right for this tree (expected hundreds). '
      + 'The parser is broken, so the gate would pass vacuously — refusing to pass.');
    process.exit(1);
  }

  // ── KNOWN PROBES ────────────────────────────────────────────────────────
  // The per-file half of the anti-no-op floor; see PROBES above for why the
  // aggregate drop floor below cannot substitute for this.
  const missed = PROBES.filter((p) => {
    const owners = writers.get(p.global);
    return !owners || !owners.has(p.file);
  });

  const baseline = args.includes('--update') ? null : readBaseline();
  if (!baseline) {
    if (!args.includes('--update')) {
      console.error('[audit-global-ownership] no baseline at scripts/global-ownership-baseline.json.');
      console.error('  Record one deliberately:  node scripts/audit-global-ownership.mjs --update');
      process.exit(1);
    }
    const payload = {
      version: 1,
      note: 'Writers per global (FILES, not sites) for globals written by more than one file. '
        + 'Fail on GROWTH only; lower this deliberately after real migration work.',
      files_scanned: fileCount,
      app_globals: appGlobals,
      split_globals: splitCount,
      writers: current,
    };
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(payload, null, 2) + '\n');
    console.log('[audit-global-ownership] baseline recorded: ' + splitCount
      + ' split globals across ' + fileCount + ' files (' + appGlobals + ' app globals).');
    console.log('  Re-recording is only legitimate after writers are actually removed.');
    process.exit(0);
  }

  const baseWriters = baseline.writers || {};
  const growth = [];
  for (const [g, n] of Object.entries(current)) {
    const was = baseWriters[g] || 0;
    if (n > was) growth.push({ global: g, was, now: n, added: n - was });
  }
  const reduced = Object.entries(current)
    .filter(([g, n]) => n < (baseWriters[g] || 0)).length;

  // ── THE DROP FLOOR: a large unexplained FALL is a finding, not progress ──
  // This gate's dangerous direction is not growth — it is a sweep that quietly
  // measures LESS. Proven, not theorised: renaming `window.` to `winDoW.` in a
  // single file dropped the measured split count from 152 to 146, and the first
  // version of this gate reported "no global gained a writer" and exited 0. A
  // debt count that falls because the PARSER broke is indistinguishable from a
  // debt count that falls because someone migrated, and only one of them is
  // good news — so the gate refuses to read a big drop as an achievement. Real
  // migration is recorded deliberately with --update, where a human states that
  // writers were actually removed.
  const baselineSplit = Number(baseline.split_globals) || Object.keys(baseWriters).length;
  const DROP_TOLERANCE = Math.max(5, Math.round(baselineSplit * 0.05));
  const drop = baselineSplit - splitCount;
  const suspiciousDrop = drop > DROP_TOLERANCE;
  const vanished = Object.keys(baseWriters).filter((g) => !(g in current));

  if (asJson) {
    console.log(JSON.stringify({
      files_scanned: fileCount, app_globals: appGlobals,
      split_globals: splitCount, baseline_split: baseline.split_globals,
      probes_checked: PROBES.length, probes_missed: missed.map((p) => p.file + ' → ' + p.global),
      growth, reduced,
    }, null, 2));
  } else {
    console.log('[audit-global-ownership] ' + fileCount + ' files · ' + appGlobals
      + ' app globals · ' + splitCount + ' written by more than one file'
      + ' (baseline ' + baseline.split_globals + ')');
    if (missed.length) console.log('  ' + missed.length + ' of ' + PROBES.length + ' known probes are NOT being measured.');
    else console.log('  all ' + PROBES.length + ' known probes measured.');
    if (reduced) console.log('  ' + reduced + ' global(s) have FEWER writers than recorded — progress; re-record deliberately.');
    if (listN) {
      const worst = Object.entries(current).sort((a, b) => b[1] - a[1]).slice(0, listN);
      console.log('\n  worst split owners:');
      for (const [g, n] of worst) console.log('    ' + String(n).padStart(2) + '  ' + g);
    }
  }

  if (missed.length) {
    console.error('\n✗ audit-global-ownership: the sweep no longer sees ' + missed.length
      + ' write(s) this tree really has — the PARSER, not the tree, changed:');
    for (const p of missed) {
      const owners = writers.get(p.global);
      console.error('    ' + p.file + '  →  window.' + p.global
        + '   (' + p.why + ')'
        + (owners ? '\n      still measured in: ' + [...owners].join(', ') + ' — this file just dropped out.'
                  : '\n      this global is no longer measured AT ALL.'));
    }
    console.error('\n  Each probe is one (file, global) pair that must stay visible: an aggregate'
      + '\n  threshold cannot see a regression bounded to a single file. If the write was removed'
      + '\n  DELIBERATELY (a migration — the point of this gate), retarget or delete that probe in'
      + '\n  the same change; do not weaken the parser to make this pass.');
    process.exit(1);
  }

  if (suspiciousDrop) {
    console.error('\n✗ audit-global-ownership: the measured split count FELL by ' + drop
      + ' (' + baselineSplit + ' → ' + splitCount + '), which is more than the'
      + '\n  tolerance of ' + DROP_TOLERANCE + '. That is not progress on its own — it is'
      + '\n  what a BROKEN SWEEP looks like, and this gate has already been fooled that way'
      + '\n  once (see the header).'
      + (vanished.length ? '\n  No longer measured: ' + vanished.slice(0, 12).join(', ')
        + (vanished.length > 12 ? ' … +' + (vanished.length - 12) : '') : '')
      + '\n\n  If writers were genuinely removed, re-record deliberately:'
      + '\n    node scripts/audit-global-ownership.mjs --update');
    process.exit(1);
  }

  if (growth.length) {
    console.error('\n✗ audit-global-ownership: ' + growth.length + ' global(s) gained a writer:');
    for (const g of growth.slice(0, 25)) {
      console.error('    ' + g.global + '  ' + g.was + ' → ' + g.now + ' writers');
    }
    console.error('\n  A value with several writers has no owner. Give the new write a single'
      + '\n  owner, or record why this one is deliberately shared (at the assignment).');
    process.exit(1);
  }
  if (!asJson) {
    console.log('✓ audit-global-ownership: no global gained a writer (baseline holds).');
  }
  process.exit(0);
}

main();
