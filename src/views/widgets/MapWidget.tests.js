/**
 * MapWidget.tests.js — dashboard location + mini-map preview tests.
 *
 * Coverage (6 groups):
 *   1. Source check.
 *   2. Empty state renders when no location set.
 *   3. Populated card is a read-only location summary.
 *   4. Mount renders populated card with mini-map container.
 *   5. Mount populates data-bind hooks from cache/props.
 *   6. Unmount clears slot and destroys Leaflet map instance.
 *
 * Run:    node src/views/widgets/MapWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'MapWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    _leafletMap: null,
    // Root-level DOM hooks the widget uses when it marks the populated card
    // clickable (setAttribute/classList/addEventListener on the slot itself).
    // Stateful so the F15 empty-remount test can observe the reset.
    _attrs: {},
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return (k in this._attrs) ? this._attrs[k] : null; },
    removeAttribute(k) { delete this._attrs[k]; },
    classList: {
      _set: {},
      add(c) { this._set[c] = true; },
      remove(c) { delete this._set[c]; },
      contains(c) { return !!this._set[c]; }
    },
    addEventListener() {},
    removeEventListener() {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      return null;
    },
    querySelectorAll: function(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return [];
        return [this._mkNode(fp)];
      }
      return [];
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        getAttribute() { return null; },
        setAttribute() {},
        isConnected: true,
        parentNode: { removeChild: function() {} },
        _leaflet_map: null,
        remove: function() {},
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const storage = opts.storage || {};
  const fakeMapLeaflet = {
    ensureLeaflet: function() {
      return Promise.resolve(function() { return {}; });
    }
  };
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
    BaseWidget: {
      header: function(emoji, title, meta, opts) {
        return '<div class="w-h" data-bind="' + (opts && opts.i18nKey ? 'i18n' : 'title') + '">' + emoji + ' ' + title + '</div>';
      },
      container: function(body, extraClass, opts) {
        return '<div class="widget' + (extraClass ? ' ' + extraClass : '') + '">' + body + '</div>';
      }
    },
    globalLocationStore: {
      getHomeLocationFlat: function() {
        return opts.home || null;
      }
    },
    WikiService: {
      getSummary: function() { return Promise.resolve(null); }
    },
    cachedRpc: function() { return Promise.resolve(''); },
    mapLeaflet: fakeMapLeaflet,
    WidgetRegistry: {
      register: function() {},
      has: function() { return false; }
    },
    globalShowPanel: function() {},
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  // MapWidget imports WikiService as a real ESM module; the vm sandbox
  // strips that import, so expose the stub as a bare global (classic-script
  // bare identifiers resolve against the context's global object, i.e. `sb`,
  // not `sb.window`).
  sb.WikiService = win.WikiService;
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('MapWidget.mjs: static source check', (t) => {
    t.assert(/import \{ WikiService \} from '\/js\/services\/WikiService\.mjs'/.test(mjsSrc), 'imports WikiService from /js/services');
    t.assert(/window\.mountMapWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountMapWidget\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/window\.refreshMapWidget\s*=/.test(mjsSrc), 'refresh attached');
  });

  await tester.group('empty state renders when no location set', (t) => {
    const sb = buildSandbox({ home: null });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot);
    t.assert(slot._innerHTML.indexOf('dashboard-map-widget') !== -1, 'renders widget card');
    t.assert(slot._innerHTML.indexOf('No location set') !== -1, 'renders empty message');
    t.assert(slot._innerHTML.indexOf('dash-map-set-btn') !== -1, 'renders set button');
    // Collapse contract: the mini preview must be a DIRECT child of the
    // .widget wrapper (registry hides every other direct child in mini
    // mode) — the empty card used to be blank when collapsed.
    t.assert(slot._innerHTML.indexOf('widget-mini-preview') !== -1
      && slot._innerHTML.indexOf('widget-mini-preview') < slot._innerHTML.indexOf('class="dash-map-root"'),
      'empty state ships a collapsed preview as a direct child of .widget (blank-mini regression)');
  });

  await tester.group('populated card opens the set-home panel when tapped', (t) => {
    t.assert(mjsSrc.indexOf('id="dash-map-explore-btn"') === -1, 'does not render duplicate Open Map button');
    t.assert(mjsSrc.indexOf('id="dash-map-change-btn"') === -1, 'does not render duplicate edit button');
    t.assert(mjsSrc.indexOf('dash-map-open-hint') === -1, 'does not render a redundant tap-to-open hint');
    t.assert(mjsSrc.indexOf('dash-map-wiki-link') === -1, 'does not render a redundant Learn more link');
    // User request: tapping the map widget opens the set-home / set-location
    // right panel — the same surface as the topbar location chip.
    t.assert(mjsSrc.indexOf('_openSetHome') !== -1
      && mjsSrc.indexOf("mountPanel('set-location')") !== -1,
      'populated widget opens the set-location panel via the right inspector');
    t.assert(mjsSrc.indexOf('dash-map-widget--clickable') !== -1
      && mjsSrc.indexOf("setAttribute('role', 'button')") !== -1,
      'widget root is marked clickable (cursor + focus ring)');
    t.assert(mjsSrc.indexOf('keydown') !== -1 && mjsSrc.indexOf("e.key === 'Enter'") !== -1,
      'tap affordance is keyboard-operable (Enter/Space)');
  });

  await tester.group('mount renders populated card with mini-map container', (t) => {
    const sb = buildSandbox({
      home: { lat: 40.41, lon: -3.70, name: 'Madrid' }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    t.assert(slot._innerHTML.indexOf('dashboard-map-widget') !== -1, 'renders map widget card');
    t.assert(slot._innerHTML.indexOf('dash-map-preview') !== -1, 'renders mini-map container');
    // Collapse contract: populated mini preview is a direct child of .widget.
    t.assert(slot._innerHTML.indexOf('widget-mini-preview') !== -1
      && slot._innerHTML.indexOf('widget-mini-preview') < slot._innerHTML.indexOf('class="dash-map-root"'),
      'populated state keeps the collapsed preview as a direct child of .widget (blank-mini regression)');
    t.assert(slot._textByFingerprint['data-bind="map-name"'] === 'Madrid', 'renders location name via data-bind');
    t.assert(slot._innerHTML.indexOf('dash-map-explore-btn') === -1, 'does not render explore button');
    t.assert(slot._innerHTML.indexOf('dash-map-change-btn') === -1, 'does not render change button');
    t.assert(slot._innerHTML.indexOf('dash-map-wiki-link') === -1, 'does not render Learn more link');
    t.assert(slot._innerHTML.indexOf('role="img"') !== -1, 'preview is presented as a non-interactive image');
  });

  await tester.group('mount populates data-bind hooks from cache', (t) => {
    const sb = buildSandbox({
      home: { lat: 51.5, lon: -0.12, name: 'London' },
      storage: {
        user_location_info_cache: JSON.stringify({
          locationName: 'London',
          wikiSummary: 'London is the capital of England.',
          wikiThumbnail: '',
          wikiUrl: 'https://en.wikipedia.org/wiki/London',
          unsplashImage: '',
          fetchedAt: Date.now()
        })
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    t.assert(slot._textByFingerprint['data-bind="map-name"'] === 'London', 'name shows London');
    t.assert(slot._textByFingerprint['data-bind="map-coords"'] !== '--', 'coords shows formatted');
    t.assert(slot._textByFingerprint['data-bind="map-summary"'] === 'London is the capital of England.', 'summary from cache');
  });

  await tester.group('unmount clears slot and destroys map', (t) => {
    const sb = buildSandbox({
      home: { lat: 48.85, lon: 2.35, name: 'Paris' }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    t.assert(slot._innerHTML.length > 0, 'precondition: mounted');
    sb.sandbox.window.unmountMapWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared after unmount');
  });

  await tester.group('handles empty draft / missing data gracefully', (t) => {
    const sb = buildSandbox({
      home: { lat: 0, lon: 0, name: '' }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, { draft: {} });
    t.assert(slot._innerHTML.indexOf('dashboard-map-widget') !== -1, 'card still renders');
    t.assert(slot._innerHTML.indexOf('No location set') !== -1 || slot._innerHTML.indexOf('My Location') !== -1, 'shows fallback');
  });

  // F15 — a re-mount into the EMPTY state must drop the populated branch's
  // button affordances, or the widget keeps announcing as a button.
  await tester.group('F15: empty re-mount clears the populated a11y affordances', (t) => {
    const sb = buildSandbox({ home: { lat: 40, lon: -3, name: 'Base Camp' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMapWidget(slot, {});
    t.assert(slot.getAttribute('role') === 'button' && slot.getAttribute('tabindex') === '0'
      && slot.classList.contains('dash-map-widget--clickable'),
      'populated mount marks the slot as an interactive button');
    // No home base now → same slot re-mounts into the empty state.
    sb.sandbox.window.globalLocationStore.getHomeLocationFlat = function () { return null; };
    sb.sandbox.window.mountMapWidget(slot, {});
    t.assert(slot.getAttribute('role') === null && slot.getAttribute('tabindex') === null
      && !slot.classList.contains('dash-map-widget--clickable'),
      'empty re-mount clears role/tabindex/clickable (no stale button announcement)');
  });

  // F13 — dynamic widget status text goes through the i18n dict.
  await tester.group('F13: dynamic location status is localized', (t) => {
    t.assert(/_wtext\('widget\.map\.loadingLocation'/.test(mjsSrc),
      'loading status resolves widget.map.loadingLocation');
    t.assert(/_wtext\('widget\.map\.locationError'/.test(mjsSrc),
      'error status resolves widget.map.locationError');
  });

  // F11 — the mini-map must honour the user's basemap and stay inside the
  // shared SW tile whitelist instead of a hardcoded CartoDB layer.
  await tester.group('mini-map uses the shared basemap', (t) => {
    t.assert(/window\.mapLeaflet\.createBaseLayer\(L, window\.mapLeaflet\.activeTileId\(\)\)/.test(mjsSrc),
      'the mini-map layer comes from the shared tile config (honours the user choice)');
    t.assert(!/basemaps\.cartocdn/.test(mjsSrc),
      'no hardcoded CartoDB layer remains (SW tile whitelist)');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
