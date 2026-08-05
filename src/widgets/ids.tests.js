'use strict';

/**
 * src/widgets/ids.tests.js
 * ─────────────────────────────────────────────────────────────────────
 * PR-R3.1 — storage-migration tests for the canonical widget
 * persistence adapter (window.WidgetPersistence / window.WidgetIds from
 * src/widgets/ids.mjs).
 *
 * The adapter is an HTML-wrapped <script> block, so it is executed in a
 * VM sandbox following the same pattern as retired-dashboard-widgets.tests.js.
 *
 * Covered contracts:
 *   - Default seeding from the catalogue (hideDefault respected).
 *   - Malformed / non-object persisted state falls back to clean defaults.
 *   - Legacy w-* and unknown keys are dropped; canonical overrides survive.
 *   - save() persists only canonical IDs with boolean coercion.
 *   - load() → save() → load() round-trip preserves values.
 *   - toggle() flips canonical IDs and is a no-op for unknown IDs.
 *   - The version marker is written on load.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = (relativePath) => fs.readFileSync(path.join(ROOT, relativePath), 'utf8');

const source = read('src/widgets/ids.mjs');
const executable = source
  .replace(/^<!--[\s\S]*?-->/, '')
  .replace(/<script>|<\/script>/g, '');

function assert(cond, label) {
  if (!cond) throw new Error('ids.tests.js: ' + label);
}

/** In-memory localStorage backed by a plain object (seeded from `seed`). */
function makeStore(seed) {
  const store = Object.create(null);
  if (seed) {
    for (const k of Object.keys(seed)) store[k] = String(seed[k]);
  }
  return {
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
  };
}

/** Execute ids.mjs in a VM sandbox; returns { window, localStorage }. */
function makeSandbox(store, catalogue) {
  const win = { __WIDGETS_CATALOGUE: catalogue || [] };
  const sandbox = { window: win, localStorage: store, console };
  vm.createContext(sandbox);
  vm.runInContext(executable, sandbox);
  return win;
}

// ── 1. Default seeding from the catalogue ─────────────────────────
{
  const catalogue = [
    { id: 'slot-forecast', hideDefault: true },
    { id: 'slot-saved-routes', hideDefault: false },
    { id: 'slot-stats' }, // no hideDefault → visible by default
  ];
  const win = makeSandbox(makeStore(), catalogue);
  const vis = win.WidgetPersistence.load();

  assert(vis['slot-forecast'] === false, 'hideDefault:true seeds hidden');
  assert(vis['slot-saved-routes'] === true, 'hideDefault:false seeds visible');
  assert(vis['slot-stats'] === true, 'missing hideDefault seeds visible');
  for (const id of win.WidgetIds.CANONICAL_IDS) {
    assert(typeof vis[id] === 'boolean', 'every canonical ID has a boolean default: ' + id);
  }
  assert(win.WidgetPersistence.key === 'td_widget_visibility', 'adapter exposes the canonical storage key');
}

// ── 2. Malformed / non-object persisted state → clean defaults ────
{
  for (const malformed of ['{not json', 'null', '"hello"', '42', '[]']) {
    const store = makeStore({ td_widget_visibility: malformed });
    const win = makeSandbox(store, [{ id: 'slot-forecast', hideDefault: true }]);
    const vis = win.WidgetPersistence.load();
    assert(vis['slot-forecast'] === false, 'malformed state (' + malformed + ') falls back to defaults');
    assert(
      Object.keys(vis).every((k) => k.indexOf('slot-') === 0),
      'malformed state (' + malformed + ') yields only canonical keys'
    );
  }
}

// ── 3. Legacy w-* and unknown keys are dropped; canonical survives ──
{
  const store = makeStore({
    td_widget_visibility: JSON.stringify({
      'w-forecast': true,     // legacy widget ID
      'legacy-unknown': true, // unknown key
      'slot-forecast': true,  // canonical override
      'slot-stats': false,    // canonical explicit false
    }),
  });
  const win = makeSandbox(store, [{ id: 'slot-forecast', hideDefault: true }]);
  const vis = win.WidgetPersistence.load();

  assert(vis['w-forecast'] === undefined, 'legacy w-* key is dropped');
  assert(vis['legacy-unknown'] === undefined, 'unknown key is dropped');
  assert(vis['slot-forecast'] === true, 'canonical override is preserved');
  assert(vis['slot-stats'] === false, 'canonical explicit false is preserved');
}

// ── 4. save() persists only canonical IDs with boolean coercion ───
{
  const store = makeStore();
  const win = makeSandbox(store, []);
  win.WidgetPersistence.save({
    'slot-forecast': 'yes', // truthy → true
    'slot-stats': 0,        // falsy → false
    'w-forecast': true,     // legacy key must not be persisted
    junk: false,            // unknown key must not be persisted
  });
  const saved = JSON.parse(store.getItem('td_widget_visibility'));

  assert(saved['slot-forecast'] === true, 'truthy value coerced to true');
  assert(saved['slot-stats'] === false, 'falsy value coerced to false');
  assert(saved['w-forecast'] === undefined, 'legacy key not persisted');
  assert(saved['junk'] === undefined, 'unknown key not persisted');
}

// ── 5. load() → save() → load() round-trip ────────────────────────
{
  const store = makeStore();
  const win = makeSandbox(store, []);
  const vis = win.WidgetPersistence.load();
  vis['slot-forecast'] = false;
  vis['slot-stats'] = true;
  win.WidgetPersistence.save(vis);

  const reloaded = win.WidgetPersistence.load();
  assert(reloaded['slot-forecast'] === false, 'round-trip preserves explicit false');
  assert(reloaded['slot-stats'] === true, 'round-trip preserves explicit true');
}

// ── 6. toggle() flips canonical IDs; unknown IDs are no-ops ───────
{
  const store = makeStore();
  const win = makeSandbox(store, [{ id: 'slot-forecast', hideDefault: true }]);

  assert(win.WidgetPersistence.get('slot-forecast') === false, 'default false before toggle');
  win.WidgetPersistence.toggle('slot-forecast');
  assert(win.WidgetPersistence.get('slot-forecast') === true, 'toggle flips to true');
  win.WidgetPersistence.toggle('slot-forecast');
  assert(win.WidgetPersistence.get('slot-forecast') === false, 'toggle flips back to false');

  win.WidgetPersistence.toggle('w-notreal');
  const saved = JSON.parse(store.getItem('td_widget_visibility'));
  assert(saved['w-notreal'] === undefined, 'toggle of unknown ID is a no-op');
}

// ── 7. Version marker is written on load ──────────────────────────
{
  const store = makeStore();
  const win = makeSandbox(store, []);
  win.WidgetPersistence.load();
  assert(
    store.getItem('td_widget_visibility_version') === String(win.WidgetIds.CURRENT_VERSION),
    'version marker written on load'
  );
}

console.log('ids.tests.js: canonical WidgetPersistence adapter contracts passed');
