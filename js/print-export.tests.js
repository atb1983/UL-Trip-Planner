/**
 * js/print-export.tests.js — unit tests for the client-side printable report
 * module (PR-TF.16).
 *
 * Covers:
 *   1. buildReportHtml — live mission-result shape.
 *   2. buildReportHtml — archived history-log shape (journal + missionParams).
 *   3. Escaping — user-controlled strings are HTML-escaped at every boundary.
 *   4. Gear normalization — array vs collection map.
 *   5. Units integration — honours window.Units formatting when present.
 *   6. Window exposure contract (GAS include-pipeline safe).
 *   7. openTripReport smoke (window.open stub + print() call).
 *
 * Loading mirrors the other js/*.mjs tests: the module is a plain IIFE that
 * attaches window.PrintExport, so it loads through a vm sandbox.
 *
 * Run: node js/print-export.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadPrintExport(overrides) {
  overrides = overrides || {};
  const src = fs.readFileSync(path.join(__dirname, 'print-export.mjs'), 'utf8');
  const win = { PrintExport: undefined, Units: overrides.units };
  const sb = {
    console: console,
    window: win,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: overrides.document || { dispatchEvent() {} },
    module: { exports: {} },
  };
  if (overrides.open) win.open = overrides.open;
  if (overrides.alert) win.alert = overrides.alert;
  if (overrides.globalT) win.globalT = overrides.globalT;
  /* The shared proximity seam (`js/route-ui-helpers.mjs`). A test of the
     "points of interest" section stands it up with a stub that answers the same
     shape, so the report's own inclusion path is exercised. */
  if (overrides.routeHelpers) win.RouteUiHelpers = overrides.routeHelpers;
  /* The map's own bridge (`window.GearLoadMap`, attached by the widget module).
     `loadMap: true` resolves a payload through it, so a test of that path needs
     to stand the bridge up the way the widget does. */
  if (overrides.gearLoadMap) win.GearLoadMap = overrides.gearLoadMap;
  /* The care rules (`js/gear-care.mjs` publishes window.GearCare). A test of the
     care PAGE stands that bridge up with a stub plan; the rules themselves are
     covered by `js/gear-care.tests.js`. */
  if (overrides.gearCare) win.GearCare = overrides.gearCare;
  /* The trip log's own builder (`window.atTimelineSummaryRows`, attached by the
     Active Trip) — the Pitch page's night list and the printed glyphs both come
     through it, so a test stands it up instead of inventing rows here. */
  if (overrides.atTimelineSummaryRows) win.atTimelineSummaryRows = overrides.atTimelineSummaryRows;
  if (overrides.pluginEnabled) win.atIsPluginEnabled = overrides.pluginEnabled;
  /* The elevation extractor (`js/elevation-profile.mjs`), the shared step-list
     renderer (`js/route-ui-helpers.mjs`) and the two sky modules: the route and
     sky pages read them exactly as the widgets do. */
  if (overrides.elevationProfile) win.ElevationProfile = overrides.elevationProfile;
  if (overrides.lunarUtils) win.LunarUtils = overrides.lunarUtils;
  if (overrides.tripTimeAdvisor) win.TripTimeAdvisor = overrides.tripTimeAdvisor;
  if (overrides.mapLeaflet) win.mapLeaflet = overrides.mapLeaflet;
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.PrintExport;
}

// A workable window.open stub that returns a fake print window.
function makeOpenStub() {
  const fakeWin = {
    document: {
      open() {}, close() {},
      write() {}, readyState: 'complete',
    },
    setInterval: (fn) => { fakeWin.cb = fn; return 1; },
    clearInterval() {},
    focus() {},
    print: () => { fakeWin.printed = true; },
    printed: false,
    cb: null,
  };
  const open = () => fakeWin;
  return { open, fakeWin };
}

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } });
}
function assert(t, cond, msg) { t(cond, msg); }

const UnitsMetric = { formatDistance: (v, o) => (o && o.inKm ? Number(v).toFixed(1) + ' km' : (Number(v) / 1000).toFixed(1) + ' km'), formatElevation: (v) => Math.round(v) + ' m' };
const PE = loadPrintExport({ units: UnitsMetric });
const PE_NoUnits = loadPrintExport();

const liveMission = {
  origin: 'Yosemite Valley', destination: 'Tuolumne Meadows', activity: 'Backpacking',
  crew: 'solo', intensity: 'high', durationDays: 3, startDate: '2026-08-10T06:00',
  score: 86, distance: 32, ascent: 1800,
  totalList: [
    { name: 'Tent', category: 'sleep', weight: 1.2 },
    { name: 'Stove', category: 'cook', weight: 0.25, isConsumable: true },
    { name: 'Puffy Jacket', category: 'clothing', weight: 0.4, isWorn: true },
  ],
  weather: { location: 'Yosemite', current: { condition: 'Partly cloudy', temp: 18, lo: 6, wind: 12, rain: 15 } },
};

const archivedLog = {
  title: 'High Sierra Loop',
  journal: { title: 'High Sierra Loop', overallReflection: 'A perfect three-day loop.', trip: 'epic', comfort: 'good', gearRating: 9, terrainRating: 7, navigationRating: 8 },
  missionParams: {
    activity: 'Backpacking', origin: 'Yosemite', destination: 'Tuolumne', crew: 'duo',
    durationDays: 3, distance: 32, ascent: 1800, weight: 8.4, locationLabel: 'Sierra',
    weather: { location: 'Sierra', current: { condition: 'Sunny', temp: 22, wind: 5 } },
  },
};

// ── Points of interest near the route (shared proximity rule) ─────
const routeSeam = {
  POINT_TYPES: [{ key: 'water', icon: '💧', labelKey: 'panel.map.pointTypeWater' }],
  routePoisNearby: function (waypoints) {
    const list = [
      { id: 'n1', name: 'Spring by start', lat: 41.1005, lon: -4.1, pointType: 'water' },
      { id: 'n2', name: 'Far spring', lat: 40.1, lon: -3.1, pointType: 'water' },
    ];
    const out = [];
    list.forEach((poi) => {
      for (let i = 0; i < (waypoints || []).length; i++) {
        const dLat = (poi.lat - waypoints[i].lat) * 111;
        const dLon = (poi.lon - waypoints[i].lon) * 111 * Math.cos(waypoints[i].lat * Math.PI / 180);
        if (Math.sqrt(dLat * dLat + dLon * dLon) <= 0.3) {
          out.push({ poi, routeKm: Math.sqrt(dLat * dLat + dLon * dLon) });
          return;
        }
      }
    });
    return out;
  },
};
const PE_Route = loadPrintExport({ units: UnitsMetric, routeHelpers: routeSeam });
const poiMission = Object.assign({}, liveMission, {
  waypoints: [{ lat: 41.1, lon: -4.1, name: 'Start' }, { lat: 41.5, lon: -4.5, name: 'End' }],
});

group('buildReportHtml: points of interest come from the SHARED proximity rule', (t) => {
  // The route is the ROUTE plugin's page now (user request 2026-12-02: each
  // plugin prints its own page, and the trip composes them), so the points of
  // interest are read from that page rather than from the summary.
  const routePage = PE_Route.pluginPagePayloads(poiMission).filter((p) => p.id === 'route')[0];
  const html = routePage ? routePage.html : '';
  assert(t, /Points of interest/.test(html), 'the route page carries a Points of interest section');
  assert(t, html.indexOf('Spring by start') > -1, '...listing the place the shared rule counts as near');
  assert(t, html.indexOf('Far spring') === -1, '...and NOT a place it counts as far (no more)');
  assert(t, /1 near the route/.test(html), '...with the rule\u2019s own count beside the heading');
  const row = (/Spring by start[\s\S]{0,240}/.exec(html) || [''])[0];
  assert(t, /\d+ m from the route/.test(row),
    '...stating how far that place is from the route (the rule\u2019s own routeKm; got ' + row + ')');
  const noSeamPage = PE.pluginPagePayloads(poiMission).filter((p) => p.id === 'route')[0];
  assert(t, !noSeamPage || noSeamPage.html.indexOf('Points of interest') === -1,
    'without the shared seam the section is omitted rather than guessed');
  assert(t, PE.buildReportHtml(poiMission).indexOf('Points of interest') === -1,
    'and the summary does not print a second copy of it');
});

// ── Live mission result ───────────────────────────────────────────
group('buildReportHtml: live mission result', (t) => {
  const html = PE.buildReportHtml(liveMission);
  assert(t, html.indexOf('>Yosemite Valley') > -1 && html.indexOf('Yosemite Valley') > -1, 'renders origin → destination (Yosemite Valley)');
  assert(t, /Backpacking/i.test(html), 'renders activity');
  assert(t, /86/.test(html), 'renders trip score');
  assert(t, /32\.0 km/.test(html), 'renders distance via Units (km)');
  assert(t, /\+1,800 m|1800 m|1,800 m/.test(html), 'renders elevation gain');
  assert(t, html.indexOf('Tent') > -1 && html.indexOf('Stove') > -1 && html.indexOf('Puffy Jacket') > -1, 'renders gear checklist items');
  assert(t, /3 items/.test(html), 'shows gear count');
  assert(t, /Partly cloudy/.test(html), 'renders weather condition');
  assert(t, /18°C/.test(html), 'renders temperature');
  assert(t, /worn/.test(html), 'marks worn item');
  assert(t, /cons/.test(html), 'marks consumable item');
  assert(t, html.indexOf('<html') > -1 && html.indexOf('<!DOCTYPE html>') > -1, 'returns a full HTML document');
});

// ── Centralized trip log (Trip Summary / Active Trip timeline) ────
group('buildReportHtml: structured timeline rows print with date and clock', (t) => {
  const mission = Object.assign({}, liveMission, {
    timeline: [
      { at: Date.parse('2026-08-10T07:30:00Z'), label: 'Trip started' },
      { at: Date.parse('2026-08-10T09:15:00Z'), label: 'Checked in · Cathedral Lakes' }
    ]
  });
  const html = PE.buildReportHtml(mission);
  assert(t, html.indexOf('Timeline') > -1, 'the Timeline section renders');
  assert(t, html.indexOf('Checked in · Cathedral Lakes') > -1, 'the log label prints');
  assert(t, /class="tl-when"/.test(html) && /class="tl-what"/.test(html),
    'each row states its own time and label');
});

// ── Archived history-log shape ────────────────────────────────────
group('buildReportHtml: archived history-log shape', (t) => {
  const html = PE.buildReportHtml(archivedLog);
  assert(t, html.indexOf('High Sierra Loop') > -1, 'renders journal title');
  assert(t, /A perfect three-day loop/.test(html), 'renders journal reflection');
  assert(t, /Reflection/.test(html), 'has Reflection section');
  assert(t, /epic/.test(html), 'renders vibe rating');
});

// ── Export-data honesty (user report batch) ───────────────────────
// 1. Missing temp must NOT render "undefined°C" (the old always-true guard).
// 2. Legacy '2 days' duration strings must not double-pluralize and missing
//    durations must not fabricate a card.
// 3. The journal VIBE must never masquerade as the trip activity.
// 4. Auto-generated designer names (tripNameAuto) are skipped in the title.
// 5. Advisories (hazards) render in the report.
group('export honesty: undefined°C, duration, activity, auto-name, hazards', (t) => {
  // (a) No temperature value → no Temperature row at all (no undefined°C).
  const noTemp = { origin: 'A', destination: 'B', weather: { location: 'A', current: { condition: 'Clouds', wind: 9, rain: 0 } } };
  const h1 = PE.buildReportHtml(noTemp);
  assert(t, h1.indexOf('undefined') === -1, 'no "undefined" leaks into the report');
  assert(t, /Temperature/.test(h1) === false, 'no Temperature row when temp is missing');
  assert(t, /Clouds/.test(h1), 'condition row still renders');
  assert(t, /9 km\/h/.test(h1), 'wind row renders when present');

  // (b) Legacy '2 days' duration string → single pluralization, not "2 days days".
  const strDur = { origin: 'A', activity: 'Hike', missionParams: { duration: '2 days' } };
  const h2 = PE.buildReportHtml(strDur);
  assert(t, h2.indexOf('2 days days') === -1, 'legacy duration string is not double-pluralized');
  assert(t, /2 days/.test(h2), 'normalized duration renders as "2 days"');

  // (c) No duration at all → no fabricated Duration card.
  const noDur = { origin: 'A', activity: 'Hike' };
  const h3 = PE.buildReportHtml(noDur);
  assert(t, /2 days|3 days|Duration/.test(h3) === false, 'no fabricated Duration card when duration is unset');

  // (d) Journal vibe is NOT the activity.
  const vibeMission = { journal: { trip: 'epic' } };
  const h4 = PE.buildReportHtml(vibeMission);
  assert(t, h4.indexOf('epic') === -1 || /Vibe/.test(h4), 'journal vibe never replaces the activity label');

  // (e) Auto-generated designer name is skipped in the title.
  const autoName = { tripNameAuto: true, title: 'Leisurely Walk Weekend', origin: 'Lisbon', destination: '—' };
  const h5 = PE.buildReportHtml(autoName);
  assert(t, h5.indexOf('Leisurely Walk Weekend') === -1, 'auto-generated placeholder name is not used as the title');
  assert(t, h5.indexOf('Lisbon') > -1, 'title falls back to the place / origin');

  // (f) Advisories (hazards) render in the report.
  const withHazards = {
    origin: 'A', destination: 'B', activity: 'Hike',
    advisories: [{ title: 'Gale-force winds', severity: 'high', sub: 'Expected on the ridge.' }],
  };
  // Advisories belong to the SCORE plugin's page (they are the conditions' own
  // verdicts), while the summary states the numbers.

  const scorePage = PE.pluginPagePayloads(withHazards).filter((p) => p.id === 'score')[0];
  const h6 = scorePage ? scorePage.html : '';
  assert(t, h6.indexOf('Gale-force winds') > -1, 'hazard advisory renders');
  assert(t, /Expected on the ridge/.test(h6), 'hazard sub-copy renders');
  assert(t, PE.buildReportHtml(withHazards).indexOf('Gale-force winds') === -1,
    'and the summary does not repeat the advisory');
});

// ── Escaping (XSS guard) ──────────────────────────────────────────
group('escaping: user-controlled strings are escaped', (t) => {
  const evil = {
    origin: '<script>alert(1)</script>', destination: '"><img src=x onerror=alert(2)>',
    activity: '<b>Hike</b>', crew: 'solo',
    totalList: [{ name: '<img src=x onerror=alert(3)>', category: 'a&b', weight: 0 }],
  };
  const html = PE.buildReportHtml(evil);
  assert(t, html.indexOf('<script>alert(1)</script>') === -1, 'origin script tag escaped');
  assert(t, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/.test(html), 'origin script injected escaped');
  assert(t, html.indexOf('<b>Hike</b>') === -1, 'activity tag escaped');
  assert(t, html.indexOf('a&b') === -1, 'category ampersand escaped');
  assert(t, /&amp;b/.test(html), 'category ampersand encoded');
  assert(t, html.indexOf('<img src=x onerror=') === -1, 'gear name event handler escaped');
});

// ── Gear normalization (collection-map shape) ─────────────────────
group('gear normalization: collection map', (t) => {
  const mission = { totalList: null, briefing: { totalList: { Tent: { weight: 1.5 }, Stove: {} } } };
  const html = PE.buildReportHtml(mission);
  assert(t, html.indexOf('Tent') > -1 && html.indexOf('Stove') > -1, 'flattens collection map into gear list');
});

// ── No Units available (fallback) ─────────────────────────────────
group('fallback formatting without window.Units', (t) => {
  const html = PE_NoUnits.buildReportHtml(liveMission);
  assert(t, /32\.0 km/.test(html), 'falls back to km formatting');
  assert(t, /1800 m/.test(html), 'falls back to metre elevation');
});

// ── openTripReport smoke ──────────────────────────────────────────
group('openTripReport opens print window + calls print', (t) => {
  const { open, fakeWin } = makeOpenStub();
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  const ok = PEW.openTripReport(liveMission);
  assert(t, ok === true, 'returns true when print window opens');
  if (fakeWin.cb) { fakeWin.cb(); fakeWin.cb(); } // ready-state beats (settle beat then fire)
  assert(t, fakeWin.printed === true, 'calls print() on the opened window');
});

group('openTripReport handles popup block', (t) => {
  const open = () => null; // blocked
  let sawAlert = false;
  const PEW = loadPrintExport({ units: UnitsMetric, open, alert: () => { sawAlert = true; } });
  const ok = PEW.openTripReport(liveMission);
  assert(t, ok === false, 'returns false when popup blocked (no iframe fallback available)');
  assert(t, sawAlert === true, 'alerts on popup block when neither window nor iframe works');
});

group('openTripReport falls back to a hidden same-tab iframe when popups are blocked', (t) => {
  // User report: exporting with a pop-up blocker silently failed. When
  // window.open is denied, the report renders into a hidden in-page iframe
  // and still opens the print dialog — the export works without new windows.
  const open = () => null; // blocked
  let appended = null;
  const fakeIframeWin = {
    document: {
      open() {}, close() {},
      write() {}, readyState: 'complete',
    },
    setInterval: (fn) => { fakeIframeWin.cb = fn; return 1; },
    clearInterval() {},
    focus() {},
    print: () => { fakeIframeWin.printed = true; },
    printed: false,
    cb: null,
  };
  const iframe = {
    style: {},
    setAttribute() {},
    title: '',
    get contentWindow() { return fakeIframeWin; },
  };
  const doc = {
    body: { appendChild(el) { appended = el; } },
    createElement: () => iframe,
    appendChild(el) { appended = el; },
  };
  const PEW = loadPrintExport({ units: UnitsMetric, open, document: doc });
  const ok = PEW.openTripReport(liveMission);
  assert(t, ok === true, 'returns true when the iframe fallback mounts');
  assert(t, appended === iframe, 'hidden iframe appended to the document body');
  if (fakeIframeWin.cb) { fakeIframeWin.cb(); fakeIframeWin.cb(); } // ready-state beats
  assert(t, fakeIframeWin.printed === true, 'calls print() inside the iframe');
});

group('buildReportHtml: trip header extras render (desc/photo/tags/pitch)', (t) => {
  // User request (summary audit): the trip report PDF must carry everything
  // the user entered — description, cover photo, tags, pitch & camp comfort
  // — mirroring the journal report, not just the stats hero.
  const mission = Object.assign({}, liveMission, {
    desc: 'A three-day high route with exposed ridges.',
    photoUrl: 'https://images.unsplash.com/photo-abc?w=700',
    tags: ['alpine', 'loop'],
    pitch: { score: 88, depart: '2026-08-10T17:30', camp: '2026-08-11T06:00', wind: 6, rain: 10, temp: 25 },
  });
  const html = PE.buildReportHtml(mission);
  assert(t, html.indexOf('A three-day high route with exposed ridges.') > -1, 'trip description renders');
  assert(t, /<img class="report-photo" src="https:\/\/images\.unsplash\.com\/photo-abc\?w=700"/.test(html), 'cover photo renders as an img with the URL');
  assert(t, /View cover photo/.test(html) && /https:\/\/images\.unsplash\.com\/photo-abc\?w=700/.test(html), 'cover photo link renders');
  assert(t, /#alpine/.test(html) && /#loop/.test(html), 'trip tags render');
  assert(t, /Pitch &amp; Camp Comfort/.test(html), 'pitch & camp section renders');
  assert(t, /88\/100/.test(html), 'pitch score renders');
  assert(t, /Best depart/.test(html) && /Best camp/.test(html), 'best depart + best camp rows render');
  assert(t, /25\u00B0C/.test(html), 'pitch temp renders with the degree sign');
});

group('buildReportHtml: unsafe cover-photo URLs are dropped (no img injection)', (t) => {
  const mk = (photoUrl) => PE.buildReportHtml(Object.assign({}, liveMission, { photoUrl }));
  assert(t, mk('javascript:alert(1)').indexOf('<img class="report-photo"') === -1, 'javascript: URL never becomes an img');
  assert(t, mk('data:text/html,<script>alert(1)</script>').indexOf('<img class="report-photo"') === -1, 'data: URL never becomes an img');
  assert(t, mk('//evil.example/x.png').indexOf('<img class="report-photo"') === -1, 'protocol-less URL never becomes an img');
  assert(t, /<img class="report-photo" src="https:\/\/ok\.example\/x\.png"/.test(mk('https://ok.example/x.png')), 'http(s) URL renders');
});

// ── Raster map section (PR-TF.16 follow-up) ───────────────────────
group('buildReportHtml: embeds a raster map image when provided', (t) => {
  const html = PE.buildReportHtml(liveMission, 'data:image/png;base64,QUFBQQ==');
  assert(t, /Route Area Map|Route Map/.test(html), 'renders a map section heading');
  assert(t, html.indexOf('data:image/png;base64,QUFBQQ==') > -1, 'embeds the raster data-URL image');
  assert(t, /<img src="data:image\/png;base64,/.test(html), 'map is embedded as a data-URL <img>');
  // No image / non-data URL → no map section, no blind embedding.
  const noMap = PE.buildReportHtml(liveMission, null);
  assert(t, noMap.indexOf('data:image') === -1 && noMap.indexOf('Route Area Map') === -1,
    'omits the map section when no image is available');
  const bad = PE.buildReportHtml(liveMission, 'https://evil.example/x.png');
  assert(t, bad.indexOf('data:image') === -1, 'rejects non-data URLs (no unfiltered embed)');
});

// ── Full-journal print report (shared Export journal → PDF) ───────
group('buildJournalHtml: renders every day + escapes user content', (t) => {
  const payload = {
    tripName: '<script>x</script>',
    days: [
      {
        title: 'Day 1',
        rows: [['Mood', '<b>Great</b>'], ['Rating', '4.5 / 5'], ['Empty', '']],
        notes: 'Rocky <img src=x>',
        moments: [{ icon: '📍', text: 'Summit', time: '07:30' }],
        tags: ['rock', 'sun'],
      },
      { title: 'Day 2', rows: [], notes: '', moments: [], tags: [] }, // no content → skipped
    ],
  };
  const html = PE.buildJournalHtml(payload);
  assert(t, html.indexOf('<script>x</script>') === -1, 'trip name escaped');
  assert(t, /&lt;b&gt;Great&lt;\/b&gt;/.test(html), 'row value escaped');
  assert(t, /Rocky &lt;img src=x&gt;/.test(html), 'notes escaped');
  assert(t, html.indexOf('Day 1') > -1, 'renders the day header');
  assert(t, html.indexOf('Day 2') === -1, 'skips a day with no content');
  assert(t, /#rock/.test(html) && /#sun/.test(html), 'renders day tags');
  assert(t, /Summit/.test(html) && /07:30/.test(html), 'renders moments with time');
  assert(t, /4\.5 \/ 5/.test(html), 'renders rating row');
  assert(t, html.indexOf('>Empty</td><td class="val"></td>') === -1
    || html.indexOf("'Empty'") === -1, 'empty row values are filtered');
});

// User request (2026-09): every day in the journal PDF gets its OWN full
// write-in page — the printed log is the place for what was never typed — and
// the page repeats the day's label + date pill so a stack can be split by day.
group('buildJournalHtml: one ruled write-in page per day', (t) => {
  const payload = {
    tripName: 'Sierra Loop',
    days: [
      { title: 'Day 1', meta: 'Sat 19', rows: [['Distance', '12,4 km']], notes: 'Windy' },
      { title: 'Day 2', meta: 'Sun 20', rows: [['Distance', '9,0 km']], notes: 'Rain' },
    ],
  };
  const html = PE.buildJournalHtml(payload);
  const pages = (html.match(/class="section writein-page"/g) || []).length;
  assert(t, pages === 2, 'one write-in page per day block (got ' + pages + ')');
  assert(t, (html.match(/class="writein-line"/g) || []).length === 36, 'each page is ruled (18 lines)');
  assert(t, /<h2>Day 1<\/h2>[\s\S]{0,120}Sat 19[\s\S]{0,400}writein-line/.test(html),
    'the write-in page carries the same day label + date pill as its card');
  assert(t, /page-break-before: always[^}]*\}[\.\s\S]*writein-page/.test(html),
    'the page is forced onto its own sheet');
  assert(t, html.indexOf('More about this day') > -1, 'renders the hint line');

  // A day with nothing logged is skipped entirely — no blank page for a day
  // that produced no journal block (an empty export stays empty).
  const skipped = PE.buildJournalHtml({ tripName: 'X', days: [{ title: 'Day 3', rows: [] }] });
  assert(t, skipped.indexOf('class="section writein-page"') === -1,
    'no write-in page without a day block (the CSS rule is always in the sheet)');
});

// ── Per-plugin PDF pages + composed trip pack (user request 2026-09) ────
group('buildGearPageHtml: standalone gear-pack page', (t) => {
  // Weights are GRAMS, as the app stores them everywhere (a closet `weight`,
  // `GearKit.estimatedWeight`, `GearPackCore`'s 'kg' → ×1000 parse). The
  // fixture used to pass kilograms, which is how the page shipped printing a
  // 900 g bag as "900.00 kg": the renderer concatenated the raw number with a
  // ' kg' suffix.
  const gear = [
    { name: 'Tent', category: 'sleep', weight: 1200 },
    { name: 'Stove', category: 'cook', weight: 250, isConsumable: true },
    { name: 'Puffy Jacket', category: 'clothing', weight: 400, isWorn: true },
  ];
  const html = PE.buildGearPageHtml(gear);
  assert(t, html.indexOf('Gear Pack') > -1, 'renders the gear-pack title');
  assert(t, /1\.85 kg/.test(html), 'renders total pack weight (grams → kg)');
  assert(t, /0\.40 kg/.test(html), 'renders worn weight (grams → kg)');
  // `_fmtGearWeight` already carries the unit: a leftover ' kg' suffix printed
  // "0.40 kg kg", and `/0\.40 kg/` matches that happily.
  assert(t, html.indexOf('kg kg') === -1, 'the unit is never doubled');
  assert(t, /0\.25 kg/.test(html) && !/250\.00 kg/.test(html) && !/1850\.00 kg/.test(html),
    'a gram figure is never printed as kilograms');
  assert(t, /">3<\/span>/.test(html) && /Items/.test(html), 'renders item count');
  assert(t, /<td class="gear-cell">Tent/.test(html) && /<td class="gear-cell">Stove/.test(html),
    'renders item rows');
  assert(t, /<span class="gear-tag worn">worn<\/span>/.test(html), 'marks worn item');
  assert(t, /<span class="gear-tag cons">cons<\/span>/.test(html), 'marks consumable item');
  assert(t, html.indexOf('<img src="javascript:') === -1, 'no unsafe srcs');
});

group('buildDeadWeightPageHtml: the Dead Weight tab exports its own list', (t) => {
  const rows = [
    { name: 'Puffy <Jacket>', category: 'Clothing', weight: 450 },
    { name: 'Quilt', category: 'Sleep', weight: 540 },
  ];
  const html = PE.buildDeadWeightPageHtml({
    rows,
    deadG: 990,
    count: 2,
    packTotalG: 2000,
    pct: 50,
  });
  assert(t, html.indexOf('Dead Weight List') > -1, 'renders the dead-weight title');
  assert(t, html.indexOf('Puffy &lt;Jacket&gt;') > -1 && html.indexOf('Puffy <Jacket>') === -1,
    'escapes user-controlled item names');
  assert(t, /<span class="gear-tag dead">[^<]*not used<\/span>/.test(html),
    'every exported row states that it was not used');
  assert(t, html.indexOf('0.99 kg') > -1, 'renders the dead weight total in kg');
  assert(t, html.indexOf('glm-plate') === -1 && html.indexOf('Pack Load Map') === -1,
    'the Dead Weight export is a list, not the Pack Load Map');

  let written = '';
  const { open, fakeWin } = makeOpenStub();
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  assert(t, PEW.openDeadWeightPdf({ rows }) === true, 'opens a print window for a non-empty list');
  assert(t, written.indexOf('Dead Weight List') > -1, 'the opened document is the dead-weight list');
  assert(t, PEW.openDeadWeightPdf({ rows: [] }) === false,
    'an empty list is not an export (the footer disables the control instead)');
});

group('buildTripSummaryPageHtml: the Summary tab exports its own report', (t) => {
  const rows = [
    { name: 'Down Parka', category: 'Clothing', weight: 450, isWorn: false },
    { name: 'Quilt', category: 'Sleep', weight: 540, isWorn: false },
    { name: 'Trail Shoes', category: 'Footwear', weight: 600, isWorn: true },
  ];
  const html = PE.buildTripSummaryPageHtml({
    tripName: 'Sierra <Loop>',
    rows,
    deadNames: ['Quilt'],
    progress: { packed: 19, total: 19, pct: 100 },
  });
  assert(t, html.indexOf('Sierra &lt;Loop&gt;') > -1 && html.indexOf('Sierra <Loop>') === -1,
    'escapes the trip name');
  assert(t, html.indexOf('19 of 19 Packed (100%)') > -1, 'states the same progress as the footer');
  assert(t, /<span class="gear-tag worn">worn<\/span>/.test(html), 'keeps the worn tag');
  assert(t, /<span class="gear-tag dead">[^<]*not used<\/span>/.test(html), 'keeps the dead-weight verdict');
  assert(t, html.indexOf('glm-plate') === -1 && html.indexOf('Pack Load Map') === -1,
    'the Summary export is not the Pack Load Map');

  let written = '';
  const { open, fakeWin } = makeOpenStub();
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  assert(t, PEW.openTripSummaryPdf({ rows }) === true, 'opens a print window for a non-empty summary');
  assert(t, written.indexOf('Trip Summary') > -1, 'the opened document is the trip summary');
  assert(t, PEW.openTripSummaryPdf({ rows: [] }) === false,
    'an empty summary is not an export (the footer disables the control instead)');
});

group('buildPitchPageHtml: standalone pitch-guide page', (t) => {
  const pitch = { score: 88, depart: '2026-08-10T17:30', camp: '2026-08-11T06:00', wind: 6, rain: 10, temp: 25 };
  const html = PE.buildPitchPageHtml(pitch);
  assert(t, html.indexOf('Pitch &amp; Camp Comfort') > -1, 'renders the pitch title');
  assert(t, /88 \/ 100/.test(html), 'renders pitch score');
  assert(t, /Best depart/.test(html) && /Best camp/.test(html), 'renders depart + camp rows');
  assert(t, /25\u00B0C/.test(html), 'renders temp with degree sign');
  const empty = PE.buildPitchPageHtml({});
  assert(t, /No pitch snapshot to export yet/.test(empty), 'empty pitch renders a friendly message');
});

group('openTripPackPdf: composed summary + journal + gear + pitch pages', (t) => {
  const pack = {
    journal: {
      tripName: 'Sierra Loop',
      sub: '2 days',
      desc: 'A high route.',
      photo: 'https://images.unsplash.com/photo-abc?w=700',
      tags: ['alpine'],
      days: [
        { title: 'Day 1', rows: [['Mood', 'Great']], notes: 'Crossed the pass.', moments: [{ icon: '📍', text: 'Pass', time: '10:00' }], tags: ['sun'] },
      ],
    },
    gear: [{ name: 'Tent', category: 'sleep', weight: 1.2 }],
    pitch: { score: 90, depart: '17:30' },
  };
  const { open, fakeWin } = makeOpenStub();
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  const ok = PEW.openTripPackPdf(liveMission, pack);
  assert(t, ok === true, 'returns true when the composed print window opens');
  if (fakeWin.cb) { fakeWin.cb(); fakeWin.cb(); } // ready-state beats
  assert(t, fakeWin.printed === true, 'calls print() on the composed window');
  // Capture the composed HTML the window received and verify all pages.
  let written = '';
  const { open: open2, fakeWin: fw2 } = makeOpenStub();
  fw2.document.write = (s) => { written = s; };
  const PEW2 = loadPrintExport({ units: UnitsMetric, open: open2 });
  PEW2.openTripPackPdf(liveMission, pack);
  assert(t, written.indexOf('Trip Score') > -1 || written.indexOf('Yosemite Valley') > -1,
    'summary stats page present');
  // ONE PAGE, ONE RENDERER: the trip PDF prints the journal's own page, cover
  // and all — not a caller-built heading (user request 2026-12-05: "we need 1
  // source of truth regarding this").
  assert(t, written.indexOf('hero-activity') > -1 && written.indexOf('2 days') > -1,
    'journal page section present, with its own cover');
  assert(t, written.indexOf('Crossed the pass.') > -1, 'journal day content present');
  // …AND THE WHOLE PAGE, not just its days: the cover, the description, the tag
  // row and the journal's own sheet (day cards, note blocks, the write-in page
  // break) are what the widget's "Export journal" prints, so the composed page
  // must carry them too, and the day must appear exactly once.
  assert(t, written.indexOf('class="hero-activity"') > -1 && written.indexOf('A high route.') > -1
    && written.indexOf('#alpine') > -1 && written.indexOf('images.unsplash.com/photo-abc') > -1,
    'journal page carries the cover: photo, subtitle, description, tags');
  assert(t, written.indexOf('.dayblock {') > -1 && written.indexOf('.writein-page { page-break-before: always') > -1,
    'journal page brings its own sheet, so the day cards and write-in pages print as designed');
  assert(t, written.split('Crossed the pass.').length - 1 === 1,
    'and the journal is printed once — the summary narrative stands down');
  // The standalone journal document prints the same page body (one renderer).
  const journalDoc = PEW2.buildJournalHtml(pack.journal);
  const dayStart = journalDoc.indexOf('class="section dayblock"');
  const dayHtml = dayStart > -1 ? journalDoc.slice(dayStart) : '';
  assert(t, dayHtml && written.indexOf(dayHtml.slice(0, 400)) > -1,
    'the composed page and the journal\u2019s own export print the same day markup');
  assert(t, written.indexOf('Gear Pack') > -1, 'gear page section present');
  assert(t, written.indexOf('Campsite Pitch Guide') > -1 && written.indexOf('90 / 100') > -1,
    'pitch page section present');
  assert(t, /page-break-before:always/.test(written), 'plugin pages start on a fresh page');
  // Missing plugins → no empty sections.
  const { open: open3, fakeWin: fw3 } = makeOpenStub();
  fw3.document.write = (s) => { written = s; };
  const PEW3 = loadPrintExport({ units: UnitsMetric, open: open3 });
  PEW3.openTripPackPdf(liveMission, {});
  assert(t, written.indexOf('Gear Pack') === -1 && written.indexOf('Campsite Pitch Guide') === -1,
    'no plugin sections when no plugin data is provided');
});

// ── The area map prints ONCE (user report 2026-12-05) ───────────────────────
// "we are exporting the route area map and ROUTE . so it feels duplicated." The
// composed plugin pages were pushed into the document WITHOUT their ids, so
// `buildReportHtml` saw no route page and printed its own area-map section right
// after the route page that already carries the image.
group('the trip pack prints the route area map once', (t) => {
  // A thenable that settles NOW: the real renderer is a promise, and this suite
  // is synchronous, so the map has to be delivered by the time `openTripPackPdf`
  // returns or the assertion would run against the un-rasterised document.
  const syncThenable = (value) => ({
    then: (fn) => { fn(value); return { catch: () => {} }; },
  });
  const mappedMission = Object.assign({}, liveMission, {
    waypoints: [
      { lat: 37.745, lon: -119.593, name: 'Start', type: 'origin' },
      { lat: 37.79, lon: -119.4, name: 'Camp', type: 'waypt' },
      { lat: 37.875, lon: -119.354, name: 'End', type: 'dest' },
    ],
  });
  const { open, fakeWin } = makeOpenStub();
  let written = '';
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({
    units: UnitsMetric,
    open,
    mapLeaflet: { renderPdfMapImage: () => syncThenable('data:image/png;base64,AAA') },
  });
  PEW.openTripPackPdf(mappedMission, {});
  const dataUrl = 'data:image/png;base64,AAA';
  assert(t, written.split(dataUrl).length - 1 === 1,
    'the area map image appears exactly once in the document');
  assert(t, /class="print-map"/.test(written) && /<h2>Route<\/h2>/.test(written),
    '...inside the Route page, which owns it');
  assert(t, written.indexOf('Route Area Map') === -1,
    '...and the summary no longer prints a second "Route Area Map" block');
  assert(t, written.indexOf('print-map') === written.lastIndexOf('print-map'),
    '...so one sheet carries the map, not two');
});

// ── …and the current reading survives that de-duplication ───────────────────
// The summary's Conditions row stands down when a Conditions page exists, so the
// page has to open with the current reading or the pack loses it.
group('the Conditions page opens with the current reading', (t) => {
  const synced = (value) => ({ then: (fn) => { fn(value); return { catch: () => {} }; } });
  const wxMission = Object.assign({}, liveMission, {
    waypoints: [
      { lat: 37.745, lon: -119.593, name: 'Start', type: 'origin' },
      { lat: 37.875, lon: -119.354, name: 'End', type: 'dest' },
    ],
    weather: {
      current: { condition: 'Partly cloudy', temp: 18, lo: 6, wind: 12, rain: 15 },
      days: [{ date: '2026-08-11', condition: 'Sunny', tempMax: 21, tempMin: 9 }],
    },
  });
  const { open, fakeWin } = makeOpenStub();
  let written = '';
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({
    units: UnitsMetric,
    open,
    mapLeaflet: { renderPdfMapImage: () => synced('data:image/png;base64,AAA') },
  });
  PEW.openTripPackPdf(wxMission, {});
  assert(t, written.split('Partly cloudy').length - 1 === 1,
    'the current reading is printed once (the Conditions page, not the summary too)');
  assert(t, written.indexOf('Sunny') > -1, '...and the forecast page still carries its days');
  assert(t, /<h2>Forecast<\/h2>/.test(written), '...under the Conditions page heading');
});

// ── The Hydration & Nutrition page (2026-10) ─────────────────────────────────
// User report: "active trip's export PDF … it seems not to include the hydration
// and nutrition." The page carries the planner's OWN numbers (the payload is
// built by JournalFullWidget from `calculateScenario` + the meal picks), so this
// suite owns the DOCUMENT side: that the totals, the per-day targets, the
// resupply shortfall and the picked meals are printed, that user-typed meal
// names are escaped, and that a payload which measured nothing prints no page.
group('openTripPackPdf: the Hydration & Nutrition page', (t) => {
  const hydration = {
    scenario: {
      tripDays: 7,
      totalWater: 22.5, waterPerDay: 3.21,
      totalCalories: 21000, foodKg: 5.25, foodPerDay: 0.75,
      protein: 790, electrolytes: 34,
      resupply: {
        waterCarryCapacityL: 4, foodCarryCapacityKg: 1.5,
        legsNeedingResupply: [
          { leg: 2, days: 3, waterShortfallL: 5.6, foodShortfallKg: 0.75, nextStopLabel: 'Muir Pass' },
        ],
      },
    },
    meals: [
      { name: 'Oats & Almonds', servings: 7, kcal: 420, grams: 120 },
      { name: 'Thai Peanut Noodles', servings: 3, kcal: 610, grams: 165 },
    ],
  };
  let written = '';
  const { open, fakeWin } = makeOpenStub();
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  PEW.openTripPackPdf(liveMission, { hydration });

  assert(t, written.indexOf('>Hydration &amp; Nutrition<') > -1, 'the page carries its own heading');
  assert(t, written.indexOf('22.5 L') > -1, 'the trip\'s water total is printed');
  assert(t, written.indexOf('3.21 L') > -1, 'and the water target per day');
  assert(t, /3,000 kcal/.test(written), 'the energy target is stated per day, not as a trip total');
  assert(t, written.indexOf('5.25 kg') > -1, 'the food weight for the trip is printed');
  assert(t, written.indexOf('113 g') > -1, 'and the protein target per day');
  assert(t, written.indexOf('34') > -1 && written.indexOf('Electrolyte tabs') > -1, 'electrolyte tabs ride along');
  assert(t, written.indexOf('7 days') > -1, 'the trip length is stated, so a per-day figure has a basis');

  // Resupply: the cap AND the shortfall, from the engine's own legs.
  assert(t, written.indexOf('carry limit 4 L water') > -1, 'the carry caps are printed');
  assert(t, written.indexOf('5.6 L of water') > -1 && written.indexOf('0.75 kg of food') > -1,
    'and what has to be gathered between stops');
  assert(t, written.indexOf('before Muir Pass') > -1, 'each leg names the stop that ends it');

  // Meals: the trip's picks, per serving, plus how much of the day they cover.
  assert(t, written.indexOf('Oats &amp; Almonds') > -1 && written.indexOf('Thai Peanut Noodles') > -1,
    'the picked meals are printed');
  assert(t, written.indexOf('7 servings') > -1 && written.indexOf('3 servings') > -1,
    'each row states its serving count');
  assert(t, written.indexOf('23% of the day') > -1,
    'the page says how much of the day\'s energy the picks cover');
  assert(t, written.indexOf('1.34 kg carried') > -1, 'and the weight they add to the pack');

  // A meal name is the user's own text: escaped, never parsed.
  let hostile = '';
  const { open: open2, fakeWin: fw2 } = makeOpenStub();
  fw2.document.write = (s) => { hostile = s; };
  loadPrintExport({ units: UnitsMetric, open: open2 }).openTripPackPdf(liveMission, {
    hydration: {
      scenario: hydration.scenario,
      meals: [{ name: '<script>alert(1)</script>', servings: 1, kcal: 400, grams: 100 }],
    },
  });
  assert(t, hostile.indexOf('<script>alert(1)</script>') === -1 && hostile.indexOf('&lt;script&gt;alert(1)') > -1,
    'a meal name is escaped at the output boundary');

  // An engine that measured nothing (warning + zeros) is not a requirement.
  let empty = '';
  const { open: open3, fakeWin: fw3 } = makeOpenStub();
  fw3.document.write = (s) => { empty = s; };
  loadPrintExport({ units: UnitsMetric, open: open3 }).openTripPackPdf(liveMission, {
    hydration: { scenario: { warning: 'Nutrition configuration is unavailable.', totalWater: 0, totalCalories: 0 }, meals: [] },
  });
  assert(t, empty.indexOf('Hydration &amp; Nutrition') === -1, 'a zero/warning scenario prints no page');
  assert(t, empty.indexOf('Hydration &amp; Nutrition') === -1, 'and neither does a missing payload');
});

// ── The Gear care page (js/gear-care.mjs) ───────────────────────────────
// User request: the aftercare steps travel with the trip. The RULES are the
// module's (js/gear-care.tests.js owns them); this suite owns the DOCUMENT
// side — that the plan becomes a page, that steps read as an ordered list, that
// text is escaped, and that a trip needing no care prints NO heading.
group('openTripPackPdf: the Gear care page', (t) => {
  const gearCare = {
    factsFromTrip: function (input) { return { overnight: true, wet: !!(input && input.wet) }; },
    plan: function () {
      return [
        {
          id: 'down', icon: '🧶', titleKey: 'care.down.title', title: 'Down bag or jacket',
          whyKey: 'care.down.why', why: 'Down loses loft if stored damp.',
          steps: [{ key: 'care.down.s1', text: 'Air it fully before it goes back in the closet.' }],
        },
        {
          id: 'membrane', icon: '🧥', titleKey: 'care.membrane.title', title: 'Waterproof layer',
          whyKey: 'care.membrane.why', why: 'Pores clog with detergent.',
          steps: [{ key: 'care.membrane.s1', text: 'Rinse with <b>cool</b> water.' }],
        },
      ];
    },
  };

  const page = loadPrintExport({ units: UnitsMetric, gearCare }).buildCarePageHtml({ draft: {}, gearNames: [], wet: true });
  assert(t, page.indexOf('Down bag or jacket') > -1 && page.indexOf('Waterproof layer') > -1,
    'every care item the plan returns is printed');
  assert(t, page.indexOf('Down loses loft if stored damp.') > -1, 'and the one-line WHY is printed beside it');
  assert(t, page.indexOf('<ol class="care-steps">') > -1,
    'steps are an ORDERED list — the sequence is the instruction (air → wash → store)');
  assert(t, page.indexOf('Air it fully before it goes back in the closet.') > -1, 'with the step text');
  assert(t, page.indexOf('&lt;b&gt;cool&lt;/b&gt;') > -1 && page.indexOf('<b>cool</b>') === -1,
    'step text is escaped at the output boundary');

  // The composed document: the section is titled and present.
  let written = '';
  const { open, fakeWin } = makeOpenStub();
  fakeWin.document.write = (s) => { written = s; };
  loadPrintExport({ units: UnitsMetric, open, gearCare })
    .openTripPackPdf(liveMission, { care: { draft: {}, gearNames: [], wet: true } });
  assert(t, written.indexOf('>Gear Care<') > -1, 'the composed trip pack carries a Gear Care page');
  assert(t, written.indexOf('care-steps') > -1, '…with its steps, not just a heading');

  // A trip that needs nothing prints nothing (no heading over an empty list).
  const emptyCare = { factsFromTrip: function () { return {}; }, plan: function () { return []; } };
  assert(t, loadPrintExport({ units: UnitsMetric, gearCare: emptyCare }).buildCarePageHtml({ draft: {}, gearNames: [] }) === '',
    'a plan with no items renders no page at all');
  assert(t, loadPrintExport({ units: UnitsMetric }).buildCarePageHtml({ draft: {}, gearNames: [] }) === '',
    'and no care bridge (the module not loaded) is also no page');
});

// ── The Pack Load Map page: one payload, three documents (2026-10) ────────
group('buildLoadMapPageHtml / openLoadMapPdf: the map as a shareable page', (t) => {
  /* The PAYLOAD is the map module's own (`GearLoadMapWidget.loadMapPrintPayload`
     — its markup, its stylesheet). This suite owns the DOCUMENT side: that the
     payload is embedded as markup + style rather than escaped, that an empty map
     adds no page anywhere, and that a sheet can never close the <style> element
     it is written into. */
  const payload = {
    title: 'Pack Load Map — GG Mariposa <60>',
    css: '.glm-plate{background:#0b1220;} .glm-print .glmpack-hud{display:none;}',
    html: '<section class="glm-plate"><p>Sleeping Quilt</p></section>',
    empty: false,
  };

  const page = PE.buildLoadMapPageHtml(payload);
  assert(t, page.indexOf('<!DOCTYPE html>') === 0 && page.indexOf(payload.html) > -1,
    'the standalone document carries the map as MARKUP');
  assert(t, page.indexOf('.glm-plate{background:#0b1220;}') > -1, 'and the map’s OWN sheet');
  assert(t, page.indexOf('&lt;section') === -1, 'the map markup is never escaped into the page as text');
  assert(t, page.indexOf('&lt;60&gt;') > -1,
    'while the TITLE — which is a string, not markup — is escaped');
  assert(t, /<style>[\s\S]*\.glm-plate\{background:#0b1220;\}[\s\S]*<\/style>/.test(page),
    'the map’s sheet lands inside <style>, where a sheet belongs — not in the body');
  assert(t, page.indexOf('@page') > -1, 'and the document keeps the report’s own page setup');

  // An empty map is not an export, anywhere.
  const emptyPayload = Object.assign({}, payload, { empty: true });
  assert(t, PE.buildLoadMapPageHtml(emptyPayload) === '', 'an EMPTY map builds no document');
  assert(t, PE.buildLoadMapPageHtml(null) === '' && PE.buildLoadMapPageHtml(undefined) === '',
    'and neither does a missing one');
  const { open, fakeWin } = makeOpenStub();
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  assert(t, PEW.openLoadMapPdf(emptyPayload) === false, 'openLoadMapPdf refuses an empty map');

  // A sheet that would end the <style> element is dropped, never injected.
  const hostile = PE.buildLoadMapPageHtml(Object.assign({}, payload, { css: 'a{}</style><script>bad()<\/script>' }));
  assert(t, hostile.indexOf('<script>bad') === -1, 'a `</style` inside a sheet cannot close the element');
  assert(t, hostile.indexOf('<p>Sleeping Quilt</p>') > -1, 'and the map itself still renders');

  // The print trigger.
  const { open: open2, fakeWin: fw2 } = makeOpenStub();
  let written = '';
  fw2.document.write = (s) => { written = s; };
  const PEW2 = loadPrintExport({ units: UnitsMetric, open: open2 });
  assert(t, PEW2.openLoadMapPdf(payload) === true, 'openLoadMapPdf opens the print window');
  assert(t, written.indexOf(payload.html) > -1, 'and writes the map document into it');
  if (fw2.cb) { fw2.cb(); fw2.cb(); }
  assert(t, fw2.printed === true, 'then fires the print dialog');

  // `true` = take the payload from the map's bridge (the classic callers' route).
  const bridgeWin = { printPayload: () => payload };
  const PEB = loadPrintExport({ units: UnitsMetric, gearLoadMap: bridgeWin });
  assert(t, PEB.buildLoadMapPageHtml(true).indexOf(payload.html) > -1,
    '`true` resolves the payload from window.GearLoadMap');
  const PEB0 = loadPrintExport({ units: UnitsMetric });
  assert(t, PEB0.buildLoadMapPageHtml(true) === '' && PEB0.openLoadMapPdf(true) === false,
    'a missing map module (or a bridge that throws) is not an error');
  const PEBThrow = loadPrintExport({ units: UnitsMetric, gearLoadMap: { printPayload: () => { throw new Error('nope'); } } });
  assert(t, PEBThrow.openLoadMapPdf(true) === false, 'a throwing bridge is caught too');

  assert(t, typeof PE.buildLoadMapPageHtml === 'function' && typeof PE.openLoadMapPdf === 'function',
    'both are exposed on window.PrintExport');
});

group('the gear summary PDF and the composed trip pack both carry the map', (t) => {
  const payload = {
    title: 'Pack Load Map',
    css: '.glm-plate{background:#0b1220;}',
    html: '<section class="glm-plate"><p>Sleeping Quilt</p></section>',
    empty: false,
  };
  const gear = [{ name: 'Tent', category: 'sleep', weight: 1200 }];

  // 1. The gear summary's own document.
  const withMap = PE.buildGearPageHtml(gear, { loadMap: payload });
  assert(t, withMap.indexOf('Tent') > -1 && withMap.indexOf(payload.html) > -1,
    'the gear summary page gains the load-map page');
  assert(t, withMap.indexOf('Tent') < withMap.indexOf(payload.html),
    'the list of what is packed comes first, the map of where it goes after it');
  assert(t, withMap.indexOf('.glm-plate{background:#0b1220;}') > -1, 'with the map’s own sheet');
  assert(t, /loadmap-break/.test(withMap), 'and the map starts on its own sheet');
  const withoutMap = PE.buildGearPageHtml(gear);
  assert(t, withoutMap.indexOf('glm-plate') === -1,
    'a caller that does not ask for the map gets exactly the page it always got');
  assert(t, PE.buildGearPageHtml(gear, { loadMap: { html: 'x', empty: true } }).indexOf('glm-plate') === -1,
    'an empty map adds no page to the gear summary either');

  // 2. The composed trip pack.
  const { open, fakeWin } = makeOpenStub();
  let written = '';
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  PEW.openTripPackPdf(liveMission, { gear: gear, loadMap: payload });
  assert(t, written.indexOf(payload.html) > -1, 'the composed trip pack carries the map page');
  assert(t, written.indexOf('.glm-plate{background:#0b1220;}') > -1,
    'with its sheet merged into the document’s <style> — a section cannot bring CSS by itself');
  const mapAt = written.indexOf('loadmap-page');
  const before = written.slice(Math.max(0, mapAt - 140), mapAt);
  assert(t, mapAt > -1 && before.indexOf('plugin-page') > -1,
    'the map page IS a plugin page (one break before it, like every other plugin page)');
  assert(t, before.indexOf('Pack Load Map') > -1, 'and the section is titled as the page it holds');
  assert(t, written.indexOf('loadmap-break') === -1,
    'and no SECOND break inside it — that would print a blank sheet');

  // 3. A pack with no map is unchanged.
  const { open: o2, fakeWin: fw2 } = makeOpenStub();
  let plain = '';
  fw2.document.write = (s) => { plain = s; };
  const PEW2 = loadPrintExport({ units: UnitsMetric, open: o2 });
  PEW2.openTripPackPdf(liveMission, { gear: gear });
  assert(t, plain.indexOf('glm-plate') === -1 && plain.indexOf('Gear Pack') > -1,
    'no map page when the pack asks for none');
});

// ── Two renderers, one conversion; and a key is not a translation ────────
group('the summary table and the pack page convert grams the same way', (t) => {
  // `openTripReport`'s summary page carries its own gear table (`_renderGear`,
  // fed `mission.gear`) — the SAME app items the pack page renders, so the two
  // tables shipped the same 1000× error and now share `_fmtGearWeight`.
  const gearItems = [
    { name: 'Four-Season Sleeping Bag', category: 'Sleep', weight: 900, isWorn: true },
    { name: 'Handmade Bivy Sack', category: 'Sleep', weight: 320 },
  ];
  // The summary page resolves its gear list through `_normalizeGear`, whose
  // canonical source is `totalList` (the plan); the pack page is handed the
  // user's pack. Two sources on purpose — ONE unit rule for both.
  const mission = Object.assign({}, liveMission, { totalList: gearItems });
  const { open, fakeWin } = makeOpenStub();
  let written = '';
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  PEW.openTripReport(mission);
  assert(t, /Four-Season Sleeping Bag/.test(written), 'the summary page lists the mission gear');
  assert(t, /0\.90 kg/.test(written), 'a 900 g item reads 0.90 kg on the summary page');
  assert(t, /1\.22 kg/.test(written), '…and the total is the sum of the grams');
  assert(t, !/900\.00 kg/.test(written) && !/1220\.00 kg/.test(written),
    'no gram figure is printed as kilograms');

  // The pack page for the very same items must agree, row for row.
  const { open: open2, fakeWin: fw2 } = makeOpenStub();
  let packDoc = '';
  fw2.document.write = (s) => { packDoc = s; };
  const PEW2 = loadPrintExport({ units: UnitsMetric, open: open2 });
  PEW2.openTripPackPdf(mission, { gear: gearItems });
  assert(t, /0\.90 kg/.test(packDoc) && /1\.22 kg/.test(packDoc),
    'the embedded gear page prints the same figures as the summary table');
});

group('a missing dictionary key prints the module\'s English, never the key', (t) => {
  // `globalT` echoes the KEY for an entry the dictionary does not declare, so
  // the old `_gt` (`globalT(key) || fallback`) returned the key and the printed
  // page headed itself `print.pack.gear` / `print.journal.title`.
  const echoing = loadPrintExport({ units: UnitsMetric, globalT: (k) => k });
  const gearHtml = echoing.buildGearPageHtml([{ name: 'Tent', category: 'sleep', weight: 1200 }]);
  assert(t, /Gear Pack/.test(gearHtml), 'the pack page still says "Gear Pack"');
  assert(t, gearHtml.indexOf('print.pack.gear') === -1, '…and never prints the raw key');
  const journalHtml = echoing.buildJournalHtml({ tripName: 'X', days: [] });
  assert(t, journalHtml.indexOf('print.journal.') === -1, 'no journal heading prints a raw key');

  // A REAL translation is used in preference to the fallback.
  const { open, fakeWin } = makeOpenStub();
  let written = '';
  fakeWin.document.write = (s) => { written = s; };
  const translated = loadPrintExport({
    units: UnitsMetric,
    open,
    globalT: (k) => (k === 'print.pack.gear' ? 'Equipamiento' : k),
  });
  translated.openTripPackPdf(liveMission, { gear: [{ name: 'Tent', category: 'sleep', weight: 1200 }] });
  if (!/Equipamiento/.test(written)) console.log('    [debug] h2s: ' + JSON.stringify((written.match(/<h2>[^<]*<\/h2>/g) || []).slice(0, 6)) + ' len=' + written.length);
  assert(t, /Equipamiento/.test(written) && written.indexOf('print.pack.gear') === -1,
    'a declared key is translated, not replaced by the fallback');

  // Every key the module asks for is DECLARED in both locales — the mechanism
  // above is the safety net, not the plan.
  const dict = fs.readFileSync(path.join(__dirname, 'i18n-dict.mjs'), 'utf8');
  const src = fs.readFileSync(path.join(__dirname, 'print-export.mjs'), 'utf8');
  const keys = (src.match(/_gt\('(print\.[a-z.]+)'/g) || [])
    .map((k) => k.match(/_gt\('([^']+)'/)[1]);
  assert(t, keys.length >= 6, 'the module requests several print keys (corpus floor)');
  keys.forEach((k) => {
    assert(t, (dict.split("'" + k + "'").length - 1) === 2,
      "declared in BOTH locales: " + k);
  });
});

group('print-export: per-plugin PDF API exported (journal/gear/pitch/pack)', (t) => {
  assert(t, typeof PE.openJournalPdf === 'function' && typeof PE.buildJournalHtml === 'function',
    'journal report API exported');
  assert(t, typeof PE.openGearPdf === 'function' && typeof PE.buildGearPageHtml === 'function',
    'gear-pack report API exported');
  assert(t, typeof PE.openDeadWeightPdf === 'function' && typeof PE.buildDeadWeightPageHtml === 'function',
    'dead-weight report API exported');
  assert(t, typeof PE.openTripSummaryPdf === 'function' && typeof PE.buildTripSummaryPageHtml === 'function',
    'trip-summary report API exported');
  assert(t, typeof PE.openPitchPdf === 'function' && typeof PE.buildPitchPageHtml === 'function',
    'pitch-guide report API exported');
  assert(t, typeof PE.openTripPackPdf === 'function', 'composed trip-pack export exported');
});

group('buildJournalHtml: renders trip header extras (name/desc/photo/tags/pitch)', (t) => {
  const payload = {
    tripName: 'Sierra Loop',
    desc: 'A three-day high route with exposed ridges.',
    photo: 'https://images.unsplash.com/photo-abc?w=700',
    tags: ['alpine', 'loop'],
    pitch: { score: 88, wind: 6, rain: 10, temp: 25, depart: '2026-08-10T17:30' },
    days: [{ title: 'Day 1', rows: [['Mood', 'Good']] }],
  };
  const html = PE.buildJournalHtml(payload);
  assert(t, html.indexOf('Sierra Loop') > -1, 'trip name renders in the header');
  assert(t, html.indexOf('A three-day high route with exposed ridges.') > -1, 'trip description renders');
  assert(t, /<img class="report-photo" src="https:\/\/images\.unsplash\.com\/photo-abc\?w=700"/.test(html), 'cover photo renders as an img with the URL');
  assert(t, /View cover photo/.test(html) && /https:\/\/images\.unsplash\.com\/photo-abc\?w=700/.test(html), 'cover photo link renders');
  assert(t, html.indexOf('rel="noopener noreferrer"') > -1, 'cover link is noopener noreferrer');
  assert(t, /#alpine/.test(html) && /#loop/.test(html), 'trip tags render');
  assert(t, /Pitch &amp; Camp Comfort/.test(html), 'pitch & camp section renders');
  assert(t, /88\/100/.test(html), 'pitch score renders');
  assert(t, /2026-08-10T17:30/.test(html), 'best-depart renders');
  assert(t, /25\u00B0C/.test(html), 'pitch temp renders with the degree sign');
});

group('buildJournalHtml: unsafe cover-photo URLs are dropped (no img injection)', (t) => {
  const mk = (photo) => PE.buildJournalHtml({ tripName: 'T', photo, days: [{ title: 'D', rows: [] }] });
  const safe = mk('https://img.example.com/x.jpg');
  assert(t, /report-photo"/.test(safe), 'http(s) photo still renders');
  const jsUrl = mk('javascript:alert(1)');
  assert(t, jsUrl.indexOf('javascript:') === -1 && jsUrl.indexOf('report-photo"') === -1, 'javascript: URL never renders as img');
  const dataUrl = mk('data:text/html;base64,PHNjcmlwdD4=');
  assert(t, dataUrl.indexOf('report-photo"') === -1, 'data: URL never renders as img');
  const protoLess = mk('//evil.example.com/x.png');
  assert(t, protoLess.indexOf('report-photo"') === -1, 'protocol-less URL never renders as img');
  const noPhoto = mk('');
  assert(t, noPhoto.indexOf('<img class="report-photo"') === -1, 'empty photo renders no img at all');
  const xssDesc = PE.buildJournalHtml({ tripName: 'T', desc: '<script>alert(1)</script>', days: [] });
  assert(t, xssDesc.indexOf('<script>') === -1 && xssDesc.indexOf('&lt;script&gt;') > -1, 'description escaped');
});

group('openJournalPdf opens print window + calls print', (t) => {
  const { open, fakeWin } = makeOpenStub();
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  const ok = PEW.openJournalPdf({ tripName: 'T', days: [{ title: 'Day 1', rows: [['Mood', 'Good']] }] });
  assert(t, ok === true, 'returns true when the print window opens');
  if (fakeWin.cb) { fakeWin.cb(); fakeWin.cb(); } // ready-state beats (settle beat then fire)
  assert(t, fakeWin.printed === true, 'calls print() on the opened window');
});

group('openJournalPdf handles popup block', (t) => {
  let sawAlert = false;
  const PEW = loadPrintExport({ units: UnitsMetric, open: () => null, alert: () => { sawAlert = true; } });
  const ok = PEW.openJournalPdf({ days: [] });
  assert(t, ok === false, 'returns false when popup blocked');
  assert(t, sawAlert === true, 'alerts on popup block');
});

// ── The trip's own pack reaches the printed gear page ───────────────────
group('buildReportHtml: review.gear (the trip record) outranks the plan payload', (t) => {
  // The defect: the gear page normalized `totalList` / `missionParams.totalList`
  // — mission PAYLOAD fields the archive does not write — so a finished trip's
  // PDF printed an empty or plan-only list while Trip Details listed every
  // carried row from `review.gear`.
  const mission = {
    title: 'Ciudad Real Loop',
    origin: 'A', destination: 'B',
    totalList: [{ name: 'Planned Tent', category: 'Shelter', weight: 2000 }],
    review: {
      gear: [
        { name: 'Daypack 20-25 L', cat: 'Backpack', g: 450, role: 'carry', unused: false },
        { name: 'Sun Hoody', cat: 'Clothing', g: 180, role: 'worn', unused: false },
        { name: 'Overnight oats', cat: 'Cook & Hydration', g: 110, role: 'consumable', unused: false },
      ],
    },
  };
  const html = PE.buildReportHtml(mission);
  assert(t, html.indexOf('Daypack 20-25 L') > -1, 'the recorded pack rows print');
  assert(t, html.indexOf('Planned Tent') === -1, 'the plan payload does not stand in for the record');
  assert(t, /3 items/.test(html), 'the section counts the recorded rows');

  // A record-less trip keeps the payload path (older entries).
  const noRec = Object.assign({}, mission);
  delete noRec.review;
  assert(t, PE.buildReportHtml(noRec).indexOf('Planned Tent') > -1,
    'no record → the payload list still prints');
});

// ── The Travel Helper advice card (user request 2026-10-17) ─────────────
// ONE tip or emergency card, printed by "Export to PDF" on the card itself.
// The panel hands over display data; this module owns the document.
group('openAdvicePdf: one card, its steps, and nothing injected', (t) => {
  const card = {
    title: 'Navigation Failure',
    summary: 'Stop and fix it before you walk on.',
    category: 'navigation',
    urgent: true,
    steps: ['Switch to paper map + compass.', 'Fix the position before moving.']
  };
  const html = PE.buildAdvicePageHtml(card);
  assert(t, html.indexOf('Navigation Failure') > -1, 'the title is the document title and the hero');
  assert(t, html.indexOf('Stop and fix it before you walk on.') > -1, 'the summary is printed');
  assert(t, html.indexOf('<ol class="advice-steps">') > -1
    && html.indexOf('Switch to paper map + compass.') > -1
    && html.indexOf('Fix the position before moving.') > -1,
    'every step is a numbered line');
  assert(t, html.indexOf('NAVIGATION') > -1 && html.indexOf('EMERGENCY') > -1,
    'the printed page names the category and the urgency');

  // Escaping: a step is display data, not markup.
  const nasty = PE.buildAdvicePageHtml({
    title: '<script>alert(1)</script>',
    summary: '<img src=x onerror=alert(1)>',
    steps: ['<b>bold</b> & "quoted"']
  });
  assert(t, nasty.indexOf('<script>') === -1 && nasty.indexOf('&lt;script&gt;') > -1,
    'a script tag in the title is escaped');
  assert(t, nasty.indexOf('<img') === -1 && nasty.indexOf('&lt;img') > -1, 'markup in the summary is escaped');
  assert(t, nasty.indexOf('<b>bold</b>') === -1 && nasty.indexOf('&lt;b&gt;bold&lt;/b&gt;') > -1
    && nasty.indexOf('&amp;') > -1,
    'and so is markup and punctuation inside a step');

  // Hostile shapes never throw and never print a card with no title.
  assert(t, PE.buildAdvicePageHtml().indexOf('<h1>') > -1, 'a missing payload still builds a page');
  assert(t, PE.buildAdvicePageHtml({ steps: 'not an array' }).indexOf('<ol class="advice-steps">') === -1,
    'a non-array steps field prints no list rather than throwing');

  const { open, fakeWin } = makeOpenStub();
  let written = '';
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  const ok = PEW.openAdvicePdf(card);
  assert(t, ok === true, 'returns true when the print window opens');
  if (fakeWin.cb) { fakeWin.cb(); fakeWin.cb(); }
  assert(t, fakeWin.printed === true && written.indexOf('Navigation Failure') > -1,
    'and prints the card in the opened window');
  assert(t, loadPrintExport({ open: () => null }).openAdvicePdf(card) === false,
    'a blocked popup reports false instead of pretending it printed');
});

// ── Calendar print (the panel's own document) ─────────────────────
group('openCalendarPdf: shared open/wait/fallback mechanics', (t) => {
  const { open, fakeWin } = makeOpenStub();
  let written = '';
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  const html = '<!DOCTYPE html><html><head><title>Calendar — June 2099</title></head><body><div class="cp-panel"></div></body></html>';

  const ok = PEW.openCalendarPdf(html);
  assert(t, ok === true, 'returns true when the print window opens');
  // The document is written verbatim: the calendar panel owns its markup and
  // stylesheet, so this seam must not rewrite them.
  assert(t, written === html, 'writes the calendar document unchanged');
  if (fakeWin.cb) { fakeWin.cb(); fakeWin.cb(); }
  assert(t, fakeWin.printed === true, 'waits for the document to settle, then prints');

  assert(t, PEW.openCalendarPdf('') === false, 'refuses an empty document instead of printing a blank page');
  assert(t, loadPrintExport({ open: () => null }).openCalendarPdf(html) === false,
    'a blocked popup with no iframe reports false rather than pretending it printed');
});

// ── The trip's own planned forecast ──────────────────────
group('buildReportHtml: the planned forecast travels with the report', (t) => {
  // User request 2026-12-02: "the data we have available about the trip is all
  // exported correctly and consistently". The Conditions section stated only the
  // CURRENT reading, so the −4 °C night the pack was built for never appeared.
  const mission = {
    title: 'Ridge overnighter', activity: 'hiking',
    weather: {
      location: 'Sierra', tempUnit: '°C',
      current: { temp: 12, condition: 'Clear' },
      days: [
        { dt: 1780000000, condition: 'Snow', tempMin: -4, tempMax: 2, wind: 30, rain: 80 },
        { dt: 1780086400, condition: '<script>alert(1)</script>', hi: 5, lo: -1 },
      ],
    },
  };
  // The day-by-day forecast is the WEATHER PLUGIN's own page now (user request
  // 2026-12-02), composed into the trip by the registry; the summary keeps the
  // current reading and does not repeat the table.
  assert(t, PE.registeredPluginPages().indexOf('weather') !== -1,
    'the weather plugin registers a page of its own');
  const summaryHtml = PE.buildReportHtml(mission);
  assert(t, summaryHtml.indexOf('Daily forecast') === -1,
    'the summary states the current reading, not a second copy of the days');
  const wxPage = PE.pluginPagePayloads(mission).filter((p) => p.id === 'weather')[0];
  assert(t, !!wxPage, 'the trip asks the weather plugin for its page');
  const html = wxPage ? wxPage.html : '';
  assert(t, html.indexOf('Daily forecast') !== -1, 'the weather page carries a daily forecast');
  assert(t, html.indexOf('-4°C') !== -1 && html.indexOf('2°C') !== -1,
    'the cold night the trip was packed for is printed');
  assert(t, html.indexOf('30 km/h') !== -1 && html.indexOf('80%') !== -1,
    'wind and rain come from the same day row');
  assert(t, html.indexOf('❄️') !== -1, 'the day condition keeps its icon');
  assert(t, html.indexOf('<script>alert(1)</script>') === -1,
    'a condition string is escaped, not injected');
  assert(t, html.indexOf('&lt;script&gt;') !== -1, 'and prints as text');
  // Epoch SECONDS (the provider shape) must not date the trip to 1970.
  assert(t, html.indexOf('1970') === -1, 'a seconds timestamp is converted, not read as milliseconds');
  assert(t, PE.pluginPagePayloads({ title: 'x', weather: { current: { temp: 3 } } }).length === 0,
    'no days → no page at all (never an empty shell)');

  // The PROVIDER day shape (`temp:{min,max}`, `weather:[{main}]`, `wind:{speed}`)
  // is what a cached or archived forecast actually carries — it must print the
  // same readings, not three dashes beside a real date.
  const providerWeather = {
    current: { temp: 9 },
    days: [{
      dt: 1780000000, pop: 55,
      temp: { min: -6, max: 3 },
      wind: { speed: 22 },
      weather: [{ main: 'Snow' }],
    }],
  };
  const providerPage = PE.pluginPagePayloads({ title: 'Provider days', weather: providerWeather })[0];
  const providerHtml = providerPage ? providerPage.html : '';
  assert(t, providerHtml.indexOf('-6°C') !== -1 && providerHtml.indexOf('3°C') !== -1,
    'a provider day states its low and high');
  assert(t, providerHtml.indexOf('22 km/h') !== -1 && providerHtml.indexOf('55%') !== -1,
    'and its wind and rain chance');
  assert(t, providerHtml.indexOf('Snow') !== -1, 'with the condition from weather[0].main');
  assert(t, providerHtml.indexOf('[object Object]') === -1, 'never printing an object as a number');

  // …and the page is printable on its own (the plugin's own export) as well as
  // composed into the trip's document (user request: "each plugin … has its own
  // exportable to PDF method … and the trip can combine them all").
  const standalone = makeOpenStub();
  let standaloneHtml = '';
  standalone.fakeWin.document.write = (s) => { standaloneHtml = s; };
  const PEO = loadPrintExport({ open: standalone.open });
  assert(t, PEO.openWeatherPdf(mission) === true, 'the weather plugin prints on its own');
  assert(t, standaloneHtml.indexOf('-4°C') !== -1 && standaloneHtml.indexOf('Daily forecast') !== -1,
    'and its own document carries the days');

  const composed = makeOpenStub();
  let composedHtml = '';
  composed.fakeWin.document.write = (s) => { composedHtml = s; };
  const PEC = loadPrintExport({ open: composed.open });
  assert(t, PEC.openTripPackPdf(mission, {}) === true, 'the trip pack prints');
  assert(t, composedHtml.indexOf('Daily forecast') !== -1,
    'and composes the weather plugin\u2019s page into the trip document');
  assert(t, composedHtml.indexOf('-4°C') !== -1, 'with that page\u2019s own content, not a second builder');
});

// ── 2026-12-05: the timeline's stroke glyphs, the Pitch page, camp checklists ─
// User report: "Export PDF timeline is missing the stroke svgs, and Pitch plugin
// doesn't seem to export anything. we need to even export the camp checklists."
group('buildReportHtml: timeline rows print the category\u2019s stroke glyph', (t) => {
  const svg = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 15a4 4 0 0 0-.5-8"></path></svg>';
  const mission = Object.assign({}, liveMission, {
    timeline: [
      { at: Date.parse('2026-08-10T07:30:00Z'), label: 'Trip started', icon: svg },
      { at: Date.parse('2026-08-10T19:00:00Z'), label: 'No glyph row' }
    ]
  });
  const html = PE.buildReportHtml(mission);
  assert(t, /class="tl-ico"/.test(html), 'each log row has an icon cell');
  assert(t, html.indexOf('M17 15a4 4 0 0 0-.5-8') > -1, 'the row\u2019s own stroke svg prints');
  assert(t, html.indexOf('class="tl-ico"></td>') > -1,
    'a row without a glyph prints an EMPTY cell (no placeholder icon is invented)');
  // The cell only ever accepts our own <svg> markup; a hand-built payload cannot
  // smuggle an element through it.
  const evil = Object.assign({}, liveMission, {
    timeline: [{ at: Date.parse('2026-08-10T07:30:00Z'), label: 'Row', icon: '<img src=x onerror="alert(1)">' }]
  });
  const evilHtml = PE.buildReportHtml(evil);
  assert(t, evilHtml.indexOf('onerror') === -1, 'a non-svg \u201cicon\u201d is refused at the output boundary');
});

group('openTripPackPdf: the Pitch page prints the trip\u2019s own nights', (t) => {
  // The page used to need a stored snapshot; a trip whose Pitch plugin advised
  // through the log exported nothing at all.
  const log = { atTimelineSummaryRows: () => ([
    { at: Date.parse('2026-08-10T19:40:00Z'), kind: 'pitchCamp', cat: 'pitch', label: 'Pitch \u00b7 Camp night 1' },
    { at: Date.parse('2026-08-11T07:10:00Z'), kind: 'pitchBreak', cat: 'pitch', label: 'Leave camp' }
  ]) };
  let written = '';
  const { open, fakeWin } = makeOpenStub();
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({ units: UnitsMetric, open, atTimelineSummaryRows: log.atTimelineSummaryRows, pluginEnabled: () => true });
  PEW.openTripPackPdf(liveMission, {});
  assert(t, written.indexOf('Campsite Pitch Guide') > -1, 'the pitch page is composed without a snapshot');
  assert(t, written.indexOf('Night 1') > -1, 'it states the log\u2019s own night');
  assert(t, written.indexOf('pitch ') > -1 && written.indexOf('leave ') > -1,
    'with the camp and leave clocks the plugin advised');

  // Plugin off → no page, even with rows on the log.
  let offWritten = '';
  const { open: openOff, fakeWin: fwOff } = makeOpenStub();
  fwOff.document.write = (s) => { offWritten = s; };
  const PEOff = loadPrintExport({ units: UnitsMetric, open: openOff, atTimelineSummaryRows: log.atTimelineSummaryRows, pluginEnabled: () => false });
  PEOff.openTripPackPdf(liveMission, {});
  assert(t, offWritten.indexOf('Campsite Pitch Guide') === -1, 'the plugin\u2019s own gate still decides');

  // No rows and no snapshot → still no page.
  let emptyWritten = '';
  const { open: openE, fakeWin: fwE } = makeOpenStub();
  fwE.document.write = (s) => { emptyWritten = s; };
  loadPrintExport({ units: UnitsMetric, open: openE, atTimelineSummaryRows: () => [], pluginEnabled: () => true })
    .openTripPackPdf(liveMission, {});
  assert(t, emptyWritten.indexOf('Campsite Pitch Guide') === -1, 'nothing to state \u2192 no page');
});

group('openTripPackPdf: the camp checklists page', (t) => {
  const campChecklists = [
    { title: 'Camp setup', days: [
      { day: 1, label: 'Day 1', done: 1, total: 2, rows: [
        { label: 'Pitch the tent', ticked: true },
        { label: 'Cook <dinner>', ticked: false }
      ] }
    ] }
  ];
  let written = '';
  const { open, fakeWin } = makeOpenStub();
  fakeWin.document.write = (s) => { written = s; };
  loadPrintExport({ units: UnitsMetric, open }).openTripPackPdf(liveMission, { campChecklists });
  assert(t, written.indexOf('Camp checklists') > -1, 'the section prints');
  assert(t, written.indexOf('Camp setup') > -1, 'with the mode\u2019s own title');
  assert(t, written.indexOf('1 of 2 done') > -1, 'and its progress');
  assert(t, written.indexOf('Pitch the tent') > -1 && written.indexOf('Cook &lt;dinner&gt;') > -1,
    'every step prints, with a user-typed name escaped');
  assert(t, written.indexOf('\u2713 Pitch the tent') > -1 && written.indexOf('\u25CB Cook') > -1,
    'ticked and unticked steps are distinguishable in print (not colour alone)');
  assert(t, written.indexOf('to do') > -1, 'an open step says so');

  let noneWritten = '';
  const { open: open2, fakeWin: fw2 } = makeOpenStub();
  fw2.document.write = (s) => { noneWritten = s; };
  loadPrintExport({ units: UnitsMetric, open: open2 }).openTripPackPdf(liveMission, { campChecklists: [] });
  assert(t, noneWritten.indexOf('Camp checklists') === -1, 'no checklists \u2192 no page');
});

// ── 2026-12-05: route, elevation, directions, weather hours, sky, notes ─────
// User request: "Also export trip PDF should include the trip route, map.
// step by step directions, waypoints, anything related to the trip route. the
// map plugin should be able to generate it. also the elevation profile. export
// the weather timeline, weather forecast, lunar phase and skyline widgets ...
// and my notes."
group('route page: elevation profile and step-by-step directions', (t) => {
  const elevationProfile = {
    extractPoints: () => ([{ dist: 0, elev: 1200 }, { dist: 1, elev: 1500 }, { dist: 2, elev: 1300 }]),
    computeAscentDescent: () => ({ ascent: 300, descent: 200 })
  };
  const steps = '<ol class="rsh-step-list"><li class="rsh-step-row"><span class="rsh-step-num">1</span><span class="rsh-step-instr">Turn left onto the pass trail</span><span class="rsh-step-dist">2.4 km</span></li></ol>';
  const routeHelpers = Object.assign({}, routeSeam, { routeStepsHtml: () => steps });
  const PE_R = loadPrintExport({ units: UnitsMetric, routeHelpers, elevationProfile });
  const mission = Object.assign({}, liveMission, {
    route: { routeFeature: { geometry: { coordinates: [[0, 0, 1200], [0, 1, 1500]] } } }
  });
  const page = PE_R.pluginPagePayloads(mission).filter((p) => p.id === 'route')[0];
  const html = page ? page.html : '';
  assert(t, /Elevation profile/.test(html), 'the route page states the elevation profile');
  assert(t, /300 m/.test(html) && /200 m/.test(html) && /1,500 m|1500 m/.test(html),
    'with the extractor\u2019s own gain, loss and peak');
  assert(t, /class="print-elev"/.test(html), 'and draws the profile');
  assert(t, /Step-by-step directions/.test(html), 'the route page states its directions');
  assert(t, html.indexOf('Turn left onto the pass trail') > -1,
    'using the shared step-list renderer\u2019s own markup');
  // No route record → no invented profile or directions.
  const bare = PE_R.pluginPagePayloads(liveMission).filter((p) => p.id === 'route')[0];
  assert(t, !bare || (!/Elevation profile/.test(bare.html) && !/Step-by-step directions/.test(bare.html)),
    'a trip with no route prints no profile and no directions');
});

group('route page: a trip whose route lives in the library still prints it', (t) => {
  // User report 2026-12-05: "trip route is not exported". A trip made from a
  // saved route carries only `routeId` — the record itself is the library's —
  // so the report asked a mission that had no route and printed no route page.
  // `RouteUiHelpers.resolveActiveRoute` is the app's answer to "which route is
  // this trip on", and it is what the report asks now.
  const elevationProfile = {
    extractPoints: () => ([{ dist: 0, elev: 1200 }, { dist: 2, elev: 1500 }]),
    computeAscentDescent: () => ({ ascent: 300, descent: 0 })
  };
  const resolved = {
    routeId: 'r-saved',
    routeName: 'Pass loop',
    routeFeature: { geometry: { coordinates: [[-4.1, 41.1, 1200], [-4.5, 41.5, 1500]] } },
    waypoints: [{ name: 'Trailhead', lat: 41.1, lon: -4.1 }, { name: 'Saddle', lat: 41.5, lon: -4.5 }]
  };
  const routeHelpers = Object.assign({}, routeSeam, {
    resolveActiveRoute: () => resolved,
    routeStepsHtml: () => '<ol class="rsh-step-list"><li>Follow the ridge</li></ol>'
  });
  const PE_L = loadPrintExport({ units: UnitsMetric, routeHelpers, elevationProfile });
  const mission = Object.assign({}, liveMission, { routeId: 'r-saved' });
  const page = PE_L.pluginPagePayloads(mission).filter((p) => p.id === 'route')[0];
  const html = page ? page.html : '';
  assert(t, mission.waypoints === undefined, 'the mission itself carries no stops');
  assert(t, /Trailhead/.test(html) && /Saddle/.test(html),
    'the saved route\u2019s stops print');
  assert(t, /Elevation profile/.test(html) && /Step-by-step directions/.test(html)
    && /Follow the ridge/.test(html),
    'with the profile and directions resolved from the same record');
});

group('route page: a geometry-only route still draws the map', (t) => {
  const mission = Object.assign({}, liveMission, {
    route: { routeFeature: { geometry: { coordinates: [[-4.1, 41.1, 1200], [-4.5, 41.5, 1500]] } } }
  });
  const dataUrl = 'data:image/png;base64,BBBB';
  const { open, fakeWin } = makeOpenStub();
  let written = '';
  fakeWin.document.write = (s) => { written = s; };
  const PE_G = loadPrintExport({ units: UnitsMetric, open,
    mapLeaflet: { renderPdfMapImage: () => Promise.resolve(dataUrl) } });
  PE_G.openTripPackPdf(mission, {});
  return new Promise((resolve) => {
    setTimeout(() => {
      assert(t, written.indexOf(dataUrl) > -1,
        'a route with a line but no named stops still gets a map (the polyline is the points list)');
      assert(t, written.indexOf('<h2>Route</h2>') > -1, 'and on the Route page');
      resolve();
    }, 20);
  });
});

group('the report map draws the route line, not a chord between its stops', (t) => {
  // User report 2026-12-12: "the route has directions (step by step) but it
  // only exports a straight line between the waypoints". The map points were
  // read from the stops FIRST, so a route with two ends and 55 steps printed one
  // straight chord. The capture here is synchronous: the renderer is handed its
  // list before it returns a promise.
  let seen = null;
  const { open } = makeOpenStub();
  const PE_LINE = loadPrintExport({ units: UnitsMetric, open,
    mapLeaflet: { renderPdfMapImage(points) { seen = points; return Promise.resolve('data:image/png;base64,AA'); } } });
  const mission = Object.assign({}, liveMission, {
    waypoints: [{ name: 'Trailhead', lat: 41.1, lon: -4.1 }, { name: 'Saddle', lat: 41.5, lon: -4.5 }],
    routeFeature: { geometry: { coordinates: [[-4.1, 41.1], [-4.2, 41.2], [-4.3, 41.3], [-4.5, 41.5]] } }
  });
  PE_LINE.openTripPackPdf(mission, {});
  assert(t, Array.isArray(seen) && seen.length === 4,
    'the map is drawn from the routed geometry (got ' + (seen ? seen.length : 'none') + ' points)');
  // …and a route that states no line still prints its stops.
  let plain = null;
  const PE_PLAIN = loadPrintExport({ units: UnitsMetric, open,
    mapLeaflet: { renderPdfMapImage(points) { plain = points; return Promise.resolve('data:image/png;base64,AA'); } } });
  PE_PLAIN.openTripPackPdf(Object.assign({}, liveMission, {
    waypoints: [{ name: 'Trailhead', lat: 41.1, lon: -4.1 }, { name: 'Saddle', lat: 41.5, lon: -4.5 }]
  }), {});
  assert(t, Array.isArray(plain) && plain.length === 2,
    'a route with no line still prints its two stops');
});

group('weather page: the forecast carries the hour-by-hour timeline', (t) => {
  const mission = Object.assign({}, liveMission, {
    weather: {
      location: 'Sierra',
      current: { condition: 'Sunny', temp: 22, wind: 5 },
      days: [{ label: 'Day 1', condition: 'Sunny', hi: 20, lo: 4,
        hours: [{ h: '06', t: 4, r: 5, g: 12 }, { h: '14', t: 20, r: 10, g: 30 }] }]
    }
  });
  const page = PE.pluginPagePayloads(mission).filter((p) => p.id === 'weather')[0];
  const html = page ? page.html : '';
  assert(t, /Hour by hour/.test(html), 'the hours section prints');
  assert(t, /06:00/.test(html) && /14:00/.test(html), 'with each hour\u2019s clock');
  assert(t, /4\u00b0C/.test(html) && /30 km\/h/.test(html), 'and its temperature and wind');
});

group('sky page: sun events and the lunar phase per trip day', (t) => {
  const lunarUtils = {
    lunarFrac: () => 0.5,
    lunarIllum: () => 98,
    lunarPhaseName: () => 'Full Moon',
    lunarGlyph: () => '\ud83c\udf15',
    lunarRiseSetForDate: () => ({ moonrise: '19:42', moonset: '06:11', approximate: true })
  };
  const tripTimeAdvisor = { sunTimesFor: () => ({ sunrise: 375, sunset: 1205, polarDay: false, polarNight: false }) };
  const mission = Object.assign({}, liveMission, {
    startDate: '2026-08-10T08:00:00Z', durationDays: 2,
    waypoints: [{ lat: 41.1, lon: -4.1, name: 'Start' }]
  });
  const PE_S = loadPrintExport({ units: UnitsMetric, lunarUtils, tripTimeAdvisor });
  const page = PE_S.pluginPagePayloads(mission).filter((p) => p.id === 'sky')[0];
  const html = page ? page.html : '';
  assert(t, /Sun & moon/.test(page ? page.title : ''), 'the sky page is titled');
  assert(t, /06:15/.test(html) && /20:05/.test(html), 'sunrise and sunset print as clocks');
  assert(t, /Full Moon/.test(html) && /98% lit/.test(html), 'the lunar phase prints');
  assert(t, /19:42/.test(html) && /06:11/.test(html), 'with the moon\u2019s rise and set');
  const count = (html.match(/class="gear-cell"/g) || []).length;
  assert(t, count >= 6, 'one row per trip day (2 days \u00d7 3 cells; got ' + count + ')');
  // Without the sky modules nothing is guessed.
  assert(t, !PE.pluginPagePayloads(mission).some((p) => p.id === 'sky'),
    'no sky modules \u2192 no sky page');
});

group('notes page: the trip\u2019s notes and the notebook', (t) => {
  let written = '';
  const { open, fakeWin } = makeOpenStub();
  fakeWin.document.write = (s) => { written = s; };
  loadPrintExport({ units: UnitsMetric, open }).openTripPackPdf(liveMission, {
    notes: { trip: 'Bring the <good> map.', notes: [{ emoji: '\ud83d\udcdd', text: 'Water at the pass', createdAt: '2026-08-10T09:00:00Z' }] }
  });
  assert(t, written.indexOf('Notes') > -1, 'the notes page is composed');
  assert(t, written.indexOf('Bring the &lt;good&gt; map.') > -1, 'the trip\u2019s notes print, escaped');
  assert(t, written.indexOf('Water at the pass') > -1, 'the notebook entry prints');
  let empty = '';
  const { open: open2, fakeWin: fw2 } = makeOpenStub();
  fw2.document.write = (s) => { empty = s; };
  loadPrintExport({ units: UnitsMetric, open: open2 }).openTripPackPdf(liveMission, { notes: null });
  assert(t, empty.indexOf('Trip notes') === -1, 'no notes payload \u2192 no trip-notes block');
});

// ── 2026-12-05: the tent blueprint, the map on the route page, one page each ─
// User request: "Move map to route page as well. divide plugins a bit better
// when we export them. perhaps a plugin means a new page? and the pitch guide
// plugin should be able to export a visual representation of the tent and
// direction as we do in the pitch guide full guide".
group('pitch page: the tent is drawn at its heading, with the wind', (t) => {
  const pitch = { score: 82, wind: 14, windDeg: 200, camp: '08:00' };
  const html = PE.buildPitchPageHtml(pitch);
  assert(t, /class="print-pitch-blueprint"/.test(html), 'the guide draws the shelter footprint');
  assert(t, /rotate\(20\)/.test(html), 'the tent turns to (wind + 180) degrees');
  assert(t, /rotate\(200\)/.test(html), 'and the compass arrow points where the wind comes from');
  assert(t, /Tent heading/.test(html) && /20\u00b0/.test(html), 'the heading prints as a fact too');
  assert(t, /aria-hidden="true" focusable="false"/.test(html),
    'the picture is decorative — the heading is stated in text');
  // A stored heading is the guide's own answer and outranks the derivation.
  const stored = PE.buildPitchPageHtml({ score: 70, heading: 305, windDeg: 125 });
  assert(t, /rotate\(305\)/.test(stored), 'a stored heading is used as-is');
  // Nothing to orient (no heading, no wind) → no invented picture.
  const bare = PE.buildPitchPageHtml({ score: 60 });
  assert(t, bare.indexOf('<div class="print-pitch-blueprint">') === -1,
    'no heading and no wind → no blueprint');
  assert(t, bare.indexOf('60 / 100') > -1, '…and the score still prints');
});

group('trip pack: the map prints on the ROUTE page, not in the summary', (t) => {
  const mission = Object.assign({}, liveMission, {
    waypoints: [{ lat: 41.1, lon: -4.1, name: 'Start' }, { lat: 41.5, lon: -4.5, name: 'End' }]
  });
  const dataUrl = 'data:image/png;base64,AAAA';
  const { open, fakeWin } = makeOpenStub();
  let written = '';
  fakeWin.document.write = (s) => { written = s; };
  const PE_M = loadPrintExport({ units: UnitsMetric, open, mapLeaflet: { renderPdfMapImage: () => Promise.resolve(dataUrl) } });
  PE_M.openTripPackPdf(mission, {});
  return new Promise((resolve) => {
    setTimeout(() => {
      assert(t, written.indexOf('data:image/png;base64,AAAA') > -1, 'the rendered map is in the document');
      const at = written.indexOf('print-map');
      const routeHead = written.indexOf('<h2>Route</h2>');
      assert(t, at > -1 && routeHead > -1 && at > routeHead,
        'the map sits on the Route page, after its heading');
      // and only once
      assert(t, written.split('data:image/png;base64,AAAA').length === 2,
        'the map is printed once, not in the summary and the route page');
      resolve();
    }, 20);
  });
});

group('trip pack: one plugin, one page — and no plugin twice', (t) => {
  const mission = Object.assign({}, liveMission, {
    timeline: [{ at: Date.parse('2026-08-10T07:30:00Z'), label: 'Trip started' }]
  });
  let written = '';
  const { open, fakeWin } = makeOpenStub();
  fakeWin.document.write = (s) => { written = s; };
  const PEW = loadPrintExport({ units: UnitsMetric, open });
  PEW.openTripPackPdf(mission, { gear: [{ name: 'Tent', category: 'sleep', weight: 1.2 }] });
  const pageOf = (heading) => {
    const at = written.indexOf('<h2>' + heading + '</h2>');
    if (at === -1) return '';
    const back = written.lastIndexOf('plugin-page', at);
    const next = written.indexOf('</div>', at);
    return back > -1 && next > at ? 'page' : '';
  };
  assert(t, pageOf('Timeline') === 'page', 'the log gets its own page');
  assert(t, pageOf('Gear Pack') === 'page', 'the gear pack gets its own page');
  assert(t, written.split('<h2>Gear Pack</h2>').length === 2,
    'and the gear list is NOT printed a second time on the summary');
  assert(t, written.indexOf('<h2>Gear Checklist</h2>') === -1,
    'the summary\u2019s own gear section stands down when the plugin prints it');
});

// ── Exposure contract ─────────────────────────────────────────────
group('exposure contract: window attach + GAS-include safe', (t) => {
  assert(t, typeof PE.buildReportHtml === 'function', 'buildReportHtml exported');
  assert(t, typeof PE.openTripReport === 'function', 'openTripReport exported');
  assert(t, typeof PE.openCalendarPdf === 'function', 'openCalendarPdf exported');
  const src = fs.readFileSync(path.join(__dirname, 'print-export.mjs'), 'utf8');
  assert(t, /window\.PrintExport\s*=/.test(src), 'attaches window.PrintExport');
  assert(t, !/^\s*import\s+/m.test(src), 'no ESM import statements (GAS include-pipeline safe)');
  assert(t, !/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements (GAS include-pipeline safe)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);