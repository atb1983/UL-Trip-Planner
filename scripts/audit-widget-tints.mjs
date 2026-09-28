#!/usr/bin/env node
/**
 * audit:widget-tints — every widget slot's tint is the CATALOGUE's, and the
 * catalogue's value has a CSS rule.
 *
 * The failure this exists to stop: `data-widget-tint` is what sets
 * `--widget-accent`, which paints the card's ::before line and its background
 * wash (_widgets.css). A slot that omits the attribute does not render
 * "unpainted" — it falls through to the token's FALLBACK, which is cyan. The
 * Active Trip canvas carried the attribute on ZERO of its 21 slots, so the
 * whole workspace read as one flat blue while the Dashboard looked correct
 * (user report). A missing declaration is therefore silent, not loud: it
 * paints something, just the wrong thing.
 *
 * Three ways this can be wrong, all checked:
 *   1. A slot with no tint attribute at all -> the default cyan.
 *   2. A slot whose attribute disagrees with fixtures/plugin-surfaces.json5,
 *      which is the declared owner. (The Dashboard had drifted on three.)
 *   3. A declared tint with no [data-widget-tint="…"] rule in _widgets.css —
 *      an equally silent miss, since the var() fallback would cover it.
 *
 * Exits 0 when every slot resolves, 1 otherwise. The catalogue is parsed for
 * slot/tint pairs rather than evaluated, so this stays a cheap static check.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

// The slot-bearing view sources. Anything that emits <div id="slot-…"> with a
// data-widget-tint is in scope; a new one must be added here to be checked.
const SLOT_SOURCES = [
  'src/views/DashboardView.mjs',
  'src/views/ActiveTripView.mjs',
];

const CATALOGUE = 'fixtures/plugin-surfaces.json5';
const TINT_CSS = 'src/styles/styles/_widgets.css';

const errors = [];

// ── The declared tints (the owner) ───────────────────────────────────────
const catalogueSrc = read(CATALOGUE);
const declared = new Map();
for (const m of catalogueSrc.matchAll(/slot:\s*'([^']+)'[^}]*?tint:\s*'([^']+)'/g)) {
  declared.set(m[1], m[2]);
}

// ── The tints CSS can actually paint ────────────────────────────────────
const cssTints = new Set();
for (const m of read(TINT_CSS).matchAll(/data-widget-tint="([a-z-]+)"/g)) {
  cssTints.add(m[1]);
}

let slotCount = 0;
const perSource = new Map();
for (const src of SLOT_SOURCES) {
  // Seed the counter BEFORE the scan: a source whose slots all stop matching
  // must still appear in the map with 0, or the per-source floor below simply
  // never looks at it and the sweep passes for the wrong reason.
  perSource.set(src, 0);
  let body;
  try { body = read(src); } catch (_) {
    errors.push(`${src}: cannot be read`);
    perSource.set(src, 0);
    continue;
  }
  for (const m of body.matchAll(/<div id="(slot-[a-z-]+)"[^>]*>/g)) {
    const id = m[1];
    const tag = m[0];
    slotCount++;
    perSource.set(src, (perSource.get(src) || 0) + 1);
    const tint = /data-widget-tint="([a-z-]+)"/.exec(tag);
    if (!tint) {
      errors.push(`${src}: slot "${id}" has NO data-widget-tint \u2014 it renders the CSS default (cyan)`);
      continue;
    }
    const applied = tint[1];
    const want = declared.get(id);
    if (!want) {
      errors.push(`${src}: slot "${id}" tint "${applied}" has no declaration in ${CATALOGUE}`);
    } else if (want !== applied) {
      errors.push(`${src}: slot "${id}" applies "${applied}" but ${CATALOGUE} declares "${want}"`);
    }
    if (!cssTints.has(applied)) {
      errors.push(`${src}: slot "${id}" tint "${applied}" has no [data-widget-tint] rule in ${TINT_CSS}`);
    }
  }
}

// Anti-no-op floor, PER SOURCE. A global `slotCount === 0` check is too weak:
// a scan that silently stopped matching ONE surface still reports the OTHER
// surface's slots and passes. A detector that has stopped detecting is
// indistinguishable from a clean tree, so each source must contribute at
// least one slot or the sweep itself is broken.
for (const [src, n] of perSource) {
  if (n === 0) errors.push(`${src}: no widget slots found \u2014 the scan for this surface is broken`);
}
if (slotCount === 0) {
  errors.push(`no widget slots found in ${SLOT_SOURCES.join(', ')} \u2014 the scan itself is broken`);
}

if (errors.length) {
  console.error(`\u2717 audit:widget-tints \u2014 ${errors.length} problem(s):\n`);
  for (const e of errors) console.error('  \u00b7 ' + e);
  console.error('');
  process.exit(1);
}
console.log(`\u2713 audit:widget-tints \u2014 ${slotCount} slots, all tinted from the catalogue and backed by a CSS rule`);
