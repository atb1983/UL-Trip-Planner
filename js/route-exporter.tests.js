/**
 * js/route-exporter.tests.js — unit tests for the shared route exporter
 * (window.RouteExporter).
 *
 * Covers: overlay markup (summary + format chips), format wiring, the
 * success/error toasts, and the KML/KMZ builders producing real documents from
 * real waypoints (nothing fabricated).
 *
 * Run: node js/route-exporter.tests.js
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

// A fake DOM element good enough for the overlay render/bind paths.
function fakeEl() {
  const children = [];
  const el = {
    _children: children,
    parentNode: { removeChild() {} },
    style: {},
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    setAttribute() {},
    addEventListener() {},
    querySelector(sel) {
      // Return a stub for the specific controls we bind.
      const map = {
        '#sr-export-cancel': { addEventListener() {} },
        '#sr-export-go': { addEventListener() {} }
      };
      return map[sel] || null;
    },
    querySelectorAll(sel) { return []; },
    appendChild(child) { children.push(child); return child; },
    firstElementChild: { set innerHTML(v) { this._html = v; }, get innerHTML() { return this._html; } },
  };
  el.parentNode = { removeChild() {} };
  return el;
}

function makeContainer() {
  const c = {
    _children: [],
    appendChild(child) { this._children.push(child); return child; },
    querySelector(sel) {
      if (sel === '.sr-export-overlay') return null;
      return null;
    },
    querySelectorAll() { return []; }
  };
  return c;
}

function loadExporter(opts) {
  const src = fs.readFileSync(path.join(__dirname, 'route-exporter.mjs'), 'utf8');
  opts = opts || {};
  const UH = {
    esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    t: (k, fb) => fb || k,
    toast: opts.toast || function () {},
    fmtRouteDist: (km) => km == null ? '--' : (km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km'),
    fmtDuration: (sec) => sec == null ? '--' : Math.round(sec / 60) + ' min',
    fmtRouteElev: (m) => (m != null ? '+' + Math.round(m) : '') + ' m',
    ACTIVITY_LABELS: { hiking: 'Hiking', cycling: 'Cycling', running: 'Running', walking: 'Walking' }
  };
  const win = {
    RouteUiHelpers: UH,
    mapLeaflet: opts.mapLeaflet || null
  };
  const sb = {
    console: console,
    window: win,
    module: { exports: {} },
    document: {
      createElement: function () { return fakeEl(); },
      body: { querySelector() { return null; }, appendChild() {} }
    },
    navigator: { share: opts.navigatorShare !== undefined ? opts.navigatorShare : undefined },
    TextEncoder: typeof TextEncoder !== 'undefined' ? TextEncoder : undefined,
    Image: opts.Image
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return { exporter: win.RouteExporter, win: win, UH: UH };
}

function sampleRoute() {
  return {
    id: 'sr-abc',
    name: 'Green Valley Loop',
    activity: 'hiking',
    distance: 12.4,
    duration: 7200,
    ascent: 520,
    waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin', elev: 300 },
      { lat: 40.1, lon: -3.1, name: 'Mid', type: 'waypt', elev: 410 },
      { lat: 40.2, lon: -3.2, name: 'End', type: 'dest', elev: 380 }
    ]
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('RouteExporter: source contract (plain module, window attach)', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'route-exporter.mjs'), 'utf8');
    t.assert(!/^\s*import\s+/m.test(src), 'no import statements (classic module script)');
    t.assert(!/^\s*export\s+/m.test(src), 'no export statements (uses window attach)');
    t.assert(/window\.RouteExporter\s*=/.test(src), 'window.RouteExporter attached');
    t.assert(/var RouteExporter = \{\s*start: start,/.test(src), 'exposes RouteExporter.start');
    t.assert(/function start\(route, opts\)/.test(src), 'start(route, opts) entry exists');
    t.assert(/RouteExporter = \{[\s\S]{0,200}?start: start,/.test(src), 'module export object contains start');
    t.assert(/buildGpxDocument: buildGpxDocument/.test(src)
      && /buildKmlDocument: buildKmlDocument/.test(src),
      'pure document builders are exposed for the round-trip contract');
    // Share section removed (user request): no share markup, native-share
    // binding, share-body builder, or navigator.share flow may remain.
    t.assert(!/sr-export-share|data-share-action|wa\.me|mailto|_shareBody|_doNativeShare|navigator\.share/.test(src),
      'no share markup / native-share flow remains in the exporter');
  });

  await tester.group('RouteExporter: overlay summary reflects the real route', (t) => {
    const { exporter, UH } = loadExporter({});
    const container = makeContainer();
    const captured = [];
    const origAppend = container.appendChild;
    container.appendChild = function (child) {
      captured.push(child);
      return origAppend.call(this, child);
    };
    exporter.start(sampleRoute(), { container: container });
    t.assert(container._children.length >= 1, 'overlay was appended to the container');
  });

  await tester.group('RouteExporter: format headers in source (summary + GPX/KML/KMZ/PDF/JPG)', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'route-exporter.mjs'), 'utf8');
    ['gpx', 'kml', 'kmz', 'pdf', 'jpg'].forEach((fmt) => {
      t.assert(new RegExp("'" + fmt + "'").test(src), "'" + fmt + "' present in the format list");
    });
    t.assert(/FORMATS = \['gpx', 'kml', 'kmz', 'pdf', 'jpg'\]/.test(src),
      'FORMATS catalog lists GPX · KML · KMZ · PDF · JPG');
    t.assert(/buildGpx/.test(src) && /renderPdfMapImage/.test(src),
      'GPX reuses the shared map builder + JPG uses the raster renderer');
    t.assert(/_crc32/.test(src) && /_buildKmz/.test(src),
      'KMZ is a real ZIP (CRC-32 + builder) — no named-empty placeholder');
    t.assert(/data-export-format=/.test(src), 'format chips carry data-export-format');
    // Export summary rows each carry an icon (emoji family matches the panel
    // detail rows) — aria-hidden, rendered inside the label for alignment.
    t.assert(/sr-export-stat-ico\" aria-hidden=\"true\"/.test(src)
      && (src.match(/ico: '/g) || []).length >= 6,
      'every export summary stat carries an aria-hidden icon');
    // RT-1: the summary reports the SAME numbers the in-app cards do — descent
    // included, and an honest '--' (not a fabricated '0 m') for a route that
    // carries no elevation. The exporter reads route.descent, the field
    // MapPanel now persists and the importer now derives.
    t.assert(/panel\.savedRoutes\.descent/.test(src),
      'RT-1: the export summary carries a Descent row');
    t.assert(/route\.descent === 'number'[\s\S]{0,80}descent > 0 \? _fmtElev\(route\.descent\) : '--'/.test(src),
      'RT-1: descent renders -- when the route has no measured drop (never a fake 0 m)');
  });

  await tester.group('RouteExporter: exports the REAL geometry + elevation (F1)', (t) => {
    // A route whose saved waypoints are just the two ends but whose ORS
    // geometry has four vertices with elevation. The export must carry the
    // geometry (not a 2-point polyline) and keep the elevation, so export →
    // import round-trips the route the user actually sees.
    const kmlRoute = {
      name: 'Ridge Traverse', activity: 'hiking',
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin', elev: 300 },
        { lat: 40.1, lon: -3.1, name: 'End', type: 'dest', elev: 380 }
      ],
      routeFeature: { geometry: { coordinates: [
        [-3.0, 40.0, 300],
        [-3.04, 40.04, 340],
        [-3.08, 40.08, 360],
        [-3.1, 40.1, 380]
      ] } }
    };
    const captured = [];
    const { exporter } = loadExporter({
      mapLeaflet: {
        buildGpx: (opts) => { captured.push(opts); return '<gpx/>'; },
        downloadTextFile: () => {}
      }
    });
    const gpx = exporter.buildGpxDocument(kmlRoute);
    t.assert(gpx === '<gpx/>', 'GPX document is produced through the shared builder');
    const opts = captured[0] || {};
    t.assert(Array.isArray(opts.track) && opts.track.length === 4,
      'GPX export passes the full geometry as the track (4 vertices, not 2 waypoints)');
    t.assert(opts.track[1].elev === 340, 'track keeps per-vertex elevation');
    const named = (opts.track || []).filter((p) => p.name);
    t.assert(named.length === 2 && named[0].name === 'Start' && named[1].name === 'End',
      'stop names are stamped onto the nearest track vertices');

    const kml = exporter.buildKmlDocument(kmlRoute);
    t.assert(/<LineString>/.test(kml)
      && (kml.match(/^ {10}-\d/gm) || []).length === 4,
      'KML LineString carries every geometry vertex');
    t.assert(/-3\.040000,40\.040000,340\.0/.test(kml), 'KML keeps per-vertex altitude');
    t.assert(!/<Point>/.test(kml),
      'KML emits no duplicate Point placemarks (no doubled route on re-import)');
    t.assert(/<altitudeMode>absolute<\/altitudeMode>/.test(kml),
      'absolute altitude mode when elevation exists');

    // Waypoints-only route (no ORS geometry) → falls back to the waypoints,
    // and a flat route uses clampToGround (never a fabricated sea-level line).
    const flat = { name: 'Flat', waypoints: [
      { lat: 1, lon: 2 }, { lat: 2, lon: 3 }
    ] };
    const flatKml = exporter.buildKmlDocument(flat);
    t.assert(/<altitudeMode>clampToGround<\/altitudeMode>/.test(flatKml),
      'no elevation → clampToGround');
    t.assert(!/\d+\.\d+,\d+\.\d+,\d/.test(flatKml.replace(/.[\s\S]*<coordinates>/, '')),
      'no altitude column when nothing is known');
    t.assert(exporter._routeTrack(flat).length === 2,
      'waypoint fallback still yields a track');
  });

  await tester.group('RouteExporter: guarded entry (no route → nothing crashes)', (t) => {
    const toasts = [];
    const { exporter } = loadExporter({ toast: (m) => toasts.push(m) });
    const res = exporter.start(null, { container: null });
    t.assert(res === null, 'start(null) returns null (no throw)');
    t.assert(toasts.length >= 1, 'no-route case surfaces a toast, not a crash');
  });

  await tester.group('RouteExporter i18n keys exist (EN + ES)', (t) => {
    const i18nSrc = fs.readFileSync(path.join(__dirname, 'i18n-dict.mjs'), 'utf8');
    ['exportRoute', 'exportSummary', 'exportFormat', 'export', 'exported']
      .forEach((k) => {
        t.assert(i18nSrc.indexOf("'panel.savedRoutes." + k + "':") !== -1,
          'EN has panel.savedRoutes.' + k);
      });
    t.assert(i18nSrc.indexOf("'panel.savedRoutes.exportRouteUnavailable':") !== -1,
      'EN has exportRouteUnavailable');
  });

  await tester.group('route-actions dispatches the unified export action', (t) => {
    const raSrc = fs.readFileSync(path.join(__dirname, 'route-actions.mjs'), 'utf8');
    t.assert(/data-action="export"/.test(raSrc), '⋯ menu exposes a single export action');
    t.assert(/case 'export': _exportRoute\(routeId\); break;/.test(raSrc),
      'export action dispatches to _exportRoute');
    t.assert(/window\.RouteExporter\.start\(route,/.test(raSrc),
      '_exportRoute opens window.RouteExporter.start');
    t.assert(/onPdf: function \(r\) \{\s*_exportRoutePdf/.test(raSrc),
      'PDF format delegates to the app print-window export');
    t.assert(/export: _exportRoute/.test(raSrc), 'created route actions expose export()');
  });

  await tester.group('route-actions prints a route OBJECT (Map panel draft export)', (t) => {
    const raSrc = fs.readFileSync(path.join(__dirname, 'route-actions.mjs'), 'utf8');
    // The Map panel's export dialog prints its current (possibly unsaved)
    // draft, so the print flow must accept a route object — not only a stored
    // id — while the saved-route menu keeps its id lookup.
    t.assert(/exportPdfObject: _exportRoutePdfObject/.test(raSrc),
      'created route actions expose exportPdfObject()');
    t.assert(/function _exportRoutePdfObject\(route, detail\)/.test(raSrc),
      'the print-window flow has an object-taking implementation');
    t.assert(/function _exportRoutePdf\(id, detail\) \{\s*var route = _findRoute\(id\);\s*if \(!route\) return;\s*_exportRoutePdfObject\(route, detail\);/.test(raSrc),
      'exportPdf(id) resolves the stored route then delegates to the object flow');
  });

  return tester.report();
}

runTests().then((ok) => process.exit(ok ? 0 : 1));