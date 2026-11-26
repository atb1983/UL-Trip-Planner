/**
 * js/route-details.tests.js — the shared "Details and Elevation" strip.
 * ============================================================================
 *
 * Covers the seam a SECOND surface will consume: the markup contract (ids,
 * classes, labels, tone), the stat formatting (units, the `~`/`+~` markers), the
 * elevation profile painter (full geometry, waypoint fallback, refusals), the
 * cursor API the map drives, and the mount/attach lifecycle (disclosure, stats,
 * destroy).
 *
 * Run with:    node js/route-details.tests.js
 */

'use strict';

const path = require('path');
const fs = require('fs');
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
  equal(actual, expected, msg) {
    this.assert(actual === expected, msg + ' (got ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(expected) + ')');
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

// ─── Minimal DOM ────────────────────────────────────────────────────────────
// Enough to exercise attach/mount and the profile painting: classList, ids,
// attributes, innerHTML (parsed the way the panel harness parses it), and the
// svg's own querySelector, so the cursor API reads back what it wrote.

function makeEl(tag) {
  const el = {
    tagName: (tag || 'div').toLowerCase(),
    _attrs: {}, _classes: new Set(), children: [], _listeners: {},
    parentNode: null,
    style: {},
    textContent: '',
    set className(v) {
      this._classes.clear();
      String(v || '').split(/\s+/).forEach((c) => { if (c) this._classes.add(c); });
    },
    get className() { return Array.from(this._classes).join(' '); },
    set innerHTML(v) {
      this._html = String(v == null ? '' : v);
      this.children = [];
      const seen = new Set();
      const tagMatches = this._html.match(/<[a-z0-9-]+[^>]*>/gi) || [];
      for (const raw of tagMatches) {
        const child = makeEl((raw.match(/^<([a-z0-9-]+)/i) || [])[1] || 'div');
        const cls = raw.match(/class="([^"]*)"/i);
        if (cls) cls[1].split(/\s+/).forEach((c) => child.classList.add(c));
        const idm = raw.match(/id="([^"]*)"/i);
        if (idm) child.setAttribute('id', idm[1]);
        const attrs = raw.match(/([a-z0-9-]+)="([^"]*)"/gi) || [];
        for (const a of attrs) {
          const i = a.indexOf('=');
          const name = a.slice(0, i);
          const value = a.slice(i + 1).replace(/"/g, '');
          if (name.toLowerCase() === 'style') {
            // Inline styles are a live object in a real DOM (the chart shows and
            // hides its cursor through it), so parse them into one.
            value.split(';').forEach((decl) => {
              const j = decl.indexOf(':');
              if (j > 0) child.style[decl.slice(0, j).trim()] = decl.slice(j + 1).trim();
            });
            continue;
          }
          child.setAttribute(name, value);
        }
        if (idm) seen.add(idm[1]);
        this.children.push(child);
      }
    },
    get innerHTML() { return this._html || ''; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] != null ? this._attrs[k] : null; },
    classList: {
      add(c) { el._classes.add(c); },
      remove(c) { el._classes.delete(c); },
      contains(c) { return el._classes.has(c); },
      toggle(c, force) {
        const on = force === undefined ? !el._classes.has(c) : !!force;
        if (on) el._classes.add(c); else el._classes.delete(c);
        return on;
      }
    },
    appendChild(n) { n.parentNode = this; this.children.push(n); return n; },
    removeChild(n) { this.children = this.children.filter((c) => c !== n); return n; },
    addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
    removeEventListener(t, fn) {
      const l = this._listeners[t] || [];
      const i = l.indexOf(fn);
      if (i >= 0) l.splice(i, 1);
    },
    listenerCount(t) { return (this._listeners[t] || []).length; },
    fire(t, ev) { (this._listeners[t] || []).slice().forEach((fn) => fn(ev || {})); },
    querySelector(sel) { return this._find(sel, false); },
    querySelectorAll(sel) { return this._find(sel, true); },
    _matches(sel) {
      const clean = sel.replace(/:[a-z-]+/gi, '');
      if (clean.startsWith('#')) return this._attrs.id === clean.slice(1);
      if (clean.startsWith('.')) return this._classes.has(clean.slice(1));
      if (clean.startsWith('[')) return this._attrs[clean.slice(1, -1).split('=')[0]] != null;
      return this.tagName === clean.toLowerCase();
    },
    _find(sel, all) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (ch._matches && ch._matches(sel)) { if (all) out.push(ch); else return ch; }
          const r = walk(ch);
          if (!all && r) return r;
        }
        return all ? out : null;
      };
      return walk(this);
    }
  };
  return el;
}

/** Load the module + the shared helpers it imports, in one vm scope. */
function loadModule(overrides) {
  overrides = overrides || {};
  const win = {
    globalT: overrides.globalT || null,
    Units: overrides.Units || null,
    addEventListener() {},
    removeEventListener() {},
    setTimeout
  };
  const sandbox = {
    window: win,
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    document: overrides.document || null,
    setTimeout, clearTimeout,
    Date, Math, isNaN, isFinite, JSON, parseFloat, parseInt
  };
  vm.createContext(sandbox);
  const strip = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8')
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^export /gm, '');
  // The helper module first (its export-stripped names become the bindings the
  // details module's import would have provided), then the module itself.
  // The module imports the shared helpers under `_rd*` aliases; stripping the
  // import leaves those bindings undefined, so BOTH sources are evaluated in one
  // scope and the aliases are recreated the way the import would have provided
  // them (same posture as src/panels/MapPanel.tests.js).
  const aliasShim = '\nvar _rdEsc = esc, _rdT = t, _rdFmtDuration = fmtDuration,'
    + ' _rdFmtDist = fmtRouteDist, _rdFmtElev = fmtRouteElev, _rdHaversine = haversineKm,'
    + ' _rdComputeRouteStats = computeRouteStats, _rdStatsAreEstimated = routeStatsAreEstimated,'
    + ' _rdStatsSource = routeStatsSource;\n';
  sandbox.__helpers = null;
  sandbox.__details = null;
  vm.runInContext(strip('route-ui-helpers.mjs')
    + aliasShim
    + strip('route-details.mjs')
    + '\n__helpers = { esc, t, fmtDuration, fmtRouteDist, fmtRouteElev, haversineKm, computeRouteStats, routeStatsAreEstimated, routeStatsSource };'
    + '\n__details = { DETAILS_IDS, ELEVATION_VIEWBOX, statValues, statsFromRoute, buildRouteDetailsHtml, elevationEmptyHtml,'
    + ' paintRouteStats, elevationSeries, paintElevationProfile, showElevationCursor, hideElevationCursor, attachRouteDetails, mountRouteDetails };'
    , sandbox);
  return { win, h: sandbox.__helpers, rd: sandbox.__details };
}

/** A route geometry with per-vertex elevation: 3 legs of ~11 km, rising. */
function sampleCoords() {
  const coords = [];
  for (let i = 0; i <= 10; i++) coords.push([-3 + i * 0.1, 40 + i * 0.05, 400 + i * 12]);
  return coords;
}

async function runTests() {
  const tester = new SimpleTester();

  // ── 1. The module's contract with the shell ───────────────────────────────
  await tester.group('module contract: ESM exports, no new global, no include-pipeline deps', (t) => {
    const src = fs.readFileSync(path.join(__dirname, 'route-details.mjs'), 'utf8');
    t.assert(/export function buildRouteDetailsHtml/.test(src) && /export function paintElevationProfile/.test(src)
      && /export function mountRouteDetails/.test(src) && /export const DETAILS_IDS/.test(src),
      'the strip is exported as named ESM bindings (a panel can import it)');
    // AGENTS §4.6/§8: the sanctioned-bridge list is closed, and
    // `npm run audit:window-namespace:gate-repo` fails on a new `window.X =`.
    // A consumer imports this module instead.
    t.assert(!/window\.[A-Za-z_$][\w$]*\s*=/.test(src),
      'the seam adds no window global (ESM import only)');
    t.assert(!/globalT|window\.globalT/.test(src),
      'i18n goes through the shared RouteUiHelpers.t seam, not a second global lookup');
    const shell = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'index-shell.html'), 'utf8');
    t.assert(/<script type="module" src="\/js\/route-details\.mjs"><\/script>/.test(shell),
      'the shell carries the module in its module block (imported by the panels that render it)');
  });

  // ── 2. Stat formatting ───────────────────────────────────────────────────
  await tester.group('statValues: units, markers and honest placeholders', (t) => {
    const { rd } = loadModule();
    const v = rd.statValues({ km: 46.1, durationSec: 33180, ascentM: 202, descentM: 180 });
    t.equal(v.distance, '46.1 km', 'distance goes through the shared unit formatter');
    t.equal(v.duration, '~9h 13m', 'a route duration is marked as a modelled pace');
    t.equal(v.ascent, '+202 m', 'ascent carries its direction');
    t.equal(v.descent, '180 m', 'descent is magnitude only (the ascent already carries the sign)');

    const est = rd.statValues({ km: 12.4, durationSec: 7200, ascentM: 310, descentM: 250, ascentEstimated: true, descentEstimated: true });
    t.equal(est.ascent, '+~310 m', 'an estimated ascent says so');
    t.equal(est.descent, '~250 m', 'a derived descent says so');

    const empty = rd.statValues(null);
    t.equal(empty.distance, '--', 'no stats → the distance placeholder');
    t.equal(empty.duration, '-- hrs', 'no stats → the duration placeholder');
    t.equal(empty.ascent, '+-- m', 'no stats → the ascent placeholder');
    t.equal(empty.descent, '-- m', 'no stats → the descent placeholder');

    const partial = rd.statValues({ km: 5, durationSec: 0, ascentM: NaN });
    t.equal(partial.distance, '5.0 km', 'a known distance still renders');
    t.equal(partial.duration, '-- hrs', 'a zero duration is NOT printed as 0m');
    t.equal(partial.ascent, '+-- m', 'a non-finite ascent keeps its placeholder (never a fabricated 0)');
  });

  await tester.group('statValues: the unit preference is honoured', (t) => {
    const { rd } = loadModule({
      Units: {
        formatDistance: (km, o) => (o && o.inKm ? km.toFixed(2) + ' KM' : km + ' KM'),
        formatElevation: (m) => Math.round(m) + ' M'
      }
    });
    const v = rd.statValues({ km: 3.456, durationSec: 3600, ascentM: 100, descentM: 40 });
    t.equal(v.distance, '3.46 KM', 'distance formatting comes from Units (the app preference)');
    t.equal(v.ascent, '+100 M', 'elevation formatting comes from Units too');
    t.equal(v.descent, '40 M', 'and so does the descent');
  });

  await tester.group('statsFromRoute: canonical numbers + provenance', (t) => {
    const { rd } = loadModule();
    const calculated = rd.statsFromRoute({
      distance: 12, ascent: 300, descent: 280, duration: 14400,
      waypoints: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }],
      routeFeature: { geometry: { coordinates: sampleCoords() } }
    });
    t.equal(calculated.km, 12, 'the saved distance is the canonical one');
    t.equal(calculated.ascentM, 300, 'the saved ascent is used');
    t.equal(calculated.ascentEstimated, false, 'a route with a real line is not marked estimated');

    const estimate = rd.statsFromRoute({
      waypoints: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }]
    });
    t.assert(estimate.km > 0, 'a straight-line distance is derived when no line exists');
    t.equal(estimate.ascentEstimated, true, 'and it is marked estimated so the cell says so');
  });

  // ── 3. Markup ────────────────────────────────────────────────────────────
  await tester.group('buildRouteDetailsHtml: ids, labels, tone and order', (t) => {
    const { rd } = loadModule();
    const html = rd.buildRouteDetailsHtml({
      stats: { km: 46.1, durationSec: 33180, ascentM: 202, descentM: 180 },
      titleField: { value: 'Green Valley Loop', placeholder: 'Route title…' }
    });
    t.assert(/class="mp-details collapsed" id="mp-details"/.test(html),
      'the strip ships collapsed by default (the shipping map behaviour)');
    t.assert(/id="mp-details-header"/.test(html) && /id="mp-details-body"/.test(html) && /id="mp-elevation-chart"/.test(html),
      'header, body and chart host keep their canonical ids');
    t.assert(/<div class="mp-details-body" id="mp-details-body">[\s\S]{0,2500}?<div class="mp-preview-stats"/.test(html),
      'the title row and stats sit inside the body');
    t.assert(/<div class="mp-route-head" id="mp-route-head">[\s\S]{0,600}?<div class="mp-preview-stats"/.test(html),
      'the title row is above the stats row');
    t.assert(/<div class="mp-preview-stats"[\s\S]{0,3500}?<div class="mp-elevation-chart" id="mp-elevation-chart">/.test(html),
      'the elevation chart is below the stats row');
    t.assert(/id="mp-preview-dist"/.test(html) && /id="mp-preview-dur"/.test(html)
      && /id="mp-preview-elev"/.test(html) && /id="mp-preview-desc"/.test(html),
      'the four canonical stat-cell ids are rendered');
    t.assert(/class="mp-stat-val accent" id="mp-preview-dist"/.test(html)
      && /class="mp-stat-val green" id="mp-preview-elev"/.test(html)
      && /class="mp-stat-val pink" id="mp-preview-desc"/.test(html),
      'each cell keeps its tone class (accent / green / pink)');
    t.assert(/>46.1 km</.test(html) && />\+202 m</.test(html) && />180 m</.test(html),
      'the cells render the painted values (not just placeholders)');
    t.assert(/data-i18n="panel.map.distance"/.test(html) && /data-i18n="panel.map.descent"/.test(html),
      'the labels carry their i18n keys so a language switch re-renders them');
    t.assert(/class="mp-stat-val" id="mp-preview-dur">~9h 13m</.test(html),
      'the duration cell takes the idle (non-tone) class');
    t.assert(/aria-controls="mp-details-body"/.test(html) && /aria-expanded="false"/.test(html),
      'the disclosure is a real button wired to the body it controls');
    t.assert(/value="Green Valley Loop"/.test(html), 'the title field renders the supplied value');
    t.assert(/id="mp-elevation-empty"/.test(html), 'the honest empty state ships inside the chart host');

    const noTitle = rd.buildRouteDetailsHtml({ titleField: false });
    t.assert(noTitle.indexOf('mp-route-title-input') === -1, 'titleField:false omits the title row');
    const custom = rd.buildRouteDetailsHtml({ ids: { root: 'rd-root', chart: 'rd-chart' }, collapsed: false });
    t.assert(/id="rd-root" class="mp-details"/.test(custom) || /class="mp-details" id="rd-root"/.test(custom),
      'ids can be overridden (a second surface does not have to reuse the map ids)');
    t.assert(/id="rd-chart"/.test(custom) && !/collapsed/.test(custom.split('id="rd-root"')[1].slice(0, 60)),
      'an override keeps the rest of the contract and can start expanded');
    t.assert(/aria-expanded="true"/.test(custom), 'the expanded state is reflected on the disclosure');
  });

  await tester.group('buildRouteDetailsHtml escapes every dynamic value', (t) => {
    const { rd } = loadModule();
    const html = rd.buildRouteDetailsHtml({
      titleField: { value: '"><img src=x onerror=alert(1)>', placeholder: '"quoted"' }
    });
    t.assert(html.indexOf('<img') === -1, 'a title cannot inject markup');
    t.assert(/value="&quot;&gt;&lt;img/.test(html), 'the title value is attribute-escaped');
    t.assert(!/placeholder=""quoted""/.test(html), 'the placeholder is escaped too');
  });

  // ── 4. The profile ───────────────────────────────────────────────────────
  await tester.group('paintElevationProfile: geometry profile with waypoint markers', (t) => {
    const { rd } = loadModule();
    const chart = makeEl('div');
    const series = rd.paintElevationProfile(chart, {
      coords: sampleCoords(),
      waypoints: [
        { lat: 40, lon: -3, type: 'origin' },
        { lat: 40.25, lon: -3.5, type: 'dest' }
      ]
    });
    t.assert(series !== null, 'a geometry with per-vertex elevation paints a profile');
    t.equal(series.source, 'geometry', 'the full ORS geometry is the preferred source');
    t.assert(series.totalKm > 0 && series.minE === 400 && series.maxE === 520,
      'min/max/total come from the real vertices');
    t.equal(series.markers.length, 2, 'both waypoints get a dot on the profile');
    const svg = chart.innerHTML;
    t.assert(/<svg viewBox="0 0 800 130"/.test(svg), 'the chart SVGs into the canonical viewBox');
    t.assert(/id="mp-elev-svg"/.test(svg) && /id="mp-elev-cursor"/.test(svg)
      && /id="mp-elev-tooltip"/.test(svg) && /id="mp-elev-tooltip-text"/.test(svg),
      'the cursor + tooltip ids the map drives are part of the painted chart');
    t.assert(/class="mp-elev-wp-dot"/.test(svg), 'waypoint dots are drawn');
    t.assert(/520m/.test(svg) && /400m/.test(svg), 'the max/min labels carry the real elevations');
    t.assert(/km</.test(svg), 'the total distance label is on the chart');
    t.assert(series.markers[0].color.indexOf('--success') !== -1
      && series.markers[1].color.indexOf('--mp-dest') !== -1,
      'the origin/destination dots keep their role colours');
  });

  await tester.group('paintElevationProfile: refusals and the waypoint-only fallback', (t) => {
    const { rd } = loadModule();
    // Geometry without elevation → fall through to the waypoints.
    const geometryNoZ = [[-3, 40], [-3.1, 40.1], [-3.2, 40.2]];
    const chart = makeEl('div');
    const wps = [
      { lat: 40, lon: -3, elev: 400, type: 'origin' },
      { lat: 40.1, lon: -3.1, elev: 460 },
      { lat: 40.2, lon: -3.2, elev: 430, type: 'dest' }
    ];
    const fallback = rd.paintElevationProfile(chart, { coords: geometryNoZ, waypoints: wps });
    t.equal(fallback.source, 'waypoints', 'a geometry without elevation falls back to the waypoints');
    t.equal(fallback.markers.length, 0, 'the waypoint fallback draws no extra dots (they ARE the series)');
    t.assert(/<path d="M/.test(chart.innerHTML), 'the fallback still draws a real profile');

    // One elevation value is not a profile.
    const one = makeEl('div');
    t.equal(rd.paintElevationProfile(one, { waypoints: [{ lat: 40, lon: -3, elev: 400 }, { lat: 40.1, lon: -3.1 }] }), null,
      'a single real elevation is refused (never drawn through invented zeroes)');
    t.assert(/id="mp-elevation-empty"/.test(one.innerHTML), 'and the honest empty state is shown');

    // A stale chart is not left up when the data disappears.
    const stale = makeEl('div');
    rd.paintElevationProfile(stale, { coords: sampleCoords() });
    t.assert(/mp-elev-svg/.test(stale.innerHTML), 'precondition: a profile is painted');
    t.equal(rd.paintElevationProfile(stale, { waypoints: [] }), null, 'clearing the data returns null');
    t.assert(stale.innerHTML.indexOf('mp-elev-svg') === -1 && /mp-elevation-empty/.test(stale.innerHTML),
      'and the stale profile is replaced by the empty state (no phantom line)');
  });

  await tester.group('elevationSeries is pure and never fabricates', (t) => {
    const { rd } = loadModule();
    t.equal(rd.elevationSeries({}), null, 'no data → null');
    t.equal(rd.elevationSeries({ coords: [[-3, 40, 100]] }), null, 'one vertex → null');
    t.equal(rd.elevationSeries({ waypoints: [{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }] }), null,
      'waypoints without elevation → null');
    const s = rd.elevationSeries({ coords: sampleCoords() });
    t.equal(s.cumDists.length, 11, 'one cumulative distance per usable vertex');
    t.equal(s.cumDists[0], 0, 'the profile starts at 0 km');
    t.assert(s.cumDists[10] === s.totalKm, 'and ends at the total');
  });

  await tester.group('the map drives the profile cursor by distance', (t) => {
    const { rd } = loadModule();
    const chart = makeEl('div');
    const series = rd.paintElevationProfile(chart, { coords: sampleCoords() });
    const cursor = chart.querySelector('#mp-elev-cursor');
    t.equal(cursor.style.display, 'none', 'the cursor starts hidden');
    t.equal(rd.showElevationCursor(chart, series.totalKm / 2), true, 'a distance positions the cursor');
    t.equal(cursor.style.display, '', 'the cursor becomes visible');
    const midX = parseFloat(cursor.getAttribute('x1'));
    t.assert(midX > 24 && midX < 776, 'the cursor lands inside the plot area (x=' + midX + ')');
    t.assert(chart.querySelector('#mp-elev-tooltip-text').textContent.indexOf('km') !== -1,
      'the tooltip names the distance');
    const text = chart.querySelector('#mp-elev-tooltip-text').textContent;
    t.assert(/^\d+ km$/.test(text), 'the map-driven cursor shows distance only (got ' + text + ')');
    t.equal(rd.showElevationCursor(chart, series.totalKm), true, 'the end of the route is a valid position');
    t.equal(parseFloat(cursor.getAttribute('x1')), 776, 'and it clamps to the plot edge');
    t.equal(rd.hideElevationCursor(chart), false, 'hiding reports false');
    t.equal(cursor.style.display, 'none', 'and the cursor is hidden again');
    // No series painted → nothing to drive.
    const blank = makeEl('div');
    blank.innerHTML = '<line id="mp-elev-cursor"></line><rect id="mp-elev-tooltip"></rect><text id="mp-elev-tooltip-text"></text>';
    t.equal(rd.showElevationCursor(blank, 3), false, 'without a painted series the cursor refuses to move');
  });

  // ── 5. Attach / mount ────────────────────────────────────────────────────
  await tester.group('mountRouteDetails: build + paint + disclosure lifecycle', (t) => {
    const { rd } = loadModule();
    const host = makeEl('div');
    const handle = rd.mountRouteDetails(host, {
      stats: { km: 12.4, durationSec: 7200, ascentM: 310, descentM: 250 },
      coords: sampleCoords(),
      titleField: { value: 'Test loop' }
    });
    t.assert(handle !== null, 'mount returns a handle');
    t.assert(host.querySelector('#mp-details') !== null, 'the strip is in the host');
    t.equal(host.querySelector('#mp-preview-dist').textContent, '12.4 km', 'the stats were painted at mount');
    t.assert(/mp-elev-svg/.test(host.querySelector('#mp-elevation-chart').innerHTML),
      'the profile was painted at mount');
    t.equal(handle.series() !== null, true, 'the handle reports the painted series');

    // Disclosure
    t.equal(handle.isCollapsed(), true, 'the strip starts collapsed (shipping default)');
    host.querySelector('#mp-details-header').fire('click');  // the header owns the hit area
    t.equal(handle.isCollapsed(), false, 'clicking the header expands it');
    t.equal(host.querySelector('#mp-details-collapse-btn').getAttribute('aria-expanded'), 'true',
      'and the disclosure reports its state');
    handle.setCollapsed(true);
    t.equal(handle.isCollapsed(), true, 'setCollapsed is authoritative');
    t.equal(host.querySelector('#mp-details-collapse-btn').getAttribute('aria-expanded'), 'false',
      'and keeps aria-expanded in sync');

    // Stats / profile updates
    handle.paintStats({ km: 3, durationSec: 3600, ascentM: 10, descentM: 5 });
    t.equal(host.querySelector('#mp-preview-dist').textContent, '3.0 km', 'paintStats rewrites the cells');
    t.equal(handle.paintStats(null), true, 'null restores the placeholders');
    t.equal(host.querySelector('#mp-preview-dist').textContent, '--', 'and the cells read --');
    t.equal(handle.paintStats(undefined), true, 'undefined behaves like null (no route → placeholders)');

    t.equal(handle.paintElevation({ coords: null }), null, 'paintElevation reports the empty state');
    t.equal(handle.series(), null, 'and the handle knows there is no series');
    t.equal(handle.showCursor(4), false, 'driving the cursor without a profile is a no-op');
  });

  await tester.group('attachRouteDetails: one handle per strip, destroy unhooks', (t) => {
    const { rd } = loadModule();
    const host = makeEl('div');
    host.innerHTML = rd.buildRouteDetailsHtml({});
    const handle = rd.attachRouteDetails(host, {});
    t.assert(handle !== null, 'attach finds an already-rendered strip');
    const header = host.querySelector('#mp-details-header');
    t.equal(header.listenerCount('click'), 1, 'the header is wired exactly once');
    handle.destroy();
    t.equal(header.listenerCount('click'), 0, 'destroy removes the listener it added');
    t.equal(rd.attachRouteDetails(null, {}), null, 'attach without a host is null (never throws)');
    t.equal(rd.mountRouteDetails(null, {}), null, 'mount without a host is null');
  });

  // A consumer that persists the disclosure (the Saved Routes preview) is told
  // about USER toggles only — a programmatic setCollapsed must stay silent, or
  // restoring the saved state would immediately re-save it.
  await tester.group('onToggle reports user disclosure changes only', (t) => {
    const { rd } = loadModule();
    const host = makeEl('div');
    const seen = [];
    const h = rd.mountRouteDetails(host, {
      stats: { km: 10, durationSec: 3600, ascentM: 100, descentM: 90 },
      onToggle: (collapsed) => seen.push(collapsed),
    });
    t.assert(!!h, 'the strip mounts with an onToggle consumer');
    t.equal(h.isCollapsed(), true, 'it starts collapsed (the default)');
    host.querySelector('#mp-details-header').fire('click');
    t.equal(seen.join(','), 'false', 'expanding reports false (not collapsed)');
    host.querySelector('#mp-details-header').fire('click');
    t.equal(seen.join(','), 'false,true', 'collapsing reports true');
    h.setCollapsed(false);
    t.equal(seen.join(','), 'false,true', 'a PROGRAMMATIC setCollapsed reports nothing');
    h.destroy();
    host.querySelector('#mp-details-header').fire('click');
    t.equal(seen.join(','), 'false,true', 'after destroy the consumer is no longer called');
    // A throwing consumer cannot break the strip's own disclosure.
    const host2 = makeEl('div');
    const h2 = rd.mountRouteDetails(host2, { onToggle: () => { throw new Error('boom'); } });
    host2.querySelector('#mp-details-header').fire('click');
    t.equal(h2.isCollapsed(), false, 'a throwing onToggle still toggles the strip');
  });

  await tester.group('onToggleClick replaces the chevron button behaviour', (t) => {
    const { rd } = loadModule();
    const host = makeEl('div');
    const clicks = [];
    const h = rd.mountRouteDetails(host, {
      stats: { km: 10, durationSec: 3600, ascentM: 100, descentM: 90 },
      collapsed: true,
      onToggleClick: function () { clicks.push('page'); }
    });
    t.assert(!!h, 'the strip mounts with an onToggleClick consumer');
    t.equal(h.isCollapsed(), true, 'it starts collapsed');
    var btn = host.querySelector('#mp-details-collapse-btn');
    btn.fire('click');
    t.assert(JSON.stringify(clicks) === JSON.stringify(['page']),
      'the chevron button calls onToggleClick instead of toggling the inline strip');
    t.equal(h.isCollapsed(), true, 'the inline strip stays collapsed (button no longer toggles it)');
    host.querySelector('#mp-details-header').fire('click');
    t.equal(h.isCollapsed(), false, 'the header bar still toggles the inline strip');
    t.assert(JSON.stringify(clicks) === JSON.stringify(['page']),
      'onToggleClick is not fired by the header bar');
  });


  await tester.group('the chart hooks are the consumer seam (map hover ↔ profile)', async (t) => {
    const { rd } = loadModule();
    const host = makeEl('div');
    const seen = [];
    let ended = 0;
    const handle = rd.mountRouteDetails(host, {
      coords: sampleCoords(),
      onHoverPoint: (pt) => seen.push(pt),
      onHoverEnd: () => { ended++; },
      onClickPoint: (pt) => seen.push(['click', pt])
    });
    // The chart wires its listeners on a 20ms defer (the svg must exist first).
    await new Promise((r) => setTimeout(r, 40));
    const svg = host.querySelector('#mp-elev-svg');
    t.assert(svg.listenerCount('mousemove') === 1, 'the profile wires its own hover');
    // Drive a hover through the real handler: an svg with a viewBox-identity CTM.
    svg.createSVGPoint = () => ({
      x: 0, y: 0,
      matrixTransform() { return { x: this.x, y: this.y }; }
    });
    svg.getScreenCTM = () => ({ inverse: () => ({}) });
    svg.fire('mousemove', { clientX: 400, clientY: 60 });
    t.equal(seen.length, 1, 'the consumer is told which point is under the cursor');
    t.assert(typeof seen[0].lat === 'number' && typeof seen[0].lon === 'number',
      'the point carries the map coordinate (so the map can drop a marker)');
    t.assert(seen[0].km > 0 && seen[0].elev > 0, 'and its distance + elevation');
    // Outside the plot area → the consumer clears its marker.
    svg.fire('mousemove', { clientX: 2, clientY: 60 });
    t.equal(ended, 1, 'leaving the plot area ends the hover');
    svg.fire('click', { clientX: 400, clientY: 60 });
    t.equal(seen.length, 2, 'a tap on the profile reports a point (click)');
    t.equal(seen[1][0], 'click', 'tagged as a click');
    t.assert(seen[1][1] && typeof seen[1][1].lat === 'number', 'the tap carries the map coordinate too');
    svg.fire('mouseleave', {});
    t.equal(ended, 2, 'mouseleave ends the hover too');
    handle.destroy();
  });

  await tester.group('a throwing consumer cannot break the strip', async (t) => {
    const { rd } = loadModule();
    const host = makeEl('div');
    rd.mountRouteDetails(host, {
      coords: sampleCoords(),
      onHoverPoint: () => { throw new Error('consumer exploded'); },
      onProfile: () => { throw new Error('consumer exploded'); }
    });
    await new Promise((r) => setTimeout(r, 40));
    const svg = host.querySelector('#mp-elev-svg');
    t.assert(svg !== null, 'the chart still painted (onProfile threw during paint)');
    svg.createSVGPoint = () => ({ x: 0, y: 0, matrixTransform() { return { x: this.x, y: this.y }; } });
    svg.getScreenCTM = () => ({ inverse: () => ({}) });
    svg.fire('mousemove', { clientX: 400, clientY: 60 });
    t.assert(host.querySelector('#mp-elev-tooltip-text').textContent.indexOf('km') !== -1,
      'and the hover tooltip still paints after the consumer threw');
  });

  const ok = tester.report();
  if (!ok) process.exit(1);
}

runTests();
