'use strict';

/**
 * scripts/audit-map-overlay-ownership.mjs
 * =======================================
 *
 * Blocking gate: the SHARED singleton map may only carry layers that are
 * declared in `js/components/map-leaflet/overlay-ownership.mjs`, each with an
 * owner and a reset policy.
 *
 * Why this exists. The inline map (#map-view-modal ⇄ #map-inline-container) is
 * ONE Leaflet instance the shell never rebuilds, so anything a surface leaves
 * attached is silently inherited by the next surface — which shipped two real
 * bugs: a route still drawn in the My Location preview, and a measurement /
 * locate marker / draw-mode click handler surviving into an unrelated surface.
 * A new `mi._someLayer = ...` with no teardown is invisible in review, so it is
 * checked mechanically instead.
 *
 * Checks
 *   1. MEMBERS      every `mi._x = ...` / `mapInstance._x = ...` assignment in
 *                   product source names a registered key.
 *   2. HOLDERS      every module-level holder in the map seam that is attached
 *                   to a map (`var _x = null` + `.addTo(`) is registered.
 *   3. TEARDOWN     the reset functions are key-driven (no second hand-written
 *                   key list), every registered clearer exists and the open
 *                   reset iterates the declared clearers + hooks, and every
 *                   registered map handler is detached by the teardown.
 *   4. OPENER       the map opener actually calls the open-time reset, so
 *                   declaring a policy is not enough without wiring it.
 *
 * Run: node scripts/audit-map-overlay-ownership.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHARED_MAP_LAYER_OWNERSHIP } from '../js/components/map-leaflet/overlay-ownership.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEAM_DIR = path.join(ROOT, 'js', 'components', 'map-leaflet');
const REGISTRY_FILE = 'overlay-ownership.mjs';
const SEAM_ENTRY = path.join(SEAM_DIR, 'overlays.mjs');
const OPENER_FILE = path.join(ROOT, 'src', 'components', 'MapView.html');

const SCAN_EXT = new Set(['.html', '.mjs', '.js']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'public', 'dist', 'mobile', 'desktop', 'doc', '.freebuff']);
const TEST_RE = /\.tests\.(js|mjs)$/;

/** The receivers that denote the SHARED singleton map in product source. */
const SHARED_RECEIVERS = /\b(?:mi|_mi|_mi2|_miRemount|mapInstance)\b/;
/** `X._member = ` where X is (or ends with) a shared-map receiver. */
const MEMBER_ASSIGN_RE = /(\b(?:mi|_mi|_mi2|_miRemount|mapInstance)\b)\s*\.\s*(_[A-Za-z0-9_]+)\s*=/g;
/** A module-level layer holder in the seam. */
const MODULE_HOLDER_RE = /\bvar\s+(_[A-Za-z0-9_]+)\s*=\s*null\s*;/g;

const VALID_KINDS = new Set(['layer', 'handler', 'hook', 'flag', 'api']);
const VALID_POLICIES = new Set(['route', 'open', 'preference', 'n/a']);

/** Strip comments so prose about a member never counts as a write. */
export function stripComments(source) {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n');
}

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), out);
    } else if (entry.isFile() && SCAN_EXT.has(path.extname(entry.name)) && !TEST_RE.test(entry.name)) {
      out.push(path.join(dir, entry.name));
    }
  }
}

/** Every shared-instance member written by `source`: [{ name, line }]. */
export function scanInstanceMembers(source) {
  const clean = stripComments(source);
  const found = [];
  const re = new RegExp(MEMBER_ASSIGN_RE.source, 'g');
  let m;
  while ((m = re.exec(clean)) !== null) {
    // A private per-panel map (`_mapInstance._pendingMarker`) never matches: the
    // receiver boundary requires a non-word char before the name, and '_' is one.
    const line = clean.slice(0, m.index).split('\n').length;
    found.push({ name: m[2], line });
  }
  return found;
}

/**
 * Module-level seam holders that are attached to a map — the shape that hid
 * the GPS-trail / sight-line leak (a module `var` holding a group that lives on
 * the shared instance, with no teardown reaching it).
 */
export function scanModuleHolders(source) {
  const clean = stripComments(source);
  const holders = [];
  const re = new RegExp(MODULE_HOLDER_RE.source, 'g');
  let m;
  while ((m = re.exec(clean)) !== null) {
    const name = m[1];
    // Same line as the `.addTo(` that puts it on a map.
    if (new RegExp('^[^\n]*\\b' + name + '\\b[^\n]*\\.addTo\\(', 'm').test(clean)) holders.push(name);
  }
  return holders;
}

/** Registry entries (as data) — the audit's contract with the seam. */
export function registryEntries() {
  return SHARED_MAP_LAYER_OWNERSHIP;
}

/** Registry well-formedness: unique keys, known kind/policy, complete rows. */
export function registryProblems(entries = registryEntries()) {
  const problems = [];
  const seen = new Set();
  for (const e of entries) {
    if (!e || !e.key) { problems.push('entry without a key'); continue; }
    if (seen.has(e.key)) problems.push(`duplicate key ${e.key}`);
    seen.add(e.key);
    if (!e.owner) problems.push(`${e.key}: missing owner`);
    if (!VALID_KINDS.has(e.kind)) problems.push(`${e.key}: unknown kind "${e.kind}"`);
    if (!VALID_POLICIES.has(e.reset)) problems.push(`${e.key}: unknown reset policy "${e.reset}"`);
    if (e.kind === 'handler' && !e.event) problems.push(`${e.key}: handler needs the event it is bound to`);
  }
  return problems;
}

function readIfExists(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

export function findViolations() {
  const entries = registryEntries();
  const problems = registryProblems(entries);
  const registered = new Set(entries.map((e) => e.key));
  const violations = [];
  for (const p of problems) violations.push({ rule: 'REGISTRY', detail: p });

  // ── 1. shared-instance member assignments ──────────────────────────────
  const files = [];
  for (const root of ['src', 'js']) walk(path.join(ROOT, root), files);
  for (const abs of files) {
    const rel = path.relative(ROOT, abs);
    const source = readIfExists(abs);
    if (source == null) continue;
    for (const member of scanInstanceMembers(source)) {
      if (!registered.has(member.name)) {
        violations.push({
          rule: 'MEMBER',
          file: rel,
          line: member.line,
          detail: `${member.name} is written on the shared map but is not in the ownership registry`,
        });
      }
    }
  }

  // ── 2. module-level seam holders attached to a map ─────────────────────
  let seamNames = [];
  try {
    seamNames = fs.readdirSync(SEAM_DIR).filter((f) => f.endsWith('.mjs') && !TEST_RE.test(f) && f !== REGISTRY_FILE);
  } catch { /* seam dir missing → the TEARDOWN check below reports it */ }
  for (const name of seamNames) {
    const rel = path.join('js', 'components', 'map-leaflet', name);
    const source = readIfExists(path.join(SEAM_DIR, name));
    if (source == null) continue;
    for (const holder of scanModuleHolders(source)) {
      if (!registered.has(holder)) {
        violations.push({
          rule: 'HOLDER',
          file: rel,
          detail: `${holder} is a map-attached module holder with no registry entry`,
        });
      }
    }
  }

  // ── 3. the teardown is key-driven, hide-free and complete ──────────────
  const seam = readIfExists(SEAM_ENTRY);
  if (seam == null) {
    violations.push({ rule: 'TEARDOWN', detail: 'overlays.mjs is missing' });
  } else {
    const clean = stripComments(seam);
    const bodyOf = (fnName) => {
      const start = clean.indexOf(`export function ${fnName}(`);
      if (start === -1) return null;
      // Function body ends at the first line that closes it at column 0.
      const end = clean.indexOf('\n}\n', start);
      return clean.slice(start, end === -1 ? clean.length : end);
    };
    const routeFn = bodyOf('clearRouteOverlays');
    const openFn = bodyOf('clearConsumerOverlays');
    if (routeFn == null) violations.push({ rule: 'TEARDOWN', detail: 'clearRouteOverlays is missing' });
    if (openFn == null) violations.push({ rule: 'TEARDOWN', detail: 'clearConsumerOverlays is missing' });

    // No hand-written key list may reappear in the teardown.
    if (routeFn && /'_mp|'_sr|'_mv/.test(routeFn)) {
      violations.push({
        rule: 'TEARDOWN',
        detail: 'clearRouteOverlays hard-codes member keys again — derive them from the registry',
      });
    }
    if (routeFn && !/layerKeysFor\('route'\)|ROUTE_OVERLAY_KEYS/.test(seam)) {
      violations.push({ rule: 'TEARDOWN', detail: 'clearRouteOverlays does not derive its keys from the registry' });
    }
    if (openFn) {
      if (!/clearersForReset\('open'\)|layerKeysFor\('open'\)/.test(openFn)) {
        violations.push({ rule: 'TEARDOWN', detail: 'clearConsumerOverlays does not iterate the registered clearers' });
      }
      if (!/keysForReset\('open',\s*'hook'\)/.test(openFn)) {
        violations.push({ rule: 'TEARDOWN', detail: 'clearConsumerOverlays does not invoke the registered reset hooks' });
      }
    }
    // Every declared clearer must exist in the seam (and is therefore reachable
    // through the clearersForReset('open') iteration above).
    for (const e of entries) {
      if (!e.clearer) continue;
      if (!new RegExp(`function ${e.clearer}\\(`).test(clean)) {
        violations.push({ rule: 'TEARDOWN', detail: `${e.key}: clearer ${e.clearer}() is not defined in overlays.mjs` });
      }
    }
    // Registered handlers must actually be detached by the teardown.
    const handlerEntries = entries.filter((e) => e.kind === 'handler');
    if (handlerEntries.length > 0 && !/handlersForReset\('route'\)/.test(clean)) {
      violations.push({
        rule: 'TEARDOWN',
        detail: `handlers (${handlerEntries.map((e) => e.key).join(', ')}) are registered but never detached`,
      });
    }
  }

  // ── 4. the opener wires the open-time reset ────────────────────────────
  const opener = readIfExists(OPENER_FILE);
  if (opener == null) {
    violations.push({ rule: 'OPENER', detail: 'src/components/MapView.html is missing' });
  } else if (!/window\.mapLeaflet\.clearConsumerOverlays\(mapInstance\)|clearConsumerOverlays\(mapInstance\)/.test(opener)) {
    violations.push({
      rule: 'OPENER',
      file: 'src/components/MapView.html',
      detail: 'the map opener never calls clearConsumerOverlays(mapInstance) — a fresh surface would inherit the previous one',
    });
  }

  return violations;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const violations = findViolations();
  if (violations.length > 0) {
    console.error('FAIL: shared-map overlay ownership violations:');
    for (const v of violations) {
      const where = v.file ? `${v.file}${v.line ? ':' + v.line : ''} — ` : '';
      console.error(`  [${v.rule}] ${where}${v.detail}`);
    }
    console.error('\nDeclare the member (owner + reset policy) in js/components/map-leaflet/overlay-ownership.mjs');
    console.error('and make sure the matching teardown removes it.');
    process.exitCode = 1;
  } else {
    const entries = registryEntries();
    const byPolicy = (p) => entries.filter((e) => e.reset === p).length;
    console.log(`OK: ${entries.length} shared-map members declared `
      + `(${byPolicy('route')} route · ${byPolicy('open')} open · ${byPolicy('preference')} preference · ${byPolicy('n/a')} n/a).`);
  }
}
