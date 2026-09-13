/**
 * BriefingPanel.tests.js — Trip Dialer companion card host-contract tests.
 *
 * Regression coverage for the 2026-09 audit (docs/trip-guide-widget-spec.md
 * §15 D2 / D8):
 *   1. Source contract — no ESM imports, window.BriefingPanel contract intact.
 *   2. ONE renderer resolver — the initial mount and the live refresh both go
 *      through _brTripDialerCardHtml, so the card cannot silently swap to the
 *      host's legacy fallback after the first trip/weather/gear/storage event.
 *   3. Delegated activation — the click/keydown listener lives on the panel
 *      slot, so Enter/Space still open the full Trip Dialer panel after the
 *      refresh replaces the card node via outerHTML.
 *   4. Legacy fallback — still renders pre-bridge, is keyboard reachable
 *      (role/tabindex), and carries no inline onclick.
 *
 * Run:    node src/panels/BriefingPanel.tests.js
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
    if (cond) { this.passed++; } else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

const mjsSrc = fs.readFileSync(path.join(__dirname, 'BriefingPanel.mjs'), 'utf8');

// The canonical card renderer's output is stubbed with a marker so the tests
// can prove WHICH renderer produced the markup (both real renderers share the
// same class names, so a class assertion could not tell them apart).
const CANONICAL_MARK = 'data-renderer="canonical"';

function mkLocalStorage(store) {
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
  };
}

function mkNode(getAttribute, html) {
  const listeners = {};
  const node = {
    _listeners: listeners,
    _html: html,
    getAttribute: getAttribute,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    setAttribute() {},
    querySelector() { return null; },
    classList: { contains() { return false; } },
    children: [],
    style: {},
    fire(type, ev) { (listeners[type] || []).forEach(fn => fn(ev || { stopPropagation() {} })); },
  };
  Object.defineProperty(node, 'textContent', { get() { return this._text || ''; }, set(v) { this._text = String(v); }, configurable: true });
  return node;
}

// Minimal slot mock: string-backed innerHTML plus the handful of node accessors
// the panel touches, so _brRefreshTripDialerCard's outerHTML swap actually runs.
function buildMockSlot(win) {
  const slot = {
    _innerHTML: '',
    _windowListeners: {},
    isConnected: true,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    addEventListener(type, fn) { (this._slotListeners = this._slotListeners || {})[type] = (this._slotListeners[type] || []).concat(fn); },
    removeEventListener() {},
    fire(type, ev) { const l = (this._slotListeners || {})[type] || []; l.forEach(fn => fn(ev)); },
    querySelector(sel) {
      if (sel === '.br-card--tripprep' || sel === '[data-trip-dialer-companion="1"]') {
        if (this._innerHTML.indexOf('br-card--tripprep') === -1) return null;
        const self = this;
        const card = mkNode((name) => (name === 'aria-expanded' ? 'true' : null), this._innerHTML);
        Object.defineProperty(card, 'outerHTML', {
          get() { return self._innerHTML; },
          set(v) {
            const open = self._innerHTML.indexOf('<div class="br-card br-card--tripprep');
            const end = self._innerHTML.indexOf('<div class="br-card br-card--conditions"');
            self._innerHTML = self._innerHTML.slice(0, open) + String(v) + self._innerHTML.slice(end === -1 ? self._innerHTML.length : end);
          },
          configurable: true,
        });
        card.remove = () => {};
        card.parentElement = null;
        card.querySelector = (s) => (s === '.br-card-toggle' ? mkNode((n) => (n === 'aria-expanded' ? 'true' : null), '') : null);
        return card;
      }
      if (sel === '.br-card--tripprep .br-card-toggle') {
        return this._innerHTML.indexOf('br-card-toggle') === -1 ? null : mkNode((n) => (n === 'aria-expanded' ? 'true' : null), '');
      }
      return null;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const store = Object.assign({
    td_shell_designer_draft: JSON.stringify({ origin: 'Boulder', destination: 'Estes Park', startDate: '2099-05-01T07:00' }),
  }, opts.storage || {});
  const opened = [];
  const winListeners = {};
  const win = {
    localStorage: mkLocalStorage(store),
    addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn); },
    removeEventListener() {},
    globalOpenWidgetFullPanel(id) { opened.push(['full', id]); },
    globalShowPanel(id) { opened.push(['panel', id]); },
  };
  if (opts.companionRenderer) win.TripDialerCompanionCard = opts.companionRenderer;
  if (opts.i18nDict) win.i18nDict = opts.i18nDict;
  if (opts.winExtras) Object.assign(win, opts.winExtras);
  const sb = {
    console: console,
    window: win,
    _isPluginEnabled: () => true,
    _opened: opened,
    _fireWindow(type, ev) { (winListeners[type] || []).slice().forEach(fn => fn(ev || {})); },
  };
  vm.createContext(sb);
  vm.runInContext(mjsSrc, sb);
  return sb;
}

function canonicalRenderer() {
  const calls = { render: 0, collect: 0 };
  return {
    calls,
    render() { calls.render++; return '<div class="br-card br-card--tripprep br-clickable" role="button" tabindex="0" data-trip-dialer-companion="1" ' + CANONICAL_MARK + '>canonical</div>'; },
    collect(draft) { calls.collect++; return { draft: draft }; },
  };
}

function targetInside(classes) {
  const list = classes || [];
  return {
    tagName: 'DIV',
    closest(sel) { return list.indexOf(sel) === -1 ? null : { classList: { contains: () => true } }; },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('BriefingPanel.mjs: static source contract (no ESM, window panel object)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'BriefingPanel.mjs has NO `import ...;` statements');
    t.assert(/window\.BriefingPanel\s*=/.test(mjsSrc), 'panel attaches to window.BriefingPanel');
    ['mount', 'unmount', 'refresh', 'getContent'].forEach((k) => {
      t.assert(new RegExp(k + ':').test(mjsSrc), 'panel contract exposes ' + k);
    });
    // ONE resolver: both call sites must go through _brTripDialerCardHtml.
    const resolverCalls = (mjsSrc.match(/_brTripDialerCardHtml\(/g) || []).length;
    t.assert(resolverCalls >= 3, 'renderer resolver defined + called by mount and refresh (' + resolverCalls + ' refs)');
    t.assert(!/var fresh = _brTripDialerCompanionHtml\(/.test(mjsSrc),
      'the live refresh no longer calls the local fallback directly (D2)');
    t.assert(/var tripDialerHtml = !tripDialerOn \? '' : _brTripDialerCardHtml\(draft\)/.test(mjsSrc),
      'the initial mount resolves its renderer through the same helper (D2)');
    // No inline handler on the fallback card root (D8).
    const fallbackRoot = mjsSrc.match(/<div class="br-card br-card--tripprep br-clickable"[^>]*>/);
    t.assert(fallbackRoot && fallbackRoot[0].indexOf('onclick=') === -1,
      'the host fallback card carries no inline onclick (D8)');
    t.assert(fallbackRoot && /role="button"/.test(fallbackRoot[0]) && /tabindex="0"/.test(fallbackRoot[0]),
      'the host fallback card is keyboard reachable (role=button + tabindex)');
  });

  await tester.group('Live refresh renders through the SAME renderer as the mount (D2)', (t) => {
    const renderer = canonicalRenderer();
    const sb = buildSandbox({ companionRenderer: renderer });
    const slot = buildMockSlot(sb.window);
    t.assert(sb.window.BriefingPanel, 'panel bridge present in sandbox');

    sb.window.BriefingPanel.mount(slot, {});
    t.assert(renderer.calls.render === 1 && renderer.calls.collect === 1,
      'mount used the canonical renderer (collect → render)');
    t.assert(slot._innerHTML.indexOf(CANONICAL_MARK) !== -1, 'mounted card is the canonical component output');

    // First live-sync event: the historic defect re-rendered with the local
    // fallback here, silently changing markup + readiness math mid-session.
    sb._fireWindow('trip:changed', {});
    t.assert(renderer.calls.render === 2,
      'live refresh used the canonical renderer again (render calls: ' + renderer.calls.render + ')');
    t.assert(slot._innerHTML.indexOf(CANONICAL_MARK) !== -1,
      'card stays on the canonical renderer after the live refresh');
    t.assert(slot._innerHTML.indexOf('onclick=') === -1,
      'refreshed card never introduces an inline handler');
  });

  await tester.group('Activation is delegated so it survives the node swap (D2)', (t) => {
    const renderer = canonicalRenderer();
    const sb = buildSandbox({ companionRenderer: renderer });
    const slot = buildMockSlot(sb.window);
    sb.window.BriefingPanel.mount(slot, {});

    // Card node is replaced by the refresh — a node-bound listener would now
    // point at a detached element and keyboard activation would be dead.
    sb._fireWindow('trip:changed', {});
    t.assert(sb._opened.length === 0, 'refresh alone does not activate the panel');

    slot.fire('click', { type: 'click', target: targetInside(['.br-card--tripprep']) });
    t.assert(sb._opened.length === 1 && sb._opened[0][0] === 'full' && sb._opened[0][1] === 'TripDialer',
      'click inside the card after the swap opens the full Trip Dialer panel');

    slot.fire('keydown', { type: 'keydown', key: 'Enter', target: targetInside(['.br-card--tripprep']), preventDefault() {} });
    t.assert(sb._opened.length === 2, 'Enter on the card opens the panel (keyboard survives the refresh)');

    slot.fire('keydown', { type: 'keydown', key: ' ', target: targetInside(['.br-card--tripprep']), preventDefault() {} });
    t.assert(sb._opened.length === 3, 'Space on the card opens the panel');

    slot.fire('keydown', { type: 'keydown', key: 'Tab', target: targetInside(['.br-card--tripprep']), preventDefault() {} });
    t.assert(sb._opened.length === 3, 'non-activation keys are ignored');

    slot.fire('click', { type: 'click', target: targetInside(['.br-card--tripprep', '.br-card-toggle']) });
    t.assert(sb._opened.length === 3, 'the ▾ collapse toggle does not activate the card');

    slot.fire('click', { type: 'click', target: targetInside(['.br-card--route']) });
    t.assert(sb._opened.length === 3, 'clicks elsewhere in the briefing are not the card\'s business');
  });

  await tester.group('Pre-bridge fallback still renders and stays keyboard reachable', (t) => {
    const sb = buildSandbox({});
    const slot = buildMockSlot(sb.window);
    sb.window.BriefingPanel.mount(slot, {});
    t.assert(slot._innerHTML.indexOf('br-card--tripprep') !== -1, 'fallback card renders without the canonical bridge');
    t.assert(slot._innerHTML.indexOf('data-renderer="canonical"') === -1, 'fallback output is not the canonical stub');
    t.assert(slot._innerHTML.indexOf('data-trip-dialer-companion="1"') !== -1,
      'fallback card carries the same activation hook as the canonical card');
    slot.fire('click', { type: 'click', target: targetInside(['.br-card--tripprep']) });
    t.assert(sb._opened.length === 1, 'fallback card activates through the delegated listener too');
  });

  await tester.group('Host fallback renders localized copy in both locales (D6)', (t) => {
    // Same canonical keys the component resolves — the host's pre-bridge
    // fallback used to render English for `es` users on a surface whose
    // canonical renderer is translated.
    const dict = {
      'dashboard.widget.tripDialerCompanion.title': { en: 'Trip Dialer', es: 'Sintonizador de Viaje' },
      'dashboard.widget.tripDialerCompanion.cellDeparts': { en: 'Departs', es: 'Sale' },
      'dashboard.widget.tripDialerCompanion.radarRoute': { en: 'Route', es: 'Ruta' },
      'dashboard.widget.tripDialerCompanion.radarAria': { en: '5-pillar readiness summary', es: 'Resumen de 5 pilares' },
      'dashboard.widget.tripDialerCompanion.pillarRoute': { en: 'Start date passed — update it', es: 'La fecha de salida ya pasó' },
    };
    const esSb = buildSandbox({ i18nDict: dict, storage: { td_locale: 'es' } });
    const esSlot = buildMockSlot(esSb.window);
    esSb.window.BriefingPanel.mount(esSlot, {});
    t.assert(esSlot._innerHTML.indexOf('Sintonizador de Viaje') !== -1, 'es → card title localized');
    t.assert(esSlot._innerHTML.indexOf('Sale</span>') !== -1, 'es → Departs cell label localized');
    t.assert(esSlot._innerHTML.indexOf('Resumen de 5 pilares') !== -1, 'es → radar aria-label localized');
    t.assert(esSlot._innerHTML.indexOf('>Departs<') === -1, 'es → no English leakage');

    const enSb = buildSandbox({ i18nDict: dict, storage: { td_locale: 'en' } });
    const enSlot = buildMockSlot(enSb.window);
    enSb.window.BriefingPanel.mount(enSlot, {});
    t.assert(enSlot._innerHTML.indexOf('Trip Dialer') !== -1, 'en → card title from the same dict');
    t.assert(enSlot._innerHTML.indexOf('Departs</span>') !== -1, 'en → Departs cell label');

    // No dict at all → the English fallbacks baked into the call sites, never
    // raw keys.
    const nonSb = buildSandbox({});
    const nonSlot = buildMockSlot(nonSb.window);
    nonSb.window.BriefingPanel.mount(nonSlot, {});
    t.assert(nonSlot._innerHTML.indexOf('Trip Dialer') !== -1, 'no dict → English fallback title');
    t.assert(nonSlot._innerHTML.indexOf('dashboard.widget.tripDialerCompanion') === -1,
      'no dict → raw keys never leak into the DOM');
  });

  await tester.group('Route Map card: localized copy + canonical route stats', (t) => {
    const dict = {
      'briefing.routeMap.title': { en: 'Route Map', es: 'Mapa de ruta' },
      'briefing.routeMap.open': { en: 'Full map →', es: 'Mapa completo →' },
      'briefing.routeMap.origin': { en: 'Origin', es: 'Origen' },
      'briefing.routeMap.destination': { en: 'Destination', es: 'Destino' },
    };
    const routeUi = {
      findSavedRoute: (id) => (id === 'r1' ? { id: 'r1', waypoints: [] } : null),
      computeRouteStats: () => ({ dist: 14.2, ascent: 820, descent: 600, duration: 5400, count: 2, legs: [] }),
      orderedTripPoints: () => [],
      fmtRouteDist: (km) => km.toFixed(1) + ' km',
      fmtDuration: (sec) => '1h 30m',
    };
    const draft = JSON.stringify({ origin: 'Madrid', destination: 'Segovia', routeId: 'r1' });

    const esSb = buildSandbox({
      i18nDict: dict,
      storage: { td_locale: 'es', td_shell_designer_draft: draft },
      winExtras: { RouteUiHelpers: routeUi },
    });
    const esSlot = buildMockSlot(esSb.window);
    esSb.window.BriefingPanel.mount(esSlot, {});
    const esHtml = esSlot._innerHTML;
    t.assert(esHtml.indexOf('Mapa de ruta') !== -1, 'es → Route Map title localized');
    t.assert(esHtml.indexOf('Mapa completo →') !== -1, 'es → Full map action localized');
    t.assert(esHtml.indexOf('>Route Map<') === -1, 'es → no English title leakage');
    // The sub reads the SAME canonical stats every route surface reads —
    // route distance + duration (seconds), not the trip length in days.
    t.assert(esHtml.indexOf('14.2 km') !== -1 && esHtml.indexOf('1h 30m') !== -1,
      'the card sub shows the canonical route distance · duration');
    t.assert(esHtml.indexOf('Madrid') !== -1 && esHtml.indexOf('Segovia') !== -1,
      'origin + destination still render');

    const enSb = buildSandbox({
      i18nDict: dict,
      storage: { td_locale: 'en', td_shell_designer_draft: draft },
      winExtras: { RouteUiHelpers: routeUi },
    });
    const enSlot = buildMockSlot(enSb.window);
    enSb.window.BriefingPanel.mount(enSlot, {});
    t.assert(enSlot._innerHTML.indexOf('Route Map') !== -1
      && enSlot._innerHTML.indexOf('Full map →') !== -1,
      'en → card title + action resolve from the same dict');
    // No bridge at all → the English fallbacks, never raw keys.
    const noBridgeSb = buildSandbox({ storage: { td_shell_designer_draft: draft } });
    const noBridgeSlot = buildMockSlot(noBridgeSb.window);
    noBridgeSb.window.BriefingPanel.mount(noBridgeSlot, {});
    t.assert(noBridgeSlot._innerHTML.indexOf('Route Map') !== -1,
      'no RouteUiHelpers → card still renders the English fallback title');
    t.assert(noBridgeSlot._innerHTML.indexOf('briefing.routeMap') === -1,
      'no dict → raw keys never leak into the DOM');
  });

  await tester.group('Route Map card: draws the shared mini-map shape from route coordinates', (t) => {
    const projCalls = [];
    const routeUi = {
      findSavedRoute: () => ({
        id: 'r1',
        waypoints: [{ lat: 40, lon: -3, name: 'A' }, { lat: 41, lon: -2, name: 'B' }],
      }),
      computeRouteStats: () => ({ dist: 5, ascent: 100, descent: 80, duration: 1200, count: 2, legs: [] }),
      projectRouteSvg: (pts, opts) => {
        projCalls.push({ pts: pts, opts: opts });
        return { pathD: 'M6.00 34.00 L94.00 6.00', start: { x: 6, y: 34 }, end: { x: 94, y: 6 }, dots: [], empty: false };
      },
      fmtRouteDist: (km) => km.toFixed(1) + ' km',
      fmtDuration: () => '20m',
    };
    const sb = buildSandbox({
      i18nDict: { 'briefing.routeMap.title': { en: 'Route Map' } },
      storage: { td_shell_designer_draft: JSON.stringify({ origin: 'Madrid', destination: 'Segovia', routeId: 'r1' }) },
      winExtras: { RouteUiHelpers: routeUi },
    });
    const slot = buildMockSlot(sb.window);
    sb.window.BriefingPanel.mount(slot, {});
    const html = slot._innerHTML;
    t.assert(projCalls.length === 1 && projCalls[0].opts.aspect === 'meet',
      'the card projects through the shared RouteUiHelpers.projectRouteSvg (aspect meet)');
    t.assert(projCalls[0].pts.length === 2 && projCalls[0].pts[0].lat === 40,
      'the saved route waypoints feed the projection');
    t.assert(html.indexOf('br-route-svg') !== -1 && html.indexOf('M6.00 34.00 L94.00 6.00') !== -1,
      'the mini-map draws the shared polyline');
    t.assert(html.indexOf('br-route-node') !== -1 && html.indexOf('br-route-node--end') !== -1,
      'start + end nodes are drawn on the mini-map');
    t.assert(html.indexOf('Madrid') !== -1 && html.indexOf('Segovia') !== -1,
      'origin + destination still labelled under the shape');

    // No coordinates → the honest text chain, never a fabricated shape.
    const noCoords = buildSandbox({
      storage: { td_shell_designer_draft: JSON.stringify({ origin: 'Madrid', destination: 'Segovia', routeId: 'r1' }) },
      winExtras: {
        RouteUiHelpers: {
          findSavedRoute: () => ({ id: 'r1', waypoints: [] }),
          computeRouteStats: () => ({ dist: 5, duration: 1200 }),
          orderedTripPoints: () => [],
          fmtRouteDist: (km) => km.toFixed(1) + ' km',
          fmtDuration: () => '20m',
        },
      },
    });
    const noCoordsSlot = buildMockSlot(noCoords.window);
    noCoords.window.BriefingPanel.mount(noCoordsSlot, {});
    t.assert(noCoordsSlot._innerHTML.indexOf('br-route-svg') === -1
      && noCoordsSlot._innerHTML.indexOf('br-route-line') !== -1,
      'no coordinates → the text origin → destination chain (no fabricated shape)');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); }).catch((err) => {
  console.error('BriefingPanel.tests.js crashed:', err);
  process.exit(1);
});
