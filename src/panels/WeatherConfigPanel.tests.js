/**
 * WeatherConfigPanel.tests.js — the weather-source picker + refresh interval.
 * ==========================================================================
 *
 * This panel is the ONE owner of `td_weather_source`, and `window.getWeatherSource()`
 * is the seam `js/cached-rpc.mjs` reads for every weather call that passes the
 * 'auto' sentinel. These tests pin:
 *
 *   1. the canonical read (`getWeatherSource`) fails safe to 'live' on a
 *      missing OR corrupt value — a bad value must never route to a provider
 *      that may be disabled;
 *   2. the refresh-interval contract is unchanged (`getWeatherCacheTtl`);
 *   3. mounting renders both sources + both TTL option sets, and the radio
 *      matching the persisted value is the checked one;
 *   4. selecting a source persists it, invalidates the (source-blind) client
 *      cache, and announces `weather:source`;
 *   5. the server availability probe disables an UNAVAILABLE option — but never
 *      the currently-selected one (a disabled+checked radio would trap the user);
 *   6. every new user-facing key exists in BOTH locales.
 *
 * Run with:  node src/panels/WeatherConfigPanel.tests.js
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PANEL_SRC = fs.readFileSync(path.join(__dirname, 'WeatherConfigPanel.mjs'), 'utf8');
const DICT_SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');

/**
 * Minimal slot mock: setting innerHTML re-parses the radio inputs the panel
 * wires, so `querySelectorAll('input[name="..."]')` behaves like the DOM for
 * the two groups the panel actually reads.
 */
function makeSlot() {
  const el = {
    _innerHTML: '',
    _attrs: {},
    _inputCache: {},
    children: [],
    parentNode: {},
    querySelector(sel) { const all = this.querySelectorAll(sel); return all.length ? all[0] : null; },
    querySelectorAll(sel) {
      const nameMatch = /input\[name="([^"]+)"\]/.exec(sel);
      if (nameMatch) return this._inputs(nameMatch[1]);
      if (sel === '[data-weathcfg-src-group]') return [{ setAttribute: () => {} }];
      if (sel === '[data-weathcfg-src-options]') return [{ setAttribute: () => {}, set innerHTML(v) { el._srcOptionsHtml = v; }, get innerHTML() { return el._srcOptionsHtml || ''; } }];
      return [];
    },
    _inputs(name) {
      // Memoized per (innerHTML, name): the panel wires listeners on the
      // objects this returns, and a later test call must see the SAME objects
      // so `fire()` reaches the registered handler (real DOM semantics).
      const key = name + '\u0000' + this._innerHTML;
      if (this._inputCache[key]) return this._inputCache[key];
      const out = [];
      const re = new RegExp('<input[^>]*name="' + name + '"[^>]*>', 'g');
      let m;
      while ((m = re.exec(this._innerHTML)) !== null) {
        const tag = m[0];
        const value = (/value="([^"]*)"/.exec(tag) || [])[1];
        out.push({
          value,
          checked: /\schecked(?=[\s>])/.test(tag),
          disabled: /\sdisabled(?=[\s>])/.test(tag),
          _listeners: [],
          addEventListener(evt, fn) { this._listeners.push(fn); },
          fire() { this._listeners.forEach((fn) => fn.call(this)); }
        });
      }
      this._inputCache[key] = out;
      return out;
    },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] !== undefined ? this._attrs[k] : null; }
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._innerHTML; },
    set(v) { this._innerHTML = String(v); }
  });
  return el;
}

function loadPanel(opts) {
  opts = opts || {};
  const store = Object.assign({}, opts.storage || {});
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
  const emitted = [];
  const invalidated = [];
  const win = {
    localStorage,
    UL_ICONS: {},
    globalT: opts.globalT,
    globalAppEventBus: { emit: (evt, payload) => emitted.push({ evt, payload }) },
    AppCache: { invalidateMethod: (m) => invalidated.push(m) },
    API: opts.API
  };
  if (opts.isDeveloper) {
    win.globalIsUserDeveloper = () => true;
    win.__userIdentity = { isDeveloper: true };
  } else {
    win.globalIsUserDeveloper = () => false;
    win.__userIdentity = { isDeveloper: false };
  }
  const sandbox = {
    console, setTimeout, clearTimeout, localStorage, window: win
  };
  sandbox.window.window = win;
  vm.createContext(sandbox);
  vm.runInContext(PANEL_SRC, sandbox);
  return { win, sandbox, store, emitted, invalidated };
}

// ─── 1. Canonical source read fails safe ───────────────────────────────────

{
  const a = loadPanel();
  assert.strictEqual(a.win.getWeatherSource(), 'live',
    'no stored value → live (the default the app has always had)');

  const b = loadPanel({ storage: { td_weather_source: 'weathernext' } });
  assert.strictEqual(b.win.getWeatherSource(), 'weathernext', 'an explicit pick is honored');

  const c = loadPanel({ storage: { td_weather_source: 'garbage' } });
  assert.strictEqual(c.win.getWeatherSource(), 'live',
    'a corrupt value falls back to live — never to a provider that may be disabled');

  // `mock` IS a selectable source now, but only for a developer account (user
  // request 2026-12-02). A non-dev browser that still holds the value reads
  // live — the server refuses mock from a non-dev regardless.
  const d = loadPanel({ storage: { td_weather_source: 'mock' } });
  assert.strictEqual(d.win.getWeatherSource(), 'live',
    "a non-developer is never routed to the mock source");
  const dev = loadPanel({ storage: { td_weather_source: 'mock' }, isDeveloper: true });
  assert.strictEqual(dev.win.getWeatherSource(), 'mock',
    'a developer can select the mock source');
}

// ─── 2. Refresh interval contract is unchanged ─────────────────────────────

{
  const a = loadPanel();
  assert.strictEqual(a.win.getWeatherCacheTtl(), 21600, 'default TTL is 6h');
  const b = loadPanel({ storage: { td_weather_cache_ttl: '3600' } });
  assert.strictEqual(b.win.getWeatherCacheTtl(), 3600, 'a stored TTL is read');
  const c = loadPanel({ storage: { td_weather_cache_ttl: 'not-a-number' } });
  assert.strictEqual(c.win.getWeatherCacheTtl(), 21600, 'a malformed TTL falls back');
}

// ─── 3. Mount renders groups and checks persisted picks ────────────────────

{
  // Dev users see both weather sources (WeatherNext is dev-only UI).
  const panel = loadPanel({ storage: { td_weather_source: 'weathernext', td_weather_cache_ttl: '10800' }, isDeveloper: true });
  const slot = makeSlot();
  panel.win.WeatherConfigPanel.mount(slot);

  const srcInputs = slot._inputs('weathcfg-src');
  assert.strictEqual(srcInputs.length, 3, 'dev: all three sources are offered (mock included)');
  assert.deepStrictEqual(srcInputs.map((i) => i.value), ['live', 'weathernext', 'mock'], 'source order is live, weathernext, mock');
  assert.strictEqual(srcInputs[0].checked, false, 'live is not checked when weathernext is stored');
  assert.strictEqual(srcInputs[1].checked, true, 'the persisted source is the checked radio');

  const ttlInputs = slot._inputs('weathcfg-ttl');
  assert.strictEqual(ttlInputs.length, 6, 'six refresh intervals are offered');
  assert.strictEqual(ttlInputs.filter((i) => i.checked).length, 1, 'exactly one TTL option is checked');
  assert.strictEqual(ttlInputs.find((i) => i.checked).value, '10800', 'the stored TTL is the checked one');

  const feelInputs = slot._inputs('weathcfg-feel');
  assert.strictEqual(feelInputs.length, 2, 'two temperature feel options are offered');
  assert.strictEqual(feelInputs.find((i) => i.checked).value, 'tripdialer', 'Trip Dialer Real Feel is enabled by default');
  assert.ok(slot.innerHTML.includes('td_weather') === false, 'no storage key leaks into the markup');
}

// ─── 4. Selecting a source persists + invalidates the source-blind cache ───

{
  const panel = loadPanel({ isDeveloper: true });
  const slot = makeSlot();
  panel.win.WeatherConfigPanel.mount(slot);

  const srcInputs = slot._inputs('weathcfg-src');
  srcInputs[1].fire(); // choose weathernext

  assert.strictEqual(panel.store.td_weather_source, 'weathernext', 'the pick is persisted');
  assert.strictEqual(panel.win.getWeatherSource(), 'weathernext', 'the canonical reader sees it immediately');
  assert.deepStrictEqual(panel.invalidated, ['getCurrentWeather', 'getWeatherForecast'],
    'the client cache (keyed by method+place, NOT by source) is invalidated for both weather methods');
  assert.ok(panel.emitted.some((e) => e.evt === 'weather:source' && e.payload.source === 'weathernext'),
    'a weather:source event is announced for live surfaces');

  // A second pick back to live persists too.
  srcInputs[0].fire();
  assert.strictEqual(panel.store.td_weather_source, 'live', 'switching back to live persists');
}

// ─── 5. Availability probe: disable unavailable, never the current pick ────

{
  const panel = loadPanel({
    storage: { td_weather_source: 'live' },
    isDeveloper: true,
    API: {
      rpc: (method) => {
        assert.strictEqual(method, 'getWeatherSources', 'the probe calls the capability RPC');
        return Promise.resolve({ sources: [{ id: 'live', available: true }, { id: 'weathernext', available: false }] });
      }
    }
  });
  const slot = makeSlot();
  panel.win.WeatherConfigPanel.mount(slot);

  setTimeout(() => {
    const opts = slot.querySelector('[data-weathcfg-src-options]');
    const html = opts ? opts.innerHTML : '';
    assert.ok(/value="weathernext"[^>]*disabled/.test(html),
      'an unavailable non-current source is rendered disabled');
    assert.ok(/value="live"(?![^>]*disabled)/.test(html),
      'the available source stays selectable');
    assert.ok(html.includes('Not configured'), 'the unavailable option states why');

    // The reverse case: the CURRENT pick is unavailable — it must stay
    // selectable so the user can move away from it.
    const trapped = loadPanel({
      storage: { td_weather_source: 'weathernext' },
      isDeveloper: true,
      API: { rpc: () => Promise.resolve({ sources: [{ id: 'live', available: true }, { id: 'weathernext', available: false }] }) }
    });
    const trappedSlot = makeSlot();
    trapped.win.WeatherConfigPanel.mount(trappedSlot);
    setTimeout(() => {
      const thtml = trappedSlot.querySelector('[data-weathcfg-src-options]').innerHTML;
      assert.ok(!/value="weathernext"[^>]*disabled/.test(thtml),
        'a disabled-and-checked radio would trap the user — the current pick is never disabled');
      assert.ok(/value="live"(?![^>]*disabled)/.test(thtml), 'the alternative stays selectable');
      console.log('WeatherConfigPanel.tests.js: all assertions passed');
    }, 0);
  }, 0);
}

// ─── 6. Feel-mode default/read/persist and dev-only WeatherNext UI ─────────

{
  const a = loadPanel();
  assert.strictEqual(a.win.getWeatherFeelMode(), 'tripdialer', 'Trip Dialer Real Feel is enabled by default');

  const b = loadPanel({ storage: { td_weather_feel_mode: 'openweather' } });
  assert.strictEqual(b.win.getWeatherFeelMode(), 'openweather', 'an explicit feel-mode pick is honored');

  const c = loadPanel({ storage: { td_weather_feel_mode: 'garbage' } });
  assert.strictEqual(c.win.getWeatherFeelMode(), 'tripdialer', 'a corrupt feel-mode value falls back to Trip Dialer Real Feel');

  const panel = loadPanel();
  const slot = makeSlot();
  panel.win.WeatherConfigPanel.mount(slot);
  const feelInputs = slot._inputs('weathcfg-feel');
  feelInputs[1].fire(); // choose openweather
  assert.strictEqual(panel.store.td_weather_feel_mode, 'openweather', 'feel-mode pick is persisted');
  assert.ok(panel.emitted.some((e) => e.evt === 'weather:feel-mode' && e.payload.mode === 'openweather'),
    'a weather:feel-mode event is announced');

  // Non-dev users must not see WeatherNext UI at all.
  const nonDev = loadPanel({ storage: { td_weather_source: 'weathernext' } });
  const nonDevSlot = makeSlot();
  nonDev.win.WeatherConfigPanel.mount(nonDevSlot);
  const nonDevSrc = nonDevSlot._inputs('weathcfg-src');
  assert.strictEqual(nonDevSrc.length, 1, 'non-dev users see only OpenWeatherMap source');
  assert.strictEqual(nonDevSrc[0].value, 'live', 'non-dev source picker shows live');
  assert.strictEqual(nonDevSrc[0].checked, true, 'non-dev source picker selects live');
}

// ─── 6b. Mock source: dev-only, and its scenario pill persists app-wide ────

{
  const panel = loadPanel({ storage: { td_weather_source: 'mock' }, isDeveloper: true });
  assert.strictEqual(panel.win.getWeatherSource(), 'mock', 'a developer can select the mock source');
  const slot = makeSlot();
  panel.win.WeatherConfigPanel.mount(slot);
  assert.ok(slot.innerHTML.includes('data-weathcfg-scenario-btn'),
    'selecting mock renders the scenario pill');
  assert.ok(slot.innerHTML.includes('data-weathcfg-scenario="verycold"'),
    'the \u221210 \u00b0C rehearsal is offered');
  assert.ok(slot.innerHTML.includes('data-weathcfg-scenario="windy"')
    && slot.innerHTML.includes('data-weathcfg-scenario="bad"'),
    '...beside wind and rain');
  assert.ok(/data-weathcfg-scenario-pop[^>]*hidden/.test(slot.innerHTML),
    'the popover starts closed');
  assert.ok(slot.innerHTML.includes('aria-haspopup="menu"'),
    'the pill announces its popover');

  assert.strictEqual(panel.win.WeatherConfigPanel.getMockScenario(), 'clear', 'the default scenario is clear');
  // A cache invalidation is invisible to a widget that has already painted: the
  // pick used to change nothing on screen until a reload (user report
  // 2026-12-02). The shell's one refresh seam must be asked.
  let repaints = 0;
  panel.win.globalRefreshWeatherSurfaces = function () { repaints++; };
  assert.strictEqual(panel.win.WeatherConfigPanel.setMockScenario('verycold'), true, 'a scenario is saved');
  assert.strictEqual(repaints, 1, 'and the open weather surfaces are asked to repaint');
  assert.strictEqual(panel.store.td_weather_mock_scenario, 'verycold',
    'persisted under td_weather_mock_scenario — the key WeatherDemoState reads first');
  assert.strictEqual(panel.win.WeatherConfigPanel.setMockScenario('nonsense'), false,
    'an unknown scenario is rejected');
  assert.strictEqual(panel.win.WeatherConfigPanel.getMockScenario(), 'verycold',
    'and the reader sees the stored pick');
  assert.ok(panel.emitted.some((e) => e.evt === 'weather:mock-scenario' && e.payload.scenario === 'verycold'),
    'the change is announced so live surfaces re-read');
  assert.deepStrictEqual(panel.invalidated, ['getCurrentWeather', 'getWeatherForecast'],
    'and the source-blind client cache is dropped');

  // Non-dev users: neither the source nor the scenario control, ever.
  const nonDev = loadPanel({ storage: { td_weather_source: 'mock', td_weather_mock_scenario: 'verycold' } });
  const ndSlot = makeSlot();
  nonDev.win.WeatherConfigPanel.mount(ndSlot);
  assert.strictEqual(ndSlot.innerHTML.includes('data-weathcfg-scenario-btn'), false,
    'a non-developer never sees the mock controls');
  assert.ok(!/value="mock"/.test(ndSlot.innerHTML), 'nor the mock source option');
}

// ─── 7. Every new key exists in BOTH locales ───────────────────────────────

{
  const KEYS = [
    'panel.weather.source.title',
    'panel.weather.source.desc',
    'panel.weather.source.group',
    'panel.weather.source.live',
    'panel.weather.source.weathernext',
    'panel.weather.source.available',
    'panel.weather.source.notConfigured',
    'panel.weather.source.changed',
    'panel.weather.source.mock',
    'panel.weather.mock.title',
    'panel.weather.mock.desc',
    'panel.weather.mock.open',
    'panel.weather.mock.changed',
    'panel.weather.mock.scenario.clear',
    'panel.weather.mock.scenario.clear.desc',
    'panel.weather.mock.scenario.bad',
    'panel.weather.mock.scenario.bad.desc',
    'panel.weather.mock.scenario.cold',
    'panel.weather.mock.scenario.cold.desc',
    'panel.weather.mock.scenario.verycold',
    'panel.weather.mock.scenario.verycold.desc',
    'panel.weather.mock.scenario.windy',
    'panel.weather.mock.scenario.windy.desc',
    'panel.weather.mock.scenario.heat',
    'panel.weather.mock.scenario.heat.desc',
    'panel.weather.mock.scenario.extreme',
    'panel.weather.mock.scenario.extreme.desc',
    'panel.weather.mock.scenario.night',
    'panel.weather.mock.scenario.night.desc',
    'panel.weather.feel.title',
    'panel.weather.feel.desc',
    'panel.weather.feel.group',
    'panel.weather.feel.tripdialer',
    'panel.weather.feel.openweather',
    'panel.weather.feel.changed',
    'panel.weather.saving',
    'panel.weather.saved'
  ];
  // Anchor on the indented block starts (the docblock mentions `en: {}`).
  const enStart = DICT_SRC.indexOf('\n  en: {');
  const esStart = DICT_SRC.indexOf('\n  es: {');
  const enBlock = DICT_SRC.slice(enStart, esStart);
  const esBlock = DICT_SRC.slice(esStart);
  KEYS.forEach((k) => {
    assert.ok(enBlock.includes("'" + k + "'"), 'en dict has ' + k);
    assert.ok(esBlock.includes("'" + k + "'"), 'es dict has ' + k);
  });
}
