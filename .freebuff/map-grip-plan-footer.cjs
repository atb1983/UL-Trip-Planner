'use strict';
/**
 * .freebuff/map-grip-plan-footer.cjs — real-browser proof for four user
 * requests on the MAP panel.
 *
 *  1. #mp-sidebar has a slim VERTICAL collapse grip on its inner edge,
 *     in the same control family as the Saved Routes rail grip
 *     (.sr-sidebar-toggle) — full height, no overlap with the content, and it
 *     FILLS the 44px rail it creates.
 *  2. The Route Details link sits at the BOTTOM of the column (the footer),
 *     below the scrollable lists and above the Calculate / commit CTAs.
 *  3. "Update & plan trip" leaves the map WITH the route (the designer is
 *     mounted with `{ route }`), behind the shared create-trip gate.
 *  4. The offline-map item measures the SAME area the Saved Routes CTA does for
 *     a saved route whose stops are unchanged (one route, one tile set) — the
 *     "Cached (partial) vs Cached" disagreement.
 *
 * Boots the REAL MapPanel (and the real Leaflet core, the real storage helper
 * and the real shared controller seam) with the shipping cascade, then MEASURES
 * laid-out geometry — nothing here is a source-read assertion.
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const candidates = [];
  if (clean.startsWith('/js/')) {
    candidates.push(path.join(ROOT, 'src', clean.slice(4)));
    candidates.push(path.join(ROOT, 'public', clean.slice(1)));
    candidates.push(path.join(ROOT, clean.slice(1)));
  } else if (clean.startsWith('/vendor/')) {
    candidates.push(path.join(ROOT, 'src', clean.slice(1)));
    candidates.push(path.join(ROOT, 'public', clean.slice(1)));
  } else {
    candidates.push(path.join(ROOT, clean.slice(1)));
    candidates.push(path.join(ROOT, 'src', clean.slice(1)));
  }
  for (const c of candidates) {
    if (c.startsWith(ROOT) && fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

const css = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
// The shipping cascade the panel actually lands in: tokens, the global reset +
// [hidden] baseline, the canonical button system the footer CTAs ride, and the
// panel primitives the grip's family comes from.
const CASCADE = css('src/styles/styles/_tokens.css')
  + css('src/styles/styles/_preamble.css')
  + css('src/styles/styles/_buttons.css')
  + css('src/styles/styles/_panel-primitives.css');
const PANEL_CSS = css('src/panels/MapPanel.css');

const REC_FEATURE = (() => {
  const coords = [];
  for (let i = 0; i <= 8; i++) coords.push([-3.0 - i * 0.01, 40.0 + i * 0.01]);
  const steps = [];
  for (let i = 0; i < 27; i++) {
    steps.push({ instruction: 'Step ' + (i + 1), distance: 200 * (i + 1), type: 6, way_points: [i, i + 1] });
  }
  return { geometry: { coordinates: coords }, properties: { segments: [{ steps: steps }] } };
})();
const SAVED_ROUTE = {
  id: 'r-grip', name: 'Ridge loop', activity: 'hiking', distance: 7.7, duration: 5580,
  ascent: 202, descent: 190, transportMode: 'walk', createdAt: Date.now() - 86400000,
  statsSource: 'calculated',
  waypoints: [
    { lat: 40.0, lon: -3.0, name: 'Start', type: 'origin', elev: 700 },
    { lat: 40.08, lon: -3.08, name: 'End', type: 'dest', elev: 780 },
  ],
  routeFeature: REC_FEATURE,
  mapCachedAt: 1700000000000,
  mapCacheTileId: 'osm', mapCacheZoomMin: 12, mapCacheZoomMax: 16,
};

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<style>${CASCADE}</style>
<style>${PANEL_CSS}</style>
<style>html,body{margin:0;height:100%}#host{position:absolute;inset:0;height:760px}</style>
</head><body>
<div id="host"></div>
<div id="shell-canvas"></div>
<script src="/vendor/leaflet/leaflet.js"></script>
<script src="/js/components/mapLeaflet.js"></script>
<script>
window.__userIdentity = { id: 'u-grip' };
window.globalShowToast = function () {};
window.__connSubs = [];
window.ConnectionMonitor = { subscribe: function (fn) { window.__connSubs.push(fn); return function () {}; } };
window.PluginEventBus = { on: function () { return function () {}; }, off: function () {}, emit: function () {} };
window.globalUpdateSidebarBadge = function () {};
window.globalReapplyI18n = function () {};
window.API = { rpc: function () { return Promise.resolve({ success: true, pois: [] }); } };
/* The saved-routes store the panel reads its own record out of. */
window.__record = ${JSON.stringify(SAVED_ROUTE)};
window.SavedRoutesPanel = {
  getRoutes: function () { return [window.__record]; },
  saveRoute: function (r) { window.__savedPayload = r; return Object.assign({}, window.__record, r, { id: 'r-grip' }); },
  updateRouteCacheInfo: function (id, info) { window.__cacheHint = info; },
};
/* The trip-designer handoff: record what the panel hands over. */
window.__handoff = { closed: 0, modes: [], gate: 0, mounts: [] };
window.globalRightInspector = { close: function () { window.__handoff.closed++; } };
window.globalShellMode = { set: function (m) { window.__handoff.modes.push(m); } };
window.globalConfirmTripCreation = function (fn) { window.__handoff.gate++; fn(); };
window.globalMountTripDesignerView = function (canvas, props) { window.__handoff.mounts.push(props || null); };
document.getElementById('shell-canvas') ; /* no-op: the panel resolves it lazily */
window.mapLeaflet.bootInlineMap = function (opts) {
  const host = opts.container || document.getElementById('map-inline-container');
  if (!host) return null;
  const map = L.map(host, { zoomControl: false, attributionControl: false }).setView([40.04, -3.04], 11);
  window.mapLeaflet.mapInstance = map;
  setTimeout(function () { if (opts.onReady) opts.onReady(); }, 0);
  return map;
};
window.mapLeaflet.openMap = async function () { return window.mapLeaflet.mapInstance; };
/* The core's route drawing reads the seam's coordinate converter; the harness
   loads the classic core only, so provide the one member this mount needs. */

/* The SHARED offline-map controller, captured so the item's target/opts can be
   read exactly as the real one would use them. */
window.__oma = { opts: null, reads: [] };
window.OfflineMapAction = {
  attach: function (opts) {
    window.__oma.opts = opts;
    return {
      refresh: function () {
        if (opts.getTarget) window.__oma.reads.push(opts.getTarget());
        return true;
      },
      toggle: function () {}, download: function () {}, deleteCached: function () {},
      state: function () { return 'missing'; },
    };
  },
  hydrateBadges: function () { return Promise.resolve(0); },
  AVG_TILE_BYTES: 18 * 1024,
};
</script>
<script type="module">
  await import('/js/route-ui-helpers.mjs');
  await import('/js/trip-dialed-storage.mjs');
  // The map ESM seams the classic core expects (index.mjs extends
  // window.mapLeaflet in place) — the real app's module block loads them, so
  // this harness would be measuring a map API that does not exist.
  await import('/js/components/map-leaflet/index.mjs');
  await import('/js/panels/MapPanel.mjs');
  window.__panelReady = true;
</script>
</body></html>`;

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/' || req.url.startsWith('/__grip')) {
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(PAGE);
        return;
      }
      const file = resolveFile(req.url);
      if (!file) { res.writeHead(404); res.end('not found: ' + req.url); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(fs.readFileSync(file));
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

let failures = 0;
const ok = (cond, label, extra) => {
  if (cond) console.log('  ok   ' + label);
  else { failures++; console.log('  FAIL ' + label + (extra !== undefined ? '  → ' + extra : '')); }
};
const info = (msg) => console.log('  · ' + msg);

const MOUNT = `(function () {
  var slot = document.getElementById('slot');
  if (!slot) { slot = document.createElement('div'); slot.id = 'slot'; document.getElementById('host').appendChild(slot); }
  slot.innerHTML = '';
  window.MapPanel.mount(slot, {
    routeId: 'r-grip',
    routeName: 'Ridge loop',
    routeFeature: ${JSON.stringify(REC_FEATURE)},
    waypoints: ${JSON.stringify(SAVED_ROUTE.waypoints)},
  });
})()`;

/** Laid-out geometry + the computed values the four items are about. */
const READ = `(function () {
  var q = function (s) { return document.querySelector(s); };
  var cs = function (el) { return el ? getComputedStyle(el) : null; };
  var box = function (el) { return el ? el.getBoundingClientRect() : null; };
  var round = function (v) { return v == null ? null : Math.round(v * 10) / 10; };
  var chan = function (v) {
    var m = /rgba?\\(([^)]+)\\)/.exec(v || '');
    return m ? m[1].split(',').map(function (n) { return parseFloat(n); }) : null;
  };
  var r = function (el) { var b = box(el); return b ? { top: round(b.top), left: round(b.left), right: round(b.right), bottom: round(b.bottom), w: round(b.width), h: round(b.height) } : null; };

  var sidebar = q('#mp-sidebar');
  var body = q('.mp-body');
  var grip = q('#mp-sidebar-toggle');
  var content = q('#mp-sidebar-content');
  var normal = q('#mp-sidebar-normal');
  var search = q('#mp-search');
  var footer = q('#mp-sidebar-footer');
  var link = q('#mp-route-details-link');
  var calcWrap = q('#mp-calc-route-wrap');
  var actionsPin = q('#mp-actions-pin');
  var gcs = cs(grip);

  var gripBefore = grip ? getComputedStyle(grip, '::before').content : null;
  var cols = body ? getComputedStyle(body).gridTemplateColumns : null;

  return {
    exists: {
      sidebar: !!sidebar, grip: !!grip, content: !!content, footer: !!footer,
      link: !!link, calcWrap: !!calcWrap, actionsPin: !!actionsPin, search: !!search,
    },
    sidebar: r(sidebar), grip: r(grip), content: r(content), normal: r(normal),
    search: r(search), footer: r(footer), link: r(link),
    calcWrap: r(calcWrap), actionsPin: r(actionsPin),
    gripStyle: gcs ? {
      position: gcs.position, width: gcs.width, color: gcs.color,
      background: gcs.backgroundColor, borderTopColor: gcs.borderTopColor,
      radius: gcs.borderTopLeftRadius, cursor: gcs.cursor,
    } : null,
    gripGlyph: gripBefore,
    gripText: grip ? String(grip.textContent) : null,
    gripExpanded: grip ? grip.getAttribute('aria-expanded') : null,
    gripLabel: grip ? grip.getAttribute('aria-label') : null,
    gripTitle: grip ? grip.getAttribute('title') : null,
    gripControls: grip ? grip.getAttribute('aria-controls') : null,
    gripFocusable: grip ? grip.tabIndex : null,
    collapsed: !!(body && body.classList.contains('mp-body--collapsed')),
    cols: cols,
    contentDisplay: content ? cs(content).display : null,
    footerDisplay: footer ? cs(footer).display : null,
    footerHidden: footer ? footer.hidden === true : null,
    linkHidden: link ? link.hidden === true : null,
    linkIsFooterChild: !!(link && footer && link.parentElement === footer),
    linkIsFirstChild: !!(link && footer && footer.firstElementChild === link),
    linkWidth: link ? round(box(link).width) : null,
    footerWidth: footer ? round(box(footer).width) : null,
    linkBelowLists: !!(link && normal && box(link).top >= box(normal).bottom),
    linkAboveCalc: !!(link && calcWrap && box(link).top < box(calcWrap).top),
    stored: (function () { try { return localStorage.getItem('tripdialed.storage.v1.td_map_sidebar_collapsed'); } catch (e) { return 'ERR'; } })(),
    flatStored: (function () { try { return localStorage.getItem('td_map_sidebar_collapsed'); } catch (e) { return 'ERR'; } })(),
    omaTarget: (function () {
      try {
        var o = window.__oma.opts;
        var t = o && o.getTarget ? o.getTarget() : null;
        if (!t) return null;
        return {
          n: (t.waypoints || []).length,
          hasRecordGeometry: !!(t.feature && t.feature.geometry && t.feature.geometry === window.__record.routeFeature.geometry),
          tileId: t.tileId,
          opts: o.optsFor ? o.optsFor(t) : null,
        };
      } catch (e) { return { error: String(e && e.message) }; }
    })(),
    handoff: window.__handoff,
    // The Details strip's REAL painted surface, and what sits BEHIND its body:
    // the body paints nothing itself, so the nearest painted ancestor is the
    // colour the user actually sees under the route head / stats / profile.
    strip: (function () {
      var el = q('#mp-details');
      var body = q('#mp-details-body');
      var painted = null;
      var node = body ? body.parentElement : null;
      while (node && node !== document.documentElement) {
        var c = chan(cs(node).backgroundColor);
        if (c && (c.length < 4 || c[3] > 0)) {
          painted = { who: node.id || node.className, rgba: cs(node).backgroundColor, chan: c };
          break;
        }
        node = node.parentElement;
      }
      return {
        exists: !!el,
        bodyExists: !!body,
        bg: el ? cs(el).backgroundColor : null,
        chan: el ? chan(cs(el).backgroundColor) : null,
        bodyBg: body ? cs(body).backgroundColor : null,
        bodyText: body ? String(body.textContent || '').trim().length : 0,
        paintedBehindBody: painted,
        radiusTop: el ? cs(el).borderTopColor : null,
      };
    })(),
    docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;

/* ── 7. The condensed card, mounted inside a real rail sheet ───────────────
   The card is a PREVIEW: pressing its thumbnail (or its CTA) must open the map
   READ-ONLY. The wrapper is what the sheet's own ⛶ button flips, so the path
   under test is the one the real shell takes. */
const MOUNT_CONDENSED = `(function () {
  // The panel is a module singleton: the view is only reset to 'condensed' on a
  // FRESH mount, so the route mount above must be torn down first.
  try { window.MapPanel.unmount(); } catch (e) {}
  var host = document.getElementById('host');
  host.innerHTML = '';
  var sheet = document.createElement('div'); sheet.className = 'rail-sheet rail-sheet-panel';
  var wrap = document.createElement('div'); wrap.className = 'rail-sheet-wrapper';
  var body = document.createElement('div'); body.className = 'rail-sheet-body';
  var slot = document.createElement('div'); slot.id = 'slot';
  body.appendChild(slot); wrap.appendChild(body); sheet.appendChild(wrap); host.appendChild(sheet);
  window.__sheet = wrap;
  window.__clicks = 0;
  document.addEventListener('click', function () { window.__clicks++; }, true);
  window.MapPanel.mount(slot, { lat: 40.0, lon: -3.0, name: 'Madrid' });
})()`;

const READ_CONDENSED = `(function () {
  var q = function (s) { return document.querySelector(s); };
  var cs = function (el) { return el ? getComputedStyle(el) : null; };
  var box = function (el) { return el ? el.getBoundingClientRect() : null; };
  var wrap = window.__sheet;
  var preview = q('#map-inline-container');
  var cta = q('#mp-open-full-btn');
  var sidebar = q('#mp-sidebar');
  var toolbar = q('.mp-header-toolbar');
  var marker = q('.mp-viewonly');
  var pb = box(preview);
  var cb = box(cta);
  var center = null;
  try {
    var m = window.mapLeaflet && window.mapLeaflet.mapInstance;
    if (m && m.getCenter) { var c = m.getCenter(); center = { lat: c.lat, lng: c.lng }; }
  } catch (e) { center = null; }
  return {
    wrapFullscreen: !!(wrap && wrap.classList.contains('fullscreen')),
    cards: document.querySelectorAll('.mp-condensed').length,
    isCondensed: !!q('.mp-condensed'),
    full: !!q('.mp-full'),
    readOnlyFull: !!q('.mp-full.mp-readonly-mode'),
    readOnlyRouteMode: !!q('.mp-readonly-route-mode'),
    mapReadonly: !!q('#map-inline-container.map-readonly'),
    cardPadding: q('.mp-condensed') ? cs(q('.mp-condensed')).padding : null,
    sidebarDisplay: sidebar ? cs(sidebar).display : null,
    toolbarDisplay: toolbar ? cs(toolbar).display : null,
    viewOnly: marker ? {
      text: String(marker.textContent), display: cs(marker).display,
      i18n: marker.getAttribute('data-i18n'), visible: box(marker).width > 0,
    } : null,
    preview: pb ? { left: pb.left, top: pb.top, w: pb.width, h: pb.height, pe: cs(preview).pointerEvents } : null,
    cta: cb ? { display: cs(cta).display, w: cb.width, h: cb.height } : null,
    center: center,
    clicks: window.__clicks,
    docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;

(async () => {
  const { server, port } = await startServer();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1180, height: 800 } });
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  await page.goto('http://127.0.0.1:' + port + '/');
  await page.waitForFunction('!!(window.MapPanel && window.MapPanel.mount)');

  await page.evaluate(MOUNT);
  await page.waitForTimeout(400);
  let s = await page.evaluate(READ);

  console.log('\n1. The sidebar has a vertical collapse grip on its inner edge');
  ok(s.exists.grip, 'a #mp-sidebar-toggle exists');
  ok(s.gripStyle && s.gripStyle.position === 'absolute',
    'the grip is positioned (out of the column flow, so it never pushes the content)', s.gripStyle && s.gripStyle.position);
  ok(s.grip && s.grip.h > 300 && s.sidebar && Math.abs(s.grip.h - s.sidebar.h) <= 1,
    'it is FULL height (the whole column), not a header-row dot',
    s.grip && ['grip ' + s.grip.h, 'sidebar ' + (s.sidebar && s.sidebar.h)]);
  ok(s.grip && s.grip.w >= 13 && s.grip.w <= 15,
    'it is a slim bar (14px) rather than a wide button', s.grip && s.grip.w);
  ok(s.grip && s.sidebar && Math.abs(s.grip.left - s.sidebar.left) <= 1.5,
    'it sits ON the sidebar\u2019s inner edge', s.grip && [s.grip.left, s.sidebar.left]);
  ok(s.grip && s.search && s.grip.right <= s.search.left,
    'it does NOT overlap the content (the search box starts past it)', s.grip && [s.grip.right, s.search && s.search.left]);
  ok(s.gripStyle && s.gripStyle.cursor === 'pointer' && /rgba?\(/.test(s.gripStyle.background),
    'it is a real control with its own surface (dark translucent bar)', s.gripStyle && s.gripStyle.background);
  ok(s.gripGlyph && s.gripGlyph.indexOf('\u203A') !== -1,
    'the \u203a collapse chevron is drawn by CSS (a font stack cannot blank it)', s.gripGlyph);
  ok(s.gripText === '', 'the button carries NO glyph text (the aria-label is the only name)', JSON.stringify(s.gripText));
  ok(s.gripExpanded === 'true' && !!s.gripLabel && s.gripFocusable === 0,
    'it ships expanded, focusable, with a stateful accessible name', s.gripLabel);
  ok(s.gripControls === 'mp-sidebar-content', 'it points at the region it collapses', s.gripControls);

  // ── collapse for real ────────────────────────────────────────────────
  await page.click('#mp-sidebar-toggle');
  await page.waitForTimeout(450);
  const c = await page.evaluate(READ);
  console.log('\n2. Pressing it collapses the column to a hittable rail');
  ok(c.collapsed === true, 'the body carries the collapsed state');
  ok(parseFloat(c.cols.split(' ').pop()) >= 43 && parseFloat(c.cols.split(' ').pop()) <= 46,
    'the rail keeps the 44px track (the touch target, not a sliver)', c.cols);
  ok(c.grip && c.grip.w >= 43, '...and the grip FILLS it (one big target to get back)', c.grip && c.grip.w);
  ok(c.gripGlyph && c.gripGlyph.indexOf('\u2039') !== -1,
    'the glyph flips to the expand chevron', c.gripGlyph);
  ok(c.contentDisplay === 'none' && c.footerDisplay === 'none',
    'the content + footer step aside (the grip stays reachable)', [c.contentDisplay, c.footerDisplay]);
  ok(c.gripExpanded === 'false' && c.gripLabel === 'Expand sidebar',
    '...and the control says what the next press does', c.gripLabel);
  ok(c.stored === 'true' && !c.flatStored,
    'the choice is persisted through the versioned storage helper (no bare legacy key)', [c.stored, c.flatStored]);

  // A real reload: the remembered collapse paints on the FIRST frame.
  await page.reload();
  await page.waitForFunction('!!(window.MapPanel && window.MapPanel.mount)');
  await page.evaluate(MOUNT);
  await page.waitForTimeout(400);
  const remembered = await page.evaluate(READ);
  ok(remembered.collapsed === true && remembered.stored === 'true',
    'a reload comes back collapsed (the preference survives a session)');

  // Everything below needs an EXPANDED column (the rail hides the content, so
  // its rects are legitimately zero) — clear the remembered choice and reload
  // for real, which also proves the preference is removable.
  await page.evaluate("localStorage.removeItem('tripdialed.storage.v1.td_map_sidebar_collapsed')");
  await page.reload();
  await page.waitForFunction('!!(window.MapPanel && window.MapPanel.mount)');
  await page.evaluate(MOUNT);
  await page.waitForTimeout(400);
  const expanded = await page.evaluate(READ);
  ok(expanded.collapsed === false, 'clearing the preference opens the column again');

  console.log('\n3. The Route Details link sits at the BOTTOM of the column');
  ok(expanded.exists.link && expanded.linkHidden === false,
    'a route with steps shows the link');
  ok(expanded.linkIsFooterChild && expanded.linkIsFirstChild,
    'it is the footer\u2019s first row (bottom of the column, above the tool + commit CTAs)',
    [expanded.linkIsFooterChild, expanded.linkIsFirstChild]);
  ok(expanded.linkBelowLists && expanded.link && expanded.normal
    && expanded.link.top >= expanded.normal.bottom - 1 && expanded.normal.bottom > 0,
    'it is BELOW the scrollable lists (it no longer scrolls away with them)',
    [expanded.link && expanded.link.top, expanded.normal && expanded.normal.bottom]);
  ok(expanded.link && expanded.actionsPin && expanded.link.bottom <= expanded.actionsPin.top,
    '...and above the commit CTA block',
    [expanded.link && expanded.link.bottom, expanded.actionsPin && expanded.actionsPin.top]);
  // The Calculate tool row HIDES itself once a route is calculated (its own
  // contract), so it is only measured when it is on screen.
  ok(expanded.calcWrap && (expanded.calcWrap.h === 0 || expanded.link.bottom <= expanded.calcWrap.top),
    '...and above the Calculate row whenever that row is on screen',
    [expanded.link && expanded.link.bottom, expanded.calcWrap]);
  ok(expanded.linkWidth >= expanded.footerWidth - 25,
    'it spans the footer (full-width row)', [expanded.linkWidth, expanded.footerWidth]);
  ok(expanded.docOverflow <= 0, 'no horizontal overflow', expanded.docOverflow);

  console.log('\n4. One route, one area: the offline item measures the record');
  ok(!!expanded.omaTarget && expanded.omaTarget.n === 2,
    'the shared controller got a 2-stop target', expanded.omaTarget);
  ok(expanded.omaTarget && expanded.omaTarget.hasRecordGeometry === true,
    'with the saved stops unchanged it measures the SAVED ROUTE\u2019s geometry (the Saved Routes tile set)',
    expanded.omaTarget);

  console.log('\n5. "Update & plan trip" hands the route to the designer');
  await page.evaluate('window.__handoff = { closed: 0, modes: [], gate: 0, mounts: [] };');
  await page.click('#mp-save-plan-btn');
  await page.waitForTimeout(300);
  const h = await page.evaluate('window.__handoff');
  ok(h.gate === 1, 'the shared create-trip gate ran first', h.gate);
  ok(h.closed === 1, 'the inspector overlay closed', h.closed);
  ok(h.modes[0] === 'designing', 'the shell flipped into the designer', h.modes[0]);
  ok(h.mounts.length === 1 && !!h.mounts[0] && !!h.mounts[0].route && h.mounts[0].route.id === 'r-grip',
    '...and the designer was mounted WITH the saved route (the bug: it opened with nothing)',
    JSON.stringify(h.mounts));

  console.log('\n5b. The Details strip is BLUE, and so is what shows behind its body');
  const strip = expanded.strip;
  ok(strip.exists && strip.bodyExists, 'the strip and its body both render');
  ok(strip.chan && strip.chan[2] > strip.chan[0] && strip.chan[2] > strip.chan[1],
    'the strip\u2019s own surface is blue-dominant (blue channel leads red + green)',
    strip.bg);
  ok(strip.chan && strip.chan[2] >= 60,
    '...and it is no longer the near-black fill it carried for the map overlay', strip.bg);
  ok(strip.bodyBg === 'rgba(0, 0, 0, 0)',
    'the body paints no background of its own (it shows the tinted strip)', strip.bodyBg);
  ok(strip.paintedBehindBody && strip.paintedBehindBody.who === 'mp-details'
    && strip.paintedBehindBody.chan[2] > strip.paintedBehindBody.chan[0],
    'the nearest painted layer behind #mp-details-body IS the blue strip (no dark layer between)',
    JSON.stringify(strip.paintedBehindBody));
  ok(strip.bodyText > 0, 'the body still renders its content', strip.bodyText);

  console.log('\n6. The grip stays hittable at phone width');
  await page.setViewportSize({ width: 375, height: 780 });
  await page.waitForTimeout(250);
  const phone = await page.evaluate(READ);
  ok(phone.grip && phone.grip.w === 20,
    'the grip widens to 20px on a phone (a 14px line is not a thumb target)', phone.grip && phone.grip.w);
  ok(phone.grip && phone.search && phone.grip.right <= phone.search.left,
    '...and still clears the content', phone.grip && [phone.grip.right, phone.search && phone.search.left]);
  ok(phone.docOverflow <= 0, 'no horizontal overflow at 375px', phone.docOverflow);

  console.log('\n7. The condensed card opens the map READ-ONLY');
  // A real reload: the panel is a module singleton and keeps the previous
  // mount's waypoints (they persist across mounts by contract), so a FRESH page
  // is what gives the route-less card the user's screenshot shows.
  await page.reload();
  await page.waitForFunction('!!(window.MapPanel && window.MapPanel.mount)');
  await page.evaluate(MOUNT_CONDENSED);
  await page.waitForTimeout(500);            // the inline preview boots on a 50ms timer
  const cond = await page.evaluate(READ_CONDENSED);
  ok(cond.cards === 1, 'the card has ONE .mp-condensed root (a nested pair doubled its inset)', cond.cards);
  ok(cond.cardPadding === '12px', '...and its inset is the card\u2019s own 12px', cond.cardPadding);
  ok(cond.isCondensed && !cond.full && !cond.wrapFullscreen,
    'a plain mount lands on the condensed card, in a collapsed sheet');

  // The press a user makes: down and up inside the thumbnail.
  await page.mouse.click(cond.preview.left + cond.preview.w / 2, cond.preview.top + cond.preview.h / 2);
  await page.waitForTimeout(500);
  const opened = await page.evaluate(READ_CONDENSED);
  ok(opened.wrapFullscreen, 'the press expanded the rail sheet');
  ok(opened.full && opened.readOnlyFull, 'the canvas opened READ-ONLY (.mp-full.mp-readonly-mode)');
  ok(opened.mapReadonly, 'the map host carries map-readonly');
  ok(opened.sidebarDisplay === 'none' && opened.toolbarDisplay === 'none'
    && !opened.readOnlyRouteMode,
    'with no route loaded it is a bare viewer: sidebar, toolbar and route chrome are gone',
    [opened.sidebarDisplay, opened.toolbarDisplay, opened.readOnlyRouteMode]);
  ok(opened.viewOnly && opened.viewOnly.visible && opened.viewOnly.text.length > 0,
    'the viewer marker is on screen in the title chrome', JSON.stringify(opened.viewOnly));

  // Collapse the sheet again: the card comes back WITH its way out.
  await page.evaluate("window.__sheet.classList.remove('fullscreen')");
  await page.waitForTimeout(500);
  const backToCard = await page.evaluate(READ_CONDENSED);
  ok(backToCard.isCondensed && !backToCard.full && !backToCard.wrapFullscreen,
    'collapsing the sheet returns the condensed card');
  ok(backToCard.cta && backToCard.cta.display !== 'none' && backToCard.cta.w > 0,
    'the CTA is STILL on screen after the round trip (the keyboard way back)', JSON.stringify(backToCard.cta));
  ok(backToCard.preview && backToCard.preview.pe === 'auto',
    'the read-only thumbnail is live (it can be panned)', backToCard.preview && backToCard.preview.pe);

  // A DRAG over that live thumbnail pans the map — it must not expand the card.
  // The click counter makes the check non-vacuous: the browser really does
  // deliver a click at the end of the drag, and the panel ignores it.
  await page.mouse.move(backToCard.preview.left + 60, backToCard.preview.top + 50);
  await page.mouse.down();
  await page.mouse.move(backToCard.preview.left + 140, backToCard.preview.top + 110, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const afterDrag = await page.evaluate(READ_CONDENSED);
  ok(afterDrag.clicks > backToCard.clicks,
    '...and the drag DID deliver a click (so this check can fail)', [backToCard.clicks, afterDrag.clicks]);
  ok(!afterDrag.wrapFullscreen && afterDrag.isCondensed,
    'a pan over the thumbnail leaves the card alone (a drag is not a press)',
    [afterDrag.wrapFullscreen, afterDrag.isCondensed]);
  ok(afterDrag.center && backToCard.center
    && (Math.abs(afterDrag.center.lat - backToCard.center.lat) > 1e-4
      || Math.abs(afterDrag.center.lng - backToCard.center.lng) > 1e-3),
    '...because the drag panned the map instead',
    [backToCard.center && backToCard.center.lat, afterDrag.center && afterDrag.center.lat]);

  // The CTA takes the same transition.
  await page.click('#mp-open-full-btn');
  await page.waitForTimeout(500);
  const viaCta = await page.evaluate(READ_CONDENSED);
  ok(viaCta.wrapFullscreen && viaCta.readOnlyFull && viaCta.mapReadonly,
    'the CTA opens the same read-only canvas');
  ok(viaCta.docOverflow <= 0, 'no horizontal overflow in the read-only canvas', viaCta.docOverflow);

  await page.setViewportSize({ width: 1180, height: 800 });
  await page.waitForTimeout(1100);          // let the sheet's late refit timer land
  const wide = await page.evaluate(READ_CONDENSED);
  ok(wide.readOnlyFull && wide.docOverflow <= 0,
    'the read-only canvas holds at desktop width', wide.docOverflow);

  // ── 8. "Add as POI" from the map menu → the TYPE chooser at the click ──
  // User request: the map's right-click menu offers Add as Waypoint AND Add as
  // POI, and the POI one asks for the type. The map menu is MapView's, but the
  // chooser it opens belongs to the panel — so the promise is measured here:
  // the picker must land on the CLICK POINT (not on a sidebar control), open on
  // None, and create exactly one POI stamped with the chosen type.
  console.log('\n8. The map menu\u2019s "Add as POI" opens the type chooser at the click');
  await page.reload();
  await page.waitForFunction('!!(window.MapPanel && window.MapPanel.mount)');
  // Record what the real POI store sends over the wire.
  await page.evaluate(`window.__rpc = [];
    window.API.rpc = function () {
      window.__rpc.push(Array.prototype.slice.call(arguments));
      return Promise.resolve({ success: true, pois: [] });
    };`);
  await page.evaluate(MOUNT);
  // Long enough for the map boot AND the POI store's first refresh to land, so
  // the chooser is measured against a settled panel.
  await page.waitForTimeout(1200);

  const anchor = await page.evaluate(`(function () {
    var c = document.querySelector('#map-inline-container');
    if (!c) return null;
    var b = c.getBoundingClientRect();
    return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2),
      left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top), bottom: Math.round(b.bottom) };
  })()`);
  ok(!!anchor, 'the panel renders its map container (the menu\u2019s click surface)');
  await page.evaluate(`window.MapPanel.addPoiFromMap(40.05, -3.05, { anchorRect: {
    left: ${anchor.x}, right: ${anchor.x}, top: ${anchor.y}, bottom: ${anchor.y}, width: 0, height: 0 } })`);
  await page.waitForTimeout(250);
  const picker = await page.evaluate(`(function () {
    var p = document.querySelector('.mp-poi-type-popover');
    if (!p) return null;
    var b = p.getBoundingClientRect();
    var none = p.querySelector('.mp-wp-type-opt.active');
    return {
      display: getComputedStyle(p).display, x: Math.round(b.left), y: Math.round(b.top),
      w: Math.round(b.width), h: Math.round(b.height),
      options: p.querySelectorAll('.mp-wp-type-opt').length,
      noneKey: none ? none.getAttribute('data-point-type-key') : null,
      checked: p.querySelectorAll('[aria-checked="true"]').length,
      label: p.getAttribute('aria-label'),
      water: !!p.querySelector('.mp-wp-type-opt[data-point-type-key="water"]'),
    };
  })()`);
  ok(!!picker, 'the map menu item opens the TYPE chooser (it is not a bare add)');
  ok(picker && picker.display !== 'none' && picker.w > 0 && picker.h > 0,
    '...on screen', picker && [picker.display, picker.w, picker.h]);
  ok(picker && picker.label === 'POI type', '...named as the POI type chooser', picker && picker.label);
  ok(picker && picker.options >= 4 && picker.water,
    '...offering the point types (including Water)', picker && picker.options);
  ok(picker && picker.noneKey === '' && picker.checked === 1,
    '...opening on None with exactly one checked option', picker && [picker.noneKey, picker.checked]);
  ok(picker && anchor && Math.abs(picker.x + picker.w - anchor.x) <= 2
    && picker.y >= anchor.y && picker.y <= anchor.y + 8,
    '...anchored on the CLICK POINT (right-aligned to it, just below)',
    [anchor && anchor.x, picker && [picker.x, picker.y, picker.w]]);
  ok(picker && anchor && picker.x > anchor.left && picker.x < anchor.right,
    '...inside the map the user clicked, not at a sidebar control',
    [anchor && [anchor.left, anchor.right], picker && picker.x]);

  // …and it STAYS open while the user chooses. The trigger is a repaint of the
  // ROWS with no click involved (a synthetic `input` on the POI search box, the
  // panel's own re-render path — a real click would dismiss the popover by
  // design, so it must not be used here): the chooser hangs on the map click,
  // not on a row. Without this it flashes away whenever an unrelated repaint
  // lands — the store's async refresh included — and the type is never asked
  // for.
  await page.evaluate(`(function () {
    var input = document.getElementById('mp-poi-search');
    if (!input) return;
    input.value = 'r';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await page.waitForTimeout(300);
  ok(await page.evaluate('!!document.querySelector(".mp-poi-type-popover")'),
    '...and it survives a repaint of the lists while the user is choosing');

  // Real mouse press on the Water option — measured first, so a covered or
  // zero-sized target fails loudly instead of "the write never happened".
  const opt = await page.evaluate(`(function () {
    var el = document.querySelector('.mp-wp-type-opt[data-point-type-key="water"]');
    if (!el) return null;
    var b = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    var cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    var top = document.elementFromPoint(cx, cy);
    return { cx: cx, cy: cy, w: b.width, h: b.height, display: cs.display, pe: cs.pointerEvents,
      top: top ? String(top.className || top.tagName) : null };
  })()`);
  ok(!!opt && opt.w > 0 && opt.h > 0 && opt.display !== 'none',
    '...the Water option is a laid-out target', opt && [opt.w, opt.h, opt.display]);
  ok(!!opt && /mp-wp-type-opt/.test(String(opt.top)),
    '...and nothing covers it (the topmost node at its centre is the option)', opt && opt.top);
  await page.mouse.click(opt.cx, opt.cy);
  await page.waitForTimeout(400);
  const writes = await page.evaluate('window.__rpc.filter(function (c) { return c[0] === "addPoi"; })');
  ok(writes.length === 1, 'choosing a type writes exactly ONE POI', JSON.stringify(writes));
  ok(writes[0] && writes[0][1] && writes[0][1].pointType === 'water',
    '...stamped with the type the user picked', JSON.stringify(writes[0] && writes[0][1]));
  ok(writes[0] && writes[0][1] && Math.abs(writes[0][1].lat - 40.05) < 1e-9 && Math.abs(writes[0][1].lon + 3.05) < 1e-9,
    '...at the coordinates the menu was opened on', JSON.stringify(writes[0] && writes[0][1]));
  ok(await page.evaluate('!document.querySelector(".mp-poi-type-popover")'),
    '...and the chooser closes behind the choice');

  // The OTHER half of the rule: a chooser opened from a ROW must still go down
  // with the rows it belongs to (that row's icon is destroyed by the repaint),
  // so the fix above cannot have turned every repaint into a leak.
  await page.evaluate('document.querySelector("#mp-poi-search").value = ""');
  await page.evaluate(`(function () {
    var input = document.getElementById('mp-poi-search');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await page.waitForTimeout(300);
  const rowIcon = await page.evaluate(`(function () {
    var el = document.querySelector('#mp-poi-list .mp-poi-icon-btn');
    if (!el) return null;
    var b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  })()`);
  ok(!!rowIcon, 'the new POI has a row in the POIs tab (with its type icon)');
  await page.mouse.click(rowIcon.x, rowIcon.y);
  await page.waitForTimeout(250);
  ok(await page.evaluate('!!document.querySelector(".mp-poi-type-popover")'),
    'its type icon opens the same chooser');
  await page.evaluate(`(function () {
    var input = document.getElementById('mp-poi-search');
    input.value = 'r';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await page.waitForTimeout(300);
  ok(await page.evaluate('!document.querySelector(".mp-poi-type-popover")'),
    '...and THAT one closes with the rows it belongs to (no orphaned chooser)');

  const shot = path.join(__dirname, 'map-grip-plan-footer.png');
  await page.screenshot({ path: shot });
  info('screenshot: ' + shot);

  await browser.close();
  server.close();

  if (problems.length) {
    console.log('\nPage problems:');
    problems.slice(0, 10).forEach((p) => console.log('  ! ' + p));
  }
  console.log(failures === 0 && !problems.length
    ? '\nALL CHECKS PASS'
    : '\n' + failures + ' CHECK(S) FAILED' + (problems.length ? ' + ' + problems.length + ' page problem(s)' : ''));
  process.exit(failures === 0 && !problems.length ? 0 : 1);
})().catch((err) => {
  console.error('harness crashed:', err && err.stack || err);
  process.exit(1);
});
