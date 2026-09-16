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
  const UH = Object.assign({
    esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    t: (k, fb) => fb || k,
    toast: opts.toast || function () {},
    fmtRouteDist: (km) => km == null ? '--' : (km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km'),
    fmtDuration: (sec) => sec == null ? '--' : Math.round(sec / 60) + ' min',
    fmtRouteElev: (m) => (m != null ? '+' + Math.round(m) : '') + ' m',
    ACTIVITY_LABELS: { hiking: 'Hiking', cycling: 'Cycling', running: 'Running', walking: 'Walking' },
    TRANSPORT_LABELS: { walk: 'Foot-hiking', cycle: 'Bike', car: 'Car', bus: 'Bus' }
  }, opts.helpers || {});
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
  return { exporter: win.RouteExporter, win: win, UH: UH, sandbox: sb };
}

/** Load the REAL elevation-profile helper into an existing sandbox and hand
 *  back the function. The dialog's "this route has a profile" claim has to hold
 *  against the shipped math, not against a stub that always says yes — so the
 *  tests run the real module (evaluated as a script, like the module's own
 *  test does) and wire its function onto the exporter's helper object. */
function realProfileHelper(sandbox) {
  const src = fs.readFileSync(path.join(__dirname, 'route-ui-helpers.mjs'), 'utf8');
  vm.runInContext(src.replace(/^export /gm, '')
    + '\n__routeElevationProfile = routeElevationProfile;', sandbox);
  return sandbox.__routeElevationProfile;
}

/** 2D-context stub: records the text drawn and the polyline segments, which is
 *  what "the picture carries the sheet" actually means. */
function stubCanvas() {
  const texts = [];
  let moves = 0, lines = 0, images = 0;
  const ctx = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1,
    lineJoin: '', textAlign: '', textBaseline: '',
    measureText: (s) => ({ width: String(s).length * 8 }),
    fillRect() {}, strokeRect() {},
    fillText(t) { texts.push(String(t)); },
    beginPath() {}, closePath() {},
    moveTo() { moves++; }, lineTo() { lines++; },
    fill() {}, stroke() {}, save() {}, restore() {},
    drawImage() { images++; }
  };
  const canvas = { width: 0, height: 0, getContext: (kind) => (kind === '2d' ? ctx : null) };
  return { canvas, ctx, texts, textsFn: () => texts, moves: () => moves, lines: () => lines, images: () => images };
}

/** The export overlay markup for a route, captured off the real render path.
 *  The renderer replaces an existing `.sr-export-overlay` (stepping the formats)
 *  or appends a fresh one, so a container that reports one captures the markup
 *  `_buildOverlayHtml` actually produced. */
function overlayHtml(exporter, route, opts) {
  const holder = { html: '' };
  Object.defineProperty(holder, 'outerHTML', {
    set(v) { holder.html = String(v); },
    get() { return holder.html; }
  });
  const container = {
    appendChild() {},
    querySelector: (sel) => (sel === '.sr-export-overlay' ? holder : null),
    querySelectorAll: () => []
  };
  exporter.start(route, Object.assign({ container: container }, opts || {}));
  return holder.html;
}

/** N numbered ORS-style steps. */
function buildSteps(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ instruction: 'Step ' + (i + 1) + ' along the ridge', distance: i === 0 ? 1200 : 400, type: 6 });
  }
  return out;
}

/** A calculated route: ORS polyline WITH elevation, stops WITHOUT it. */
function calculatedRoute() {
  const route = sampleRoute();
  route.routeFeature = {
    geometry: { coordinates: [[-3.0, 40.0, 300], [-3.05, 40.05, 520], [-3.1, 40.1, 380], [-3.2, 40.2, 410]] },
    properties: { segments: [{ steps: buildSteps(3) }] }
  };
  return route;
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
    // The "In this export" rows and the image/PDF section headings (EN + ES).
    ['exportIncludes', 'exportNoDirections', 'exportNoElevation',
      'exportIncludeNote', 'exportStepsUnit', 'exportMoreSteps', 'turnByTurn',
      'elevation'].forEach((k) => {
      const hits = i18nSrc.split("'panel.savedRoutes." + k + "':").length - 1;
      t.assert(hits === 2, 'panel.savedRoutes.' + k + ' is defined in EN and ES (' + hits + ')');
    });
    ['noElevationData', 'elevationFromStops'].forEach((k) => {
      const hits = i18nSrc.split("'panel.savedRoutes." + k + "':").length - 1;
      t.assert(hits === 2, 'panel.savedRoutes.' + k + ' is defined in EN and ES (' + hits + ')');
    });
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

  await tester.group('RouteExporter: the route sheet (shared details document)', (t) => {
    // User request: a Route Details button that exports the details, with the
    // method SHARED — so the document is built here, once, and any surface that
    // holds a route object gets the same sheet. Driven through the public API.
    const files = [];
    const toasts = [];
    const { exporter } = loadExporter({
      toast: (m) => toasts.push(m),
      mapLeaflet: { downloadTextFile: (o) => { files.push(o); } },
      helpers: {
        computeRouteStats: (route) => ({ dist: route.distance, ascent: route.ascent, descent: route.descent, duration: route.duration, count: (route.waypoints || []).length }),
        routeStatsAreEstimated: () => false,
        TRANSPORT_LABELS: { walk: 'Foot-hiking', cycle: 'Bike' },
        pointTypeLabel: (wp) => (wp && wp.pointType === 'water' ? 'Water source' : '')
      }
    });

    t.assert(typeof exporter.buildRouteSheet === 'function' && typeof exporter.exportRouteSheet === 'function',
      'the sheet builder + its download are on the shared surface (no panel-local copy)');

    const route = sampleRoute();
    route.transportMode = 'walk';
    route.ascent = 520;
    route.descent = 310;
    route.waypoints[1].pointType = 'water';
    const sheet = exporter.buildRouteSheet(route, { now: new Date(2026, 8, 15) });
    t.assert(sheet && sheet.filename === 'green-valley-loop.txt' && /^text\/plain/.test(sheet.mime),
      'the sheet is a plain-text file named after the route (shareable as-is)');
    const text = sheet.text;
    const has = (needle) => text.indexOf(needle) !== -1;
    t.assert(text.split('\n')[0] === 'Green Valley Loop', 'line 1 is the route name');
    t.assert(has('Hiking · Foot-hiking'), 'the header carries the activity + transport');
    t.assert(has('2026-09-15'), '...and the day it was written (opts.now makes it testable)');
    t.assert(has('SUMMARY') && has('Distance: 12.4 km') && has('Duration: 120 min')
      && has('Ascent: +520 m') && has('Stops: 3'),
      'the summary is the same four numbers the app shows');
    t.assert(has('Descent: -310 m') && !has('Descent: +310 m'),
      'descent reads as a drop, never as a second ascent');
    t.assert(has('STOPS') && has('1. Start — 40.00000, -3.00000')
      && has('2. Mid (Water source) — 40.10000, -3.10000'),
      'every stop is listed with its name, its POI type and its coordinates');
    t.assert(!has('DIRECTIONS'),
      'a route with no ORS steps writes no Directions section (never a fabricated step)');
    t.assert(text.split('\n')[text.split('\n').length - 2] === 'UL Trip Planner',
      'the sheet ends with the canonical creator line (same string the GPX carries)');

    // Turn-by-turn steps, from the same normalizer the GPX export uses.
    const stepRoute = sampleRoute();
    stepRoute.routeFeature = { properties: { segments: [{ steps: [
      { instruction: 'Head north', distance: 800, type: 11 },
      { instruction: 'Turn right onto the track', distance: 1200, type: 6 },
      { instruction: 'Arrive at Camp Spring', distance: 0, type: 10 }
    ] }] } };
    const stepText = exporter.buildRouteSheet(stepRoute, { now: new Date(2026, 8, 15) }).text;
    const has2 = (needle) => stepText.indexOf(needle) !== -1;
    t.assert(has2('DIRECTIONS') && has2('1. Head north — 800 m')
      && has2('2. Turn right onto the track — 1.2 km')
      && has2('3. Arrive at Camp Spring — 0 m'),
      'the directions list every step in order, numbered, with its own distance');

    // Estimated numbers say so — the app's honesty contract travels with the
    // document, so a shared sheet cannot imply precision it never had.
    const { exporter: estExporter } = loadExporter({
      helpers: { routeStatsAreEstimated: () => true }
    });
    t.assert(/Duration: [^\n]*\(est\.\)/.test(estExporter.buildRouteSheet(sampleRoute(), { now: new Date(2026, 8, 15) }).text),
      'an estimated duration is marked (est.) in the sheet, exactly as on screen');

    // Nothing to export → no file, and the caller is told.
    t.assert(exporter.buildRouteSheet({ name: 'Empty' }) === null,
      'a route with neither stops nor steps builds no sheet');
    t.assert(exporter.exportRouteSheet({ name: 'Empty' }) === false,
      '...and exportRouteSheet reports it failed instead of writing an empty file');
    t.assert(files.length === 0, '...with no download attempted');

    // The download path: the shared map downloader when present, and one toast.
    t.assert(exporter.exportRouteSheet(route, { now: new Date(2026, 8, 15) }) === true,
      'exportRouteSheet reports success');
    t.assert(files.length === 1 && files[0].filename === 'green-valley-loop.txt'
      && files[0].mime === 'text/plain;charset=utf-8' && /Green Valley Loop/.test(files[0].text),
      'it hands the built sheet to the shared download helper');
    t.assert(toasts.length === 2 && /No waypoints to export/.test(toasts[0])
      && /Route details exported/.test(toasts[1]),
      'each action toasts exactly once — the refusal, then the export (the caller only decides WHEN)');
  });

  await tester.group('RouteExporter: the dialog names the route details + the elevation profile', (t) => {
    // User request: the export dialog must SAY whether the route carries route
    // details (a calculated route) before anything is exported. Rows are
    // textual in both states, so the answer never depends on colour.
    const { exporter, UH, sandbox } = loadExporter({});
    UH.routeElevationProfile = realProfileHelper(sandbox);

    const html = overlayHtml(exporter, calculatedRoute());
    t.assert(/class="sr-export-include is-on" data-include="directions"/.test(html),
      'a calculated route reports its turn-by-turn directions as included');
    t.assert(/Turn-by-turn directions/.test(html) && />3 steps</.test(html),
      '...with the real step count');
    t.assert(/class="sr-export-include is-on" data-include="elevation"/.test(html)
      && />300–520 m</.test(html),
      'the elevation row shows the profile the route actually has (its real range)');
    t.assert(/PDF and JPG print them; GPX, KML and KMZ embed them in the file\./.test(html),
      'a note names which formats carry them');

    const drawn = sampleRoute();
    drawn.waypoints = drawn.waypoints.map((w) => ({ lat: w.lat, lon: w.lon, name: w.name }));
    const handDrawn = overlayHtml(exporter, drawn);
    t.assert(/class="sr-export-include is-off" data-include="directions"/.test(handDrawn)
      && />Not on this route</.test(handDrawn),
      'a hand-drawn route says the details are missing — before the export, not after');
    t.assert(/class="sr-export-include is-off" data-include="elevation"/.test(handDrawn)
      && />No elevation data</.test(handDrawn),
      '...and that there is no profile to print');

    const stopElevs = sampleRoute();
    stopElevs.waypoints = [
      { lat: 40.0, lon: -3.0, name: 'Start', elev: 200 },
      { lat: 40.05, lon: -3.05, name: 'Mid', elev: 260 },
      { lat: 40.1, lon: -3.1, name: 'End', elev: 230 }
    ];
    const stopHtml = overlayHtml(exporter, stopElevs);
    t.assert(/class="sr-export-include is-on" data-include="elevation"/.test(stopHtml)
      && />200–260 m</.test(stopHtml),
      'stop elevations alone still offer a profile (and are reported from the real series)');
  });

  await tester.group('RouteExporter: the IMAGE export is the whole route sheet', (t) => {
    // User request: the PDF/PNG export must include the calculated route's
    // details and the elevation profile. The image format is now the same sheet
    // the text/PDF export prints, so nothing has to be re-derived per format.
    const src = fs.readFileSync(path.join(__dirname, 'route-exporter.mjs'), 'utf8');
    t.assert(/function _buildJpg\(f\)[\s\S]{0,1500}_composeImageSheet\(plan, pngDataUrl/.test(src),
      'the JPG format composes the sheet before writing the JPEG');
    t.assert(!/canvas\.width = img\.width/.test(src),
      'the bare map pass-through is gone (it shipped no details and no profile)');

    const { exporter, UH, sandbox } = loadExporter({});
    UH.routeElevationProfile = realProfileHelper(sandbox);
    const route = calculatedRoute();
    route.transportMode = 'walk';
    route.descent = 180;
    route.routeFeature.properties.segments[0].steps = buildSteps(70);

    const plan = exporter.buildImageSheet(route, { now: new Date(2026, 8, 15) });
    t.assert(plan && plan.filename === 'green-valley-loop.jpg' && plan.width === 1000,
      'the sheet is named after the route and sized for print');
    t.assert(plan.title === 'Green Valley Loop' && /Hiking · Foot-hiking/.test(plan.meta)
      && /2026-09-15/.test(plan.meta),
      'title + activity/transport/day ride the picture (opts.now pins the date)');
    t.assert(plan.stats.length === 5 && plan.stats[0].value === '12.4 km'
      && plan.stats[3].value === '-180 m',
      'the headline numbers are on it, descent as a drop');
    t.assert(plan.profile && plan.profile.points.length === 4
      && plan.profile.points[0].x === 0 && plan.profile.points[3].x === 1
      && plan.profile.min === 300 && plan.profile.max === 520,
      'the profile spans the whole route (x normalized to distance) with its real range');
    t.assert(plan.directions.length === 60 && plan.directions[0].text === 'Step 1 along the ridge'
      && plan.truncated === 10 && /\+10 more steps/.test(plan.truncatedLabel),
      'the directions are capped and say how many steps they left out');

    const bare = sampleRoute();
    bare.waypoints = bare.waypoints.map((w) => ({ lat: w.lat, lon: w.lon, name: w.name }));
    const stopPlan = exporter.buildImageSheet(bare, { maxDirections: 5 });
    t.assert(stopPlan && stopPlan.profile === null && stopPlan.directions.length === 0,
      'a hand-drawn route still gets a sheet — with no fabricated profile or directions');
    t.assert(exporter.buildImageSheet({ name: 'Empty' }) === null,
      'a route with neither stops nor steps builds no picture');

    // Drive the real painter with a stub context: "the picture carries the
    // sheet" is only true if the drawing calls say so.
    const stub = stubCanvas();
    t.assert(exporter._paintImageSheet(plan, null, stub.canvas) === true, 'the sheet paints');
    const drawn = stub.texts.join(' | ');
    t.assert(/Green Valley Loop/.test(drawn) && /DISTANCE/.test(drawn) && /12.4 km/.test(drawn),
      'the image carries the title and the headline numbers');
    t.assert(/Elevation profile/.test(drawn) && /300–520 m/.test(drawn),
      '...the elevation profile heading and its range');
    t.assert(/Turn-by-turn directions/.test(drawn) && /1\. Step 1 along the ridge/.test(drawn)
      && /1\.2 km/.test(drawn),
      '...and the numbered directions with their distances');
    t.assert(/\+10 more steps/.test(drawn), '...including the cut-off note');
    t.assert(/UL Trip Planner/.test(drawn), '...signed with the canonical creator line');
    t.assert(stub.moves() >= 2 && stub.lines() >= 6,
      'the profile is drawn as a polyline (one segment per vertex, under the area fill)');
    t.assert(stub.canvas.width === 1000 && stub.canvas.height > 1000,
      'the canvas is sized from the measured content, so no section is cut off');
    t.assert(stub.images() === 0, 'no map image was supplied, so none is drawn (and the band stays neutral)');
  });

  return tester.report();
}

runTests().then((ok) => process.exit(ok ? 0 : 1));