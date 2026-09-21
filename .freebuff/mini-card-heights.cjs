'use strict';
/**
 * .freebuff/mini-card-heights.cjs — the collapsed dashboard Map widget vs its
 * neighbours, measured in the REAL built app.
 *
 * User request: "mini version should have the same height as for instance the
 * hydration tracker". The collapsed card is a fixed 84px box, so the card
 * heights should already match — this measures the CARD, the preview ROW and
 * each row's own content so the difference (if any) is a number, not a guess.
 *
 * Run: node .freebuff/mini-card-heights.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4987;
let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  ok   ' + label); }
  else { failures.push(label + (detail ? ' — ' + detail : '')); console.log('  FAIL ' + label + (detail ? ' — ' + detail : '')); }
}

async function launchAny() {
  const tries = [{}, { channel: 'msedge' }, { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' }];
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

/** Mount the two widgets into a REAL, visible host and collapse both. */
const MOUNT = () => {
  const canvas = document.getElementById('shell-canvas');
  const host = document.createElement('div');
  host.id = 'mini-probe-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:360px;z-index:99998;background:#0b1220;padding:8px;box-sizing:border-box';
  host.innerHTML =
    '<div id="mini-slot-map" data-widget="DashboardMap" class="grid-span-1"></div>'
    + '<div id="mini-slot-hydration" data-widget="HydrationTracker" class="grid-span-1"></div>'
    + '<div id="mini-slot-gear-pack" data-widget="GearPack" class="grid-span-1"></div>';
  document.body.appendChild(host);
  const reg = window.WidgetRegistry;
  let res = null;
  if (reg && typeof reg.mountSlots === 'function') {
    res = reg.mountSlots(host, { locale: 'en', dashboard: true });
  }
  // The registry's plugin gate reads the plugin catalogue, which the harness
  // does not serve — so a widget whose owning plugin can't be resolved gets
  // SKIPPED. This probe is about CARD GEOMETRY, not the gate, so mount the
  // skipped widget through its own canonical mount seam instead.
  const direct = [];
  const mapSlot = document.getElementById('mini-slot-map');
  if (mapSlot && !mapSlot.querySelector('.widget') && typeof window.mountMapWidget === 'function') {
    window.mountMapWidget(mapSlot, {}); direct.push('DashboardMap');
  }
  const packSlot = document.getElementById('mini-slot-gear-pack');
  if (packSlot && !packSlot.querySelector('.widget') && typeof window.mountGearPackWidget === 'function') {
    window.mountGearPackWidget(packSlot, {}); direct.push('GearPack');
  }
  return {
    canvas: !!canvas, res: res, direct: direct,
    titles: Array.prototype.slice.call(host.querySelectorAll('.widget')).map(function (w) { return w.className; }),
  };
};

/** Measure a widget slot's collapsed card, preview row and row content. */
const MEASURE = (slotId) => {
  const slot = document.getElementById(slotId);
  if (!slot) return { slot: slotId, missing: true };
  const reg = window.WidgetRegistry;
  if (reg && typeof reg.setWidgetState === 'function') {
    try { reg.setWidgetState(slot, 'mini'); } catch (_) {}
  }
  const wrap = slot.querySelector('.widget') || slot;
  const prev = wrap.querySelector(':scope > .widget-mini-preview');
  const cs = window.getComputedStyle;
  const own = prev ? Array.prototype.slice.call(prev.children) : [];
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const c = cs(el);
    return {
      h: Math.round(r.height * 100) / 100, w: Math.round(r.width * 100) / 100,
      top: Math.round(r.top * 100) / 100, bottom: Math.round(r.bottom * 100) / 100,
      disp: c.display, padTop: c.paddingTop, padBottom: c.paddingBottom,
      marginTop: c.marginTop, minH: c.minHeight, boxSizing: c.boxSizing,
    };
  };
  // How tall is the row's CONTENT (its children, ignoring the row's own box)?
  const contentH = own.reduce((acc, el) => {
    const r = el.getBoundingClientRect();
    return Math.max(acc, r.height);
  }, 0);
  return {
    slot: slotId,
    state: wrap.getAttribute('data-widget-state'),
    card: box(wrap),
    prev: box(prev),
    prevContentH: Math.round(contentH * 100) / 100,
    prevClasses: prev ? prev.className : null,
    children: own.map((el) => ({ cls: el.className, h: Math.round(el.getBoundingClientRect().height * 100) / 100 })),
    cardOverflow: wrap.scrollHeight > wrap.clientHeight ? (wrap.scrollHeight - wrap.clientHeight) : 0,
    bodyHidden: !!(wrap.querySelector('[data-widget-state-hidden]')),
  };
};

(async () => {
  let harness = null; let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.WidgetRegistry && window.mountMapWidget), null, { timeout: 45000 });
    await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
    await page.waitForTimeout(900);
    await page.evaluate(() => document.querySelectorAll('.shared-modal-overlay[data-open="true"]').forEach((m) => m.remove()));
    const mount = await page.evaluate(MOUNT);
    console.log('  mount: ' + JSON.stringify(mount));
    await page.waitForTimeout(1800);

    const map = await page.evaluate(MEASURE, 'mini-slot-map');
    const hyd = await page.evaluate(MEASURE, 'mini-slot-hydration');
    const gp = await page.evaluate(MEASURE, 'mini-slot-gear-pack');
    console.log('\n  MAP : ' + JSON.stringify(map));
    console.log('\n  HYDR: ' + JSON.stringify(hyd));
    console.log('\n  PACK: ' + JSON.stringify(gp));

    ok('the map slot mounted a .widget card', !map.missing && !!map.card && map.card.h > 0, JSON.stringify(map));
    ok('the hydration slot mounted', !hyd.missing && !!hyd.prev, JSON.stringify(hyd));
    if (map.missing || hyd.missing) throw new Error('a slot did not mount');

    ok('both cards are in mini state',
      map.state === 'mini' && hyd.state === 'mini', JSON.stringify([map.state, hyd.state]));
    console.log('  card heights: map=' + map.card.h + ' hydration=' + hyd.card.h + ' pack=' + (gp.card && gp.card.h)
      + ' | preview rows: map=' + (map.prev && map.prev.h) + ' hydration=' + (hyd.prev && hyd.prev.h));
    ok('the collapsed map card is the SAME height as the hydration card',
      Math.abs(map.card.h - hyd.card.h) < 1,
      'map=' + map.card.h + ' hydration=' + hyd.card.h);
    ok('the collapsed map card never overflows its own box (nothing clipped)',
      map.cardOverflow === 0, String(map.cardOverflow));
    ok('the map preview row fits INSIDE the card',
      !!(map.prev && map.prev.bottom <= map.card.bottom + 0.5),
      JSON.stringify([map.prev && map.prev.bottom, map.card.bottom]));

    // ── The widget's OWN async re-render, after the card was collapsed ───
    // MapWidget re-renders by replacing the slot's innerHTML (populatedTemplate),
    // so the fresh .widget wrapper carries none of the registry's state. The
    // strict order is the real one: collapse the card, THEN let the widget's own
    // work re-render it — nothing re-applies the state in between.
    const sealed = await page.evaluate(() => {
      const slot = document.getElementById('mini-slot-map');
      const reg = window.WidgetRegistry;
      if (reg && typeof reg.setWidgetState === 'function') reg.setWidgetState(slot, 'expanded');
      if (reg && typeof reg.setWidgetState === 'function') reg.setWidgetState(slot, 'mini');
      const w = slot.querySelector('.widget');
      return { attr: w ? w.getAttribute('data-widget-state') : null };
    });
    // The widget's own refresh/render is what we are testing — nothing here
    // re-applies the state afterwards.
    await page.evaluate(() => {
      const slot = document.getElementById('mini-slot-map');
      if (typeof window.refreshMapWidget === 'function') window.refreshMapWidget(slot, {});
    });
    await page.waitForTimeout(3000);
    const post = await page.evaluate((id) => {
      const slot = document.getElementById(id);
      const w = slot.querySelector('.widget');
      const r = w ? w.getBoundingClientRect() : { height: 0 };
      const root = slot.querySelector('.dash-map-root');
      const prev = w ? w.querySelector(':scope > .widget-mini-preview') : null;
      return {
        attr: w ? w.getAttribute('data-widget-state') : null,
        hiddenFlags: slot.querySelectorAll('[data-widget-state-hidden]').length,
        cardH: Math.round(r.height * 100) / 100,
        rootH: root ? Math.round(root.getBoundingClientRect().height) : null,
        rootDisplay: root ? window.getComputedStyle(root).display : null,
        prevDisplay: prev ? window.getComputedStyle(prev).display : null,
      };
    }, 'mini-slot-map');
    console.log('\n  MAP sealed=' + JSON.stringify(sealed) + ' then re-rendered: ' + JSON.stringify(post));
    ok('the widget\u2019s own re-render does not drop the wrapper\u2019s mini state',
      post.attr === 'mini', JSON.stringify(post));
    ok('the collapsed map card keeps the uniform height after the re-render',
      Math.abs(post.cardH - hyd.card.h) < 1, 'map=' + post.cardH + ' hydration=' + hyd.card.h);
    ok('the re-rendered collapsed card still hides its body',
      post.hiddenFlags > 0 && post.rootDisplay === 'none' && post.rootH === 0, JSON.stringify(post));
    ok('no page errors', errors.length === 0, errors.join(' | '));
    await page.screenshot({ path: path.join(ROOT, '.freebuff', 'mini-card-heights.png') });
  } catch (e) {
    failures.push('probe crashed — ' + (e && e.stack || e));
    console.log('  FAIL probe crashed — ' + (e && e.stack || e));
  } finally {
    try { if (browser) await browser.close(); } catch (_) {}
    try { if (harness) harness.kill(); } catch (_) {}
  }
  console.log('\n  ' + passed + ' passed, ' + failures.length + ' failed');
  if (failures.length) { failures.forEach((f) => console.log('   - ' + f)); process.exit(1); }
})();
