/**
 * WeatherMapWidget.tests.js — Weather Map compact + full widget tests.
 *
 * Coverage:
 *   1. Static source checks (proxy tiles only, registry registration, shared
 *      tiles catalogue import).
 *   2. No OpenWeather key → API-key CTA state (compact + full).
 *   3. Key + no center → empty state.
 *   4. Key + center → map host + 5 layer pills (precipitation active).
 *   5. Layer pill click swaps the overlay + aria-checked (full + compact).
 *   6. Unmount removes the Leaflet map instance and clears the slot.
 *
 * Run:    node src/views/widgets/WeatherMapWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const ROOT = path.join(__dirname, '..', '..', '..');
const tilesSrc = stripEsm(fs.readFileSync(path.join(ROOT, 'js', 'weather-map-tiles.mjs'), 'utf8'));
const widgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'WeatherMapWidget.mjs'), 'utf8');
const fullSrc = fs.readFileSync(path.join(WIDGET_DIR, 'WeatherMapFullWidget.mjs'), 'utf8');

const WM_LAYER_IDS = ['precipitation_new', 'clouds_new', 'temp_new', 'wind_new', 'pressure_new'];

// A minimal Leaflet stub: L.map/L.tileLayer/L.marker return chained objects;
// the resolved `L` is also parked on window.L so _applyLayer can swap layers.
function makeLeafletStub() {
  function makeLayer() {
    return {
      _added: [],
      addTo(map) { if (map && map._layers) map._layers.push(this); return this; },
      remove() {}
    };
  }
  const L = {
    map() {
      return { _layers: [], remove() { this._removed = true; }, removeLayer(layer) {
        const i = this._layers.indexOf(layer);
        if (i !== -1) this._layers.splice(i, 1);
      } };
    },
    tileLayer() { return makeLayer(); },
    marker() { return Object.assign(makeLayer(), { bindTooltip() { return this; } }); },
    divIcon() { return {}; },
    polyline() { return makeLayer(); }
  };
  return L;
}

// Rich-enough fake slot: supports the specific selectors the widgets use
// (data-bind, #id, [data-wm-layer], [data-wmf-layer]) with synthesized
// nodes that record event listeners and class toggles.
function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    _attrs: {},
    _pills: [],
    _nodeCache: {},
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] || null; },
    classList: { add() {}, remove() {}, contains() { return false; } },
    addEventListener() {},
    removeEventListener() {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v);
      this._textByFingerprint = {};
      this._nodeCache = {};
      this._pills = [];
      const count = (this._innerHTML.match(/data-wm-layer=/g) || []).length
        + (this._innerHTML.match(/data-wmf-layer=/g) || []).length;
      for (let i = 0; i < count; i++) {
        const id = WM_LAYER_IDS[i % WM_LAYER_IDS.length];
        const listeners = {};
        const node = {
          _id: id,
          _listeners: listeners,
          getAttribute(k) { return k === 'data-wm-layer' || k === 'data-wmf-layer' ? this._id : null; },
          setAttribute(k, v) { if (k === 'aria-checked') this._ariaChecked = String(v); },
          addEventListener(type, fn) { listeners[type] = fn; },
          isConnected: true,
          style: {}
        };
        node._cls = { active: false };
        node.classList = {
          toggle: (c, on) => { if (c === 'active') node._cls.active = !!on; },
          add() {}, remove() {},
          contains: (c) => (c === 'active' ? node._cls.active : false)
        };
        this._pills.push(node);
      }
    },
    _mkNode(sel) {
      // Stable per-selector node: the widget boots Leaflet onto the host and
      // the tests must observe that same instance later.
      if (this._nodeCache[sel]) return this._nodeCache[sel];
      const self = this;
      const node = {
        _sel: sel,
        _text: self._textByFingerprint[sel] || '',
        set textContent(v) { self._textByFingerprint[sel] = String(v); },
        get textContent() { return self._textByFingerprint[sel] || ''; },
        set innerHTML(v) { self._textByFingerprint[sel] = String(v); },
        get innerHTML() { return self._textByFingerprint[sel] || ''; },
        style: {},
        addEventListener() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        getAttribute() { return null; },
        setAttribute() {},
        isConnected: true,
        parentNode: { removeChild() {} },
        remove() {}
      };
      this._nodeCache[sel] = node;
      return node;
    },
    querySelector(selector) {
      if (/^\[data-bind="([^"]+)"\]$/.test(selector)) {
        const fp = 'data-bind="' + RegExp.$1 + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      if (selector === '[data-wm-layer]' || selector === '[data-wmf-layer]') {
        return this._pills[0] || null;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-wm-layer]' || selector === '[data-wmf-layer]') return this._pills;
      const attrMatch = /^\[data-bind="([^"]+)"\]$/.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return [];
        return [this._mkNode(fp)];
      }
      return [];
    }
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const win = {
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
      setItem() {}, removeItem() {},
    },
    navigator: { language: 'en-US' },
    addEventListener() {},
    console: console,
    __apiKeyStatus: opts.keyAvailable ? { openweather: { configured: true } } : {},
    globalT: function () { return ''; },
    globalOpenWidgetFullPanel: function (name) { win._openedPanels = win._openedPanels || []; win._openedPanels.push(name); return true; },
    globalOpenWeatherApiKeyConfig: function () { win._keyConfigOpened = true; },
    mapLeaflet: {
      ensureLeaflet: function () {
        const L = makeLeafletStub();
        win.L = L;
        return Promise.resolve(L);
      }
    },
    WidgetRegistry: {
      register: function (name, impl) { win._registry = win._registry || {}; win._registry[name] = impl; }
    },
    BaseWidget: {
      header: function (emoji, title, meta, o) {
        return '<div class="w-h" data-i18n="' + (o && o.i18nKey ? o.i18nKey : '') + '">' + emoji + ' ' + title + meta + '</div>';
      },
      container: function (body, extraClass, o) {
        return '<div class="widget' + (extraClass ? ' ' + extraClass : '') + '">' + body + '</div>';
      }
    }
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date
  };
  vm.createContext(sb);
  // Shared tiles module defines bare globals the widget reads (the ESM
  // imports are stripped, mirroring the MapWidget test approach).
  vm.runInContext(tilesSrc, sb, { filename: 'weather-map-tiles.mjs' });
  return { sandbox: sb };
}

function evalWidget(sb, src, name) {
  vm.runInContext(stripEsm(src), sb, { filename: name });
}

async function tick() {
  await Promise.resolve();
  await Promise.resolve();
}

async function runTests() {
  const tester = new SimpleTester();
  const center = { lat: 38.9838, lon: -3.9305, name: 'Cerro del Aljibe' };

  await tester.group('WeatherMapWidget.mjs: static source check', async (t) => {
    t.assert(widgetSrc.indexOf("import {\n  WEATHER_MAP_LAYERS,\n  weatherMapTileUrl,") !== -1 || widgetSrc.indexOf("weatherMapTileUrl,") !== -1,
      'imports the shared tiles catalogue');
    t.assert(widgetSrc.indexOf("weatherMapTileUrl(layerId, '{z}', '{x}', '{y}')") !== -1,
      'overlay tiles go through the shared URL builder');
    t.assert(widgetSrc.indexOf('tile.openweathermap.org') === -1,
      'no direct OWM tile URL in the widget (server proxy only)');
    t.assert(/WidgetRegistry\.register\('WeatherMap'/.test(widgetSrc), 'registers WeatherMap with the registry');
    t.assert(widgetSrc.indexOf("globalOpenWidgetFullPanel('WeatherMap')") !== -1,
      'card opens the WeatherMap full panel');
    t.assert(fullSrc.indexOf("WidgetRegistry.register('WeatherMapFull'") !== -1, 'full widget registers WeatherMapFull');
    t.assert(fullSrc.indexOf('weatherMapTileUrl(layerId, \'{z}\', \'{x}\', \'{y}\')') !== -1, 'full widget uses the shared URL builder');
  });

  await tester.group('No OpenWeather key → Demo mode (compact + full)', async (t) => {
    const sb1 = buildSandbox({ keyAvailable: false, storage: { user_location_coords: JSON.stringify({ lat: 38.9, lon: -3.9 }), user_location_name: 'Sierra' } });
    evalWidget(sb1.sandbox, widgetSrc, 'WeatherMapWidget.mjs');
    const slot = buildMockSlot();
    sb1.sandbox.window.mountWeatherMapWidget(slot, {});
    t.assert(slot._innerHTML.indexOf('wm-key-cta-btn') !== -1, 'compact renders the key CTA button');
    t.assert(slot._innerHTML.indexOf('id="wm-map-host"') !== -1, 'compact still renders the base map without a key');
    t.assert(slot._innerHTML.indexOf('id="wm-open-full"') !== -1, 'compact still renders the open-full button in demo mode');

    const sb2 = buildSandbox({ keyAvailable: false, storage: { user_location_coords: JSON.stringify({ lat: 38.9, lon: -3.9 }), user_location_name: 'Sierra' } });
    evalWidget(sb2.sandbox, fullSrc, 'WeatherMapFullWidget.mjs');
    const fslot = buildMockSlot();
    sb2.sandbox.window.mountWeatherMapFull(fslot, {});
    t.assert(fslot._innerHTML.indexOf('wmf-key-cta-btn') !== -1, 'full renders the key CTA button');
    t.assert(fslot._innerHTML.indexOf('id="wmf-map-host"') !== -1, 'full still renders the base map without a key');
  });

  await tester.group('Key + no coordinates → empty state', async (t) => {
    const sb = buildSandbox({ keyAvailable: true, storage: {} });
    evalWidget(sb.sandbox, widgetSrc, 'WeatherMapWidget.mjs');
    const slot = buildMockSlot();
    sb.sandbox.window.mountWeatherMapWidget(slot, {});
    t.assert(slot._innerHTML.indexOf('wm-empty') !== -1, 'empty state rendered');
    t.assert(slot._innerHTML.indexOf('id="wm-map-host"') === -1, 'no map host without a center');
  });

  await tester.group('Key + center → map host, 5 layer pills, precipitation active', async (t) => {
    const sb = buildSandbox({ keyAvailable: true, storage: {} });
    evalWidget(sb.sandbox, widgetSrc, 'WeatherMapWidget.mjs');
    const slot = buildMockSlot();
    sb.sandbox.window.mountWeatherMapWidget(slot, { center: center });
    t.assert(slot._innerHTML.indexOf('id="wm-map-host"') !== -1, 'map host rendered');
    t.assert(slot.querySelectorAll('[data-wm-layer]').length === 5, '5 layer pills rendered');
    const pills = slot.querySelectorAll('[data-wm-layer]');
    t.assert(pills[0] && pills[0].getAttribute('data-wm-layer') === 'precipitation_new', 'first pill is precipitation');
    t.assert(slot._innerHTML.indexOf('id="wm-open-full"') !== -1, 'open-full-map button rendered');
    await tick();
    const host = slot.querySelector('#wm-map-host');
    t.assert(host && host._wmMap, 'Leaflet map booted on the host');
    t.assert(sb.sandbox.window.L, 'resolved Leaflet parked on window.L for layer swaps');
  });

  await tester.group('Layer pill click swaps the overlay + updates pills (compact)', async (t) => {
    const sb = buildSandbox({ keyAvailable: true, storage: {} });
    evalWidget(sb.sandbox, widgetSrc, 'WeatherMapWidget.mjs');
    const slot = buildMockSlot();
    sb.sandbox.window.mountWeatherMapWidget(slot, { center: center });
    await tick();
    const host = slot.querySelector('#wm-map-host');
    const before = host._wmMap._layers.length;
    const pills = slot.querySelectorAll('[data-wm-layer]');
    const windPill = pills[3]; // wind_new
    windPill._listeners.click();
    t.assert(windPill._ariaChecked === 'true', 'clicked pill becomes checked');
    t.assert(pills[0]._ariaChecked !== 'true', 'previous pill is unchecked');
    t.assert(slot.getAttribute('data-wm-layer') === 'wind_new', 'widget state tracks the active layer');
    // Old overlay removed + new overlay added (layer count stays constant).
    t.assert(host._wmMap._layers.length === before, 'overlay swap keeps the layer count stable');
  });

  await tester.group('Full widget: key + center boots the map; layer click swaps', async (t) => {
    const sb = buildSandbox({ keyAvailable: true, storage: {} });
    evalWidget(sb.sandbox, fullSrc, 'WeatherMapFullWidget.mjs');
    const fslot = buildMockSlot();
    sb.sandbox.window.mountWeatherMapFull(fslot, { center: center });
    t.assert(fslot._innerHTML.indexOf('id="wmf-map-host"') !== -1, 'full map host rendered');
    t.assert(fslot.querySelectorAll('[data-wmf-layer]').length === 5, 'full renders 5 layer pills');
    t.assert(fslot._innerHTML.indexOf('wmf-badge ok') !== -1, 'full shows the Live badge');
    await tick();
    const host = fslot.querySelector('#wmf-map-host');
    t.assert(host && host._wmfMap, 'full Leaflet map booted');
    const pills = fslot.querySelectorAll('[data-wmf-layer]');
    const before = host._wmfMap._layers.length;
    pills[2]._listeners.click(); // temp_new
    t.assert(pills[2]._ariaChecked === 'true', 'full pill becomes checked');
    t.assert(host._wmfMap._layers.length === before, 'full overlay swap keeps layer count stable');
  });

  await tester.group('Unmount removes the map + clears the slot', async (t) => {
    const sb = buildSandbox({ keyAvailable: true, storage: {} });
    evalWidget(sb.sandbox, widgetSrc, 'WeatherMapWidget.mjs');
    const slot = buildMockSlot();
    sb.sandbox.window.mountWeatherMapWidget(slot, { center: center });
    await tick();
    const host = slot.querySelector('#wm-map-host');
    t.assert(host && host._wmMap, 'map mounted before unmount');
    sb.sandbox.window.unmountWeatherMapWidget(slot);
    t.assert(host._wmMap === null, 'Leaflet map removed on unmount');
    t.assert(slot._innerHTML === '', 'slot cleared on unmount');
  });

  return tester.report();
}

runTests().then((ok) => {
  if (!ok) process.exitCode = 1;
}).catch((error) => {
  console.error('WeatherMapWidget.tests.js crashed:', error);
  process.exitCode = 1;
});