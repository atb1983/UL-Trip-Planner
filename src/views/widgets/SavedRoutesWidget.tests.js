/**
 * SavedRoutesWidget.tests.js — dashboard saved-routes widget tests.
 *
 * Coverage (6 groups):
 *   1. Source check — no ESM, window-attached contract.
 *   2. Empty state renders CTA when no routes stored.
 *   3. Mount renders populated card with summary chips + route rows.
 *   4. Summary chips show routes count / total km / activities.
 *   5. Route rows are wired as clickable deep-links (data-route-id).
 *   6. Unmount clears slot + unsubscribes from PluginEventBus.
 *
 * Run:    node src/views/widgets/SavedRoutesWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'SavedRoutesWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-saved-routes',
    _innerHTML: '',
    _textByFingerprint: {},
    _listeners: {},
    // Nodes are cached per fingerprint (a real DOM hands back the same element
    // for the same selector) so the listeners the widget attaches in
    // _renderData are the SAME objects a test can then activate — without the
    // cache every querySelector returned a fresh, listener-less node and a row
    // click could never be driven.
    _nodeCache: {},
    _rowNodesByFp: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; this._nodeCache = {}; this._rowNodesByFp = {}; },
    getAttribute(k) { return this._attrs && this._attrs[k] || null; },
    setAttribute(k, v) { if (!this._attrs) this._attrs = {}; this._attrs[k] = String(v); },
    addEventListener(type, fn) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(fn);
    },
    querySelector(selector) {
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      return null;
    },
    querySelectorAll(selector) {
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
      if (self._nodeCache[fp]) return self._nodeCache[fp];
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _listeners: {},
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); self._rowNodesByFp[fp] = null; },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener(type, fn) {
          if (!this._listeners[type]) this._listeners[type] = [];
          this._listeners[type].push(fn);
        },
        // Fire every listener of `type` (a real click event object, minimal).
        _emit(type) {
          const fns = (this._listeners[type] || []).slice();
          for (const fn of fns) fn({ type: type, stopPropagation() {}, preventDefault() {} });
          return fns.length;
        },
        querySelectorAll(selector) {
          if (selector !== '.sr-route-row') return [];
          if (self._rowNodesByFp[fp]) return self._rowNodesByFp[fp];
          const html = self._textByFingerprint[fp] || '';
          const rows = [];
          const re = /data-route-id="([^"]*)"/g;
          let m;
          while ((m = re.exec(html))) {
            const routeId = m[1];
            const row = {
              _listeners: {},
              _routeId: routeId,
              getAttribute(k) { return k === 'data-route-id' ? routeId : null; },
              addEventListener(type, fn) {
                if (!this._listeners[type]) this._listeners[type] = [];
                this._listeners[type].push(fn);
              },
              _emit(type) {
                const fns = (this._listeners[type] || []).slice();
                for (const fn of fns) fn({ type: type, stopPropagation() {}, preventDefault() {} });
                return fns.length;
              },
              isConnected: true,
            };
            rows.push(row);
          }
          self._rowNodesByFp[fp] = rows;
          return rows;
        },
        getAttribute() { return null; },
        isConnected: true,
      };
      self._nodeCache[fp] = node;
      return node;
    },
  };
  return slot;
}

// Minimal Units stand-in mirroring js/units.mjs's public contract (the real
// module is covered by js/units.tests.js). Injected so the widget's
// unit-awareness is testable without a browser localStorage.
function buildUnitsStub(system) {
  return {
    isMetric: function () { return system !== 'imperial'; },
    isImperial: function () { return system === 'imperial'; },
    system: function () { return system; },
    formatDistance: function (v, o) {
      var n = (typeof v === 'number') ? v : parseFloat(v);
      if (!isFinite(n)) return '—';
      if (o && o.inKm) n = n * 1000;
      return system === 'imperial'
        ? (n / 1609.344).toFixed(1) + ' mi'
        : (n / 1000).toFixed(1) + ' km';
    },
    formatElevation: function (v) {
      var n = (typeof v === 'number') ? v : parseFloat(v);
      if (!isFinite(n)) return '—';
      return system === 'imperial' ? Math.round(n / 0.3048) + ' ft' : Math.round(n) + ' m';
    }
  };
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const storage = opts.storage || {};
  // Functional bus mock: records subscription count AND can emit to real
  // listeners so the re-render-on-update path is testable end-to-end.
  const bus = {
    _count: 0,
    _listeners: {},
    on(pluginId, eventType, cb) {
      this._count++;
      const key = pluginId + ':' + eventType;
      if (!this._listeners[key]) this._listeners[key] = [];
      this._listeners[key].push(cb);
    },
    off(pluginId, eventType, cb) {
      this._count = Math.max(0, this._count - 1);
      const key = pluginId + ':' + eventType;
      if (!this._listeners[key]) return;
      this._listeners[key] = this._listeners[key].filter(function (f) { return f !== cb; });
    },
    emit(pluginId, eventType, data) {
      const key = pluginId + ':' + eventType;
      const cbs = (this._listeners[key] || []).slice();
      for (var i = 0; i < cbs.length; i++) { try { cbs[i](data); } catch (_) {} }
    }
  };
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
    Units: opts.units ? buildUnitsStub(opts.units) : undefined,
    BaseWidget: {
      header: function (emoji, title, meta, hOpts) {
        return '<div class="w-h" id="' + ((hOpts && hOpts.titleId) || '') + '"><span class="w-emoji">' + emoji + '</span><span class="w-title">' + title + '</span></div>';
      },
      container: function (body, extraClass, cOpts) {
        return '<div class="widget' + (extraClass ? ' ' + extraClass : '') + '" role="region"' +
          (cOpts && cOpts.labelledBy ? ' aria-labelledby="' + cOpts.labelledBy + '"' : '') + '>' + body + '</div>';
      }
    },
    WidgetRegistry: {
      register: function () {},
      has: function () { return false; }
    },
    PluginEventBus: bus,
    globalShowPanel: function () {},
    globalRightInspector: {
      mountPanel: function () {}
    }
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: { querySelectorAll: function () { return []; } },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

const SAMPLE_ROUTES = [
  { id: 'r1', name: 'Sierra Traverse', activity: 'hiking', distance: 12.4, duration: 14400, createdAt: Date.now() - 3600000 },
  { id: 'r2', name: 'Coast Loop', activity: 'cycling', distance: 45.0, duration: 7200, createdAt: Date.now() - 7200000 },
  { id: 'r3', name: 'City Run', activity: 'running', distance: 6.2, duration: 2400, createdAt: Date.now() - 86400000 }
];

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('SavedRoutesWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountSavedRoutesWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountSavedRoutesWidget\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/window\.refreshSavedRoutesWidget\s*=/.test(mjsSrc), 'refresh attached');
    t.assert(/WidgetRegistry\.register\('SavedRoutes'/.test(mjsSrc), 'registry registration');
  });

  await tester.group('empty state renders CTA when no routes', (t) => {
    const sb = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSavedRoutesWidget(slot);
    t.assert(slot._innerHTML.indexOf('sr-widget-cta') !== -1, 'renders create-route CTA');
    t.assert(slot._innerHTML.indexOf('No routes yet') !== -1, 'renders empty message');
    t.assert(slot._innerHTML.indexOf('sr-empty-body') !== -1, 'renders empty body');
    // Collapse contract: the mini preview must be a DIRECT child of the
    // .widget wrapper (registry hides every other direct child in mini
    // mode) — the empty card used to be blank when collapsed.
    t.assert(slot._innerHTML.indexOf('widget-mini-preview') !== -1
      && slot._innerHTML.indexOf('widget-mini-preview') < slot._innerHTML.indexOf('class="sr-widget-root"'),
      'empty state ships a collapsed preview as a direct child of .widget (blank-mini regression)');
  });

  await tester.group('mount renders populated card with summary + rows', (t) => {
    const sb = buildSandbox({
      storage: { td_saved_routes: JSON.stringify(SAMPLE_ROUTES) }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSavedRoutesWidget(slot, {});
    t.assert(slot._innerHTML.indexOf('sr-summary-strip') !== -1, 'renders summary strip');
    t.assert(slot._innerHTML.indexOf('sr-cards') !== -1, 'renders route rows container');
    t.assert(slot._innerHTML.indexOf('sr-view-all') !== -1, 'renders view-all footer');
    // Collapse contract: populated mini preview is a direct child of .widget.
    t.assert(slot._innerHTML.indexOf('widget-mini-preview') !== -1
      && slot._innerHTML.indexOf('widget-mini-preview') < slot._innerHTML.indexOf('class="sr-widget-root"'),
      'populated state keeps the collapsed preview as a direct child of .widget (blank-mini regression)');
    // Route rows are injected into #sr-cards — the mock stores that
    // innerHTML in the fingerprint map (matching MapWidget.tests.js).
    const cardsHtml = slot._textByFingerprint['#sr-cards'] || '';
    t.assert(cardsHtml.indexOf('Sierra Traverse') !== -1, 'renders first route name');
    t.assert(cardsHtml.indexOf('sr-route-badge') !== -1, 'renders activity badges');
  });

  await tester.group('summary chips show routes / km / activities', (t) => {
    const sb = buildSandbox({
      storage: { td_saved_routes: JSON.stringify(SAMPLE_ROUTES) }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSavedRoutesWidget(slot, {});
    t.assert(slot._textByFingerprint['data-bind="sr-sum-routes"'] === '3', 'routes chip = 3');
    t.assert(slot._textByFingerprint['data-bind="sr-sum-km"'] === '63.6', 'km chip = 63.6 (12.4+45+6.2)');
    t.assert(slot._textByFingerprint['data-bind="sr-sum-act"'] === '3', 'activities chip = 3');
    t.assert(slot._textByFingerprint['data-bind="sr-mp-count"'] === '3 routes', 'mini-preview count');
  });

  // RT-4: the store contract is a numeric km distance, but nothing enforces it
  // on write. `totalKm += (r.distance || 0)` string-concatenated a non-numeric
  // value and the following `.toFixed(1)` threw a TypeError, blanking the whole
  // widget. Coercion is the contract under test here.
  await tester.group('string distances coerce instead of throwing', (t) => {
    const stringy = [
      { id: 's1', name: 'Imported GPX', activity: 'hiking', distance: '12.4', duration: 14400, createdAt: 3 },
      { id: 's2', name: 'Legacy Save', activity: 'cycling', distance: 45, duration: 7200, createdAt: 2 },
      { id: 's3', name: 'No Distance', activity: 'running', duration: 2400, createdAt: 1 }
    ];
    const sb = buildSandbox({ storage: { td_saved_routes: JSON.stringify(stringy) } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    let threw = null;
    try { sb.sandbox.window.mountSavedRoutesWidget(slot, {}); } catch (e) { threw = e; }
    t.assert(threw === null, 'mount survives a string distance (no TypeError)');
    t.assert(slot._textByFingerprint['data-bind="sr-sum-km"'] === '57.4',
      'km chip sums 12.4 + 45 + 0 (missing distance counts 0, not NaN)');
    const cardsHtml = slot._textByFingerprint['#sr-cards'] || '';
    t.assert(cardsHtml.indexOf('Imported GPX') !== -1, 'string-distance row still renders');
    t.assert(cardsHtml.indexOf('12.4 km') !== -1, 'string distance renders as 12.4 km');
    t.assert(cardsHtml.indexOf('--') !== -1, 'a route with no distance renders --');
  });

  // RT-4: the summary chip label advertises the unit — an imperial user must
  // not read 'total km' over a miles figure, and the rows must agree with the
  // panel (which already formats through Units).
  await tester.group('imperial preference relabels the distance chips + rows', (t) => {
    const sb = buildSandbox({
      storage: { td_saved_routes: JSON.stringify(SAMPLE_ROUTES) },
      units: 'imperial'
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSavedRoutesWidget(slot, {});
    t.assert(slot._textByFingerprint['data-bind="sr-sum-km-lbl"'] === 'total mi',
      'chip label switches to total mi');
    t.assert(/^63\.6$/.test(slot._textByFingerprint['data-bind="sr-sum-km"']),
      'chip value stays the raw major-unit number (label carries the unit)');
    const cardsHtml = slot._textByFingerprint['#sr-cards'] || '';
    t.assert(cardsHtml.indexOf(' mi') !== -1, 'row meta renders miles');
    t.assert(cardsHtml.indexOf(' km') === -1, 'row meta carries no kilometres');
    t.assert((slot._textByFingerprint['data-bind="sr-mp-sub"'] || '').indexOf(' mi') !== -1,
      'collapsed preview sub-line renders miles');
  });

  await tester.group('metric preference keeps km labels (no regression)', (t) => {
    const sb = buildSandbox({
      storage: { td_saved_routes: JSON.stringify(SAMPLE_ROUTES) },
      units: 'metric'
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSavedRoutesWidget(slot, {});
    t.assert(slot._textByFingerprint['data-bind="sr-sum-km-lbl"'] === 'total km', 'metric label stays total km');
    const cardsHtml = slot._textByFingerprint['#sr-cards'] || '';
    t.assert(cardsHtml.indexOf('12.4 km') !== -1, 'metric rows keep km');
  });

  await tester.group('route rows carry data-route-id for deep-linking', (t) => {
    const sb = buildSandbox({
      storage: { td_saved_routes: JSON.stringify(SAMPLE_ROUTES) }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSavedRoutesWidget(slot, {});
    const cardsHtml = slot._textByFingerprint['#sr-cards'] || '';
    t.assert(cardsHtml.indexOf('data-route-id="r1"') !== -1, 'first row deep-links to r1');
    t.assert(cardsHtml.indexOf('data-route-id="r2"') !== -1, 'second row deep-links to r2');
    t.assert(cardsHtml.indexOf('role="button"') !== -1, 'rows are keyboard-accessible buttons');
  });

  // The row tap deep-links ONE route, so that mount must be forced full.
  // SavedRoutesPanel derives its view from the sheet wrapper's `fullscreen`
  // class (full → editor, condensed → recent-routes list), and a plain
  // top-level mountPanel collapses the wrapper — so without the option the
  // deep-link re-rendered the very rows the user had just tapped.
  await tester.group('a route row opens Saved Routes FULL with that route selected', (t) => {
    const sb = buildSandbox({ storage: { td_saved_routes: JSON.stringify(SAMPLE_ROUTES) } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const calls = [];
    sb.sandbox.window.globalRightInspector.mountPanel = function (id, props, opts) {
      calls.push({ id: id, props: props, opts: opts });
      return true;
    };
    const slot = buildMockSlot();
    sb.sandbox.window.mountSavedRoutesWidget(slot, {});
    const rows = slot.querySelector('#sr-cards').querySelectorAll('.sr-route-row');
    t.assert(rows.length === 3, 'every rendered row is queryable (got ' + rows.length + ')');
    rows[0]._emit('click');
    t.assert(calls.length === 1, 'one mount per row click');
    t.assert(calls[0].id === 'saved-routes', 'opens the Saved Routes panel');
    t.assert(calls[0].props && calls[0].props.routeId === 'r1',
      'hands the tapped row id through props.routeId');
    t.assert(calls[0].opts && calls[0].opts.fullscreen === true,
      'forces the sheet full so the selection is not condensed away');
    // Second row: the id must track the row, not the first one.
    rows[1]._emit('click');
    t.assert(calls.length === 2 && calls[1].props && calls[1].props.routeId === 'r2',
      'each row deep-links its own route');
  });

  // "View all" (and the empty-state CTA) is the list intent: no route to
  // select, so the collapsed sheet it always had must stay collapsed.
  await tester.group('View all keeps the collapsed list mount', (t) => {
    const sb = buildSandbox({ storage: { td_saved_routes: JSON.stringify(SAMPLE_ROUTES) } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const calls = [];
    sb.sandbox.window.globalRightInspector.mountPanel = function (id, props, opts) {
      calls.push({ id: id, props: props, opts: opts });
      return true;
    };
    const slot = buildMockSlot();
    sb.sandbox.window.mountSavedRoutesWidget(slot, {});
    slot.querySelector('#sr-view-all')._emit('click');
    t.assert(calls.length === 1 && calls[0].id === 'saved-routes', 'opens the panel');
    t.assert(!calls[0].props, 'carries no route props for a list mount');
    t.assert(!calls[0].opts, 'passes no fullscreen option — the condensed list is the intent');
  });

  // No inspector (widget-only boot, or a mountPanel that refuses): the deep
  // link still has to reach the legacy globalShowPanel path WITH its route id,
  // otherwise the fallback quietly loses the selection.
  await tester.group('deep-link falls back to globalShowPanel with the route id', (t) => {
    const sb = buildSandbox({ storage: { td_saved_routes: JSON.stringify(SAMPLE_ROUTES) } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const shown = [];
    sb.sandbox.window.globalRightInspector = null;
    sb.sandbox.window.globalShowPanel = function (id, props) { shown.push({ id: id, props: props }); };
    const slot = buildMockSlot();
    sb.sandbox.window.mountSavedRoutesWidget(slot, {});
    slot.querySelector('#sr-cards').querySelectorAll('.sr-route-row')[1]._emit('click');
    t.assert(shown.length === 1 && shown[0].id === 'saved-routes', 'falls back to globalShowPanel');
    t.assert(shown[0].props && shown[0].props.routeId === 'r2', 'the fallback keeps the tapped route id');

    // A refusing mountPanel (returns false) must also fall through rather than
    // swallow the tap.
    const sb2 = buildSandbox({ storage: { td_saved_routes: JSON.stringify(SAMPLE_ROUTES) } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const shown2 = [];
    sb2.sandbox.window.globalRightInspector.mountPanel = function () { return false; };
    sb2.sandbox.window.globalShowPanel = function (id, props) { shown2.push({ id: id, props: props }); };
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountSavedRoutesWidget(slot2, {});
    slot2.querySelector('#sr-cards').querySelectorAll('.sr-route-row')[0]._emit('click');
    t.assert(shown2.length === 1 && shown2[0].props && shown2[0].props.routeId === 'r1',
      'a refusing mountPanel falls through with the route id');
  });

  await tester.group('unmount clears slot + unsubscribes PluginEventBus', (t) => {
    const sb = buildSandbox({ storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSavedRoutesWidget(slot, {});
    t.assert(sb.sandbox.window.PluginEventBus._count === 1, 'precondition: subscribed once');
    sb.sandbox.window.unmountSavedRoutesWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared after unmount');
    t.assert(sb.sandbox.window.PluginEventBus._count === 0, 'unsubscribed after unmount');
  });

  await tester.group('re-renders when PluginEventBus emits data:updated (panel saved a route)', (t) => {
    const sb = buildSandbox({ storage: {} }); // starts empty
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.document.querySelectorAll = function (sel) {
      if (sel === '[data-widget="SavedRoutes"]') return [slot];
      return [];
    };
    sb.sandbox.window.mountSavedRoutesWidget(slot, {});
    t.assert(slot._innerHTML.indexOf('sr-widget-cta') !== -1, 'precondition: empty state rendered');

    // Simulate SavedRoutesPanel._saveRoutes() — write + emit.
    const newRoutes = [{ id: 'nr1', name: 'New Summit Route', activity: 'hiking', distance: 8.5, duration: 3600, createdAt: Date.now() }];
    sb.sandbox.window.localStorage.setItem('td_saved_routes', JSON.stringify(newRoutes));
    sb.sandbox.window.PluginEventBus.emit('saved-routes', 'data:updated', { routes: newRoutes });

    t.assert(slot._innerHTML.indexOf('sr-summary-strip') !== -1, 're-rendered to populated state');
    const cardsHtml = slot._textByFingerprint['#sr-cards'] || '';
    t.assert(cardsHtml.indexOf('New Summit Route') !== -1, 'newly saved route appears in widget');
    t.assert(slot._textByFingerprint['data-bind="sr-sum-routes"'] === '1', 'summary chip updated to 1 route');
  });

  await tester.group('mounts routes that carry no activity (no charAt throw)', (t) => {
    // Regression (user report): "[WidgetRegistry] mount \"SavedRoutes\" threw:
    // Cannot read properties of undefined (reading 'charAt')". A route without
    // an activity (file imports / older records) hit _activityBadge(r.activity)
    // and aborted the whole widget mount.
    const noAct = [{ id: 'na1', name: 'Legacy Track', distance: 5.2, duration: 3600, createdAt: Date.now() }];
    const sb = buildSandbox({ storage: { td_saved_routes: JSON.stringify(noAct) } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    let threw = null;
    try {
      sb.sandbox.window.mountSavedRoutesWidget(slot, { routes: noAct });
    } catch (err) {
      threw = err;
    }
    t.assert(threw === null, 'mount does not throw for a route without activity (got ' + (threw && threw.message) + ')');
    const cards = slot._textByFingerprint['#sr-cards'] || '';
    t.assert(cards.indexOf('Legacy Track') !== -1, 'the route still renders');
    t.assert(cards.indexOf('Hiking') !== -1, 'missing activity falls back to the Hiking badge');
    t.assert(cards.indexOf('📍') === -1, 'row icon matches the badge fallback (no unexplained 📍)');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
