/**
 * userPreferencesStore.tests.js — P7.4 PR-N
 * ==========================================
 *
 * Tests for the pure userPreferencesStore. Uses a mock localStorage
 * (plain object) injected at construction time so tests never touch
 * real browser storage. Follows the SimpleTester pattern used by
 * DashboardView.tests.js + TripDesignerView.tests.js.
 *
 * Groups:
 *   1. Construction + defaults
 *   2. Unit (getUnit / setUnit)
 *   3. Locale (getLocale / setLocale)
 *   4. Activities (getEnabledActivities / setActivity / isActivityPluginEnabled)
 *   5. Notification prefs (getNotificationPrefs / setNotificationPref)
 *   6. Plugin state (getPluginState / setPluginState)
 *   7. Inspiration sources (getInspirationSource / setInspirationSource)
 *   8. User tier (isUserPro)
 *   9. API key validation (validateApiKey / validationMessage)
 *  10. History (isHistoryEnabled)
 *  11. Immutability (frozen API)
 *  12. Integration: missing storage fallback
 */

// ── SimpleTester (mirrors DashboardView.tests.js pattern) ──────────────
var SimpleTester = {
  _passed: 0,
  _failed: 0,
  _group: '',
  assert: function (cond, msg) {
    if (cond) {
      this._passed++;
    } else {
      this._failed++;
      console.error('  FAIL ' + (this._group ? '[' + this._group + '] ' : '') + (msg || 'assertion failed'));
    }
  },
  group: function (name) {
    this._group = name;
    if (!this.__silent) console.log('\n' + name);
  },
  summary: function () {
    console.log('\n─── ' + this._passed + ' passed / ' + this._failed + ' failed ───');
    if (typeof process !== 'undefined' && process.exit) {
      process.exit(this._failed > 0 ? 1 : 0);
    }
  }
};

var t = SimpleTester;

// ── Mock localStorage ──────────────────────────────────────────────────
function makeMockStorage() {
  var store = {};
  return {
    _store: store,
    getItem: function (key) { return store.hasOwnProperty(key) ? store[key] : null; },
    setItem: function (key, value) { store[key] = String(value); },
    removeItem: function (key) { delete store[key]; },
    _dump: function () { return Object.assign({}, store); }
  };
}

// ── Mock agmStorage ────────────────────────────────────────────────────
function makeMockAgmStorage(unit) {
  var _unit = unit || 'g';
  return {
    getWeightUnit: function () { return _unit; },
    setWeightUnit: function (u) { _unit = u; }
  };
}

// ── Test runner ────────────────────────────────────────────────────────
// Load the store (uses globalThis for Node.js + browser compatibility)
require('./userPreferencesStore.js');
var createStore = globalThis.createUserPreferencesStore;

if (!createStore || typeof createStore !== 'function') {
  console.error('FAIL: createUserPreferencesStore not loaded');
  if (typeof process !== 'undefined' && process.exit) process.exit(1);
}

// ══════════════════════════════════════════════════════════════════════
// Group 1: Construction + defaults
// ══════════════════════════════════════════════════════════════════════
t.group('1. Construction + defaults');
(function () {
  var ms = makeMockStorage();
  var store = createStore({ storage: ms });

  t.assert(typeof store === 'object', 'store is an object');
  t.assert(typeof store.getUnit === 'function', 'getUnit is a function');
  t.assert(typeof store.setUnit === 'function', 'setUnit is a function');
  t.assert(typeof store.getLocale === 'function', 'getLocale is a function');
  t.assert(typeof store.getNotificationPrefs === 'function', 'getNotificationPrefs is a function');
  t.assert(typeof store.validateApiKey === 'function', 'validateApiKey is a function');
  t.assert(typeof store.validationMessage === 'function', 'validationMessage is a function');
  t.assert(typeof store.isUserPro === 'function', 'isUserPro is a function');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 2: Unit
// ══════════════════════════════════════════════════════════════════════
t.group('2. Unit preferences');
(function () {
  var ms = makeMockStorage();
  var store = createStore({ storage: ms });

  // Default is 'g' when nothing is stored
  t.assert(store.getUnit() === 'g', 'default unit is g');

  // Set to oz
  store.setUnit('oz');
  t.assert(store.getUnit() === 'oz', 'setUnit oz persists');

  // Set back to g
  store.setUnit('g');
  t.assert(store.getUnit() === 'g', 'setUnit g persists');

  // agmStorage takes priority
  var agm = makeMockAgmStorage('oz');
  var store2 = createStore({ storage: ms, agmStorage: agm });
  t.assert(store2.getUnit() === 'oz', 'agmStorage oz wins over localStorage g');

  // agmStorage setUnit
  store2.setUnit('g');
  t.assert(agm.getWeightUnit() === 'g', 'setUnit propagates to agmStorage');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 3: Locale
// ══════════════════════════════════════════════════════════════════════
t.group('3. Locale');
(function () {
  var ms = makeMockStorage();
  var store = createStore({ storage: ms });

  t.assert(store.getLocale() === 'en', 'default locale is en');

  store.setLocale('es');
  t.assert(store.getLocale() === 'es', 'setLocale es persists');
  t.assert(ms.getItem('td_locale') === 'es', 'stored as es');

  store.setLocale('en');
  t.assert(store.getLocale() === 'en', 'setLocale en persists');

  // Invalid values fall back to en
  store.setLocale('fr');
  t.assert(store.getLocale() === 'en', 'invalid locale falls back to en');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 4: Activities
// ══════════════════════════════════════════════════════════════════════
t.group('4. Activities');
(function () {
  var ms = makeMockStorage();
  var store = createStore({ storage: ms, getUserTier: function () { return 'basic'; } });

  var catalog = [
    { label: 'Walk', icon: '\uD83D\uDEB6' },
    { label: 'Hike', icon: '\uD83E\uDD7E' },
    { label: 'Run', icon: '\uD83C\uDFC3' }
  ];

  // All enabled by default
  var enabled = store.getEnabledActivities(catalog);
  t.assert(enabled.length === 3, 'all 3 activities enabled by default');
  t.assert(enabled.indexOf('Walk') !== -1, 'Walk enabled');
  t.assert(enabled.indexOf('Hike') !== -1, 'Hike enabled');
  t.assert(enabled.indexOf('Run') !== -1, 'Run enabled');

  // Disable one
  store.setActivity('Hike', false);
  var enabled2 = store.getEnabledActivities(catalog);
  t.assert(enabled2.length === 2, '2 activities after disabling Hike');
  t.assert(enabled2.indexOf('Hike') === -1, 'Hike disabled');

  // Re-enable
  store.setActivity('Hike', true);
  t.assert(store.getEnabledActivities(catalog).length === 3, 'back to 3 after re-enabling');

  // Activities are core: available to every tier
  t.assert(store.isActivityPluginEnabled(), 'activities are available for basic users too');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 5: Notification prefs
// ══════════════════════════════════════════════════════════════════════
t.group('5. Notification prefs');
(function () {
  var ms = makeMockStorage();
  var store = createStore({ storage: ms });

  var prefs = store.getNotificationPrefs();
  t.assert(prefs.notificationsEnabled === true, 'notificationsEnabled defaults true');
  t.assert(prefs.celestialNearby === true, 'celestialNearby defaults true');
  t.assert(prefs.weatherAdvisory === true, 'weatherAdvisory defaults true');
  t.assert(prefs.savedDayWindow === true, 'savedDayWindow defaults true');

  store.setNotificationPref('notificationsEnabled', false);
  t.assert(store.getNotificationPrefs().notificationsEnabled === false, 'setNotificationPref disables master switch');

  // Other prefs unchanged
  t.assert(store.getNotificationPrefs().celestialNearby === true, 'celestialNearby still true');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 6: Plugin state
// ══════════════════════════════════════════════════════════════════════
t.group('6. Plugin state');
(function () {
  var ms = makeMockStorage();
  var store = createStore({ storage: ms });

  // Default-on
  t.assert(store.getPluginState('weather') === true, 'plugin weather defaults on');
  t.assert(store.getPluginState('activities') === true, 'plugin activities defaults on');

  store.setPluginState('weather', false);
  t.assert(store.getPluginState('weather') === false, 'plugin weather disabled');
  t.assert(ms.getItem('plugin_weather') === 'false', 'stored as false string');

  store.setPluginState('weather', true);
  t.assert(store.getPluginState('weather') === true, 'plugin weather re-enabled');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 7: Inspiration sources
// ══════════════════════════════════════════════════════════════════════
t.group('7. Inspiration sources');
(function () {
  var ms = makeMockStorage();
  var store = createStore({ storage: ms });

  t.assert(store.getInspirationSource('celestial') === true, 'celestial defaults on');
  t.assert(store.getInspirationSource('moon') === true, 'moon defaults on');

  store.setInspirationSource('celestial', false);
  t.assert(store.getInspirationSource('celestial') === false, 'celestial disabled');

  store.setInspirationSource('celestial', true);
  t.assert(store.getInspirationSource('celestial') === true, 'celestial re-enabled');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 8: User tier
// ══════════════════════════════════════════════════════════════════════
t.group('8. User tier');
(function () {
  var storeBasic = createStore({ getUserTier: function () { return 'basic'; } });
  t.assert(!storeBasic.isUserPro(), 'basic user is not pro');

  var storePro = createStore({ getUserTier: function () { return 'pro'; } });
  t.assert(storePro.isUserPro(), 'pro user is pro');

  // Default (no getUserTier injected)
  var storeDefault = createStore({});
  t.assert(!storeDefault.isUserPro(), 'default user is not pro');

  // Throwing getUserTier
  var storeThrows = createStore({ getUserTier: function () { throw new Error('boom'); } });
  t.assert(!storeThrows.isUserPro(), 'throwing getUserTier returns false');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 9: API key validation
// ══════════════════════════════════════════════════════════════════════
t.group('9. API key validation');
(function () {
  var store = createStore({});
  var info = {
    keyName: 'test',
    validation: { minLength: 8, pattern: /^[A-Fa-f0-9]+$/, formatLabel: 'hex chars' }
  };

  // Empty
  var r1 = store.validateApiKey(info, '');
  t.assert(!r1.ok && r1.reason === 'empty', 'empty key → empty');

  // Too short
  var r2 = store.validateApiKey(info, 'abc');
  t.assert(!r2.ok && r2.reason === 'tooShort', 'short key → tooShort');

  // Invalid chars
  var r3 = store.validateApiKey(info, 'gggggggggggg');
  t.assert(!r3.ok && r3.reason === 'invalidChars', 'invalid chars → invalidChars');

  // Valid
  var r4 = store.validateApiKey(info, 'abcdef1234567890');
  t.assert(r4.ok, 'valid hex key → ok');

  // Validation message: empty
  var m1 = store.validationMessage(info, '');
  t.assert(m1.tone === 'neutral' && m1.text === 'Awaiting key', 'empty → neutral');

  // Validation message: empty with saved key → key saved
  var m1b = store.validationMessage(info, '', true);
  t.assert(m1b.tone === 'ok' && m1b.text === '\u2713 Key saved', 'empty + hasKey → ok / Key saved');

  // Validation message: ok
  var m2 = store.validationMessage(info, 'abcdef1234');
  t.assert(m2.tone === 'ok', 'valid → ok tone');
  t.assert(m2.text.indexOf('10 chars') !== -1, 'ok message includes char count');

  // Validation message: tooShort
  var m3 = store.validationMessage(info, 'ab');
  t.assert(m3.tone === 'warn', 'tooShort → warn tone');

  // Validation message: invalidChars
  var m4 = store.validationMessage(info, '!!!!!!!!!!');
  t.assert(m4.tone === 'error', 'invalidChars → error tone');

  // Null validation block
  var info2 = { keyName: 'noRules' };
  var r5 = store.validateApiKey(info2, 'anything');
  t.assert(r5.ok, 'no validation rules → ok');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 10: History
// ══════════════════════════════════════════════════════════════════════
t.group('10. History');
(function () {
  var ms = makeMockStorage();
  var store = createStore({ storage: ms });

  t.assert(store.isHistoryEnabled() === true, 'history defaults on');

  store.setPluginState('history', false);
  t.assert(store.isHistoryEnabled() === false, 'history disabled via plugin state');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 11: Immutability
// ══════════════════════════════════════════════════════════════════════
t.group('11. Immutability');
(function () {
  var store = createStore({});

  // Attempt to overwrite a method
  try {
    store.getUnit = function () { return 'hacked'; };
    t.assert(store.getUnit() !== 'hacked', 'frozen API rejects property writes');
  } catch (e) {
    // In strict mode, writing to frozen object throws — that's also a pass
    t.assert(true, 'frozen API throws on write (strict mode)');
  }
})();

// ══════════════════════════════════════════════════════════════════════
// Group 12: Missing storage fallback
// ══════════════════════════════════════════════════════════════════════
t.group('12. Missing storage');
(function () {
  var store = createStore({ storage: null });

  // All reads return safe defaults
  t.assert(store.getUnit() === 'g', 'null storage → default unit g');
  t.assert(store.getLocale() === 'en', 'null storage → default locale en');
  t.assert(store.getPluginState('weather') === true, 'null storage → plugin defaults on');
  t.assert(store.getInspirationSource('moon') === true, 'null storage → inspiration defaults on');

  // Writes don't throw
  store.setUnit('oz');
  store.setLocale('es');
  store.setPluginState('weather', false);
  t.assert(true, 'writes with null storage do not throw');
})();

// ══════════════════════════════════════════════════════════════════════
// Group 13: Server sync (injected fetch)
// ══════════════════════════════════════════════════════════════════════
t.group('13. Server sync');
(function () {
  var ms = makeMockStorage();
  var syncPayloads = [];
  var mockFetch = function (url, opts) {
    if (url === '/api/auth/preferences' && opts && opts.body) {
      try { syncPayloads.push(JSON.parse(opts.body).preferences); } catch (_) {}
    }
    return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ success: true }); } });
  };
  var store = createStore({ storage: ms, fetch: mockFetch });

  store.setUnit('oz');
  t.assert(syncPayloads.length === 1 && syncPayloads[0].pref_unit === 'oz', 'setUnit triggers server sync');

  store.setLocale('es');
  t.assert(syncPayloads.length === 2 && syncPayloads[1].td_locale === 'es', 'setLocale triggers server sync');

  store.setActivity('hiking', false);
  t.assert(syncPayloads.length === 3 && syncPayloads[2].activity_hiking === 'false', 'setActivity triggers server sync');

  store.setNotificationPref('weatherAdvisory', false);
  t.assert(syncPayloads.length === 4 && syncPayloads[3].pref_notifications.weatherAdvisory === false, 'setNotificationPref triggers server sync');

  store.setPluginState('weather', false);
  t.assert(syncPayloads.length === 5 && syncPayloads[4].plugin_weather === 'false', 'setPluginState triggers server sync');

  store.setInspirationSource('moon', false);
  t.assert(syncPayloads.length === 6 && syncPayloads[5].insp_moon === 'false', 'setInspirationSource triggers server sync');
})();

// ── Summary ───────────────────────────────────────────────────────────
t.summary();

