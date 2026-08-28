/**
 * src/shell/chrome/CommandPalette.tests.js — unit tests for the global search
 * command palette (PR-TF.25).
 *
 * Covers:
 *   1. globalInitCommandPalette — idempotent + adds a document keydown listener.
 *   2. _refineItems — filters actions/panels by query; empty query returns all.
 *   3. i18n — resolves through window.globalT (EN fallback + Spanish).
 *   4. _esc — user-controlled strings are escaped at the output boundary.
 *   5. module export shape.
 *
 * Loading mirrors an IIFE-inline shell module through a vm sandbox with a
 * minimal document stub (the palette is inlined into the shell module block,
 * so `globalInitCommandPalette`/`globalOpenCommandPalette` are module-scope
 * functions exposed via module.exports for tests).
 *
 * Run: node src/shell/chrome/CommandPalette.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadPalette(overrides) {
  overrides = overrides || {};
  const src = fs.readFileSync(path.join(__dirname, 'CommandPalette.mjs'), 'utf8');
  const keydownListeners = [];
  const documentStub = {
    addEventListener: (type, fn) => { if (type === 'keydown') keydownListeners.push(fn); },
    createElement: () => ({ setAttribute() {}, querySelector: () => null, addEventListener: () => {}, appendChild: () => {}, parentNode: null, style: {} }),
    body: { appendChild: () => {} },
  };
  const sb = {
    console,
    document: documentStub,
    window: { globalT: overrides.globalT || (() => null) },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    globalT: overrides.globalT || (() => null),
    journalRepo: undefined,
    module: { exports: {} },
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return { mod: sb.module.exports, keydownListeners, window: sb.window };
}

const { mod, keydownListeners } = loadPalette({ globalT: (k) => {
  const en = { 'shell.cmd.title': 'Command palette', 'shell.cmd.placeholder': 'Search trips…', 'shell.cmd.panel.map': 'Map & Route' };
  return en[k] || null;
} });

function loadES() {
  return loadPalette({ globalT: (k) => {
    const es = { 'shell.cmd.title': 'Paleta de comandos', 'shell.cmd.panel.gear': 'Equipaje' };
    return es[k] || null;
  } }).mod;
}

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } });
}
function assert(t, cond, msg) { t(cond, msg); }

// ── init wiring ───────────────────────────────────────────────────
group('globalInitCommandPalette: idempotent + wires keydown', (t) => {
  // loadPalette already self-invokes init once → 1 listener.
  assert(t, keydownListeners.length === 1, 'module load wires exactly one document keydown listener');
  // Calling init again is idempotent (guarded by _cmdWired).
  mod.globalInitCommandPalette();
  assert(t, keydownListeners.length === 1, 're-init adds no duplicate listener');
});

// ── _refineItems ──────────────────────────────────────────────────
group('_refineItems: filters + empty query returns all', (t) => {
  mod._refineItems('');
  const all = mod._paletteItems();
  assert(t, all.length > 0, 'empty query returns the full list');
  const hasActions = all.some((it) => it.kind === 'action');
  const hasPanels = all.some((it) => it.kind === 'panel');
  assert(t, hasActions && hasPanels, 'list mixes actions + panels (+ trips when present)');

  mod._refineItems('gear');
  const filtered = mod._paletteItems();
  assert(t, filtered.length > 0 && filtered.every((it) => it.label.toLowerCase().indexOf('gear') !== -1),
    'query filters to matching labels');

  mod._refineItems('zzzznomatch');
  assert(t, mod._paletteItems().length === 0, 'no-match query yields empty list');
});

// ── i18n ──────────────────────────────────────────────────────────
group('i18n: globalT bridge (EN + ES)', (t) => {
  // EN resolved through the stubbed globalT dictionary.
  mod._refineItems('map');
  const mapItems = mod._paletteItems().filter((it) => it.id === 'map');
  assert(t, mapItems.length === 1 && mapItems[0].label === 'Map & Route', 'panel label resolves via globalT (EN)');

  // ES instance: resolve a Spanish panel label through its own globalT stub.
  const esMod = loadES();
  esMod._refineItems('');
  const esGearItems = esMod._paletteItems().filter((it) => it.label === 'Equipaje');
  assert(t, esGearItems.length >= 1, 'ES label resolves via globalT (Equipaje)');
});

// ── _esc ──────────────────────────────────────────────────────────
group('_esc: escapes user-controlled strings', (t) => {
  assert(t, mod._esc('<script>alert(1)</script>').indexOf('<script>') === -1, 'script tag escaped');
  assert(t, /&lt;script&gt;/.test(mod._esc('<script>')), 'output contains escaped form');
  assert(t, mod._esc(`He said "hi" & left`) === 'He said &quot;hi&quot; &amp; left', 'quotes + ampersand escaped');
  assert(t, mod._esc(null) === '', 'null → empty');
  assert(t, mod._esc(undefined) === '', 'undefined → empty');
});

// ── module export shape ───────────────────────────────────────────
group('module export shape', (t) => {
  assert(t, typeof mod.globalInitCommandPalette === 'function', 'exposes globalInitCommandPalette');
  assert(t, typeof mod.globalOpenCommandPalette === 'function', 'exposes globalOpenCommandPalette');
  assert(t, typeof mod._refineItems === 'function', 'exposes _refineItems');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);