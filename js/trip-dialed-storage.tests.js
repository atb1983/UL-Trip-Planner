/**
 * Unit tests for `js/trip-dialed-storage.mjs` — versioned app-owned
 * localStorage namespace adapter (PR-R1.7).
 *
 * Loads the IIFE in a vm sandbox with a mocked localStorage to pin:
 *   1. namespaced get/set/remove/has round-trip under the versioned key
 *   2. legacy flat-key fallback (backward compatibility during migration)
 *   3. set(..., { migrate: true }) retires the legacy key
 *   4. resetOwned() wipes user-owned keys + the shared API cache +
 *      namespaced keys, but PRESERVES application preferences
 *   5. isUserOwnedKey() classification contract
 *
 * Run with:    node js/trip-dialed-storage.tests.js   (also wired into npm test)
 */

'use strict';

const path = require('path');
const fs = require('fs');
const vm = require('vm');

// ─────────────────────────────────────────────────────────────────────────
// SimpleTester — same no-deps pattern as app-cache.tests.js
// ─────────────────────────────────────────────────────────────────────────

class SimpleTester {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }

  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }

  assert(cond, msg) {
    if (cond) {
      this.passed++;
    } else {
      this.failed++;
      this.failures.push(msg);
      console.log(`  ✗ ${msg}`);
    }
  }

  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) {
      this.failures.forEach(f => console.log(`  - ${f}`));
      return false;
    }
    return true;
  }
}

// ─────────────────────────────────────────────────────────────────────────
// localStorage mock + sandbox loader
// ─────────────────────────────────────────────────────────────────────────

function makeMockLocalStorage() {
  const store = {};
  const api = {
    getItem: (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    get length() { return Object.keys(store).length; },
    key: (i) => Object.keys(store)[i] || null,
    clear: () => { Object.keys(store).forEach(k => delete store[k]); },
    _peek: (k) => store[k],
    _has: (k) => Object.prototype.hasOwnProperty.call(store, k),
    _allKeys: () => Object.keys(store),
    _reset: () => { Object.keys(store).forEach(k => delete store[k]); }
  };
  return api;
}

// Strip `//` comments before a manifest is read out of a source array.
//
// The extractor below is a plain /'…'/ match, and a comment inside either
// manifest is therefore part of the matched text. That is not hypothetical: an
// apostrophe in a comment ("the dialer's …") opens a quoted span that runs to
// the next apostrophe in the file, and the sentence between them is then
// reported as a key that exists in neither list. Both manifests are full of
// comments, so comments are the normal case, not the edge one.
function stripComments(body) {
  return body.replace(/\/\/[^\n]*/g, '');
}

function loadStorageInSandbox(localStorageMock) {
  const src = fs.readFileSync(path.join(__dirname, 'trip-dialed-storage.mjs'), 'utf8');
  const ctx = vm.createContext({
    window: { localStorage: localStorageMock },
    console: console
  });
  vm.runInContext(src, ctx);
  if (!ctx.window.TripDialedStorage) throw new Error('trip-dialed-storage.mjs IIFE did not set window.TripDialedStorage');
  return ctx.window.TripDialedStorage;
}

// ─────────────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────────────

async function runTests() {
  const tester = new SimpleTester();
  const PREFIX = 'tripdialed.storage.v1.';

  // 1. Namespaced round-trip
  await tester.group('TripDialedStorage — versioned namespace round-trip', (t) => {
    const ls = makeMockLocalStorage();
    const S = loadStorageInSandbox(ls);

    S.set('td_hist_sort', 'newest');
    t.assert(ls._has(PREFIX + 'td_hist_sort') === true, 'writes under the versioned namespace key');
    t.assert(ls._has('td_hist_sort') === false, 'does NOT write the legacy flat key');
    t.assert(ls._peek(PREFIX + 'td_hist_sort') === '"newest"', 'value JSON-serialized');

    t.assert(S.get('td_hist_sort') === 'newest', 'get returns the stored value');

    // Object values round-trip
    S.set('pref_object', { a: 1, b: 'x' });
    const obj = S.get('pref_object');
    t.assert(obj && obj.a === 1 && obj.b === 'x', 'object values JSON round-trip');

    // has()
    t.assert(S.has('td_hist_sort') === true, 'has returns true for stored key');
    t.assert(S.has('never_stored') === false, 'has returns false for absent key');

    // remove() clears both namespaced + legacy
    S.remove('td_hist_sort');
    t.assert(S.get('td_hist_sort') === undefined, 'get returns undefined after remove');
  });

  // 2. Legacy flat-key fallback (incremental migration backward compat)
  await tester.group('TripDialedStorage — legacy flat-key fallback', (t) => {
    const ls = makeMockLocalStorage();
    const S = loadStorageInSandbox(ls);

    // Legacy data written by the pre-namespace app
    ls.setItem('cel_view_mode', 'cards');
    ls.setItem('td_hist_group', JSON.stringify('year'));

    // New readers still see the old data through the adapter
    t.assert(S.get('cel_view_mode') === 'cards', 'raw legacy string falls back correctly');
    t.assert(S.get('td_hist_group') === 'year', 'JSON legacy value falls back correctly');
    t.assert(S.has('cel_view_mode') === true, 'has() sees the legacy key');
    t.assert(S.get('missing') === undefined, 'absent keys return undefined');
    t.assert(S.get('missing', 'fb') === 'fb', 'fallback value used for absent key');
  });

  // 3. migrate-on-write retires the legacy key
  await tester.group('TripDialedStorage — set({ migrate: true }) retires legacy key', (t) => {
    const ls = makeMockLocalStorage();
    const S = loadStorageInSandbox(ls);

    ls.setItem('cel_range_days', '30');
    // Legacy values are JSON-decoded when parseable ('30' → 30), matching
    // the namespaced contract; consumers use parseInt() either way.
    t.assert(S.get('cel_range_days') === 30, 'legacy value readable before migration (JSON-decoded)');

    S.set('cel_range_days', '60', { migrate: true });
    t.assert(ls._has(PREFIX + 'cel_range_days') === true, 'namespaced key written');
    t.assert(ls._has('cel_range_days') === false, 'legacy flat key removed after migrate');
    t.assert(S.get('cel_range_days') === '60', 'new value read from namespace');
  });

  // 4. resetOwned() — wipes user-owned, keeps app preferences
  await tester.group('TripDialedStorage — resetOwned classification contract', (t) => {
    const ls = makeMockLocalStorage();
    const S = loadStorageInSandbox(ls);

    // user-owned flat keys + prefixes + shared cache + namespaced key
    ls.setItem('td_gear_closet', JSON.stringify([{ name: 'pack' }]));
    ls.setItem('td_favourite_places', JSON.stringify([{ id: 1 }]));
    // Outstanding-change records for deletes/edits that have not landed yet:
    // their handlers run against whoever is signed in when they flush, so a
    // leftover entry is the previous account's intent replayed on the next
    // account's rows.
    ls.setItem('td_fav_pending_sync', JSON.stringify([{ type: 'delete', data: 'fav-1' }]));
    ls.setItem('offline_mutations_v1', JSON.stringify([{ id: 'mut_1', type: 'gear_item_delete', payload: { name: 'Tent' } }]));
    ls.setItem('td_discovery_dismissed', JSON.stringify({ '40.010,-3.010': 1750000000000 }));
    ls.setItem('journal-section-2026-08-02', JSON.stringify('note'));
    ls.setItem('insp_cache_favorites', JSON.stringify([]));
    ls.setItem('__app_cache', JSON.stringify({ x: 1 }));
    // trip-history keys must be wiped at account boundaries (fresh-signup
    // km leak regression — a new account inherited the previous account's
    // mission_history_logs / legacy trip arrays)
    ls.setItem('mission_history_logs', JSON.stringify([{ title: 'old trip', distance: 141 }]));
    ls.setItem('trip_dialed_pastLogs_cache', JSON.stringify([{ title: 'old trip', distance: 141 }]));
    ls.setItem('td_trips', JSON.stringify([{ distance: 141 }]));
    ls.setItem('td_trip_logs', JSON.stringify([{ distance: 141 }]));
    ls.setItem('td_past_trips', JSON.stringify([{ distance: 141 }]));
    // Local-only widget collapse/expand layout (user request 2026-08):
    // never server-synced, so wiped at account boundaries — a fresh
    // signup must not inherit the previous account's expanded widgets.
    ls.setItem('td_widget_state', JSON.stringify({ Support: 'expanded', Tips: 'mini' }));
    ls.setItem('td_dw_section_collapse', JSON.stringify({ focus: false, secondary: false }));
    ls.setItem('td_at_ov_section_collapse', JSON.stringify({ focus: false, secondary: false }));
    ls.setItem('td_at_side_gear_collapse', JSON.stringify({ category: false }));
    ls.setItem('td_at_side_collapsed', 'false');
    // Widget gallery view/sort/collapse + custom activity pack + dashboard
    // widget visibility/order: user-oriented prefs that must NOT cross
    // accounts (a fresh signup sees none of the prior session).
    ls.setItem('td_widget_view', 'grid');
    ls.setItem('td_widget_collapsed', JSON.stringify({ weather: true }));
    ls.setItem('td_widget_visibility', JSON.stringify({ weather: true }));
    ls.setItem('td_widget_order', JSON.stringify(['slot-weather']));
    ls.setItem('customActivityName', 'Trail Run');
    ls.setItem('customIntensity', 'mod');
    ls.setItem('activity_Hiking', 'false');
    S.set('td_hist_sort', 'newest');

    // application preferences that MUST survive
    ls.setItem('td_locale', 'es');
    ls.setItem('pref_unit', 'oz');
    ls.setItem('pref_color_tint', 'midnight');
    ls.setItem('plugin_weather', 'true');
    ls.setItem('sidebar_hide_gear', 'false');
    ls.setItem('some_user_pref', 'value'); // unknown flat key = preference by default

    const removed = S.resetOwned();

    t.assert(ls._has('td_gear_closet') === false, 'gear closet wiped');
    t.assert(ls._has('td_favourite_places') === false, 'favourites wiped');
    t.assert(ls._has('td_fav_pending_sync') === false, 'favourites pending queue wiped (cross-account replay)');
    t.assert(ls._has('offline_mutations_v1') === false, 'gear/trip offline queue wiped (cross-account replay)');
    t.assert(ls._has('td_discovery_dismissed') === false, 'discovery dismissal record wiped (cross-account leak)');
    t.assert(ls._has('journal-section-2026-08-02') === false, 'journal-section-* wiped');
    t.assert(ls._has('insp_cache_favorites') === false, 'insp_cache_* wiped');
    t.assert(ls._has('__app_cache') === false, 'shared API cache wiped');
    t.assert(ls._has('mission_history_logs') === false, 'mission_history_logs wiped (fresh-account km leak)');
    t.assert(ls._has('trip_dialed_pastLogs_cache') === false, 'trip_dialed_pastLogs_cache wiped');
    t.assert(ls._has('td_trips') === false, 'legacy td_trips wiped');
    t.assert(ls._has('td_trip_logs') === false, 'legacy td_trip_logs wiped');
    t.assert(ls._has('td_past_trips') === false, 'legacy td_past_trips wiped');
    t.assert(ls._has('td_widget_state') === false, 'per-widget expand/collapse state wiped (cross-user leak)');
    t.assert(ls._has('td_dw_section_collapse') === false, 'dashboard section collapse wiped (cross-user leak)');
    t.assert(ls._has('td_at_ov_section_collapse') === false, 'AT section collapse wiped (cross-user leak)');
    t.assert(ls._has('td_at_side_gear_collapse') === false, 'AT side-card collapse wiped (cross-user leak)');
    t.assert(ls._has('td_at_side_collapsed') === false, 'AT right-sidebar collapse wiped (the collapsed default is per reader)');
    t.assert(ls._has('td_widget_view') === false, 'widget gallery view wiped (cross-user leak)');
    t.assert(ls._has('td_widget_collapsed') === false, 'widget gallery collapse wiped (cross-user leak)');
    t.assert(ls._has('td_widget_visibility') === false, 'dashboard widget visibility wiped (cross-user leak)');
    t.assert(ls._has('td_widget_order') === false, 'dashboard widget order wiped (cross-user leak)');
    t.assert(ls._has('customActivityName') === false, 'custom activity name wiped (cross-user leak)');
    t.assert(ls._has('customIntensity') === false, 'custom activity intensity wiped (cross-user leak)');
    t.assert(ls._has('activity_Hiking') === false, 'per-activity toggle wiped (cross-user leak)');
    t.assert(ls._has(PREFIX + 'td_hist_sort') === false, 'namespaced keys wiped');

    t.assert(ls._has('td_locale') === true, 'locale preserved');
    t.assert(ls._has('pref_unit') === true, 'units preference preserved');
    t.assert(ls._has('pref_color_tint') === true, 'theme preference preserved');
    t.assert(ls._has('plugin_weather') === true, 'plugin toggle preserved');
    t.assert(ls._has('sidebar_hide_gear') === true, 'sidebar preference preserved');
    t.assert(ls._has('some_user_pref') === true, 'unknown flat key preserved (no wipe-all)');

    t.assert(removed.indexOf('td_gear_closet') !== -1, 'resetOwned reports removed keys');
  });

  // 5. isUserOwnedKey() classification
  await tester.group('TripDialedStorage — isUserOwnedKey classification', (t) => {
    const S = loadStorageInSandbox(makeMockLocalStorage());
    const owned = ['td_gear_closet', '__app_cache', 'mission_deployed_at', 'journal_draft',
      'insp_cache_favorites', 'notif_trip_42', 'td_home_location',
      'mission_history_logs', 'trip_dialed_pastLogs_cache', 'td_trips', 'td_trip_logs', 'td_past_trips',
      'customActivityName', 'customIntensity', 'activity_Hiking',
      'td_widget_visibility', 'td_widget_order', 'td_widget_view', 'td_widget_collapsed'];
    const prefs = ['td_locale', 'pref_unit', 'plugin_map', 'cel_view_mode',
      'dismissed_api_warning_weather', 'agm_search'];
    owned.forEach(k => t.assert(S.isUserOwnedKey(k) === true, `classifies ${k} as user-owned`));
    prefs.forEach(k => t.assert(S.isUserOwnedKey(k) === false, `classifies ${k} as preference`));
  });

  // 6. VERSION bump invalidates old namespace
  await tester.group('TripDialedStorage — version prefix contract', (t) => {
    const S = loadStorageInSandbox(makeMockLocalStorage());
    t.assert(S.VERSION === 1, 'current storage version is 1');
    t.assert(S.KEY_NAMESPACE === 'tripdialed.storage', 'namespace constant exposed');
  });

  // 7. Login.html's inline mirror must not drift from the canonical
  //    manifest (PR-R1.7: the standalone auth page can't load the shell
  //    module, so it keeps a documented copy of USER_OWNED_KEYS).
  await tester.group('TripDialedStorage — Login.html inline manifest stays in sync', (t) => {    const loginSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'auth', 'Login.html'), 'utf8');
    const match = loginSrc.match(/LOGIN_RESET_OWNED_KEYS = \[([\s\S]*?)\]/);
    t.assert(match !== null, 'Login.html still declares LOGIN_RESET_OWNED_KEYS');
    if (!match) return;
    const loginKeys = (stripComments(match[1]).match(/'([^']+)'/g) || []).map(s => s.slice(1, -1));

    const modSrc = fs.readFileSync(path.join(__dirname, 'trip-dialed-storage.mjs'), 'utf8');
    const modMatch = modSrc.match(/var USER_OWNED_KEYS = \[([\s\S]*?)\n  \];/);
    t.assert(modMatch !== null, 'canonical USER_OWNED_KEYS found');
    if (!modMatch) return;
    const canonicalKeys = (stripComments(modMatch[1]).match(/'([^']+)'/g) || []).map(s => s.slice(1, -1));
    // `__app_cache` is owned but defined via the APP_CACHE_KEY constant
    // (handled by isUserOwnedKey/resetOwned), not the array literal.
    canonicalKeys.push('__app_cache');

    const missing = loginKeys.filter(k => canonicalKeys.indexOf(k) === -1);
    t.assert(missing.length === 0,
      'every Login.html owned key exists in the canonical manifest' + (missing.length ? ' — missing: ' + missing.join(', ') : ''));

    const extra = canonicalKeys.filter(k => loginKeys.indexOf(k) === -1);
    t.assert(extra.length === 0,
      'every canonical owned key is mirrored in Login.html' + (extra.length ? ' — not mirrored: ' + extra.join(', ') : ''));
  });

  // 8. File-level parse guard
  await tester.group('TripDialedStorage — module parses cleanly', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'trip-dialed-storage.mjs'), 'utf8');
    let ok = true;
    let err = null;
    try { new Function(src); } catch (e) { ok = false; err = e.message; }
    t.assert(ok, 'trip-dialed-storage.mjs parses via new Function() — orphan-} regressions. Error: ' + (err || 'none'));
  });

  return tester.report();
}

runTests().then(ok => process.exit(ok ? 0 : 1));
