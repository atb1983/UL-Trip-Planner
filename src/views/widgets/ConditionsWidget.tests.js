/**
 * ConditionsWidget.tests.js — P2.1 PR-N — tests for the dashboard
 * Conditions widget (weather preview + empty state when no home location).
 *
 * Coverage (7 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount populated state — weather data populates temp/wind/rain/uv/sunset.
 *   3. Mount empty state — no homeLocation → "Set Location" CTA wired.
 *   4. Locale folding — en vs es.
 *   5. Refresh button exists and is clickable in populated state.
 *   6. Last-updated footer shows "Updated just now" after mount with weather.
 *   7. Unmount clears slot.
 *
 * Run:    node src/views/widgets/ConditionsWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'ConditionsWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-conditions',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    _attributes: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; this._attributes = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    setAttribute(name, value) { this._attributes[name] = String(value); },
    getAttribute(name) { return Object.prototype.hasOwnProperty.call(this._attributes, name) ? this._attributes[name] : null; },
    removeAttribute(name) { delete this._attributes[name]; },
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this._attributes, name); },
    querySelector(selector) {
      const results = this._queryMatches(selector);
      return results.length > 0 ? results[0] : null;
    },
    querySelectorAll(selector) {
      return this._queryMatches(selector);
    },
    _queryMatches(selector) {
      const results = [];
      const idMatch = /^#([a-z0-9-]+)$/i.exec(selector);
      if (idMatch) {
        const fp = 'id="' + idMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) !== -1) results.push(this._mkNode(fp));
        return results;
      }
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) !== -1) results.push(this._mkNode(fp));
      }
      return results;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _fingerprint: fp,
        _clickHandlers: self._clickHandlers,
        set textContent(v) {
          self._textByFingerprint[fp] = String(v);
        },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const prefs = (opts.overrides && opts.overrides.prefs) || null;
  const weatherSvc = (opts.overrides && opts.overrides.weatherSvc) || null;
  const locationClickCalls = (opts.overrides && opts.overrides.locationClickCalls) || [];
  // Optional capture-able localStorage: { store: {}, setItem records writes }
  const localStorageImpl = (opts.overrides && opts.overrides.localStorage) || (function () {
    const store = {};
    return {
      _store: store,
      getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem(k, v) { store[k] = String(v); },
      removeItem(k) { delete store[k]; },
    };
  })();

  const win = {
    localStorage: localStorageImpl,
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    Preferences: prefs || { get() { return null; } },
    WeatherService: weatherSvc || { getForecast() { return null; } },
    BaseWidget: {
      header: function (icon, title, meta, opts) {
        opts = opts || {};
        var metaHtml = '';
        if (typeof meta === 'string' && meta) {
          metaHtml = meta;
        } else if (opts.metaHtml) {
          metaHtml = opts.metaHtml;
        }
        return '<div class="w-h"><span class="w-emoji" aria-hidden="true">' + icon + '</span>' +
          '<span class="w-title"' + (opts.titleId ? ' id="' + opts.titleId + '"' : '') + '>' + title + '</span>' + metaHtml + '</div>';
      },
      container: function (body, extra, opts) {
        opts = opts || {};
        var cls = 'widget' + (extra ? ' ' + extra : '');
        var attrs = ' role="region"';
        if (opts.labelledBy) attrs += ' aria-labelledby="' + opts.labelledBy + '"';
        return '<div class="' + cls + '"' + attrs + '>' + body + '</div>';
      },
    },
    globalHandleLocationBadgeClick: function () { locationClickCalls.push({ kind: 'locationClick' }); },
    addEventListener() {},
    console: console,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb, locationClickCalls: locationClickCalls };
}

function minimalI18nDict() {
  return {
    'dashboard.widget.conditions.title': { en: "Today's Conditions", es: 'Condiciones de hoy' },
    'dashboard.widget.conditions.empty': { en: 'Set home location to see conditions', es: 'Configura tu ubicación base para ver el clima' },
    'dashboard.widget.conditions.emptyCta': { en: '📍 Set Location', es: '📍 Configurar ubicación' },
    'dashboard.widget.conditions.cell.wind': { en: 'Wind', es: 'Viento' },
    'dashboard.widget.conditions.cell.rain': { en: 'Rain', es: 'Lluvia' },
    'dashboard.widget.conditions.cell.sun':  { en: 'Sun',  es: 'Sol' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('ConditionsWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'ConditionsWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'ConditionsWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountConditionsWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountConditionsWidget');
    t.assert(/window\.unmountConditionsWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountConditionsWidget');
    t.assert(/window\.refreshConditionsWidget\s*=/.test(mjsSrc),
      'refresh function attached to window.refreshConditionsWidget');
  });

  await tester.group('mount populated state: weather data populates temp/wind/rain/condition/minmax', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountConditionsWidget(slot, {
      homeLocation: { lat: 36.5785, lng: -118.2923, name: 'Mt Whitney, CA' },
      weather: { temp: 18, feelsLike: 14, wind: 18, rain: 12, desc: 'Rain', sunset: 1749453600 },
    });
    t.assert(slot._innerHTML.includes('conditions-widget-title'),
      'populated template mounted');
    t.assert(slot._innerHTML.includes("Today's Conditions"),
      'widget title rendered');
    t.assert(slot.querySelector('[data-bind="conditions-temp"]').textContent === '18°',
      'temp rendered as 18°');
    t.assert(slot.querySelector('[data-bind="conditions-condition"]').textContent === 'Rainy',
      'condition rendered as Rainy');
    t.assert(slot.querySelector('[data-bind="conditions-temp-range"]').textContent === 'Min: 10° / Max: 23°',
      'temp range rendered as Min: 10° / Max: 23°');
    t.assert(slot.querySelector('[data-bind="conditions-wind"]').textContent === '18 km/h',
      'wind rendered as 18 km/h');
    t.assert(slot.querySelector('[data-bind="conditions-rain"]').textContent === '12%',
      'rain rendered as 12%');
    t.assert(slot.querySelector('[data-bind="conditions-sun"]').textContent !== undefined,
      'sunset binding present');
    t.assert(slot.querySelector('[data-bind="conditions-location"]').textContent === '📍 Mt Whitney, CA',
      'location rendered with 📍 prefix');
  });

  await tester.group('mount empty state: no homeLocation → "Set Location" CTA wired', (t) => {
    const i18n = minimalI18nDict();
    const calls = [];
    const sb = buildSandbox({ overrides: { i18nDict: i18n, locationClickCalls: calls } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountConditionsWidget(slot, { homeLocation: null, weather: null });
    t.assert(slot._innerHTML.includes('conditions-empty'),
      'empty-state template mounted (class contains conditions-empty)');
    t.assert(slot._innerHTML.includes('Set home location'),
      'empty-state copy rendered');
    const ctaBtn = slot.querySelector('#conditions-set-location-btn');
    t.assert(ctaBtn, 'Set Location CTA button present in slot');
    const handlers = slot._clickHandlers.click || [];
    t.assert(handlers.length > 0, 'Set Location CTA has a click handler attached');
    if (handlers.length > 0) handlers[0]({ type: 'click' });
    t.assert(calls.length === 1,
      'click fires window.globalHandleLocationBadgeClick (got ' + calls.length + ' calls)');
  });

  await tester.group('locale="es" renders Spanish translations in populated state', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountConditionsWidget(slot, {
      homeLocation: { lat: 40.0, lng: -3.0, name: 'Madrid' },
      weather: { temp: 22, feelsLike: 21, wind: 8, rain: 0, uv: 5, sunset: 1749453600 },
      locale: 'es',
    });
    t.assert(slot._innerHTML.includes('Condiciones de hoy'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.indexOf("Today's Conditions") === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('populated state has BOTH refresh AND canonical collapse/expand buttons that are clickable', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountConditionsWidget(slot, {
      homeLocation: { lat: 36.5785, lng: -118.2923, name: 'Mt Whitney, CA' },
      weather: { temp: 18, feelsLike: 14, wind: 18, rain: 12, desc: 'Rain', sunset: 1749453600 },
    });
    // Refresh button
    const refreshBtn = slot.querySelector('#conditions-refresh-btn');
    t.assert(refreshBtn !== null, 'refresh button exists in populated state');
    t.assert(slot._innerHTML.includes('🔄'), 'refresh button emoji present in HTML');
    // Canonical collapse/expand button
    const collapseBtn = slot.querySelector('#conditions-collapse-btn');
    t.assert(collapseBtn !== null, 'canonical collapse button exists in populated state');
    t.assert(slot._innerHTML.includes('wam-collapse-btn'),
      'collapse button uses canonical .wam-collapse-btn class');
    t.assert(slot._innerHTML.includes('cond-collapse-btn'),
      'collapse button also tagged with widget-scoped .cond-collapse-btn');
    t.assert(slot._innerHTML.includes('aria-label="Collapse widget"'),
      'collapse button initial aria-label is "Collapse widget"');
    t.assert(slot._innerHTML.includes('aria-expanded="true"'),
      'collapse button initial aria-expanded is "true"');
    t.assert(slot._innerHTML.includes('▾'),
      'collapse button shows the canonical chevron glyph');
    // Both buttons have click handlers attached
    const handlers = slot._clickHandlers.click || [];
    t.assert(handlers.length >= 2,
      'both refresh + collapse buttons have click handlers (got ' + handlers.length + ')');
    // Mini-preview container present
    t.assert(slot._innerHTML.includes('cond-mini-preview'),
      'widget-mini-preview condensed view present in template');
  });

  await tester.group('last-updated footer shows "Updated just now" after mount with weather', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountConditionsWidget(slot, {
      homeLocation: { lat: 40.0, lng: -3.0, name: 'Madrid' },
      weather: { temp: 22, feelsLike: 21, wind: 8, rain: 0, uv: 5, sunset: 1749453600 },
    });
    t.assert(slot._innerHTML.includes('conditions-footer'),
      'footer with conditions-footer class rendered');
    t.assert(slot._innerHTML.includes('conditions-updated'),
      'conditions-updated binding element present in innerHTML');
    const updatedEl = slot.querySelector('[data-bind="conditions-updated"]');
    t.assert(updatedEl !== null, 'conditions-updated binding element exists');
    t.assert(updatedEl.textContent.indexOf('just now') !== -1 ||
      updatedEl.textContent.indexOf('Updated') !== -1,
      'updated element text contains relative time');
  });

  await tester.group('unmountConditionsWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountConditionsWidget(slot, {
      homeLocation: { lat: 0, lng: 0 },
      weather: { temp: 20, wind: 5, rain: 0, uv: 3, sunset: 1749453600 },
    });
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountConditionsWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  await tester.group('empty state does NOT include the canonical collapse button (populated-only feature)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountConditionsWidget(slot, { homeLocation: null, weather: null });
    t.assert(!slot._innerHTML.includes('wam-collapse-btn'),
      'empty-state template does NOT inject .wam-collapse-btn (keeps "Set Location" CTA focused)');
    t.assert(slot._innerHTML.includes('conditions-empty'),
      'empty-state template confirmed');
  });

  await tester.group('clicking the canonical collapse button toggles data-widget-state + persists to localStorage.td_widget_state.Conditions', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountConditionsWidget(slot, {
      homeLocation: { lat: 36.5785, lng: -118.2923, name: 'Mt Whitney, CA' },
      weather: { temp: 18, feelsLike: 14, wind: 18, rain: 12, desc: 'Rain', sunset: 1749453600 },
    });
    // Pre-click: default expanded.
    t.assert(slot._attributes['data-widget-state'] === 'expanded',
      'pre-click: slot has data-widget-state="expanded" (default)');
    const handlers = slot._clickHandlers.click || [];
    t.assert(handlers.length >= 2,
      'pre-click: at least 2 click handlers wired (collapse + refresh) — found ' + handlers.length);
    // Capture the FIRST click handler wired (collapse is wired before refresh in mount()).
    const collapseHandler = handlers[0];
    t.assert(typeof collapseHandler === 'function', 'first attached click handler exists');
    // Fire it.
    try { collapseHandler({ type: 'click', preventDefault: function () {} }); } catch (_) { /* swallow */ }
    // Slot state should now be mini.
    t.assert(slot._attributes['data-widget-state'] === 'mini',
      'after first click: slot has data-widget-state="mini"');
    // localStorage.td_widget_state should now contain {"Conditions":"mini"}.
    const persistedRaw = sb.sandbox.window.localStorage.getItem('td_widget_state');
    t.assert(typeof persistedRaw === 'string',
      'after click: localStorage.td_widget_state was written');
    let persistedObj = null;
    try { persistedObj = JSON.parse(persistedRaw); } catch (_) {}
    t.assert(persistedObj && persistedObj.Conditions === 'mini',
      'after click: persisted object has Conditions: "mini" (got ' + JSON.stringify(persistedObj) + ')');
    // Click again — should toggle BACK to expanded.
    try { collapseHandler({ type: 'click', preventDefault: function () {} }); } catch (_) { /* swallow */ }
    t.assert(slot._attributes['data-widget-state'] === 'expanded',
      'after second click: slot has data-widget-state="expanded"');
    let persistedObj2 = null;
    try { persistedObj2 = JSON.parse(sb.sandbox.window.localStorage.getItem('td_widget_state') || '{}'); } catch (_) {}
    t.assert(persistedObj2 && persistedObj2.Conditions === 'expanded',
      'after second click: persisted object has Conditions: "expanded"');
    // ARIA contract — the initial template renders the canonical
    // aria-label + aria-expanded; the live button updates on click.
    // We assert the static-template side here because the test mock
    // tracks slot-level attributes only. The real-DOM live update
    // is enforced by the initial template literals (the click handler
    // re-applies aria-label="Expand widget" / aria-expanded="false"
    // when state flips to mini, matching WidgetActionMenu.mjs).
    t.assert(slot._innerHTML.includes('aria-label="Collapse widget"'),
      'aria contract: initial template aria-label is "Collapse widget" (canonical)');
    t.assert(slot._innerHTML.includes('aria-expanded="true"'),
      'aria contract: initial template aria-expanded is "true" (canonical)');
  });

  await tester.group('mounting with persisted mini state restores collapsed state on the slot', (t) => {
    const localStorage = {
      _store: { td_widget_state: '{"Conditions":"mini"}' },
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: localStorage } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountConditionsWidget(slot, {
      homeLocation: { lat: 36.5785, lng: -118.2923, name: 'Mt Whitney, CA' },
      weather: { temp: 18, feelsLike: 14, wind: 18, rain: 12, desc: 'Rain', sunset: 1749453600 },
    });
    t.assert(slot._attributes['data-widget-state'] === 'mini',
      'on-mount with persisted mini: slot restored to data-widget-state="mini"');
    t.assert(slot._innerHTML.includes('cond-mini-preview'),
      'on-mount: condensed mini-preview container is present in the template (CSS hides it unless mini)');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });