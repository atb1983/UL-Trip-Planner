/**
 * js/route-importer.tests.js — unit tests for the shared guided route-file
 * importer (window.RouteImporter).
 *
 * Single source of truth for SavedRoutesPanel + MapPanel route imports:
 * pick file → read → parse (GpxParser/KmlParser) → PRE-IMPORT review summary
 * → confirm → progress → POST-IMPORT summary. The panels only supply
 * onConfirm/onView/onClose + a couple of resolved strings.
 *
 * Run: node js/route-importer.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadImporter(opts) {
  const src = fs.readFileSync(path.join(__dirname, 'route-importer.mjs'), 'utf8');
  opts = opts || {};
  const win = {
    RouteUiHelpers: opts.routeUiHelpers || null,
    GpxParser: opts.gpxParser || null,
    KmlParser: opts.kmlParser || null
  };
  const sb = {
    console: console,
    window: win,
    module: { exports: {} },
    document: opts.document || { createElement: function () { return {}; } },
    localStorage: opts.localStorage || undefined,
    FileReader: opts.FileReader,
    setTimeout: function (fn) { return 0; },
    clearTimeout: function () {}
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return { importer: win.RouteImporter, win: win };
}

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  const t = (cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } };
  t.equal = (actual, expected, msg) => {
    if (actual === expected) passed++;
    else { failed++; console.log('  ✗ ' + msg + ' — expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual)); }
  };
  fn(t);
}
function assert(t, cond, msg) { t(cond, msg); }

const SRC = fs.readFileSync(path.join(__dirname, 'route-importer.mjs'), 'utf8');

const GPX_TEXT = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test">
  <trk><trkseg>
    <trkpt lat="37.7749" lon="-122.4194"><ele>10</ele></trkpt>
    <trkpt lat="37.7800" lon="-122.4100"><ele>40</ele></trkpt>
    <trkpt lat="37.7900" lon="-122.4000"><ele>20</ele></trkpt>
  </trkseg></trk>
</gpx>`;

function gpxParserStub() {
  return {
    parse: function (text, opts) {
      const limit = (opts && opts.limit) || 500;
      return {
        waypoints: [
          { lat: 37.7749, lon: -122.4194, name: 'WP 1', type: 'waypt', elev: 10 },
          { lat: 37.78, lon: -122.41, name: 'WP 2', type: 'waypt', elev: 40 },
          { lat: 37.79, lon: -122.4, name: 'WP 3', type: 'waypt', elev: 20 }
        ],
        total: 3,
        truncatedTo: null
      };
    }
  };
}

function syncFileReader(loadFn) {
  return function () {
    this.result = '';
    this.readAsText = function (text) {
      this.result = text;
      if (loadFn) loadFn.call(this);
    };
    this.onprogress = null;
    this.onload = null;
    this.onerror = null;
  };
}

(async function () {
  await group('route-importer.mjs: module + window contract', (t) => {
    assert(t, /window\.RouteImporter\s*=/.test(SRC), 'attaches window.RouteImporter');
    assert(t, /function startWithFile\(file, opts, flow\)/.test(SRC) && /function start\(opts\)/.test(SRC)
      && /function pickFile\(opts\)/.test(SRC),
      'exposes start / startWithFile / pickFile');
    assert(t, /No import\/export statements|free of `import`\/`export`/.test(SRC) || !/^\s*import\s/m.test(SRC),
      'plain module script (no ESM import/export)');
    assert(t, /window\.RouteUiHelpers/.test(SRC), 'uses the RouteUiHelpers bridge (esc/t/toast/fmt)');
    assert(t, /window\.GpxParser\s*\.\s*parse/.test(SRC) && /window\.KmlParser\s*\.\s*parse/.test(SRC),
      'parses via the shared GpxParser/KmlParser bridges (never a local parser)');
    assert(t, !/new\s+DOMParser[\s\S]{0,120}?trkpt/.test(SRC),
      'no inline GPX trkpt DOMParser is duplicated inside the importer');
    assert(t, /input\.accept = opts\.accept \|\| '\.gpx,\.xml,\.kml,\.kmz'/.test(SRC),
      'single file picker accepts GPX + KML/KMZ together');
  });

  await group('route-importer.mjs: guided overlay stages (shared with both panels)', (t) => {
    assert(t, /stage === 'preview'/.test(SRC) && /stage === 'progress'/.test(SRC)
      && /stage === 'done'/.test(SRC) && /stage === 'error'/.test(SRC),
      'overlay has preview (review), progress bar, done summary + error stages');
    assert(t, /sr-import-progress-fill/.test(SRC) && /function _runProgress/.test(SRC),
      'import shows a progress bar while confirming');
    assert(t, /reader\.onprogress/.test(SRC) && /e\.loaded \/ e\.total/.test(SRC),
      'large-file read progress is driven by FileReader.onprogress byte ratio');
    assert(t, /f\.stage = 'progress';[\s\S]{0,300}?_renderOverlay\(f, f\._container\)/.test(SRC),
      'confirm paints the progress card (was invisible before)');
    assert(t, /function _capNoteHtml/.test(SRC) && /importCapped/.test(SRC),
      'cap notice rendered in the review/done summaries');
    assert(t, /totalWps/.test(SRC) && /truncatedTo/.test(SRC)
      && /f\.totalWps \? ' \/ ' \+ f\.totalWps/.test(SRC),
      'preview/done waypoints show true count behind the waypoint cap');
    assert(t, /\(\\\.km\[lz\]\)\$\/i\.test/.test(SRC),
      'dispatches .kml/.kmz to KmlParser by filename and everything else to GpxParser');
  });

  await group('route-importer.mjs: hidden-input cleanup is parentNode-guarded (both sites)', (t) => {
    assert(t, /function _removeHiddenInput\(input\) \{[\s\S]*?if \(input && input\.parentNode\)/.test(SRC),
      'shared _removeHiddenInput guards on parentNode');
    assert(t, /input\.addEventListener\('change', function \(\) \{[\s\S]*?_removeHiddenInput\(input\);/.test(SRC),
      'the change handler removes via the guarded helper (no duplicate-remove warning)');
    assert(t, (SRC.match(/_removeHiddenInput\(input\)/g) || []).length >= 2,
      'both cleanup sites (focus fallback + change) go through the guard');
  });

  await group('route-importer.mjs: activity picker (persisted routes only)', (t) => {
    assert(t, /function _activityOptions/.test(SRC)
      && /getItem\('plugin_activities'\) === 'false'/.test(SRC),
      'activity picker is gated on the Activities Customisation extension');
// The custom-activity half of this assertion used to name the legacy flat key
    // (customActivityName) — i.e. it pinned the reader to the STORE, which is how a
    // picker kept offering an activity the writer had already renamed (D20). It is
    // repinned to the owner, because the intent was always 'honours the saved custom
    // activity', and the store was never the point.
  assert(t, /activity_' \+ m\.toggle/.test(SRC) && /CustomActivity\.read/.test(SRC)
      && !/getItem\('customActivityName'\)/.test(SRC),
      'picker options honor activity_<Label> toggles + the saved custom activity (via the ONE owner)');
    assert(t, /function _activityPickerHtml/.test(SRC)
      && /data-import-activity/.test(SRC) && /role="radiogroup"/.test(SRC),
      'review card renders an activity pill radiogroup');
    assert(t, /_activityPickerHtml\(f\)/.test(SRC),
      'activity picker is wired into the pre-import review card');
    assert(t, /opts\.showActivity === false/.test(SRC),
      'panels that cannot persist an activity (MapPanel) can hide the picker');
  });

  await group('route-importer.mjs: done card respects per-panel options', (t) => {
    assert(t, /opts && opts\.doneSub/.test(SRC)
      && /opts && opts\.viewLabel/.test(SRC),
      'done sub + view label are resolved by the calling panel');
    assert(t, /id=\"sr-import-view\"/.test(SRC) && /id=\"sr-import-close\"/.test(SRC),
      'done card ships View + Close actions (wired to onView/onClose)');
  });

  await group('route-importer.mjs: startWithFile parses + summarizes a GPX file', (t) => {
    const gpx = gpxParserStub();
    const FileReader = syncFileReader(function () { if (this.onload) this.onload(); });
    const { importer } = loadImporter({
      routeUiHelpers: { haversineKm: (a, b, c, d) => 0.5, fmtRouteDist: (k) => k.toFixed(1) + ' km', fmtRouteElev: (m) => '+' + m + ' m', esc: (s) => String(s), t: (k, fb) => fb || k, toast: function () {} },
      gpxParser: gpx,
      FileReader: FileReader,
      localStorage: { getItem: function () { return null; } }
    });
    const flow = importer.startWithFile({ name: 'trail.gpx', size: 100 }, { maxWaypoints: 500, showActivity: false });
    t.equal(flow.stage, 'preview', 'ends on the PRE-IMPORT review stage after parsing');
    t.equal(flow.wps.length, 3, 'waypoints extracted from the GPX');
    t.equal(flow.name, 'trail', 'route name derived from the filename (extension stripped)');
    assert(t, typeof flow.km === 'number' && flow.km > 0, 'distance computed (haversine chain)');
    assert(t, typeof flow.durMin === 'number' && flow.durMin > 0, 'duration computed (walking pace)');
    t.equal(flow.ascent, 30, 'ascent summed from <ele> gains (40-10), ignoring descents (40→20)');
    // RT-1: descent is summed from the SAME elevation pairs — the downhill half
    // used to be discarded, so an imported route could never show a real
    // Descent (imports carry no routeFeature geometry to fall back to).
    t.equal(flow.descent, 20, 'RT-1: descent summed from <ele> drops (40→20)');
    t.equal(flow.activity, 'hiking', 'default activity is hiking');
    t.equal(flow.wps[0].type, 'origin', 'first waypoint marked origin');
    t.equal(flow.wps[flow.wps.length - 1].type, 'dest', 'last waypoint marked dest');
    assert(t, typeof flow.render === 'function' && typeof flow.close === 'function',
      'flow exposes render(container) + close() for panel re-mount/cleanup');
  });

  // F6 — stats must cover the WHOLE file, and both panels must share one cap.
  await group('route-importer.mjs: pre-cap stats + unified cap', (t) => {
    const total = 5000;
    const parser = {
      parse: function (text, opts) {
        const limit = (opts && opts.limit) || 500;
        const all = [];
        for (let i = 0; i < total; i++) all.push({ lat: 1 + i * 0.001, lon: 2 + i * 0.001, type: 'waypt' });
        return { waypoints: all.slice(0, limit), total: total, truncatedTo: limit < total ? limit : null };
      }
    };
    const FileReader = syncFileReader(function () { if (this.onload) this.onload(); });
    const { importer } = loadImporter({
      routeUiHelpers: { haversineKm: () => 1, fmtRouteDist: (k) => k.toFixed(1) + ' km', fmtRouteElev: (m) => '+' + m + ' m', esc: (s) => String(s), t: (k, fb) => fb || k, toast: function () {} },
      gpxParser: parser,
      FileReader: FileReader,
      localStorage: { getItem: function () { return null; } }
    });
    // No maxWaypoints passed → the shared default cap applies.
    const flow = importer.startWithFile({ name: 'big.gpx', size: 100 }, { showActivity: false });
    t.equal(importer.MAX_WAYPOINTS, 1000, 'RouteImporter exposes the one shared import cap');
    // A dense GPS trace is SIMPLIFIED before the cap (Ramer–Douglas–Peucker),
    // so a 5,000-point straight line imports as its two real corners instead of
    // losing its second half to the cap (user report: an 18 km Garmin GPX hit
    // "5200 points found — limited to the first 1000"). The points here are
    // collinear by construction, which is the extreme case of that defect.
    t.equal(importer.MAX_WAYPOINTS, 1000, 'RouteImporter exposes the one shared import cap');
    assert(t, flow.wps.length <= importer.MAX_WAYPOINTS,
      'the imported list fits the shared cap (got ' + flow.wps.length + ')');
    assert(t, flow.wps.length < total,
      'the dense trace was simplified, not imported point for point (got ' + flow.wps.length + ')');
    t.equal(flow.totalWps, total, 'totalWps reports the true pre-cap point count');
    t.equal(flow.truncatedTo, null, 'no truncation was needed — simplification kept the whole route');
    t.equal(flow.simplifiedFrom, total, 'simplifiedFrom records the raw point count the track came from');
    t.equal(flow.wps[0].lat, 1, 'the route still starts where the file starts');
    t.equal(flow.wps[flow.wps.length - 1].lat, 1 + (total - 1) * 0.001,
      'and still ends where the file ends — the cap no longer eats the finish');
    t.equal(flow.km, 4999, 'distance covers the WHOLE file, not the capped slice (F6)');
    t.equal(flow.ascent, 0, 'no elevation in the file → no fabricated ascent');
    // RT-1: null (not 0) so the saved route keeps an honest '—' instead of
    // claiming a flat profile it never measured.
    t.equal(flow.descent, null, 'RT-1: no elevation in the file → descent is null, not a fake 0');
  });

  // F8 — the duration must follow the chosen activity's pace, not a fixed
  // walking speed, and the transport profile must ride along for the save.
  await group('route-importer.mjs: duration follows the activity pace', (t) => {
    const gpx = gpxParserStub();
    const FileReader = syncFileReader(function () { if (this.onload) this.onload(); });
    const { importer } = loadImporter({
      routeUiHelpers: {
        haversineKm: () => 1, fmtRouteDist: (k) => String(k), fmtRouteElev: (m) => String(m),
        esc: (s) => String(s), t: (k, fb) => fb || k, toast: function () {},
        transportForActivity: (a) => (a === 'cycling' ? 'cycle' : 'walk'),
        baseKphForActivity: (a) => (a === 'cycling' ? 15 : 4.5)
      },
      gpxParser: gpx,
      FileReader: FileReader,
      localStorage: { getItem: function () { return null; } }
    });
    const flow = importer.startWithFile({ name: 'ride.gpx', size: 100 }, { showActivity: true });
    t.equal(flow.transportMode, 'walk', 'the default activity maps to the walk profile');
    t.equal(Math.round(flow.durMin), Math.round((2 / 4.5) * 60),
      'duration uses the activity pace (2 km @ 4.5 km/h)');
    assert(t, /flow\.transportMode = _transportForActivity\(flow\.activity\)/.test(SRC)
      && /flow\.durMin = _estimateDurMin\(km, flow\.activity\)/.test(SRC),
      'parse records the activity transport + pace-based duration');
    assert(t, /f\.activity = val;[\s\S]{0,200}?f\.transportMode = _transportForActivity\(val\);\s*f\.durMin = _estimateDurMin\(f\.km, val\);/.test(SRC),
      'picking another activity recomputes transport + duration (not just the pill)');
  });

  await group('route-importer.mjs: empty parse lands on the error stage', (t) => {
    const emptyParser = { parse: function () { return { waypoints: [], total: 0 }; } };
    const FileReader = syncFileReader(function () { if (this.onload) this.onload(); });
    const { importer } = loadImporter({
      routeUiHelpers: { t: (k, fb) => fb || k, esc: (s) => String(s), toast: function () {}, haversineKm: () => 0, fmtRouteDist: (k) => String(k), fmtRouteElev: (m) => String(m) },
      gpxParser: emptyParser,
      FileReader: FileReader,
      localStorage: undefined
    });
    const flow = importer.startWithFile({ name: 'empty.gpx', size: 10 }, { maxWaypoints: 500, showActivity: false });
    t.equal(flow.stage, 'error', 'no-waypoints file reports an error stage (not a silent success)');
    assert(t, typeof flow.error === 'string' && flow.error.length > 0, 'error message present');
  });

  await group('route-importer.mjs: start() opens a drag-and-drop pick stage with suggested formats', (t) => {
    // A container with enough stub DOM for _renderOverlay to append + read
    // elements (the pick stage needs querySelectorAll for chips + buttons).
    const stubEl = (html) => ({
      _html: html || '',
      set innerHTML(v) { this._html = v; },
      get innerHTML() { return this._html; },
      firstElementChild: { innerHTML: '' },
      addEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      classList: { add() {}, remove() {}, contains() { return false; } }
    });
    const container = {
      _children: [],
      appendChild(c) { this._children.push(c); return c; },
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
    const { importer } = loadImporter({
      routeUiHelpers: { t: (k, fb) => fb || k, esc: (s) => String(s), toast: function () {}, haversineKm: () => 0, fmtRouteDist: (k) => String(k), fmtRouteElev: (m) => String(m) }
    });
    const flow = importer.start({ container: container, maxWaypoints: 500 });
    t.equal(flow.stage, 'pick', 'start() lands on the pick stage (not the native picker)');
    // The shared source carries the pick markup + wiring and the suggested
    // format chips (GPX · KML/KMZ · Any).
    assert(t, /data-sr-import-stage="pick"/.test(SRC), 'pick stage markup present');
    assert(t, /data-pick-drop/.test(SRC) && /data-pick-accept/.test(SRC), 'drop zone + format chips present');
    assert(t, /drop\.addEventListener\('click'[\s\S]{0,80}?pickFile\(\{ accept/.test(SRC),
      'clicking the drop zone opens the native file picker (not just drag-and-drop)');
    assert(t, /\.gpx,\.xml/.test(SRC) && /\.kml,\.kmz/.test(SRC), 'suggested formats include GPX + KML/KMZ');
    assert(t, /id="sr-import-browse"/.test(SRC), 'pick stage has a Browse files button');
    assert(t, /startWithFile\(file, f\._opts, f\)/.test(SRC), 'pick path feeds a File into startWithFile');
    // SavedRoutes + MapPanel keep feeding files straight into startWithFile
    // (empty-state drop) AND start() now shows the pick overlay.
    assert(t, /function startWithFile\(file, opts, flow\)/.test(SRC), 'startWithFile unchanged for direct drops');
    // Regression (user report "selected a format but nothing happens"): a panel
    // re-render can re-mount the pick overlay into a FRESH node via
    // flow.render(newContainer), updating f._container. When the file then
    // lands, startWithFile must keep the LIVE container instead of clobbering
    // it with the stale opts.container (which rendered progress/preview into a
    // detached node → invisible).
    assert(t, /var container = f\._container \|\| null/.test(SRC)
      && /if \(!f\._container\) f\._container = opts\.container \|\| null/.test(SRC),
      'startWithFile keeps the LIVE f._container (scoped to file landing, not the stale capture-time node)');
  });

  // F4 — KMZ is a ZIP. The importer now reads what the app's own exporter
  // writes: build a real KMZ with RouteExporter, unzip it with the importer,
  // and parse the inner KML back into the same geometry + elevation.
  await (async () => {
    console.log('\nKMZ export → import round trip (F4)');
    const t = (cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } };

    const exporterSrc = fs.readFileSync(path.join(__dirname, 'route-exporter.mjs'), 'utf8');
    const exSb = {
      window: {
        RouteUiHelpers: {
          esc: (s) => String(s == null ? '' : s), t: (k, f) => f || k, toast: () => {},
          fmtRouteDist: (k) => String(k), fmtDuration: (s) => String(s),
          fmtRouteElev: (m) => String(m), ACTIVITY_LABELS: {}
        },
        mapLeaflet: null
      },
      module: { exports: {} },
      console: console,
      TextEncoder: typeof TextEncoder !== 'undefined' ? TextEncoder : undefined,
      document: { createElement: () => ({}) }
    };
    vm.createContext(exSb);
    vm.runInContext(exporterSrc, exSb);
    const exporter = exSb.window.RouteExporter;

    const kmlSb = { module: { exports: {} }, console: console };
    vm.createContext(kmlSb);
    vm.runInContext(fs.readFileSync(path.join(__dirname, 'kml.mjs'), 'utf8'), kmlSb);
    const KmlParser = kmlSb.module.exports;

    const { importer } = loadImporter({ kmlParser: KmlParser });
    t(!!importer && typeof importer.unzipKmz === 'function', 'RouteImporter exposes unzipKmz');

    const route = {
      name: 'Sierra Loop',
      waypoints: [
        { lat: 37.0, lon: -3.0, name: 'Start' },
        { lat: 37.1, lon: -3.1, name: 'End' }
      ],
      routeFeature: { geometry: { coordinates: [
        [-3.0, 37.0, 900], [-3.05, 37.05, 1200], [-3.1, 37.1, 1500]
      ] } }
    };
    const bytes = exporter.buildKmzBytes(route);
    // NB: `bytes` comes from another vm realm, so `instanceof Uint8Array`
    // would be false even for a real typed array — check shape + signature.
    t(!!bytes && bytes.length > 0 && Object.prototype.toString.call(bytes) === '[object Uint8Array]',
      'a real KMZ archive is produced');
    t(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4,
      'KMZ starts with a ZIP local file header (PK\u0003\u0004)');

    const kml = await importer.unzipKmz(bytes);
    t(typeof kml === 'string' && kml.indexOf('<kml') !== -1, 'unzipKmz returns the inner KML');
    const parsed = KmlParser.parse(kml);
    t(parsed.waypoints.length === 3, 'KMZ round trip preserves the geometry vertex count');
    t(parsed.waypoints[1].elev === 1200 && parsed.waypoints[2].elev === 1500,
      'KMZ round trip preserves elevation');
    t(parsed.waypoints[0].lat === 37.0 && parsed.waypoints[0].lon === -3.0,
      'KMZ round trip preserves coordinates');

    const bad = await importer.unzipKmz(new Uint8Array([1, 2, 3, 4, 5]));
    t(bad === null, 'a non-ZIP buffer resolves null (clean error, never a throw)');
  })();

  const ok = failed === 0;
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(ok ? 0 : 1);
})().catch((err) => { console.error('Test runner crashed:', err); process.exit(2); });
