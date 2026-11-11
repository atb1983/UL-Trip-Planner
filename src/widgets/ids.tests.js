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
  // Dashboard canonical IDs get boolean defaults; Active Trip slots
  // (slot-*-at) are exempt — an absent AT key means "follow the AT step
  // layout" and stays undefined until the user explicitly pins it.
  for (const id of win.WidgetIds.CANONICAL_IDS) {
    const isAt = id.indexOf('-at') !== -1;
    if (isAt) {
      assert(vis[id] === undefined, 'AT slot stays template-default (undefined) until pinned: ' + id);
    } else {
      assert(typeof vis[id] === 'boolean', 'every dashboard canonical ID has a boolean default: ' + id);
    }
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

// ── 3b. v1 → v2 migration: slot-trip-prep-at remaps to slot-trip-dialer-at ──
{
  // Explicit toggle under the legacy key carries over to the renamed slot.
  {
    const store = makeStore({
      td_widget_visibility: JSON.stringify({ 'slot-trip-prep-at': false }),
    });
    const win = makeSandbox(store, []);
    const vis = win.WidgetPersistence.load();
    assert(vis['slot-trip-dialer-at'] === false, 'v1→v2: legacy hidden toggle remapped to trip-dialer-at');
    assert(vis['slot-trip-prep-at'] === undefined, 'v1→v2: legacy slot-trip-prep-at key dropped');
    const saved = JSON.parse(store.getItem('td_widget_visibility'));
    assert(saved['slot-trip-dialer-at'] === false, 'v1→v2: remapped value persisted under new key');
    assert(saved['slot-trip-prep-at'] === undefined, 'v1→v2: legacy key not re-persisted');
  }

  // Truthy legacy toggle survives the remap too.
  {
    const store = makeStore({
      td_widget_visibility: JSON.stringify({ 'slot-trip-prep-at': true }),
    });
    const win = makeSandbox(store, []);
    const vis = win.WidgetPersistence.load();
    assert(vis['slot-trip-dialer-at'] === true, 'v1→v2: legacy shown toggle remapped to true');
  }

  // New key already present wins; legacy key is dropped without clobbering.
  {
    const store = makeStore({
      td_widget_visibility: JSON.stringify({ 'slot-trip-prep-at': true, 'slot-trip-dialer-at': false }),
    });
    const win = makeSandbox(store, []);
    const vis = win.WidgetPersistence.load();
    assert(vis['slot-trip-dialer-at'] === false, 'v1→v2: explicit new key not clobbered by legacy');
  }
}

// ── 3c. v3 → v4 migration: slot-journal-at remaps to slot-summary-at ─────
// The finished trip's Trip Summary card left the journal plugin and became a
// CORE system widget, so its slot was renamed. The persisted toggle is the
// user's answer about the CARD: dropping it would restore the default and
// silently re-show a card they had hidden (and re-hiding it would be a no-op
// on a key nothing reads any more).
{
  {
    const store = makeStore({
      td_widget_visibility: JSON.stringify({ 'slot-journal-at': false }),
    });
    const win = makeSandbox(store, []);
    const vis = win.WidgetPersistence.load();
    assert(vis['slot-summary-at'] === false, 'v3→v4: legacy hidden toggle remapped to slot-summary-at');
    assert(vis['slot-journal-at'] === undefined, 'v3→v4: the legacy key is dropped');
    const saved = JSON.parse(store.getItem('td_widget_visibility'));
    assert(saved['slot-summary-at'] === false, 'v3→v4: the remapped value is persisted once');
    assert(saved['slot-journal-at'] === undefined, 'v3→v4: the legacy key is not re-persisted');
  }

  // A newer answer under the new id always wins over the legacy key.
  {
    const store = makeStore({
      td_widget_visibility: JSON.stringify({ 'slot-journal-at': true, 'slot-summary-at': false }),
    });
    const win = makeSandbox(store, []);
    assert(win.WidgetPersistence.load()['slot-summary-at'] === false,
      'v3→v4: an explicit new key is not clobbered by the legacy one');
  }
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

// ── 4b. Active Trip slots: pin persistence, template-default when absent ──
{
  const catalogue = [
    { id: 'slot-pitch-at' },
    { id: 'slot-hydration', tripSlot: 'slot-hydration-at' },
    // The Insights card starts hidden; its AT slot is the one existing case
    // where the catalogue's hideDefault seeds a false into the loaded map.
    { id: 'slot-insights-at', tripSlot: 'slot-insights-at', hideDefault: true },
  ];

  // Explicitly pinned AT values survive load.
  {
    const store = makeStore({
      td_widget_visibility: JSON.stringify({ 'slot-pitch-at': false }),
    });
    const win = makeSandbox(store, catalogue);
    const vis = win.WidgetPersistence.load();
    assert(vis['slot-pitch-at'] === false, 'explicitly pinned AT false survives load');
    assert(vis['slot-insights-at'] === false, 'hideDefault AT slot (Insights) seeds hidden');
    // Unpinned AT slot stays template-default even when the catalogue
    // declares the widget (no silent force-show from catalogue presence).
    assert(vis['slot-hydration-at'] === undefined, 'unpinned AT slot stays undefined');
  }

  // save() persists canonical AT slots only when explicitly present in
  // the input — a dashboard-only toggle path must never leak AT force-shows.
  {
    const store = makeStore();
    const win = makeSandbox(store, catalogue);
    win.WidgetPersistence.save({ 'slot-pitch-at': true, 'slot-hydration': true });
    const saved = JSON.parse(store.getItem('td_widget_visibility'));
    assert(saved['slot-pitch-at'] === true, 'explicit AT true is persisted');
    assert(saved['slot-hydration'] === true, 'dashboard slot persisted alongside');
    assert(saved['slot-hydration-at'] === undefined, 'AT slot not in input is not force-persisted');
  }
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

// ── 8. Order: absent key → null; save → load round-trip ───────────
{
  const store = makeStore();
  const win = makeSandbox(store, []);
  assert(win.WidgetPersistence.loadOrder() === null, 'no custom order saved → loadOrder() is null');
  assert(win.WidgetPersistence.orderKey === 'td_widget_order', 'adapter exposes the canonical order key');
  assert(win.WidgetIds.ORDER_KEY === 'td_widget_order', 'WidgetIds exposes the order key');

  win.WidgetPersistence.saveOrder(['slot-stats', 'slot-forecast']);
  assert(
    store.getItem('td_widget_order') === '["slot-stats","slot-forecast"]',
    'saveOrder persists the flat slot list to td_widget_order'
  );
  const loaded = win.WidgetPersistence.loadOrder();
  assert(Array.isArray(loaded) && loaded[0] === 'slot-stats' && loaded[1] === 'slot-forecast',
    'loadOrder round-trips the persisted order');
}

// ── 9. Order: unknown IDs and duplicates are dropped; malformed → null ──
{
  const store = makeStore({
    td_widget_order: JSON.stringify([
      'slot-forecast', 'w-forecast', 'junk-slot', 'slot-forecast', 'slot-stats'
    ]),
  });
  const win = makeSandbox(store, []);
  const loaded = win.WidgetPersistence.loadOrder();
  assert(loaded.length === 2, 'unknown/legacy IDs and duplicates dropped (' + loaded.length + ' kept)');
  assert(loaded[0] === 'slot-forecast' && loaded[1] === 'slot-stats',
    'canonical order preserved in first-seen sequence');

  for (const malformed of ['{not json', '"hello"', '42', '{}']) {
    const badStore = makeStore({ td_widget_order: malformed });
    const badWin = makeSandbox(badStore, []);
    assert(badWin.WidgetPersistence.loadOrder() === null,
      'malformed order (' + malformed + ') → loadOrder() is null');
  }
}

// ── 10. saveOrder persists canonical IDs only (never raw input) ───
{
  const store = makeStore();
  const win = makeSandbox(store, []);
  win.WidgetPersistence.saveOrder(['slot-stats', 'not-a-slot', 'slot-forecast', 'slot-stats']);
  const saved = JSON.parse(store.getItem('td_widget_order'));
  assert(saved.length === 2, 'saveOrder drops unknown IDs + duplicates');
  assert(saved[0] === 'slot-stats' && saved[1] === 'slot-forecast', 'canonical order kept in sequence');
}

// ── 11. save / saveOrder trigger server preferences sync ─────────
{
  const store = makeStore();
  const syncCalls = [];
  const mockFetch = (url, opts) => {
    if (url === '/api/auth/preferences' && opts && opts.body) {
      syncCalls.push(JSON.parse(opts.body).preferences);
    }
    return Promise.resolve({ ok: true });
  };
  const win = { __WIDGETS_CATALOGUE: [] };
  const sandbox = { window: win, localStorage: store, fetch: mockFetch, console };
  vm.createContext(sandbox);
  vm.runInContext(executable, sandbox);

  win.WidgetPersistence.save({ 'slot-forecast': true });
  assert(syncCalls.length === 1 && syncCalls[0].td_widget_visibility['slot-forecast'] === true,
    'save triggers server sync for td_widget_visibility');

  win.WidgetPersistence.saveOrder(['slot-stats', 'slot-forecast']);
  assert(syncCalls.length === 2 && syncCalls[1].td_widget_order[0] === 'slot-stats',
    'saveOrder triggers server sync for td_widget_order');
}

// ── 12. Every dashboard grid slot is canonical (save/load round-trip) ──
// Regression (2026-09): slot-trip-dialer + slot-notes were real dashboard
// slots (catalogue + DW_ALL_SLOTS) but missing from CANONICAL_IDS — so
// WidgetPersistence dropped them on BOTH save and load, meaning the ⋯
// menu's Hide action and the Widgets-panel dash toggle silently no-op'd
// for those widgets (the arrange never saw the override).
{
  const store = makeStore();
  const win = makeSandbox(store, []);

  for (const slotId of ['slot-trip-dialer', 'slot-notes']) {
    assert(win.WidgetIds.isCanonicalId(slotId), slotId + ' is a canonical dashboard slot');
    win.WidgetPersistence.save({ [slotId]: false });
    const afterSave = JSON.parse(store.getItem('td_widget_visibility'));
    assert(afterSave[slotId] === false, slotId + ' survives the save round-trip');
    const vis = win.WidgetPersistence.load();
    assert(vis[slotId] === false, slotId + ' survives the load round-trip (arrange sees the hide)');
    win.WidgetPersistence.save({ [slotId]: true });
    assert(win.WidgetPersistence.load()[slotId] === true, slotId + ' can be re-shown');
  }
}

// ── 3c. v2 → v3: the retired `tips` plugin's switch becomes the widget's own ──
//
// The `tips` plugin was retired into `travelHelper` (user decision 2026-10-18),
// so `slot-tips` is now gated by `plugin_travelHelper`. A user who had switched
// the dashboard carousel OFF at the plugin level keeps it off — but the stale
// value must NOT be copied onto the surviving plugin's switch, because that
// plugin's other surface is the emergency advice sheet: a carousel preference
// must never delete the safety panel (the defect the 2026-10 fixture split was
// created to fix).
{
  // Hidden at the plugin level → the widget is hidden, and the orphan key goes.
  {
    const store = makeStore({ plugin_tips: 'false' });
    const win = makeSandbox(store, []);
    const vis = win.WidgetPersistence.load();
    assert(vis['slot-tips'] === false, 'v2→v3: a hidden tips plugin hides the carousel widget');
    assert(store.getItem('plugin_tips') === null, 'v2→v3: the orphan plugin_tips key is removed');
    assert(store.getItem('plugin_travelHelper') === null,
      'v2→v3: the value is NEVER written onto the surviving safety plugin\'s switch');
    const saved = JSON.parse(store.getItem('td_widget_visibility'));
    assert(saved['slot-tips'] === false, 'v2→v3: the hidden carousel persists (converged storage)');
  }

  // An explicit widget toggle is a newer, more specific answer — it wins.
  {
    const store = makeStore({
      plugin_tips: 'false',
      td_widget_visibility: JSON.stringify({ 'slot-tips': true }),
    });
    const win = makeSandbox(store, []);
    assert(win.WidgetPersistence.load()['slot-tips'] === true,
      'v2→v3: an explicit slot-tips toggle is not clobbered by the retired plugin switch');
    assert(store.getItem('plugin_tips') === null, 'v2→v3: the orphan key is still removed');
  }

  // Enabled at the plugin level (or absent) → nothing to carry over.
  // slot-tips is now hideDefault for new users, so absent state resolves hidden.
  {
    const store = makeStore({ plugin_tips: 'true' });
    const win = makeSandbox(store, [{ id: 'slot-tips', hideDefault: true }]);
    assert(win.WidgetPersistence.load()['slot-tips'] === false,
      'v2→v3: an enabled retired plugin key is cleaned up and default visibility applies (hidden by default)');
    assert(store.getItem('plugin_tips') === null, 'v2→v3: its key is cleaned up either way');
  }
  {
    const store = makeStore();
    const win = makeSandbox(store, [{ id: 'slot-tips', hideDefault: true }]);
    win.WidgetPersistence.load();
    assert(store.getItem('plugin_tips') === null, 'v2→v3: no stale key is created');
    assert(store.getItem('td_widget_visibility_version') === '4', 'the store version is 4');
  }
}

console.log('ids.tests.js: canonical WidgetPersistence adapter contracts passed');
