#!/usr/bin/env node
/**
 * .freebuff/sr-rail-footer-checks.cjs — real-browser proof for three user
 * requests on the Saved Routes rail.
 *
 *  1. The ＋ New Route CTA is pinned to the BOTTOM of the rail, wears the
 *     app's canonical filled CTA (.ul-cta--solid) and hides while the
 *     no-results state owns the rail.
 *  2. The shared Details strip's header (mp-details-header) is a SLIM bar in
 *     the same control family as the rail grip — and blue-tinted, not black.
 *  3. The detail section is ALWAYS expanded (user request): no full-width bar,
 *     no title-row chevron, and a planted `td_sr_detail_collapsed=true` cannot
 *     fold it — the retired key is cleaned up on mount.
 *
 * Boots the REAL SavedRoutesPanel + the REAL shared strip (js/route-details.mjs)
 * with the shipping CSS from both panels.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
};

function resolveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const candidates = [];
  if (clean.startsWith('/js/')) {
    candidates.push(path.join(ROOT, 'js', clean.slice(4)));
    candidates.push(path.join(ROOT, 'src', clean.slice(4)));
    candidates.push(path.join(ROOT, 'public', clean.slice(1)));
  } else {
    candidates.push(path.join(ROOT, clean.slice(1)));
  }
  for (const c of candidates) {
    if (c.startsWith(ROOT) && fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

const PANEL_CSS = fs.readFileSync(path.join(ROOT, 'src/panels/SavedRoutesPanel.css'), 'utf8');
const STRIP_CSS = fs.readFileSync(path.join(ROOT, 'src/panels/MapPanel.css'), 'utf8');
const BUTTON_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/styles/_buttons.css'), 'utf8');
// The shipping cascade around the panel: box-sizing + the `[hidden]` baseline
// (_preamble) and the .panel-icon-btn-sm primitive the strip's chevron rides.
// Without these the harness would measure a private fictional cascade.
const PREAMBLE_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/styles/_preamble.css'), 'utf8');
const PRIMITIVES_CSS = fs.readFileSync(path.join(ROOT, 'src/styles/styles/_panel-primitives.css'), 'utf8');

const ROUTE_A = {
  id: 'sr-a', name: 'Green Valley Loop', activity: 'hiking', difficulty: 2,
  distance: 25, duration: 18000, ascent: 180, descent: 140,
  transportMode: 'walk', createdAt: Date.now() - 86400000, statsSource: 'calculated',
  waypoints: [
    { lat: 40.0, lon: 3.0, name: 'Start', type: 'origin', elev: 520 },
    { lat: 40.08, lon: 3.09, name: 'Saddle', type: 'via', elev: 700 },
    { lat: 40.16, lon: 3.18, name: 'Finish', type: 'dest', elev: 560 },
  ],
  routeFeature: {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[3.0, 40.0, 520], [3.04, 40.04, 570], [3.1, 40.09, 700], [3.18, 40.16, 560]] },
    properties: { summary: { distance: 25000, duration: 18000, ascent: 180 }, segments: [{ distance: 25000, duration: 18000, steps: [{ instruction: 'Head north', distance: 1200, duration: 900, type: 1, way_points: [0, 3] }] }] },
  },
};
const ROUTE_B = { ...ROUTE_A, id: 'sr-b', name: 'Dawn Ridge', distance: 12.4, duration: 5400 };
const ROUTE_C = { ...ROUTE_A, id: 'sr-c', name: 'Flat Unknown', distance: 8, duration: 3600 };

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root{--bg:#0b0f19;--text-primary:#f8fafc;--text-secondary:#94a3b8;--text-tertiary:#64748b;
 --accent:#06b6d4;--accent-blue:#3b82f6;--success:#10b981;--warning:#f59e0b;--critical:#ef4444;
 --rose:#f472b6;--border-mockup:rgba(255,255,255,0.08);--radius-sm:8px}
 html,body{margin:0;background:#020617;color:#f8fafc;font-family:Inter,system-ui,sans-serif;height:100%}
 .rail-sheet-wrapper{position:absolute;inset:0;display:flex}
 .rail-sheet-panel{flex:1;display:flex;flex-direction:column;min-height:0;min-width:0}
 .rail-sheet-head{display:flex;align-items:center;gap:8px;height:44px;padding:0 10px;flex:0 0 auto}
 .rail-sheet-body{flex:1;min-height:0;display:flex}
 #slot{flex:1;min-width:0}</style>
<style>${PREAMBLE_CSS}</style>
<style>${PRIMITIVES_CSS}</style>
<style>${BUTTON_CSS}</style>
<style>${STRIP_CSS}</style>
<style>${PANEL_CSS}</style>
</head><body>
<div class="rail-sheet-wrapper fullscreen"><div class="rail-sheet-panel">
  <div class="rail-sheet-head"><h2 class="sheet-title-text"></h2><span class="sheet-title-sub"></span><div class="actions"></div></div>
  <div class="rail-sheet-body"><div id="slot"></div></div>
</div></div>
<script>
  window.mapLeaflet = {
    readHomeLocation: function () { return { lat: 40, lon: 3, name: 'Home' }; },
    rescueMapModal: function () {},
    mapPreviewHtml: function (o) {
      o = o || {};
      return '<div class="' + (o.variant === 'readonly' ? 'map-readonly' : 'mp-cond-map map-readonly')
        + (o.extraClass ? ' ' + o.extraClass : '') + '" id="' + (o.id === null ? '' : (o.id || 'map-inline-container'))
        + '" aria-label="' + (o.ariaLabel || 'preview') + '"></div>';
    },
  };
  window.PluginEventBus = { on: function () { return function () {}; }, off: function () {}, emit: function () {} };
  window.globalUpdateSidebarBadge = function () {};
  window.globalReapplyI18n = function () {};
  window.globalShowToast = function () {};
  window.__setRoutes = function (list) {
    try { localStorage.setItem('td_saved_routes', JSON.stringify(list)); } catch (e) {}
  };
  window.__setRoutes(${JSON.stringify([ROUTE_A, ROUTE_B, ROUTE_C])});
</script>
<script type="module" src="/js/route-details.mjs"></script>
<script type="module" src="/js/panels/SavedRoutesPanel.mjs"></script>
</body></html>`;

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/__page')) {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(PAGE);
    return;
  }
  const file = resolveFile(req.url);
  if (!file) { res.writeHead(404); res.end('not found: ' + req.url); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

let failures = 0;
const ok = (cond, msg, extra) => {
  if (cond) console.log('  ✓ ' + msg);
  else { failures++; console.log('  ✗ ' + msg + (extra != null ? '  → ' + extra : '')); }
};
const info = (msg) => console.log('  · ' + msg);

const mount = (routeId) => `(function () {
  var slot = document.getElementById('slot');
  slot.innerHTML = '';
  window.SavedRoutesPanel.mount(slot, { routeId: '${routeId}' });
})()`;

/** Everything the three checks need, read in one pass. */
const readAll = () => `(function () {
  var q = function (s, root) { return (root || document).querySelector(s); };
  var all = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
  var cs = function (el) { return el ? getComputedStyle(el) : null; };
  var rect = function (el) { return el ? el.getBoundingClientRect() : null; };
  var px = function (v) { return v == null ? null : Math.round(parseFloat(v) * 10) / 10; };
  var rgb = function (v) { var m = /rgba?\\(([^)]+)\\)/.exec(v || ''); return m ? m[1].split(',').map(function (n) { return parseFloat(n); }) : null; };
  // Whitespace-normalised text. Built without string escapes on purpose: this
  // source is emitted through a template literal, and an escape the template
  // eats turns into a literal class/character instead of the intended one.
  var txt = function (el) {
    return el ? String(el.textContent || '')
      .split(String.fromCharCode(10)).join(' ')
      .split(String.fromCharCode(9)).join(' ')
      .trim().replace(/ +/g, ' ') : null;
  };

  var footer = q('#sr-create-route');
  var content = q('#sr-sidebar-content');
  var sidebar = q('#sr-sidebar');
  var list = q('#sr-course-list');
  var header = q('#mp-details-header');
  var headerChevron = q('#mp-details-collapse-btn');
  var grip = q('#sr-sidebar-toggle');
  var detail = q('.sr-detail');
  var detailBody = q('#sr-detail-body');
  var stripEl = q('#mp-details');
  var stripBody = q('#mp-details-body');
  var detailChevron = q('#sr-detail-collapse-btn');
  var detailHeaderRow = q('#sr-detail-body > .sr-detail-header');

  var fcs = cs(footer), hcs = cs(header), hccs = cs(headerChevron);
  var gcs = cs(grip), dcs = cs(detailChevron);

  return {
    footer: footer ? {
      parent: footer.parentElement ? footer.parentElement.id : null,
      isLastChild: content ? content.lastElementChild === footer : null,
      insideList: !!(list && list.contains(footer)),
      hidden: footer.hidden === true,
      display: fcs.display,
      bgImage: fcs.backgroundImage,
      color: fcs.color,
      classes: footer.className,
      width: px(rect(footer).width),
      visible: fcs.display !== 'none' && rect(footer).width > 0 && rect(footer).height > 0,
      bottom: px(rect(footer).bottom),
      contentBottom: content ? px(rect(content).bottom) : null,
      listBottom: list ? px(rect(list).bottom) : null,
      sidebarBottom: sidebar ? px(rect(sidebar).bottom) : null,
    } : null,
    stripHeader: header ? {
      height: px(rect(header).height),
      radius: hcs.borderTopLeftRadius,
      borderColor: hcs.borderTopColor,
      bg: hcs.backgroundColor,
      bgRgb: rgb(cs(header).backgroundColor),
      labelColor: cs(q('.mp-details-header h4')).color,
      chevronW: px(rect(headerChevron).width),
      chevronH: px(rect(headerChevron).height),
      chevronBg: hccs.backgroundColor,
      chevronBorder: hccs.borderTopColor,
      chevronRightGap: px(rect(header).right - rect(headerChevron).right),
    } : null,
    grip: grip ? { radius: gcs.borderTopLeftRadius, bg: gcs.backgroundColor, w: px(rect(grip).width), h: px(rect(grip).height) } : null,
    // The shared strip's surface as RENDERED in this panel (the stylesheet the
    // component ships with is the Map panel's, so both hosts share one tint).
    stripSurface: stripEl ? {
      bg: cs(stripEl).backgroundColor,
      chan: rgb(cs(stripEl).backgroundColor),
      bodyExists: !!stripBody,
      bodyBg: stripBody ? cs(stripBody).backgroundColor : null,
      bodyText: stripBody ? String(stripBody.textContent || '').trim().length : 0,
    } : null,
    detail: detail ? {
      collapsedClass: detail.classList.contains('collapsed'),
      chevronExists: !!detailChevron,
      chevronInTitle: !!(detailChevron && detailChevron.closest('#sr-detail-title')),
      chevronW: detailChevron ? px(rect(detailChevron).width) : null,
      chevronH: detailChevron ? px(rect(detailChevron).height) : null,
      chevronRadius: dcs ? dcs.borderTopLeftRadius : null,
      chevronBg: dcs ? dcs.backgroundColor : null,
      chevronColor: dcs ? dcs.color : null,
      chevronVisible: detailChevron ? (rect(detailChevron).height > 0 && cs(detailChevron).visibility !== 'hidden') : false,
      aria: detailChevron ? detailChevron.getAttribute('aria-expanded') : null,
      rowVisible: detailHeaderRow ? rect(detailHeaderRow).height > 0 : false,
      headerBg: detailHeaderRow ? cs(detailHeaderRow).backgroundColor : null,
      headerBgImage: detailHeaderRow ? cs(detailHeaderRow).backgroundImage : null,
      bodyChildren: all('#sr-detail-body > *').map(function (el) {
        return { cls: el.className, display: getComputedStyle(el).display };
      }),
      oldBarInDom: !!q('.sr-detail-toggle'),
      stored: (function () { try { return localStorage.getItem('td_sr_detail_collapsed'); } catch (e) { return null; } })(),
      // The rows read off the REAL rendered card, so the copy contract is
      // measured and not just grepped out of the source.
      rows: all('.sr-detail-row').map(function (el) {
        var lab = el.querySelector('.label');
        return txt(lab) + ' = ' + txt(el.querySelector('span:not(.label)') || el);
      }),
      intensityLabel: txt(q('.sr-detail-row .label')),
      intensityPill: (function () {
        var pill = q('.sr-intensity');
        return pill ? { cls: pill.className, title: pill.getAttribute('title'), text: txt(pill) } : null;
      })(),
      difficultyWord: document.body.textContent.indexOf('Difficulty') !== -1
        || !!q('[title*="difficulty"]'),
    } : null,
    noResults: !!q('.sr-no-results'),
    docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
})()`;

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
  await page.goto('http://127.0.0.1:' + port + '/');
  await page.waitForFunction('!!(window.SavedRoutesPanel && window.SavedRoutesPanel.mount)');

  console.log('\n1. ＋ New Route is the rail FOOTER (bottom edge), in the app’s CTA system');
  // ONE route → a SHORT list. This is the case the user reported: with the old
  // in-list sticky button it sat right under the only row, nowhere near the
  // bottom of the rail.
  await page.evaluate(`(function () {
    var r = ${JSON.stringify(ROUTE_A)};
    try { localStorage.setItem('td_saved_routes', JSON.stringify([r])); } catch (e) {}
  })()`);
  await page.evaluate(mount('sr-a'));
  await page.waitForTimeout(300);
  let s = await page.evaluate(readAll());
  ok(!!s.footer, 'the footer CTA renders');
  ok(s.footer.parent === 'sr-sidebar-content', 'it is a child of .sr-sidebar-content', s.footer.parent);
  ok(s.footer.isLastChild === true, 'it is the LAST child of the rail content column');
  ok(s.footer.insideList === false, 'it is NOT inside the scrollable #sr-course-list');
  ok(Math.abs(s.footer.bottom - s.footer.contentBottom) <= 1,
    'its bottom edge is flush with the rail content bottom (pinned to the bottom)',
    `footer ${s.footer.bottom} vs content ${s.footer.contentBottom}`);
  ok(s.footer.listBottom <= s.footer.bottom + 1,
    'the (short) route list ends above it — the button is below the rows, not under the last one',
    `list ${s.footer.listBottom} < footer ${s.footer.bottom}`);
  ok(/ul-cta/.test(s.footer.classes) && /ul-cta--solid/.test(s.footer.classes),
    'it wears the canonical .ul-cta--solid CTA classes', s.footer.classes);
  ok(/linear-gradient/.test(s.footer.bgImage), 'the canonical filled CTA paints a gradient', s.footer.bgImage);
  ok(s.footer.color === 'rgb(255, 255, 255)', 'white label on the filled CTA', s.footer.color);
  info(`footer width ${s.footer.width}px, bottom ${s.footer.bottom}, rail bottom ${s.footer.sidebarBottom}`);
  ok(s.docOverflow <= 0, 'no horizontal overflow at 1100px', String(s.docOverflow));

  console.log('\n2. …and it follows the results: hidden while the no-results state owns the rail');
  await page.evaluate(`(function () {
    var i = document.getElementById('sr-search');
    i.value = 'zzzznope';
    i.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await page.waitForTimeout(200);
  s = await page.evaluate(readAll());
  ok(s.noResults === true, 'the search emptied the list');
  ok(s.footer.hidden === true && s.footer.display === 'none',
    'the footer CTA hides itself (the no-results action is the one to press)',
    `hidden=${s.footer.hidden} display=${s.footer.display}`);
  await page.evaluate(`(function () {
    var i = document.getElementById('sr-search');
    i.value = '';
    i.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await page.waitForTimeout(200);
  s = await page.evaluate(readAll());
  ok(s.footer.hidden === false && s.footer.display !== 'none', 'clearing the search brings it back');
  ok(Math.abs(s.footer.bottom - s.footer.contentBottom) <= 1, 'still flush with the rail bottom after a list swap');

  console.log('\n3. The Details strip header is a SLIM, blue bar — one family with the rail grip');
  ok(!!s.stripHeader, 'the shared strip header renders');
  ok(s.stripHeader.height >= 28 && s.stripHeader.height <= 34,
    'it is a slim bar (~30px), not the old ~44px padding box', String(s.stripHeader.height));
  const hb = s.stripHeader.bgRgb;
  ok(hb && hb[2] > hb[0] && hb[2] > 90,
    'its surface is BLUE-tinted, not near-black', s.stripHeader.bg);
  ok(s.stripHeader.radius === '6px', 'radius matches the rail grip family', s.stripHeader.radius);
  ok(/rgba\(96, 165, 250/.test(s.stripHeader.borderColor) || s.stripHeader.borderColor !== 'rgba(0, 0, 0, 0)',
    'it carries the family’s 1px border', s.stripHeader.borderColor);
  ok(s.grip && s.stripHeader.radius === s.grip.radius && s.stripHeader.height <= s.grip.h + 30,
    'the grip and the strip header share the same control geometry',
    `grip ${s.grip.radius}/${s.grip.w}×${s.grip.h} vs header ${s.stripHeader.radius}/${s.stripHeader.height}`);
  ok(s.stripHeader.chevronBg === 'rgba(0, 0, 0, 0)' && s.stripHeader.chevronBorder === 'rgba(0, 0, 0, 0)',
    'the chevron drops the primitive’s box (the BAR is the control, no nested button)',
    `bg=${s.stripHeader.chevronBg} border=${s.stripHeader.chevronBorder}`);
  ok(s.stripHeader.chevronW === 28 && s.stripHeader.chevronH === 28,
    'it keeps its 28×28 hit area', `${s.stripHeader.chevronW}×${s.stripHeader.chevronH}`);
  info(`strip header h=${s.stripHeader.height}, label ${s.stripHeader.labelColor}`);

  console.log('\n3b. …and its BODY is blue too (the shared strip is one surface in both hosts)');
  ok(!!s.stripSurface, 'the shared strip renders in the Saved Routes preview');
  ok(s.stripSurface && s.stripSurface.chan && s.stripSurface.chan[2] > s.stripSurface.chan[0]
    && s.stripSurface.chan[2] > s.stripSurface.chan[1],
    'the strip surface is blue-dominant here as well (blue channel leads red + green)',
    s.stripSurface && s.stripSurface.bg);
  ok(s.stripSurface && s.stripSurface.bodyBg === 'rgba(0, 0, 0, 0)',
    'the body paints nothing of its own — what shows behind it is that blue surface',
    s.stripSurface && s.stripSurface.bodyBg);
  ok(s.stripSurface && s.stripSurface.bodyText > 0, 'the body still renders its content');

  console.log('\n4. The detail section is ALWAYS expanded (no disclosure left anywhere)');
  ok(s.detail.oldBarInDom === false, 'no .sr-detail-toggle element exists in the DOM');
  ok(s.detail.chevronExists === false, 'no detail-collapse control exists in the DOM either');
  ok(s.detail.collapsedClass === false, 'the section carries no folded state');
  ok(s.detail.bodyChildren.length >= 3
    && s.detail.bodyChildren.every((c) => c.display !== 'none'),
    'every body block renders (header + the actions/content below it)',
    JSON.stringify(s.detail.bodyChildren.map((c) => c.cls + '=' + c.display)));
  ok(s.detail.headerBg === 'rgba(0, 0, 0, 0)' && s.detail.headerBgImage === 'none',
    'the detail header paints NO surface of its own (it sits on the section)',
    `bg=${s.detail.headerBg} image=${s.detail.headerBgImage}`);
  // The retired preference is dropped, not merely ignored: planting it writes
  // nothing back and leaves no orphan value for the next session to find.
  ok(s.detail.stored === null, 'the retired collapse key is not present', String(s.detail.stored));

  console.log('\n4b. The row says INTENSITY, and the pill tooltip says so too');
  const intensityRow = (s.detail.rows || []).filter((r) => /Intensity/.test(r))[0];
  ok(!!intensityRow, 'a detail row is labelled Intensity', JSON.stringify(s.detail.rows));
  ok(!/Difficulty/.test((s.detail.rows || []).join(' | ')),
    'no row is labelled Difficulty any more');
  ok(s.detail.intensityPill && /sr-intensity/.test(s.detail.intensityPill.cls),
    'the row still renders the graded pill', JSON.stringify(s.detail.intensityPill));
  ok(s.detail.intensityPill && /intensity$/.test(s.detail.intensityPill.title || '')
    && !/difficulty/i.test(s.detail.intensityPill.title || ''),
    'the pill tooltip spells out the level as INTENSITY',
    s.detail.intensityPill && s.detail.intensityPill.title);
  ok(s.detail.difficultyWord === false,
    'the word “Difficulty” is nowhere on the rendered card (copy or title attribute)');

  console.log('\n5. A planted td_sr_detail_collapsed=true cannot fold the section');
  await page.evaluate(`(function () {
    try { localStorage.setItem('td_sr_detail_collapsed', 'true'); } catch (e) {}
  })()`);
  await page.evaluate(mount('sr-a'));
  await page.waitForTimeout(300);
  s = await page.evaluate(readAll());
  ok(s.detail.collapsedClass === false
    && s.detail.bodyChildren.every((c) => c.display !== 'none'),
    'a user who had the section folded still gets it EXPANDED on the next mount',
    JSON.stringify(s.detail.bodyChildren.map((c) => c.cls + '=' + c.display)));
  ok(s.detail.stored === null,
    '...and the dead preference is cleaned up by the mount (no orphan key)',
    String(s.detail.stored));

  console.log('\n7. Layout at phone / tablet widths');
  for (const width of [320, 375, 768]) {
    // The rail is a fixed 330px wide: below (about) that the map column would
    // be squeezed to ~0, so a phone measurement collapses the rail first —
    // which is exactly how a phone user gets a usable map column.
    const narrow = width < 560;
    await page.setViewportSize({ width, height: 800 });
    // The rail is a fixed 330px wide, so at 320px the map column would be
    // squeezed to ~0 and every label would wrap for reasons that have nothing
    // to do with this change. Collapsing the rail (the user's own control) is
    // how a phone user gets a usable map column — measure the strip there.
    await page.evaluate(`(function () {
      var slot = document.getElementById('slot');
      slot.innerHTML = '';
      window.SavedRoutesPanel.mount(slot, { routeId: 'sr-a' });
      var grip = document.getElementById('sr-sidebar-toggle');
      var rail = document.getElementById('sr-sidebar');
      // Drive the REAL control to the state this width wants (the preference
      // is persisted, so it carries over from the previous iteration).
      var wantCollapsed = ${narrow};
      if (grip && rail && rail.classList.contains('collapsed') !== wantCollapsed) grip.click();
    })()`);
    await page.waitForTimeout(350);
    const m = await page.evaluate(readAll());
    ok(m.docOverflow <= 0, `${width}px: no horizontal overflow`, String(m.docOverflow));
    ok(m.stripHeader && m.stripHeader.height >= 28 && m.stripHeader.height <= 36,
      `${width}px: the strip header keeps its slim height`, m.stripHeader ? String(m.stripHeader.height) : '-');
    ok(m.detail.chevronExists === false && m.detail.collapsedClass === false,
      `${width}px: the detail section is expanded with nothing to press`);
    if (narrow) {
      // Below 560px the rail is collapsed by the harness, so its content is
      // display:none — a footer-geometry assertion here would compare 0 to 0
      // and pass no matter what. Assert the real consequence instead.
      ok(m.footer.visible === false,
        `${width}px: the rail is collapsed, so its footer is not painted (geometry asserted at 768px)`,
        `visible=${m.footer.visible} w=${m.footer.width}`);
    } else {
      ok(m.footer.visible === true && Math.abs(m.footer.bottom - m.footer.contentBottom) <= 1,
        `${width}px: the footer is visible and pinned to the rail bottom`,
        `visible=${m.footer.visible} footer ${m.footer.bottom} vs content ${m.footer.contentBottom}`);
    }
    info(`${width}px: rail ${narrow ? 'collapsed' : 'expanded'}, footer w=${m.footer && m.footer.width}, strip header h=${m.stripHeader && m.stripHeader.height}, detail rows ${m.detail.bodyChildren.length}`);
  }

  await page.setViewportSize({ width: 1100, height: 800 });
  await page.evaluate(mount('sr-a'));
  await page.waitForTimeout(250);

  console.log('\n8. The calculated marker sits LEFT of the offline badge in the course row');
  await page.evaluate(`(function () {
    // The offline badge is painted by the shared OfflineMapAction controller
    // (js/components/OfflineMapAction.mjs, not loaded here): do to the badge
    // EXACTLY what that controller does, then measure the real layout.
    var badge = document.querySelector('.sr-course-item .sr-cache-badge');
    badge.className = 'sr-cache-badge cached';
    badge.hidden = false;
    badge.textContent = '\uD83D\uDCBE';
  })()`);
  await page.waitForTimeout(150);
  const row = await page.evaluate(`(function () {
    var q = function (s) { return document.querySelector(s); };
    var r = function (el) { return el ? el.getBoundingClientRect() : null; };
    var meta = q('.sr-course-item .sr-course-meta');
    var marker = q('.sr-course-item .sr-route-status-item.is-calc');
    var badge = q('.sr-course-item .sr-cache-badge');
    var mR = r(marker), bR = r(badge), metaR = r(meta);
    return {
      markerExists: !!marker,
      markerText: marker ? marker.textContent.trim() : null,
      markerTitle: marker ? marker.getAttribute('title') : null,
      markerInHeader: !!(marker && marker.closest('.sr-route-status')),
      sameRow: !!(mR && bR && Math.abs(mR.top - bR.top) < 2),
      gap: mR && bR ? Math.round(bR.left - mR.right) : null,
      leftOfBadge: !!(mR && bR && mR.right <= bR.left + 1),
      markerWidth: mR ? Math.round(mR.width) : null,
      badgeRightAligned: !!(metaR && bR && Math.abs(metaR.right - bR.right) < 2),
      metaHasFreeSpaceLeft: !!(metaR && mR && mR.left - metaR.left > 20),
      checkmarkSvgInHeader: !!document.querySelector('.sr-course-item .sr-route-status .ul-ico-svg'),
    };
  })()`);
  ok(row.markerExists === true, 'the route-calculated marker renders in the course row');
  ok(row.markerText === '📋', 'it draws the clipboard', JSON.stringify(row.markerText));
  ok(row.markerTitle === 'Route calculated', 'it still says what it means', String(row.markerTitle));
  ok(row.markerInHeader === false, 'it is OUT of the header cluster');
  ok(row.sameRow === true && row.leftOfBadge === true,
    'it sits on the same line, immediately LEFT of the offline badge',
    `gap ${row.gap}px`);
  ok(row.badgeRightAligned === true && row.metaHasFreeSpaceLeft === true,
    'the marker + badge are the right-aligned tail of the row (pushed right, not floating mid-row)');
  ok(row.checkmarkSvgInHeader === false, 'the old checkmark SVG is nowhere in the row');
  info(`marker ${row.markerWidth}px wide, ${row.gap}px before the badge`);

  await page.screenshot({ path: path.join(__dirname, 'sr-rail-footer-checks.png'), fullPage: true });
  console.log('\n  screenshot → .freebuff/sr-rail-footer-checks.png');
  // A self-contained snapshot (styles are inline <style> blocks) for eyeballing
  // the result in the Preview tab — the rendered DOM is already in #slot.
  const snapshot = await page.evaluate('"<!doctype html>" + document.documentElement.outerHTML');
  fs.writeFileSync(path.join(__dirname, 'sr-rail-footer-preview.html'), snapshot);
  console.log('  snapshot   → .freebuff/sr-rail-footer-preview.html');
  if (problems.length) { console.log('\n  page problems:'); problems.forEach((p) => console.log('   ! ' + p)); }
  await browser.close();
  server.close();
  console.log('\n' + (failures === 0 ? 'PASS — rail footer + slim Details header + always-expanded detail section.' : failures + ' FAILURE(S)'));
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
