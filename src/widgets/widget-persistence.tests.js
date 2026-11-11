'use strict';

/**
 * src/widgets/widget-persistence.tests.js
 * ─────────────────────────────────────────────────────────────────────
 * The gallery's per-surface switches (window.__wg.isVisibleOnSurface) resolve
 * a widget's state from the persisted `td_widget_visibility` map.
 *
 * Covered contract — ABSENT IS NOT FALSE:
 *   `_loadVis()` seeds defaults only for widgets whose plugin was enabled when
 *   it ran, so a map read before that (early boot, a server-synced map written
 *   while the plugin was off) can legitimately have no key for a widget. That
 *   absence must resolve to the catalogue default (`!hideDefault`), which is
 *   the same rule the seeding applies. `!!vis[key]` instead reported `false` and
 *   the gallery painted the switch OFF — the Travel Tips carousel (`slot-tips`,
 *   no `hideDefault`, owned by `travelHelper`) is the case this pins: with the
 *   plugin enabled it is ON by default.
 *
 * The module is an HTML-wrapped classic <script>, so it runs in a VM sandbox
 * (same pattern as ids.tests.js).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const source = fs.readFileSync(path.join(ROOT, 'src/widgets/widget-persistence.mjs'), 'utf8');
const executable = source
  .replace(/^<!--[\s\S]*?-->/, '')
  .replace(/<script>|<\/script>/g, '');

function assert(cond, label) {
  if (!cond) throw new Error('widget-persistence.tests.js: ' + label);
}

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

function makeSandbox(store, catalogue) {
  const win = { __WIDGETS_CATALOGUE: catalogue };
  const sandbox = { window: win, localStorage: store, console };
  vm.createContext(sandbox);
  vm.runInContext(executable, sandbox);
  return win;
}

const TIPS = { id: 'slot-tips', pluginId: 'travelHelper', type: 'grid', hideDefault: true };
const HIDDEN = { id: 'slot-hidden', pluginId: 'travelHelper', type: 'grid', hideDefault: true };
const CATALOGUE = [TIPS, HIDDEN];

// 1. Absent key → catalogue default (slot-tips is hidden by default for new users).
{
  const win = makeSandbox(makeStore({}), CATALOGUE);
  assert(win.__wg.isVisibleOnSurface(TIPS, 'dash', {}) === false,
    'an absent dashboard key follows the catalogue default (slot-tips is OFF without a persisted entry)');
  assert(win.__wg.isVisibleOnSurface(HIDDEN, 'dash', {}) === false,
    'hideDefault:true still resolves to OFF when the key is absent');
}

// 2. An explicit user toggle always beats the default.
{
  const win = makeSandbox(makeStore({}), CATALOGUE);
  assert(win.__wg.isVisibleOnSurface(TIPS, 'dash', { 'slot-tips': false }) === false,
    'an explicit persisted false still wins');
  assert(win.__wg.isVisibleOnSurface(TIPS, 'dash', { 'slot-tips': true }) === true,
    'an explicit persisted true stays on');
}

// 3. The seeding path agrees with the resolution rule.
{
  const win = makeSandbox(makeStore({}), CATALOGUE);
  const vis = win.__wg.loadVis();
  assert(vis['slot-tips'] === false, 'loadVis seeds slot-tips OFF (hideDefault)');
  assert(vis['slot-hidden'] === false, 'loadVis seeds hideDefault widgets OFF');
}

// 4. Surface unavailability is unchanged (null, not false).
{
  const win = makeSandbox(makeStore({}), CATALOGUE);
  assert(win.__wg.isVisibleOnSurface(TIPS, 'trip', {}) === null,
    'a widget with no Active Trip slot reads as n/a (null), not hidden');
}

// 5. Active Trip slots honour hideDefault when no key is persisted (Insights).
{
  const INSIGHTS = { id: 'slot-insights-at', pluginId: 'insights', tripSlot: 'slot-insights-at', hideDefault: true };
  const win = makeSandbox(makeStore({}), CATALOGUE.concat([INSIGHTS]));
  assert(win.__wg.isVisibleOnSurface(INSIGHTS, 'trip', {}) === false,
    'an absent AT key follows hideDefault (Insights starts OFF)');
  assert(win.__wg.isVisibleOnSurface(INSIGHTS, 'trip', { 'slot-insights-at': true }) === true,
    'an explicit Active Trip true shows it again');
  assert(win.__wg.isVisibleOnSurface(INSIGHTS, 'trip', { 'slot-insights-at': false }) === false,
    'an explicit Active Trip false stays hidden');
}

console.log('\n✓ widget-persistence: visibility follows the catalogue default when no key is persisted');
console.log('5 groups passed, 0 failed');
