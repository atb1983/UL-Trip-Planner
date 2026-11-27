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
// The inlined module is evaluated as a plain script, so its own ESM imports
// must go too — `stripEsm` drops them, leaving the documented partial-boot
// state the shared readers already survive (they guard on the seam).
const baseSrc = stripEsm(fs.readFileSync(path.join(__dirname, 'WeatherTimelineWidget.mjs'), 'utf8')
  .replace(/^\s*export\s*\{[\s\S]*?\}\s*;\s*$/m, ''));
// The shared hazard ACTION CARD kit (WeatherHazardCard.mjs) is inlined the
// same way — both forecast widgets import it, and the full-widget groups
// reuse the helpers from this first run in the shared VM context.
const hazKitSrc = fs.readFileSync(path.join(__dirname, 'WeatherHazardCard.mjs'), 'utf8');
let forecastWidgetSrc = fs.readFileSync(path.join(__dirname, 'ForecastWidget.mjs'), 'utf8');
// Each import block is matched with `[^}]*`, never an any-char run: a
// non-greedy `[\s\S]*?` can START at one import line and END at a later one's
// closing brace, which silently ate the whole inlined module the moment the
// base widget grew an import line of its own.
forecastWidgetSrc = forecastWidgetSrc
  .replace(/^import\s*\{[^}]*\}\s*from\s*'[^']+'\s*;?\s*/m, baseSrc + '\n')
  .replace(/^import\s*\{[^}]*\}\s*from\s*'\/js\/widgets\/WeatherHazardCard\.mjs'\s*;?/m, hazKitSrc + '\n');
const source = forecastWidgetSrc;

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
    // Real-DOM shape: assigning innerHTML changes the rendered TEXT too, so
    // an assertion on textContent still measures what the user reads (the
    // demo badge paints an icon span + its label through innerHTML).
    set innerHTML(value) {
      this._innerHTML = String(value);
      this._text = String(value)
        .replace(/&#(\d+);/g, (_m, code) => String.fromCodePoint(parseInt(code, 10)))
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    },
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
      // Fold buttons: the widget delegates .fcf-fold-btn clicks on the stack
      // host (target.closest), so fold nodes built by the persistence test
      // resolve here.
      if (selector === '.fcf-fold-btn' && this._isFoldButton) return this;
      return null;
    },
    // The full widget builds its "no forecast for this location" placeholder
    // lazily (document.createElement + stack.appendChild) the first time a
    // waypoint pill is selected. Without these the mock threw in the middle of
    // the pill-click path, which aborted the whole suite.
    appendChild(child) {
      this._children = this._children || [];
      this._children.push(child);
      if (this._innerHTML !== undefined) this._innerHTML += (child && child.outerHTML) || '';
      return child;
    },
    removeChild(child) {
      this._children = (this._children || []).filter((item) => item !== child);
      return child;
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
      if (selector === '.fcf-stack' && this._innerHTML.includes('class="fcf-stack"')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      const foldBodyId = /^#(fcf-fold-[a-z]+-\d+)$/.exec(selector);
      if (foldBodyId && this._innerHTML.includes('id="' + foldBodyId[1] + '"')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      if (selector === '.widget' && this._innerHTML.includes('class="widget')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      if ((selector === '#fc-hourly-scroll' || selector === '#fc-hourly-scroll-cue' || selector === '#fc-hourly-wrap') &&
          this._innerHTML.includes('id="' + selector.slice(1) + '"')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      if (selector === '.fc-hourly-fold' && this._innerHTML.includes('class="fc-hourly-fold"')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      if (selector === '.w-meta' && this._innerHTML.includes('class="w-meta')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      if (selector === '[data-fcf-refresh]' && this._innerHTML.includes('data-fcf-refresh')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      // Location select (the canonical Home / Destination switcher): the widget
      // wires its change handler at mount, so the mock has to resolve it for a
      // swap to be testable at all.
      if (selector === '#fc-loc-select' && this._innerHTML.includes('id="fc-loc-select"')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      // The one-place pill's details button: the render pass toggles it and the
      // mount pass attaches its click handler, so the mock must resolve BOTH
      // shapes (id at wiring time, class at render time).
      if ((selector === '#fc-loc-info' || selector === '.fc-loc-info') &&
          this._innerHTML.includes('id="fc-loc-info"')) {
        const key = '.fc-loc-info';
        return this._nodes[key] || (this._nodes[key] = makeNode(this, key));
      }
      // Mode-toggle views + hazard banner (compact Today/5-Day switcher):
      // nodes get a fresh classList, so wiring may toggle .active/.hidden.
      if ((selector === '#fc-today-view' || selector === '#fc-5day-view') &&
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
    'widget.forecastFull.demoBadge': { en: 'DEMO', es: 'DEMO' },
    'widget.forecastFull.demoAria': { en: 'DEMO — add API key', es: 'DEMO — añadir clave API' },
    'widget.forecastFull.demoTitle': { en: 'Weather API key required for live data — showing demo data. Click to manage API keys', es: 'Se requiere la clave API del clima para datos en directo — mostrando datos de demo. Haz clic para gestionar las claves API' },
    'widget.forecast.status.live': { en: 'Live data', es: 'Datos en directo' },
    'widget.forecast.demo.badge': { en: 'DEMO', es: 'DEMO' },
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
    // Network state. The widget asks ConnectionMonitor first (the canonical
    // seam) and falls back to navigator.onLine; with neither, it fails OPEN —
    // so every pre-existing group stays "online" unless it opts in.
    ConnectionMonitor: options.connectionStatus
      ? { getSnapshot() { return { status: options.connectionStatus }; } }
      : undefined,
    // The device copy the offline pre-empt asks about.
    AppCache: options.appCache || undefined,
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
  // Minimal element factory for the widget's lazily-created DOM nodes
  // (the full widget appends a placeholder into .fcf-stack on a waypoint
  // pill click). Real documents always provide this.
  function makeElement(tag) {
    return {
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      className: '',
      innerHTML: '',
      style: {},
      _attributes: {},
      _children: [],
      setAttribute(name, value) { this._attributes[name] = String(value); },
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this._attributes, name) ? this._attributes[name] : null;
      },
      removeAttribute(name) { delete this._attributes[name]; },
      appendChild(child) { this._children.push(child); this.innerHTML += (child && child.outerHTML) || ''; return child; },
      addEventListener() {},
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      closest() { return null; },
    };
  }
  const sandbox = {
    window: win,
    document: {
      querySelectorAll() { return []; },
      createElement(tag) { return makeElement(tag); },
      querySelector() { return null; },
    },
    navigator: { language: locale + '-XX', onLine: options.onLine === undefined ? true : options.onLine },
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
    t.assert(badge.textContent.indexOf('DEMO') !== -1, 'shows the demo badge');
    t.assert(badge.className === 'plugin-demo-badge' && badge.innerHTML.indexOf('plugin-demo-badge-icon') !== -1,
      'the demo badge is the canonical ⚠️ .plugin-demo-badge capsule (not a w-meta text chip)');
    t.assert(badge.getAttribute('role') === 'button', 'location badge is the demo entry point (role=button)');
    t.assert(badge.getAttribute('tabindex') === '0', 'location badge is keyboard-reachable');
    t.assert(badge.getAttribute('aria-label') === 'DEMO — set location',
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
    t.assert(badge.textContent.indexOf('DEMO') !== -1, 'badge reads DEMO when the weather key is missing');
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

  // User report: "we are missing rain mm (same with the fullwidget)". Every
  // rain read on both forecast surfaces stated a PROBABILITY only, so a 100%
  // chance of 5.6 mm and a 100% chance of a trace looked identical. The amount
  // (`precipMm`, mm per 3h block) now rides beside the chance — visibly where
  // there is room (compact hero, full-widget metrics + NOW cell + hourly rows)
  // and in the tooltip where the card is too narrow to wrap (5-day cards,
  // 66px hourly chips).
  // User report 2026-11: "here we are still showing the warning emoji when
  // warnings are not even in the trip's window" — a 09/11 04:00 downpour on a
  // card whose trip window had passed. The hero was clear, so the chip fell
  // through to the LATER-days loop, which counted every forecast day without
  // asking the window. Both loops now go through the same classifier.
  await tester.group('a hazard outside the trip window never raises the header chip', (t) => {
    const weather = {
      current: { temp: 20, condition: 'Clear' },
      days: [
        {
          actualHigh: 20, actualLow: 10, weekday: 'Thu', start: { condition: 'Clear' },
          hourly: [{ time: '12:00', slot: { temp: 20, rain: 0, wind: 5, condition: 'Clear' } }],
        },
        {
          actualHigh: 18, actualLow: 9, weekday: 'Mon', dateLabel: '09/11', start: { condition: 'Rain' },
          hourly: [{ time: '04:00', slot: { temp: 14, rain: 100, precipMm: 6.3, wind: 20, condition: 'Rain' } }],
        },
      ],
    };
    const draft = { origin: 'Ciudad Real, ES', destination: 'Ciudad Real, ES', startDate: new Date().toISOString(), durationDays: 1 };
    const mountTrip = (outsideTrip) => {
      const sb = buildSandbox({ keyAvailable: true, storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        td_shell_designer_draft: JSON.stringify(draft),
      } });
      vm.runInContext(stripEsm(source), sb.sandbox);
      // The window classifier is WeatherHazards' (tested on its own): this suite
      // asserts that the chip CONSULTS it for the later days too, so the stub
      // answers the one question under test.
      sb.sandbox.window.WeatherHazards = {
        tripWindowFromDraft: function () { return { startMs: Date.now(), endMs: Date.now() + 86400000 }; },
        classifyHazardList: function (list) {
          return list.map(function (h) { return Object.assign({}, h, { outsideTrip: outsideTrip }); });
        },
      };
      const slot = buildMockSlot();
      sb.sandbox.window.mountForecastWidget(slot, { weather: weather, activeTripSummary: true });
      return slot;
    };

    const outside = mountTrip(true);
    const chipOut = outside.querySelector('[data-bind="fc-haz-chip"]');
    t.assert(!!chipOut, 'precondition: the header chip element exists');
    t.assert(chipOut.hidden === true && chipOut.textContent === '',
      'a hazard the window excludes leaves the chip hidden (got hidden ' + chipOut.hidden + ', text "' + chipOut.textContent + '")');
    t.assert(!chipOut.classList.contains('show'),
      'and the chip carries no .show class');
    const heroOut = outside.querySelector('[data-bind="fc-hero-warn"]');
    t.assert(!heroOut || heroOut.hidden === true,
      'the hero warning is hidden for the same out-of-window hazard');

    const inside = mountTrip(false);
    const chipIn = inside.querySelector('[data-bind="fc-haz-chip"]');
    t.assert(chipIn && chipIn.hidden === false && chipIn.textContent === '⚠️ 1',
      'the SAME hazard inside the window still raises the chip (got "' + (chipIn && chipIn.textContent) + '")');
    t.assert(chipIn && /"/.test('"') && (chipIn.getAttribute('title') || '').indexOf('04:00') !== -1,
      'the tooltip names the hazard hour (got "' + (chipIn && chipIn.getAttribute('title')) + '")');
  });

  await tester.group('rain AMOUNT (mm) rides beside the chance on both widgets', (t) => {
    const wetWeather = {
      current: { temp: 20, rain: 100, precipMm: 5.6, condition: 'Rain' },
      days: [
        {
          actualHigh: 20, actualLow: 16, weekday: 'Sat', start: { condition: 'Rain' },
          hourly: [
            { time: '17:00', slot: { temp: 20, rain: 100, precipMm: 5.6, wind: 14, condition: 'Rain' } },
            { time: '20:00', slot: { temp: 18, rain: 98, precipMm: 2.1, wind: 14, condition: 'Rain' } },
          ],
        },
        {
          actualHigh: 19, actualLow: 12, weekday: 'Sun', start: { condition: 'Clouds' },
          // A probability with NO measured amount: nothing may be invented.
          hourly: [{ time: '12:00', slot: { temp: 19, rain: 34, wind: 9, condition: 'Clouds' } }],
        },
      ],
    };

    const context = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    const w = context.sandbox.window;
    // Module-scope helpers (no window global): the stripped module runs as a
    // script, so they are context functions.
    const mmText = context.sandbox.precipMmText;
    const dayPeak = context.sandbox.dayPrecipPeak;

    // The shared formatter: one decimal below 10 mm, whole numbers above, and
    // NOTHING for an unmeasured block (never "0 mm").
    t.assert(typeof mmText === 'function' && typeof dayPeak === 'function',
      'precipMmText + dayPrecipPeak exist (the shared rain-amount readers)');
    t.assert(mmText(5.64) === '5.6 mm', '5.64 mm renders as 5.6 mm (got ' + mmText(5.64) + ')');
    t.assert(mmText(12.4) === '12 mm', '12.4 mm renders whole (got ' + mmText(12.4) + ')');
    t.assert(mmText(null) === '' && mmText(0) === '',
      'no reading and a zero amount both render nothing (never "0 mm")');
    t.assert(dayPeak(wetWeather.days[0]) === 5.6,
      'the day peak is the heaviest block (5.6 mm, got ' + dayPeak(wetWeather.days[0]) + ')');
    t.assert(dayPeak(wetWeather.days[1]) === null,
      'a day that states no amount answers null');

    // COMPACT widget — hero states it visibly, chance first.
    const slot = buildMockSlot();
    w.mountForecastWidget(slot, { weather: wetWeather });
    const heroSub = slot.querySelector('[data-bind="fc-hero-sub"]');
    t.assert(!!heroSub && heroSub.textContent === '100% rain chance · 5.6 mm',
      'the hero states the chance AND the amount (got: ' + (heroSub && heroSub.textContent) + ')');

    // 5-day cards stay one line; the amount is in the read's own title.
    const rain0 = slot.querySelector('[data-bind="fc-rain-0"]');
    t.assert(!!rain0 && rain0.textContent === '100% rain',
      'the day card keeps its one-line chance label (got: ' + (rain0 && rain0.textContent) + ')');
    t.assert(!!rain0 && /100% rain chance · 5\.6 mm/.test(rain0.getAttribute('title') || ''),
      'and carries the amount in its title (got: ' + (rain0 && rain0.getAttribute('title')) + ')');
    const rain1 = slot.querySelector('[data-bind="fc-rain-1"]');
    t.assert(!!rain1 && !rain1.getAttribute('title'),
      'a day with no measured amount states no millimetres at all');

    // Hourly chips: the amount is in the chip rain read's tooltip.
    const hourlyHtml = slot.querySelector('#fc-hourly-scroll').innerHTML;
    t.assert(/Precipitation chance · 5\.6 mm/.test(hourlyHtml),
      'the hourly chip states the hour\'s amount in its tooltip');

    // FULL widget — metrics sub line, NOW cell and hour rows state it visibly.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    const ctxFull = buildSandbox({ keyAvailable: true });
    vm.runInContext(stripEsm(source), ctxFull.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctxFull.sandbox);
    const fullSlot = buildMockSlot();
    ctxFull.sandbox.window.mountForecastFull(fullSlot, {
      weather: wetWeather,
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    const html = fullSlot.innerHTML;
    t.assert(/High chance · 5\.6 mm/.test(html),
      'the Day Telemetry rain cell states the peak amount beside the chance');
    t.assert(/class="rain-mm">💧 5\.6 mm/.test(html),
      'the hourly row states the hour\'s own amount');
    t.assert(/100% · 5\.6 mm/.test(html) && /<svg/.test(html),
      'the NOW row states the live block\'s amount beside its stroke icon');
    t.assert(!/💧 0 mm/.test(html) && !/· 0 mm/.test(html),
      'an unmeasured block never prints 0 mm anywhere on the card');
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
    t.assert(slot.querySelector('[data-bind="fc-meta"]').hidden === true, 'live data hides the status badge');
    t.assert(slot.querySelector('[data-bind="fc-hero-temp"]').textContent === '17°', 'live temperature is rendered');
    // TODAY card identity + NOW tag (user request): the hero label hydrates
    // to the localized Today (+ calendar date when present) and the NOW tag
    // shows next to the big temp because real current data exists.
    const todayLabel = slot.querySelector('[data-bind="fc-hero-today"]');
    t.assert(!!todayLabel && /^Today$/.test(todayLabel.textContent),
      'hero badge label says Today with live data');
    const nowLine = slot.querySelector('[data-bind="fc-hero-nowline"]');
    t.assert(!!nowLine && nowLine.hidden === false && /fc-hero-now-tag">Now</.test(slot._innerHTML),
      'NOW tag (with label) shows when current conditions exist');

    // Without current conditions the big temp falls back to the day high and
    // the NOW tag must stay hidden — no false "Now" claim. The badge label
    // still appends the calendar date when the day carries one.
    const ctxNoNow = buildSandbox({ keyAvailable: true, storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) } });
    vm.runInContext(stripEsm(source), ctxNoNow.sandbox);
    const slotNoNow = buildMockSlot();
    ctxNoNow.sandbox.window.mountForecastWidget(slotNoNow, {
      weather: {
        days: [Object.assign({}, LIVE_WEATHER.days[0], { dateLabel: 'Fri 4 Sep' })],
      },
    });
    const todayLabelNo = slotNoNow.querySelector('[data-bind="fc-hero-today"]');
    t.assert(!!todayLabelNo && todayLabelNo.textContent === 'Today Fri 4 Sep',
      'hero badge label appends the calendar date when present');
    const nowLineNo = slotNoNow.querySelector('[data-bind="fc-hero-nowline"]');
    t.assert(!!nowLineNo && nowLineNo.hidden === true,
      'NOW tag hidden when no current conditions exist');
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
    // The stamp is the payload's FETCH time (12 minutes ago), deliberately
    // different from the paint clock: a cache hit must not look freshly
    // refreshed just because the card was re-rendered.
    const stamp = Date.now() - 12 * 60000;
    const stamped = Object.assign({}, LIVE_WEATHER, { fetchedAt: stamp });
    context.sandbox.window.mountForecastWidget(slot, { weather: stamped });
    t.assert(slot._innerHTML.includes('fc-meta-line'), 'template carries the fc-meta-line footer');
    t.assert(slot.querySelector('[data-bind="fc-meta-loc"]').textContent === 'Sierra Nevada',
      'meta line shows the location name (got "' + slot.querySelector('[data-bind="fc-meta-loc"]').textContent + '")');
    const stampDate = new Date(stamp);
    const stampLabel = String(stampDate.getHours()).padStart(2, '0') + ':' + String(stampDate.getMinutes()).padStart(2, '0');
    t.assert(slot.querySelector('[data-bind="fc-meta-time"]').textContent === stampLabel,
      'meta line states the payload fetch time (' + stampLabel + ', got "'
      + slot.querySelector('[data-bind="fc-meta-time"]').textContent + '")');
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
    t.assert(/\.fcf-refresh-btn::after\{[^}]*inset:-7px/.test(fullSrc),
      'refresh control keeps a 44px touch target without growing the visible button');
    t.assert(/\.fcf-hs-btn::after\{[^}]*inset:-7px/.test(fullSrc),
      'hourly scroll control keeps the same 44px hit area');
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
    // A live payload always states its observation time (lastUpdatedRaw /
    // lastUpdated); the badge reads it instead of the paint clock.
    const liveWeather = {
      lastUpdatedRaw: Date.now() - 20 * 60000,
      current: { temp: 15, condition: 'Clear' },
      days: [{ actualHigh: 20, actualLow: 10, weekday: 'Thu', start: { condition: 'Clear' }, hourly: [] }],
    };
    // The trip's places are offered by a TRIP surface (see the day-range
    // group): the panel reads the same declaration the compact widget does.
    context.sandbox.window.mountForecastFull(slot, {
      weather: liveWeather,
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Sierra' },
      surface: 'active',
    });
    const pills = slot.querySelectorAll('.fcf-loc-pill');
    t.assert(pills.length === 3, 'base + two draft waypoints render as pills on a trip surface (got ' + pills.length + ')');
    // ...and a PLAIN mount (no declaration → dashboard) offers the place
    // alone — the same panel opened from the dashboard must not list the
    // trip's waypoints as forecast places.
    const plainSlot = buildMockSlot();
    context.sandbox.window.mountForecastFull(plainSlot, {
      weather: { current: { temp: 15, condition: 'Clear' }, days: [{ actualHigh: 20, actualLow: 10, weekday: 'Thu', start: { condition: 'Clear' }, hourly: [] }] },
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Sierra' },
      surface: 'dashboard',
    });
    t.assert(plainSlot.querySelectorAll('.fcf-loc-pill').length === 1,
      'plain mount: one pill (the place), no trip waypoints (got '
      + plainSlot.querySelectorAll('.fcf-loc-pill').length + ')');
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

  await tester.group('a waypoint pill paints ITS cached forecast, read through ForecastPlace (cache only)', (t) => {
    // User report 2026-11-19: every waypoint pill said "No forecast for this
    // location" even when the designer had cached that place's forecast. The
    // pill now resolves its place and reads the device copy through the ONE
    // shared place model — never a provider call on a switch.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    const calls = [];
    const context = buildSandbox({
      keyAvailable: true,
      calls,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        user_location_name: 'Sierra',
        td_shell_designer_draft: JSON.stringify({
          destinations: [{ name: 'Pass', lat: 40.6, lon: -3.5 }, { name: 'Summit' }],
        }),
      },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    vm.runInContext(stripEsm(fullSrc), context.sandbox);
    const reads = [];
    const waypointWx = {
      lastUpdatedRaw: Date.now() - 5 * 60000,
      current: { temp: 9, condition: 'Clouds' },
      days: [{ actualHigh: 12, actualLow: 4, weekday: 'Wed', start: { condition: 'Clouds' }, hourly: [] }],
    };
    context.sandbox.window.ForecastPlace = {
      readCached(place, places) {
        reads.push({ place, places });
        return place && place.key === 'wp_0' ? waypointWx : null;
      },
    };
    context.sandbox.window.cachedRpc = function () {
      calls.push({ type: 'rpc' });
      return Promise.resolve({});
    };
    const slot = buildMockSlot();
    const baseWx = {
      lastUpdatedRaw: Date.now() - 20 * 60000,
      current: { temp: 15, condition: 'Clear' },
      days: [{ actualHigh: 20, actualLow: 10, weekday: 'Thu', start: { condition: 'Clear' }, hourly: [] }],
    };
    context.sandbox.window.mountForecastFull(slot, {
      weather: baseWx,
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Sierra' },
      surface: 'active',
    });
    const pills = slot.querySelectorAll('.fcf-loc-pill');
    t.assert(pills.length === 3, 'base + two waypoint pills (got ' + pills.length + ')');
    pills[1].click();
    t.assert(reads.length === 1, 'selecting a waypoint reads the cache exactly once (got ' + reads.length + ')');
    t.assert(reads[0] && reads[0].place && reads[0].place.key === 'wp_0',
      'the read names the waypoint pill\'s own place');
    t.assert(reads[0] && reads[0].place.lat === 40.6 && reads[0].place.lon === -3.5,
      '...with that waypoint\'s coordinates');
    t.assert(reads[0] && Array.isArray(reads[0].places) && reads[0].places.length >= 2
      && reads[0].places[0].key === 'base',
      'the place pool starts at the base place (the 50 km reuse pool)');
    t.assert(!calls.some((call) => call.type === 'rpc'), 'a location switch never calls the provider');
    t.assert(slot.__fcfLocHasData === true, 'the slot records that this place has a forecast');
    t.assert(slot.__fcfSelectedLoc === 'wp_0', 'the waypoint pill stays selected through the re-render');
    t.assert(slot._innerHTML.indexOf('No forecast for this location') === -1,
      '...so the no-forecast note is gone');
    // A coordinate-less stop cannot match a cache entry: honest note, no read,
    // no request.
    const after = slot.querySelectorAll('.fcf-loc-pill');
    const readsBefore = reads.length;
    after[2].click();
    t.assert(reads.length === readsBefore, 'a waypoint without coordinates reads nothing');
    // The note is built with createElement + appendChild (never innerHTML of
    // the slot), so read it off the stack's own child.
    const stack = slot.querySelector('.fcf-stack');
    const note = stack && (stack._children || [])[0];
    const noteHtml = (note && note.innerHTML) || '';
    t.assert(/No forecast for this location/.test(noteHtml), 'and keeps the no-forecast note');
    t.assert(/Open this trip in the Designer once/.test(noteHtml),
      'the note explains how the copy gets cached');
    t.assert(!calls.some((call) => call.type === 'rpc'), 'still no provider call');
  });

  await tester.group('the ⟳ refresh button STATES the click (busy, then done)', async (t) => {
    // User report: "I don't see a refreshing indicator nor the Updated 22:47
    // seems updated". A forced refresh keeps the current forecast on screen on
    // purpose (no Loading flash), and the header stamp is the PROVIDER's reading
    // time — so a refresh that re-read the same 3-hour block repainted the same
    // card, and a working button was indistinguishable from a dead one.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    const ctx = buildSandbox({ keyAvailable: true, storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) } });
    vm.runInContext(stripEsm(source), ctx.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctx.sandbox);
    let resolveFetch = null;
    let calls = 0;
    ctx.sandbox.window.cachedRpc = function () {
      calls++;
      return new Promise(function (resolve) { resolveFetch = resolve; });
    };
    const slot = buildMockSlot();
    ctx.sandbox.window.mountForecastFull(slot, {});
    const callsAfterMount = calls;
    // The first paint is the loading shell, which has no refresh button yet.
    t.assert(callsAfterMount === 1, 'mount asks for one forecast (got ' + callsAfterMount + ')');
    resolveFetch({ current: { temp: 18 }, days: [{ weekday: 'Mon', tempMin: 9, tempMax: 21 }], lastUpdatedRaw: Date.now() });
    await Promise.resolve(); await Promise.resolve();
    const btn = slot.querySelector('[data-fcf-refresh]');
    t.assert(!!btn, 'the live card ships the refresh button');
    t.assert(btn.getAttribute('aria-busy') === null, 'idle before the click');
    slot.dispatchClick(btn);
    t.assert(btn.getAttribute('aria-busy') === 'true',
      'the click marks the button busy — the one visible answer while the fetch flies');
    t.assert(/Refreshing forecast/.test(btn.getAttribute('aria-label') || ''),
      'and its accessible name says what is happening (got "' + btn.getAttribute('aria-label') + '")');
    t.assert(calls === callsAfterMount + 1, 'a refresh is a real fetch (got ' + calls + ' RPC calls)');
    // A second click while busy must not stack a second fetch.
    slot.dispatchClick(btn);
    t.assert(calls === callsAfterMount + 1, 'a second click while busy is ignored (still ' + calls + ')');
    // The landed payload installs a NEW button and states the outcome on it.
    resolveFetch({ current: { temp: 19 }, days: [{ weekday: 'Mon', tempMin: 9, tempMax: 22 }], lastUpdatedRaw: Date.now() });
    await Promise.resolve(); await Promise.resolve();
    const doneBtn = slot.querySelector('[data-fcf-refresh]');
    t.assert(!!doneBtn && doneBtn.classList.contains('is-done'),
      'a landed refresh shows its result on the button the repaint installed');
    t.assert(doneBtn.getAttribute('aria-busy') === null, 'and it is no longer busy');
    t.assert(/fcf-refresh-glyph/.test(fullSrc) && /fcf-refresh-spin/.test(fullSrc),
      'the busy state is animated (and reduced-motion turns the spin off)');
    t.assert(/prefers-reduced-motion[\s\S]{0,160}fcf-refresh-glyph\{animation:none/.test(fullSrc),
      'reduced motion keeps the state without the rotation');
  });

  await tester.group('full widget "Updated" is the FETCH time, so a refresh moves it', async (t) => {
    // User report: "it says updated but it is not really". The badge read the
    // provider's observation time, which stays put when a refresh re-reads the
    // same 3-hour block — a working refresh looked like a dead one. It must
    // state when the app fetched the payload and move when a refresh lands.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    const ctx = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), ctx.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctx.sandbox);
    let resolveFetch = null;
    ctx.sandbox.window.cachedRpc = function () {
      return new Promise(function (resolve) { resolveFetch = resolve; });
    };
    const hhmm = (ms) => {
      const d = new Date(ms);
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    };
    const observation = Date.now() - 3 * 3600000;
    const firstFetch = Date.now() - 10 * 60000;
    const payloadFor = (fetchedAt) => ({
      fetchedAt,
      lastUpdatedRaw: observation,
      current: { temp: 16, condition: 'Cloudy', dt: Math.floor(observation / 1000) },
      days: [{ actualHigh: 18, actualLow: 12, weekday: 'Thu', start: { condition: 'Cloudy' }, hourly: [] }],
    });
    const slot = buildMockSlot();
    ctx.sandbox.window.mountForecastFull(slot, {});
    resolveFetch(payloadFor(firstFetch));
    await Promise.resolve(); await Promise.resolve();
    t.assert(slot._innerHTML.indexOf('Updated ' + hhmm(firstFetch)) !== -1,
      'the badge states when the app fetched the payload (got: '
      + (slot._innerHTML.match(/Updated[^<]*/) || [])[0] + ')');
    t.assert(slot._innerHTML.indexOf('Updated ' + hhmm(observation)) === -1,
      'not the provider observation time that a refresh cannot move');
    // Same provider block, new fetch time: the stamp must move on refresh.
    const secondFetch = Date.now();
    slot.dispatchClick(slot.querySelector('[data-fcf-refresh]'));
    resolveFetch(payloadFor(secondFetch));
    await Promise.resolve(); await Promise.resolve();
    t.assert(slot._innerHTML.indexOf('Updated ' + hhmm(secondFetch)) !== -1,
      'a landed refresh moves Updated to the new fetch time');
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
    // One scale, one palette: the panel reuses the compact widget's canonical
    // hues verbatim (its stylesheet comment says so). Pinning both halves means
    // a divergence between the two widgets fails here instead of shipping two
    // subtly different temperature languages.
    t.assert(fullSrc.indexOf('.fcf-grade-freezing{color:#93c5fd}') !== -1 &&
      fullSrc.indexOf('.fcf-grade-hot{color:#facc15}') !== -1,
      'grade palette ships in the panel stylesheet with the canonical hues');
    t.assert(forecastWidgetSrc.indexOf('.fc-grade-freezing{color:#93c5fd}') !== -1 &&
      forecastWidgetSrc.indexOf('.fc-grade-hot{color:#facc15}') !== -1,
      'compact widget ships the same canonical hues (palette stays single-sourced)');

    const tabs = slot.querySelectorAll('[data-fcf-day-tab]');
    const panels = slot.querySelectorAll('[data-fcf-day-detail]');
    t.assert(tabs.length === 2 && panels.length === 2, 'renders two tabs and two detail panels');
    tabs[1].click();
    t.assert(tabs[1].getAttribute('aria-selected') === 'true' && tabs[0].getAttribute('aria-selected') === 'false',
      'clicking a day tab selects only that day');
    t.assert(panels[1].getAttribute('hidden') === null && panels[0].getAttribute('hidden') !== null,
      'clicking a day tab shows only the selected day detail');
  });

  await tester.group('full widget hazards section + trip-range highlight', (t) => {
    // User request: the FULL forecast shows a per-day hazards section (with
    // the hazard time) using the unified red/yellow system, plus the same
    // trip day-range highlight as the compact widget.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    //
    // Checked as NAMES rather than as the import line verbatim. The old assertion
    // compared the whole string, so adding one more shared seam to that import —
    // which is the direction this codebase moves in, not away from — failed a
    // property that was still true. An exact-string assertion here would have
    // pushed the next person toward a second copy of whatever they were adding,
    // which is the thing the assertion exists to prevent.
    const forecastImports = (fullSrc.match(/import\s*\{([^}]*)\}\s*from\s*'\/js\/widgets\/ForecastWidget\.mjs'/) || ['', ''])[1]
      .split(',').map((n) => n.trim()).filter(Boolean);
    ['_buildDemoWeather', '_readTripWindow', '_resolveTripSurface', '_isOffline', '_hasSavedForecast'].forEach((seam) => {
      t.assert(forecastImports.indexOf(seam) !== -1,
        'full widget imports ' + seam + " from ForecastWidget rather than re-deriving it (imports: "
          + forecastImports.join(', ') + ')');
    });
    // …and the day cap is SHARED, not re-spelled: the full panel had its own
    // `slice(0, 5)` twice, which is the same number in three places.
    t.assert(forecastImports.indexOf('FORECAST_DAYS_SHOWN') !== -1,
      'the full panel imports the shared FORECAST_DAYS_SHOWN cap instead of carrying a private copy of the number');
    t.assert((fullSrc.match(/days\.slice\(0, 5\)/g) || []).length === 0,
      '…and no `slice(0, 5)` survives in it (the fetched 16 days are rendered, not discarded)');
    // The point of the change, as a source-level floor: the cap is the provider's
    // 16, and there is no private 5 left anywhere in either forecast surface.
    t.assert(/export var FORECAST_DAYS_SHOWN = 16;/.test(
      fs.readFileSync(path.join(__dirname, 'ForecastWidget.mjs'), 'utf8')),
      'the widget exports ONE day cap, set to the provider\'s 16 (OpenWeatherMap data/2.5/forecast/daily)');
    t.assert((fs.readFileSync(path.join(__dirname, 'ForecastWidget.mjs'), 'utf8')
      .match(/days\.slice\(0, 5\)/g) || []).length === 0,
      'the compact widget renders the fetched days rather than capping at 5');
    t.assert(fullSrc.indexOf("import { forecastDayHazard } from '/js/widgets/WeatherTimelineWidget.mjs'") !== -1,
      'full widget imports the unified hazard helper (forecastDayHazard)');
    // User request: the fcf-haz-card is SHARED — markup, card CSS and the
    // Remind / Add-to-calendar wiring live in WeatherHazardCard.mjs, consumed
    // by BOTH the full panel and the compact widget.
    const hazKitSrc = fs.readFileSync(path.join(__dirname, 'WeatherHazardCard.mjs'), 'utf8');
    t.assert(/import \{[^}]*WEATHER_HAZARD_CARD_CSS[^}]*weatherHazardListHtml[^}]*wireWeatherHazardCards[^}]*\} from '\/js\/widgets\/WeatherHazardCard\.mjs'/.test(fullSrc),
      'full widget imports the shared hazard-card kit');
    t.assert(/WEATHER_HAZARD_CARD_CSS/.test(fullSrc) && /weatherHazardListHtml\(/.test(fullSrc)
      && /wireWeatherHazardCards\(slotEl/.test(fullSrc),
      'full widget embeds the shared card CSS + builds/wires via the shared kit');
    t.assert(/_buildHazards\(wx, i, tripAware\)/.test(fullSrc), 'hazards are scoped to the selected day detail (and read the surface decision)');
    t.assert(/\.fcf-haz-card\{/.test(hazKitSrc), 'shared kit ships the hazard card chrome (fcf-haz-card)');
    t.assert(/\.fcf-haz-card\.red\{/.test(hazKitSrc), 'shared kit ships the red severe card variant');
    t.assert(/weatherHazardListHtml/.test(hazKitSrc) && /fcf-haz-sev/.test(hazKitSrc) && /fcf-haz-time/.test(hazKitSrc),
      'shared kit builds cards with severity tag + time');
    t.assert(/data-fcf-haz-remind/.test(hazKitSrc) && /data-fcf-haz-cal/.test(hazKitSrc),
      'shared kit exposes Remind + Add-to-calendar actions');
    // Regression (user report: "add to calendar doesn't work"): the action
    // buttons sit in .fcf-haz-actions, a SIBLING of the data-holding
    // .fcf-haz-item, so closest('.fcf-haz-item') from the button found
    // nothing. Both actions must resolve the item through the owning card.
    t.assert(/function _hazItemForAction/.test(hazKitSrc) && /_hazItemForAction\(remind\)/.test(hazKitSrc)
      && /_hazItemForAction\(cal\)/.test(hazKitSrc)
      && /closest\(['\"]\.fcf-haz-card['\"]\)/.test(hazKitSrc)
      && /querySelector\(['\"]\.fcf-haz-item['\"]\)/.test(hazKitSrc),
      'shared kit resolves action buttons through the owning card helper');
    t.assert(/scheduleEvent/.test(hazKitSrc) && /globalExecuteCalendarAdd/.test(hazKitSrc)
      && /BEGIN:VCALENDAR/.test(hazKitSrc),
      'shared kit schedules reminders (NotificationCenter) + calendar events (Google seam, ICS fallback)');
    t.assert(!/function _wireHazards/.test(fullSrc) && !/function _scheduleForecastReminder/.test(fullSrc)
      && !/function _addForecastToCalendar/.test(fullSrc) && !/function _hazItemForAction/.test(fullSrc),
      'hazard markup/wiring is NOT duplicated inside the full widget');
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
    t.assert(/fcf-fold-body/.test(fullSrc) && /aria-expanded="' \+ \(collapsed \? 'false' : 'true'\)/.test(fullSrc),
      'fold buttons carry dynamic aria-expanded (opts-in collapsed, else expanded)');
    t.assert(/data-fcf-fold-persist/.test(fullSrc) && /td_fcf_folds/.test(fullSrc),
      'opts-in folds persist state under the td_fcf_folds namespace');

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
    t.assert(foldIds.length === 7 && new Set(foldIds).size === 7,
      '4 foldable shells (5-Day Window + 3 detail modules) render unique fold-body ids (got ' + foldIds.length + ')');

    // 5-Day Window strip is itself a foldable card module (user request),
    // sharing the .fcf-module chrome + the persist opt-in (data attr).
    t.assert(/<section class="fcf-module fcf-day-shell"/.test(slotM.innerHTML) &&
      /aria-controls="fcf-fold-days-0" data-fcf-fold-persist="days">/.test(slotM.innerHTML),
      '5-Day Window strip = foldable card module (fcf-day-shell) with persist opt-in');
    t.assert(/aria-expanded="true" aria-controls="fcf-fold-days-0"/.test(slotM.innerHTML) &&
      /id="fcf-fold-days-0">/.test(slotM.innerHTML) && !/id="fcf-fold-days-0" hidden/.test(slotM.innerHTML),
      '5-Day fold ships expanded by default (tab body visible)');
    // Detail modules default COLLAPSED for new users (2026-11).
    t.assert(/class="fcf-fold-btn fcf-is-collapsed" aria-expanded="false" aria-controls="fcf-fold-metrics-0"/.test(slotM.innerHTML),
      'Day Telemetry ships collapsed by default');
    t.assert(/class="fcf-fold-btn fcf-is-collapsed" aria-expanded="false" aria-controls="fcf-fold-hourly-0"/.test(slotM.innerHTML),
      'Hourly Telemetry ships collapsed by default');
    t.assert(/class="fcf-fold-btn fcf-is-collapsed" aria-expanded="false" aria-controls="fcf-fold-trend-0"/.test(slotM.innerHTML),
      'Temperature Trend ships collapsed by default');
    t.assert(/id="fcf-fold-metrics-0" hidden>/.test(slotM.innerHTML) && /id="fcf-fold-hourly-0" hidden>/.test(slotM.innerHTML),
      'collapsed detail bodies mount hidden by default');

    // Persisted collapsed state (td_fcf_folds) is applied on mount.
    const ctxCol = buildSandbox({ keyAvailable: true, storage: { td_fcf_folds: '{"days":true}' } });
    vm.runInContext(stripEsm(source), ctxCol.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctxCol.sandbox);
    const slotCol = buildMockSlot();
    ctxCol.sandbox.window.mountForecastFull(slotCol, {
      weather: { current: { temp: 15, condition: 'Clear' }, days: moduleDays },
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    t.assert(/class="fcf-fold-btn fcf-is-collapsed" aria-expanded="false" aria-controls="fcf-fold-days-0"/.test(slotCol.innerHTML),
      'persisted collapsed 5-Day strip mounts closed (aria-expanded=false + class)');
    t.assert(/id="fcf-fold-days-0" hidden>/.test(slotCol.innerHTML),
      'persisted collapsed 5-Day strip hides its tab body on mount');

    // Collapsing the strip via the delegated fold listener writes the state
    // back so the next visit restores the closed strip.
    const stackEl = slotM.querySelector('.fcf-stack');
    const dayFoldBtn = makeNode(slotM, '.fcf-fold-btn');
    dayFoldBtn._isFoldButton = true;
    dayFoldBtn.setAttribute('data-fcf-fold-persist', 'days');
    dayFoldBtn.setAttribute('aria-controls', 'fcf-fold-days-0');
    const dayFoldBody = slotM.querySelector('#fcf-fold-days-0');
    const foldEv = { target: dayFoldBtn, _stopped: false, stopPropagation() { this._stopped = true; } };
    (stackEl._listeners.click || []).slice().forEach((handler) => { try { handler(foldEv); } catch (_) {} });
    t.assert(ctxM.sandbox.window.localStorage.getItem('td_fcf_folds') === '{"days":true}',
      'collapsing the 5-Day strip persists {days:true} to td_fcf_folds');
    t.assert(dayFoldBtn.getAttribute('aria-expanded') === 'false' && dayFoldBody.hidden === true,
      'collapse click flips aria-expanded and hides the tab body');

    // Per-day detail modules persist under <module>-<dayIndex> tokens so
    // each day keeps its own state (user request: persist all folds).
    // Detail modules default COLLAPSED (user request 2026-11), so the
    // isolation check seeds day 1 as explicitly expanded (false).
    const ctxPD = buildSandbox({ keyAvailable: true, storage: { td_fcf_folds: '{"metrics-0":true,"metrics-1":false}' } });
    vm.runInContext(stripEsm(source), ctxPD.sandbox);
    vm.runInContext(stripEsm(fullSrc), ctxPD.sandbox);
    const slotPD = buildMockSlot();
    ctxPD.sandbox.window.mountForecastFull(slotPD, {
      weather: { current: { temp: 15, condition: 'Clear' }, days: moduleDays },
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    t.assert(/class="fcf-fold-btn fcf-is-collapsed" aria-expanded="false" aria-controls="fcf-fold-metrics-0"/.test(slotPD.innerHTML) &&
      /aria-expanded="true" aria-controls="fcf-fold-metrics-1"/.test(slotPD.innerHTML),
      'per-day folds persist independently (Day Telemetry collapsed on day 0 only)');
    t.assert(/id="fcf-fold-metrics-0" hidden>/.test(slotPD.innerHTML) &&
      !/id="fcf-fold-metrics-1" hidden/.test(slotPD.innerHTML),
      'only the persisted day-0 metrics body mounts hidden');

    // Collapsing a per-day module on the fresh mount writes its own token.
    const hourlyBtn = makeNode(slotM, '.fcf-fold-btn');
    hourlyBtn._isFoldButton = true;
    hourlyBtn.setAttribute('data-fcf-fold-persist', 'hourly-0');
    hourlyBtn.setAttribute('aria-controls', 'fcf-fold-hourly-0');
    const hourlyEv = { target: hourlyBtn, _stopped: false, stopPropagation() { this._stopped = true; } };
    (stackEl._listeners.click || []).slice().forEach((handler) => { try { handler(hourlyEv); } catch (_) {} });
    const foldsAfter = JSON.parse(ctxM.sandbox.window.localStorage.getItem('td_fcf_folds'));
    t.assert(foldsAfter && foldsAfter.days === true && foldsAfter['hourly-0'] === true,
      'collapsing a per-day module adds its <module>-<dayIndex> token');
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

    // Trip legend + green tint: legend shows only on a TRIP SURFACE with an
    // active draft — the panel reads the same declaration the compact widget
    // does (user report: the dashboard's Forecast must not follow the trip).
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
    const tripWeather = { current: {}, days: [0, 1, 2].map(function (i) {
      return { dt: dtDay(i), actualHigh: 20 + i, actualLow: 10 + i, weekday: 'Day', start: { condition: 'Clear' }, hourly: [{ time: '09:00', slot: { temp: 12, rain: 0, wind: 5 } }] };
    }) };
    ctxT.sandbox.window.mountForecastFull(slotT, {
      weather: tripWeather,
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
      surface: 'active',
    });
    t.assert(slotT.innerHTML.indexOf('Green = Trip Days') !== -1,
      'trip legend renders above the tabs when the trip overlaps the window (trip surface)');
    t.assert(/class="fcf-day-tab trip"/.test(slotT.innerHTML),
      'in-trip day tabs keep the green trip tint');
    t.assert(slotT.innerHTML.indexOf('🎒') === -1 && slotT.innerHTML.indexOf('fcf-trip-chip') === -1,
      'trip days carry NO backpack icon or chip');
    // Same draft, DASHBOARD surface → no legend, no tint: the panel behind the
    // dashboard card states the weather, not the trip.
    const slotTPlain = buildMockSlot();
    ctxT.sandbox.window.mountForecastFull(slotTPlain, {
      weather: tripWeather,
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
      surface: 'dashboard',
    });
    t.assert(slotTPlain.innerHTML.indexOf('Green = Trip Days') === -1,
      'dashboard surface: no trip legend');
    t.assert(!/class="fcf-day-tab trip"/.test(slotTPlain.innerHTML),
      'dashboard surface: no trip tint on the day tabs');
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
    t.assert(slotD.innerHTML.indexOf('DEMO') !== -1,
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
          t.assert(metaNoSeam && metaNoSeam.textContent.indexOf('DEMO') !== -1,
            'no key seam: demo badge reads DEMO (got "' + (metaNoSeam && metaNoSeam.textContent) + '")');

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
            t.assert(slotFull.innerHTML.indexOf('DEMO') === -1 &&
              slotFull.innerHTML.indexOf('plugin-demo-badge') === -1,
              'full widget: keyed failure NEVER shows the demo badge');
          });
        });
      });
    });
  });

  await tester.group('offline with nothing saved ⇒ "no forecast available", never a key message (user request)', (t) => {
    // User request: "if offline I cannot show demo data!! The weather forecast
    // should show the cached if available otherwise show that no forecast is
    // available." With a key configured, demo is suppressed by design, so the
    // offline + no-cache case needs its OWN honest state — the key-connection
    // copy describes a server problem the offline user does not have.
    const dict = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(/_isOffline/.test(source) && /ConnectionMonitor/.test(source) && /navigator\.onLine === false/.test(source),
      'the offline question reads the CANONICAL seam (ConnectionMonitor, else navigator.onLine) — and fails open');
    t.assert(/function _hasSavedForecast/.test(source) && /isUserScoped/.test(source),
      'a "nothing is saved" verdict requires a scoped, definitive cache miss (never a guess)');
    t.assert(/widget\.forecast\.offlineFail\.body/.test(source)
      && /widget\.forecast\.offlineFail\.retryAria/.test(source),
      'the offline state has its own copy keys (never the live-fail ones)');
    t.assert(dict.indexOf("'widget.forecast.offlineFail.body': 'No forecast available") !== -1
      && dict.indexOf("'widget.forecast.offlineFail.body': 'No hay pronóstico disponible") !== -1,
      'the new copy ships in BOTH locales of the app-wide dictionary');

    const loc = JSON.stringify({ lat: 40.4, lon: -3.7 });
    const noCache = {
      isUserScoped() { return true; },
      get() { return null; },
      peek() { return null; },
    };

    // (a) OFFLINE + key + no cache → the offline state, rendered IMMEDIATELY
    // (no request is made, so the card cannot follow a "Live data" shell).
    const ctxOff = buildSandbox({
      keyAvailable: true, connectionStatus: 'offline', appCache: noCache,
      storage: { user_location_coords: loc },
    });
    vm.runInContext(stripEsm(source), ctxOff.sandbox);
    ctxOff.sandbox.window.cachedRpc = function () {
      ctxOff.calls.push({ type: 'rpc' });
      return Promise.reject(new Error('offline'));
    };
    const slotOff = buildMockSlot();
    ctxOff.sandbox.window.mountForecastWidget(slotOff);
    // The CARD's own class, not a substring of the stylesheet that precedes it
    // (FC_ERROR_CSS ships a `.fc-live-error--offline` rule, so a bare class
    // indexOf is satisfied by the CSS alone and passes on any variant).
    t.assert(slotOff._innerHTML.indexOf('class="fc-live-error fc-live-error--offline"') !== -1,
      'offline + no cache renders the OFFLINE state card');
    t.assert(slotOff._innerHTML.indexOf('No forecast available') !== -1
      && slotOff._innerHTML.indexOf('you are offline') !== -1,
      'it says no forecast is available BECAUSE the device is offline');
    t.assert(slotOff._innerHTML.indexOf('weather key') === -1,
      'it never blames the weather key for a missing connection');
    t.assert(slotOff._innerHTML.indexOf('data-fc-live-retry') !== -1,
      'the offline state still offers a Retry');
    t.assert(!ctxOff.calls.some((c) => c.type === 'rpc'),
      'no doomed request is made — the state is stated, not waited for');

    // (b) the SAME shape while ONLINE keeps the key-connection copy: the fix
    // must not replace a true statement with a false one.
    const ctxOn = buildSandbox({
      keyAvailable: true, connectionStatus: 'online', appCache: noCache,
      storage: { user_location_coords: loc },
    });
    vm.runInContext(stripEsm(source), ctxOn.sandbox);
    ctxOn.sandbox.window.cachedRpc = function () {
      ctxOn.calls.push({ type: 'rpc' });
      return Promise.reject(new Error('server down'));
    };
    const slotOn = buildMockSlot();
    ctxOn.sandbox.window.mountForecastWidget(slotOn);
    // Flush a MACROTASK per settle, not a fixed number of microtask ticks: the
    // rejection travels through the widget's own promise chain, so counting
    // ticks is how this assertion gets flaky.
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    return flush().then(() => flush()).then(async () => {
      t.assert(slotOn._innerHTML.indexOf('class="fc-live-error fc-live-error--live"') !== -1,
        'online + failed fetch renders the live-fail card, not the offline one — calls '
          + JSON.stringify(ctxOn.calls));
      t.assert(slotOn._innerHTML.indexOf('weather key is connected') !== -1,
        'online it still states the key connection (the true cause)');

      // (c) OFFLINE + a SAVED forecast → the normal path runs, because the
      // cachedRpc stale fallback is what serves it.
      const savedCache = {
        isUserScoped() { return true; },
        get() { return { days: [{ actualHigh: 9, actualLow: 1, hourly: [] }] }; },
        peek() { return { ts: Date.now(), ttl: 900 }; },
      };
      const ctxSaved = buildSandbox({
        keyAvailable: true, connectionStatus: 'offline', appCache: savedCache,
        storage: { user_location_coords: loc },
      });
      vm.runInContext(stripEsm(source), ctxSaved.sandbox);
      ctxSaved.sandbox.window.cachedRpc = function () {
        ctxSaved.calls.push({ type: 'rpc' });
        return Promise.resolve({ current: {}, days: [], isDemo: false });
      };
      const slotSaved = buildMockSlot();
      ctxSaved.sandbox.window.mountForecastWidget(slotSaved);
      t.assert(ctxSaved.calls.some((c) => c.type === 'rpc'),
        'offline WITH a saved forecast still goes through cachedRpc (the stale fallback serves it)');

      // (d) an UNSCOPED cache cannot answer for this account → never pre-empt.
      const unscoped = {
        isUserScoped() { return false; },
        get() { return null; },
        peek() { return null; },
      };
      const ctxUnscoped = buildSandbox({
        keyAvailable: true, connectionStatus: 'offline', appCache: unscoped,
        storage: { user_location_coords: loc },
      });
      vm.runInContext(stripEsm(source), ctxUnscoped.sandbox);
      ctxUnscoped.sandbox.window.cachedRpc = function () {
        ctxUnscoped.calls.push({ type: 'rpc' });
        return Promise.reject(new Error('offline'));
      };
      const slotUnscoped = buildMockSlot();
      ctxUnscoped.sandbox.window.mountForecastWidget(slotUnscoped);
      t.assert(ctxUnscoped.calls.some((c) => c.type === 'rpc'),
        'an unscoped cache is not evidence of "nothing saved" — the fetch still runs');

      // (e) the FULL panel routes failures through the SAME seam.
      const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
      t.assert(/function _renderFetchFailure/.test(fullSrc)
        && /_isOffline\(\)\) _renderOfflineUnavailable/.test(fullSrc),
        'the full panel routes a failure to the offline state through the shared seam');
      t.assert(/widget\.forecast\.offlineFail\.body/.test(fullSrc),
        'the full panel states the same offline copy as the dashboard card');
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
    t.assert(/_hazardForDay\(day, index\)/.test(heroFn) && /_hazardBadge\(haz/.test(heroFn),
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

  await tester.group('full widget Now row states the real temperature AND the feels-like reading', (t) => {
    // User report: "here shows the real temp and the feel like temp" — the hero
    // showed only the real one. The providers state `feel` as a STRING with its
    // unit ("8°C") while `temp` is a number, and the Now row's number-only guard
    // dropped the felt reading on every real payload.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    const render = (current) => {
      const ctx = buildSandbox({ keyAvailable: true });
      vm.runInContext(stripEsm(source), ctx.sandbox);
      vm.runInContext(stripEsm(fullSrc), ctx.sandbox);
      const slot = buildMockSlot();
      ctx.sandbox.window.mountForecastFull(slot, {
        weather: {
          current: current,
          days: [{ actualHigh: 13, actualLow: 4, weekday: 'Sat', start: { condition: 'Clear' }, hourly: [] }],
        },
        homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
      });
      return slot._innerHTML || slot.innerHTML || '';
    };

    // 1. The real payload shape: temp is a number, feel is a unit string.
    const real = render({ temp: 11, feel: '8°C', condition: 'Clear', rain: 0, wind: 3, humidity: 69 });
    t.assert(real.indexOf('fcf-hero-now-temp') !== -1, 'the Now row renders (precondition)');
    t.assert(real.indexOf('>11°<') !== -1, 'the Now row states the real temperature (11°)');
    t.assert(real.indexOf('fcf-hero-now-feel') !== -1 && real.indexOf('Feels 8°') !== -1,
      'and the feels-like reading from the unit string ("Feels 8°")');

    // 2. A numeric feel (offline/demo payloads) and the `feelsLike` alias are
    //    the same reading under their own spellings — neither may go silent.
    const numeric = render({ temp: 20, feel: 17, condition: 'Clear' });
    t.assert(numeric.indexOf('Feels 17°') !== -1, 'a numeric feel renders too');
    const alias = render({ temp: 20, feelsLike: '14°C', condition: 'Clear' });
    t.assert(alias.indexOf('Feels 14°') !== -1, 'and the `feelsLike` spelling is accepted');

    // The condition glyph is not self-explanatory (user report 2026-11-18: a
    // 🌫️ in the Now row said nothing), so the row states the word beside it —
    // on the full view AND on the dashboard card, from one shared vocabulary.
    const foggy = render({ temp: 9, feel: 7, condition: 'Fog' });
    t.assert(/class="fcf-hero-now-cond">Fog</.test(foggy),
      'the full Now row names the condition the glyph stands for (got ' + foggy.slice(0, 400) + ')');

    const dash = buildSandbox({ keyAvailable: true });
    vm.runInContext(stripEsm(source), dash.sandbox);
    const dashSlot = buildMockSlot();
    dash.sandbox.window.mountForecastWidget(dashSlot, {
      weather: {
        current: { temp: 9, feel: 7, condition: 'Fog' },
        days: [{ actualHigh: 13, actualLow: 4, weekday: 'Sat', start: { condition: 'Fog' }, hourly: [] }],
      },
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    const dashHtml = dashSlot._innerHTML || dashSlot.innerHTML || '';
    t.assert(/fcf-hero-now-cond[^>]*>Fog</.test(dashHtml) || /data-bind="fc-hero-now-cond"/.test(dashHtml),
      'the dashboard card Now row carries the same condition word (got ' + dashHtml.slice(0, 400) + ')');
  });

  await tester.group('full widget: states the forecast\'s own time and drops today hours/hazards already past (user report)', (t) => {
    // User report: the header read "Updated 22:15" while Hourly Telemetry led
    // with 17:00 and the hazard card warned about 17:00. Both came from ONE
    // stale payload served by the six-hour client cache: the server builds
    // Today's blocks from the payload's observation time, and the badge was
    // built from the paint clock, so the panel described yesterday's-first
    // hours as now. The badge must state the payload's time; today's strip,
    // trend and hazard detection must read only the blocks still ahead.
    const now = Date.now();
    const hhmm = (d) => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const stampMs = now - 5 * 3600000;
    const past1 = hhmm(new Date(now - 5 * 3600000));
    const past2 = hhmm(new Date(now - 2 * 3600000));
    const upcoming = hhmm(new Date(now + 90 * 60000));
    const staleDays = [{
      actualHigh: 20, actualLow: 16, weekday: 'Thu', dateLabel: '18/10', start: { condition: 'Rain' },
      hourly: [
        // The heavy block that WAS the peak when this payload was built —
        // history by the time the panel is opened.
        { time: past1, dt: Math.floor((now - 5 * 3600000) / 1000), slot: { temp: 20, rain: 100, wind: 14, precipMm: 5.6 } },
        { time: past2, dt: Math.floor((now - 2 * 3600000) / 1000), slot: { temp: 18, rain: 98, wind: 14, precipMm: 2.3 } },
        { time: upcoming, dt: Math.floor((now + 90 * 60000) / 1000), slot: { temp: 16, rain: 20, wind: 9 } }
      ]
    }];
    const staleWeather = {
      lastUpdatedRaw: stampMs,
      lastUpdated: hhmm(new Date(stampMs)),
      current: { temp: 20, condition: 'Rain', dt: Math.floor(stampMs / 1000) },
      days: staleDays
    };
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    const context = buildSandbox({ keyAvailable: true });
    vm.runInContext(stripEsm(source), context.sandbox);
    vm.runInContext(stripEsm(fullSrc), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastFull(slot, {
      weather: staleWeather,
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    t.assert(slot._innerHTML.indexOf('Updated ' + hhmm(new Date(stampMs))) !== -1,
      'header badge states the payload\'s observation time, not the paint clock');
    t.assert(slot._innerHTML.indexOf('fcf-h-time">' + past1) === -1
      && slot._innerHTML.indexOf('fcf-h-time">' + past2) === -1,
      'expired hourly cells are not rendered as a forecast');
    t.assert(slot._innerHTML.indexOf('fcf-h-time">' + upcoming) !== -1,
      'the block still ahead stays in the strip');
    t.assert(slot._innerHTML.indexOf('data-fcf-hour-count="1"') !== -1,
      'only the future block is counted (got '
      + (/data-fcf-hour-count="(\d+)"/.exec(slot._innerHTML) || [])[1] + ')');
    t.assert(slot._innerHTML.indexOf('class="fcf-hero-warn') === -1
      && slot._innerHTML.indexOf('class="fcf-haz-card') === -1,
      'a hazard whose hour has passed is not presented as an active warning');
    t.assert(slot._innerHTML.indexOf('wt-haz-chip show') === -1,
      'the header hazard count is derived from the same surviving blocks');

    // The clock, not the day tab, is what excludes a block: the SAME shape
    // with an observation time of now keeps its heavy block and its hazard.
    const freshWeather = {
      lastUpdatedRaw: now,
      current: { temp: 16, condition: 'Rain', dt: Math.floor(now / 1000) },
      days: [{
        actualHigh: 18, actualLow: 14, weekday: 'Thu', dateLabel: '18/10', start: { condition: 'Rain' },
        hourly: [{
          time: upcoming, dt: Math.floor((now + 90 * 60000) / 1000),
          slot: { temp: 16, rain: 100, wind: 14, precipMm: 5.6 }
        }]
      }]
    };
    const slotFresh = buildMockSlot();
    context.sandbox.window.mountForecastFull(slotFresh, {
      weather: freshWeather,
      homeLocation: { lat: 40.4, lon: -3.7, name: 'Test' },
    });
    t.assert(slotFresh._innerHTML.indexOf('class="fcf-haz-card') !== -1,
      'a hazard still ahead of the clock keeps its action card');
    t.assert(slotFresh._innerHTML.indexOf('Updated ' + hhmm(new Date(now))) !== -1,
      'a fresh payload stamps its own time');
  });

  await tester.group('full widget: a stale cached payload is painted as-is and waits for Refresh', (t) => {
    // cachedRpc serves getWeatherForecast for up to six hours without telling
    // the caller the entry's age. The panel paints that cached payload and
    // STATES its age — it never asks for a replacement on its own (user
    // request 2026-11-19: "the only time we refresh is if the user actually
    // uses the refresh button").
    const now = Date.now();
    const calls = [];
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    const context = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    vm.runInContext(stripEsm(fullSrc), context.sandbox);
    const stale = {
      lastUpdatedRaw: now - 5 * 3600000,
      current: { temp: 20, condition: 'Rain', dt: Math.floor((now - 5 * 3600000) / 1000) },
      days: [{ actualHigh: 20, actualLow: 16, weekday: 'Thu', start: { condition: 'Rain' }, hourly: [] }]
    };
    context.sandbox.window.cachedRpc = function (method, params, mode, flag, opts) {
      calls.push({ method, forceRefresh: !!(opts && opts.forceRefresh), flag });
      return Promise.resolve(stale);
    };
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastFull(slot);
    return Promise.resolve().then(() => Promise.resolve()).then(() => Promise.resolve()).then(() => {
      t.assert(calls.length === 1,
        'a stale cached payload triggers NO automatic refresh (got ' + calls.length + ' calls)');
      t.assert(calls[0] && calls[0].forceRefresh === false,
        'the one read is the cache-first call, not a forced refresh');
      t.assert(calls.every((call) => call.method === 'getWeatherForecast'),
        'the cached paint uses the forecast RPC');
    });
  });

  await tester.group('Spanish demo copy is localized', (t) => {
    const context = buildSandbox({ locale: 'es' });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot);
    t.assert(slot.querySelector('[data-bind="fc-meta"]').textContent.indexOf('DEMO') !== -1, 'Spanish demo label is rendered');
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
    // Live path: hero temp carries the theme grade class. The canonical scale
    // (window.forecastTempGrade) is freezing ≤0 · cold ≤8 · mild ≤14 ·
    // warm ≤30 · hot ≤34 · warn ≤36 · severe ≤38 · extreme above, so 17° is
    // warm — the widget's class must be exactly what that shared function
    // returns, which is what keeps the two widgets on one temperature scale.
    const ctxLive = buildSandbox({ keyAvailable: true, storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) } });
    vm.runInContext(stripEsm(source), ctxLive.sandbox);
    const slotLive = buildMockSlot();
    ctxLive.sandbox.window.mountForecastWidget(slotLive, { weather: LIVE_WEATHER });
    const tempEl = slotLive.querySelector('[data-bind="fc-hero-temp"]');
    t.assert((tempEl.getAttribute('class') || '').indexOf('fc-grade-warm') !== -1,
      'hero temp carries the theme grade class (17° → fc-grade-warm)');
    t.assert((tempEl.getAttribute('class') || '').indexOf('fc-grade-' + ctxLive.sandbox.window.forecastTempGrade(17)) !== -1,
      'hero temp grade comes from the shared window.forecastTempGrade scale');
    t.assert(ctxLive.sandbox.window.forecastTempGrade(14) === 'mild'
      && ctxLive.sandbox.window.forecastTempGrade(15) === 'warm',
      'canonical scale boundary: mild ends at 14°C, warm starts at 15°C');
  });

  await tester.group('trip day-range: a TRIP surface highlights in-window days with the green tint + Trip chip', (t) => {
    // User request: the forecast highlights the trip's day range on the
    // in-range day cards (the explanatory note was removed per user
    // request). Build a synthetic 4-day forecast whose days carry dt
    // timestamps so _readTripWindow can map them to calendar days.
    //
    // TRIP CONTEXT IS DECLARED (user report: "when mounted on the dashboard,
    // it should only show the forecast without taking into account the active
    // trip"): every mount below passes `activeTripSummary: true`, which is how
    // the Active Trip canvas marks its own slots. A mount that does NOT say so
    // gets the plain forecast even with an overlapping draft on disk — pinned
    // at the end of this group.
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
    ctxIn.sandbox.window.mountForecastWidget(slotIn, { weather: TRIP_WEATHER, activeTripSummary: true });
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
    ctxOut.sandbox.window.mountForecastWidget(slotOut, { weather: TRIP_WEATHER, activeTripSummary: true });
    t.assert(!slotOut.querySelector('[data-bind="fc-day-0"]').classList.contains('fc-day-trip'),
      'no day highlighted when the trip start is outside the forecast');

    // No draft → note hidden, no highlights.
    const ctxNone = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), ctxNone.sandbox);
    const slotNone = buildMockSlot();
    ctxNone.sandbox.window.mountForecastWidget(slotNone, { weather: TRIP_WEATHER, activeTripSummary: true });
    t.assert(!slotNone.querySelector('[data-bind="fc-day-0"]').classList.contains('fc-day-trip'),
      'no highlight without a draft');

    // Quick trip (sub-day, e.g. a 2h loop): the range must collapse to the
    // single start day only — matches the chip's formatStartRange
    // (same-day → start only). User request: chip says 'Quick Trip · 2h'.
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
    ctxQuick.sandbox.window.mountForecastWidget(slotQuick, { weather: TRIP_WEATHER, activeTripSummary: true });
    t.assert(!slotQuick.querySelector('[data-bind="fc-day-1"]').classList.contains('fc-day-trip'),
      'quick trip highlights only the start day, not the next day');

    // ── The dashboard mount is TRIP-BLIND (user report) ─────────────
    // Same overlapping draft, same forecast, NO declaration → a plain
    // forecast for the place. This is the reported bug: the dashboard card
    // used to tint the trip's days, chip them and (when the trip was overdue)
    // claim the forecast was for the trip window.
    const ctxPlain = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        user_location_name: 'Nowhere',
        td_shell_designer_draft: overlapDraft,
      },
    });
    vm.runInContext(stripEsm(source), ctxPlain.sandbox);
    // The trip is OVERDUE: the trip-window note's own trigger, which a plain
    // mount must not honour. Set on the sandbox window because the widget
    // reads it at render time.
    ctxPlain.sandbox.window.atActiveTripOverdue = function () { return true; };
    const slotPlain = buildMockSlot();
    ctxPlain.sandbox.window.mountForecastWidget(slotPlain, { weather: TRIP_WEATHER });
    t.assert(!slotPlain.querySelector('[data-bind="fc-day-0"]').classList.contains('fc-day-trip')
      && !slotPlain.querySelector('[data-bind="fc-day-1"]').classList.contains('fc-day-trip'),
      'plain mount: no trip tint on the in-window days');
    t.assert(slotPlain.querySelector('[data-bind="fc-trip-0"]').hidden === true,
      'plain mount: no Trip chip');
    t.assert(slotPlain.querySelector('[data-bind="fc-stale-note"]').hidden === true,
      'plain mount: the trip-window stale note stays hidden even when the trip is overdue');
    // The location control offers the PLACE, not the trip's places.
    const plainSelectHtml = slotPlain.querySelector('#fc-loc-select').innerHTML;
    t.assert((String(plainSelectHtml).match(/<option/g) || []).length === 1,
      'plain mount: exactly one location option (got ' + plainSelectHtml + ')');
    t.assert(String(plainSelectHtml).indexOf('malagon') === -1 && String(plainSelectHtml).indexOf('🚩') === -1,
      'plain mount: no trip waypoint offered as a forecast place');
    t.assert(slotPlain.querySelector('#fc-loc-select').disabled === true,
      'plain mount: the one-place control is disabled (it is a statement, not a chooser)');
    // ...and a disabled control dispatches no click, so the pill is a BUTTON
    // over the same place: tapping it opens what we know about that place
    // (user request). A trip surface with several places keeps the select.
    t.assert(slotPlain.querySelector('#fc-loc-select').hidden === true,
      'plain mount: the dead select is hidden under the details button');
    t.assert(slotPlain.querySelector('#fc-loc-info').hidden === false,
      'plain mount: the details button is the control the user taps');
    let plainDetails = null;
    ctxPlain.sandbox.window.globalOpenPlaceDetails = function (opts) { plainDetails = opts; return true; };
    const plainInfoClick = (slotPlain.querySelector('#fc-loc-info')._listeners.click || [])[0];
    if (plainInfoClick) plainInfoClick({ preventDefault() { }, stopPropagation() { } });
    t.assert(plainDetails !== null,
      'tapping the one-place pill opens the canonical place details');

    // ...and `surface: 'active'` is the OTHER canonical declaration (the prop
    // globalOpenWidgetFullPanel attaches for the AT canvas).
    const ctxSurface = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        td_shell_designer_draft: overlapDraft,
      },
    });
    vm.runInContext(stripEsm(source), ctxSurface.sandbox);
    const slotSurface = buildMockSlot();
    ctxSurface.sandbox.window.mountForecastWidget(slotSurface, { weather: TRIP_WEATHER, surface: 'active' });
    t.assert(slotSurface.querySelector('[data-bind="fc-day-0"]').classList.contains('fc-day-trip'),
      'surface: "active" declares the trip too (full-panel surface prop)');

    // The flag survives the widget's own remount (↻ Refresh passes no
    // declaration): a trip surface must not quietly become plain.
    ctxIn.sandbox.window.refreshForecastWidget(slotIn, { weather: TRIP_WEATHER });
    t.assert(slotIn.querySelector('[data-bind="fc-day-0"]').classList.contains('fc-day-trip'),
      'the declared trip context sticks to the slot across a remount');
    // ...while a remount of the PLAIN card stays plain.
    ctxPlain.sandbox.window.refreshForecastWidget(slotPlain, { weather: TRIP_WEATHER });
    t.assert(!slotPlain.querySelector('[data-bind="fc-day-0"]').classList.contains('fc-day-trip'),
      'the plain mount stays trip-blind across a remount');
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
    t.assert(slot.querySelector('[data-bind="fc-meta"]').hidden === true,
      'scenario override ignored with a key: badge stays hidden for live data (got "'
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
    t.assert(slot.querySelector('[data-bind="fc-meta"]').hidden === true, 'live mount hides the status badge');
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

  await tester.group('location select: a waypoint swap reads the device copy first (never forceRefresh)', (t) => {
    // User report: "changing this [the forecast widget's location select]
    // doesn't load the cached forecast previously (supposedly cached)". A
    // forced remount bypassed the AppCache TTL and the device copy with it, so
    // the place we already hold data for came back as placeholders — the one
    // path that must be cache-first (like the location store's own remount) was
    // the select.
    const context = buildSandbox({
      keyAvailable: true,
      // A home exists, otherwise the mount renders its "set a location" demo
      // state and never reaches a fetch (the swap's cache semantics are what
      // this group is about).
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    let calls = 0;
    let lastArgs = null;
    context.sandbox.window.cachedRpc = function () {
      calls += 1;
      lastArgs = Array.prototype.slice.call(arguments);
      return Promise.resolve({ current: { temp: 21, condition: 'Clear' }, days: [LIVE_WEATHER.days[0]] });
    };
    context.sandbox.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Madrid', originName: 'Madrid',
      destination: 'Yosemite', destinationName: 'Yosemite',
      envForecastLoc: 'origin',
      startDate: new Date().toISOString().slice(0, 16), durationDays: 2,
    }));
    const slot = buildMockSlot();
    // Trip surface: the canonical-key swap writes through to the trip draft,
    // which only a mount that declares the trip does (a plain mount offers the
    // place alone and has nothing to swap to).
    context.sandbox.window.mountForecastWidget(slot, { weather: LIVE_WEATHER, activeTripSummary: true });
    const select = slot.querySelector('#fc-loc-select');
    t.assert(!!select, 'the location select is wired at mount');
    const handler = select && (select._listeners.change || [])[0];
    t.assert(typeof handler === 'function', '...and it has a change handler');
    select.value = 'destination';
    handler({ stopPropagation() {} });
    t.assert(calls >= 1, 'the swap asks for the newly selected place');
    t.assert(lastArgs && lastArgs[3] === false && !(lastArgs[4] && lastArgs[4].forceRefresh === true),
      'the swap is cache-first — a warm device copy paints instead of placeholders');
    t.assert(context.sandbox.window.localStorage.getItem('td_shell_designer_draft')
      .indexOf('"envForecastLoc":"destination"') !== -1,
      'the selection is written through to the trip draft');
    return Promise.resolve().then(function () { return Promise.resolve(); });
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

    // The Today hazard area is the SHARED fcf-haz-card action list (user
    // request): red card for a heatwave today, yellow card for a hot day,
    // nothing for a clear day — same severity palette as the hero ⚠ badge.
    const todayCards36 = slot36.querySelector('[data-bind="fc-haz-cards"]');
    const html36 = (todayCards36 && todayCards36.innerHTML) || '';
    t.assert(!!todayCards36 && todayCards36.hidden === false &&
      html36.indexOf('class="fcf-haz-card red"') !== -1 &&
      html36.indexOf('Severe') !== -1 &&
      html36.indexOf('class="fcf-haz-ico"') !== -1 &&
      html36.indexOf('🥵') !== -1 &&
      // Time shows ONCE: the graded claim in .fcf-haz-txt ends at the value
      // (no "around 14:00" inside), and the time chip carries 14:00. The
      // full copy still lives on the data-fcf-haz-name/sub attrs (reminders).
      html36.indexOf('fcf-haz-txt">Heatwave up to <span class="fcf-hz-val fcf-hz-grade-hot">36°C</span></span>') !== -1 &&
      html36.indexOf('fcf-haz-time">14:00</span>') !== -1,
      'heatwave today → RED fcf-haz-card: Severe chip + 🥵 icon + 36°C graded hot, time shown once in the chip');
    const slotYellow = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slotYellow, { weather: heatWeather(33, 36, 29) });
    const todayCardsYellow = slotYellow.querySelector('[data-bind="fc-haz-cards"]');
    const htmlYellow = (todayCardsYellow && todayCardsYellow.innerHTML) || '';
    t.assert(!!todayCardsYellow && todayCardsYellow.hidden === false &&
      htmlYellow.indexOf('class="fcf-haz-card yellow"') !== -1 &&
      htmlYellow.indexOf('Caution') !== -1 &&
      htmlYellow.indexOf('🥵') !== -1 &&
      htmlYellow.indexOf('fcf-haz-txt">Hot day up to <span class="fcf-hz-val fcf-hz-grade-hot">33°C</span></span>') !== -1 &&
      htmlYellow.indexOf('fcf-haz-time">14:00</span>') !== -1,
      'hot-day today → YELLOW fcf-haz-card: Caution chip + 🥵 icon + 33°C graded hot, time shown once in the chip');
    t.assert(todayCardsYellow.innerHTML.indexOf('data-fcf-haz-cal="1"') !== -1,
      'hazard card ships the Add-to-calendar action (remind is source-gated on the notifications plugin)');
    // Clear-day today → the hazard list stays hidden + empty.
    const slotClear = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slotClear, { weather: heatWeather(29, 33, 36) });
    const todayCardsClear = slotClear.querySelector('[data-bind="fc-haz-cards"]');
    t.assert(!!todayCardsClear && todayCardsClear.hidden === true && todayCardsClear.innerHTML === '',
      'clear today → Today hazard list hidden + empty');
  });

  await tester.group('compact widget: Today hazard cards share the Remind + Add-to-calendar actions with Forecast Detail', (t) => {
    // User request: the fcf-haz-card is shared — the compact Today hazard
    // list must offer the SAME Remind me + Add to calendar actions as the
    // full panel, wired through the shared WeatherHazardCard kit.
    const context = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    context.sandbox.window.NotificationCenter = {
      scheduleEvent(ev) { context.calls.push({ type: 'schedule', ev }); return true; },
    };
    context.sandbox.window.globalExecuteCalendarAdd = function (a, name, iso, opts) {
      context.calls.push({ type: 'calendar', name, iso });
    };
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    const todayDt = Math.floor(Date.now() / 1000);
    context.sandbox.window.mountForecastWidget(slot, {
      weather: {
        current: { temp: 36, condition: 'Clear' },
        days: [{
          dt: todayDt, actualHigh: 36, actualLow: 24, weekday: 'Tue', start: { condition: 'Clear' },
          hourly: [
            { time: '08:00', slot: { temp: 26, rain: 0, wind: 5 } },
            { time: '14:00', slot: { temp: 36, rain: 0, wind: 8 } },
          ],
        }],
      },
    });
    const host = slot.querySelector('[data-bind="fc-haz-cards"]');
    t.assert(!!host && host.hidden === false && /data-fcf-haz-remind="1"/.test(host.innerHTML) &&
      /data-fcf-haz-cal="1"/.test(host.innerHTML),
      'remind + calendar actions render when the notifications plugin is enabled');

    // Model the card DOM the delegated handler navigates: action buttons
    // resolve their data item through the owning .fcf-haz-card (sibling).
    const fire = new Date(todayDt * 1000);
    fire.setHours(14, 0, 0, 0);
    const expectedAt = String(fire.getTime());
    const itemEl = {
      _a: {
        'data-fcf-haz-at': expectedAt,
        'data-fcf-haz-name': 'Today · Heatwave up to 36°C around 14:00',
        'data-fcf-haz-sub': 'Heatwave up to 36°C around 14:00',
      },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._a, k) ? this._a[k] : null; },
    };
    const cardEl = {
      closest(s) { return s === '.fcf-haz-card' ? this : null; },
      querySelector(s) { return s === '.fcf-haz-item' ? itemEl : null; },
    };
    const mkBtn = function (attr) {
      const classes = new Set();
      return {
        _text: '',
        classList: {
          add(c) { classes.add(c); },
          contains(c) { return classes.has(c); },
        },
        set textContent(v) { this._text = String(v); },
        get textContent() { return this._text; },
        closest(s) {
          if (s === attr) return this;
          if (s === '.fcf-haz-card') return cardEl;
          return null;
        },
      };
    };
    const fireClick = function (target) {
      (slot._listeners.click || []).slice().forEach((handler) => { try { handler({ target, preventDefault() {}, stopPropagation() {} }); } catch (_) {} });
    };

    const remindBtn = mkBtn('[data-fcf-haz-remind]');
    fireClick(remindBtn);
    const scheduled = context.calls.filter((c) => c.type === 'schedule');
    t.assert(scheduled.length === 1 && scheduled[0].ev.id === 'forecast-hazard|Today · Heatwave up to 36°C around 14:00' &&
      scheduled[0].ev.title === 'Weather hazard: Today · Heatwave up to 36°C around 14:00' &&
      String(scheduled[0].ev.atMs) === expectedAt && scheduled[0].ev.icon === '⚠️',
      'Remind me schedules the hazard at its fire time via NotificationCenter (got ' + JSON.stringify(scheduled.map((s) => s.ev)) + ')');
    t.assert(remindBtn.textContent === '✓ Reminder set' && remindBtn.classList.contains('scheduled'),
      'scheduled reminder flips the action button state (text=' + JSON.stringify(remindBtn.textContent) + ')');

    const calBtn = mkBtn('[data-fcf-haz-cal]');
    fireClick(calBtn);
    const cal = context.calls.filter((c) => c.type === 'calendar');
    t.assert(cal.length === 1 && /Heatwave up to 36°C/.test(cal[0].name),
      'Add to calendar goes through the canonical globalExecuteCalendarAdd seam');

    // Row tap toggles the actions row (aria-expanded), like the full panel.
    const toggleBtn = {
      _open: false,
      getAttribute(k) { return k === 'aria-expanded' ? (this._open ? 'true' : 'false') : null; },
      setAttribute(k, v) { if (k === 'aria-expanded') this._open = v === 'true'; },
      closest(s) { return s === '[data-fcf-haz-toggle]' ? this : null; },
    };
    fireClick(toggleBtn);
    t.assert(toggleBtn._open === true, 'tapping a hazard card toggles its actions row (aria-expanded=true)');
  });

  await tester.group('hazard card scenarios: icons + graded values cover cold / wind / rain (shared kit)', async (t) => {
    // User request: "if heatwave can we add a heatwave icon, color grade the
    // degrees too … cover other scenarios like cold, windy etc". The kit's
    // hazardTextMarkup grades every embedded °C / km/h / % figure with the
    // same scales the forecast cards + WT_HAZ thresholds use, and the card
    // builder shows the scenario icon (own ico first, then inferred from the
    // copy). Unit-level here; the compact mounts above assert the real DOM.
    const kit = await import('./WeatherHazardCard.mjs');
    const mk = (text) => kit.hazardTextMarkup(text);
    t.assert(/grade-freezing">-2°C<\/span>/.test(mk('Freezing low of <b>-2°C</b> near 06:00')),
      'freezing low degrees grade freezing (ice blue)');
    t.assert(/grade-cold">8°C<\/span>/.test(mk('Cold day down to <b>8°C</b> around 09:00')),
      '8°C degrees grade cold');
    t.assert(/grade-warm">29°C<\/span>/.test(mk('Hot day up to <b>29°C</b> around 15:00')),
      '29°C grades warm, not hot');
    t.assert(/grade-hot">39°C<\/span>/.test(mk('Heatwave up to <b>39°C</b> around 17:00')),
      '39°C heatwave degrees grade hot (red)');
    t.assert(/grade-warn">41 km\/h<\/span>/.test(mk('High gusts to <b>41 km/h</b> around 15:00')),
      '41 km/h wind grades warn (≥40 yellow)');
    t.assert(/grade-severe">48 km\/h<\/span>/.test(mk('High gusts to <b>48 km/h</b> around 15:00')),
      '48 km/h wind grades severe (≥45 red)');
    t.assert(/grade-warn">65%<\/span>/.test(mk('Heavy rain up to <b>65%</b> around 13:00')),
      '65% rain grades warn (≥60 yellow)');
    t.assert(/grade-severe">85%<\/span>/.test(mk('Heavy rain up to <b>85%</b> around 13:00')),
      '85% rain grades severe (≥80 red)');
    t.assert(mk('Heat up to <b>39°C</b> & high') === 'Heat up to <span class="fcf-hz-val fcf-hz-grade-hot">39°C</span> &amp; high',
      'non-value copy stays escaped around graded values');
    // Scenario icons: own ico wins, bare hazards infer one from the copy.
    const withIco = kit.weatherHazardListHtml({ severity: 'red', hazards: [{ ico: '💨', text: 'Freezing low of -2°C', time: '06:00' }] }, {});
    t.assert(withIco.indexOf('💨') !== -1, 'explicit hazard ico is used');
    const cold = kit.weatherHazardListHtml({ severity: 'yellow', hazards: [{ text: 'Freezing low of -2°C near 06:00', time: '06:00' }] }, {});
    t.assert(cold.indexOf('🥶') !== -1, 'cold hazard infers the 🥶 icon');
    const wind = kit.weatherHazardListHtml({ severity: 'yellow', hazards: [{ text: 'High gusts to 41 km/h around 15:00', time: '15:00' }] }, {});
    t.assert(wind.indexOf('💨') !== -1, 'wind hazard infers the 💨 icon');
    const rain = kit.weatherHazardListHtml({ severity: 'yellow', hazards: [{ text: 'Heavy rain up to 65% around 13:00', time: '13:00' }] }, {});
    t.assert(rain.indexOf('🌧️') !== -1, 'rain hazard infers the 🌧️ icon');
    const heat = kit.weatherHazardListHtml({ severity: 'red', hazards: [{ text: 'Heatwave up to 39°C around 17:00', time: '17:00' }] }, {});
    t.assert(heat.indexOf('🥵') !== -1 && heat.indexOf('⚠️') === -1,
      'heatwave infers the 🥵 icon (no generic ⚠️)');
    // Time shown ONCE (user request): when a .fcf-haz-time chip renders, the
    // visible copy drops the sentence-final "around/near HH:MM" phrase; the
    // full copy stays on the data attrs (reminder/calendar names).
    t.assert(heat.indexOf('fcf-haz-txt">Heatwave up to <span class="fcf-hz-val fcf-hz-grade-hot">39°C</span></span>') !== -1 &&
      heat.indexOf('fcf-haz-time">17:00</span>') !== -1,
      'with a time chip: the copy ends at the graded value and the chip carries the time');
    t.assert(heat.indexOf('data-fcf-haz-sub="Heatwave up to 39°C around 17:00"') !== -1,
      'the full copy (incl. time) still names the reminder on data-fcf-haz-sub');
    const noTime = kit.weatherHazardListHtml({ severity: 'red', hazards: [{ text: 'Heatwave up to 39°C around 17:00' }] }, {});
    t.assert(noTime.indexOf('around 17:00</span>') !== -1 && noTime.indexOf('fcf-haz-time') === -1,
      'no time chip → the full copy (incl. the time phrase) stays intact');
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
    // Feels-like reuses the temperature scale (not the wind/humidity one), so
    // 16°C grades warm under the canonical bands above.
    t.assert((feelEl.getAttribute('class') || '').indexOf('fc-grade-warm') !== -1,
      '16°C feels → fc-grade-warm (temperature scale, mild ends at 14°C)');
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
    t.assert(cls('fc-today-feel').indexOf('fc-grade-warm') !== -1, '16°C feels → fc-grade-warm (temperature scale)');
    t.assert(cls('fc-today-wind').indexOf('fc-grade-severe') !== -1, '40 km/h wind → fc-grade-severe');
    t.assert(cls('fc-today-humidity').indexOf('fc-grade-severe') !== -1, '90% humidity → fc-grade-severe');
    t.assert(cls('fc-today-clouds').indexOf('fc-grade-severe') !== -1, '80% clouds → fc-grade-severe');
  });

  await tester.group('compact widget: Today hourly strip is collapsible + persisted (user request, collapsed by default for new users)', (t) => {
    // User request: "class=fc-today-hourly — add a collapsible button here too
    // (persist it)". Same fold idiom as Forecast Detail: the section title
    // row is the toggle (▾ chevron rotates via aria-expanded) and the
    // collapsed state survives reloads under td_fc_hourly_fold.
    const tplSrc = fs.readFileSync(path.join(__dirname, 'ForecastWidget.mjs'), 'utf8');
    t.assert(/fc-hourly-fold/.test(tplSrc) && /aria-controls="fc-hourly-wrap"/.test(tplSrc),
      'the hourly title row ships a fold toggle controlling the wrap');
    t.assert(/fc-hourly-chev/.test(tplSrc) && /td_fc_hourly_fold/.test(tplSrc),
      'toggle carries the rotating chevron + persistence key');

    // Stored collapsed ('0') → mount renders the strip closed.
    const ctxCollapsed = buildSandbox({
      keyAvailable: true,
      storage: {
        user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }),
        td_fc_hourly_fold: '0',
      },
    });
    vm.runInContext(stripEsm(source), ctxCollapsed.sandbox);
    const slotC = buildMockSlot();
    ctxCollapsed.sandbox.window.mountForecastWidget(slotC, { weather: LIVE_WEATHER });
    const btnC = slotC.querySelector('.fc-hourly-fold');
    const wrapC = slotC.querySelector('#fc-hourly-wrap');
    t.assert(!!btnC && btnC.getAttribute('aria-expanded') === 'false',
      'persisted collapse applies: toggle starts aria-expanded=false');
    t.assert(!!wrapC && wrapC.hidden === true, 'persisted collapse hides the hourly strip');

    // Click the toggle → expands, flips aria, persists '1'.
    const fire = { closest(s) { return s === '.fc-hourly-fold' ? btnC : null; } };
    slotC.dispatchClick(fire);
    t.assert(btnC.getAttribute('aria-expanded') === 'true' && wrapC.hidden === false,
      'toggle click expands the strip + flips aria-expanded');
    t.assert(ctxCollapsed.sandbox.window.localStorage.getItem('td_fc_hourly_fold') === '1',
      'expand state persists (td_fc_hourly_fold=1)');

    // Second click → collapses again + persists '0'.
    slotC.dispatchClick(fire);
    t.assert(btnC.getAttribute('aria-expanded') === 'false' && wrapC.hidden === true,
      'second click re-collapses the strip');
    t.assert(ctxCollapsed.sandbox.window.localStorage.getItem('td_fc_hourly_fold') === '0',
      'collapse state persists (td_fc_hourly_fold=0)');

    // Missing key → collapsed by default for new users (TODO 15).
    const ctxOpen = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), ctxOpen.sandbox);
    const slotO = buildMockSlot();
    ctxOpen.sandbox.window.mountForecastWidget(slotO, { weather: LIVE_WEATHER });
    const wrapO = slotO.querySelector('#fc-hourly-wrap');
    const btnO = slotO.querySelector('.fc-hourly-fold');
    t.assert(!!btnO && btnO.getAttribute('aria-expanded') === 'false' && wrapO.hidden === true,
      'no stored key → strip starts collapsed (new users)');
  });

  await tester.group('live card tap opens Forecast Detail on ANY host (Active Trip canvas regression)', (t) => {
    // User report: on the Active Trip canvas the compact forecast card did
    // not open the full panel — the dashboard grid has a host-level
    // tap-to-full delegation but the AT canvas has none, and the LIVE
    // widget only wired taps onto day-cards/hour-chips, so a tap on the
    // hero/background silently did nothing there. Fix: the widget itself
    // binds ONE slot-level tap → full-panel listener in BOTH live and demo
    // states, so any host (dashboard, AT canvas, gallery) behaves the same.
    const context = buildSandbox({
      keyAvailable: true,
      storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) },
    });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot, { weather: LIVE_WEATHER });

    // Card BACKGROUND tap (hero/body, no interactive element) → full panel.
    context.calls.length = 0;
    const background = { closest() { return null; } };
    slot.dispatchClick(background);
    t.assert(context.calls.some((call) => call.type === 'full-panel' && call.name === 'Forecast'),
      'live card background tap opens the full Forecast panel (dashboard + Active Trip parity)');

    // Interactive chrome taps (buttons / [role=button] / .wam-trigger etc.)
    // must NOT hijack to the full panel — they own their own action.
    context.calls.length = 0;
    const button = { closest(sel) { return sel.indexOf('button') === 0 ? { tag: 'button' } : null; } };
    slot.dispatchClick(button);
    t.assert(!context.calls.some((call) => call.type === 'full-panel'),
      'a live button tap does NOT open the full panel (button owns its action)');

    // A demo → live remount keeps ONE slot listener (no stacking): two
    // background taps must produce exactly one full-panel call each, not
    // duplicates from stale listeners.
    const liveAgain = buildMockSlot();
    context.sandbox.window.mountForecastWidget(liveAgain, { weather: LIVE_WEATHER });
    context.sandbox.window.mountForecastWidget(liveAgain, { weather: LIVE_WEATHER });
    context.calls.length = 0;
    liveAgain.dispatchClick(background);
    t.assert(context.calls.filter((call) => call.type === 'full-panel').length === 1,
      're-mounts bind the tap listener exactly once (no stacked full-panel opens)');
  });

  // The header's trailing cluster packs RIGHT, in one piece, with the
  // full-screen button immediately left of the (...).
  //
  // It did not, because the row had THREE owners of `margin-left:auto` at once:
  // the hazard chip (this widget), the expand button and the trigger
  // (WidgetActionMenu), plus a Forecast-only trigger override on top. Auto
  // margins SPLIT free space instead of sharing it, so the mode switcher and the
  // expand button floated mid-header with a gap before the (...).
  //
  // Source-level, deliberately: the defect is a declaration, and a mock DOM
  // cannot lay out flexbox.
  await tester.group('the header packs its controls right, expand left of the (…)', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'ForecastWidget.mjs'), 'utf8');
    const widgetsCss = fs.readFileSync(path.join(__dirname, '..', '..', 'styles', 'styles', '_widgets.css'), 'utf8');
    const titleRule = (widgetsCss.match(/\.widget \.w-h \.w-title \{[^}]*\}/) || [''])[0];
    t.assert(/flex:\s*1 1 auto/.test(titleRule) && /min-width:\s*0/.test(titleRule),
      'the TITLE is the header spacer, so no auto margin can split the free space');
    // The Forecast override used to hand the trigger its own auto margin — a
    // third owner. It now states the pair's fixed gap, like every other header.
    const override = (src.match(/\[data-widget="Forecast"\][^{]*\.wam-trigger\{[^}]*\}/) || [''])[0];
    t.assert(/margin-left:2px/.test(override) && !/margin-left:\s*auto/.test(override),
      'the Forecast override no longer right-justifies the trigger (got: ' + override + ')');
    // DOM order is what makes "expand left of (...)" true once the space is
    // gone, so it is asserted rather than assumed.
    const actionsHtml = /actionsHtml:\s*'([^']*)'/.exec(src);
    t.assert(actionsHtml && actionsHtml[1].indexOf('fc-mode-switcher') !== -1,
      'the segmented control renders inside .widget-actions (the mode group)');
    t.assert(/\.widget \.w-h \.wam-expand\s*\+\s*\.wam-trigger\{margin-left:2px\}/.test(
      fs.readFileSync(path.join(__dirname, 'WidgetActionMenu.mjs'), 'utf8')),
      'the shared rule keeps the expand/⋯ pair joined with a fixed gap');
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

  await tester.group('demo forecast carries the effective (Activa) reading', (t) => {
    // User report 2026-11: "I don't see the active chip". The demo payload is
    // built in the widget (and, with no service seam, entirely synthetic), so
    // it never went through WeatherService and carried no `effectiveC` — the
    // Now row then had nothing to label "Activa". ONE engine
    // (js/effective-temperature.mjs, exposed as window.EffectiveTemperature)
    // now adjusts demo air exactly as it adjusts live air.
    const sb = buildSandbox({});
    sb.sandbox.window.EffectiveTemperature = {
      forSlot: function (slot) {
        if (!slot || typeof slot.temp !== 'number') return { ok: false };
        return {
          ok: true,
          effectiveC: slot.temp - 2,
          band: 'mild',
          deltas: { windC: -2 },
          solarSource: 'none',
          groundSource: 'none',
        };
      },
    };
    vm.runInContext(stripEsm(source), sb.sandbox);
    const demo = vm.runInContext('_buildDemoWeather()', sb.sandbox);
    t.assert(demo && demo.current && typeof demo.current.effectiveC === 'number',
      'the demo CURRENT reading states an effectiveC (got '
        + JSON.stringify(demo && demo.current) + ')');
    const hourRow = ((demo.days || [])[0] || {}).hourly || [];
    t.assert(hourRow.length > 0 && hourRow.every(function (row) {
      return !row.slot || typeof row.slot.effectiveC === 'number';
    }), 'every demo hourly slot carries its own reading');
    t.assert(hourRow.some(function (row) {
      return row.slot && row.slot.effectiveMeta && row.slot.effectiveMeta.deltas;
    }), 'the explanation rides along (effectiveMeta.deltas), so the chip can explain itself');

    // A payload that ALREADY states a reading is never recomputed: the live
    // path's number stays the number.
    let calls = 0;
    const original = sb.sandbox.window.EffectiveTemperature.forSlot;
    sb.sandbox.window.EffectiveTemperature.forSlot = function () {
      calls++;
      return original.apply(null, arguments);
    };
    const keep = vm.runInContext('_withEffectiveReading', sb.sandbox);
    const kept = keep({ current: { temp: 12, effectiveC: 7 }, days: [] });
    sb.sandbox.window.EffectiveTemperature.forSlot = original;
    t.assert(kept.current.effectiveC === 7 && calls === 0,
      'an existing reading is preserved and not recomputed (got '
        + kept.current.effectiveC + ', ' + calls + ' engine call(s))');

    // THE LIVE/CACHED CASE IS THE ONE THE USER HIT: the payload was fetched and
    // cached, but it predates the field (or was built by a surface that never
    // ran the engine), so the chip was missing with real weather on screen.
    // Both render seams attach the reading to whatever payload they receive.
    t.assert(/_withEffectiveReading\(weather\);/.test(source),
      'the compact render seam attaches the reading to ANY payload it is given');
    t.assert(/_withEffectiveReading\(wx\);/.test(
      fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8')),
      '...and the full panel does the same for its payload');
    // A live-shaped payload (current + day slots, no readings) leaves the seam
    // with them attached — the engine is the same one, not a second copy.
    const liveShape = keep({
      current: { temp: 15, feel: '15°C', wind: 6, rain: 0, uvi: 1 },
      days: [{
        start: { temp: 12 }, peak: { temp: 18 }, cold: { temp: 7 },
        hourly: [{ time: '09:00', slot: { temp: 12 } }],
      }],
    });
    t.assert(liveShape.current.effectiveC === 13
      && liveShape.days[0].peak.effectiveC === 16
      && liveShape.days[0].cold.effectiveC === 5
      && liveShape.days[0].hourly[0].slot.effectiveC === 10,
      'a live-shaped payload gains the reading on current, day slots and hourly rows (got '
        + JSON.stringify([liveShape.current.effectiveC, liveShape.days[0].peak.effectiveC,
          liveShape.days[0].cold.effectiveC, liveShape.days[0].hourly[0].slot.effectiveC]) + ')');
  });

  await tester.group('collapsed mini-preview reads today from current, not just day slots', (t) => {
    // User report 2026-11: the mini card showed "Now -- Today -- --" while the
    // hero right below read 11° / 11°. A live payload can carry today's reading
    // only in `current` — no actualHigh/Low and no hourly slots — so the mini
    // must resolve the range/reading through the same helpers the hero uses.
    const weather = {
      current: { temp: 11, condition: 'Clear' },
      days: [
        { date: '2026-11-16', weekday: 'Sun', start: { condition: 'Clear' }, hourly: [] },
        { date: '2026-11-17', weekday: 'Mon', actualHigh: 16, actualLow: 11, start: { condition: 'Clear' }, hourly: [] },
      ],
    };
    const sb = buildSandbox({ keyAvailable: true, storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) } });
    vm.runInContext(stripEsm(source), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountForecastWidget(slot, { weather: weather });
    t.assert(slot.querySelector('[data-bind="fc-mp-now"]').textContent === '11°',
      'mini \"Now\" states the current reading (got '
        + slot.querySelector('[data-bind="fc-mp-now"]').textContent + ')');
    t.assert(slot.querySelector('[data-bind="fc-mp-high"]').textContent === '11°',
      'mini high resolves today from current (got '
        + slot.querySelector('[data-bind="fc-mp-high"]').textContent + ')');
    t.assert(slot.querySelector('[data-bind="fc-mp-low"]').textContent === '11°',
      'mini low resolves today from current (got '
        + slot.querySelector('[data-bind="fc-mp-low"]').textContent + ')');
    // The mock slot resolves [data-bind] only; the label contract is read from
    // the template it renders (label immediately before the reading it names).
    var mpHtml = slot.innerHTML;
    t.assert(/data-fc-mini-max="1"[^>]*>Max<\/span><span class="fc-mp-high"/.test(mpHtml)
      && /data-fc-mini-min="1"[^>]*>Min<\/span><span class="fc-mp-low"/.test(mpHtml),
      'mini range names which degree is the max and which is the min, each label against its reading');
    t.assert(slot.querySelector('[data-bind="fc-high-0"]').textContent === '11°',
      'today card high uses the same range rule as the hero');
    t.assert(slot.querySelector('[data-bind="fc-high-1"]').textContent === '16°',
      'a future day keeps its own high (current is not folded into it)');
  });

  return tester.report();
}

runTests()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((error) => {
    console.error('Test runner crashed:', error);
    process.exit(2);
  });
