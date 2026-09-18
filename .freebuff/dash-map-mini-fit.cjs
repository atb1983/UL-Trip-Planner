'use strict';
/**
 * .freebuff/dash-map-mini-fit.cjs — the collapsed map widget's mini row,
 * measured in the REAL built app (public/, headless Chromium).
 *
 * User report: in the collapsed state the location icon is CUT OFF. The mini
 * card is a fixed 84px box with `overflow:hidden` (Styles.html), so header +
 * mini row must fit ~58px of content — and the row used to carry a 38px icon
 * plus 12px of padding, leaving 1px of slack. Any font-metric difference on a
 * real machine clipped the icon.
 *
 * Three real variants are measured, because a 1px margin of survival is not a
 * fix: the normal card, a NARROW grid column, and a long place name (which is
 * what the header + row have to survive on a phone-width dashboard).
 *
 * Run: node .freebuff/dash-map-mini-fit.cjs   (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4931;
const HOME = { name: 'Madrid', lat: 38.9838, lon: -3.9305 };
const LONG_HOME = {
  name: 'Camino del Cid — Refugio de Peñalba de Santiago, Montes de León',
  lat: 42.4892, lon: -6.5311,
};

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' }];
  let last = null;
  for (const a of tries) {
    try { return await chromium.launch(Object.assign({ headless: true }, a)); }
    catch (e) { last = e; }
  }
  throw last;
}

function startHarness() {
  const child = spawn(process.execPath, [path.join(ROOT, 'e2e/harness.mjs')], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { E2E_PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('harness did not start')), 20000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const READ_MINI = (slotId) => {
  const slot = document.getElementById(slotId);
  if (!slot) return { found: false };
  const card = slot.querySelector('.widget');
  if (!card) return { found: false };
  const cs = getComputedStyle(card);
  const box = card.getBoundingClientRect();
  const padTop = parseFloat(cs.paddingTop) || 0;
  const padBottom = parseFloat(cs.paddingBottom) || 0;
  // The card's PADDING box is what its own overflow:hidden clips against.
  const clipTop = padTop;
  const clipBottom = box.height - padBottom;
  const r = (sel) => {
    const el = card.querySelector(sel);
    if (!el) return null;
    const b = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return {
      top: Math.round(b.top - box.top), bottom: Math.round(b.bottom - box.top),
      h: Math.round(b.height), w: Math.round(b.width),
      left: Math.round(b.left - box.left), right: Math.round(b.right - box.left),
      display: s.display, fontSize: s.fontSize, padding: s.padding,
      visible: b.width > 0 && b.height > 0,
    };
  };
  const icon = r('.dash-map-mini-ico');
  const coords = r('.dash-map-mini-coords');
  return {
    found: true,
    width: Math.round(box.width),
    card: { h: Math.round(box.height), padding: cs.padding, overflow: cs.overflow, clipTop: Math.round(clipTop), clipBottom: Math.round(clipBottom) },
    header: r('.w-h'),
    row: r('.dash-map-mini'),
    icon, name: r('.dash-map-mini-name'), coords,
    // Slack = how much room is left between the LAST visible element and the
    // clip edge. A fix that only just survives is the bug waiting to return.
    iconSlack: icon ? Math.round(clipBottom - icon.bottom) : null,
    coordsSlack: coords ? Math.round(clipBottom - coords.bottom) : null,
  };
};

async function measure(page, opts) {
  const slotId = 'harness-mini-' + opts.tag;
  await page.evaluate((cfg) => {
    try { localStorage.setItem('td_home_location', JSON.stringify(cfg.home)); } catch (e) {}
    if (window.globalLocationStore && typeof window.globalLocationStore === 'object') {
      window.globalLocationStore.getHomeLocationFlat = function () { return cfg.home; };
    } else {
      window.globalLocationStore = { getHomeLocationFlat: function () { return cfg.home; } };
    }
    const host = document.querySelector('.dashboard-view') || document.querySelector('#shell-canvas') || document.body;
    const slot = document.createElement('div');
    slot.setAttribute('data-widget', 'map');
    slot.id = cfg.slotId;
    slot.style.width = cfg.width + 'px';
    host.appendChild(slot);
    window.mountMapWidget(slot, {});
  }, { tag: opts.tag, width: opts.width, home: opts.home, slotId });
  // Let the widget's own data pass settle BEFORE collapsing: it re-renders into
  // a fresh .widget wrapper, and the registry mirrors data-widget-state onto
  // that wrapper — the element the collapsed CSS keys on (the user's DOM shows
  // the wrapper carrying it).
  await page.waitForTimeout(700);
  // Then collapse exactly like DashboardView does on layout, and let the layout
  // land before measuring.
  await page.evaluate((id) => {
    window.WidgetRegistry.setWidgetState(document.getElementById(id), 'mini');
  }, slotId);
  await page.waitForTimeout(400);
  return page.evaluate(READ_MINI, slotId);
}

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });

  // The widget re-renders when its wiki summary resolves, and a re-render
  // replaces the .widget wrapper — the registry mirrors data-widget-state onto
  // that wrapper, so an unresolved fetch makes the collapsed layout depend on
  // timing. Fail the fetch instantly for a deterministic page (the harness has
  // no network anyway: this only removes the wait).
  await page.addInitScript(() => {
    window.fetch = function () { return Promise.reject(new Error('harness-offline')); };
  });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window.WidgetRegistry && window.mountMapWidget), null, { timeout: 40000 });

  const normal = await measure(page, { tag: 'normal', width: 360, home: HOME });
  const narrow = await measure(page, { tag: 'narrow', width: 200, home: HOME });
  const longName = await measure(page, { tag: 'long', width: 300, home: LONG_HOME });

  const checks = [];
  const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });
  const fitsWithSlack = (m, minSlack) => !!(m.found && m.icon && m.coords
    && m.icon.visible && m.coords.visible
    && m.icon.top >= m.card.clipTop && m.icon.bottom <= m.card.clipBottom
    && m.coords.bottom <= m.card.clipBottom
    && m.iconSlack >= minSlack);

  console.log('NORMAL   ' + JSON.stringify(normal));
  console.log('NARROW   ' + JSON.stringify(narrow));
  console.log('LONGNAME ' + JSON.stringify(longName));

  for (const [label, m] of [['normal 360px', normal], ['narrow 200px', narrow], ['long name 300px', longName]]) {
    ok(label + ': the card keeps its fixed 84px mini height', m.found && m.card.h === 84, m.card && m.card.h + 'px');
    ok(label + ': header + mini row stay inside the card', m.found
      && m.header && m.row && m.header.visible && m.row.visible
      && m.row.bottom <= m.card.clipBottom,
      m.row ? 'row bottom=' + m.row.bottom + ' clip=' + m.card.clipBottom : 'no row');
    ok(label + ': the location icon is NOT clipped, with slack to spare', fitsWithSlack(m, 2),
      'icon ' + (m.icon && m.icon.top) + '…' + (m.icon && m.icon.bottom)
        + ' clip=' + m.card.clipTop + '…' + m.card.clipBottom
        + ' slack=' + m.iconSlack + 'px');
    ok(label + ': the coordinates line stays inside the card', m.found && m.coords
      && m.coords.visible && m.coords.bottom <= m.card.clipBottom,
      'coords bottom=' + (m.coords && m.coords.bottom) + ' clip=' + m.card.clipBottom);
    ok(label + ': the row never overflows its card horizontally', m.found
      && m.row && m.row.left >= 0 && m.row.right <= m.width,
      m.row ? 'row ' + m.row.left + '…' + m.row.right + ' card width=' + m.width : '');
  }
  ok('long name: the name ellipsizes instead of wrapping',
    longName.found && longName.name && longName.name.h <= 22,
    longName.name ? 'name height=' + longName.name.h + 'px' : '');
  ok('the compact chip is smaller than the full card preview box',
    normal.found && normal.icon && normal.icon.h <= 30,
    normal.icon ? normal.icon.h + 'px chip' : '');

  const failed = checks.filter((c) => !c.p);
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' fit checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/dash-map-mini-fit.png'), fullPage: false });
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
