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

const source = fs.readFileSync(path.join(__dirname, 'ForecastWidget.mjs'), 'utf8');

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
    getAttribute(name) { return this._attributes[name] || null; },
    addEventListener(type, handler) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(handler);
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
    get innerHTML() { return this._innerHTML; },
    set innerHTML(value) {
      this._innerHTML = String(value);
      this._nodes = {};
    },
    setAttribute(name, value) { this._attributes[name] = String(value); },
    getAttribute(name) { return this._attributes[name] || null; },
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
      if (selector === '#fc-trend-chart' && this._innerHTML.includes('id="fc-trend-chart"')) {
        return this._nodes[selector] || (this._nodes[selector] = makeNode(this, selector));
      }
      if (selector === '.fc-trend-toggle' && this._innerHTML.includes('fc-trend-toggle')) {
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
      if (!bind || !this._innerHTML.includes('data-bind="' + bind[1] + '"')) return [];
      return [this.querySelector(selector)];
    },
  };
  return slot;
}

function minimalI18n() {
  return {
    'widget.title.forecast': { en: 'Forecast', es: 'Pronóstico' },
    'widget.forecast.status.live': { en: 'Live data', es: 'Datos en directo' },
    'widget.forecast.demo.badge': { en: 'Demo data', es: 'Datos de demo' },
    'widget.forecast.demo.location': { en: 'Set a home location to unlock your local forecast.', es: 'Define una ubicación para desbloquear tu pronóstico local.' },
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
    addEventListener() {},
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

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('source contract and demo copy exist', (t) => {
    t.assert(/window\.mountForecastWidget\s*=/.test(source), 'mount remains attached to window');
    t.assert(/data-forecast-demo/.test(source), 'demo state is marked on the slot');
    t.assert(/Demo data/.test(source), 'demo state has an explicit label');
    t.assert(/computeStatus\('weather'\)/.test(source), 'key status uses the centralized availability seam');
    t.assert(source.includes('.fc-demo-action{display:inline-flex;'), 'demo action uses inline-flex instead of stretching');
    t.assert(source.includes('flex:0 0 auto;width:auto;'), 'demo action does not grow to the full notice width');
    t.assert(source.includes('min-height:44px;'), 'demo action preserves the 44px touch target');
    t.assert(source.includes('.fc-demo-copy{flex-basis:calc(100% - 34px)}'), 'narrow notices reserve room for the icon while wrapping');
  });

  await tester.group('missing location renders useful demo forecast and routes to location setup', (t) => {
    const calls = [];
    const context = buildSandbox({ calls });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot);
    t.assert(slot.getAttribute('data-forecast-demo') === 'location', 'marks the missing-location demo state');
    t.assert(slot._innerHTML.includes('fc-demo-notice'), 'renders demo explanation');
    t.assert(slot.querySelector('[data-bind="fc-meta"]').textContent === 'Demo data', 'shows the demo badge');
    t.assert(slot.querySelector('[data-bind="fc-demo-notice"]').hidden === false, 'location notice is visible');
    t.assert(slot.querySelector('[data-bind="fc-demo-text"]').textContent === 'Set a home location to unlock your local forecast.', 'location notice explains the next step');
    t.assert(slot.querySelector('[data-bind="fc-high-0"]').textContent === '22°', 'renders deterministic demo values');
    // Card background tap → the FULL panel (demo dialog stays badge-only).
    const target = { closest() { return null; } };
    slot.dispatchClick(target);
    t.assert(calls.some((call) => call.type === 'full-panel' && call.name === 'Forecast'),
      'card background tap opens the full Forecast panel');
    t.assert(!calls.some((call) => call.type === 'panel' && call.id === 'set-location'),
      'card background tap does not hijack to Set Location (full panel owns the state)');
    // The notice action button keeps its explicit setup flow.
    calls.length = 0;
    const actionButton = { closest() { return { classList: { contains: (cls) => cls === 'fc-demo-action' } }; } };
    slot.dispatchClick(actionButton);
    t.assert(calls.some((call) => call.type === 'toast' && call.level === 'warning'), 'notice action explains missing location with a warning toast');
    t.assert(calls.some((call) => call.type === 'panel' && call.id === 'set-location'), 'notice action button opens Set Location');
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
    t.assert(slot.querySelector('[data-bind="fc-demo-notice"]').hidden === true,
      'no inline demo banner for the API-key state');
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

  await tester.group('full widget meta row (fcf-meta-row) has vertical padding', (t) => {
    // User request: the full forecast's location · updated-at row needs a
    // bit of top and bottom padding (was padding:0 2px — the text sat flush
    // against the hero above and the metrics below).
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    const cssMatch = fullSrc.match(/\.fcf-meta-row\{[^}]*\}/);
    t.assert(!!cssMatch, 'ForecastFullWidget defines the .fcf-meta-row rule');
    const paddingMatch = cssMatch && cssMatch[0].match(/padding:([^;}]+)/);
    t.assert(!!paddingMatch && paddingMatch[1].trim() !== '0 2px',
      'fcf-meta-row has vertical padding (got "' + (paddingMatch ? paddingMatch[1] : 'none') + '")');
    t.assert(!!paddingMatch && /\d+px 2px/.test(paddingMatch[1]),
      'fcf-meta-row vertical padding is a real value like 6px 2px (got "' + (paddingMatch ? paddingMatch[1] : 'none') + '")');
  });

  await tester.group('full widget trend wrap (fcf-trend-wrap) has top padding', (t) => {
    // User request: the temperature-trend box needs a bit of top padding —
    // the title sat tight against the box's top edge (was uniform
    // padding:10px). Guard against it collapsing back to a flat value.
    const fullSrc = fs.readFileSync(path.join(__dirname, 'ForecastFullWidget.mjs'), 'utf8');
    const cssMatch = fullSrc.match(/\.fcf-trend-wrap\{[^}]*\}/);
    t.assert(!!cssMatch, 'ForecastFullWidget defines the .fcf-trend-wrap rule');
    const paddingMatch = cssMatch && cssMatch[0].match(/padding:([^;}]+)/);
    t.assert(!!paddingMatch && /^14px 10px 10px$/.test((paddingMatch[1] || '').trim()),
      'fcf-trend-wrap has a taller top padding (14px 10px 10px, got "' + (paddingMatch ? paddingMatch[1] : 'none') + '")');
  });

  await tester.group('Spanish demo copy is localized', (t) => {
    const context = buildSandbox({ locale: 'es' });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot);
    t.assert(slot.querySelector('[data-bind="fc-meta"]').textContent === 'Datos de demo', 'Spanish demo label is rendered');
    t.assert(slot.querySelector('[data-bind="fc-demo-action"]').textContent === 'Definir ubicación', 'Spanish setup action is rendered');
  });

  await tester.group('trend chart toggle hides/shows + persists; hero temp theme-graded', (t) => {
    const context = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(source), context.sandbox);
    const slot = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot);
    const btn = slot.querySelector('.fc-trend-toggle');
    const chart = slot.querySelector('#fc-trend-chart');
    t.assert(btn !== null, 'header renders the trend toggle');
    t.assert(slot._innerHTML.includes('role="switch"') && btn.getAttribute('aria-checked') === 'true',
      'toggle is role=switch and on by default');
    t.assert(chart.hidden === false, 'default (no persisted key) → chart visible');
    // Click → hides + persists.
    slot.dispatchClick(btn);
    t.assert(context.sandbox.window.localStorage.getItem('td_fc_trend_visible') === '0',
      'click persists td_fc_trend_visible=0');
    t.assert(btn.getAttribute('aria-checked') === 'false' && chart.hidden === true,
      'click hides the chart + flips aria-checked');
    // Re-mount with the persisted '0' → stays hidden.
    const slot2 = buildMockSlot();
    context.sandbox.window.mountForecastWidget(slot2);
    t.assert(slot2.querySelector('#fc-trend-chart').hidden === true &&
      slot2.querySelector('.fc-trend-toggle').getAttribute('aria-checked') === 'false',
      're-mount honors the persisted hidden state');
    // Live path: hero temp carries the theme grade class (17° → mild).
    const ctxLive = buildSandbox({ keyAvailable: true, storage: { user_location_coords: JSON.stringify({ lat: 40.4, lon: -3.7 }) } });
    vm.runInContext(stripEsm(source), ctxLive.sandbox);
    const slotLive = buildMockSlot();
    ctxLive.sandbox.window.mountForecastWidget(slotLive, { weather: LIVE_WEATHER });
    const tempEl = slotLive.querySelector('[data-bind="fc-hero-temp"]');
    t.assert((tempEl.getAttribute('class') || '').indexOf('fc-grade-mild') !== -1,
      'hero temp carries the theme grade class (17° → fc-grade-mild)');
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
