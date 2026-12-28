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

/**
 * Read a source file for structural assertions.
 *
 * The regexes below are written with `\n`, so on a CRLF working tree two
 * assertions silently failed while the behavior they pin was correct
 * (measured: normalizing the reads takes this suite from 373/2 to 375/0 with
 * nothing else changed). Normalizing here — once, for every read — keeps the
 * assertions readable and the gate honest. Same helper as panel-content.tests.js.
 */
const readSrc = (file, enc = 'utf8') => fs.readFileSync(file, enc).replace(/\r\n/g, '\n');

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
const mjsSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.mjs'), 'utf8');
// The shared route-UI seam this panel delegates its stats vocabulary AND its
// step list to (js/route-ui-helpers.mjs).
const helpersSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
// Route actions (context menu + action methods + PDF/map helpers) now live in a
// real ESM module (js/route-actions.mjs). The panel only forwards to it, so the
// menu-internal contract is asserted against the module source.
const routeActionsSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'route-actions.mjs'), 'utf8');
// Shared elevation helpers (js/elevation-profile.mjs). `.mjs` is ESM in
// plain Node, so load it via a vm sandbox (window attach) instead of require().
function loadElevationProfile() {
  const src = readSrc(path.join(__dirname, '..', '..', 'js', 'elevation-profile.mjs'), 'utf8');
  const win = {};
  const sb = { console: console, window: win, module: { exports: {} } };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.ElevationProfile;
}
const ElevationProfile = loadElevationProfile();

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
    // Shared elevation helpers (js/elevation-profile.mjs) — the panel
    // delegates extraction/sampling to window.ElevationProfile.
    ElevationProfile: ElevationProfile,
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
    // Exactly FOUR imports, all shared seams taken by name rather than as
    // second copies or window bridges (AGENTS §4.6): the Details-and-Elevation
    // strip the Map panel mounts (js/route-details.mjs), the ONE "open the
    // designer with this route" journey (js/route-actions.mjs) that the row
    // menu's 🧭 Use in a Trip runs too, the saved-place store
    // (src/services/PoiStore.mjs) whose POIs the preview map now draws, and the
    // PURE place-file parser/serialiser (src/services/PoiFile.mjs) its import
    // and export doors run. Any OTHER import is still a regression.
    const imports = mjsSrc.match(/^\s*import\s+.*$/gm) || [];
    t.assert(imports.length === 4, 'exactly four import statements (got ' + imports.length + ')');
    t.assert(String(imports[0] || '').trim() === "import { mountRouteDetails as _rdMount, statsFromRoute as _rdStatsFromRoute } from '/js/route-details.mjs';",
      'the first is the shared route-details strip seam (the Map panel\'s own component)');
    t.assert(String(imports[1] || '').trim() === "import { planTripWithRoute as _planTripWithRoute } from '/js/route-actions.mjs';",
      'the second is the shared plan-trip journey (the row menu\'s Use in a Trip seam)');
    t.assert(String(imports[2] || '').trim() === "import { getPoiStore } from '/js/services/PoiStore.mjs';",
      'the third is the saved-place store the preview reads its POIs from (never its cache key)');
    t.assert(String(imports[3] || '').trim() === "import { parsePoiText, toGeoJson, poiKey, POI_FILE_MAX_BYTES } from '/js/services/PoiFile.mjs';",
      'the fourth is the pure place-file seam the import/export doors share');
    t.assert(/window\.SavedRoutesPanel\s*=/.test(mjsSrc), 'window contract exported');
    t.assert(/saveRoute:\s*saveRoute/.test(mjsSrc), 'saveRoute exposed on API');
    t.assert(/PluginEventBus\.emit\('saved-routes', 'data:updated'/.test(mjsSrc), 'emits data:updated after save');
  });

  await tester.group('SavedRoutesPanel: route-create entry points', (t) => {
    // The old sheet-head "New Route" pill (#sr-new-btn) and the head "⋯"
    // overflow (#sr-actions-overflow) were removed (user request) — the
    // in-body bottom "＋ New Route" (#sr-create-route) + the empty-state CTA
    // are the remaining draw-mode entry points. The obsolete sidebar
    // #sr-new-course-btn must stay gone.
    t.assert(!/sr-new-course-btn/.test(mjsSrc), 'no sr-new-course-btn markup or wiring remains in the panel');
    t.assert(!/id="sr-new-btn"/.test(mjsSrc), 'sheet-head New Route pill removed');
    t.assert(!/id="sr-actions-overflow"/.test(mjsSrc), 'sheet-head ⋯ overflow trigger removed');
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(!/sr-new-course-btn/.test(cssSrc), 'no sr-new-course-btn CSS rules remain');
    const i18nSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(!/savedRoutes\.createNew/.test(i18nSrc), 'unused panel.savedRoutes.createNew i18n key removed');
    // The canonical entry points that remain must still wire draw mode.
    t.assert(/id="sr-create-route"/.test(mjsSrc) && /sr-empty-create/.test(mjsSrc),
      'bottom ＋ New Route button + empty-state CTA remain as draw-mode entry points');
  });

  await tester.group('SavedRoutesPanel: sidebar-footer "New Route" button', (t) => {
    // The create action is the sidebar's FOOTER (user request): the last child
    // of .sr-sidebar-content — a sibling AFTER the scrollable #sr-course-list,
    // never a child of it — so a short route list no longer leaves it riding
    // up under the last row. It is hidden only while the no-results state owns
    // the rail, and wires into draw mode via _enterDrawMode.
    t.assert(/id="sr-create-route"/.test(mjsSrc),
      'sr-create-route button markup present');
    t.assert(/querySelector\('#sr-create-route'\)/.test(mjsSrc) &&
      /_enterDrawMode\(\)/.test(mjsSrc),
      'sr-create-route button is wired to enter draw mode');
    // The footer must sit OUTSIDE the list render path: the builder closes
    // #sr-course-list before emitting it, and _renderSearchList never
    // re-creates it inside listHtml.
    t.assert(/html \+= '<\/div>';\n    \}\n\n    \/\/ Sidebar footer[\s\S]{0,700}?id="sr-create-route"/.test(mjsSrc),
      'the footer button is emitted after the course list closes (sibling, not child)');
    t.assert(!/listHtml \+= '<button[^']*sr-create-route/.test(mjsSrc),
      'a list swap never rebuilds the footer button (it stays mounted)');
    t.assert(/footerCreate\.hidden = filtered\.length === 0;/.test(mjsSrc),
      'the footer follows the result count instead of living in the list');
    t.assert(/\(filtered\.length === 0 \? ' hidden' : ''\)/.test(mjsSrc),
      'the builder ships the same hidden state on first paint');
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-create-route-btn\s*\{/.test(cssSrc),
      'sr-create-route-btn has styling rules');
    // App-consistent visuals (user request): the canonical .ul-cta--solid CTA
    // carries the look — no panel-local accent-blue background, no sticky
    // chrome; the panel rule only holds its place in the column.
    t.assert(/class="ul-cta ul-cta--solid sr-create-route-btn" id="sr-create-route"/.test(mjsSrc),
      'the footer CTA uses the canonical .ul-cta--solid system');
    t.assert(!/background: var\(--accent-blue, #3b82f6\)/.test(cssSrc)
      && !/position: sticky/.test(cssSrc),
      'no panel-local blue background or sticky pinning remains');
    t.assert(/\.sr-create-route-btn \{[\s\S]*?flex: 0 0 auto;[\s\S]*?justify-content: center;/.test(cssSrc),
      'the panel rule only positions the footer (flex item, centered label)');
  });

  await tester.group('SavedRoutesPanel: course sparkline is real elevation (no fabricated bars)', (t) => {
    // The 10-bar course-item sparkline must be sampled from the route's real
    // elevation points (routeFeature geometry z-values) — never seeded-random.
    t.assert(/function _extractElevationPoints/.test(mjsSrc),
      'real elevation-point extraction helper present');
    t.assert(!/seed \* 9301/.test(mjsSrc),
      'seeded-random sparkline fabrication gone');
    t.assert(/if \(!pts \|\| pts\.length < 2\) return '';/.test(mjsSrc),
      'sparkline omitted when the route has no elevation data');
  });

  await tester.group('SavedRoutesPanel: course row polyline preview (real geometry)', (t) => {
    // Each course row renders a small SVG polyline thumbnail drawn from the
    // route's REAL coordinates — the saved ORS polyline when present, else
    // the waypoints. No fabricated shapes; omitted when <2 valid points.
    t.assert(/function _routePreviewPoints/.test(mjsSrc),
      'coordinate-collection helper present');
    t.assert(/function _buildRoutePreview/.test(mjsSrc),
      'polyline preview builder present');
    t.assert(/_buildRoutePreview\(route\) \+/.test(mjsSrc),
      'course item renders the polyline preview');
    // Geometry preference: saved ORS coordinates first, waypoints fallback.
    // Array.isArray guard exists only in _routePreviewPoints (the map
    // preview's _drawPreviewRoute uses a bare `|| []` read).
    t.assert(/Array\.isArray\(feat\.geometry\.coordinates\)/.test(mjsSrc),
      'prefers the saved ORS route geometry when present');
    t.assert(/waypoints \|\| \[\]/.test(mjsSrc) && /wp\.lat !== 'number'/.test(mjsSrc),
      'falls back to waypoint lat/lon pairs, filtering invalid points');
    t.assert(/if \(pts\.length < 2\) return '';/.test(mjsSrc),
      'preview omitted when the route has no usable coordinates');
    // No fabricated/shape-derived polylines: the path is built from the
    // normalized real points only.
    t.assert(!/sr-route-preview.*Math\.sin/.test(mjsSrc) && !/sr-route-preview.*seed/.test(mjsSrc),
      'no seeded/fabricated preview shapes');
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-route-preview \{/.test(cssSrc) && /\.sr-route-preview-svg \{/.test(cssSrc),
      'preview strip + svg styles present');
  });

  await tester.group('SavedRoutesPanel.css: sidebar component separation', (t) => {
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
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

  await tester.group('SavedRoutesPanel.css: sidebar grip toggle uses canonical SideDrawer positioning', (t) => {
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-sidebar-toggle \{[\s\S]*?position: relative;[\s\S]*?width: 36px; height: 36px;/.test(cssSrc),
      'the toggle is a compact canonical top-row action');
    t.assert(/\.sr-body\.td-side-drawer-layout \{[\s\S]*?grid-template-columns: minmax\(var\(--td-side-drawer-width-min/.test(cssSrc)
      && /\.sr-body\.td-side-drawer-layout \.sr-sidebar \{ grid-column: 1; grid-row: 1; \}/.test(cssSrc)
      && /\.sr-body\.td-side-drawer-layout \.sr-main \{ grid-column: 2; grid-row: 1; \}/.test(cssSrc),
      'the shared drawer layout places the saved-routes drawer on the left');
    t.assert(/\.sr-body\.td-side-drawer-layout--collapsed \{[\s\S]*?var\(--td-side-drawer-rail-width/.test(cssSrc),
      'collapsed uses the canonical rail width');
    const mjsSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.mjs'), 'utf8');
    t.assert(/class="sr-sidebar-toggle td-side-drawer__toggle"/.test(mjsSrc)
      && /classList\.toggle\('td-side-drawer--collapsed'/.test(mjsSrc),
      'collapsed state and toggle use the canonical SideDrawer classes');
  });

  await tester.group('SavedRoutesPanel.css: the rail grip is the panel\u2019s ONLY disclosure', (t) => {
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    const mjs = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.mjs'), 'utf8');
    // The grip keeps its own (border + dark surface + 6px radius) box.
    t.assert(/\.sr-sidebar-toggle \{[\s\S]{0,200}?border: 1px solid rgba\(255,255,255,0\.10\)/.test(cssSrc)
      && /background: rgba\(0,0,0,0\.35\)/.test(cssSrc)
      && /border-radius: 6px/.test(cssSrc),
      'the rail grip keeps its raised bordered surface');
    t.assert(/\.sr-sidebar-toggle:hover \{\n  color: var\(--accent, #06b6d4\);/.test(cssSrc)
      && /rgba\(6,182,212,0\.10\)/.test(cssSrc),
      '...and its accent hover surface');
    t.assert(/\.sr-sidebar-toggle:active \{/.test(cssSrc) && /\.sr-sidebar-toggle:focus-visible \{/.test(cssSrc),
      '...and its active + focus states');
    t.assert(/id="sr-sidebar-toggle"/.test(mjs), 'the rail grip still renders');
    // RETIRED controls (user request: the detail section is always expanded):
    // neither the full-width bar nor the title-row chevron that replaced it may
    // survive in markup, wiring or CSS — including the grouped selectors that
    // used to paint them in the grip's family.
    t.assert(!/sr-detail-toggle/.test(mjs) && !/sr-detail-toggle/.test(cssSrc),
      'no sr-detail-toggle markup, wiring or CSS remains');
    t.assert(!/sr-detail-collapse/.test(mjs) && !/sr-detail-collapse/.test(cssSrc),
      'no sr-detail-collapse markup, wiring or CSS remains');
    t.assert(!/\.sr-sidebar-toggle, \.sr-detail-collapse-btn/.test(cssSrc),
      'the retired chevron is not left behind in the grip\u2019s grouped rules');
    t.assert(!/\.sr-detail\.collapsed/.test(cssSrc),
      'the .sr-detail.collapsed fold is gone with its control');
  });

  await tester.group('SavedRoutesPanel.css: full-panel reskin contract', (t) => {
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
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
    // The map canvases stay dark (they render tiles/SVG, not panel chrome).
    t.assert(/\.sr-map\b[^{]*\{["']?[^}]*#0b0c10/.test(cssSrc.slice(0, reskinIdx)),
      'map canvas keeps its dark tile background outside the reskin');
  });

  await tester.group('SavedRoutesPanel: v2 mockup port — canonical ul-cta + filters + overflow', (t) => {
    // Markup: sheet-head New Route pill removed (user request); the in-body
    // bottom ＋ New Route button keeps the canonical primary CTA.
    t.assert(/class="ul-cta ul-cta--primary"/.test(mjsSrc),
      'New Route entry point uses canonical ul-cta--primary');
    t.assert(/class="ul-cta ul-cta--solid sr-empty-cta"/.test(mjsSrc),
      'empty-state CTA uses canonical ul-cta--solid');
    // Filter popover: toggle + dynamic activity/distance chips.
    t.assert(/id="sr-filter-toggle"/.test(mjsSrc) && /id="sr-filter-popover"/.test(mjsSrc),
      'filter toggle + popover markup present');
    t.assert(/⋯/.test(mjsSrc) && !/sr-filter-toggle-label/.test(mjsSrc),
      'filter toggle is a compact ⋯ button (no text label)');
    const toggleCss = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-filter-toggle\s*\{[^}]*height: 44px; width: 44px/.test(toggleCss),
      'filter toggle meets the 44×44 touch target (was too squeezed to click)');
    t.assert(/\.sr-root button:not\(\.sr-sidebar-toggle\):not\(\.sr-filter-toggle\)/.test(toggleCss),
      'the width:auto button reset EXCLUDES .sr-filter-toggle (else it collapses the 44px width back to the glyph width)');
    t.assert(/\.sr-root button:not\(\.sr-sidebar-toggle\):not\(\.sr-filter-toggle\):not\(\.sr-import-pick-drop\):not\(\.mp-details-collapse-btn\)/.test(toggleCss)
      && !/:not\(\.sr-detail-collapse-btn\)/.test(toggleCss),
      'the width:auto button reset excludes the grip + the shared strip chevron, and no retired class is named in it');
    // …and the SHARED strip's chevron, which is hosted inside this .sr-root too
    // (measured at 21.8px instead of its 28×28 primitive box before the
    // exclusion — the shared control silently degraded in this panel only).
    t.assert(/:not\(\.mp-details-collapse-btn\)\s*\{\s*\n\s*width: auto; margin-top: 0;/.test(toggleCss),
      'the reset also excludes the shared .mp-details-collapse-btn (the strip’s disclosure keeps its 28px box)');
    // Export overlay buttons: the RouteExporter mounts into document.body
    // (route-actions.mjs), OUTSIDE .sr-root — so the scoped button reset
    // never reaches them and the legacy global `button { margin-top:25px;
    // width:100% }` leak pushes the format chips down / stretches them.
    // They must self-neutralize (same pattern as .sr-search-wrap button).
    const exportCss = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-export-format \{[\s\S]{0,700}?margin: 0; width: auto; height: auto;/.test(exportCss),
      'export format chips neutralize the legacy button margin/width leak (body-mounted overlay)');
    // The share section (Email / WhatsApp / native) was removed from the
    // export dialog (user request) — no share markup, CSS, or bindings remain.
    t.assert(!/sr-export-share/.test(exportCss),
      'no sr-export-share CSS remains after the share-section removal');
    t.assert(/\.sr-filter-toggle\s*\{[^}]*margin: 0/.test(toggleCss),
      'toggle resets margin itself (excluded from the reset → defeats the legacy button margin-top:25px leak)');
    t.assert(/data-action="import-route"/.test(mjsSrc) && /_importGpxRoute\(\)/.test(mjsSrc),
      '⋯ menu includes the unified Import route action');
    t.assert(mjsSrc.indexOf('data-action="import-route"') > mjsSrc.indexOf('id="sr-filter-clear"'),
      'Import route sits BELOW the Clear filters button in the popover (user request)');
    t.assert(/data-filter-dist="10"/.test(mjsSrc), 'distance filter chips present');
    t.assert(/function _activityFilterOptions/.test(mjsSrc),
      'activity filter chips are built dynamically from saved routes');
    t.assert(/data-filter-activity=""/.test(mjsSrc),
      'filter popover includes the "Any" activity option');
    t.assert(/id="sr-filter-clear"/.test(mjsSrc),
      'clear-filters button present in popover');
    // Reusable floating "⋯" route-actions menu (Edit / Export GPX / Export
    // PDF / Duplicate / Use in a Trip / Delete). A single body-appended menu
    // is opened by any .sr-overflow-trigger (course rows + detail).
    t.assert(/_ensureActionsMenu/.test(routeActionsSrc) && /sr-actions-overflow-menu sr-floating/.test(routeActionsSrc),
      'reusable floating ⋯ actions menu present');
    t.assert(/_openRouteActionsMenu/.test(mjsSrc) && /sr-overflow-trigger/.test(mjsSrc),
      '⋯ triggers (course rows + detail) open the floating menu');
    t.assert(/data-action="export"/.test(routeActionsSrc) && /data-action="use-trip"/.test(routeActionsSrc)
      && !/data-action="export-pdf"/.test(routeActionsSrc),
      'menu exposes ONE unified Export action (opens the shared exporter) + Use in a Trip');
    t.assert(/sr-overflow-danger/.test(routeActionsSrc),
      'delete action is danger-tinted inside the overflow menu');
    // The detail section is ALWAYS expanded (user request): it renders body +
    // header and nothing else — no disclosure, no persisted fold, and the
    // retired preference is actively dropped on mount.
    t.assert(/sr-detail-body/.test(mjsSrc) && /sr-detail-header/.test(mjsSrc)
      && !/sr-detail-collapse-btn/.test(mjsSrc),
      'the detail section renders its header + body with no disclosure control');
    t.assert(/var RETIRED_DETAIL_KEY = 'td_sr_detail_collapsed'/.test(mjsSrc)
      && /function _dropRetiredDetailState\(\)/.test(mjsSrc)
      && /removeItem\(RETIRED_DETAIL_KEY\)/.test(mjsSrc)
      && !/setItem\(RETIRED_DETAIL_KEY/.test(mjsSrc),
      'the retired collapse preference is removed, never written');
    t.assert(/id="sr-view-btn"/.test(mjsSrc) && /id="sr-plan-btn"/.test(mjsSrc),
      'View + Plan Trip remain visible top-level actions');
    // Opening a saved route looks at it: the primary CTA mounts the READ-ONLY
    // map and the editor is the ⋯ menu's own "Edit Route" (user report
    // 2026-11-27: "this should open the map but in read only mode").
    t.assert(/function _viewRoute\(id\)/.test(mjsSrc)
      && /a\.view\(id\)/.test(mjsSrc)
      && !/#sr-edit-btn/.test(mjsSrc),
      'the route primary action views read-only; no editable primary mount');
    t.assert(/ul-cta ul-cta--ghost/.test(mjsSrc),
      'overflow menu items use canonical ghost CTAs');
    // Intensity pill replaces difficulty dots.
    t.assert(/function _buildIntensity/.test(mjsSrc) && /sr-intensity/.test(mjsSrc),
      '⚡ intensity pill builder + markup present');
    t.assert(!/sr-difficulty/.test(mjsSrc) && !/_buildDifficulty/.test(mjsSrc),
      'difficulty dots removed from panel');
    // The metric is INTENSITY, in the label AND the pill's tooltip (user
    // report: the row said "Difficulty" while showing the intensity pill). The
    // stored field stays `route.difficulty` — renaming a persisted key is a
    // migration, not a copy change — and no user-facing string says the old
    // word any more.
    t.assert(/⚡<\/span> ' \+ _t\('panel\.savedRoutes\.intensityLabel', 'Intensity'\)/.test(mjsSrc)
      && !/panel\.savedRoutes\.difficulty/.test(mjsSrc),
      'the detail row is labelled Intensity through the dictionary (no Difficulty key left)');
    t.assert(/_t\('panel\.savedRoutes\.intensityTitle\.' \+ key,/.test(mjsSrc)
      && !/' difficulty"/.test(mjsSrc),
      'the pill tooltip is chosen per level from the dictionary (no hardcoded “difficulty”)');
    // Row "Use →" quick-select removed per TODO.
    t.assert(!/sr-course-use/.test(mjsSrc),
      'per-row Use → quick-select button removed');
    t.assert(/id="sr-no-results-clear"/.test(mjsSrc),
      'no-results clear-search button present');
    t.assert(!/sr-search-go/.test(mjsSrc),
      'redundant GO button removed (search is live + filter toggle added)');
    // Search must NOT invalidate the whole view (user report: every keystroke
    // rebuilt the panel + rebooted the map). The #sr-search input handler now
    // live-updates only the course-list region via _renderSearchList — no full
    // _rerender, no caret-restore hack (the input stays mounted).
    t.assert(mjsSrc.indexOf('function _renderSearchList(slotEl)') !== -1,
      'targeted in-place list re-renderer present');
    t.assert(mjsSrc.indexOf('setSelectionRange') === -1,
      'no caret-restore hack — the input stays mounted while the view is stable');
    (function () {
      var si = mjsSrc.indexOf("searchInput.addEventListener('input'");
      var ei = mjsSrc.indexOf('_renderSearchList(slotEl);', si >= 0 ? si : 0);
      var handler = (si >= 0 && ei > si)
        ? mjsSrc.slice(si, ei + '_renderSearchList(slotEl);'.length) : '';
      t.assert(handler.indexOf('_renderSearchList(slotEl);') !== -1
        && handler.indexOf('_rerender()') === -1,
        'search input filters the list in place — no full _rerender per keystroke');
    })();
    // Regression (user report: most route-panel buttons dead): _renderSearchList
    // swaps the course-list innerHTML in place, so it must REBIND the per-row
    // ⋯ route-actions triggers — otherwise delete / export-PDF / duplicate /
    // edit silently no-op after the first search keystroke.
    (function () {
      var si = mjsSrc.indexOf('function _renderSearchList(slotEl)');
      var ei = mjsSrc.indexOf('function bindEvents(slotEl)', si >= 0 ? si : 0);
      var body = (si >= 0 && ei > si) ? mjsSrc.slice(si, ei) : '';
      t.assert(body.indexOf("listEl.querySelectorAll('.sr-overflow-trigger')") !== -1
        && body.indexOf('_openRouteActionsMenu(trigger, trigger.getAttribute') !== -1,
        'in-place search render REBINDS the ⋯ route-actions triggers');
      var swapIdx = body.indexOf('listEl.innerHTML = listHtml');
      t.assert(swapIdx >= 0
        && body.indexOf("listEl.querySelectorAll('.sr-overflow-trigger')") > swapIdx,
        '⋯ rebinding happens AFTER the list innerHTML swap');
    })();
    // Edit-drill-in must carry the saved route name into the Map panel, or a
    // save overwrites it with the generated origin → dest label (regression:
    // "edit route name doesn't work").
    t.assert(/routeName: route\.name \|\| ''/.test(routeActionsSrc),
      'route-actions edit drill-in passes routeName to the Map panel');
    t.assert(!/class="sr-btn/.test(mjsSrc),
      'no legacy sr-btn classes remain in markup');
    // Nested-interactive a11y: the course row must NOT keep role="button" +
    // tabindex now that it contains the real Use button (sole keyboard control).
    t.assert(!/sr-course-item" data-route-id[^"]*" tabindex="0" role="button"/.test(mjsSrc),
      'course row dropped role=button + tabindex (no nested interactive)');
    // Popover contract: module-scope dismissal handlers + .open class toggle.
    t.assert(/function _closePopovers/.test(mjsSrc) && /function _onDocClick/.test(mjsSrc)
      && /function _onDocKey/.test(mjsSrc),
      'module-scope outside-click + Escape dismissal handlers present');
    t.assert(/classList\.toggle\('open', open\)/.test(mjsSrc),
      'popover/menu visibility toggled via .open class');
    t.assert(/style\.position = 'fixed'/.test(routeActionsSrc),
      'overflow menu pinned with position:fixed (never clipped by .sr-detail scroll)');

    const cssSrc2 = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-filter-popover \{/.test(cssSrc2) && /\.sr-popover-option\.active/.test(cssSrc2),
      'filter popover styles present');
    t.assert(/\.sr-actions-overflow-menu \{/.test(cssSrc2) && /\.sr-overflow-danger/.test(cssSrc2),
      'overflow menu styles present');
    t.assert(/\.sr-intensity\.easy/.test(cssSrc2) && /\.sr-intensity\.strenuous/.test(cssSrc2),
      'intensity pill color grading present (easy/strenuous)');
    t.assert(!/srRecentPulse/.test(cssSrc2) && !/\.sr-course-item\.recent::after/.test(cssSrc2),
      'recency pulse dot removed (TODO: no blue dot on course items)');
    t.assert(!/\.sr-course-use/.test(cssSrc2),
      'Use → reveal-button styles removed');
    t.assert(!/\.sr-btn\b/.test(cssSrc2) && !/sr-new-btn/.test(cssSrc2),
      'dead sr-btn / sr-new-btn CSS removed');
    t.assert(!/sr-difficulty/.test(cssSrc2),
      'difficulty-dot CSS removed');

    const i18nSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(/'panel\.savedRoutes\.filter': 'Filters'/.test(i18nSrc) && /'panel\.savedRoutes\.filter': 'Filtros'/.test(i18nSrc),
      'filter i18n key in EN + ES');
    t.assert(/'panel\.savedRoutes\.intensity\.easy': 'Easy'/.test(i18nSrc) && /'panel\.savedRoutes\.intensity\.easy': 'Suave'/.test(i18nSrc),
      'intensity.easy i18n key in EN + ES');
    // The row label + the three whole-phrase tooltips exist in BOTH locales,
    // and the retired key is gone from the dictionary itself.
    t.assert(/'panel\.savedRoutes\.intensityLabel': 'Intensity'/.test(i18nSrc)
      && /'panel\.savedRoutes\.intensityLabel': 'Intensidad'/.test(i18nSrc),
      'the Intensity row label exists in EN + ES');
    ['easy', 'moderate', 'strenuous'].forEach(function (level) {
      const pairs = {
        easy: ['Easy intensity', 'Intensidad suave'],
        moderate: ['Moderate intensity', 'Intensidad moderada'],
        strenuous: ['Strenuous intensity', 'Intensidad exigente'],
      };
      t.assert(new RegExp("'panel\\.savedRoutes\\.intensityTitle\\." + level + "': '" + pairs[level][0] + "'").test(i18nSrc)
        && new RegExp("'panel\\.savedRoutes\\.intensityTitle\\." + level + "': '" + pairs[level][1] + "'").test(i18nSrc),
        'intensityTitle.' + level + ' is a whole phrase in EN + ES (no glued suffix)');
    });
    t.assert(!/'panel\.savedRoutes\.difficulty'/.test(i18nSrc),
      'the retired Difficulty key is removed from the dictionary');
    t.assert(/'panel\.savedRoutes\.moreActions'/.test(i18nSrc) && /'panel\.savedRoutes\.selected'/.test(i18nSrc),
      'moreActions + selected i18n keys present');
  });

  await tester.group('SavedRoutesPanel: header integrated into the rail sheet head', (t) => {
    // When mounted inside the inspector sheet, the panel skips its in-body
    // .sr-header (the sheet head already carries title + actions) — saves a
    // header row and avoids duplicated "Routes" text (user request).
    t.assert(/function _hasSheetHead/.test(mjsSrc),
      'sheet-head detection helper present');
    t.assert(/function _syncSheetHead/.test(mjsSrc),
      'sheet-head sync helper present');
    t.assert(/if \(_hasSheetHead\(\)\) return '';/.test(mjsSrc),
      'in-body header skipped when a sheet head exists');
    t.assert(/sheet-title-text/.test(mjsSrc) && /sheet-title-sub/.test(mjsSrc),
      'sheet head title + sub span referenced from the panel');
    // The count sub is intentionally cleared + hidden: the live route count
    // already shows in the condensed widget preview / panel summary, so a
    // "N routes" sub here duplicated it (user request). No assignment like
    // `subEl.textContent = total ... routes` may set a count.
    t.assert(!/subEl\.textContent \s*=\s*(total|total === 1)/.test(mjsSrc)
      && !/textContent \s*=\s*total[\s\S]{0,20}routes/.test(mjsSrc),
      'sheet head sub is cleared + hidden, never sets a route count');
    // The sheet head no longer injects the New Route / ⋯ buttons (moved into
    // the panel body); _syncSheetHead only syncs the title.
    t.assert(!/insertBefore\(btn, exitBtn/.test(mjsSrc),
      'sheet head no longer injects the New Route button');
    t.assert(!/insertBefore\(ofBtn/.test(mjsSrc),
      'sheet head no longer injects the ⋯ overflow button');
    // Standalone mounts (no sheet head) keep the in-body header fallback.
    t.assert(/var total = routes \? routes\.length : 0;[\s\S]*?sr-header/.test(mjsSrc),
      'in-body header fallback retained for standalone mounts');
    // Condensed view: the in-body .panel-condensed-header (title + count)
    // duplicates the sheet head "Routes · N routes", so it is skipped with
    // the same guard instead of echoing the sheet title twice.
    t.assert(/!_hasSheetHead\(\)[\s\S]*?panel-condensed-header/.test(mjsSrc),
      'condensed in-body header skipped when a sheet head exists');
  });

  await tester.group('route preview map keeps only the shared locate-me control', (t) => {
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    const mapViewHtml = readSrc(path.join(PANEL_DIR, '..', 'components', 'MapView.html'), 'utf8');
    const mapPanelCss = readSrc(path.join(PANEL_DIR, 'MapPanel.css'), 'utf8');
    // The preview map draws NO tools of its own any more: 📍 locate-me is the
    // SHARED map's `.map-actions-ctrl` button (MapView), which a read-only full
    // map keeps visible, and zoom-to-waypoints is the canonical
    // `leaflet-control-zoom-out map-fit-zoom-btn` anchor inside the preview's
    // Leaflet zoom bar. The panel used to render its own 30px 📍 chip because
    // that control stack was hidden in read-only maps; keeping it afterwards
    // would have put two locate buttons on one map.
    t.assert(!/sr-map-tools/.test(mjsSrc) && !/sr-map-locate/.test(mjsSrc),
      'no panel-local locate toolbar on the preview map (the shared map owns it)');
    t.assert(!/sr-map-tool/.test(cssSrc),
      'the retired panel tool row carries no CSS either');
    // The shared map tags each action with a ROLE class, so a viewer map can
    // hide the editing tools without ever matching on the title / aria-label
    // text an i18n pass can move.
    t.assert(/map-action-btn map-action-locate/.test(mapViewHtml)
      && /map-action-btn map-action-reset/.test(mapViewHtml)
      && /map-action-btn map-action-measure/.test(mapViewHtml),
      'the shared map tags locate / reset / measure with role classes');
    // A read-only FULL map (this preview, the Map panel viewer, an expanded
    // preview) keeps the two camera-only tools — 📍 locate-me and 🧭 reset view
    // — and hides the one editing tool, 📏 measure, which draws tool layers on
    // the shared map. The 180px thumbnail still hides the whole stack.
    t.assert(mapPanelCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-action-measure') !== -1
      && mapPanelCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-action-reset') === -1
      && mapPanelCss.indexOf('#map-inline-container.map-readonly #map-view-modal .map-actions-ctrl') === -1,
      'viewer maps hide measure and keep the locate + reset controls');
    t.assert(mapViewHtml.indexOf('#map-inline-container.map-readonly #map-view-modal .map-action-measure') !== -1
      && mapViewHtml.indexOf('#map-inline-container.map-readonly #map-view-modal .map-action-reset') === -1
      && mapViewHtml.indexOf('#map-inline-container.map-readonly #map-view-modal .map-actions-ctrl') === -1,
      'MapView states the same viewer rule as MapPanel.css');
    t.assert(/function _ensurePreviewFitControl\(mi\)/.test(mjsSrc)
      && /L\.DomUtil\.create\('a', 'leaflet-control-zoom-out map-fit-zoom-btn', parent\)/.test(mjsSrc)
      && /querySelector\('\.leaflet-bar\.leaflet-control-zoom'\)/.test(mjsSrc),
      'the fit control is created with the canonical classes inside the preview zoom bar');
    // The shared map already carries the anchor (MapView injects it at map
    // creation, and _fitAllWaypoints walks _srPreviewGroup), so selecting a
    // route must ADOPT it — never rebind over it, which would shadow the
    // shared handler for a later Map panel open.
    t.assert(/var existing = [^;]*querySelector\('\.map-fit-zoom-btn'\)[^;]*;\n\s*if \(existing\) return existing;/.test(mjsSrc),
      'an existing canonical fit anchor is adopted, not re-bound');
    t.assert(/typeof mi\._fitAllWaypoints === 'function'/.test(mjsSrc),
      'the fallback anchor delegates to the shared fit action (one collector)');
    t.assert(!/class="sr-map-tool" id="sr-map-fit"/.test(mjsSrc),
      'no panel-local fit chip remains (one fit affordance in the zoom stack)');
    t.assert(/_ensurePreviewFitControl\(mi\);/.test(mjsSrc),
      'the control is injected when a route preview is selected/wired');
    // The fit anchor carries the panel's _t() aria-label (not static English),
    // following the elevationToggle/overflow-menu i18n pattern.
    t.assert(/anchor\.setAttribute\('aria-label', label\)/.test(mjsSrc)
      && /_t\('panel\.savedRoutes\.mapFit', 'Zoom to route waypoints'\)/.test(mjsSrc),
      'the fit anchor uses the _t() aria-label pattern (EN/ES)');
    // The fit control reads the CURRENT route group off the map instance,
    // never a stale captured closure.
    t.assert(/mi\._srPreviewGroup/.test(mjsSrc),
      'fit button reads mi._srPreviewGroup (no stale closure on route redraw)');
    // MapView publishes its shared fit action on the instance so the fallback
    // anchor and the canonical anchor run the SAME implementation.
    t.assert(/mapInstance\._fitAllWaypoints = _fitAllWaypoints;/.test(mapViewHtml),
      'MapView publishes its fit action on the instance hook');
    // Wiring: the preview wires the fit anchor ONLY — the locate button is the
    // shared one, so the panel must not carry a second geolocation handler
    // (it would re-implement permission diagnostics and the "you are here"
    // pin, worse).
    t.assert(/_ensurePreviewFitControl\(mi\);/.test(mjsSrc)
      && !/_wirePreviewMapTools/.test(mjsSrc)
      && !/getCurrentPosition/.test(mjsSrc),
      'the preview wires only the shared fit anchor — no panel geolocation path');
    // i18n: the fit anchor's aria-label is declared EN + ES. (The retired
    // panel chip's mapLocate key is gone with it.)
    const i18nSrc = readSrc(path.join(PANEL_DIR, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(/'panel\.savedRoutes\.mapFit': 'Zoom to route waypoints'/.test(i18nSrc)
      && /'panel\.savedRoutes\.mapFit': 'Acercar a los waypoints de la ruta'/.test(i18nSrc)
      && !/panel\.savedRoutes\.mapLocate/.test(i18nSrc),
      'mapFit i18n key present in EN and ES; the orphaned mapLocate key retired');
  });

  await tester.group('route detail: one-line stats row + action order (user request)', (t) => {
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    // ONE line: four equal columns that may shrink below their content width,
    // replacing the 3-up grid that wrapped Descent onto a second row.
    t.assert(/\.sr-stats \{[^}]*?grid-template-columns: repeat\(4, minmax\(0, 1fr\)\) auto/.test(cssSrc),
      'stats row has four equal shrinkable stat columns plus an auto Route Details button');
    t.assert(/\.sr-stat-label-text \{[^}]*?text-overflow: ellipsis/.test(cssSrc)
      && /\.sr-stat-val \{[^}]*?white-space: nowrap/.test(cssSrc),
      'label text and value ellipsize instead of wrapping the cell');
    // The markup ships the four cells with an ellipsizable label span each and
    // no (est.) wrapping pressure beyond its own inline span.
    t.assert((mjsSrc.match(/class="sr-stat-label-text"/g) || []).length === 4,
      'all four stat labels carry their own text span (ellipsis needs an element)');
    // The `pink` modifier finally has a rule — the value used to render
    // default-white beside its coloured siblings.
    t.assert(/\.sr-stat-val\.pink \{ color: var\(--rose, #f472b6\)/.test(cssSrc),
      'the descent value has its own colour rule');
    // Action order: Download-map CTA hidden per UI request; View + Plan Trip +
    // the ⋯ overflow remain.
    const actionsIdx = mjsSrc.indexOf('class="sr-detail-actions"');
    const editIdx = mjsSrc.indexOf('id="sr-view-btn"', actionsIdx);
    const planIdx = mjsSrc.indexOf('id="sr-plan-btn"', actionsIdx);
    t.assert(actionsIdx !== -1 && editIdx !== -1 && planIdx !== -1,
      'the detail actions row renders View, Plan Trip, and ⋯ CTAs');
    t.assert(editIdx < planIdx,
      'View Route sits LEFT of Plan Trip (then the ⋯ menu)');
  });

  await tester.group('route detail: the stats row says when its numbers are estimates', (t) => {
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    const i18nSrc = readSrc(path.join(PANEL_DIR, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const helpersSrc = readSrc(path.join(PANEL_DIR, '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
    // The decision is NOT re-derived here: the panel consumes the shared rule
    // (with the documented sandbox fallback) so the designer / AT cards can use
    // the same answer instead of a second opinion.
    t.assert(/window\.RouteUiHelpers\.routeStatsAreEstimated/.test(mjsSrc)
      && /var statsEstimated = _routeStatsAreEstimated\(route\)/.test(mjsSrc),
      'the detail row asks the shared helper whether the stats are estimates');
    t.assert(/export function routeStatsAreEstimated/.test(helpersSrc)
      && /export function hasRouteLineGeometry/.test(helpersSrc),
      'the rule lives in js/route-ui-helpers.mjs (one owner)');
    // The caveat is rendered ONLY in that branch (user request: a warning ICON
    // in the stats row instead of a separate note line under it, which cost
    // 24px of the rail for one sentence).
    t.assert(/\(statsEstimated\s*\n?\s*\? '<span class="sr-stats-warn" role="img"/.test(mjsSrc),
      'the estimates warning icon is gated on statsEstimated');
    t.assert(/panel\.savedRoutes\.statsEstimatedWhy/.test(mjsSrc),
      'the full explanation rides the icon\'s title + aria-label');
    // An icon-only cue must still have text behind it, or the caveat reaches
    // neither hover nor assistive tech: the sentence is emitted TWICE — hover
    // title + accessible name. One occurrence means one of them was dropped.
    t.assert((mjsSrc.match(/panel\.savedRoutes\.statsEstimatedWhy/g) || []).length === 2,
      'the icon carries both a hover title and an accessible name');
    // It sits INSIDE the row (after the four stat cells + the Route Details
    // button), and the row always has five tracks (four stats + button) — the
    // is-estimated modifier opens a SIXTH track for the icon, so an unestimated
    // row keeps four equal columns + the button, no empty track.
    const statsBlock = mjsSrc.slice(mjsSrc.indexOf('<div class="sr-stats'), mjsSrc.indexOf('sr-detail-group'));
    t.assert(statsBlock.indexOf('sr-stats-warn') > statsBlock.indexOf('stat-val pink')
      && statsBlock.indexOf('sr-stats-warn') !== -1,
      'the warning icon follows the Route Details button in the stats row');
    t.assert(/'<div class="sr-stats' \+ \(statsEstimated \? ' is-estimated' : ''\) \+ '">'/.test(mjsSrc),
      'the is-estimated modifier is still gated on statsEstimated');
    // A route WITH a line keeps a clean row — the caveat must not become noise.
    t.assert(/hasRouteLineGeometry/.test(helpersSrc)
      && /return routeStatsSource\(route\) === 'estimated'/.test(helpersSrc),
      'a calculated / measured route is never labelled');
    // CSS: the amber warning token on the icon, and the sixth track added only
    // by the is-estimated modifier (the button occupies the fifth track always).
    t.assert(/\.sr-stats-warn \{[^}]*?var\(--warning, #f59e0b\)/.test(cssSrc),
      'the icon uses the warning token (a caveat, not an error)');
    t.assert(/\.sr-stats \{[^}]*?grid-template-columns: repeat\(4, minmax\(0, 1fr\)\) auto/.test(cssSrc),
      'stats row always has five tracks (four stats + Route Details button)');
    t.assert(/\.sr-stats\.is-estimated \{[^}]*?grid-template-columns: repeat\(4, minmax\(0, 1fr\)\) auto auto/.test(cssSrc),
      'the estimated modifier opens a sixth track for the warning icon, keeping the button');
    // Route Details control in the stats row (user request): a DIALOG TRIGGER
    // that opens the calculated route's step list in the shared modal. It is
    // not a disclosure and not an in-panel page — the retired page, its back
    // button and its "Back to detail" copy must not come back.
    t.assert(/sr-details-link.*?panel\.savedRoutes\.routeDetails/s.test(mjsSrc)
      && /id="sr-route-details-link"[^>]*aria-haspopup="dialog"/.test(mjsSrc)
      && /_openRouteDetailsModal/.test(mjsSrc),
      'the stats row ships a Route Details control that opens the step modal');
    t.assert(!/sr-route-details-page|sr-route-details-back|sr-route-page/.test(mjsSrc)
      && !/sr-route-page/.test(cssSrc)
      && !/_renderRouteDetailsPage|_clearRouteDetailsPage|_routeDetailsOpen/.test(mjsSrc),
      'the in-panel route-details page (markup, CSS and state) is fully retired');
    t.assert(/globalShowSharedModal\(\{[\s\S]{0,400}?id: 'sr-route-details-modal'/.test(mjsSrc)
      && /title: route\.name && String\(route\.name\) !== AUTO_ROUTE_NAME \? String\(route\.name\) : _t\('panel\.savedRoutes\.routeDetails'/.test(mjsSrc),
      'the modal is the SHARED one and its title names the route being read');
    // Export to PDF on the directions themselves (user request): the step list
    // is what a user prints and carries, so the modal's footer owns the export.
    // It delegates to the ONE route PDF flow (js/route-actions.mjs), whose
    // report already prints the turn-by-turn steps — a door, not a renderer.
    t.assert(/footerHtml: _routeDetailsModalFooter\(\)/.test(mjsSrc)
      && /data-action="export-route-pdf"/.test(mjsSrc)
      && /panel\.savedRoutes\.exportDirectionsPdf/.test(mjsSrc),
      'the directions modal ships an Export PDF action in its footer');
    t.assert(/function _wireRouteDetailsModalExport[\s\S]*?_exportRoutePdf\(route\.id\)/.test(mjsSrc)
      && /actions\.exportPdfObject\(route\)/.test(mjsSrc),
      'the export calls the shared route PDF flow (library id, else the route object)');
    t.assert(/\.smc-footer \.sr-modal-export \{[^}]*?min-height: 44px/.test(cssSrc),
      'the export control meets the 44px touch target');
    t.assert(/AUTO_ROUTE_NAME = 'Untitled Route'/.test(mjsSrc)
      && /function _routeName\(r\)/.test(mjsSrc),
      "the stored auto-name is recognized at render time (so the title, the course row and the condensed row localize it without a migration)");
    t.assert(/function _routeSteps\(route\)/.test(mjsSrc)
      && /function _syncRouteDetailsLink\(route\)/.test(mjsSrc)
      && /link\.hidden = !_routeDetailsAvailable/.test(mjsSrc),
      'the control is offered only for a route whose routeFeature really carries steps');
    // The step LIST is the shared renderer now (RouteUiHelpers.routeStepsHtml):
    // the panel keeps its own `sr-step-*` classes and CSS, while the markup +
    // escaping live in one place shared with the Trip Route full panel.
    t.assert(/routeStepsHtml\(route, \{ prefix: 'sr-step' \}\)/.test(mjsSrc)
      && /\.sr-step-row \{/.test(cssSrc),
      'the step list is the shared renderer under this panel\u2019s sr-step classes');
    t.assert(/routeSteps: routeSteps/.test(helpersSrc)
      && /routeStepsHtml: routeStepsHtml/.test(helpersSrc)
      && /'<ol class="' \+ pre \+ '-list">'/.test(helpersSrc),
      'and the shared seam flattens the steps and wraps them in a semantic <ol>');
    // The old note line and its copy are gone — no dead style or dead key.
    t.assert(!/\.sr-stats-note/.test(cssSrc) && !/sr-stats-note/.test(mjsSrc),
      'the separate estimates note row is fully retired');
    t.assert(!/'panel\.savedRoutes\.statsEstimated'/.test(i18nSrc)
      && !/'panel\.savedRoutes\.statsEstimated':/.test(mjsSrc),
      'the note-only i18n key is gone from the dict and the panel');
    // i18n EN + ES for the copy that remains.
    t.assert(/'panel\.savedRoutes\.statsEstimatedWhy': 'This route has no calculated route/.test(i18nSrc)
      && /'panel\.savedRoutes\.statsEstimatedWhy': 'Esta ruta no tiene una ruta calculada/.test(i18nSrc),
      'the estimates caveat is translated in both locales');
  });

  await tester.group('stats provenance survives save + import', (t) => {
    // saveRoute persists the declared source; the import declares 'measured'
    // (its distance/elevation are read off the user's own file) and both
    // Calculate opt-ins declare 'calculated' — without those declarations an
    // imported or routed route would be labelled an estimate, since neither
    // leaves a routeFeature for the geometry rule to infer from.
    t.assert(/statsSource: routeData\.statsSource \|\| null/.test(mjsSrc),
      'saveRoute persists the declared stats source');
    t.assert(/statsSource: 'measured'/.test(mjsSrc),
      'the GPX/KML import declares its numbers as measured');
    const designerSrc = readSrc(path.join(PANEL_DIR, '..', '..', 'js', 'views', 'trip-designer', 'map.mjs'), 'utf8');
    const atSrc = readSrc(path.join(PANEL_DIR, '..', '..', 'src', 'views', 'ActiveTripView.mjs'), 'utf8');
    t.assert(/statsSource: 'calculated'/.test(designerSrc) && /statsSource: 'calculated'/.test(atSrc),
      'both Calculate opt-ins (designer + AT) declare their route as calculated');
    // Behaviourally: an import round-trips as 'measured' through the panel.
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const res = sb.sandbox.window.SavedRoutesPanel.saveRoute({
      name: 'Imported loop', distance: 12.4, duration: 7200, ascent: 300,
      waypoints: [{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }], statsSource: 'measured'
    });
    const stored = JSON.parse(sb.sandbox._storage.td_saved_routes || '[]')[0] || {};
    t.assert(res && stored.statsSource === 'measured',
      'a measured route keeps that source in the store');
    const plain = sb.sandbox.window.SavedRoutesPanel.saveRoute({
      name: 'Manual chain', distance: 3, duration: 900,
      waypoints: [{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }]
    });
    const stored2 = JSON.parse(sb.sandbox._storage.td_saved_routes || '[]')[0] || {};
    t.assert(plain && stored2.statsSource == null,
      'a manual chain declares nothing — the geometry rule decides (estimated)');
  });

  await tester.group('saveRoute persists the route to localStorage', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const route = sb.sandbox.window.SavedRoutesPanel.saveRoute({
      name: 'Test Ridge', waypoints: [{ lat: 40, lon: -3 }], distance: 12.4,
      duration: 7200, ascent: 500, descent: 430, activity: 'hiking', gpx: '<gpx/>'
    });
    t.assert(route && route.id, 'returns stored route with id');
    const raw = sb.sandbox._storage['td_saved_routes'];
    t.assert(raw, 'localStorage key written');
    const arr = JSON.parse(raw);
    t.assert(Array.isArray(arr) && arr.length === 1, 'one route stored');
    t.assert(arr[0].name === 'Test Ridge', 'route name persisted');
    // RT-1: descent rides along with ascent — the AT Route card, the designer's
    // route strip and the elevation widgets all read it, and it used to be
    // dropped on save (every consumer showed a permanent '—').
    t.assert(arr[0].descent === 430, 'RT-1: descent is persisted alongside ascent');
    // User request: a designer-calculated route keeps its literal GPX, so a
    // manual trip and an imported GPX are the same artefact for export/import.
    t.assert(arr[0].gpx === '<gpx/>', 'the literal GPX is persisted on the route');
    // ...and an ordinary route without one stores null (shape stays stable).
    sb.sandbox.window.SavedRoutesPanel.saveRoute({ name: 'No GPX', waypoints: [{ lat: 41, lon: 1 }] });
    const arr2 = JSON.parse(sb.sandbox._storage['td_saved_routes']);
    const noGpx = arr2.filter(function (r) { return r.name === 'No GPX'; })[0];
    t.assert(!!noGpx && noGpx.gpx === null, 'a route without a GPX stores null (not undefined)');
  });

  // RT-1: the detail card must render the persisted descent, not a hardcoded
  // '—' — the label + value pair the AT/designer cards mirror.
  await tester.group('RT-1: route detail card renders the persisted descent', (t) => {
    t.assert(/panel\.savedRoutes\.descent/.test(mjsSrc)
      && /sr-stat-val pink/.test(mjsSrc),
      'detail card ships a Descent stat row wired to panel.savedRoutes.descent');
    const i18nSrc = readSrc(path.join(PANEL_DIR, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(/'panel\.savedRoutes\.descent': 'Descent'/.test(i18nSrc)
      && /'panel\.savedRoutes\.descent': 'Descenso'/.test(i18nSrc),
      'descent i18n key present in EN + ES');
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

  await tester.group('SavedRoutesPanel: offline map cache contract (offline-map proposal)', (t) => {
    // Download-map CTA intentionally hidden per UI request.
    t.assert(!/id="sr-cache-btn"/.test(mjsSrc), 'detail view hides #sr-cache-btn (Download map) per UI request');
    t.assert(/_cacheActionForDetail/.test(mjsSrc)
      && /querySelector\('#sr-cache-btn'\)/.test(mjsSrc),
      'cache controller binding is guarded when #sr-cache-btn is absent');
    // The migration's point: no second warm/check/clear flow in the panel.
    t.assert(!/warmRouteTiles/.test(mjsSrc) && !/clearRouteCache\(/.test(mjsSrc)
      && !/function _downloadRouteMap/.test(mjsSrc)
      && !/function _deleteRouteCache/.test(mjsSrc),
      'no panel-local download/delete flow (the controller owns both)');
    // Every visible route row carries a cache-truth badge (offline-map §0.5)
    // that is hydrated from the real SW cache, never persisted state.
    t.assert(/data-cache-route="/.test(mjsSrc), 'course rows carry data-cache-route badge hooks');
    // Badges read coverage through the SHARED reader (one read path app-wide),
    // never by calling the seam themselves.
    t.assert(/OfflineMapAction\.hydrateBadges/.test(mjsSrc)
      && /baseClass: 'sr-cache-badge'/.test(mjsSrc),
      'row badges hydrate through the shared OfflineMapAction.hydrateBadges reader');
    t.assert(!/mapLeaflet\.isRouteCached/.test(mjsSrc),
      'the panel does not call the coverage seam directly');
    // The controller paints the badge from a baseClass the HOST names, so the
    // class it hands over must actually exist in the host's stylesheet — state
    // modifiers included. Without these rules the painted 💾/⚠️ rendered as a
    // bare inline glyph (the badge ships `hidden` and the controller only
    // clears it, so nothing else was ever going to style it).
    const badgeCss = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-cache-badge \{/.test(badgeCss)
      && /\.sr-cache-badge\.cached \{/.test(badgeCss)
      && /\.sr-cache-badge\.partial \{/.test(badgeCss),
      'the badge class handed to the controller (and both painted states) is styled');
    // The badge is now a `<button>` (user request: a "downloaded button"), so
    // the base rule must set `display: inline-flex` to center the glyph. This
    // is safe: `[hidden] { display: none !important }` still wins, so an
    // undownloaded route never leaks a visible button.
    var badgeBaseRules = (badgeCss.match(/\.sr-cache-badge\s*\{[^}]+\}/g) || []);
    var baseRule = badgeBaseRules.find(function (r) { return /margin-left:\s*auto/.test(r); }) || badgeBaseRules[0] || '';
    t.assert(/display:\s*inline-flex/.test(baseRule),
      'the badge base rule sets display:inline-flex (button, centered glyph)');
    t.assert(/hasDownloadMarker: function \(route\) \{ return !!\(route && route\.mapCachedAt\); \}/.test(mjsSrc),
      'only a really-downloaded route may claim offline coverage');
    // The warm's two-phase labelling (fetching, then the slow verification)
    // lives in the controller; the panel ships the spinner it animates and the
    // route's own tile window is passed through optsFor.
    const controllerSrc = readSrc(path.join(__dirname, '..', 'components', 'OfflineMapAction.mjs'), 'utf8');
    t.assert(/phase === 'verifying'/.test(controllerSrc)
      && /t\('panel\.savedRoutes\.verifying', 'Verifying…'\)/.test(controllerSrc)
      && /paint\('warming', line\)/.test(controllerSrc)
      && /t\('panel\.savedRoutes\.cachingProgress', '\{pct\}% · \{done\}\/\{total\}'\)/.test(controllerSrc),
      'the shared controller labels the verification phase separately (not frozen)');
    // Exactly the states paintBadge can set: no rule for a state the controller
    // never paints, and none missing from the stylesheet it paints into.
    t.assert(['cached', 'partial'].every(function (s) {
      return controllerSrc.indexOf("badge.className = baseClass + ' " + s + "'") !== -1
        && new RegExp('\\.sr-cache-badge\\.' + s + ' \\{').test(badgeCss);
    }), 'every state the controller paints has a rule (and vice versa)');
    t.assert(/optsFor: function \(route\) \{/.test(mjsSrc)
      && /tileId: \(route && route\.mapCacheTileId\) \|\| 'osm'/.test(mjsSrc)
      && /maxTiles: 2000/.test(mjsSrc),
      'the controller warms/checks the tile window recorded on this route');
    const i18n = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    // The cost copy is interpolated by the controller ({size} always, {pct} on
    // the capped branch) — hosts' t() takes no vars, so both spellings must
    // exist in both locales. Coverage is a percentage, never a tile count: the
    // counts ran the CTA out to a width it didn't need (user request).
    t.assert(/'panel\.savedRoutes\.estimate': '~\{size\}'/.test(i18n)
      && /'panel\.savedRoutes\.estimateCapped': '~\{pct\}% · ~\{size\}'/.test(i18n)
      && /'panel\.savedRoutes\.estimateTitle'/.test(i18n),
      'the offline-cost keys exist in EN (size-only / share + size)');
    t.assert(/'panel\.savedRoutes\.estimate': '~\{size\}'/.test(i18n.split("'panel.savedRoutes.estimateTitle'")[1] || i18n)
      && /Área del mapa sin conexión/.test(i18n)
      && /se guardará el \{pct\}%/.test(i18n),
      'the offline-cost keys exist in ES too');
    t.assert(!/'panel\.savedRoutes\.estimate[^']*': '[^']*\{count\}/.test(i18n)
      && !/'panel\.savedRoutes\.estimate[^']*': '[^']*\{total\}/.test(i18n),
      'no tile-count placeholders remain in the cost copy');
    t.assert(/'panel\.savedRoutes\.cachingTitle': 'Downloading map'/.test(i18n)
      && /'panel\.savedRoutes\.cachingTitle': 'Descargando mapa'/.test(i18n)
      && /'panel\.savedRoutes\.cachingProgress': '\{pct\}% · \{done\}\/\{total\}'/.test(i18n),
      'the persistent download card has EN + ES copy (and ONE progress format)');
    t.assert(/'panel\.savedRoutes\.verifying': 'Verifying…'/.test(i18n)
      && /'panel\.savedRoutes\.verifying': 'Verificando…'/.test(i18n)
      && /'designer\.where\.verifying': 'Verifying…'/.test(i18n)
      && /'designer\.where\.verifying': 'Verificando…'/.test(i18n),
      'verifying-phase i18n keys exist in EN + ES (panel + trip designer)');
    t.assert(/mapCachedAt/.test(mjsSrc) && /mapCacheTileId/.test(mjsSrc),
      'cache hint persisted on the route record (mapCachedAt/mapCacheTileId)');
    // Guard: offline unavailable surfaces a toast, never a crash — and the CTA
    // stays visible (hideWhenUnavailable:false) so its click can explain.
    t.assert(/cacheUnavailable/.test(controllerSrc) && /hideWhenUnavailable: false/.test(mjsSrc),
      'unavailable-device fallback present (controller toast, CTA kept)');
    // i18n: every cache string has both locales.
    const i18nSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const keys = ['cacheAvailable', 'cachePartial', 'cacheUnavailable', 'caching',
      'cacheRetry', 'cacheFailed', 'cached', 'cacheDone', 'cacheTitle', 'downloadMap'];
    keys.forEach((k) => {
      t.assert(new RegExp("'panel\\.savedRoutes\\." + k + "'").test(i18nSrc),
        'i18n key panel.savedRoutes.' + k + ' present');
    });
  });

  await tester.group('SavedRoutesPanel: the calculated marker sits LEFT of the offline badge', (t) => {
    // User request: the route-calculated marker joins the offline badge at the
    // END of the course row, clipboard immediately LEFT of the 💾 — one
    // right-aligned cluster, because both answer "what is true about this
    // route's data". The inline checkmark it replaces is gone.
    const mjs = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.mjs'), 'utf8');
    const css = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    const i18nSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    // One marker PER VIEW, and never in the header cluster (that is where it
    // used to sit, before the route name's right edge). The condensed
    // featured row now carries it too (user request), so the count is two —
    // but the panel renders the full editor OR the condensed sheet, never
    // both, so a given route is never marked twice on screen.
    t.assert((mjs.match(/sr-route-status-item is-calc/g) || []).length === 2,
      'the calculated marker exists once per view (full rows + condensed rows)');
    const condStart = mjs.indexOf('function _buildCondensedView');
    const fullStart = mjs.indexOf('function _buildCourseItem');
    const countIn = (from, to) => (mjs.slice(from, to).match(/sr-route-status-item is-calc/g) || []).length;
    t.assert(condStart > fullStart
      && countIn(fullStart, condStart) === 1
      && countIn(condStart) === 1,
      'exactly one marker in the course-row renderer and one in the condensed-view renderer');
    t.assert(mjs.indexOf('data-route-status=') < mjs.indexOf('sr-route-status-item is-calc'),
      'the marker still lives in the ROW cluster, not the header status cluster');
    t.assert(/data-cached="false">' \+\n\s*'<span class="sr-route-status-item is-cache"/.test(mjs),
      'the header status cluster starts with the cache chip (marker moved out)');
    // …and it renders inside the meta row's tail, before the badge.
    const tailOpenAt = mjs.indexOf("'<span class=\"sr-meta-tail\">'");
    const calcAt = mjs.indexOf('sr-route-status-item is-calc');
    const badgeAt = mjs.indexOf("'<button type=\"button\" class=\"sr-cache-badge\" data-cache-route=\"'");
    t.assert(tailOpenAt !== -1 && calcAt > tailOpenAt,
      'it lives in the meta row\'s right-aligned tail cluster');
    t.assert(calcAt > 0 && badgeAt > calcAt,
      'it renders BEFORE the offline badge, i.e. to its left', `calc@${calcAt} badge@${badgeAt}`);
    // The marker draws the SHARED stroke list icon (user request 2026-11-19:
    // "use stroke svgs"), so the assertion names the seam instead of a literal
    // emoji — the emoji was only ever the fallback inside `_srSvg`.
    t.assert(/_srSvg\('list',''\)/.test(mjs),
      'the marker draws the shared stroke list icon');
    t.assert(!/M5 13l4 4L19 7/.test(mjs),
      'the inline checkmark path is gone from the panel');
    // The CLUSTER owns the auto margin: two competing `margin-left: auto`s would
    // split the free space and push the clipboard into the middle of the row.
    t.assert(/\.sr-meta-tail \{[^}]*margin-left: auto/.test(css),
      'the tail cluster carries the auto margin (marker + badge stay adjacent)');
    t.assert(/\.sr-meta-tail \.sr-cache-badge \{ margin-left: 0; \}/.test(css),
      'the badge gives up its own auto margin inside the cluster');
    // The tooltip is dictionary-driven in BOTH locales.
    t.assert(/'panel\.savedRoutes\.routeCalculated': 'Route calculated'/.test(i18nSrc)
      && /'panel\.savedRoutes\.routeCalculated': 'Ruta calculada'/.test(i18nSrc),
      'the marker tooltip has EN + ES entries');
  });

  await tester.group('SavedRoutesPanel: offline map download handles unavailable/empty warming', (t) => {
    // Every failure/partial/success branch now lives in the shared controller;
    // this panel's contract is that its button binds to that flow and that a
    // successful warm is the ONLY thing that persists the record marker.
    const ctlSrc = readSrc(path.join(__dirname, '..', 'components', 'OfflineMapAction.mjs'), 'utf8');
    t.assert(/cacheUnavailable/.test(ctlSrc) && /attempted === 0/.test(ctlSrc),
      'the shared controller reports unavailable/empty warming instead of claiming success');
    t.assert(/maxTiles/.test(ctlSrc) && /var MAX_TILES = 2000;/.test(ctlSrc),
      'the shared controller bounds the number of tiles requested');
    t.assert(!/id="sr-cache-btn"/.test(mjsSrc),
      'download-map button is hidden per UI request (no warming progress affordance rendered)');
    const cssSrc = readSrc(path.join(__dirname, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/result\.coverage/.test(ctlSrc) && /result\.capped/.test(ctlSrc),
      'the shared controller reports coverage and bounded partial completion');
    // Persistence gate: never claim “Cached” unless the warm step VERIFIED the
    // tiles truly landed in the SW cache (tiles fetched over the network but
    // not persisted surface a retry + “service worker not ready” instead).
    t.assert(/result && typeof result\.verified/.test(ctlSrc)
      && /verified === 0/.test(ctlSrc)
      && /cacheRetryWaiting/.test(ctlSrc),
      'cache success gates on verified real storage (no lying “Cached” when unpersisted)');
    // User request: after a successful download the button must reflect the
    // cached state and stay clickable (→ delete). Regression for the stuck
    // `disabled ⬇️ Descargar mapa` state — settle() re-enables on EVERY path
    // (success included, before the re-read paints “💾 Cached”).
    t.assert(/function settle\(outcome\) \{[\s\S]{0,200}?button\.disabled = false;/.test(ctlSrc),
      'cache settle re-enables the button (was stuck disabled)');
    t.assert(/'💾 ' \+ t\('panel\.savedRoutes\.cached'/.test(ctlSrc),
      'detected cache renders a 💾 Cached label (not ⬇️ Download map)');
    // A failed warm must not leave a stale download marker behind either.
    t.assert(/outcome\.kind === 'download' && outcome\.ok && route && outcome\.opts/.test(mjsSrc),
      'only a verified download records the route cache marker');
  });

  // ── User-reported regressions on the saved-route surfaces ─────────────
  await tester.group('SavedRoutesPanel: cache truth only for downloaded routes (bug: premature "partial")', (t) => {
    // The shared SW tile cache also holds tiles fetched by ordinary browsing,
    // so coverage alone reported "Partial offline coverage" for a route the
    // user never downloaded. Both the badge reader and the detail CTA require
    // the persisted download marker (mapCachedAt).
    t.assert(/hasDownloadMarker: function \(route\) \{ return !!\(route && route\.mapCachedAt\); \}/.test(mjsSrc),
      'detail cache CTA only reflects a route that was actually downloaded');
    t.assert(/OfflineMapAction\.hydrateBadges\(\{[\s\S]{0,2000}?hasDownloadMarker:/.test(mjsSrc),
      'course badges only claim an offline copy for a route that was really downloaded');
    t.assert(/onStateChange: function \(route, state\) \{[\s\S]{0,200}?_clearRouteCacheInfo\(route\.id\)/.test(mjsSrc),
      'a recorded download that is gone from the tile store drops its marker (no stale claim)');
  });

  // ── The two meta-tail icons are the SAME box ───────────────────────────
  // User report: the route-calculated pip and the offline cache badge sat side
  // by side looking like two different objects. Measured in Chromium before
  // the fix: 21x11 vs 29x28 — 8px narrower, 17px shorter.
  //
  // They are the same KIND of thing (a small square icon chip), so they now
  // share ONE declared box: `--sr-icon-box` on `.sr-meta-tail`, the element
  // that owns both. Two hand-sized rules are how they drifted apart in the
  // first place.
  await tester.group('SavedRoutesPanel.css: meta-tail icons share one box', (t) => {
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    // Declaration block for one selector, matched by EXACT selector text.
    //
    // Three earlier attempts used an escaped RegExp built from string
    // fragments and all three were wrong in a different way: a descendant
    // rule (`.sr-meta-tail .sr-cache-badge`) was mistaken for the base one,
    // and hand-escaped `\s` / `\n` in a JS string literal silently became
    // literal backslashes, so the pattern matched nothing. Splitting the
    // stylesheet into `selector { body }` chunks and comparing selector TEXT
    // has no escaping to get wrong.
    const blocks = (() => {
      const noComments = cssSrc.replace(/\/\*[\s\S]*?\*\//g, '');
      const out = [];
      const re = /([^{}]+)\{([^{}]*)\}/g;
      let m;
      while ((m = re.exec(noComments)) !== null) {
        out.push({ selector: m[1].split(',').map((x) => x.trim()).filter(Boolean), body: m[2] });
      }
      return out;
    })();
    const rule = (sel) => {
      const hit = blocks.find((b) => b.selector.indexOf(sel) !== -1);
      return hit ? hit.body : '';
    };

    // The shared box is declared ONCE, on the tail that owns both icons.
    const tail = rule('.sr-meta-tail', cssSrc);
    t.assert(/--sr-icon-box:\s*\d+px/.test(tail),
      'the tail declares the shared icon box (--sr-icon-box)');
    const declared = /--sr-icon-box:\s*(\d+)px/.exec(tail);
    t.assert(declared !== null, 'precondition: --sr-icon-box carries a px value');
    const box = declared ? declared[1] : null;

    // BOTH rules size themselves from it — neither states its own number.
    for (const [sel, what] of [['.sr-cache-badge', 'the cache badge'],
      ['.sr-route-status-item:not(:has(.sr-route-status-label))', 'the icon-only status chip']]) {
      const body = rule(sel, cssSrc);
      t.assert(body !== '', sel + ' is present in the panel CSS');
      t.assert(new RegExp('width:\\s*var\\(--sr-icon-box').test(body),
        what + ' takes its width from --sr-icon-box (no private size)');
      t.assert(new RegExp('height:\\s*var\\(--sr-icon-box').test(body),
        what + ' takes its height from --sr-icon-box (no private size)');
      t.assert(new RegExp('box-sizing:\\s*border-box').test(body),
        what + ' is border-box, so a border cannot grow it out of the shared box');
    }

    // The badge is a <button>: min-width is what stops a legacy unscoped
    // `button { width: 100% }` from stretching it (AGENTS.md 5.1).
    t.assert(/min-width:\s*var\(--sr-icon-box/.test(rule('.sr-cache-badge', cssSrc)),
      'the cache badge also states min-width, so a bare-element button rule cannot stretch it');

    // A WORD must not be squashed into the square — the label-bearing chips
    // (Cached / Partial) are excluded by the :has() discriminator.
    t.assert(/:not\(:has\(\.sr-route-status-label\)\)/.test(cssSrc),
      'the square box applies only to chips with no .sr-route-status-label');
    t.assert(/:has\(/.test(cssSrc),
      'precondition: :has() is the discriminator (already used across these stylesheets)');

    // Every use falls back to a px value, so the badge keeps its size on the
    // condensed detail card where it is NOT inside .sr-meta-tail.
    const uses = cssSrc.match(/var\(--sr-icon-box[^)]*\)/g) || [];
    t.assert(uses.length >= 6 && uses.every((u) => /,\s*\d+px\s*\)/.test(u)),
      'every var(--sr-icon-box) use carries a px fallback (' + uses.length + ' uses)');

    // One owner: the size is declared in exactly one place.
    const defs = cssSrc.match(/--sr-icon-box:\s*\d+px/g) || [];
    t.assert(defs.length === 1,
      '--sr-icon-box is declared exactly once (found ' + defs.length + ' declarations)');
  });

  // ── The status dots were unreachable code ─────────────────────────────
  // `_refreshCacheBadges` ended with a bare
  // `return window.OfflineMapAction.hydrateBadges({...})`, so the 14 lines
  // after it — which mirror the resolved badge state onto each row's inline
  // `[data-route-status]` dot — NEVER RAN. A route with a real offline copy
  // therefore still read as uncached in the list. ESLint reported it as
  // unreachable; the user-visible effect was a stale dot.
  //
  // The fix cannot simply move the block above the call: hydrateBadges paints
  // the badges ASYNCHRONOUSLY and the block READS that painted state
  // (`badgeEl.hidden` / `.cached` / `.partial`), so a synchronous run would
  // read the PREVIOUS render. The behaviour is pinned for real below, with a
  // seam that settles one microtask late, so the ordering is exercised rather
  // than assumed. This is the same defect as the trip designer's
  // tdRefreshRouteCacheBadges (js/views/trip-designer/map.mjs), which is
  // pinned by js/views/trip-designer/map.tests.js.
  await tester.group('SavedRoutesPanel: the status-dot sync runs, and follows the async badge paint', (t) => {
    t.assert(!/return window\.OfflineMapAction\.hydrateBadges/.test(mjsSrc),
      'no bare `return hydrateBadges(...)` strands the dot block (the ESLint finding)');
    t.assert(/painted\.then\(syncStatusDots, syncStatusDots\)/.test(mjsSrc),
      'the dot sync is attached to the paint promise and runs on BOTH outcomes');

    // Behavioural: slice the function out and drive it against a fake DOM.
    const FN_START = 'function _refreshCacheBadges(slotEl) {';
    const start = mjsSrc.indexOf(FN_START);
    t.assert(start !== -1, 'precondition: _refreshCacheBadges is present in the source');
    // Brace-match to slice exactly this function.
    let depth = 0, i = mjsSrc.indexOf('{', start), end = i;
    for (; i < mjsSrc.length; i++) {
      if (mjsSrc[i] === '{') depth++;
      else if (mjsSrc[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    const fnSrc = mjsSrc.slice(start, end + 1);

    const run = async (paint) => {
      const badge = {
        hidden: true,
        classList: { _s: new Set(), contains(c) { return this._s.has(c); } },
      };
      const cacheItem = { hidden: true };
      const partialItem = { hidden: true };
      const statusEl = {
        attrs: {},
        setAttribute(k, v) { this.attrs[k] = v; },
        getAttribute(k) { return k === 'data-route-status' ? 'r1' : this.attrs[k]; },
        querySelector(sel) {
          if (sel === '.sr-route-status-item.is-cache') return cacheItem;
          if (sel === '.sr-route-status-item.is-partial') return partialItem;
          return null;
        },
      };
      const slotEl = {
        querySelectorAll: (sel) => (sel === '[data-route-status]' ? [statusEl] : []),
        querySelector: () => badge,
      };
      let settle;
      const painted = new Promise((res) => { settle = res; });
      const ctx = {
        window: { OfflineMapAction: { hydrateBadges: () => painted } },
        _loadRoutes: () => [{ id: 'r1', mapCachedAt: 1700000000, mapCacheZoomMin: 12, mapCacheZoomMax: 16 }],
        _t: (k, f) => f,
        Promise, Object, String, Array, Math, Boolean, console,
      };
      vm.createContext(ctx);
      vm.runInContext(fnSrc, ctx);
      const ret = ctx._refreshCacheBadges(slotEl);
      const before = { cached: statusEl.attrs['data-cached'], cacheHidden: cacheItem.hidden };
      Promise.resolve().then(() => { paint(badge); settle(1); });
      await painted;
      await new Promise((r) => setTimeout(r, 0));
      return { ret, before, badge, statusEl, cacheItem, partialItem };
    };

    return Promise.all([
      run((b) => { b.hidden = false; b.classList._s.add('cached'); }).then((r) => {
        t.assert(r.before.cached === undefined && r.before.cacheHidden === true,
          'nothing is synced before the badges resolve (a sync here would read stale state)');
        t.assert(r.statusEl.attrs['data-cached'] === 'true',
          'data-cached follows the resolved route marker');
        t.assert(r.cacheItem.hidden === false,
          'the cached dot is SHOWN once the badge is painted (the bug: it never was)');
        t.assert(r.partialItem.hidden === true,
          'the partial dot stays hidden for a full cache');
      }),
      run((b) => { b.hidden = true; }).then((r) => {
        t.assert(r.cacheItem.hidden === true,
          'a failed cache read leaves the dot hidden (no false "cached" claim)');
      }),
      run((b) => { b.hidden = false; b.classList._s.add('partial'); }).then((r) => {
        t.assert(r.partialItem.hidden === false, 'a partial cache lights the partial dot');
        t.assert(r.cacheItem.hidden === true, 'a partial cache does NOT light the cached dot');
      }),
    ]).then(() => {
      t.assert(true, 'async ordering exercised (deferred seam, one microtask late)');
    });
  });

  await tester.group('SavedRoutesPanel: preview map starts clean on the shared singleton (bug: stale waypoints)', (t) => {
    // The inline map is a singleton the shell never rebuilds, so the Map
    // editor's waypoint pins / polyline were still on screen when Saved
    // Routes drew its preview.
    const mlSrc = require(path.join(__dirname, '..', '..', 'scripts', 'map-leaflet-test-stack.cjs')).source();
    t.assert(/clearRouteOverlays\(map\)/.test(mlSrc) && /clearRouteOverlays: clearRouteOverlays/.test(mlSrc),
      'mapLeaflet exposes the shared clearRouteOverlays helper');
    t.assert(/onReady: function \(\) \{[\s\S]{0,600}?clearRouteOverlays\(\)[\s\S]{0,400}?_drawPreviewRoute\(route\)/.test(mjsSrc),
      'the preview boot drops stale route overlays BEFORE drawing this route');
  });

  await tester.group('SavedRoutesPanel: Plan Trip runs the shared route → designer journey', (t) => {
    // The journey itself (leave the stacked inspector, flip the shell mode,
    // mount the designer next tick WITH the route, behind the shared
    // create-trip gate) is owned by js/route-actions.mjs so the row menu's
    // 🧭 Use in a Trip performs the SAME action (user request). This handler
    // resolves which route the CTA belongs to and delegates — the journey's
    // own behaviour is driven in js/route-actions.tests.js, where the real
    // module can be mounted against a fake DOM.
    const planBlock = mjsSrc.slice(mjsSrc.indexOf("querySelector('#sr-plan-btn')"), mjsSrc.indexOf("querySelector('#sr-draw-cancel')"));
    t.assert(planBlock.length > 0, 'Plan Trip handler is locatable');
    t.assert(/getAttribute\('data-route-id'\)/.test(planBlock) && /_findRoute\(_planId\)/.test(planBlock),
      'Plan Trip resolves the route it belongs to (the detail CTA carries its id)');
    t.assert(/_planTripWithRoute\(_planRoute\)/.test(planBlock),
      'Plan Trip hands that route to the shared journey');
    t.assert(!/globalMountTripDesignerView/.test(planBlock)
      && !/globalConfirmTripCreation/.test(planBlock),
      'the panel keeps no private copy of the sequence');
    const shared = readSrc(path.join(__dirname, '..', '..', 'js', 'route-actions.mjs'), 'utf8');
    t.assert(/function planTripWithRoute\(route\)/.test(shared)
      && /globalMountTripDesignerView\(canvas, route \? \{ route: route \} : \{\}\)/.test(shared),
      'the shared journey hands the route over as an explicit mount prop');
    t.assert(/globalConfirmTripCreation\(go\)/.test(shared),
      'the shared discard-active-trip gate still runs first');
    t.assert(/planTripWithRoute: planTripWithRoute/.test(shared),
      'the journey is exposed to the row menu too');
    t.assert(/case 'use-trip': _useInTrip\(routeId\); break;/.test(shared)
      && /planTripWithRoute\(route\)/.test(shared.slice(shared.indexOf('function _useInTrip'))),
      'Use in a Trip runs the same journey instead of only flipping the shell mode');
  });

  await tester.group('Route title inline rename (user request)', (t) => {
    // Detail title renders an editable name + pencil that renames via the
    // shared route-actions module (same storage adapter as other mutations).
    t.assert(/id="sr-detail-title"/.test(mjsSrc),
      'detail title container has id (sr-detail-title)');
    t.assert(/id="sr-title-text"/.test(mjsSrc) && /id="sr-title-rename"/.test(mjsSrc),
      'title renders a label span + rename button');
    t.assert(/data-route-id="/.test(mjsSrc) && /sr-detail-title/.test(mjsSrc),
      'title container carries the route id for the rename binding');
    t.assert(/querySelector\('#sr-title-rename'\)/.test(mjsSrc)
      && /_beginTitleEdit\(\)/.test(mjsSrc)
      && /_finishTitleEdit\(input\)/.test(mjsSrc),
      'rename button + input editor are wired in bindEvents');
    t.assert(/key === 'Enter'/.test(mjsSrc) && /key === 'Escape'/.test(mjsSrc),
      'Enter persists, Escape cancels the inline rename');
    t.assert(/_renameRoute\(rid,\s*val\)/.test(mjsSrc),
      'title editor persists through _renameRoute');
    // The shared route-actions factory implements + exposes rename (persist
    // against window.TripDialedStorage or localStorage, skip no-op rename,
    // toast feedback, host.rerender refresh).
    t.assert(/function _renameRoute\(id,\s*newName\)/.test(routeActionsSrc),
      'route-actions defines _renameRoute');
    t.assert(/rename: _renameRoute/.test(routeActionsSrc),
      'route-actions factory exposes rename');
    t.assert(/name cannot be empty/.test(routeActionsSrc) && /name === route\.name/.test(routeActionsSrc),
      'rename trims + rejects empty / no-op renames');
    t.assert(/String\(routes\[i\]\.id == null \? '' : routes\[i\]\.id\) === wanted/.test(routeActionsSrc),
      'rename matches the stored route using the normalized id');
    t.assert(/host\.rerender/.test(routeActionsSrc) && /renamed/.test(routeActionsSrc),
      'rename re-renders host and toasts confirmation');
    // i18n parity for the three new strings.
    const i18nSrcR = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    ['rename', 'renamed', 'nameEmpty'].forEach((k) => {
      const re = new RegExp("'panel\\.savedRoutes\\." + k + "'");
      t.assert(re.test(i18nSrcR) && i18nSrcR.split(re).length - 1 >= 2,
        'i18n key panel.savedRoutes.' + k + ' present in EN + ES');
    });
  });

  await tester.group('SavedRoutesPanel: editable activity badge opens a picker that persists the change', (t) => {
    // The route card badge becomes an editable control: clicking opens a
    // floating picker listing the built-in activities + the saved custom one.
    t.assert(/sr-badge--editable/.test(mjsSrc) && /data-route-activity=\".*route\.id/.test(mjsSrc),
      'route badge is editable and carries the route id');
    t.assert(/sr-badge-caret/.test(mjsSrc) && /changeActivity/.test(mjsSrc),
      'editable badge shows a caret + localized title');
    t.assert(/function _openActivityPicker/.test(mjsSrc) && /data-route-activity-opt/.test(mjsSrc),
      'badge opens an inline picker with selectable activity options');
    t.assert(/ACTIVITY_ORDER\[/.test(mjsSrc) && /customActivityName/.test(mjsSrc),
      'picker lists the canonical activities + the saved custom activity');
    t.assert(/_changeRouteActivity\(rid,\s*val/.test(mjsSrc),
      'picking an activity persists through _changeRouteActivity (setActivity)');
    t.assert(/document\.addEventListener\('click', _closeActivityPickerIfOutside/.test(mjsSrc),
      'picker closes on outside click');
    // Toggle: the badge stops propagation, so the document closer never sees a
    // second press — the picker owns its own dismiss (same contract as ⋯).
    t.assert(/_activityPickerTrigger === triggerEl/.test(mjsSrc)
      && /_closeActivityPicker\(\).*\n\s*return;/.test(mjsSrc.split('function _openActivityPicker')[1] || ''),
      'pressing the same badge again closes its picker instead of rebuilding it');
    // The shared route-actions factory implements + exposes setActivity and
    // saves through the canonical store (no ad-hoc localStorage bypass).
    t.assert(/function _setActivity\(id,\s*value/.test(routeActionsSrc),
      'route-actions defines _setActivity');
    t.assert(/setActivity: _setActivity/.test(routeActionsSrc),
      'route-actions factory exposes setActivity');
    t.assert(/routes\[i\]\.activity = val/.test(routeActionsSrc) && /_saveRoutes\(routes\)/.test(routeActionsSrc),
      'setActivity mutates the stored route and saves through the canonical store');
    t.assert(/host\.rerender/.test(routeActionsSrc) && /activityChanged/.test(routeActionsSrc),
      'setActivity re-renders host and toasts confirmation');
    t.assert(/custom === 'custom'/.test(routeActionsSrc) || /val === 'custom'/.test(routeActionsSrc),
      'custom activity is preserved with its stored name');
    // i18n parity for the activity strings.
    const i18nSrcAct = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    ['activityChanged', 'changeActivity'].forEach((k) => {
      const re = new RegExp("'panel\\.savedRoutes\\." + k + "'");
      t.assert(re.test(i18nSrcAct) && i18nSrcAct.split(re).length - 1 >= 2,
        'i18n key panel.savedRoutes.' + k + ' present in EN + ES');
    });
  });

  await tester.group('SavedRoutesPanel: action menu dispatches the clicked route', (t) => {
    t.assert(/data-action.*data-route-id/.test(routeActionsSrc),
      'action buttons carry their route id');
    t.assert(/var buttonRouteId = btn\.getAttribute\('data-route-id'\)/.test(routeActionsSrc),
      'menu dispatch reads the clicked button route id');
    t.assert(/if \(buttonRouteId\) rid = buttonRouteId/.test(routeActionsSrc),
      'clicked route id takes precedence over stale menu state');
    // Regression (user report: Export PDF + Delete in the ⋯ menu did
    // nothing): the menu's click handler must preventDefault + stopPropagation,
    // then dispatch through _runRouteAction for the clicked button — a plain
    // inner <button> inside the menu would otherwise be swallowed by the
    // document-level outside-click closer or default button behaviour.
    t.assert(/e\.preventDefault\(\);/.test(routeActionsSrc)
      && /e\.stopPropagation\(\);/.test(routeActionsSrc),
      'menu click handler preventDefaults + stops propagation');
    t.assert(/if \(rid\) _runRouteAction\(action, rid\);/.test(routeActionsSrc),
      'menu click dispatches the action through _runRouteAction');
  });

  await tester.group('SavedRoutesPanel: route actions read both storage formats (no vanish / no stale shadow)', (t) => {
    // The FLAT key is canonical (panel + widgets read/write it directly), so
    // route actions must read it FIRST and prefer it when it holds data.
    // A stale EMPTY namespaced array must never shadow real routes — that
    // made _findRoute() miss every route and fire the misleading
    // "route unavailable" warning on edit.
    t.assert(/localStorage\.getItem\(ROUTE_STORAGE_KEY\)/.test(routeActionsSrc),
      'route actions read the canonical flat route key');
    t.assert(/if \(Array\.isArray\(parsed\) && parsed\.length\) return parsed/.test(routeActionsSrc)
      || /Array\.isArray\(parsed\) && parsed\.length/.test(routeActionsSrc),
      'flat key with data wins over a stale empty namespaced array');
    t.assert(/TripDialedStorage\.get\(ROUTE_STORAGE_KEY, \[\]\)/.test(routeActionsSrc),
      'route actions still consult the namespaced adapter as a fallback');
    // Writes must NOT retire the flat key: the old { migrate: true } deleted
    // td_saved_routes while the panel/widgets still read it, so routes
    // vanished after any action save and edits broke. It now writes flat and
    // mirrors to the adapter without remove.
    t.assert(!/migrate:\s*true/.test(routeActionsSrc),
      'route action saves no longer retire the flat key (no route vanish)');
    t.assert(/localStorage\.setItem\(ROUTE_STORAGE_KEY, JSON\.stringify\(routes\)\)/.test(routeActionsSrc),
      'action saves write the canonical flat key');
  });

  await tester.group('SavedRoutesPanel: edit route validates and passes the saved route', (t) => {
    t.assert(/Array\.isArray\(route\.waypoints\)/.test(routeActionsSrc),
      'edit validates the saved waypoint array');
    t.assert(/routeId: String\(route\.id\)/.test(routeActionsSrc),
      'edit passes a normalized route id to MapPanel');
    t.assert(/mountPanel\('map',[\s\S]*?waypoints: waypoints/.test(routeActionsSrc),
      'edit passes the saved waypoints to MapPanel');
    t.assert(/opened === false/.test(routeActionsSrc),
      'edit reports navigation failure instead of claiming success');
  });

  await tester.group('SavedRoutesPanel: delete route cannot silently no-op (storage split-brain fix)', (t) => {
    // User report: "delete route doesn't work". Locked by the storage fix —
    // delete reads a FRESH route list through the canonical flat-first
    // _loadRoutes (never a stale cell) and filters by the requested id, so a
    // split-brain namespaced key can no longer make _findRoute miss and make
    // _deleteRoute return silently (no dialog, no removal).
    t.assert(/function _deleteRoute\(id\)[\s\S]*?_findRoute\(id\)/.test(routeActionsSrc)
      || /_deleteRoute\(id\)[\s\S]*?_findRoute\(id\)/.test(routeActionsSrc),
      'delete resolves the route via _findRoute before acting');
    t.assert(/if \(!route\) return;/.test(routeActionsSrc),
      'delete exits early when the route is genuinely absent — but only after the flat-first lookup');
    t.assert(/var routes2 = _loadRoutes\(\);/.test(routeActionsSrc),
      'delete re-reads a FRESH route list inside doDelete (no stale closure)');
    t.assert(/routes2 = routes2\.filter/.test(routeActionsSrc)
      && /id as wantedId|wantedId = String/.test(routeActionsSrc),
      'delete filters by the normalized requested route id');
    t.assert(/String\(r2 && r2\.id == null \? '' : r2\.id\) !== wantedId/.test(routeActionsSrc),
      'delete removes only the exact matching route');
    t.assert(/_saveRoutes\(routes2\)/.test(routeActionsSrc)
      && /host\.rerender/.test(routeActionsSrc),
      'confirmed delete persists through the canonical store and re-renders the list');
    // The confirm latch sits between the action and the removal — never a
    // bare filter-and-save that ignores the shared confirmation dialog.
    t.assert(/globalShowConfirmDialogV2\s*\(|onConfirm:\s*doDelete/.test(routeActionsSrc),
      'delete goes through the shared confirmation dialog');
  });

  await tester.group('GPX export accepts route ids from DOM data attributes', (t) => {
    t.assert(/String\(id == null \? '' : id\)/.test(routeActionsSrc),
      'route lookup normalizes ids before comparing stored records');
    t.assert(/Array\.isArray\(route\.waypoints\)/.test(routeActionsSrc),
      'GPX export validates the stored waypoint array');
    t.assert(/buildGpx\(\{ name: route\.name, waypoints: waypoints, track: track \}\)/.test(routeActionsSrc),
      'GPX export passes the validated waypoints + the routed track to the shared builder');
    // A designer-calculated route carries its literal GPX, but that literal is
    // the FALLBACK, not the source: `_exportGpx` re-serializes through the
    // shared builder first, because the builder now writes the <wpt> stops
    // beside the <trk> geometry and a GPX cached before that carries no stops
    // at all (exporting it verbatim handed the user a file whose stops were
    // silently gone). A manual trip still round-trips whenever the builder
    // produces nothing.
    t.assert(/var gpxText = window\.mapLeaflet\.buildGpx\([\s\S]{0,140}?\|\| \(\(typeof route\.gpx === 'string' && route\.gpx\) \? route\.gpx : null\)/.test(routeActionsSrc),
      'the cached literal GPX is exported when the builder yields nothing (manual === imported)');
    t.assert(/var coords = \(route\.routeFeature && route\.routeFeature\.geometry/.test(routeActionsSrc),
      'a route with geometry exports its full track, not just the chain points');
  });

  await tester.group('Map edit preserves the saved route title on save', (t) => {
    const mapSrc = readSrc(path.join(PANEL_DIR, 'MapPanel.mjs'), 'utf8');
    // The editable sidebar title (_routeTitle) wins when set; otherwise the
    // preserved saved-route name (_editRouteName) is preferred over the
    // geocoded waypoint-derived title for edit drills.
    t.assert(/_routeTitle && _routeTitle\.trim\(\)[\s\S]{0,160}?_editRouteName \|\| _geocodedName/.test(mapSrc),
      'edited routes prefer the preserved title over geocoded waypoint names');
    t.assert(/\(_geocodedName \|\|/.test(mapSrc),
      'new routes still use the generated/geocoded title fallback');
  });

  await tester.group('PDF export always completes with a printable fallback', (t) => {
    t.assert(/Promise\.resolve\(_renderPdfRouteMapImage\(route, opts\)\)/.test(routeActionsSrc),
      'PDF export normalizes the optional raster renderer promise');
    t.assert(/renderPromise\.catch\(function \(\) \{ return null; \}\)\.then/.test(routeActionsSrc),
      'PDF export falls back when raster rendering rejects');
    t.assert(/_buildRoutePdfHtml\(route, mapDataUrl\)/.test(routeActionsSrc),
      'PDF report is written after raster success or fallback');
    t.assert(/exportPdfFailed/.test(routeActionsSrc),
      'document failures surface a user-facing warning');
  });

  await tester.group('Export PDF reports a blocked popup instead of a misleading no-waypoints toast', (t) => {
    // Regression: window.open returning null (popup blocker) previously
    // showed "No waypoints to export" and did nothing. It must surface a
    // distinct, actionable allow-pop-ups message and NOT claim the route
    // is empty.
    t.assert(routeActionsSrc.indexOf("exportPdfBlocked") !== -1,
      'export uses a dedicated exportPdfBlocked i18n key for a suppressed print window');
    t.assert(/if \(!w\) \{[\s\S]*?exportPdfBlocked/.test(routeActionsSrc),
      'a null print window routes to the blocked-popup message');
    t.assert(routeActionsSrc.indexOf('noWaypoints') === -1 ||
      routeActionsSrc.indexOf('exportPdfBlocked') !== -1,
      'the export no longer claims no-waypoints on a suppressed popup');
    const i18nMap = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const reEn = new RegExp("'panel\\.savedRoutes\\.exportPdfBlocked':");
    const reEs = new RegExp("'panel\\.savedRoutes\\.exportPdfBlocked': 'La ventana para imprimir fue bloqueada");
    t.assert(reEn.test(i18nMap) && reEs.test(i18nMap),
      'exportPdfBlocked i18n key present in EN + ES');
  });

  await tester.group('PDF export embeds a real raster map (user request)', (t) => {
    // _buildRoutePdfHtml(route, rasterMapDataUrl) embeds the basemap image
    // when a data-URL is supplied (validated to data:image/png;base64 so it
    // never interpolates uncontrolled input), else falls back to the vector
    // schematic — the export never depends on tiles.
    t.assert(/function _buildRoutePdfHtml\(route,\s*rasterMapDataUrl\)/.test(routeActionsSrc),
      'PDF composer accepts an optional raster map data-URL');
    t.assert(/\/\^data:image\\\/png;base64,/.test(routeActionsSrc),
      'raster map is embedded only after a data:image/png;base64 scheme check');
    t.assert(/\^data:image\\\/png;base64,/.test(routeActionsSrc) && /: _buildRoutePdfMapSvg\(route\)/.test(routeActionsSrc),
      'falls back to the offline vector schematic when no raster map');
    // The raster renderer exists and is async (returns a Promise), guarded with
    // safe fallbacks to null on missing canvas / too-large grid.
    t.assert(/function _renderPdfRouteMapImage\(route,\s*opts\)/.test(routeActionsSrc),
      'raster map renderer present (routes map opts through zoom/detail presets)');
    t.assert(/crossOrigin = 'anonymous'/.test(routeActionsSrc),
      'tiles load with crossOrigin=anonymous (canvas never tainted)');
    t.assert(/toDataURL\('image\/png'\)/.test(routeActionsSrc),
      'rendered route map serialised to a PNG data-URL');
    t.assert(/_loadPdfTile\(/.test(routeActionsSrc) && /_pdfTileGrid\(/.test(routeActionsSrc) && /_fitPdfZoom\(/.test(routeActionsSrc),
      'tile fetch + grid + fit-zoom helpers present');
    // Export flow is async-safe: window written only after the map resolves.
    t.assert(/window\.open\('',\s*'_blank'\)/.test(routeActionsSrc)
      && /renderPromise\.catch\(function \(\) \{ return null; \}\)\.then/.test(routeActionsSrc),
      'export opens the print window and writes after the raster map resolves or falls back');
    // i18n: routeMapAlt has both locales.
    const i18nMap = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const reAlt = new RegExp("'panel\\.savedRoutes\\.routeMapAlt'");
    t.assert(reAlt.test(i18nMap) && i18nMap.split(reAlt).length - 1 >= 2,
      'i18n key panel.savedRoutes.routeMapAlt present in EN + ES');
    // Regression: OSM's tile usage policy REQUIRES a valid HTTP Referer and
    // blocks requests with none ("Access blocked — referer is required by
    // tile usage policy of openstreetmap") — the PDF raster map came out
    // blank/grey. Every tile loader (shared mapLeaflet renderer the panel
    // delegates to) must send an 'origin' referer, never 'no-referrer'.
    const mapLeafletSrc = require(path.join(__dirname, '..', '..', 'scripts', 'map-leaflet-test-stack.cjs')).source();
    t.assert(!/referrerPolicy = 'no-referrer'/.test(mapLeafletSrc),
      'no tile loader strips the Referer (OSM tile policy blocks no-referrer)');
    t.assert(/referrerPolicy = 'origin'/.test(mapLeafletSrc),
      'tile loaders send an origin referer (OSM-compliant + privacy-preserving)');
  });

  await tester.group('Sidebar collapse stays CSS-only (no blank map) + detail chevron matches the grip (user request)', (t) => {
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    // 1. Collapsing the sidebar must NOT trigger a full rerender (which would
    //    rescue + re-boot the Leaflet map mid-transition and blank it). The
    //    toggle toggles a class on #sr-sidebar and invalidatesSize afterward.
    t.assert(/classList\.toggle\('collapsed', _sidebarCollapsed\)/.test(mjsSrc),
      'sidebar collapse toggles the .collapsed class on the element (CSS-only)');
    t.assert(/setAttribute\('aria-expanded'/.test(mjsSrc)
      && !/\bsr-sidebar-toggle\b[\s\S]{0,400}?_rerender\(\)/.test(mjsSrc),
      'collapsed state synced to aria-expanded without a full rerender');
    t.assert(/invalidateSize\(\)/.test(mjsSrc) && /mapInstance/.test(mjsSrc),
      'map invalidateSize() runs after the width transition settles');
    // The collapsed visual is the canonical SideDrawer rail with hidden body.
    t.assert(!/\.sr-sidebar\.collapsed,/.test(cssSrc)
      && /\.sr-sidebar\.td-side-drawer--collapsed \{/.test(mjsSrc) === false
      && /classList\.toggle\('collapsed', _sidebarCollapsed\)/.test(mjsSrc)
      && /classList\.toggle\('td-side-drawer--collapsed', _sidebarCollapsed\)/.test(mjsSrc),
      'collapsed sidebar uses the shared rail with hidden content');
    // 2. The detail section has NO disclosure any more (user request): it is
    //    always expanded. Every rule the retired control needed is gone — the
    //    grouped grip-family selectors, its 28px box, the chevron rotation and
    //    the whole `.sr-detail.collapsed` fold — so there is no half-removed
    //    state that could hide the section with no way back.
    t.assert(!/sr-detail-collapse/.test(cssSrc) && !/sr-detail-collapse/.test(mjsSrc),
      'no detail-collapse control survives in markup or CSS');
    t.assert(!/\.sr-detail\.collapsed/.test(cssSrc) && !/_detailCollapsed/.test(mjsSrc),
      'the collapsed fold (class + module state) is gone');
    // The header paints no surface of its own (user request): a second darker
    // panel inside an already-dark .sr-detail. The divider is all that is left.
    const detailHeaderRule = (cssSrc.match(/\.sr-detail-header \{[^}]*\}/) || [''])[0];
    t.assert(detailHeaderRule.length > 0 && !/background/.test(detailHeaderRule),
      'the detail header rule sets no background', detailHeaderRule);
    t.assert(/border-bottom: 1px solid/.test(detailHeaderRule),
      'its divider stays (it is what separates the header from the body)');
    // 3. The section renders EXPANDED from the markup: `.sr-detail` carries no
    //    state class, and the body follows the header directly (nothing sits
    //    between them that could hide it).
    t.assert(/return '<div class="sr-detail">'/.test(mjsSrc),
      'the detail section renders with no state class at all');
    t.assert(/class="sr-detail">' \+\s*\n\s*'<div class="sr-detail-body"/.test(mjsSrc),
      'the body is the section\u2019s first child (nothing can fold it away)');
    // …and the retired preference is cleaned up on mount rather than left as an
    // orphan value nothing reads.
    t.assert(/_dropRetiredDetailState\(\);/.test(mjsSrc)
      && !/getItem\(RETIRED_DETAIL_KEY/.test(mjsSrc),
      'mount drops the retired preference and never reads it');
  });

  await tester.group('GPX import flow creates a saved route via the shared parser (user request)', (t) => {
    const i18nSrc = readSrc(path.join(PANEL_DIR, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    // The guided flow itself now lives in the SHARED js/route-importer.mjs
    // (single source of truth with MapPanel) — these groups check the panel's
    // delegation + the module's contract.
    const importerSrc = readSrc(path.join(PANEL_DIR, '..', '..', 'js', 'route-importer.mjs'), 'utf8');
    // The standalone footer Import GPX CTA was removed (user request) — the
    // ⋯ popover's Import route action + drag-and-drop are the entry points.
    t.assert(!/id="sr-import-gpx"/.test(mjsSrc) && !/_buildImportGpxBtn/.test(mjsSrc),
      'standalone sr-import-gpx button + builder removed');
    t.assert(/_importGpxRoute/.test(mjsSrc),
      'the shared import handler remains (wired from the ⋯ popover + drop zone)');
    // The whole guided flow is delegated to the SHARED importer module
    // (same source of truth as MapPanel) — the panel never parses or builds
    // overlay markup itself.
    t.assert(/window\.RouteImporter\.startWithFile\(file, _importFlowOpts\(\)\)/.test(mjsSrc)
      && /window\.RouteImporter\.start\(_importFlowOpts\(\)\)/.test(mjsSrc),
      'panel delegates the import flow to the shared RouteImporter (same importer as MapPanel)');
    t.assert(/function _importFlowOpts/.test(mjsSrc)
      && /maxWaypoints: 1000/.test(mjsSrc) && /showActivity: true/.test(mjsSrc),
      'panel configures the shared importer (1000-waypoint cap, activity picker on)');
    t.assert(!/new\s+DOMParser[\s\S]{0,120}?trkpt/.test(mjsSrc)
      && /window\.GpxParser\s*\.\s*parse/.test(importerSrc),
      'parsing stays in the shared importer via the GpxParser bridge (no inline DOMParser in the panel)');
    // The parsed route is persisted through the canonical saveRoute adapter,
    // after the pre-import review step (user request: drop→review summary→
    // confirm→progress→import→done).
    t.assert(/var route = saveRoute\(\{[\s\S]*?waypoints: f\.wps/.test(mjsSrc),
      'imported waypoints are persisted via saveRoute');
    // Duration unit regression: the import computes durMin (minutes) for the
    // overlay cards but must persist SECONDS — the panel/PDF read
    // route.duration through _fmtDuration(totalSec), and draw-mode/MapPanel
    // save seconds too. Persisting minutes made an 82.9 km walk show as
    // "18m" (1105 min read as 1105 s).
    t.assert(/duration: Math\.round\(f\.durMin \* 60\)/.test(mjsSrc),
      'import persists duration in SECONDS (durMin minutes × 60), matching the _fmtDuration contract');
    t.assert(/\/\/ SECONDS, not minutes/.test(mjsSrc),
      'unit note documents the seconds contract at the persistence site');
    // F8: the saved route keeps the activity's transport profile instead of a
    // blanket 'walk' for every import.
    t.assert(/transportMode: f\.transportMode \|\| 'walk'/.test(mjsSrc),
      'F8: the import persists the activity transport profile (walk/cycle)');
    // F17: Number() guard so an imported string distance can never throw.
    t.assert(/\(Number\(r\.distance\) \|\| 0\)\.toFixed\(1\)/.test(mjsSrc),
      'F17: getContent guards a string distance with Number()');
    // F14: the body-appended activity picker is closed on unmount.
    t.assert(/function unmount\(\) \{[\s\S]*?_closeActivityPicker\(\)/.test(mjsSrc),
      'F14: unmount closes the floating activity picker (no stale overlay)');
    t.assert(/maxSize/.test(importerSrc) && /gpxTooLarge/.test(importerSrc),
      'import size guard + oversized toast wiring live in the shared importer');
    // Guided overlay flow: preview (pre-import summary), progress bar, done
    // summary, and the empty-state drop zone all exist.
    t.assert(/function _startGpxImport/.test(mjsSrc),
      'picker + drag-drop both share the _startGpxImport entry point');
    t.assert(/data-sr-drop-zone/.test(mjsSrc) && /\_startGpxImport\(file\)/.test(mjsSrc),
      'empty state is a GPX drop target wired to the import flow');
    // User request: the empty state must also expose a visible "Import from
    // file" button (not only the drop hint), wired to the guided importer so
    // someone with no saved routes can still load a .gpx/.kml/.kmz.
    t.assert(/id="sr-empty-import"/.test(mjsSrc) && /importFile/.test(mjsSrc),
      'empty state has an Import from file button with a localized label');
    t.assert(/sr-empty-import[\s\S]{0,200}?_importGpxRoute\(\)/.test(mjsSrc),
      'empty-state Import button opens the guided file importer');
    // User request: the done card's "View Route" opens the freshly imported
    // route in the map EDITOR (edit mode), not just a passive selection.
    t.assert(/onView: function \(f\) [\s\S]{0,400}?_editRoute\(id\)/.test(mjsSrc),
      '"View Route" opens the imported route in edit mode via the map editor');
    // i18n parity for the import-file string (EN + ES).
    const i18nSrcIF = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const reIF = /'panel\.savedRoutes\.importFile'/;
    t.assert(reIF.test(i18nSrcIF) && i18nSrcIF.split(reIF).length - 1 >= 2,
      'i18n key panel.savedRoutes.importFile present in EN + ES');
    t.assert(/stage === 'preview'/.test(importerSrc) && /stage === 'progress'/.test(importerSrc)
      && /stage === 'done'/.test(importerSrc),
      'shared importer overlay has preview (review), progress bar, and done summary stages');
    t.assert(/sr-import-progress-fill/.test(importerSrc) && /function _runProgress/.test(importerSrc),
      'shared importer shows a progress bar while saving');
    // Real read progress for genuinely large files: the FileReader's
    // onprogress drives the bar from actual bytes (e.loaded / e.total)
    // during the reading phase instead of a frozen placeholder.
    t.assert(/reader\.onprogress/.test(importerSrc) && /e\.loaded \/ e\.total/.test(importerSrc),
      'shared importer drives large-file read progress from FileReader.onprogress bytes');
    // The progress card is painted on confirm (stage → 'progress' re-render)
    // — previously the bar stayed invisible during import because the
    // preview card was never replaced by the progress card.
    t.assert(/f\.stage = 'progress';[\s\S]{0,300}?_renderOverlay\(f, f\._container\)/.test(importerSrc),
      'shared importer paints the progress card on confirm (was invisible before)');
    // The 1000-waypoint cap is honored in the summaries: the parser's true
    // pre-cap count + truncation flag are captured on the flow, shown as
    // "N / M" in the waypoints stat, and explained by the cap note.
    t.assert(/totalWps/.test(importerSrc) && /truncatedTo/.test(importerSrc)
      && /f\.totalWps \? ' \/ ' \+ f\.totalWps/.test(importerSrc),
      'shared importer preview/done waypoints show the true count behind the waypoint cap');
    t.assert(/function _capNoteHtml/.test(importerSrc)
      && /importCapped/.test(importerSrc),
      'cap notice rendered in the shared importer review/done summaries');
    // i18n: the import key is declared in BOTH locales.
    t.assert(/'panel\.savedRoutes\.importGpx': 'Import GPX'/.test(i18nSrc)
      && /'panel\.savedRoutes\.importGpx': 'Importar GPX'/.test(i18nSrc),
      'importGpx i18n key in EN + ES');
    // Unified import (user request): the single import entry now accepts
    // KML/KMZ too and routes to the right parser by filename — no second
    // "Import KML" button to confuse the UI.
    t.assert(/input\.accept = opts\.accept \|\| '\.gpx,\.xml,\.kml,\.kmz'/.test(importerSrc),
      'shared importer file picker accepts GPX + KML/KMZ together');
    t.assert(/\(\\.km\[lz\]\)\$\/i\.test/.test(importerSrc)
      && /window\.KmlParser\.parse/.test(importerSrc)
      && /window\.GpxParser\.parse/.test(importerSrc),
      'shared importer dispatches to KmlParser for .kml/.kmz and GpxParser otherwise');
    t.assert(/'panel\.savedRoutes\.importRoute': 'Import route'/.test(i18nSrc)
      && /'panel\.savedRoutes\.importRoute': 'Importar ruta'/.test(i18nSrc),
      'unified import-route i18n label in EN + ES');
    t.assert(/'panel\.savedRoutes\.importRouteFormats': 'Import route'/.test(i18nSrc)
      && /'panel\.savedRoutes\.importRouteFormats': 'Importar ruta'/.test(i18nSrc),
      'importRouteFormats i18n key in EN + ES');
    t.assert(/'panel\.savedRoutes\.importCapped': 'Large file/.test(i18nSrc)
      && /'panel\.savedRoutes\.importCapped': 'Archivo grande/.test(i18nSrc),
      'importCapped (cap notice) i18n key in EN + ES');
    // Activity picker on import (user request): shown only when the
    // Activities Customisation extension is enabled (plugin_activities),
    // offering the enabled UNIFIED_ACTIVITIES (activity_<Label> toggles)
    // + the saved custom activity.
    t.assert(/function _activityOptions/.test(importerSrc)
      && !/plugin_activities/.test(importerSrc),
      'shared importer activity picker is always available (the plugin gate was retired)');
// The custom-activity half of this assertion used to name the legacy flat key
    // (customActivityName) — i.e. it pinned the reader to the STORE, which is how a
    // picker kept offering an activity the writer had already renamed (D20). It is
    // repinned to the owner, because the intent was always 'honours the saved custom
    // activity', and the store was never the point.
  t.assert(/activity_' \+ m\.toggle/.test(importerSrc)
      && /CustomActivity\.read/.test(importerSrc)
      && !/getItem\('customActivityName'\)/.test(importerSrc),
      'shared importer picker options honor activity_<Label> toggles + the saved custom activity (via the ONE owner)');
    t.assert(/function _activityPickerHtml/.test(importerSrc)
      && /data-import-activity/.test(importerSrc) && /role="radiogroup"/.test(importerSrc),
      'shared importer review card renders an activity pill radiogroup');
    t.assert(/\_activityPickerHtml\(f\)/.test(importerSrc),
      'activity picker is wired into the shared importer pre-import review card');
    t.assert(/activity: f\.activity/.test(mjsSrc)
      && /customActivityName: \(f\.activity === 'custom'/.test(mjsSrc),
      'chosen activity (incl. custom name) is persisted on import');
    t.assert(/customActivityName: routeData\.customActivityName/.test(mjsSrc),
      'saveRoute persists the custom activity name on the route record');
    t.assert(/\_activityLabel\(f\)/.test(importerSrc),
      'shared importer done summary shows the imported activity label');
    // Custom-activity display: panel resolves activity:'custom' via the saved
    // name (course item, detail, PDF) and the widget row shows it too.
    t.assert(/function _activityDisplay/.test(mjsSrc) && /act === 'custom'/.test(mjsSrc),
      'panel resolves custom activity to its saved name everywhere');
    const widgetSrc = readSrc(path.join(PANEL_DIR, '..', '..', 'src', 'views', 'widgets', 'SavedRoutesWidget.mjs'), 'utf8');
    // The widget normalizes a missing activity once (rAct) and feeds the same
    // value to the row icon and the badge — a route without activity reads as
    // Hiking in both, and _activityBadge can no longer throw on act.charAt
    // (user report: the widget mount died with "reading 'charAt'").
    t.assert(/_activityBadge\(rAct, r\.customActivityName\)/.test(widgetSrc)
      && /var rAct = r\.activity \? String\(r\.activity\) : 'hiking';/.test(widgetSrc)
      && /if \(act === 'custom'\) return '✏️'/.test(widgetSrc),
      'dashboard widget shows the custom activity name + pencil icon (and defaults a missing activity)');
    const routeActionsSrc = readSrc(path.join(PANEL_DIR, '..', '..', 'js', 'route-actions.mjs'), 'utf8');
    t.assert(/act === 'custom' && route\.customActivityName/.test(routeActionsSrc),
      'route PDF meta shows the custom activity name');
  });

  await tester.group('SavedRoutesPanel: import overlay stays above the inline Leaflet map (z-index)', (t) => {
    // Regression: after a GPX import the route is selected and the inline
    // Leaflet map mounts — its panes use z-index up to 700 (popup) / 1000
    // (controls) and, with position:relative + z-index:auto ancestors, they
    // escaped into the panel's stacking context and painted ABOVE the import
    // overlay (z 30), covering the done card so it couldn't be closed.
    // Fix: .sr-map contains the map's stacking context (z-index: 0) and the
    // overlay sits at 1200, above Leaflet's max, trapped inside .sr-root.
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-map \{[\s\S]{0,600}?z-index: 0;/.test(cssSrc),
      '.sr-map creates a stacking context (z-index: 0) so Leaflet panes cannot escape over the overlay');
    t.assert(/\.sr-import-overlay \{[\s\S]{0,300}?z-index: 1200;/.test(cssSrc),
      'import overlay z-index (1200) is above Leaflet\'s max (1000 controls)');
    t.assert(/\.sr-root \{[\s\S]{0,300}?z-index: 0;/.test(cssSrc),
      '.sr-root traps the overlay so it never covers the inspector sheet head chrome');
  });

  await tester.group('SavedRoutesPanel: preview map fills the height the panel leaves', (t) => {
    // User request: "expand the map if we have enough height available". The
    // preview used to be pinned at flex: 0 0 clamp(220px, 34vh, 360px), so a
    // tall window left dead space under the route. The map is now the column's
    // ONE grow item — the details strip (flex: 0 0 auto) and the detail body
    // (flex-shrink: 0) keep their content size and the map takes the rest.
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-map \{[\s\S]{0,400}?flex: 1 1 clamp\(220px, 34vh, 360px\);/.test(cssSrc),
      'the preview map GROWS into spare column height (no fixed flex basis)');
    t.assert(/\.sr-map \{[\s\S]{0,400}?min-height: 220px;/.test(cssSrc),
      'and keeps its 220px floor, so a short panel scrolls instead of crushing the map');
  });

  await tester.group('SavedRoutesPanel: map preview survives closing the import dialog (blank-map fix)', (t) => {
    // Regression: closing the GPX import dialog re-renders the panel, which
    // rescues + re-boots the singleton Leaflet map. Two failure modes made
    // the preview blank: (1) the rescue was gated on _previewMapInit, so a
    // cold-start boot via bootInlineMap's internal retry chain (flag still
    // false) got its modal DESTROYED by the innerHTML wipe; (2) no staggered
    // invalidateSize after the re-boot, so the map drew at a stale (hidden)
    // size and tiles stayed blank.
    t.assert(/rescueMapModal\(_slotEl\)/.test(mjsSrc)
      && !/if \(_drawMode \|\| _previewMapInit\) \{[\s\S]{0,80}?rescueMapModal/.test(mjsSrc),
      'map modal rescue on render is unconditional (never gated on _previewMapInit)');
    // Same handshake on unmount: the preview/draw boot can land via
    // bootInlineMap's INTERNAL retry chain while the panel's own flags are
    // still false — unmounting then wiped the modal and the next map open
    // (Saved Routes → Edit) found no #map-view-modal (blank map on first
    // open). The rescue must never be gated on those flags.
    t.assert(/function unmount\(\) \{[\s\S]*?rescueMapModal\(_slotEl\)/.test(mjsSrc)
      && !/function unmount\(\) \{[\s\S]*?if \(_drawMapInit \|\| _previewMapInit\) \{[\s\S]{0,120}?rescueMapModal/.test(mjsSrc),
      'map modal rescue on unmount is unconditional (never gated on _drawMapInit/_previewMapInit)');
    t.assert(/\[50, 200, 450\]\.forEach/.test(mjsSrc)
      && /invalidateSize\(\)/.test(mjsSrc),
      'staggered invalidateSize (50/200/450ms) re-measures the re-booted map');
  });

  await tester.group('SavedRoutesPanel: route selection always fits the map on the waypoints', (t) => {
    // Regression: the singleton map re-opens with the view reset to home, and
    // the panel's fitBounds can run against a STALE internal size (the modal
    // was rescued/re-mounted across renders), landing at the wrong zoom with
    // nothing re-fitting afterward — "select a route and the map doesn't zoom
    // in centered the waypoints". Fix: invalidate BEFORE the fit so fitBounds
    // measures the current container, plus a settled re-fit after the last
    // staggered re-measure (reads the CURRENT preview group like the ⛶ fit
    // button, so a route redraw never leaves a stale bounds closure).
    t.assert(/try \{ mi\.invalidateSize\(\); \} catch \(_\) \{\}\s*try \{ mi\.fitBounds\(group\.getBounds\(\)/.test(mjsSrc),
      '_drawPreviewRoute invalidates the map size BEFORE fitBounds so the fit measures the current container');
    t.assert(/var _fitGroup = _miRemount\._srPreviewGroup/.test(mjsSrc)
      && /_miRemount\.fitBounds\(_fitGroup\.getBounds\(\), \{ padding: \[24, 24\] \}\)/.test(mjsSrc)
      && /\}, 500\);/.test(mjsSrc),
      'a settled re-fit (500ms, current preview group) re-fits the route bounds after the staggered re-measures');
    t.assert(/\[50, 200, 450\]/.test(mjsSrc)
      && mjsSrc.indexOf('[50, 200, 450]') < mjsSrc.indexOf('var _fitGroup = _miRemount._srPreviewGroup'),
      'the settled re-fit is scheduled AFTER the staggered invalidateSize block');
    // Home-pin leak: the panels draw their own waypoints, so the inline boot
    // must skip MapView's single-mode home pin (preview + draw mode both opt out).
    t.assert((mjsSrc.match(/skipSingleMarker: true/g) || []).length >= 2,
      'SavedRoutes panel opts out of the single-mode home pin in preview + draw boots');
    // Guaranteed final fit (user request): the sheet reveal + detail render
    // can resize .sr-map AFTER the 500ms refit, so _drawPreviewRoute also
    // re-fits on the wrapper's transitionend plus a 900ms late fallback —
    // reading the CURRENT _srPreviewGroup (same as the ⛶ fit button).
    t.assert(/function _refitPreviewBounds\(\) \{[\s\S]*?_mi2\._srPreviewGroup[\s\S]*?_mi2\.fitBounds\(_g2\.getBounds\(\)/.test(mjsSrc)
      && /_sheetWrap\.addEventListener\('transitionend', function _srSheetRefit/.test(mjsSrc)
      && /setTimeout\(_refitPreviewBounds, 900\);/.test(mjsSrc),
      'a guaranteed final fit re-fits the current preview group on sheet transitionend + a 900ms fallback');
    // Geometry-only routes (imported tracks persisted as routeFeature GeoJSON
    // without a populated route.waypoints array) must still get the map + the
    // fit-all-waypoints zoom — the mini route-preview thumbnail already
    // accepts them, so the map must too ("select a route → map doesn't fit").
    // All three gates share the same _routeHasMapData rule.
    t.assert(/function _routeHasMapData\(route\) \{[\s\S]{0,500}?coords\.length >= 2/.test(mjsSrc),
      '_routeHasMapData accepts a route with >= 2 waypoints OR >= 2 geometry coordinates');
    t.assert(/if \(!_routeHasMapData\(route\)\) \{\s*return '<div class="sr-map">'/.test(mjsSrc),
      '_buildRouteMap renders the real map for geometry-only routes (no bare waypoints gate)');
    t.assert(/if \(!_routeHasMapData\(route\)\) return;/.test(mjsSrc),
      '_drawPreviewRoute draws + fits geometry-only routes (no bare waypoints gate)');
    t.assert(/if \(_srSel && _routeHasMapData\(_srSel\)\) \{\s*_wirePreviewMap\(_srSel\)/.test(mjsSrc),
      'the preview boot guard accepts geometry-only routes');
  });

  await tester.group('SavedRoutesPanel: the preview draws the saved POIs', (t) => {
    // User request 2026-11-26: the preview showed only the route, so the user's
    // saved water sources / campsites were invisible exactly where the route is
    // judged. The pins come from the store's owner (never its cache key) and
    // from the shared filter, so an invalid or duplicated coordinate is dropped
    // before Leaflet sees it.
    t.assert(/function _savedPois\(\)[\s\S]*?getPoiStore\(\)[\s\S]*?store\.snapshot\(\)\.pois/.test(mjsSrc)
      && /function _previewPois\(wps\)[\s\S]*?helpers\.previewPois\(_savedPois\(\), wps\)/.test(mjsSrc),
      'the pins read the POI store\'s snapshot (one reader, _savedPois) and filter it through RouteUiHelpers.previewPois');
    t.assert(!/td_poi_places/.test(mjsSrc),
      'and never read the store\'s own cache key (one owner per key, AGENTS §4.3)');
    t.assert(/function _drawPreviewPoiPins\(mi, wps\)[\s\S]*?var group = L\.layerGroup\(\)[\s\S]*?mi\._srPreviewPoiGroup = group/.test(mjsSrc),
      'they draw into their OWN layer group, not the route group');
    t.assert(/fitBounds\(group\.getBounds\(\)[\s\S]*?_ensurePreviewFitControl\(mi\);[\s\S]{0,400}?_drawPreviewPoiPins\(mi, wps\)/.test(mjsSrc),
      'and are added AFTER the route fit, so a far-away saved place cannot zoom the route out');
    t.assert(/className: 'sr-poi-marker sr-poi--type-/.test(mjsSrc)
      && /\.sr-poi-marker \{[\s\S]{0,420}?border-radius: 50%/.test(readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8')),
      'the pin is a round chip tinted by the place\u2019s own type (shared .sr-poi--type-* property)');
    const ownershipSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'components', 'map-leaflet', 'overlay-ownership.mjs'), 'utf8');
    t.assert(/key: '_srPreviewPoiGroup'[^\n]*reset: 'route'/.test(ownershipSrc),
      'the POI group is registered as route content, so every clear/open drops it with the route');
  });

  await tester.group('SavedRoutesPanel: the detail rows report POIs near the route', (t) => {
    // User request 2026-11-26: the detail block said nothing about the user's
    // saved places, and the Nearby Trails card answered the same question its
    // own way. Both now ask RouteUiHelpers.routePoisNearby, so "nearby" is one
    // radius and one count across the panel and the widget.
    t.assert(/function _poisNearby\(wps\)[\s\S]*?helpers\.POI_NEARBY_MAX_KM[\s\S]*?helpers\.routePoisNearby\(wps, _savedPois\(\)\)/.test(mjsSrc),
      'the count comes from the shared helper over the SAME snapshot the preview draws');
    t.assert(/var metres = String\(Math\.round\(maxKm \* 1000\)\)/.test(mjsSrc),
      'the radius printed in the row is derived from the shared constant, not typed twice');
    t.assert(/_t\('panel\.savedRoutes\.poisNearbyLabel', 'POIs nearby'\)[\s\S]*?_esc\(_poisNearby\(wps\)\.text\)/.test(mjsSrc),
      'the row is rendered next to the waypoint rows with its shared answer');
    const i18nSrcPoi = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    ['poisNearbyLabel', 'poisNearbyNone', 'poisNearbyOne', 'poisNearbyCount'].forEach(function (k) {
      const re = new RegExp("'panel\\.savedRoutes\\." + k + "':");
      t.assert(i18nSrcPoi.split(re).length - 1 >= 2,
        'panel.savedRoutes.' + k + ' exists in EN and ES');
    });
  });

  await tester.group('SavedRoutesPanel: _drawPreviewRoute declares wps before the loop (regression)', (t) => {
    // Regression (bootInlineMap open rejected: "wps is not defined"):
    // _drawPreviewRoute iterated a `wps` variable that was never declared in
    // that function's scope, so every route preview boot rejected the map
    // open promise. The loop MUST read wps from the route (like every other
    // consumer) — assert the declaration appears before the loop so a future
    // bare-reference regression fails this test instead of surfacing as a
    // runtime ReferenceError in the map boot chain.
    t.assert(/function _drawPreviewRoute\(route\) \{[\s\S]*?var wps = \(route && Array\.isArray\(route\.waypoints\)\) \? route\.waypoints : \[\];/.test(mjsSrc),
      '_drawPreviewRoute declares wps from route.waypoints before drawing');
    t.assert(/var wps = \(route && Array\.isArray\(route\.waypoints\)\) \? route\.waypoints : \[\];\s*var latlngs = \[\];\s*for \(var w = 0; w < wps\.length; w\+\+\)/.test(mjsSrc),
      'the waypoint loop iterates the declared wps (no bare wps reference)');
  });

  await tester.group('SavedRoutesPanel: preview map marks the first waypoint with the start glyph', (t) => {
    // The detail map preview's first waypoint renders a START PENNANT instead of
    // the numbered badge, so the route start is identifiable at a glance. It
    // used to borrow the expand (fit-to-route) arrows, which read as "maximise"
    // (user report 2026-11-28). Every other marker keeps its number, and the
    // glyph is not applied to the draw-mode or list-preview markers.
    t.assert(/function _previewFirstWpIcon\(\)[\s\S]*?window\.mapLeaflet\.startIconSvg\(\{ stroke: '#0b0f19' \}\)/.test(mjsSrc),
      'the preview borrows the shared mapLeaflet start glyph (the Map panel\'s pennant)');
    t.assert(mjsSrc.indexOf('<path d="M16 3h5v5') === -1,
      'the panel keeps NO local copy of the glyph path (single definition in mapLeaflet)');
    t.assert(/makeWaypointMarker\([\s\S]{0,160}?isFirst \? _previewFirstWpIcon\(\) : null/.test(mjsSrc),
      'only the first waypoint (isFirst) passes the icon; the rest keep the numbered badge');
    // Ink must match the numbered badge it replaces — a currentColor stroke
    // would inherit the panel's light text and wash out on the green chip.
    t.assert(/stroke: '#0b0f19'/.test(mjsSrc),
      'the glyph is stroked in the badge ink so it reads on the coloured chip');
    // User request: the waypoint tooltip appears on tap, never pinned.
    t.assert(/\{ permanent: false, direction: 'top', offset: \[0, -10\] \}\)/.test(mjsSrc)
      && !/permanent: true/.test(mjsSrc),
      'every preview marker\'s label is tap/hover-only (no pinned chip over the map)');
    // User request: tapping a preview waypoint shows ITS label, built by the
    // same shared builder the Map panel uses (one caption/escaping definition).
    t.assert(/function _previewWpLabel\(wp, prev, index, total\)/.test(mjsSrc)
      && /window\.mapLeaflet\.waypointTooltipHtml\(/.test(mjsSrc)
      && /_previewWpLabel\(wp, prev, w, wps\.length\)/.test(mjsSrc),
      'preview markers get a captioned label from the shared mapLeaflet builder');
    // The Start/Destination wording follows the waypoint's OWN role, with the
    // index kept only as the fallback for records saved before roles existed —
    // a POI saved at either end is a side note, not the route's finish.
    t.assert(/var rw = \(wp\.type === 'origin' \|\| wp\.type === 'dest'\) \? wp\.type : null;/.test(mjsSrc)
      && /var isOrigin = rw \? rw === 'origin' : index === 0;/.test(mjsSrc)
      && /var isDest = rw \? rw === 'dest' : \(index === total - 1 && total >= 2\);/.test(mjsSrc),
      'preview role wording reads wp.type, with position as the legacy fallback');
    t.assert(/marker\.on\('click', function \(\) \{\s*var self = this;\s*group\.eachLayer\(function \(layer\) \{\s*if \(layer !== self/.test(mjsSrc),
      'tapping a preview marker closes the other labels (one visible at a time)');
  });

  // ── The route preview uses the SHARED Details strip (user request) ────
  await tester.group('SavedRoutesPanel: route preview mounts the SHARED Details strip', (t) => {
    // "the shareable mp-details — we need to use it here: the route preview"
    // The preview renders the SAME component the Map panel mounts
    // (js/route-details.mjs) instead of a second stats/elevation design. The
    // panel-side contract: host element, one mount per render, canonical stats
    // in, disclosure persisted, handle released on re-render + unmount.
    t.assert(/function _routeDetailsHostHtml\(\) \{\s*return '<div class="sr-map-details" id="sr-map-details"><\/div>';/.test(mjsSrc),
      'the preview renders a Details-strip host under the map');
    t.assert(/html \+= _buildRouteMap\(selectedRoute\);\n\s*\/\/ The shared strip sits between the map and the detail[\s\S]{0,160}?html \+= _routeDetailsHostHtml\(\);\n\s*html \+= _buildDetail\(selectedRoute\);/m.test(mjsSrc),
      'the host sits between the map and the detail body (the map column\'s bottom bar)');
    t.assert(/if \(_srSel\) _wireRouteDetails\(_srSel\);/.test(mjsSrc),
      'it is wired from the same post-render pass that wires the preview map');
    // Mounted through the SHARED builder, with the route's own canonical data.
    t.assert(/_detailsHandle = _rdMount\(host, \{/.test(mjsSrc),
      'the strip is mounted through the shared mountRouteDetails (no panel-local markup)');
    t.assert(/titleField: false,/.test(mjsSrc),
      'no title input on a preview — the detail header already names the route');
    t.assert(/var stats = \(typeof _rdStatsFromRoute === 'function'\) \? _rdStatsFromRoute\(route\) : null;/.test(mjsSrc)
      && /stats: stats,/.test(mjsSrc),
      'the cells are fed the canonical route stats (one stat model, shared with the detail row)');
    // …and a record with no elevation anywhere shows the component's
    // placeholders, never a modelled 0 m (the detail row renders '--' for it).
    t.assert(/function _routeHasElevationData\(route\)/.test(mjsSrc)
      && /if \(stats && !_routeHasElevationData\(route\)\) \{\s*stats\.ascentM = null;\s*stats\.descentM = null;/.test(mjsSrc),
      'an unknown-elevation record is passed to the strip as unknown (not 0 m)');
    t.assert(/coords: coords,[\s\S]{0,60}?waypoints: route\.waypoints,/.test(mjsSrc),
      'the profile gets the route\'s own geometry + waypoints (never a fabricated line)');
    t.assert(/onToggle: _saveDetailsState/.test(mjsSrc),
      'the user\'s disclosure is persisted through the component\'s onToggle seam');
    // Persistence follows the panel's own td_sr_* convention, and the strip
    // starts collapsed (Map-panel parity) so a preview stays a preview.
    t.assert(/DETAILS_KEY = 'td_sr_details_collapsed'/.test(mjsSrc)
      && /function _loadDetailsState\(\)/.test(mjsSrc) && /function _saveDetailsState\(collapsed\)/.test(mjsSrc),
      'the disclosure persists under td_sr_details_collapsed (panel convention)');
    t.assert(/var raw = window\.localStorage\.getItem\(DETAILS_KEY\);\s*\/\/[\s\S]{0,220}?return raw == null \? true : raw === 'true';/.test(mjsSrc),
      'an unset preference means COLLAPSED (raw == null → true), never an expanded surprise');
    // Release: the host is rebuilt by every render, so the handle must die with it.
    t.assert(/function _destroyRouteDetails\(\)[\s\S]{0,260}?_detailsHandle\.destroy\(\)/.test(mjsSrc),
      'a destroy helper releases the shared strip\'s listeners');
    t.assert(/function _wireRouteDetails\(route\) \{\s*_destroyRouteDetails\(\);/.test(mjsSrc),
      'each route switch destroys the previous handle before mounting the next');
    t.assert(/_destroyRouteDetails\(\);\n\s*if \(window\.mapLeaflet && typeof window\.mapLeaflet\.rescueMapModal/.test(mjsSrc),
      'a re-render releases it before innerHTML wipes the DOM it points at');
    t.assert(/function unmount\(\) \{[\s\S]{0,400}?_destroyRouteDetails\(\);/.test(mjsSrc),
      'unmount releases it too (no listener leak into the next panel)');
    // The panel must not grow its own copy of the strip's vocabulary.
    t.assert(!/mp-preview-stats|mp-elevation-chart|mp-details-header/.test(mjsSrc),
      'no panel-local copy of the strip markup (only the shared builder emits it)');
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-map-details \{[\s\S]{0,160}?flex: 0 0 auto;/.test(cssSrc)
      && /\.sr-map-details:empty \{ display: none; \}/.test(cssSrc),
      'the host holds its place in the column and vanishes when empty');
  });

  // ── The activity LABEL is localized copy (user report) ───────────────
  // The condensed recent-routes list showed "Hiking" / "Cycling" beside a
  // Spanish "Rutas Recientes": every surface indexed ACTIVITY_LABELS directly,
  // and that map is the ENGLISH vocabulary. The panel now asks the seam
  // (RouteUiHelpers.activityLabel) through the sanctioned window bridge.
  // Pinned by rendering the real condensed list, because the two cases the
  // resolver must NOT translate — a custom activity's user-typed name, and an
  // unknown id — are the ones a string assertion cannot see.
  await tester.group('SavedRoutesPanel: route activity labels are localized', (t) => {
    // The REAL seam, loaded the same way the shell's module block does.
    const helpers = {};
    const hsb = { console: console, window: helpers };
    vm.createContext(hsb);
    // The seam resolves through ITS OWN window (that is the app's topology:
    // one real window, globalT on it), so the synthetic window it was loaded
    // with needs the translator too.
    helpers.globalT = (k, fb) => ({}[k] || fb);
    vm.runInContext(stripEsm(helpersSrc), hsb);
    const bridge = helpers.RouteUiHelpers;

    t.assert(bridge && typeof bridge.activityLabel === 'function' && bridge.ACTIVITY_LABEL_KEYS,
      'the bridge the panel consumes publishes activityLabel + ACTIVITY_LABEL_KEYS');

    const ES = {
      'route.activity.hiking': 'Senderismo',
      'route.activity.cycling': 'Ciclismo',
      'route.activity.running': 'Carrera',
      'route.activity.walking': 'Caminata',
      'route.activity.custom': 'Personalizada',
    };
    const globalT = (k, fb) => ES[k] || fb;
    helpers.globalT = globalT;

    // Mount the real panel over a seeded route store and read the labels back.
    const routes = [
      { id: 'sr-a', name: 'Outing in malagon', activity: 'hiking', distance: 25, createdAt: 4 },
      { id: 'sr-b', name: 'Waypoint 1 → Waypoint 2', activity: 'cycling', distance: 209, createdAt: 3 },
      { id: 'sr-c', name: 'Ruta AAC', activity: 'running', distance: 7.7, createdAt: 2 },
      { id: 'sr-d', name: 'Surfeo', activity: 'custom', customActivityName: 'Surfeo de nieve', distance: 12, createdAt: 1 },
    ];
    const { sandbox: sb } = buildSandbox({ storage: { td_saved_routes: JSON.stringify(routes) } });
    const slot = { innerHTML: '', classList: { add() {}, remove() {}, contains: () => false }, querySelector: () => null, querySelectorAll: () => [], appendChild() {}, setAttribute() {}, addEventListener() {} };
    sb.window.RouteUiHelpers = bridge;
    sb.window.globalT = globalT;
    sb.document = {
      getElementById: () => slot,
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} }),
      addEventListener() {},
      querySelectorAll: () => [],
      body: { appendChild() {} },
      head: { appendChild() {} },
    };
    vm.runInContext(stripEsm(mjsSrc), sb);
    sb.window.SavedRoutesPanel.mount(slot, {});
    const labels = (String(slot.innerHTML).match(/class="panel-featured-cat">([^<]*)</g) || [])
      .map((m) => m.replace(/^.*>/, '').replace(/<$/, ''));

    t.assert(labels.length === routes.length,
      'the condensed list rendered a row per route (got ' + labels.length + ')');
    t.assert(labels[0] === ES['route.activity.hiking'],
      'a hiking route reads Senderismo (got ' + labels[0] + ')');
    t.assert(labels[1] === ES['route.activity.cycling'],
      'a cycling route reads Ciclismo (got ' + labels[1] + ')');
    t.assert(labels[2] === ES['route.activity.running'],
      'a running route reads Carrera (got ' + labels[2] + ')');
    t.assert(labels[3] === 'Surfeo de nieve',
      "a custom activity keeps the name the user typed (got " + labels[3] + ')');
    t.assert(labels.every((l) => !/^(Hiking|Cycling|Running|Walking)$/.test(l)),
      'no English activity label survives in the list');

    // The panel must not grow a second vocabulary of its own. ONE indexed read
    // survives and it is the _actLabel fallback for a partial boot with no
    // seam on the window — every VISIBLE label goes through the resolver.
    t.assert((mjsSrc.match(/ACTIVITY_LABELS\[/g) || []).length === 1
      && /: function \(id\) \{ return \(ACTIVITY_LABELS\[id\]/.test(mjsSrc),
      'the only direct ACTIVITY_LABELS read is the no-seam fallback inside _actLabel');
    t.assert(/var _actLabel = \(typeof window !== 'undefined' && window\.RouteUiHelpers && window\.RouteUiHelpers\.activityLabel\)/.test(mjsSrc),
      'the panel resolves labels through the shared seam when it is present');
    t.assert(/RouteUiHelpers\.activityLabel/.test(mjsSrc),
      'the panel resolves labels through the shared seam');
    // Route NAMES are user data (or a stored auto-name) — never translated.
    t.assert(/class="panel-featured-name">Outing in malagon</.test(String(slot.innerHTML)),
      'route names are left exactly as stored');
  });

  // ── Panel-wide copy: every literal in the markup is localized ──────────
  // The panel had ~12 hardcoded English strings the dict never saw: the row
  // cache/partial chips, the preview map's overlay legend, the header's route
  // count, the unnamed-route label, and a discard toast glued from two
  // translated fragments (the word-order hazard: "Ruta guardada con " + n +
  // " puntos de ruta" only reads in Spanish by luck). Two of those also DROPPED
  // a number — the discard dialog's waypoint count existed only inside a
  // runtime-built English fallback the dict always overrode, so the figure the
  // dialog exists to state was never shown.
  await tester.group('SavedRoutesPanel: no hardcoded English copy remains', (t) => {
    const ES = {
      'panel.savedRoutes.routeCount': '{n} rutas',
      'panel.savedRoutes.routeCountOne': '{n} ruta',
      'panel.savedRoutes.waypointCount': '{n} puntos de ruta',
      'panel.savedRoutes.waypointCountOne': '{n} punto de ruta',
      'panel.savedRoutes.overlayStart': 'Inicio',
      'panel.savedRoutes.overlayEnd': 'Fin',
      'panel.savedRoutes.cacheLabel': 'En caché',
      'panel.savedRoutes.partialLabel': 'Parcial',
      'panel.savedRoutes.untitled': 'Ruta sin nombre',
      'panel.savedRoutes.discardMsgCount': 'Tienes {n} waypoints colocados. ¿Descartarlos?',
      'panel.savedRoutes.drawSavedCount': '🌍 Ruta guardada con {n} puntos de ruta',
    };
    const dictSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const enBlock = dictSrc.slice(dictSrc.indexOf('\n  en: {'), dictSrc.indexOf('\n  es: {'));
    const esBlock = dictSrc.slice(dictSrc.indexOf('\n  es: {'));

    // Every raw literal is gone from the markup.
    [
      ['>Cached</span>', 'the Cached chip label'],
      ['title="Cached offline"', 'the Cached chip tooltip'],
      ['>Partial</span>', 'the Partial chip label'],
      ['title="Partial offline coverage"', 'the Partial chip tooltip'],
      ['</span> Start', 'the overlay Start legend'],
      ['</span> End', 'the overlay End legend'],
      ["' waypoints</span>'", 'the overlay waypoint count'],
      ["'1 route' : ", 'the header route count'],
      ["'Untitled Route' }", 'the unnamed-route label'],
      ["_t('panel.savedRoutes.drawSaved', 'Route saved with ')", 'the two-fragment save toast'],
    ].forEach(([marker, label]) => {
      t.assert(mjsSrc.indexOf(marker) === -1, label + ' is no longer a hardcoded literal');
    });
    // Each replaced string reads a dict key instead.
    ['cacheLabel', 'cacheLabelTitle', 'partialLabel', 'partialLabelTitle', 'overlayStart',
      'overlayEnd', 'waypointCount', 'routeCount', 'untitled', 'discardMsgCount',
      'drawSavedCount'].forEach((k) => {
      t.assert(mjsSrc.indexOf("'panel.savedRoutes." + k + "'") !== -1,
        'the panel routes panel.savedRoutes.' + k + ' through _t');
      t.assert(enBlock.indexOf("'panel.savedRoutes." + k + "':") !== -1, k + ' has an EN dict entry');
      t.assert(esBlock.indexOf("'panel.savedRoutes." + k + "':") !== -1, k + ' has an ES dict entry');
    });
    // The count pair exists on both sides so a single route is not "1 routes".
    ['waypointCount', 'routeCount'].forEach((k) => {
      t.assert(enBlock.indexOf("'panel.savedRoutes." + k + "One':") !== -1, k + ' has a singular form');
      t.assert(esBlock.indexOf("'panel.savedRoutes." + k + "One':") !== -1, k + ' has an ES singular form');
    });
    t.assert(/function _count\(t, n, manyKey, oneKey\)/.test(mjsSrc)
      && /\.replace\('\{n\}', String\(n\)\)/.test(mjsSrc),
      'one _count helper fills the {n} placeholder and picks the singular');

    // Behaviour: the header count and the unnamed-route label in Spanish.
    const routes = [
      { id: 'sr-a', name: 'Outing in malagon', activity: 'hiking', distance: 25, createdAt: 2, waypoints: [{ lat: 40.4, lon: -3.7 }, { lat: 40.5, lon: -3.6 }] },
      { id: 'sr-b', name: 'Untitled Route', activity: 'walking', distance: 4, createdAt: 1, waypoints: [{ lat: 40.2, lon: -3.9 }, { lat: 40.3, lon: -3.8 }] },
    ];
    const helpers = {};
    helpers.globalT = (k, fb) => ES[k] || fb;
    const hsb = { console: console, window: helpers, Math, Date, JSON, Intl, isFinite, String, Number, Object, Array, parseInt, parseFloat, encodeURIComponent, decodeURIComponent };
    vm.createContext(hsb);
    vm.runInContext(stripEsm(helpersSrc), hsb);

    const { sandbox: sb } = buildSandbox({ storage: { td_saved_routes: JSON.stringify(routes), td_locale: 'es' } });
    const slot = { innerHTML: '', classList: { add() {}, remove() {}, contains: () => false }, querySelector: () => null, querySelectorAll: () => [], appendChild() {}, setAttribute() {}, addEventListener() {} };
    // The header + the course rows are the FULL editor, selected at mount by
    // the sheet's fullscreen class.
    const wrapper = { classList: { _s: new Set(['fullscreen']), contains: (c) => wrapper.classList._s.has(c), add() {}, remove() {} } };
    slot.closest = (sel) => (sel === '.rail-sheet-wrapper' ? wrapper : null);
    sb.window.RouteUiHelpers = helpers.RouteUiHelpers;
    sb.window.globalT = (k, fb) => ES[k] || fb;
    sb.document = {
      getElementById: () => slot,
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} }),
      addEventListener() {}, removeEventListener() {},
      querySelector: () => null, querySelectorAll: () => [],
      body: { appendChild() {} }, head: { appendChild() {} },
    };
    vm.runInContext(stripEsm(mjsSrc), sb);
    sb.window.SavedRoutesPanel.mount(slot, {});
    const html = String(slot.innerHTML);

    t.assert(/class="subtitle">2 rutas</.test(html),
      'the header route count reads "2 rutas" (got: ' + (html.match(/class="subtitle">[^<]*</) || [''])[0] + ')');
    t.assert(html.indexOf('Ruta sin nombre') !== -1,
      "the stored auto-name renders as the localized label (no migration needed)");
    t.assert(html.indexOf('>Outing in malagon<') !== -1,
      "a route the user NAMED is left exactly as stored");
    t.assert(/is-cache" title="En caché"/.test(html) || html.indexOf('En caché') !== -1,
      'the cache chip label/tooltip come from the dict');
    t.assert(html.indexOf('>Cached<') === -1, 'no English Cached label survives');
    t.assert(html.indexOf('>Partial<') === -1, 'no English Partial label survives');
  });

  // ── The condensed rows carry the SAME status tail as the full rows ──────
  // The full course row groups its route-calculated pip and the offline cache
  // badge in one `.sr-meta-tail` cluster, because both answer the same kind of
  // question about the route's data (is there a real line? are the tiles
  // stored?). The condensed row shipped the badge alone, loose in the flex row,
  // with no pip at all — so the condensed sheet could not say whether a listed
  // route had a calculated line. The tail + pip are added there too, and the
  // badge stays a <span>: the OfflineMapAction seam paints it from a READ and
  // no handler exists anywhere, so a <button> would be a dead keyboard stop.
  await tester.group('SavedRoutesPanel: condensed rows carry the route status tail', (t) => {
    const ES = {
      'panel.savedRoutes.routeCalculated': 'Ruta calculada',
      'panel.savedRoutes.cacheAvailable': 'Disponible sin conexión',
      'panel.savedRoutes.untitled': 'Ruta sin nombre',
    };
    const helpers = {};
    helpers.globalT = (k, fb) => ES[k] || fb;
    const hsb = { console: console, window: helpers, Math, Date, JSON, Intl, isFinite, String, Number, Object, Array, parseInt, parseFloat, encodeURIComponent, decodeURIComponent };
    vm.createContext(hsb);
    vm.runInContext(stripEsm(helpersSrc), hsb);

    // sr-1 carries a calculated route line (so its stats are not an estimate → pip);
    // sr-2 is a plain manual route with no calculated line.
    const routes = [
      { id: 'sr-1', name: 'Ciudad Real - alarcos', activity: 'hiking', distance: 7.7, createdAt: 2, waypoints: [{ lat: 38.98, lon: -3.93 }, { lat: 38.99, lon: -3.9 }], routeFeature: { geometry: { coordinates: [[-3.93, 38.98], [-3.915, 38.985], [-3.9, 38.99]] } } },
      { id: 'sr-2', name: 'A mano', activity: 'hiking', distance: 3, createdAt: 1 },
    ];
    const { sandbox: sb } = buildSandbox({ storage: { td_saved_routes: JSON.stringify(routes), td_locale: 'es' } });
    const slot = { innerHTML: '', classList: { add() {}, remove() {}, contains: () => false }, querySelector: () => null, querySelectorAll: () => [], appendChild() {}, setAttribute() {}, addEventListener() {}, closest: () => null };
    sb.window.RouteUiHelpers = helpers.RouteUiHelpers;
    sb.window.globalT = (k, fb) => ES[k] || fb;
    sb.document = {
      getElementById: () => slot,
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} }),
      addEventListener() {}, removeEventListener() {},
      querySelector: () => null, querySelectorAll: () => [],
      body: { appendChild() {} }, head: { appendChild() {} },
    };
    vm.runInContext(stripEsm(mjsSrc), sb);
    sb.window.SavedRoutesPanel.mount(slot, {});
    const html = String(slot.innerHTML);

    const rows = html.split('<div class="panel-featured-item sr-cond-item"').slice(1);
    t.assert(rows.length === 2, 'both condensed rows rendered (got ' + rows.length + ')');
    // The calculated pip appears on the row that HAS a calculated line, and only there.
    t.assert(/is-calc" title="Ruta calculada"/.test(rows[0]),
      'the row with a calculated route carries the route-calculated pip');
    t.assert(!/is-calc/.test(rows[1]),
      'a route with no calculated line carries no pip');
    // Both rows group the pip + badge in the one tail cluster.
    t.assert(rows.every((r) => /<span class="sr-meta-tail">/.test(r)),
      'every condensed row wraps its status in .sr-meta-tail');
    t.assert(rows.every((r) => /<span class="sr-cache-badge" data-cache-route="sr-\d" hidden title="Disponible sin conexión"/.test(r)),
      'the cache badge is inside the tail, localized, and hidden until hydrated');
    t.assert(rows.every((r) => /aria-label="Disponible sin conexión"/.test(r)),
      'the badge keeps an accessible name for its state');
    // The badge is a READ: a <button> here would be a focusable dead control.
    t.assert(!/<button[^>]*class="sr-cache-badge"/.test(html),
      'the condensed cache badge stays a span (no dead keyboard stop)');
    // The tail cluster is the SAME box the full rows use (it owns --sr-icon-box).
    const cssSrc = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-meta-tail \{[\s\S]{0,120}?--sr-icon-box: 28px;[\s\S]{0,120}?margin-left: auto;/.test(cssSrc)
      && /\.sr-route-status-item:not\(:has\(\.sr-route-status-label\)\) \{/.test(cssSrc),
      'the icon-only pip takes its square from the tail box (no per-surface sizing)');
  });

  // ─── The digest's third counter is the user's places ────────────────────
  // User request 2026-11-28: the "Actividades" card counted how many distinct
  // activities the saved routes happen to use, which says nothing the routes
  // above do not already say. It now counts the user's saved PLACES — the
  // library the POIs tab manages, read through that store's one reader.
  await tester.group('SavedRoutesPanel: the condensed digest counts saved places, not activities', (t) => {
    const mjs = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.mjs'), 'utf8');
    const start = mjs.indexOf('function _buildCondensedView');
    t.assert(start !== -1, 'the condensed renderer exists');
    const tail = mjs.slice(start + 10);
    const nextFn = tail.search(/\n  function /);
    const cond = nextFn === -1 ? tail : tail.slice(0, nextFn);

    t.assert(/_savedPois\(\)\.length/.test(cond),
      'the third mini-stat counts the user\'s POIs through the store\'s single reader (_savedPois)');
    t.assert(cond.indexOf('condActivities') === -1
      && /panel\.savedRoutes\.tabPois/.test(cond),
      'and it wears the places label the POIs tab uses, not the retired Activities one');
    t.assert(!/Object\.keys\(actSet\)/.test(cond),
      'the activity-set tally that fed the old card is gone with it');

    const i18nSrc = readSrc(path.join(__dirname, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(!/'panel\.savedRoutes\.condActivities'/.test(i18nSrc),
      'the retired Activities stat key is removed from the dictionary (no dead copy)');
    t.assert(/'panel\.savedRoutes\.tabPois': 'POIs'/.test(i18nSrc)
      && /'panel\.savedRoutes\.tabPois': 'Puntos'/.test(i18nSrc),
      'the label it reuses is translated in both locales');
  });

  // ─── A place change repaints its pin without re-opening the route ────────
  // User report 2026-11-28: "any change should update [the pin] automatically".
  // A pin draws the place's OWN type glyph and tint, so a type/name change from
  // another surface (or the outbox replay) left the old glyph on the preview
  // map while the row already said otherwise. The panel now follows the store.
  await tester.group('SavedRoutesPanel: a place change repaints the preview pins automatically', (t) => {
    const pois = [{ id: 'p1', name: 'Spring', pointType: 'water', lat: 40.1, lon: -3.7 }];
    let notify = null;
    let offCalls = 0;
    const fakeStore = {
      snapshot() { return { pois: pois.map((p) => Object.assign({}, p)), pending: 0 }; },
      subscribe(fn) { notify = fn; return function () { offCalls++; notify = null; }; },
    };
    const { sandbox: sb } = buildSandbox({ storage: { td_saved_routes: '[]' } });
    sb.getPoiStore = () => fakeStore;

    // Just enough Leaflet for the pin layer: the redraw is observed through the
    // layer groups it adds and the marker options it builds.
    const groups = [];
    const markerOpts = [];
    sb.window.L = {
      divIcon: (o) => ({ html: o.html, className: o.className }),
      marker: (ll, opts) => { markerOpts.push(opts || {}); return { on() { return this; }, bindTooltip() { return this; } }; },
      layerGroup: () => ({
        layers: [],
        addLayer(l) { this.layers.push(l); },
        addTo() { groups.push(this); },
      }),
    };
    const mapInstance = { removeLayer(g) { g.removed = true; } };
    sb.window.mapLeaflet = { mapInstance };
    sb.window.RouteUiHelpers = {
      esc: (s) => String(s == null ? '' : s), t: (k, fb) => fb,
      previewPois: (list) => list,
    };
    const slot = {
      innerHTML: '', style: {}, closest: () => null,
      querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
    };
    sb.document = {
      getElementById: () => slot,
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} }),
      addEventListener() {}, querySelectorAll: () => [], body: { appendChild() {} }, head: { appendChild() {} },
    };
    vm.runInContext(stripEsm(mjsSrc), sb);
    sb.window.SavedRoutesPanel.mount(slot, {});
    t.assert(typeof notify === 'function',
      'mount subscribes to the place store, so a change from ANY surface reaches this panel');

    // The panel's preview route is on the shared map (`_srPreviewGroup`); the
    // place then changes.
    mapInstance._srPreviewGroup = { remove: () => {} };
    notify();
    t.assert(groups.length === 1 && markerOpts.length === 1 && markerOpts[0].title === 'Spring',
      'a store change redraws the pins from the CURRENT snapshot');
    pois[0].name = 'Fuente nueva';
    pois[0].pointType = 'food';
    notify();
    t.assert(groups.length === 2 && groups[0].removed === true,
      'a second change replaces the old pin layer instead of stacking another one');
    t.assert(markerOpts[markerOpts.length - 1].title === 'Fuente nueva',
      'and the new pin is built from the updated place, not a cached copy');

    // A surface that has since taken the shared map clears this panel's route
    // group; a later place change must not paint saved-route pins onto it.
    const before = groups.length;
    mapInstance._srPreviewGroup = null;
    notify();
    t.assert(groups.length === before,
      'no pins are painted once another surface owns the shared map');

    sb.window.SavedRoutesPanel.unmount();
    t.assert(offCalls === 1 && notify === null,
      'unmount drops the subscription (no repaint against a torn-down panel)');
  });

  await tester.group('SavedRoutesPanel: the POI tab lists every saved place with its doors', (t) => {
    // User request 2026-11-27: an extra tab in the rail that shows all the POIs
    // so the user can manage them, modelled on the Map panel's Stops/POIs tabs.
    const pois = [
      { id: 'poi-2', name: 'Spring', pointType: 'water', lat: 40.1, lon: -3.7 },
      { id: 'poi-1', name: 'Bivy rock', lat: 40.2, lon: -3.8 },
    ];
    const writes = [];
    const fakeStore = {
      snapshot() { return { pois: pois.map((p) => Object.assign({}, p)), pending: 0 }; },
      update(id, patch) { writes.push({ op: 'update', id, patch }); return Promise.resolve({ ok: true }); },
      remove(id) { writes.push({ op: 'remove', id }); return Promise.resolve({ ok: true }); },
      subscribe() { return function () {}; }
    };
    const { sandbox: sb } = buildSandbox({
      storage: { td_saved_routes: JSON.stringify([{ id: 'r1', name: 'Loop', waypoints: [], createdAt: 1 }]) }
    });
    // The import is stripped by the classic harness, so the store arrives as a
    // context binding — exactly the shape `typeof getPoiStore === 'function'`
    // probes for.
    sb.getPoiStore = function () { return fakeStore; };
    sb.window.globalT = (k, fb) => (k === 'panel.map.pointTypeWater' ? 'Water' : fb);
    // A FULL sheet: the POI tab lives in the full rail's sidebar, and the
    // condensed view is a different render.
    const fullSheet = {
      innerHTML: '',
      classList: { add() {}, remove() {}, contains: () => false },
      // A fullscreen sheet with NO sheet head: the panel renders its own
      // header, which is the full-rail layout this tab lives in.
      closest: (sel) => (sel === '.rail-sheet-wrapper'
        ? { classList: { contains: () => true } }
        : { querySelector: () => null, classList: { contains: () => false } }),
      querySelector: () => null, querySelectorAll: () => [], appendChild() {}, setAttribute() {}, addEventListener() {}
    };
    const slot = fullSheet;
    sb.document = {
      getElementById: () => slot,
      createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {} }),
      addEventListener() {},
      querySelectorAll: () => [],
      body: { appendChild() {} },
      head: { appendChild() {} },
    };
    vm.runInContext(stripEsm(mjsSrc), sb);
    // The shared point-type catalog, read at CALL time (like the page's bridge).
    sb.window.RouteUiHelpers = {
      esc: (s) => String(s == null ? '' : s), t: (k, fb) => fb, toast() {},
      pointType: (k) => (k === 'water' ? { key: 'water', icon: '\uD83D\uDCA7', labelKey: 'panel.map.pointTypeWater' } : null),
      POINT_TYPES: [{ key: 'water', icon: '\uD83D\uDCA7', labelKey: 'panel.map.pointTypeWater' }],
      // Fixed readings: the row's distance is arithmetic, not a second model.
      haversineKm: () => 3.4,
      fmtRouteDist: (km) => km.toFixed(1) + ' km'
    };
    // The walker's base, read from the canonical store.
    sb.window.globalLocationStore = { getHomeLocationFlat: () => ({ lat: 40, lon: -3, name: 'Base' }) };
    sb.window.SavedRoutesPanel.mount(slot, {});
    const html = String(slot.innerHTML);

    t.assert(/class="sr-tabs" role="tablist"/.test(html),
      'the rail carries a tablist (got ' + (html.match(/class="sr-tabs[^>]*/) || ['none'])[0] + ')');
    t.assert(/data-sr-tab="routes"/.test(html) && /data-sr-tab="pois"/.test(html),
      'two tabs: the route list and the places');
    t.assert(/id="sr-tab-routes" role="tab" aria-selected="true"/.test(html),
      'routes is the selected tab on mount');
    t.assert(/id="sr-tab-pois" role="tab" aria-selected="false" aria-controls="sr-pane-pois"/.test(html),
      'and the POI tab points at its own panel');
    t.assert(/class="sr-tab-count">1</.test(html) && /class="sr-tab-count">2</.test(html),
      'each tab counts what sits behind it (one route, two places)');
    t.assert(/id="sr-pane-pois" data-sr-pane="pois" hidden/.test(html),
      'the POI pane starts hidden, so the route list is untouched until asked');
    t.assert(html.indexOf('Bivy rock') !== -1 && html.indexOf('Spring') !== -1,
      'every saved place is listed');
    t.assert(html.indexOf('Bivy rock') < html.indexOf('Spring'), 'the list is alphabetical by name');
    // The places get the routes' sort row (user request 2026-11-27: "we need
    // this [sort row] here: id=sr-pane-pois").
    var poisPaneHtml = html.slice(html.indexOf('id="sr-pane-pois"'));
    t.assert(/id="sr-poi-sort"/.test(poisPaneHtml)
      && /data-poi-sort="recent"/.test(poisPaneHtml)
      && /data-poi-sort="name"/.test(poisPaneHtml)
      && /data-poi-sort="distance"/.test(poisPaneHtml),
      'the places pane carries its own Recent / Name / Distance row');
    t.assert(/class="sr-sort-pill active" data-poi-sort="name"/.test(poisPaneHtml),
      'and states the order it opens in (alphabetical, the one it always drew)');
    t.assert(poisPaneHtml.indexOf('id="sr-poi-sort"') < poisPaneHtml.indexOf('id="sr-poi-list"'),
      'the row sits above the list it orders');
    var routesPillsHtml = html.slice(html.indexOf('class="sr-sort-row"'), html.indexOf('id="sr-pane-pois"'));
    t.assert(routesPillsHtml.indexOf('data-poi-sort') === -1,
      'the routes row keeps its own state (no place-sort hooks on its pills)');
    t.assert(/_poiSortOrder = 'name'/.test(mjsSrc)
      && /if \(_poiSortOrder === 'recent'\)[\s\S]{0,300}?_poiRecency\(a\)[\s\S]{0,120}?_poiRecency\(b\)/.test(mjsSrc)
      && /_poiSortOrder === 'distance'\)[\s\S]{0,400}?_poiDistanceKm\(a\)[\s\S]{0,200}?_poiDistanceKm\(b\)/.test(mjsSrc),
      'the list orders by its own state: newest stamp, or km from the base');
    // The type label left the meta row (user request 2026-11-27: redundant) —
    // the picker under the name states it, and the row now carries only the
    // distance there.
    t.assert(!/class="sr-poi-type-label"/.test(html)
      && /class="sr-poi-meta"><span class="sr-poi-dist">/.test(html),
      'the meta row states the distance only (the type picker states the type)');
    // The picker outgrew <option> (user request 2026-11-27: "we need stroke
    // svgs for the popover options"), so the current type is the trigger's
    // label and the menu marks it `aria-checked`.
    t.assert(/class="sr-poi-type-btn[^"]*" data-sr-poi-type-btn="[^"]*"[^>]*>/.test(html)
      && /<span class="sr-poi-type-val">Water<\/span>/.test(html),
      'the type picker carries the current type');
    t.assert(/data-sr-poi-type-val="water" role="menuitemradio" aria-checked="true"/.test(html)
      && /class="ul-ico-svg sr-poi-type-ico"/.test(html),
      'and every menu option names its type with stroke art');
    // THE MENU IS THE MAP'S PICKER (user request 2026-11-29: "we need this
    // popover here: when tapping here"): a heading, the tinted type grid and
    // the free-text row that names a type the catalogue does not have — none
    // of which the rail's bare list had.
    t.assert(/class="mp-wp-type-picker-label">Waypoint type</.test(html)
      && /class="mp-wp-type-grid" role="radiogroup"/.test(html)
      && /class="mp-wp-type-opt sr-poi-type-opt[^"]*" data-point-type-key="/.test(html)
      && /class="mp-wp-type-custom-input" data-sr-poi-type-custom="/.test(html),
      'the type menu is the waypoint picker: heading, tinted grid, custom field');
    t.assert(/function _setPoiType\(slotEl, id, key, customName\)/.test(mjsSrc)
      && /pointType: null, customPointType: custom/.test(mjsSrc)
      && /getAttribute\('data-sr-poi-type-custom'\)[\s\S]{0,220}_setPoiType\(slotEl, cid, '__custom'/.test(mjsSrc)
      && /closest\('\[data-sr-poi-type-clear\]'\)/.test(mjsSrc),
      'and a custom type saves on Enter through the same store write, with a clear door');
    // The doors moved into one ⋯ popover per place (user request 2026-11-27:
    // "the ctas could be all put in a popover").
    t.assert((html.match(/data-sr-poi-menu="/g) || []).length === 2,
      'each place carries ONE ⋯ trigger');
    t.assert(!/data-sr-poi-show="|data-sr-poi-rename="|data-sr-poi-delete="/.test(html),
      'and no longer three always-visible buttons (the name gets the width)');
    t.assert(/class="sr-poi-overflow" data-sr-poi-menu="/.test(html)
      && /aria-haspopup="true" aria-expanded="false"/.test(html),
      'the trigger declares the popover it opens');
    t.assert(/aria-label="Actions for Spring"/.test(html),
      'and names the place it acts on');
    t.assert(/_openPoiMenu\(triggerEl, id\)[\s\S]{0,3200}?_poiMenuItemHtml\('show'[\s\S]{0,600}?_poiMenuItemHtml\('rename'[\s\S]{0,900}?_poiMenuItemHtml\('export'[\s\S]{0,900}?_poiMenuItemHtml\('delete'/.test(mjsSrc)
      && mjsSrc.indexOf("_poiMenuItemHtml('import'") === -1
      && /function _runPoiAction\(/.test(mjsSrc)
      && mjsSrc.indexOf("'panel.savedRoutes.poiExportOne', 'Export this place'") !== -1
      && /if \(action === 'show'\)/.test(mjsSrc)
      && /action === 'delete'\) _deletePoi\(slotEl, id\)/.test(mjsSrc),
      'the popover holds show / rename / export / delete (no import) and runs the same handlers');
    // Both file doors open a CARD, not a picker (user request 2026-11-27).
    t.assert(mjsSrc.indexOf("_openPoiFileCard(action, cardPoi)") !== -1
      && mjsSrc.indexOf('function _openPoiFileCard(kind, poi)') !== -1
      && mjsSrc.indexOf("wrap.className = 'sr-card-overlay'") !== -1
      && mjsSrc.indexOf('isExport) _exportPois(poi && poi.id ? [poi] : null); else _importPois();') !== -1
      && mjsSrc.indexOf('function _exportPois(only)') !== -1,
      'export/import open the file card; the row\u2019s export writes that one place');
    // IMPORT wears the route import card's shape (user request 2026-11-27).
    t.assert(mjsSrc.indexOf("class=\"sr-import-card\"") !== -1
      && mjsSrc.indexOf('data-sr-import-pick="geojson"') !== -1
      && mjsSrc.indexOf('id="sr-poi-import-drop"') !== -1
      && mjsSrc.indexOf("'dragover'") !== -1
      && mjsSrc.indexOf('_handlePoiFile(file)') !== -1,
      'import shows a drop zone, format chips and the same file handler');
    t.assert(/aria-label="' \+ _esc\(aria\)/.test(mjsSrc)
      && /'panel.savedRoutes.poiShowAria', 'Show \{name\} on the map'/.test(mjsSrc),
      'each door is announced with the place\u2019s name');
    // Stroke icons + tints (user request 2026-11-27).
    t.assert(/class="sr-poi-ico is-tint-info" aria-hidden="true"><svg/.test(html),
      'a typed place draws a STROKE glyph in its type tint (got '
        + (html.match(/class="sr-poi-ico[^"]*"/) || ['none'])[0] + ')');
    t.assert(!/\uD83D\uDCA7/.test(html), 'and not the catalog\u2019s emoji');
    t.assert(/\.sr-poi-ico\.is-tint-info \{/.test(readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8'))
      && /\.sr-poi-menu-item\.is-tint-accent \.sr-poi-menu-ico/.test(readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8')),
      'the tint vocabulary has rules for the row icon and the menu glyphs');
    // How far it is from the walker's base (user request 2026-11-27).
    t.assert(/class="sr-poi-dist">3\.4 km from your base/.test(html),
      'a place states its distance from the base (got '
        + (html.match(/class="sr-poi-dist">[^<]*/) || ['none'])[0] + ')');
    t.assert(/getHomeLocationFlat/.test(mjsSrc) && /haversineKm\(home\.lat, home\.lon, lat, lon\)/.test(mjsSrc),
      'the distance is the base\u2019s own coordinates through the shared haversine');
    t.assert((html.match(/data-sr-poi-type-btn="/g) || []).length === 2,
      'and one type picker per place');

    // ── Import / export the library (user request 2026-11-27) ──────────────
    // The doors live in the places FILTER POPOVER, beside the radius they
    // belong with; the pane head was retired (user request: remove it — its
    // title, doors and count were a second toolbar for a pane whose tabs
    // already count the places). The parsing and serialising are a PURE
    // module (unit-tested in src/services/PoiFile.tests.mjs); this panel owns
    // the picker, the store writes and the words.
    t.assert(/sr-poi-filter-clear"[\s\S]{0,600}?data-poi-file="import"[\s\S]{0,600}?data-poi-file="export"/.test(html),
      'the filter popover carries import and export, after Clear filters');
    t.assert(/class="sr-popover-action" id="sr-poi-import-pop" data-poi-file="import">[\s\S]{0,300}?<svg/.test(html),
      'each door is a stroke-icon popover action');
    t.assert(!/sr-pois-head/.test(html),
      'the pane head (title, doors, count) is gone');
    t.assert(/data-poi-file\]'[\s\S]{0,700}?which === 'import'\) _importPois\(\); else _exportPois\(\);/.test(mjsSrc),
      'the pane\u2019s delegated handler runs the two doors');
    t.assert(/store\.add\(row\)/.test(mjsSrc),
      'an imported place is written through PoiStore\'s own add (queued, upsert-safe)');
    t.assert(/parsePoiText\(text, \{ typeKeys: _poiFileTypeKeys\(\) \}\)/.test(mjsSrc),
      'the file is parsed by the shared module, with THIS build\u2019s type catalog');
    t.assert(/toGeoJson\(pois\)/.test(mjsSrc) && /trip-dialed-places-/.test(mjsSrc),
      'an export is the shared GeoJSON serialiser, in a dated file');
    t.assert(/poiKey\(row\)/.test(mjsSrc) && /already saved/.test(mjsSrc),
      'a re-import skips what the library already has, and says so');
    t.assert(/POI_FILE_MAX_BYTES/.test(mjsSrc),
      'an oversized file is refused before it is read');
    t.assert(/accept = '\.geojson,\.json,\.gpx/.test(mjsSrc),
      'the picker takes GeoJSON and GPX');
    t.assert(!/\bwindow\.confirm\(|\balert\(/.test(mjsSrc),
      'no native dialogs on either path');
    const cssSrcPoiFile = readSrc(path.join(PANEL_DIR, 'SavedRoutesPanel.css'), 'utf8');
    t.assert(/\.sr-pois-act \{[\s\S]{0,200}?width: 28px;[\s\S]{0,200}?height: 28px;/.test(cssSrcPoiFile)
      && /\.sr-pois-act::after \{[\s\S]{0,80}?inset: -8px;/.test(cssSrcPoiFile),
      'the doors are 28px faces over a 44px hit area');
    const i18nPoiFile = readSrc(path.join(PANEL_DIR, '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(/'panel\.savedRoutes\.poiImport': 'Import places'/.test(i18nPoiFile)
      && /'panel\.savedRoutes\.poiImport': 'Importar lugares'/.test(i18nPoiFile)
      && /'panel\.savedRoutes\.poiExportDone': '\{n\} lugares exportados'/.test(i18nPoiFile)
      && /'panel\.savedRoutes\.poiImportNone': 'No se encontraron lugares en ese archivo'/.test(i18nPoiFile),
      'every new string has EN + ES entries');

    // The writes go through PoiStore's own API — never its cache key.
    t.assert(!/td_poi_places/.test(mjsSrc),
      'the panel never names the store\u2019s cache key (it asks the store)');
    t.assert(/store\.update\(id, \{ name: name \}\)/.test(mjsSrc),
      'a rename is a store update');
    // One patch, chosen by the press: a catalogue key clears the custom text,
    // a custom name clears the key (the same pair the map's picker writes).
    t.assert(/patch = \{ pointType: key \|\| \x27\x27, customPointType: \x27\x27 \};/.test(mjsSrc)
      && /store\.update\(id, patch\)/.test(mjsSrc),
      'a type change is a store update that clears the custom label');
    t.assert(/store\.remove\(id\)/.test(mjsSrc),
      'a delete is a store removal');
    t.assert(/globalShowConfirmDialogV2/.test(mjsSrc),
      'the delete goes behind the shared confirmation, never a native confirm()');
    t.assert(!/\bwindow\.confirm\(/.test(mjsSrc), 'no native confirm() in this panel');
    t.assert(/focusPois/.test(mjsSrc) && /mountPanel\('map'/.test(mjsSrc),
      '\u201cShow on the map\u201d mounts the map panel framed on the place');
    t.assert(/params\.focusPois|props\.focusPois|focusPois: \[\{/.test(mjsSrc),
      'through the panel\u2019s own framing contract (the place is framed, not seeded as a waypoint)');

    // An empty library still shows the tab and an honest line.
    fakeStore.snapshot = function () { return { pois: [], pending: 0 }; };
    const slot2 = {
      innerHTML: '',
      classList: { add() {}, remove() {}, contains: () => false },
      closest: (sel) => (sel === '.rail-sheet-wrapper'
        ? { classList: { contains: () => true } }
        : { querySelector: () => null, classList: { contains: () => false } }),
      querySelector: () => null, querySelectorAll: () => [], appendChild() {}, setAttribute() {}, addEventListener() {}
    };
    sb.window.SavedRoutesPanel.mount(slot2, {});
    const html2 = String(slot2.innerHTML);
    t.assert(/class="sr-pois-empty"/.test(html2) && /class="sr-tab-count">0</.test(html2),
      'no saved places \u2192 the tab says 0 and the pane says where places come from');
    t.assert(writes.length === 0, 'mounting writes nothing to the store');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
