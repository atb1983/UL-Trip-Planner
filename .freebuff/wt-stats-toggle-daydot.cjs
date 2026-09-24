'use strict';
/**
 * .freebuff/wt-stats-toggle-daydot.cjs — the Weather Timeline card's two
 * header/day-tab requests, measured in the REAL built app (headless Chromium
 * against the served public/ bundle).
 *
 * User request (1): the 📊 `.wt-stats-toggle` header switch — "make this a bit
 * less height or smaller".
 * User request (2): the mini day tab `.wt-mn-tab[data-wt-day]` — "remove the
 * day-dot".
 *
 * What this measures:
 *   - the toggle really renders 24×24 (not the 30px base circle): the size
 *     rule carries the base compound because `.widget .widget-action-btn` is
 *     0-2-0 and the bare `.wt-stats-toggle` (0-1-0) that shipped could never
 *     win — a size that was declared but never painted;
 *   - its ::before still lays a 44×44 hit area over the smaller circle (the
 *     base rule's documented touch target);
 *   - the day tabs carry their LABEL only, and the shared
 *     `.wt-mn-tab .day-dot` rule is gone from the served CSS (the full
 *     widget's own `.wtf-day-tab .day-dot` is deliberately untouched).
 *
 * Run: node .freebuff/wt-stats-toggle-daydot.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4993;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (require('fs').existsSync(CACHED)) tries.push({ executablePath: CACHED });
  tries.push({}, { channel: 'msedge' }, { channel: 'chrome' });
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

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/** Two non-quick days, so the mini body renders its day-tab row. */
const MOUNT = async () => {
  if (typeof window.mountWeatherTimelineWidget !== 'function') {
    await import('/js/widgets/WeatherTimelineWidget.mjs');
  }
  const day = (label, depart, camp, cold, hot) => ({
    date: label, dawn: '05:42', dusk: '21:00',
    departTime: depart, campTime: camp,
    coldest: { temp: cold, time: '05:30', label: 'Dawn' },
    hottest: { temp: hot, time: '14:00', label: 'Peak' },
    hours: Array.from({ length: 24 }, function (_, i) {
      return { h: (i < 10 ? '0' : '') + i, t: 6 + i, r: (i % 4) * 12, g: 5 + (i % 4) };
    }),
  });
  const host = document.createElement('div');
  host.id = 'wt-harness';
  host.style.cssText = 'position:fixed;left:0;top:0;width:440px;z-index:99999;background:#0b1220;padding:12px;';
  host.innerHTML = '<div class="widget" style="background:#162033"><div id="wt-slot"></div></div>';
  document.body.appendChild(host);
  window.mountWeatherTimelineWidget(document.getElementById('wt-slot'), {
    multiDayData: { 1: day('Day 1 · Fri, Aug 21', '06:00', '18:30', '-1.8°C', '21.4°C'),
      2: day('Day 2 · Sat, Aug 22', '07:30', '19:15', '+2.1°C', '26.0°C') },
  });
  return document.getElementById('wt-slot').innerHTML.length;
};

const MINI_READ = () => {
  // The fixed 30px header band is a COLLAPSED-card rule, so measure it where it
  // applies: put the card in mini state and read the band next to the smaller
  // control (attribute set + getBoundingClientRect forces layout synchronously).
  const wrap = document.querySelector('#wt-harness .widget');
  if (!wrap) return null;
  wrap.setAttribute('data-widget-state', 'mini');
  const band = wrap.querySelector('.w-h');
  const btn = wrap.querySelector('.wt-stats-toggle');
  const out = {
    bandH: band ? Math.round(band.getBoundingClientRect().height) : null,
    cardH: Math.round(wrap.getBoundingClientRect().height),
    btnH: btn ? Math.round(btn.getBoundingClientRect().height) : null,
  };
  wrap.removeAttribute('data-widget-state');
  return out;
};

const READ = () => {
  const slot = document.getElementById('wt-slot');
  if (!slot) return { found: false };
  const btn = slot.querySelector('.wt-stats-toggle');
  const band = slot.querySelector('.w-h');
  const cs = btn ? getComputedStyle(btn) : null;
  const pre = btn ? getComputedStyle(btn, '::before') : null;
  const r = btn ? btn.getBoundingClientRect() : null;
  const tabs = Array.prototype.slice.call(slot.querySelectorAll('.wt-mn-tab')).map((b) => ({
    txt: String(b.textContent || '').replace(/\s+/g, ' ').trim(),
    dots: b.querySelectorAll('.day-dot').length,
  }));
  // Every `.day-dot` rule the served CSS still declares — the shared
  // `.wt-mn-tab .day-dot` must be gone, the full widget's own may stay.
  const dotRules = [];
  for (const sheet of Array.prototype.slice.call(document.styleSheets)) {
    let rules = null;
    try { rules = sheet.cssRules; } catch (_) { continue; }
    for (const rule of Array.prototype.slice.call(rules || [])) {
      const sel = rule && rule.selectorText;
      if (sel && sel.indexOf('.day-dot') !== -1) dotRules.push(sel);
    }
  }
  return {
    found: !!btn,
    matchesBase: btn ? btn.matches('.widget .widget-action-btn') : false,
    w: cs ? cs.width : null,
    h: cs ? cs.height : null,
    font: cs ? cs.fontSize : null,
    rectW: r ? Math.round(r.width) : null,
    rectH: r ? Math.round(r.height) : null,
    bandH: band ? Math.round(band.getBoundingClientRect().height) : null,
    _band: band,
    hitW: pre ? pre.width : null,
    hitH: pre ? pre.height : null,
    tabs: tabs,
    dotRules: dotRules,
    slotDots: slot.querySelectorAll('.day-dot').length,
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.WeatherDemoState !== 'undefined'
      || typeof window.mountWeatherTimelineWidget === 'function', null, { timeout: 25000 });
    const mounted = await page.evaluate(MOUNT);
    await page.waitForTimeout(500);
    // The harness boots without a session; its server-error overlay would sit
    // above the harness host (same dismissal the sibling probes do).
    await page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });

    ok('the widget mounts into a real .widget card', mounted > 0, 'html length ' + mounted);

    const v = await page.evaluate(READ);
    ok('the stats toggle renders', !!(v && v.found));
    if (v && v.found) {
      ok('the toggle is inside the canonical header button family',
        v.matchesBase, 'matches .widget .widget-action-btn: ' + v.matchesBase);
      ok('it draws a 24px circle, not the base 30px one',
        v.w === '24px' && v.h === '24px' && v.rectW === 24 && v.rectH === 24,
        'computed ' + v.w + '×' + v.h + ', rect ' + v.rectW + '×' + v.rectH);
      ok('and the glyph is drawn smaller than the base 15px chrome',
        v.font === '11px', 'font-size ' + v.font);
      ok('its ::before keeps a 44x44 hit area over the 24px circle',
        v.hitW === '44px' && v.hitH === '44px',
        'hit ' + v.hitW + '×' + v.hitH);
      const mini = await page.evaluate(MINI_READ);
      ok('the collapsed card keeps its fixed 30px header band around the smaller control',
        !!mini && mini.bandH === 30 && mini.cardH === 84 && mini.btnH === 24,
        mini ? ('band ' + mini.bandH + 'px, card ' + mini.cardH + 'px, toggle ' + mini.btnH + 'px') : 'no card');
      ok('the mini day tabs still render, labelled D1 / D2',
        v.tabs.length === 2 && /^D1/.test(v.tabs[0].txt) && /^D2/.test(v.tabs[1].txt),
        JSON.stringify(v.tabs.map((t) => t.txt)));
      ok('the day tabs carry NO dot (user request)',
        v.slotDots === 0 && v.tabs.every((t) => t.dots === 0),
        'dots in the mini body: ' + v.slotDots);
      ok('the shared .wt-mn-tab .day-dot rule is gone from the served CSS',
        v.dotRules.indexOf('.wt-mn-tab .day-dot') === -1,
        'remaining .day-dot selectors: ' + JSON.stringify(v.dotRules));

      await page.screenshot({ path: path.join(__dirname, 'wt-stats-toggle-daydot.png'),
        clip: await page.evaluate(() => {
          const el = document.getElementById('wt-slot');
          const r = el.getBoundingClientRect();
          return { x: Math.max(0, Math.floor(r.x) - 6), y: Math.max(0, Math.floor(r.y) - 6),
            width: Math.ceil(r.width) + 12, height: Math.ceil(r.height) + 12 };
        }) });
    }

    ok('no page errors', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close();
    try { server.kill(); } catch (_) {}
  }

  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log((c.p ? 'PASS  ' : 'FAIL  ') + c.n + (c.d ? '  — ' + c.d : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('probe failed:', e && e.message); process.exit(1); });
