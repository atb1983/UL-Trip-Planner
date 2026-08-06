/**
 * SavedRoutesPanel.tests.js — SavedRoutesPanel data-layer tests.
 *
 * Coverage (3 groups):
 *   1. Source check — no ESM, window contract, saveRoute exported.
 *   2. saveRoute persists the route to localStorage (td_saved_routes).
 *   3. saveRoute emits PluginEventBus('saved-routes', 'data:updated')
 *      so the dashboard SavedRoutesWidget re-renders.
 *
 * Run:    node src/panels/SavedRoutesPanel.tests.js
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

const PANEL_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(PANEL_DIR, 'SavedRoutesPanel.mjs'), 'utf8');

function buildSandbox(opts) {
  opts = opts || {};
  const storage = Object.assign({}, opts.storage || {});
  const emitted = [];
  const bus = {
    on: function () { return function () {}; },
    off: function () {},
    emit: function (pluginId, eventType, data) { emitted.push({ pluginId, eventType, data }); }
  };
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    navigator: { language: 'en-XX' },
    addEventListener() {},
    console: console,
    PluginEventBus: bus,
    globalUpdateSidebarBadge: function () {},
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
    _emitted: emitted,
    _storage: storage,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('SavedRoutesPanel.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.SavedRoutesPanel\s*=/.test(mjsSrc), 'window contract exported');
    t.assert(/saveRoute:\s*saveRoute/.test(mjsSrc), 'saveRoute exposed on API');
    t.assert(/PluginEventBus\.emit\('saved-routes', 'data:updated'/.test(mjsSrc), 'emits data:updated after save');
  });

  await tester.group('SavedRoutesPanel: sidebar "Create New Route" button removed', (t) => {
    // The sidebar bottom button was removed (2026-08) — the header "New
    // Route" pill + the empty-state CTA remain the entry points to draw
    // mode. The button, its wiring, its CSS, and the now-unused i18n key
    // must stay gone.
    t.assert(!/sr-new-course-btn/.test(mjsSrc), 'no sr-new-course-btn markup or wiring remains in the panel');
    const cssSrc = fs.readFileSync(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(!/sr-new-course-btn/.test(cssSrc), 'no sr-new-course-btn CSS rules remain');
    const i18nSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(!/savedRoutes\.createNew/.test(i18nSrc), 'unused panel.savedRoutes.createNew i18n key removed');
    // The canonical entry points that remain must still wire draw mode.
    t.assert(/sr-new-btn/.test(mjsSrc) && /sr-empty-create/.test(mjsSrc),
      'header New Route pill + empty-state CTA remain as draw-mode entry points');
  });

  await tester.group('SavedRoutesPanel.css: sidebar component separation', (t) => {
    const cssSrc = fs.readFileSync(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    const contentBlock = /\/\([\s\S]*?sidebar-content\{[\s\S]*?\}/.exec(cssSrc);
    // The main sidebar components (search → sort row → course list) sit
    // inside .sr-sidebar-content, which must carry its own vertical gap
    // (the sidebar's gap only applies to direct children — the wrapper).
    t.assert(/\.sr-sidebar-content \{[\s\S]*?gap: 12px;/.test(cssSrc),
      '.sr-sidebar-content provides 12px vertical separation between components');
    t.assert(/\.sr-sidebar-content \{[\s\S]*?flex: 1; min-height: 0;/.test(cssSrc),
      '.sr-sidebar-content flexes to fill the sidebar and can scroll');
    t.assert(/\.sr-sidebar-content > \* \{ flex-shrink: 0; \}/.test(cssSrc)
      && /\.sr-sidebar-content \.sr-course-list \{ flex-shrink: 1; \}/.test(cssSrc),
      'search + sort keep their size while the course list flexes/shrinks');
  });

  await tester.group('SavedRoutesPanel.css: full-panel reskin contract', (t) => {
    const cssSrc = fs.readFileSync(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    const reskinIdx = cssSrc.indexOf('DEEPER RESKIN');
    t.assert(reskinIdx !== -1, 'css contains the DEEPER RESKIN block');
    const reskin = reskinIdx === -1 ? '' : cssSrc.slice(reskinIdx);
    // Ambient light instead of near-black flat backgrounds.
    t.assert(/radial-gradient\(900px 520px at 88% -12%,rgba\(6,182,212,0.13\)/.test(reskin),
      'reskin adds an ambient cyan radial glow to .sr-root');
    t.assert(/\.sr-root\{background:/.test(reskin) && /rgba\(167,139,250,0.10\)/.test(reskin),
      '.sr-root background uses the ambient multi-glow gradient');
    // Brighter surfaces across the full panel.
    t.assert(/\.sr-header\{background:/.test(reskin) && /rgba\(255,255,255,0.06\)/.test(reskin),
      'header gets a brighter glass surface');
    t.assert(/\.sr-sidebar\{background:/.test(reskin) && /rgba\(255,255,255,0.045\)/.test(reskin),
      'sidebar gets a lifted glass surface');
    t.assert(/\.sr-course-item\{background:linear-gradient\(150deg,rgba\(255,255,255,0.05\)/.test(reskin),
      'course items get lighter gradient cards');
    t.assert(/\.sr-stat\{background:linear-gradient\(160deg,rgba\(255,255,255,0.08\)/.test(reskin),
      'stat tiles get brighter gradient surfaces');
    t.assert(/\.sr-elev-wrap\{background:rgba\(255,255,255,0.04\)/.test(reskin),
      'elevation chart card is lifted from the black well');
    // The map canvases stay dark (they render tiles/SVG, not panel chrome).
    t.assert(/\.sr-map\b[^{]*\{["']?[^}]*#0b0c10/.test(cssSrc.slice(0, reskinIdx)),
      'map canvas keeps its dark tile background outside the reskin');
  });

  await tester.group('saveRoute persists the route to localStorage', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const route = sb.sandbox.window.SavedRoutesPanel.saveRoute({
      name: 'Test Ridge', waypoints: [{ lat: 40, lon: -3 }], distance: 12.4,
      duration: 7200, ascent: 500, activity: 'hiking'
    });
    t.assert(route && route.id, 'returns stored route with id');
    const raw = sb.sandbox._storage['td_saved_routes'];
    t.assert(raw, 'localStorage key written');
    const arr = JSON.parse(raw);
    t.assert(Array.isArray(arr) && arr.length === 1, 'one route stored');
    t.assert(arr[0].name === 'Test Ridge', 'route name persisted');
  });

  await tester.group('saveRoute emits PluginEventBus data:updated', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.SavedRoutesPanel.saveRoute({ name: 'Emitting Trail', waypoints: [{ lat: 41, lon: 1 }] });
    t.assert(sb.sandbox._emitted.length === 1, 'one event emitted');
    t.assert(sb.sandbox._emitted[0].pluginId === 'saved-routes', 'pluginId = saved-routes');
    t.assert(sb.sandbox._emitted[0].eventType === 'data:updated', 'eventType = data:updated');
    t.assert(Array.isArray(sb.sandbox._emitted[0].data.routes), 'payload carries routes array');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
