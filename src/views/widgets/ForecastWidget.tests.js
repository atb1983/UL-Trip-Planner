/**
 * ForecastWidget.tests.js — compact Forecast demo-state regression tests.
 *
 * Run: node src/views/widgets/ForecastWidget.tests.js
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
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(condition, message) {
    if (condition) this.passed++;
    else {
      this.failed++;
      this.failures.push(message);
      console.log(`  ✗ ${message}`);
    }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    this.failures.forEach((failure) => console.log(`  - ${failure}`));
    return this.failed === 0;
  }
}

function stripEsm(source) {
  return source
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

// ForecastWidget imports the unified hazard helper (forecastDayHazard) from
// WeatherTimelineWidget. The VM harness inlines the base module in place of
// the import (same pattern as WeatherTimelineFullWidget.tests.js) so the
// helper is REAL in tests — the per-day hazard badge runs the actual unified
// WT_HAZ detection, not a stub.
const baseSrc = fs.readFileSync(path.join(__dirname, 'WeatherTimelineWidget.mjs'), 'utf8')
  .replace(/^\s*export\s*\{[\s\S]*?\}\s*;\s*$/m, '');
const source = fs.readFileSync(path.join(__dirname, 'ForecastWidget.mjs'), 'utf8')
  .replace(/^import\s*\{[\s\S]*?\}\s*from\s*'[^']+'\s*;?\s*/m, baseSrc + '\n');

function makeNode(slot, selector) {
  const node = {
    _selector: selector,
    _text: '',
    _attributes: {},
    _listeners: {},
    hidden: true,
    classList: {
      _classes: new Set(),
      add(...classes) { classes.forEach((value) => this._classes.add(value)); },
      remove(...classes) { classes.forEach((value) => this._classes.delete(value)); },
      contains(value) { return this._classes.has(value); },
    },
    style: {},
    set textContent(value) { this._text = String(value); },
    get textContent() { return this._text; },
    set innerHTML(value) { this._innerHTML = String(value); },
    get innerHTML() { return this._innerHTML || ''; },
    setAttribute(name, value) { this._attributes[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this._attributes, name) ? this._attributes[name] : null;
    },
    removeAttribute(name) { delete this._attributes[name]; },
    addEventListener(type, handler) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(handler);
    },
    click() {
      (this._listeners.click || []).slice().forEach((handler) => handler({ target: this, preventDefault() {}, stopPropagation() {} }));
    },
    removeEventListener(type, handler) {
      this._listeners[type] = (this._listeners[type] || []).filter((item) => item !== handler);
    },
    // Real-DOM shape for the demo badge: role=button targets resolve via
    // closest() so the slot handler skips them (the badge's own listener
    // owns the tap — the same contract the real widget relies on).
    closest(selector) {
      if (this._attributes.role === 'button' && selector.includes('[role="button"]')) return this;
      return null;
    },
  };
  return node;
}

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _nodes: {},
    _listeners: {},
    _attributes: {},
    // Real-DOM shape: the location-change subscription skips rendering into
    // slots that are no longer attached (parentNode guard).
    parentNode: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(value) {
      this._innerHTML = String(value);
      this._nodes = {};
    },
    setAttribute(name, value) { this._attributes[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this._attributes, name) ? this._attributes[name] : null;
    },
    removeAttribute(name) { delete this._attributes[name]; },
    addEventListener(type, handler) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(handler);
    },
    removeEventListener(type, handler) {
      this._listeners[type] = (this._listeners[type] || []).filter((item) => item !== handler);
    },
    dispatchClick(target) {
      const event = {
        target,
        _stopped: false,
        stopPropagation() { this._stopped = true; },
      };
      // Bubble: the target's own listeners fire first (the demo badge's
      // listener stops propagation, exactly like the real DOM contract);
      // only if not stopped do the slot-level listeners run.
      const own = (target && target._listeners && target._listeners.click) || [];
      own.slice().forEach((handler) => { try { handler(event); } catch (_) {} });
      if (!event._stopped) {
        (this._listeners.click || []).slice().forEach((handler) => { try { handler(event); } catch (_) {} });
      }
    },
    querySelector(selector) {
      if (selector === '.widget' && this._innerHTML.includes('class="widget')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      if ((selector === '#fc-hourly-scroll' || selector === '#fc-hourly-scroll-cue') &&
          this._innerHTML.includes('id="' + selector.slice(1) + '"')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      if (selector === '.w-meta' && this._innerHTML.includes('class="w-meta')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      if (selector === '[data-fcf-refresh]' && this._innerHTML.includes('data-fcf-refresh')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      // Mode-toggle views + hazard banner (compact Today/5-Day switcher):
      // nodes get a fresh classList, so wiring may toggle .active/.hidden.
      if ((selector === '#fc-today-view' || selector === '#fc-5day-view' || selector === '#fc-today-hazard') &&
          this._innerHTML.includes('id="' + selector.slice(1) + '"')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      const bind = /^\[data-bind="([^"]+)"\]$/.exec(selector);
      if (bind && this._innerHTML.includes('data-bind="' + bind[1] + '"')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      return null;
    },
    querySelectorAll(selector) {
      const bind = /^\[data-bind="([^"]+)"\]$/.exec(selector);
      if (bind) {
        if (!this._innerHTML.includes('data-bind="' + bind[1] + '"')) return [];
        return [this.querySelector(selector)];
      }
      if (selector === '.fcf-loc-pill') {
        // Cache the nodes: the widget attaches click listeners at mount and
        // the test must click the SAME set (same pattern as .fc-mode-btn).
        if (this._nodes[selector]) return this._nodes[selector];
        const pills = [...this._innerHTML.matchAll(/class="fcf-loc-pill" data-fcf-loc="([^"]+)" aria-pressed="(true|false)"/g)];
        this._nodes[selector] = pills.map((m) => {
          const node = makeNode(this, selector);
          node.setAttribute('data-fcf-loc', m[1]);
          node.setAttribute('aria-pressed', m[2]);
          return node;
        });
        return this._nodes[selector];
      }
      if (selector === '.fc-mode-btn') {
        // Cache the nodes across calls: the widget attaches click listeners
        // to the set returned at mount time, so the test must click the SAME
        // nodes (rebuilding here would drop the wired listeners).
        if (this._nodes[selector]) return this._nodes[selector];
        const btns = [...this._innerHTML.matchAll(/class="fc-mode-btn" data-fc-mode="(today|5day)" aria-pressed="(true|false)"/g)];
        this._nodes[selector] = btns.map((m) => {
          const node = makeNode(this, selector);
          node.setAttribute('data-fc-mode', m[1]);
          node.setAttribute('aria-pressed', m[2]);
          return node;
        });
        return this._nodes[selector];
      }
      const fcf = /^\[data-fcf-(day-tab|day-detail)(?:="(\d+)")?\]$/.exec(selector);
      if (fcf) {
        if (this._nodes[selector]) return this._nodes[selector];
        const attr = 'data-fcf-' + fcf[1];
        const matches = [...this._innerHTML.matchAll(new RegExp(attr + '=\\"(\\d+)\\"', 'g'))];
        this._nodes[selector] = matches
          .filter((match) => !fcf[2] || match[1] === fcf[2])
          .map((match) => {
            const node = makeNode(this, selector);
            node.setAttribute(attr, match[1]);
            const start = this._innerHTML.lastIndexOf('<', match.index);
            const tag = this._innerHTML.slice(start, this._innerHTML.indexOf('>', match.index) + 1);
            if (/aria-selected=\"true\"/.test(tag)) node.setAttribute('aria-selected', 'true');
            if (/ hidden(?:=\"\")?/.test(tag)) node.setAttribute('hidden', '');
            return node;
          });
        return this._nodes[selector];
      }
      return [];
    },
  };
  return slot;
}

function minimalI18n() {
  return {
    'widget.title.forecast': { en: 'Forecast', es: 'Pronóstico' },
    'widget.title.forecastFull': { en: 'Forecast Detail', es: 'Detalle del Pronóstico' },
    'widget.forecastFull.refresh': { en: 'Refresh forecast', es: 'Actualizar pronóstico' },
    'widget.forecastFull.demoBadge': { en: 'Demo data', es: 'Datos de demo' },
    'widget.forecastFull.demoAria': { en: 'Demo data — add API key', es: 'Datos de demo — añadir clave API' },
    'widget.forecastFull.demoTitle': { en: 'Weather API key required for live data — showing demo data. Click to manage API keys', es: 'Se requiere la clave API del clima para datos en directo — mostrando datos de demo. Haz clic para gestionar las claves API' },
    'widget.forecast.status.live': { en: 'Live data', es: 'Datos en directo' },
    'widget.forecast.demo.badge': { en: 'Demo data', es: 'Datos de demo' },
    'widget.forecast.demo.apiKey': { en: 'Add an OpenWeather API key to unlock live forecasts.', es: 'Añade una clave de OpenWeather para desbloquear los pronósticos en directo.' },
    'widget.forecast.demo.action.location': { en: 'Set location', es: 'Definir ubicación' },
    'widget.forecast.demo.action.apiKey': { en: 'Add API key', es: 'Añadir clave API' },
    'widget.forecast.demo.toast.location': { en: 'This is demo forecast data. Set a home location to see your local forecast.', es: 'Estos son datos de demo. Define una ubicación para ver tu pronóstico local.' },
    'widget.forecast.demo.toast.apiKey': { en: 'This is demo forecast data. Add an OpenWeather API key to see live forecasts.', es: 'Estos son datos de demo. Añade una clave de OpenWeather para ver pronósticos en directo.' },
  };
}

function buildSandbox(options) {
  options = options || {};
  const storage = options.storage || {};
  const calls = options.calls || [];
  const status = options.keyAvailable;
  const locale = options.locale || 'en';
  const win = {
    BaseWidget: {
      header(emoji, title, meta, opts) {
        const translated = opts && opts.i18nKey && win.i18nDict[opts.i18nKey]
          ? (win.i18nDict[opts.i18nKey][locale] || title) : title;
        return '<div class="w-h"><span class="w-emoji">' + emoji + '</span><span class="w-title">' + translated + '</span>' + ((opts && opts.metaHtml) || '') + ((opts && opts.actionsHtml) || '') + '</div>';
      },
      container(body) { return '<div class="widget">' + body + '</div>'; },
    },
    i18nDict: minimalI18n(),
    localStorage: {
      getItem(key) { return storage[key] || null; },
      setItem(key, value) { storage[key] = String(value); },
    },
    PluginKeyAvailability: status === undefined ? undefined : {
      computeStatus() { return { available: status, demo: !status }; },
    },
    globalShowToast(message, level) { calls.push({ type: 'toast', message, level }); },
    globalRightInspector: {
      mountPanel(id, props) { calls.push({ type: 'panel', id, props }); },
    },
    globalOpenWidgetFullPanel(name) { calls.push({ type: 'full-panel', name }); },
    globalOpenPreferencesModal(section) { calls.push({ type: 'preferences', section }); },
    DemoDataDialog: options.demoDataDialog || null,
    PluginEventBus: options.pluginEventBus || null,
    addEventListener() {},
    // Canonical location-change signal. Default store reports no location
    // (widget falls back to the localStorage keys, exactly like a live
    // session without the store) — tests can inject a stateful store to
    // exercise set/clear re-renders.
    globalLocationStore: options.globalLocationStore || {
      getHomeLocationFlat() { return null; },
      onChange() { return function () {}; },
    },
    console,
  };
  const sandbox = {
    window: win,
    document: { querySelectorAll() { return []; } },
    navigator: { language: locale + '-XX' },
    console,
    Date,
    Math,
    isFinite,
    setTimeout,
    clearTimeout,
  };
  vm.createContext(sandbox);
  return { sandbox, calls };
}

const LIVE_WEATHER = {
  current: { temp: 17, condition: 'Clear' },
  days: [{ actualHigh: 19, actualLow: 9, start: { condition: 'Clear' }, hourly: [] }],
};

// Draft startDate uses the designer's LOCAL "YYYY-MM-DDTHH:MM" convention.
function dateToLocalISO(d) {
  const pad = (n) => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('source contract and demo copy exist', (t) => {
    t.assert(/window\.mountForecastWidget\s*=/.test(source), 'mount remains attached to window');
    t.assert(/data-forecast-demo/.test(source), 'demo state is marked on the slot');
    t.assert(/Demo data/.test(source), 'demo state has an explicit label');
    t.assert(/computeStatus\('weather'\)/.test(source), 'key status uses the centralized availability seam');
    t.assert(source.indexOf('fc-demo-notice') === -1, 'inline fc-demo-notice banner removed (badge owns the demo flow)');
    t.assert(source.indexOf('fc-demo-action') === -1, 'inline demo notice action button removed');
  });

  await tester.group('missing location renders useful demo forecast and routes to location setup', (t) => {
    const calls = [];
    const demoDialog = {
      open: function (opts) { calls.push({ type: 'demo-dialog', opts: opts }); },
      openApiKeyConfig: function (key) { calls.push({ type: 'apikey-config', key: key }); },
    };
    const context = buildSandbox({ calls, demoDataDialog: demoDialog });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot);
    t.assert(slot.getAttribute('data-forecast-demo') === 'location', 'marks the missing-location demo state');
    t.assert(slot._innerHTML.indexOf('fc-demo-notice') === -1, 'no inline demo notice (badge owns the demo flow)');
    const badge = slot.querySelector('[data-bind="fc-meta"]');
    t.assert(badge.textContent === 'Demo data', 'shows the demo badge');
    t.assert(badge.getAttribute('role') === 'button', 'location badge is the demo entry point (role=button)');
    t.assert(badge.getAttribute('tabindex') === '0', 'location badge is keyboard-reachable');
    t.assert(badge.getAttribute('aria-label') === 'Demo data — set location',
      'location badge has the set-location aria label (got "' + badge.getAttribute('aria-label') + '")');
    t.assert(slot.querySelector('[data-bind="fc-high-0"]').textContent === '22°', 'renders deterministic demo values');
    // Badge tap → the shared demo dialog explaining the missing home base,
    // with a Set location action (canonical demo-badge behaviour).
    calls.length = 0;
    slot.dispatchClick(badge);
    const locDialog = calls.find((call) => call.type === 'demo-dialog');
    t.assert(locDialog, 'badge tap opens the shared demo dialog');
    t.assert(locDialog && locDialog.opts && locDialog.opts.titleFallback === 'Demo forecast — set your home base',
      'location dialog explains the missing home base');
    t.assert(locDialog && typeof locDialog.opts.customAction === 'function',
      'location dialog carries a Set location action');
    calls.length = 0;
    if (locDialog) locDialog.opts.customAction();
    t.assert(calls.some((call) => call.type === 'panel' && call.id === 'set-location'),
      'Set location action opens the Set Location right panel');
    t.assert(!calls.some((call) => call.type === 'toast'),
      'Set location action from the dialog does not double-toast (dialog already explains)');
    // Card background tap → the FULL panel (demo dialog stays badge-only).
    calls.length = 0;
    const target = { closest() { return null; } };
    slot.dispatchClick(target);
    t.assert(calls.some((call) => call.type === 'full-panel' && call.name === 'Forecast'),
      'card background tap opens the full Forecast panel');
    t.assert(!calls.some((call) => call.type === 'panel' && call.id === 'set-location'),
      'card background tap does not hijack to Set Location (full panel owns the state)');
  });

  await tester.group('missing API key renders demo forecast and routes to API-key setup', (t) => {
    const calls = [];
    const context = buildSandbox({
      calls,
      keyAvailable: false,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
      demoDataDialog: {
        open: function (opts) { calls.push({ type: 'demo-dialog', opts: opts }); },
        openApiKeyConfig: function (key) { calls.push({ type: 'apikey-config', key: key }); },
      },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot);
    t.assert(slot.getAttribute('data-forecast-demo') === 'api-key', 'marks the missing-key demo state');
    const badge = slot.querySelector('[data-bind="fc-meta"]');
    t.assert(badge.textContent === 'Demo data', 'badge reads Demo data when the weather key is missing');
    t.assert(badge.getAttribute('role') === 'button', 'badge is the demo entry point (role=button)');
    t.assert(badge.getAttribute('tabindex') === '0', 'badge is keyboard-reachable');
    slot.dispatchClick(badge);
    t.assert(calls.some((call) => call.type === 'demo-dialog' && call.opts && call.opts.providerKey === 'openweather'),
      'badge tap opens the shared demo dialog focused on OpenWeather');
    t.assert(!calls.some((call) => call.type === 'preferences'), 'no legacy preferences modal (dialog owns the deep link)');
    // Card background tap → the FULL panel, never the demo dialog (the
    // dialog is badge-only).
    calls.length = 0;
    const background = { closest() { return null; } };
    slot.dispatchClick(background);
    t.assert(calls.some((call) => call.type === 'full-panel' && call.name === 'Forecast'),
      'card background tap opens the full Forecast panel');
    t.assert(!calls.some((call) => call.type === 'demo-dialog'),
      'card background tap does NOT open the demo dialog');
  });

  await tester.group('per-day hazard badge uses the unified red/yellow system', (t) => {
    // User request: each forecast day shows a red/yellow warning icon when
    // it has severe/medium hazards — same WT_HAZ detection as the timeline
    // widgets (forecastDayHazard is inlined real from WeatherTimelineWidget).
    const hazWeather = {
      current: { temp: 17, condition: 'Clear' },
      days: [
        { // day 0: medium (rain 70, gusts 42, cold -1)
          actualHigh: 19, actualLow: -1, weekday: 'Tue', start: { condition: 'Rain' },
          hourly: [
            { time: '08:00', slot: { temp: 8, rain: 70, wind: 42 } },
            { time: '14:00', slot: { temp: 19, rain: 5, wind: 10 } },
            { time: '05:00', slot: { temp: -1, rain: 0, wind: 8 } }
          ]
        },
        { // day 1: severe (rain 90, gusts 60, cold -6)
          actualHigh: 10, actualLow: -6, weekday: 'Wed', start: { condition: 'Storm' },
          hourly: [
            { time: '06:00', slot: { temp: -6, rain: 0, wind: 60 } },
            { time: '12:00', slot: { temp: 4, rain: 90, wind: 25 } },
            { time: '18:00', slot: { temp: 2, rain: 50, wind: 15 } }
          ]
        },
        { // day 2: no hazards
          actualHigh: 21, actualLow: 8, weekday: 'Thu', start: { condition: 'Clear' },
          hourly: [
            { time: '09:00', slot: { temp: 12, rain: 0, wind: 5 } },
            { time: '15:00', slot: { temp: 21, rain: 0, wind: 8 } }
          ]
        }
      ]
    };
    const context = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot, { weather: hazWeather });
    // Day 0: yellow badge visible with a tooltip.
    const haz0 = slot.querySelector('[data-bind="fc-haz-0"]');
    t.assert(!!haz0 && haz0.hidden === false && haz0.classList.contains('yellow'),
      'day 0 (medium) shows a yellow hazard badge');
    t.assert(!!haz0 && /Heavy rain/.test(haz0.getAttribute('title') || ''),
      'day 0 tooltip lists the detected hazard');
    // Day 1: red badge.
    const haz1 = slot.querySelector('[data-bind="fc-haz-1"]');
    t.assert(!!haz1 && haz1.hidden === false && haz1.classList.contains('red'),
      'day 1 (severe) shows a red hazard badge');
    t.assert(!!haz1 && /Freezing low/.test(haz1.getAttribute('title') || ''),
      'day 1 tooltip lists the freezing low hazard');
    // Day 2: no badge.
    const haz2 = slot.querySelector('[data-bind="fc-haz-2"]');
    t.assert(!!haz2 && haz2.hidden === true, 'day 2 (clear) keeps the hazard badge hidden');
    // Hero warning (user request): today (day 0, medium) shows the same
    // unified yellow ⚠ on the hero strip + tints the rain sub line yellow.
    const heroWarn = slot.querySelector('[data-bind="fc-hero-warn"]');
    t.assert(!!heroWarn && heroWarn.hidden === false && heroWarn.classList.contains('yellow'),
      'hero shows a yellow hazard warning when today has medium hazards');
    t.assert(!!heroWarn && /Heavy rain/.test(heroWarn.getAttribute('title') || ''),
      'hero warning tooltip lists the hazard + time');
    const heroSub = slot.querySelector('[data-bind="fc-hero-sub"]');
    t.assert(heroSub && /fc-rain-yellow/.test(heroSub.getAttribute('class') || ''),
      'hero rain sub tints yellow for a medium hazard');
    // Rain color-grading (user request): the day-card rain read tints with
    // the day severity — yellow on day 0, red on day 1, default on day 2.
    const rain0 = slot.querySelector('[data-bind="fc-rain-0"]');
    const rain1 = slot.querySelector('[data-bind="fc-rain-1"]');
    const rain2 = slot.querySelector('[data-bind="fc-rain-2"]');
    t.assert(rain0 && /fc-rain-yellow/.test(rain0.getAttribute('class') || ''), 'day 0 rain tinted yellow');
    t.assert(rain1 && /fc-rain-red/.test(rain1.getAttribute('class') || ''), 'day 1 rain tinted red');
    t.assert(!(rain2 && /fc-rain-/.test(rain2.getAttribute('class') || '')), 'day 2 rain keeps the default color');
    const hazChip = slot.querySelector('[data-bind="fc-haz-chip"]');
    t.assert(!!hazChip && hazChip.hidden === false && hazChip.classList.contains('show'), 'hazard chip is shown');
    t.assert(hazChip.classList.contains('yellow'), 'hazard chip severity is yellow');
    t.assert(hazChip.textContent.includes('⚠️ 3'), 'hazard chip shows ⚠️ 3 badge text');
    // No-hazard hero keeps the warning hidden.
    const clearWeather = {
      current: { temp: 20, condition: 'Clear' },
      days: [{
        actualHigh: 24, actualLow: 10, weekday: 'Fri', start: { condition: 'Clear' },
        hourly: [{ time: '12:00', slot: { temp: 22, rain: 0, wind: 5 } }]
      }]
    };
    const ctx2 = buildSandbox({ keyAvailable: true, storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) } });
    vm.runInContext(stripEsm(source), ctx2.sandbox);
    const slot2 = buildMockSlot();
    ctx2.sandbox.window.mountForecastWidget(slot2, { weather: clearWeather });
    const heroWarn2 = slot2.querySelector('[data-bind="fc-hero-warn"]');
    t.assert(!!heroWarn2 && heroWarn2.hidden === true, 'hero warning stays hidden on a clear day');
    const hazChip2 = slot2.querySelector('[data-bind="fc-haz-chip"]');
    t.assert(!!hazChip2 && hazChip2.hidden === true, 'hazard chip stays hidden on a clear day');
  });

  await tester.group('configured key keeps live rendering path', (t) => {
    const context = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot, { weather: LIVE_WEATHER });
    t.assert(!slot._innerHTML.includes('data-forecast-demo'), 'live data does not carry demo state');
    t.assert(slot.querySelector('[data-bind="fc-meta"]').textContent === 'Live data', 'live badge is shown');
    t.assert(slot.querySelector('[data-bind="fc-hero-temp"]').textContent === '17°', 'live temperature is rendered');
  });

  await tester.group('location + updated-at meta line renders and hydrates', (t) => {
    // User request: the card shows WHERE the forecast is for + when it was
    // refreshed (location · updated at) under the day cards.
    const context = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        user_location_name: 'Sierra Nevada',
      },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot, { weather: LIVE_WEATHER });
    t.assert(slot._innerHTML.includes('fc-meta-line'), 'template carries the fc-meta-line footer');
    t.assert(slot.querySelector('[data-bind="fc-meta-loc"]').textContent === 'Sierra Nevada',
      'meta line shows the location name (got "' + slot.querySelector('[data-bind="fc-meta-loc"]').textContent + '")');
    t.assert(/^\d{2}:\d{2}$/.test(slot.querySelector('[data-bind="fc-meta-time"]').textContent || ''),
      'meta line shows an updated-at HH:MM time');
  });

  await tester.group('full widget header meta: Updated / no-weather badge + ⟳ refresh button (user request)', (t) => {
    // User request: the header badge now shows WHEN the shown forecast was
    // last updated — or an explicit "No forecast for this location" note for
    // waypoints that have no weather — and the header carries a ⟳ refresh
    // button. The location name moved into the pills; no hero meta-row.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    t.assert(!/\.fcf-meta-row\{/.test(fullSrc) && !/class=\"fcf-meta-row\"/.test(fullSrc),
      'no fcf-meta-row chrome under the hero (badge lives in the header)');
    t.assert(/\.fcf-refresh-btn\{/.test(fullSrc) && /data-fcf-refresh/.test(fullSrc),
      '⟳ refresh button CSS + data hook ship in the header');
    t.assert(/fcf-meta-status/.test(fullSrc) && /fcf-meta-nodata/.test(fullSrc),
      'Updated-time + no-weather badge states ship');
    t.assert(/widget\.forecastFull\.noWeather/.test(fullSrc),
      'no-weather copy is a localized key');
    t.assert(/fcf-loc-pill\{[^}]*margin:0;/.test(fullSrc),
      'location pills neutralize the legacy button margin-top:25px leak');
    const hMatch = fullSrc.match(/function\s+_fcfHeaderMeta/);
    t.assert(!!hMatch, 'header meta built by the shared _fcfHeaderMeta helper');
    t.assert(/plugin-demo-badge/.test(fullSrc) || /w-meta/.test(fullSrc),
      'header meta still renders the demo / status badge');
    t.assert(/refreshForecastFullWidget/.test(fullSrc),
      'refreshForecastFullWidget hook defined + exported');
  });

  await tester.group('full widget location pills: scrollable pill grid + Updated/no-weather header badge', (t) => {
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    t.assert(/fcf-loc-pills/.test(fullSrc) && /data-fcf-loc/.test(fullSrc),
      'location bar is a scrollable pill grid with per-pill hooks');
    t.assert(/overflow-x:auto/.test(fullSrc.match(/fcf-loc-pills\{[^}]*\}/) ? fullSrc.match(/fcf-loc-pills\{[^}]*\}/)[0] : ''),
      'pill grid scrolls horizontally instead of wrapping');
    const context = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        user_location_name: 'Sierra',
        td_shell_designer_draft: JSON.stringify({ destinations: [{ name: 'Pass' }, { name: 'Summit' }] }),
      },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    vm.runInContext(stripEsm(fullSrc), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastFull(slot, {
      weather: { current: { temp: 15, condition: 'Clear' }, days: [{ actualHigh: 20, actualLow: 10, weekday: 'Thu', start: { condition: 'Clear' }, hourly: [] }] },
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Sierra' },
    });
    const pills = slot.querySelectorAll('.fcf-loc-pill');
    t.assert(pills.length === 3, 'base + two draft waypoints render as pills (got ' + pills.length + ')');
    t.assert(pills[0].getAttribute('aria-pressed') === 'true' && pills[1].getAttribute('aria-pressed') === 'false',
      'base pill is selected by default');
    const meta = slot.querySelector('.w-meta');
    t.assert(!!meta && /fcf-meta-status/.test(slot._innerHTML) && /Updated \d{2}:\d{2}/.test(slot._innerHTML),
      'live base badge shows the Updated time');
    // Click a waypoint → no-weather badge + pressed state moves.
    pills[1].click();
    t.assert(pills[0].getAttribute('aria-pressed') === 'false' && pills[1].getAttribute('aria-pressed') === 'true',
      'clicking a waypoint pill moves the pressed state');
    t.assert(/No forecast for this location/.test(meta.textContent || ''), 'waypoint → no-weather badge');
    // Click back to base → Updated badge restored.
    pills[0].click();
    t.assert(pills[0].getAttribute('aria-pressed') === 'true', 'base pill pressed again');
    t.assert(/Updated/.test(meta.textContent || ''), 'base → Updated badge restored');
    // The ⟳ refresh button ships in the live header and clicks without error.
    const refreshBtn = slot.querySelector('[data-fcf-refresh]');
    t.assert(!!refreshBtn && /aria-label="Refresh forecast"/.test(slot._innerHTML),
      '⟳ refresh button in the header with localized label');
    slot.dispatchClick(refreshBtn);
  });

  await tester.group('full widget trend curve: degree-labeled chart inside the trend shell (mockup 1:1)', (t) => {
    // The finalized mockup replaces the old unlabeled band chart with a
    // degree-labeled curve: dashed gridlines at low/mid/high with ° labels,
    // an amber hourly-temp curve, colored day high/low dots with values and
    // a legend — all inside the shared bordered module shell.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    t.assert(!/\.fcf-trend-wrap\{/.test(fullSrc), 'legacy .fcf-trend-wrap rule is gone');
    t.assert(/\.fcf-module\{[^}]*border-radius:10px/.test(fullSrc),
      'module shells share the rounded bordered chrome (.fcf-module)');
    t.assert(/fcf-metrics-shell/.test(fullSrc) && /fcf-hourly-shell/.test(fullSrc)
      && /fcf-trend-shell/.test(fullSrc),
      'Day Telemetry / Hourly / Trend each render inside their own shell class');
    t.assert(/\.fcf-trend-svg\{/.test(fullSrc) && /\.fcf-trend-key\{/.test(fullSrc),
      'trend chart + legend CSS shipped');
    t.assert(/stroke-dasharray="3,4"/.test(fullSrc), 'chart draws dashed degree gridlines');
    t.assert(/font-size="10"/.test(fullSrc) && /text-anchor="end"/.test(fullSrc),
      'gridlines carry ° labels readable off the curve');
    t.assert(/valDot\(hiI, '#f59e0b'\)/.test(fullSrc) && /valDot\(loI, '#60a5fa'\)/.test(fullSrc),
      'day high/low points render colored value dots');
    t.assert(/trendHourly/.test(fullSrc) && /trendHigh/.test(fullSrc) && /trendLow/.test(fullSrc),
      'trend legend entries are localized keys (Hourly Temp / Day High / Day Low)');
  });

  await tester.group('demo forecast days keep sunrise/sunset for the full panel metric cells', (t) => {
    // User report: Forecast Detail showed '--' for Sunrise/Sunset. The
    // demo builder dropped the sun times when mapping service days and the
    // pure-fallback path had none — both now preserve/derive them so the
    // full panel's metric cells always render.
    const src = fs.readFileSync(path.join(__dirname, 'ForecastWidget.mjs'), 'utf8');
    t.assert(/sunrise: d\.sunrise \|\| null,/.test(src) && /sunset: d\.sunset \|\| null,/.test(src),
      'mapped demo days preserve the service-provided sunrise/sunset');
    t.assert(/sunrise: '06:00',\s*sunset: '20:00'/.test(src),
      'pure-fallback demo days derive deterministic sunrise/sunset (06:00 / 20:00)');
  });

  await tester.group('full widget does NOT mount the shared Conditions Preview card', (t) => {
    // User request: the Forecast Full right panel must not show the
    // #td-forecast-env Conditions card — the deep-dive forecast is the
    // weather detail surface; conditions live in the Trip Designer + Briefing.
    // The widget neither mounts the window.ConditionsPreview bridge nor
    // emits the swap-in marker / surface uid.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    t.assert(!/window\.ConditionsPreview\.mount/.test(fullSrc),
      'full widget does NOT mount the shared ConditionsPreview bridge');
    t.assert(!/data-conditions-preview="1"/.test(fullSrc),
      'full widget emits no data-conditions-preview swap-in marker');
    t.assert(!/uid:\s*'td-forecast-env'/.test(fullSrc),
      'no td-forecast-env surface uid (no Conditions card id collision surface)');
    t.assert(!/function _conditionsState/.test(fullSrc),
      'the dead _conditionsState helper is removed');
  });

  await tester.group('full widget selects a day and renders every hourly record', (t) => {
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    t.assert(/fcf-hourly-grid/.test(fullSrc), 'full widget uses a responsive hourly detail grid');
    t.assert(/\.fcf-hourly-grid\{[^}]*display:flex;[^}]*overflow-x:auto;/.test(fullSrc),
      'hourly detail stays on one horizontal row and scrolls instead of wrapping');
    t.assert(/\.fcf-hour-card\{[^}]*flex:0 0 78px;/.test(fullSrc),
      'hour cards keep the mockup strip width in the horizontal row');
    t.assert(/data-fcf-hour-count/.test(fullSrc), 'hourly detail records its rendered item count');
    t.assert(/data-fcf-hour-scroll/.test(fullSrc), 'each hourly strip carries a scroll-cue hook');
    t.assert(/fcf-hs-btn/.test(fullSrc), 'hourly strips ship the right-edge scroll chevron');
    t.assert(/data-fcf-day-tab/.test(fullSrc) && /aria-selected/.test(fullSrc),
      'day tabs expose the initial selected state');
    t.assert(/data-fcf-day-detail/.test(fullSrc) && /removeAttribute\('hidden'\)/.test(fullSrc),
      'selecting a day reveals its detail panel');
    t.assert(/for \(var i = 0; i < hours\.length; i\+\+\)/.test(fullSrc) && /data-fcf-hour-count/.test(fullSrc),
      'hourly renderer does not sample or skip records');
    t.assert(/widget\.forecastFull\.hourlyTitle/.test(fullSrc) && /widget\.forecastFull\.hourlyEmpty/.test(fullSrc),
      'hourly detail has localized title and empty-state copy');

    const fullDays = [0, 1].map(function (dayIndex) {
      return {
        weekday: dayIndex === 0 ? 'Thu' : 'Fri',
        actualHigh: 20 + dayIndex,
        actualLow: 10 + dayIndex,
        start: { condition: 'Clear' },
        hourly: Array.from({ length: 24 }, function (_, hour) {
          return {
            time: String(hour).padStart(2, '0') + ':00',
            slot: { temp: 10 + hour, rain: hour, wind: 5 + hour, humidity: 60 + hour, condition: 'Clear' },
          };
        }),
      };
    });
    const context = buildSandbox({ keyAvailable: true });
    vm.runInContext(stripEsm(source), context.sandbox);
    vm.runInContext(stripEsm(fullSrc), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastFull(slot, {
      weather: { current: { temp: 15, condition: 'Clear' }, days: fullDays },
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    const todayTab = slot.innerHTML.match(/<button type="button" id="fcf-day-tab-0"[^>]+>/);
    t.assert(todayTab && /aria-selected="true"/.test(todayTab[0]),
      'today tab is selected on initial render');
    t.assert(slot.innerHTML.indexOf('data-fcf-day-detail="0"') !== -1 &&
      slot.innerHTML.indexOf('data-fcf-day-detail="1"') !== -1,
      'all day detail panels are rendered for tab navigation');
    t.assert(slot.innerHTML.indexOf('data-fcf-day-detail="1" hidden') !== -1,
      'non-selected day detail is hidden on initial render');
    t.assert(slot.innerHTML.indexOf('data-fcf-hour-count="24"') !== -1,
      'selected day renders all 24 hourly records');
    t.assert(slot.innerHTML.indexOf('00:00') !== -1 && slot.innerHTML.indexOf('23:00') !== -1,
      'hourly detail includes the first and last available hours');
    t.assert(slot.innerHTML.indexOf('20 km/h') !== -1, 'hourly detail includes per-hour wind values');
    t.assert(slot.innerHTML.indexOf('83%') !== -1,
      'day telemetry shows the day-max humidity (server-provided metric)');
    t.assert(slot.innerHTML.indexOf('fcf-now') === -1,
      'ambient now-strip removed — the selected-day hero carries current conditions');
    t.assert(slot.innerHTML.indexOf('Rain Peak') !== -1 && slot.innerHTML.indexOf('Wind / Gusts') !== -1 &&
      slot.innerHTML.indexOf('Humidity') !== -1 && slot.innerHTML.indexOf('Cloud Cover') !== -1,
      'day telemetry grid is exactly the server-provided 2×2 (rain/wind/humidity/clouds)');
    t.assert(slot.innerHTML.indexOf('UV Index') === -1 && slot.innerHTML.indexOf('Pressure') === -1,
      'no UV/pressure cells — the server payload carries neither');
    // Temp color grading (user request): 5-day tab highs/lows, the selected
    // hero range and the hourly card temps each carry a .fcf-grade-* class,
    // backed by the same freezing→hot palette as the compact widget.
    t.assert(slot.innerHTML.indexOf('class="hi fcf-grade-') !== -1 && slot.innerHTML.indexOf('class="lo fcf-grade-') !== -1,
      'day-tab + hero high/low values carry temp grade classes');
    t.assert(slot.innerHTML.indexOf('fcf-h-temp fcf-grade-') !== -1,
      'hourly card temps carry temp grade classes');
    t.assert(fullSrc.indexOf('.fcf-grade-freezing{color:#7dd3fc}') !== -1 &&
      fullSrc.indexOf('.fcf-grade-hot{color:#f87171}') !== -1,
      'grade palette ships in the panel stylesheet');

    const tabs = slot.querySelectorAll('[data-fcf-day-tab]');
    const panels = slot.querySelectorAll('[data-fcf-day-detail]');
    t.assert(tabs.length === 2 && panels.length === 2, 'renders two tabs and two detail panels');
    tabs[1].click();
    t.assert(tabs[1].getAttribute('aria-selected') === 'true' && tabs[0].getAttribute('aria-selected') === 'false',
      'clicking a day tab selects only that day');
    t.assert(panels[1].getAttribute('hidden') === null && panels[0].getAttribute('hidden') !== null,
      'clicking a day tab shows only the selected day detail');
  });

  await tester.group('past trip does not show the future outside-forecast warning', (t) => {
    const now = new Date();
    now.setHours(12, 0, 0, 0);
    const yesterday = new Date(now.getTime() - 86400000);
    const todayDt = Math.floor(now.getTime() / 1000);
    const pastDraft = JSON.stringify({
      origin: 'Mock City',
      startDate: dateToLocalISO(yesterday),
      durationDays: 1,
    });
    const context = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        td_shell_designer_draft: pastDraft,
      },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot, {
      weather: {
        current: { temp: 15, condition: 'Clear' },
        days: [{ dt: todayDt, actualHigh: 20, actualLow: 10, start: { condition: 'Clear' }, hourly: [] }],
      },
    });
    const note = slot.querySelector('[data-bind="fc-trip-note"]');
    t.assert(note && note.hidden === true,
      'a trip that started before the forecast does not show the future outside warning');
    t.assert(!((slot.querySelector('[data-bind="fc-trip-note-text"]') || {}).textContent || '').includes('beyond'),
      'past trip copy does not say it is beyond the forecast');
  });

  await tester.group('full widget hazards section + trip-range highlight', (t) => {
    // User request: the FULL forecast shows a per-day hazards section (with
    // the hazard time) using the unified red/yellow system, plus the same
    // trip day-range highlight as the compact widget.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    t.assert(fullSrc.indexOf("import { _buildDemoWeather, _readTripWindow } from '/js/widgets/ForecastWidget.mjs'") !== -1,
      'full widget imports the shared trip-window resolver (_readTripWindow)');
    t.assert(fullSrc.indexOf("import { forecastDayHazard } from '/js/widgets/WeatherTimelineWidget.mjs'") !== -1,
      'full widget imports the unified hazard helper (forecastDayHazard)');
    t.assert(/function _buildHazards/.test(fullSrc), 'full widget defines the hazards-section builder');
    t.assert(/function _wireHazards/.test(fullSrc), 'full widget wires the hazard tap actions');
    t.assert(/function _scheduleForecastReminder/.test(fullSrc), 'full widget schedules reminders via NotificationCenter');
    t.assert(/function _addForecastToCalendar/.test(fullSrc), 'full widget adds hazards to the calendar');
    t.assert(/globalExecuteCalendarAdd/.test(fullSrc), 'calendar action uses the canonical globalExecuteCalendarAdd seam');
    t.assert(/_buildHazards\(wx, i\)/.test(fullSrc), 'hazards are scoped to the selected day detail');
    // Per-day unified red/yellow cards with a severity tag, the hazard time
    // + actions (mockup card layout; the old flat row is gone).
    t.assert(/\.fcf-haz-card\{/.test(fullSrc), 'hazard card chrome shipped (fcf-haz-card)');
    t.assert(/\.fcf-haz-card\.red\{/.test(fullSrc), 'severe hazards get the red card variant');
    t.assert(/fcf-haz-sev/.test(fullSrc), 'hazard cards carry the severity tag');
    t.assert(/fcf-haz-time/.test(fullSrc), 'hazard cards carry the time');
    t.assert(/data-fcf-haz-remind/.test(fullSrc) && /data-fcf-haz-cal/.test(fullSrc),
      'hazard cards expose Remind + Add-to-calendar actions');
    // Regression (user report: "add to calendar doesn't work"): the action
    // buttons sit in .fcf-haz-actions, a SIBLING of the data-holding
    // .fcf-haz-item, so closest('.fcf-haz-item') from the button found
    // nothing. Both actions must resolve the item through the owning card.
    t.assert(/function _hazItemForAction/.test(fullSrc) && /_hazItemForAction\(remind\)/.test(fullSrc)
      && /_hazItemForAction\(cal\)/.test(fullSrc),
      'hazard action buttons resolve their item via the shared card helper');
    t.assert(/closest\(['\"]\.fcf-haz-card['\"]\)/.test(fullSrc)
      && /querySelector\(['\"]\.fcf-haz-item['\"]\)/.test(fullSrc),
      'card helper walks to the card then queries the sibling item');
    // Trip-range highlight: the green tint stays on in-range day tabs, but
    // the 🎒 backpack chip + Trip-day labels were removed from the panel
    // (user request — icon and label both).
    t.assert(/\.fcf-day-tab\.trip\{/.test(fullSrc), 'day-tab trip tint CSS shipped');
    t.assert(!/fcf-trip-chip/.test(fullSrc) && !/fcf-day-trip/.test(fullSrc),
      'trip backpack chip + trip-day label markup/CSS fully removed');
    t.assert(fullSrc.indexOf('🎒') === -1, 'no backpack emoji markers anywhere in the panel');
    t.assert(/\.fcf-day-tab-haz/.test(fullSrc), 'day-tab hazard badge CSS shipped');
    t.assert(/_hazardBadge\(haz, 'fcf-day-tab-haz'\)/.test(fullSrc), 'day-tab hazard badge shows the hazard state');
    // Demo pre-check (user request: hazards missing in Forecast Detail):
    // with the provider key unavailable the panel renders the shared demo
    // forecast (same per-location scenario as the compact widget — which
    // can carry hazards) instead of fetching the server's 'clear' mock.
    t.assert(/function _isWeatherDemo/.test(fullSrc),
      'full widget defines the demo-mode pre-check (_isWeatherDemo)');
    t.assert(/if \(_isWeatherDemo\(\)\)/.test(fullSrc),
      'mount pre-checks demo mode before the RPC fetch');
  });

  await tester.group('full widget detail modules: shells, fold ids, sun meta, hazards-only-when-present, trip legend', (t) => {
    // The finalized mockup layout: three bordered module shells per day
    // (Day Telemetry 2×2, Hourly Telemetry, Temperature Trend Curve), each
    // with a real fold button inside its h2; hazards render ONLY when the
    // selected day has alerts; trip days keep the green tint + legend.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    t.assert(/function _moduleShell/.test(fullSrc) && /fcf-fold-btn/.test(fullSrc)
      && /aria-controls/.test(fullSrc),
      'module shells are built through one foldable-shell helper (aria-controls)');
    t.assert(/fcf-fold-body/.test(fullSrc) && /aria-expanded=\"true\"/.test(fullSrc),
      'fold bodies ship expanded by default (aria-expanded=true)');

    const moduleDays = [0, 1].map(function (dayIndex) {
      return {
        weekday: dayIndex === 0 ? 'Thu' : 'Fri',
        actualHigh: 20 + dayIndex,
        actualLow: 10 + dayIndex,
        start: { condition: 'Clear' },
        sunrise: '07:42',
        sunset: '20:31',
        hourly: Array.from({ length: 8 }, function (_, hour) {
          return {
            time: String(hour + 6).padStart(2, '0') + ':00',
            slot: { temp: 10 + hour, rain: 0, wind: 5 + hour, humidity: 55, clouds: 20, condition: 'Clear' },
          };
        }),
      };
    });
    const ctxM = buildSandbox({ keyAvailable: true });
    vm.runInContext(stripEsm(source), ctxM.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctxM.sandbox);
    const slotM = buildMockSlot();
    ctxM.sandbox.window.mountForecastFull(slotM, {
      weather: { current: { temp: 15, condition: 'Clear' }, days: moduleDays },
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    const shells = ['fcf-metrics-shell', 'fcf-hourly-shell', 'fcf-trend-shell'];
    shells.forEach(function (cls) {
      const hits = (slotM.innerHTML.match(new RegExp('class=\"[^"]*' + cls.replace(/[-]/g, '\\-') + '[^"]*\"', 'g')) || []).length;
      t.assert(hits === 2, cls + ' renders once per day detail (got ' + hits + ')');
    });
    const foldIds = (slotM.innerHTML.match(/id="fcf-fold-[a-z]+-\d+"/g) || []);
    t.assert(foldIds.length === 6 && new Set(foldIds).size === 6,
      'each of the 3 modules × 2 days has its own unique fold-body id');
    t.assert(slotM.innerHTML.indexOf('🌅 07:42 · 🌇 20:31') !== -1,
      'Day Telemetry head carries the sunrise/sunset meta line');
    t.assert(slotM.innerHTML.indexOf('<section class="fcf-hazards"') === -1,
      'clear days render NO hazards section (hidden entirely, not an empty box)');
    t.assert(slotM.innerHTML.indexOf('Day High') !== -1 && slotM.innerHTML.indexOf('Day Low') !== -1,
      'trend legend renders under the curve');
    t.assert(slotM.innerHTML.indexOf('Green = Trip Days') === -1,
      'no trip legend without an active trip draft');

    // Hazards present → section + severity tag + count meta render (same
    // detection fixture as the hero-hazard group: rain + cold snap).
    const hazDays = [{
      actualHigh: 19, actualLow: -1, weekday: 'Tue', start: { condition: 'Rain' },
      sunrise: '07:42', sunset: '20:31',
      hourly: [
        { time: '08:00', slot: { temp: 8, rain: 70, wind: 42, humidity: 80, clouds: 90 } },
        { time: '14:00', slot: { temp: 19, rain: 5, wind: 10, humidity: 55, clouds: 30 } },
        { time: '05:00', slot: { temp: -1, rain: 0, wind: 8, humidity: 90, clouds: 95 } }
      ]
    }];
    const ctxH = buildSandbox({ keyAvailable: true });
    vm.runInContext(stripEsm(source), ctxH.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctxH.sandbox);
    const slotH = buildMockSlot();
    ctxH.sandbox.window.mountForecastFull(slotH, {
      weather: { current: { temp: 17, condition: 'Clear' }, days: hazDays },
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    t.assert(slotH.innerHTML.indexOf('<section class="fcf-hazards"') !== -1 &&
      slotH.innerHTML.indexOf('Weather Hazards &amp; Alerts') !== -1,
      'hazards section + header render when the day has alerts');
    t.assert(/(\d+) active alert/.test(slotH.innerHTML),
      'hazards head shows the active-alert count');
    t.assert(slotH.innerHTML.indexOf('<div class="fcf-haz-card yellow"') !== -1 &&
      slotH.innerHTML.indexOf('Caution') !== -1,
      'yellow hazard card carries the severity tag');
    t.assert(slotH.innerHTML.indexOf('fcf-haz-time') !== -1 &&
      slotH.innerHTML.indexOf('fcf-haz-act') !== -1 &&
      slotH.innerHTML.indexOf('data-fcf-haz-cal="1"') !== -1,
      'hazard card carries the time and the Calendar action (Remind is source-gated on the notifications plugin, so it stays a source-level pin)');

    // Trip legend + green tint: legend shows only with an active draft.
    const now0 = new Date();
    now0.setHours(12, 0, 0, 0);
    const tripDraft = JSON.stringify({
      origin: 'Mock City',
      startDate: dateToLocalISO(now0),
      durationDays: 2,
    });
    const ctxT = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        td_shell_designer_draft: tripDraft,
      },
    });
    vm.runInContext(stripEsm(source), ctxT.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctxT.sandbox);
    const slotT = buildMockSlot();
    const dtDay = function (i) { return Math.floor(new Date(now0.getTime() + i * 86400000).getTime() / 1000); };
    ctxT.sandbox.window.mountForecastFull(slotT, {
      weather: { current: {}, days: [0, 1, 2].map(function (i) {
        return { dt: dtDay(i), actualHigh: 20 + i, actualLow: 10 + i, weekday: 'Day', start: { condition: 'Clear' }, hourly: [{ time: '09:00', slot: { temp: 12, rain: 0, wind: 5 } }] };
      }) },
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    t.assert(slotT.innerHTML.indexOf('Green = Trip Days') !== -1,
      'trip legend renders above the tabs when the trip overlaps the window');
    t.assert(/class="fcf-day-tab trip"/.test(slotT.innerHTML),
      'in-trip day tabs keep the green trip tint');
    t.assert(slotT.innerHTML.indexOf('🎒') === -1 && slotT.innerHTML.indexOf('fcf-trip-chip') === -1,
      'trip days carry NO backpack icon or chip');
  });

  await tester.group('full widget demo pre-check: no-key renders demo without fetching', (t) => {
    // User request: the Forecast Detail panel showed no hazards while other
    // surfaces did — the panel fetched the server's 'clear' mock (never a
    // hazard) when the provider key was unavailable. It now mirrors the
    // compact widget: no key → shared demo forecast (same scenario
    // resolution → same hazards), no RPC.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    const loc = JSON.stringify({ lat: 40.4, lon: -3.7 });
    // (a) No key → demo pre-check short-circuits before cachedRpc.
    const ctxDemo = buildSandbox({ keyAvailable: false, storage: { user_location_coords: loc } });
    // Full widget imports _buildDemoWeather/_readTripWindow from the compact
    // widget — inline the compact source (timeline module inside) so the demo
    // render runs the REAL builders instead of a stripped-import ReferenceError.
    vm.runInContext(stripEsm(source), ctxDemo.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctxDemo.sandbox);
    ctxDemo.sandbox.window.cachedRpc = function () {
      ctxDemo.calls.push({ type: 'rpc' });
      return Promise.resolve({ current: {}, days: [] });
    };
    const slotD = buildMockSlot();
    ctxDemo.sandbox.window.mountForecastFull(slotD, {});
    t.assert(!ctxDemo.calls.some((c) => c.type === 'rpc'),
      'no key: mount renders the demo forecast without fetching');
    t.assert(slotD.innerHTML.indexOf('Demo data') !== -1,
      'no key: demo badge rendered');
    t.assert(slotD.innerHTML.indexOf('plugin-demo-badge') !== -1 &&
      slotD.innerHTML.indexOf('data-gp-action="demo-api-keys"') !== -1,
      'no key: the canonical plugin-demo-badge (data-gp-action deep-link) is used');
    t.assert(slotD.innerHTML.indexOf('fcf-demo-notice') === -1,
      'no key: the legacy fcf-demo-notice body banner is removed');
    // (b) Key present → the live fetch path is used.
    const ctxLive = buildSandbox({ keyAvailable: true, storage: { user_location_coords: loc } });
    vm.runInContext(stripEsm(source), ctxLive.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctxLive.sandbox);
    ctxLive.sandbox.window.cachedRpc = function () {
      ctxLive.calls.push({ type: 'rpc' });
      return Promise.resolve({ current: {}, days: [] });
    };
    const slotL = buildMockSlot();
    ctxLive.sandbox.window.mountForecastFull(slotL, {});
    t.assert(ctxLive.calls.some((c) => c.type === 'rpc'),
      'key present: mount fetches via cachedRpc');
  });

  await tester.group('valid key + live-fetch failure ⇒ explicit error state, never demo (user rule)', (t) => {
    // User rule: with a valid key we must show REAL data or an explicit
    // failure state — we CANNOT show mock/demo data. The demo pre-check
    // returns early only when the key is missing, so a failed/empty/silently
    // mock live fetch (key present) must render the live-error card.
    const loc = JSON.stringify({ lat: 40.4, lon: -3.7 });
    // (a) Compact widget: key present + RPC resolves EMPTY → error state.
    const ctxEmpty = buildSandbox({ keyAvailable: true, storage: { user_location_coords: loc } });
    vm.runInContext(stripEsm(source), ctxEmpty.sandbox);
    ctxEmpty.sandbox.window.cachedRpc = function () {
      ctxEmpty.calls.push({ type: 'rpc' });
      return Promise.resolve({ current: {}, days: [] });
    };
    const slotEmpty = buildMockSlot();
    ctxEmpty.sandbox.window.mountForecastWidget(slotEmpty);
    return Promise.resolve().then(function () { return Promise.resolve(); }).then(function () {
      t.assert(slotEmpty._innerHTML.indexOf('fc-live-error') !== -1,
        'empty live fetch with a key renders the explicit error card');
      t.assert(slotEmpty._innerHTML.indexOf('No sample data is shown') !== -1,
        'error card states no sample data is shown');
      t.assert(slotEmpty._innerHTML.indexOf('data-fc-live-retry') !== -1,
        'error card offers a Retry action');
      t.assert(slotEmpty.querySelector('[data-bind="fc-day-0"]') === null,
        'keyed failure renders no demo day cards');
      t.assert(slotEmpty.getAttribute('data-forecast-demo') === null,
        'keyed failure never marks the demo state');

      // (b) Compact widget: key present + RPC REJECTS → error state too.
      const ctxRej = buildSandbox({ keyAvailable: true, storage: { user_location_coords: loc } });
      vm.runInContext(stripEsm(source), ctxRej.sandbox);
      ctxRej.sandbox.window.cachedRpc = function () {
        ctxRej.calls.push({ type: 'rpc' });
        return Promise.reject(new Error('network down'));
      };
      const slotRej = buildMockSlot();
      ctxRej.sandbox.window.mountForecastWidget(slotRej);
      return Promise.resolve().then(function () { return Promise.resolve(); }).then(function () {
        t.assert(slotRej._innerHTML.indexOf('fc-live-error') !== -1,
          'rejected live fetch with a key renders the explicit error card');
        t.assert(slotRej.querySelector('[data-bind="fc-day-0"]') === null &&
          slotRej.getAttribute('data-forecast-demo') === null,
          'keyed rejection NEVER falls back to demo data');

        // (c) No key-status seam (indeterminate sandbox) + failed fetch keeps
        // the honest demo fallback (demo template, not a dead error card).
        const ctxNoSeam = buildSandbox({ storage: { user_location_coords: loc } });
        vm.runInContext(stripEsm(source), ctxNoSeam.sandbox);
        ctxNoSeam.sandbox.window.cachedRpc = function () {
          return Promise.resolve({ current: {}, days: [] });
        };
        const slotNoSeam = buildMockSlot();
        ctxNoSeam.sandbox.window.mountForecastWidget(slotNoSeam);
        return Promise.resolve().then(function () { return Promise.resolve(); }).then(function () {
          const metaNoSeam = slotNoSeam.querySelector('[data-bind="fc-meta"]');
          t.assert(slotNoSeam.getAttribute('data-forecast-demo') === 'unavailable',
            'no key seam: failed fetch keeps the labeled demo fallback');
          t.assert(metaNoSeam && metaNoSeam.textContent === 'Demo data',
            'no key seam: demo badge reads Demo data (got "' + (metaNoSeam && metaNoSeam.textContent) + '")');

          // (d) Full widget: key present + RPC empty → explicit error card.
          const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
          const ctxFull = buildSandbox({ keyAvailable: true, storage: { user_location_coords: loc } });
          vm.runInContext(stripEsm(source), ctxFull.sandbox);
          vm.runInContext(stripEsm(fullSrc), ctxFull.sandbox);
          ctxFull.sandbox.window.cachedRpc = function () {
            ctxFull.calls.push({ type: 'rpc' });
            return Promise.resolve({ current: {}, days: [] });
          };
          const slotFull = buildMockSlot();
          ctxFull.sandbox.window.mountForecastFull(slotFull, {});
          return Promise.resolve().then(function () { return Promise.resolve(); }).then(function () {
            t.assert(ctxFull.calls.some((c) => c.type === 'rpc'),
              'full widget: key present fetches via cachedRpc');
            t.assert(slotFull.innerHTML.indexOf('fcf-live-retry') !== -1,
              'full widget: empty live fetch renders the error card with Retry');
            t.assert(slotFull.innerHTML.indexOf('No sample data is shown') !== -1,
              'full widget: error card states no sample data is shown');
            t.assert(slotFull.innerHTML.indexOf('Demo data') === -1 &&
              slotFull.innerHTML.indexOf('plugin-demo-badge') === -1,
              'full widget: keyed failure NEVER shows the demo badge');
          });
        });
      });
    });
  });

  await tester.group('full widget hero carries the unified hazard badge + tooltip', (t) => {
    // User request: the Forecast Detail hero showed no hazard indicator
    // where the compact hero does. The hero now carries the same red/yellow
    // ⚠ as the compact widget when TODAY has hazards, with a tooltip
    // listing each hazard + its time (same forecastDayHazard detection as
    // the per-day chips + Hazards section).
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    // Source-level: selected-day hero badge derives from the unified helper.
    t.assert(/\.fcf-hero-warn\{/.test(fullSrc) && /\.fcf-hero-warn\.red\{/.test(fullSrc)
      && /\.fcf-hero-warn\.yellow\{/.test(fullSrc),
      'selected-day hero hazard badge CSS shipped (fcf-hero-warn red/yellow)');
    const heroFn = fullSrc.slice(fullSrc.indexOf('function _buildSelectedHero'), fullSrc.indexOf('function _buildSelectedHero') + 2600);
    t.assert(/_hazardForDay\(day\)/.test(heroFn) && /_hazardBadge\(haz/.test(heroFn),
      'selected-day hero derives its badge from forecastDayHazard');
    t.assert(/title=\"\' \+ _esc\(tip\)/.test(fullSrc),
      'hazard badge exposes the hazard tooltip (title + aria-label)');
    // Behavioral: mount the full panel with hazard weather.
    const hazWeather = {
      current: { temp: 17, condition: 'Clear' },
      days: [
        { actualHigh: 19, actualLow: -1, weekday: 'Tue', start: { condition: 'Rain' },
          hourly: [
            { time: '08:00', slot: { temp: 8, rain: 70, wind: 42 } },
            { time: '14:00', slot: { temp: 19, rain: 5, wind: 10 } },
            { time: '05:00', slot: { temp: -1, rain: 0, wind: 8 } }
          ] },
        { actualHigh: 10, actualLow: -6, weekday: 'Wed', start: { condition: 'Storm' },
          hourly: [
            { time: '06:00', slot: { temp: -6, rain: 0, wind: 60 } },
            { time: '12:00', slot: { temp: 4, rain: 90, wind: 25 } }
          ] }
      ]
    };
    const ctx = buildSandbox({ keyAvailable: true });
    vm.runInContext(stripEsm(source), ctx.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctx.sandbox);
    const slot = buildMockSlot();
    ctx.sandbox.window.mountForecastFull(slot, {
      weather: hazWeather,
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    const heroWarn = slot.querySelector('.fcf-hero-warn') || (() => {
      const m = /<span class="fcf-hero-warn ([a-z]+)" title="([^"]*)" aria-label="([^"]*)">⚠<\/span>/.exec(slot.innerHTML);
      return m ? {
        cls: m[1], title: m[2], aria: m[3],
        classList: { contains: (n) => m[1] === n },
        getAttribute: (n) => (n === 'title' ? m[2] : n === 'aria-label' ? m[3] : null),
      } : null;
    })();
    t.assert(!!heroWarn, 'hero renders the ⚠ hazard badge when today has hazards');
    t.assert(heroWarn && heroWarn.cls === 'yellow',
      'hero badge carries the medium severity tint (yellow), got ' + (heroWarn && heroWarn.cls));
    t.assert(heroWarn && /Heavy rain/.test(heroWarn.title),
      'hero badge tooltip lists the detected hazard');
    t.assert(heroWarn && /08:00/.test(heroWarn.title),
      'hero badge tooltip includes the hazard time');
    // Clear day → no hero badge.
    const clearWeather = {
      current: { temp: 17, condition: 'Clear' },
      days: [{ actualHigh: 19, actualLow: 10, weekday: 'Thu', start: { condition: 'Clear' },
        hourly: [{ time: '09:00', slot: { temp: 12, rain: 0, wind: 5 } }] }],
    };
    const ctx2 = buildSandbox({ keyAvailable: true });
    vm.runInContext(stripEsm(source), ctx2.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctx2.sandbox);
    const slot2 = buildMockSlot();
    ctx2.sandbox.window.mountForecastFull(slot2, {
      weather: clearWeather,
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    t.assert(slot2.innerHTML.indexOf('class="fcf-hero-warn') === -1,
      'clear day: hero renders without the hazard badge');
  });

  await tester.group('Spanish demo copy is localized', (t) => {
    const context = buildSandbox({ locale: 'es' });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot);
    t.assert(slot.querySelector('[data-bind="fc-meta"]').textContent === 'Datos de demo', 'Spanish demo label is rendered');
    t.assert(slot._innerHTML.indexOf('fc-demo-notice') === -1, 'Spanish demo state has no inline notice');
  });

  await tester.group('no trend chart ships (user request); hero temp theme-graded', (t) => {
    // User request: the whole temperature trend chart was removed from the
    // compact widget — no SVG builder, no chart div, no toggle (the mockup
    // 5-Day view has no trend band; the full-panel owns that surface).
    t.assert(!/fc-trend-toggle/.test(source), 'no trend-visibility toggle in the source');
    t.assert(!/fc-trend-chart/.test(source), 'no trend chart container in the source');
    t.assert(!/_buildTrendSvg/.test(source) && !/forecastTrendSvg/.test(source),
      'no trend SVG builder or window bridge ships');
    const context = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot);
    t.assert(slot._innerHTML.indexOf('fc-trend') === -1, 'populated template carries no trend chrome');
    t.assert(!slot.querySelector('.fc-trend-toggle') && !slot.querySelector('#fc-trend-chart'),
      'no trend nodes resolve in the populated DOM');
    // Live path: hero temp carries the theme grade class (17° → mild).
    const ctxLive = buildSandbox({ keyAvailable: true, storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) } });
    vm.runInContext(stripEsm(source), ctxLive.sandbox);
    const slotLive = buildMockSlot();
    ctxLive.sandbox.window.mountForecastWidget(slotLive, { weather: LIVE_WEATHER });
    const tempEl = slotLive.querySelector('[data-bind="fc-hero-temp"]');
    t.assert((tempEl.getAttribute('class') || '').indexOf('fc-grade-mild') !== -1,
      'hero temp carries the theme grade class (17° → fc-grade-mild)');
  });

  await tester.group('trip day-range: highlights in-window days + explains an outside start', (t) => {
    // User request: the forecast highlights the trip's day range and tells
    // the user when the start sits outside the forecast window.
    // Build a synthetic 4-day forecast whose days carry dt timestamps so
    // _readTripWindow can map them to calendar days.
    const day0 = new Date();
    day0.setHours(12, 0, 0, 0);
    const dt = function (i) { return Math.floor(new Date(day0.getTime() + i * 86400000).getTime() / 1000); };
    const TRIP_WEATHER = {
      current: { temp: 17, condition: 'Clear' },
      days: [0, 1, 2, 3].map(function (i) {
        return { dt: dt(i), actualHigh: 18 + i, actualLow: 8 + i, start: { condition: 'Clear' }, hourly: [] };
      }),
    };
    // Overlapping trip: start = now, duration 2 days → days 0 and 1 are in.
    const overlapDraft = JSON.stringify({
      origin: 'Mock City',
      startDate: dateToLocalISO(day0),
      durationDays: 2,
    });
    const ctxIn = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        td_shell_designer_draft: overlapDraft,
      },
    });
    vm.runInContext(stripEsm(source), ctxIn.sandbox);
    const slotIn = buildMockSlot();
    ctxIn.sandbox.window.mountForecastWidget(slotIn, { weather: TRIP_WEATHER });
    t.assert(slotIn.querySelector('[data-bind="fc-day-0"]').classList.contains('fc-day-trip'),
      'day 0 (trip start) is highlighted as in-trip');
    t.assert(slotIn.querySelector('[data-bind="fc-day-1"]').classList.contains('fc-day-trip'),
      'day 1 (second trip day) is highlighted as in-trip');
    t.assert(!slotIn.querySelector('[data-bind="fc-day-2"]').classList.contains('fc-day-trip'),
      'day 2 (day after the last trip day) is NOT highlighted — range is start → last day, not start → next morning');
    t.assert(!slotIn.querySelector('[data-bind="fc-day-3"]').classList.contains('fc-day-trip'),
      'day 3 (after the trip) is NOT highlighted');
    t.assert(slotIn.querySelector('[data-bind="fc-trip-0"]').hidden === false &&
      slotIn.querySelector('[data-bind="fc-trip-0"]').textContent === 'Trip',
      'in-trip day carries a Trip chip');
    const noteIn = slotIn.querySelector('[data-bind="fc-trip-note"]');
    t.assert(noteIn.hidden === false, 'trip note is visible when the forecast overlaps the trip');
    t.assert(!noteIn.classList.contains('fc-trip-note--outside'),
      'overlapping trip does NOT use the outside-warning style');
    t.assert(/Trip:/.test(slotIn.querySelector('[data-bind="fc-trip-note-text"]').textContent || ''),
      'note states the trip day range');

    // Outside start: trip starts 10 days from now → all days unhighlighted
    // + the amber outside note.
    const far = new Date(day0.getTime() + 10 * 86400000);
    const outsideDraft = JSON.stringify({
      origin: 'Mock City',
      startDate: dateToLocalISO(far),
      durationDays: 1,
    });
    const ctxOut = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        td_shell_designer_draft: outsideDraft,
      },
    });
    vm.runInContext(stripEsm(source), ctxOut.sandbox);
    const slotOut = buildMockSlot();
    ctxOut.sandbox.window.mountForecastWidget(slotOut, { weather: TRIP_WEATHER });
    t.assert(!slotOut.querySelector('[data-bind="fc-day-0"]').classList.contains('fc-day-trip'),
      'no day highlighted when the trip start is outside the forecast');
    const noteOut = slotOut.querySelector('[data-bind="fc-trip-note"]');
    t.assert(noteOut.hidden === false &&
      noteOut.classList.contains('fc-trip-note--outside'),
      'outside start shows the amber outside-warning note');

    // No draft → note hidden, no highlights.
    const ctxNone = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), ctxNone.sandbox);
    const slotNone = buildMockSlot();
    ctxNone.sandbox.window.mountForecastWidget(slotNone, { weather: TRIP_WEATHER });
    t.assert(slotNone.querySelector('[data-bind="fc-trip-note"]').hidden === true,
      'no trip note when there is no draft');
    t.assert(!slotNone.querySelector('[data-bind="fc-day-0"]').classList.contains('fc-day-trip'),
      'no highlight without a draft');

    // Quick trip (sub-day, e.g. a 2h loop): the range must collapse to the
    // single start day — 'Trip day: August 23', NOT 'Trip: August 23 –
    // August 24'. Matches the chip's formatStartRange (same-day → start
    // only). User request: chip says 'Quick Trip · 2h' but the note read
    // 'Trip: August 23 – August 24'.
    const quickDraft = JSON.stringify({
      origin: 'Mock City',
      startDate: dateToLocalISO(day0),
      durationDays: 2 / 24, // 2 hours
    });
    const ctxQuick = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        td_shell_designer_draft: quickDraft,
      },
    });
    vm.runInContext(stripEsm(source), ctxQuick.sandbox);
    const slotQuick = buildMockSlot();
    ctxQuick.sandbox.window.mountForecastWidget(slotQuick, { weather: TRIP_WEATHER });
    const quickNote = slotQuick.querySelector('[data-bind="fc-trip-note-text"]');
    t.assert(quickNote && /^Trip day:/.test(quickNote.textContent || ''),
      'quick trip note reads "Trip day: …" (single day), not a 2-day range');
    t.assert(quickNote && !/–/.test(quickNote.textContent || ''),
      'quick trip note has no en-dash range');
    t.assert(!slotQuick.querySelector('[data-bind="fc-day-1"]').classList.contains('fc-day-trip'),
      'quick trip highlights only the start day, not the next day');
  });

  await tester.group('stale-data hint (offline step 5): last-synced note appears on cached fallback', (t) => {
    // Offline / failed refresh → cachedRpc emits ('cached-rpc', 'stale-data')
    // for the method. The widget subscribes and shows "⚠️ last synced X ago".
    const bus = { _handlers: {}, on(pluginId, eventType, fn) { this._handlers[pluginId + '::' + eventType] = fn; } };
    const context = buildSandbox({
      keyAvailable: true,
      pluginEventBus: bus,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot, { weather: LIVE_WEATHER });
    const note = slot.querySelector('[data-bind="fc-stale-note"]');
    t.assert(note !== null, 'stale-note element is part of the live template');
    t.assert(note && note.hidden === true, 'stale-note starts hidden (fresh data)');
    t.assert(typeof bus._handlers['cached-rpc::stale-data'] === 'function',
      'widget subscribes to (cached-rpc, stale-data)');
    // Emit a stale event for the forecast method, ~2h ago → "2h ago".
    const ts = Date.now() - 2 * 3600 * 1000;
    bus._handlers['cached-rpc::stale-data']({ method: 'getWeatherForecast', ts, ttl: 21600 });
    const staleText = slot.querySelector('[data-bind="fc-stale-text"]');
    t.assert(note.hidden === false, 'stale-note becomes visible on a stale event');
    t.assert(/2h ago/.test(staleText.textContent),
      'stale note reads "last synced 2h ago" (got "' + staleText.textContent + '")');
    // A different method's stale event is ignored.
    note.hidden = true;
    bus._handlers['cached-rpc::stale-data']({ method: 'getAstroEventsData', ts, ttl: 43200 });
    t.assert(note.hidden === true, 'other methods\' stale events do not touch the forecast note');
  });

  await tester.group('mock scenarios are demo-only: a key always means live data (user request)', (t) => {
    // Even with a persisted dev scenario override, a valid key must produce
    // the Live data badge — the scenario only shapes the no-key demo path.
    const context = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        td_weather_mock_scenario: 'clear',
      },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot, { weather: LIVE_WEATHER });
    t.assert(slot.querySelector('[data-bind="fc-meta"]').textContent === 'Live data',
      'scenario override ignored with a key: badge stays Live data (got "'
      + slot.querySelector('[data-bind="fc-meta"]').textContent + '")');
    t.assert(!slot._innerHTML.includes('data-forecast-demo'),
      'keyed render never enters the demo path');
    // The live fetch must never ask the server for synthetic data — the
    // scenario is a demo-only concept.
    t.assert(stripEsm(source).indexOf('mockScenario') === -1,
      'live fetch no longer injects mockScenario into the RPC');
  });

  await tester.group('location set/clear re-renders the widget (user request)', (t) => {
    const listeners = [];
    const store = {
      _loc: { lat: 40.41, lon: -3.70, name: 'Madrid' },
      setLoc(loc) { this._loc = loc; },
      getHomeLocationFlat() {
        return this._loc ? { lat: this._loc.lat, lon: this._loc.lon, name: this._loc.name || '' } : null;
      },
      onChange(cb) { listeners.push(cb); return function () {}; },
    };
    const context = buildSandbox({ keyAvailable: true, globalLocationStore: store });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();

    // Live mount (explicit weather payload) registers exactly one
    // location subscription.
    context.sandbox.window.mountForecastWidget(slot, { weather: LIVE_WEATHER });
    t.assert(slot.innerHTML.indexOf('Live data') !== -1, 'live mount shows the Live data badge');
    t.assert(listeners.length === 1, 'mount registers one location subscription');

    // Refresh (⋯ menu / mock-scenario force-refresh) must reuse the same
    // subscription, not stack more.
    context.sandbox.window.refreshForecastWidget(slot, {});
    context.sandbox.window.refreshForecastWidget(slot, {});
    t.assert(listeners.length === 1, 'refresh does not stack location subscriptions');

    // Clearing the location emits a change → the widget re-renders into the
    // location-demo state instead of keeping stale data for the old spot.
    store.setLoc(null);
    (listeners[0] || function () {})();
    t.assert(slot.getAttribute('data-forecast-demo') === 'location',
      'clearing the location re-renders the widget into the location-demo state');
  });

  await tester.group('same-coords location broadcasts skip remount; a real move refetches (no flicker)', (t) => {
    // User report: "shows the real data, then flickers to empty, then real
    // data — too much refreshing". At boot the preferences sync restores the
    // SAME home coordinates and broadcasts location:changed with an empty
    // payload; every weather widget force-refreshed for zero change. The
    // widget must only remount when the coordinates actually changed.
    const listeners = [];
    const store = {
      _loc: { lat: 40.41, lon: -3.70, name: 'Madrid' },
      setLoc(loc) { this._loc = loc; },
      getHomeLocationFlat() {
        return this._loc ? { lat: this._loc.lat, lon: this._loc.lon, name: this._loc.name || '' } : null;
      },
      onChange(cb) { listeners.push(cb); return function () {}; },
    };
    const context = buildSandbox({ keyAvailable: true, globalLocationStore: store });
    vm.runInContext(stripEsm(source), context.sandbox);
    let rpcCalls = 0;
    let lastArgs = null;
    context.sandbox.window.cachedRpc = function () {
      rpcCalls += 1;
      lastArgs = Array.prototype.slice.call(arguments);
      return Promise.resolve({ current: { temp: 21, condition: 'Clear' }, days: [LIVE_WEATHER.days[0]] });
    };
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot, { weather: LIVE_WEATHER });
    t.assert(rpcCalls === 0, 'weather-prop mount renders without fetching');
    // Boot restore broadcast with unchanged coordinates → no remount.
    (listeners[0] || function () {})();
    t.assert(rpcCalls === 0, 'same-coords location:changed does not force a refetch');
    t.assert(slot.querySelector('[data-bind="fc-hero-temp"]').textContent === '17°',
      'same-coords broadcast keeps the rendered live content');
    // A REAL move to different coordinates → remount + one refetch.
    store.setLoc({ lat: 48.85, lon: 2.35, name: 'Paris' });
    (listeners[0] || function () {})();
    t.assert(rpcCalls === 1, 'real location change forces exactly one refetch');
    // Location-driven remounts go through NORMAL cache semantics — a warm
    // entry for those coords must HIT on restart, never bypass caches.
    t.assert(lastArgs && lastArgs[3] === false,
      'location-driven remount fetches WITHOUT forceRefresh (cache-first)');
    t.assert(lastArgs && !(lastArgs[4] && lastArgs[4].forceRefresh === true),
      'location-driven remount passes no forceRefresh opts');
    return Promise.resolve().then(function () { return Promise.resolve(); }).then(function () {
      t.assert(slot.querySelector('[data-bind="fc-hero-temp"]').textContent === '21°',
        'moved widget re-renders with the new location data');
    });
  });

  await tester.group('forced same-location refresh keeps content on screen until data lands (no empty flash)', (t) => {
    // The ⋯-menu / Retry refresh used to wipe the populated card back to
    // placeholders, so a forced network round trip flashed an empty state.
    // A forced refresh of an already-live same-location card must keep the
    // current data visible and swap in the fresh payload on arrival.
    const context = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    let resolveFetch;
    context.sandbox.window.cachedRpc = function () {
      return new Promise(function (res) { resolveFetch = res; });
    };
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot, { weather: LIVE_WEATHER });
    t.assert(slot.querySelector('[data-bind="fc-hero-temp"]').textContent === '17°',
      'live data is rendered before the refresh');
    // Start a forced refresh and inspect BEFORE the fetch resolves: the
    // populated card must still be on screen (no placeholder wipe).
    context.sandbox.window.mountForecastWidget(slot, { forceRefresh: true });
    t.assert(slot.querySelector('[data-bind="fc-hero-temp"]').textContent === '17°',
      'forced refresh does NOT wipe to blank placeholders while the network is pending');
    t.assert(rpcWasCalled(), 'forced refresh still fetches fresh data');
    function rpcWasCalled() { return typeof resolveFetch === 'function'; }
    resolveFetch({ current: { temp: 22, condition: 'Clear' }, days: [LIVE_WEATHER.days[0]] });
    return Promise.resolve().then(function () { return Promise.resolve(); }).then(function () {
      t.assert(slot.querySelector('[data-bind="fc-hero-temp"]').textContent === '22°',
        'fresh payload swaps in when the fetch resolves');
    });
  });

  await tester.group('full widget: same-coords location broadcast does not remount (no Loading flash)', (t) => {
    const listeners = [];
    const store = {
      _loc: { lat: 40.41, lon: -3.70, name: 'Madrid' },
      setLoc(loc) { this._loc = loc; },
      getHomeLocationFlat() {
        return this._loc ? { lat: this._loc.lat, lon: this._loc.lon, name: this._loc.name || '' } : null;
      },
      onChange(cb) { listeners.push(cb); return function () {}; },
    };
    const context = buildSandbox({ keyAvailable: true, globalLocationStore: store });
    vm.runInContext(stripEsm(source), context.sandbox);
    vm.runInContext(stripEsm(fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8')), context.sandbox);
    let rpcCalls = 0;
    let lastArgs = null;
    context.sandbox.window.cachedRpc = function () {
      rpcCalls += 1;
      lastArgs = Array.prototype.slice.call(arguments);
      return Promise.resolve({ current: {}, days: [] });
    };
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastFull(slot, {
      weather: LIVE_WEATHER,
      homeLocation: { lat: 40.41, lon: -3.7, name: 'Madrid' },
    });
    t.assert(rpcCalls === 0, 'full widget weather-prop mount does not fetch');
    (listeners[0] || function () {})();
    t.assert(rpcCalls === 0, 'full widget: same-coords broadcast does not remount/refetch');
    t.assert(slot.innerHTML.indexOf('Loading forecast') === -1,
      'full widget: same-coords broadcast never shows the Loading shell');
    // A real move → refetch happens through normal cache semantics.
    store.setLoc({ lat: 48.85, lon: 2.35, name: 'Paris' });
    (listeners[0] || function () {})();
    t.assert(rpcCalls === 1, 'full widget: real location change refetches');
    t.assert(lastArgs && lastArgs[3] === false &&
      !(lastArgs[4] && lastArgs[4].forceRefresh === true),
      'full widget: location-driven refetch is NOT forceRefresh (cache-first)');
  });

  await tester.group('heat hazard: a hot day raises red/yellow heat warnings (user request: 36° graded hot but no warning)', (t) => {
    // Day peak ≥ 36°C → red Heatwave; ≥ 30°C → yellow Hot day; < 30°C → none.
    function heatWeather(peak0, peak1, peak2) {
      function day(peak, weekday) {
        return {
          actualHigh: peak, actualLow: peak - 12, weekday: weekday, start: { condition: 'Clear' },
          hourly: [
            { time: '08:00', slot: { temp: peak - 10, rain: 0, wind: 5 } },
            { time: '14:00', slot: { temp: peak, rain: 0, wind: 8 } }
          ]
        };
      }
      return { current: { temp: peak0, condition: 'Clear' }, days: [day(peak0, 'Tue'), day(peak1, 'Wed'), day(peak2, 'Thu')] };
    }
    const context = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), context.sandbox);

    const slot36 = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot36, { weather: heatWeather(36, 33, 29) });
    const haz0 = slot36.querySelector('[data-bind="fc-haz-0"]');
    t.assert(!!haz0 && haz0.hidden === false && haz0.classList.contains('red'),
      'a 36°C peak shows a RED hazard badge (heatwave)');
    t.assert(!!haz0 && /Heatwave/.test(haz0.getAttribute('title') || ''),
      '36°C tooltip says Heatwave (got: ' + ((haz0 && haz0.getAttribute('title')) || '') + ')');
    const haz33 = slot36.querySelector('[data-bind="fc-haz-1"]');
    t.assert(!!haz33 && haz33.hidden === false && haz33.classList.contains('yellow'),
      'a 33°C peak shows a YELLOW hazard badge (hot day)');
    t.assert(!!haz33 && /Hot day/.test(haz33.getAttribute('title') || ''),
      '33°C tooltip says Hot day (got: ' + ((haz33 && haz33.getAttribute('title')) || '') + ')');
    const haz29 = slot36.querySelector('[data-bind="fc-haz-2"]');
    t.assert(!!haz29 && haz29.hidden === true, 'a 29°C peak keeps the hazard badge hidden');

    // Red-heat today also tints the hero warning badge red (same severity).
    const heroWarn = slot36.querySelector('[data-bind="fc-hero-warn"]');
    t.assert(!!heroWarn && heroWarn.hidden === false && heroWarn.classList.contains('red'),
      'heatwave today shows the RED unified ⚠ on the hero');

    // The Today hazard banner tints with the SAME severity as the hero ⚠.
    const todayBanner = slot36.querySelector('#fc-today-hazard');
    t.assert(!!todayBanner && todayBanner.hidden === false && todayBanner.classList.contains('red'),
      'heatwave today → Today hazard banner is RED (matches hero ⚠)');
    // Yellow-today case: the banner flips to the yellow caution palette.
    const slotYellow = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slotYellow, { weather: heatWeather(33, 36, 29) });
    const yellowBanner = slotYellow.querySelector('#fc-today-hazard');
    t.assert(!!yellowBanner && yellowBanner.hidden === false && yellowBanner.classList.contains('yellow')
      && !yellowBanner.classList.contains('red'),
      'hot-day today → Today hazard banner is YELLOW (matches hero ⚠)');
    // Clear-day today → the banner stays hidden with no stale severity class.
    const slotClear = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slotClear, { weather: heatWeather(29, 33, 36) });
    const clearBanner = slotClear.querySelector('#fc-today-hazard');
    t.assert(!!clearBanner && clearBanner.hidden === true && !clearBanner.classList.contains('red')
      && !clearBanner.classList.contains('yellow'),
      'clear today → hazard banner hidden, no stale severity tint');
  });

  await tester.group('compact widget Today/5-Day mode switcher (mockup 1:1)', (t) => {
    // Mockup (forecast_widget_toggle_mockup.html): a segmented Today / 5-Day
    // header switcher; Today's hourly view is the ACTIVE default (Mode 1),
    // the 5-Day view is one tap away, and the choice persists.
    const src = fs.readFileSync(path.join(__dirname, 'ForecastWidget.mjs'), 'utf8');
    t.assert(/fc-mode-switcher/.test(src) && /data-fc-mode="today"/.test(src) && /data-fc-mode="5day"/.test(src),
      'header ships the segmented Today / 5-Day switcher');
    t.assert(/td_fc_view_mode/.test(src), 'mode choice persists under td_fc_view_mode');
    t.assert(/fc-today-view/.test(src) && /fc-5day-view/.test(src),
      'both mode views are part of the populated template');
    t.assert(/fc-today-clouds/.test(src) && /fc-today-uv-label/.test(src) === false,
      'the 4th telemetry cell is always Cloud Cover — no UV Index label hook');

    const modeWeather = {
      current: { temp: 18, feel: 16, wind: 12, humidity: 55, clouds: 30, condition: 'Clear' },
      days: [{
        actualHigh: 22, actualLow: 10, weekday: 'Thu', start: { condition: 'Clear' },
        hourly: [
          { time: '09:00', slot: { temp: 14, rain: 0, wind: 8, humidity: 55, clouds: 30, condition: 'Clear' } },
          { time: '12:00', slot: { temp: 18, rain: 5, wind: 12, humidity: 50, clouds: 20, condition: 'Clear' } },
          { time: '15:00', slot: { temp: 22, rain: 10, wind: 15, humidity: 45, clouds: 25, condition: 'Clear' } }
        ]
      }]
    };
    // A valid stored location puts the mount on the LIVE path (the store
    // reports none, so the widget falls back to the localStorage keys,
    // exactly like a live session without the store).
    const context = buildSandbox({ keyAvailable: true, storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) } });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot, { weather: modeWeather });

    // Default mode = Today (mockup Mode 1 active by default).
    t.assert(/<div class="fc-today-view active"/.test(slot.innerHTML),
      'today view is the default active mode');
    const modeBtns = slot.querySelectorAll('.fc-mode-btn');
    t.assert(modeBtns.length === 2, 'switcher exposes both mode buttons');
    t.assert(modeBtns[0].getAttribute('data-fc-mode') === 'today' && modeBtns[0].getAttribute('aria-pressed') === 'true',
      'today button is pressed by default');

    // Today telemetry hydrates server-provided metrics.
    t.assert(slot.querySelector('[data-bind="fc-today-feel"]').textContent === '16°C', 'feels-like hydrated');
    t.assert(slot.querySelector('[data-bind="fc-today-wind"]').textContent === '12 km/h', 'wind hydrated');
    t.assert(slot.querySelector('[data-bind="fc-today-humidity"]').textContent === '55%', 'humidity hydrated');
    // The 4th cell is always Cloud Cover — the grid never claims UV.
    t.assert(slot.querySelector('[data-bind="fc-today-clouds"]').textContent === '30%',
      'cloud cover value shown');
    t.assert(slot.querySelector('[data-bind="fc-today-feel"]') && slot.querySelector('[data-bind="fc-today-wind"]')
      && slot.querySelector('[data-bind="fc-today-humidity"]') && slot.querySelector('[data-bind="fc-today-clouds"]'),
      'exactly the four server-provided telemetry cells exist');
    t.assert(!slot.querySelector('[data-bind="fc-today-uv"]'), 'no UV value binding in the DOM');

    // Severity color grading (user request): values tint teal → amber → red.
    const feelEl = slot.querySelector('[data-bind="fc-today-feel"]');
    const windEl = slot.querySelector('[data-bind="fc-today-wind"]');
    const humEl = slot.querySelector('[data-bind="fc-today-humidity"]');
    const cloudEl = slot.querySelector('[data-bind="fc-today-clouds"]');
    t.assert((feelEl.getAttribute('class') || '').indexOf('fc-grade-mild') !== -1,
      '16°C feels → fc-grade-mild');
    t.assert((windEl.getAttribute('class') || '').indexOf('fc-grade-mild') !== -1,
      '12 km/h wind → fc-grade-mild');
    t.assert((humEl.getAttribute('class') || '').indexOf('fc-grade-mild') !== -1,
      '55% humidity → fc-grade-mild');
    t.assert((cloudEl.getAttribute('class') || '').indexOf('fc-grade-mild') !== -1,
      '30% clouds → fc-grade-mild');
    t.assert((slot.querySelector('#fc-hourly-scroll').innerHTML || '').indexOf('fc-hour-chip') !== -1,
      'today hourly strip renders chips');

    // Temp color grading on the 5-Day day cards (user request): both the
    // high AND the low carry a .fc-grade-* class — same freezing→hot palette
    // as the full panel, so the compact strip reads consistently.
    const dayHiEl = slot.querySelector('[data-bind="fc-high-0"]');
    const dayLoEl = slot.querySelector('[data-bind="fc-low-0"]');
    t.assert(dayHiEl && (dayHiEl.getAttribute('class') || '').indexOf('fc-day-high fc-grade-warm') !== -1,
      'day high (22° from hourly) carries the graded class');
    t.assert(dayLoEl && (dayLoEl.getAttribute('class') || '').indexOf('fc-day-low fc-grade-') !== -1,
      'day low carries a grade class too');

    // Click 5-Day → switches + persists.
    modeBtns[1].click();
    t.assert(modeBtns[1].getAttribute('aria-pressed') === 'true' && modeBtns[0].getAttribute('aria-pressed') === 'false',
      'clicking 5-Day switches the pressed state');
    t.assert(slot.querySelector('#fc-today-view').classList.contains('active') === false &&
      slot.querySelector('#fc-5day-view').classList.contains('active') === true,
      '5-Day view becomes visible, Today hides');
    t.assert(context.sandbox.window.localStorage.getItem('td_fc_view_mode') === '5day',
      'mode choice persisted as 5day');
    t.assert(slot._innerHTML.indexOf('fc-trend') === -1,
      'no trend chart in 5-Day mode (removed per user request)');

    // Re-mount honors the persisted choice.
    const slot2 = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot2, { weather: modeWeather });
    t.assert(slot2.querySelector('#fc-5day-view').classList.contains('active') === true &&
      slot2.querySelector('#fc-today-view').classList.contains('active') === false,
      're-mount restores the persisted 5-Day mode');

    // Even when the payload carries uvi, the cell stays Cloud Cover — the
    // grid must match what the standard OWM endpoints actually send. This
    // mount also carries severe values to exercise the non-mild grading.
    const uvContext = buildSandbox({ keyAvailable: true, storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) } });
    vm.runInContext(stripEsm(source), uvContext.sandbox);
    const uvSlot = buildMockSlot();
    uvContext.sandbox.window.mountForecastWidget(uvSlot, {
      weather: {
        current: { temp: 18, feel: 16, wind: 40, humidity: 90, clouds: 80, uvi: 6, condition: 'Clear' },
        days: [{ actualHigh: 22, actualLow: 10, weekday: 'Thu', start: { condition: 'Clear' }, hourly: [] }],
      },
    });
    t.assert(uvSlot.querySelector('[data-bind="fc-today-clouds"]').textContent === '80%',
      'uvi present → cell still shows Cloud Cover, never UV');
    t.assert(!uvSlot.querySelector('[data-bind="fc-today-uv"]'), 'no UV value binding despite uvi in payload');
    const cls = (bind) => (uvSlot.querySelector('[data-bind="' + bind + '"]').getAttribute('class') || '');
    t.assert(cls('fc-today-feel').indexOf('fc-grade-mild') !== -1, '16°C feels → fc-grade-mild');
    t.assert(cls('fc-today-wind').indexOf('fc-grade-severe') !== -1, '40 km/h wind → fc-grade-severe');
    t.assert(cls('fc-today-humidity').indexOf('fc-grade-severe') !== -1, '90% humidity → fc-grade-severe');
    t.assert(cls('fc-today-clouds').indexOf('fc-grade-severe') !== -1, '80% clouds → fc-grade-severe');
  });

  await tester.group('unmount clears demo state and listeners', (t) => {
    const context = buildSandbox({});
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot);
    context.sandbox.window.unmountForecastWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount clears slot markup');
    t.assert(!slot._listeners.click || slot._listeners.click.length === 0, 'unmount removes demo click listener');
  });

  return tester.report();
}

runTests()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((error) => {
    console.error('Test runner crashed:', error);
    process.exit(2);
  });
