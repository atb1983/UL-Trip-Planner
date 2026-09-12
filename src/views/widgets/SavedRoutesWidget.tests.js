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
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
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
      return {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener() {},
        querySelectorAll() { return []; },
        getAttribute() { return null; },
        isConnected: true,
      };
    },
  };
  return slot;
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
