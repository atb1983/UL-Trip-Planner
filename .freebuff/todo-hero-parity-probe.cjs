'use strict';
/**
 * .freebuff/todo-hero-parity-probe.cjs — TODO items 9 + 10 on the REAL build.
 *
 * item 9: "#at-hero-chips and #at-chips-hint must be the same height so the
 *          banner doesn't jump when one swaps for the other".
 * item 10: "a less complex version (same height and width) of the weather cell
 *          while the hero is idle; the full reading on hover".
 *
 * The idle state is only reachable with the pointer OUT of the hero, so the
 * mouse is parked at the bottom-right corner (a synthetic page.mouse.move is
 * what sets :hover — no JS dispatch can).
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4901;

async function launchAny() {
  const tries = [
    {},
    { channel: 'msedge' },
    { channel: 'chrome' },
    { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' },
    { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' },
  ];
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

const READ = () => {
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      h: Math.round(r.height), w: Math.round(r.width), top: Math.round(r.top),
      display: cs.display, visibility: cs.visibility, opacity: cs.opacity,
      minHeight: cs.minHeight, marginTop: cs.marginTop,
    };
  };
  const hero = document.querySelector('.at-hero');
  const row = document.querySelector('#at-hero-chips');
  const hint = document.querySelector('#at-chips-hint');
  const cell = document.querySelector('.ha-tel-cell.ha-tel-wx');
  const hilo = document.querySelector('.ha-tel-cell.ha-tel-wx .wx-hilo');
  const nowTag = document.querySelector('.ha-tel-cell.ha-tel-wx .fc-hero-now-tag');
  const temp = document.querySelector('.ha-tel-cell.ha-tel-wx .wx-temp-now');
  const ico = document.querySelector('.ha-tel-cell.ha-tel-wx .wx-ico');
  const rects = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { h: Math.round(r.height), w: Math.round(r.width), top: Math.round(r.top), bottom: Math.round(r.bottom) };
  };
  return {
    heroHover: hero ? hero.matches(':hover') : null,
    row: box(row), hint: box(hint),
    cell: box(cell), hilo: box(hilo), nowTag: box(nowTag),
    cellRect: rects(cell), tempRect: rects(temp), icoRect: rects(ico),
    // everything below the hero row 2 — a banner jump moves these
    belowTop: (() => {
      const el = document.querySelector('.at-hero') ? document.querySelector('.at-hero').nextElementSibling : null;
      return el ? Math.round(el.getBoundingClientRect().top) : null;
    })(),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });

  const seeded = await page.evaluate(() => {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    const iso = start.toISOString().slice(0, 10);
    const draft = {
      origin: 'My Location', originName: 'My Location', originLat: 38.984, originLon: -3.9298,
      destination: 'madrid', destinationName: 'madrid', destinationLat: 40.4168, destinationLon: -3.7038,
      activity: 'hike', crew: 'solo', startDate: iso, durationDays: 2, distance: 46.1,
      packWeight: 8, tripName: 'TODO Probe Trip', routeId: 'td-todo-probe',
      route: {
        name: 'TODO Probe Route',
        waypoints: [
          { name: '38.9840, -3.9298', lat: 38.984, lon: -3.9298 },
          { name: 'Penon del Moral', lat: 39.02, lon: -3.9 },
          { name: 'madrid', lat: 40.4168, lon: -3.7038 },
        ],
      },
    };
    try {
      localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
      localStorage.setItem('user_location_coords', JSON.stringify({ lat: 38.984, lon: -3.9298 }));
      localStorage.setItem('user_location_name', 'My Location (38.9840, -3.9298)');
    } catch (e) { return 'seed failed: ' + e.message; }
    return 'seeded';
  });

  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('deployed');
  });
  await page.waitForSelector('.at-hero', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  });

  // Park the pointer out of the hero (bottom-right), then hover it for real.
  const park = async () => { await page.mouse.move(1439, 880); await page.waitForTimeout(450); };
  const hoverHero = async () => { await page.hover('.at-hero .ha-top-grid', { force: true }).catch(() => {}); await page.waitForTimeout(450); };

  await park();
  const idle = await page.evaluate(READ);
  await hoverHero();
  const hovered = await page.evaluate(READ);

  const delta = {};
  for (const k of ['row', 'hint', 'cell', 'hilo', 'nowTag']) {
    const a = idle[k], b = hovered[k];
    if (!a || !b) { delta[k] = null; continue; }
    delta[k] = { h: [a.h, b.h], w: [a.w, b.w], top: [a.top, b.top], vis: [a.visibility, b.visibility], disp: [a.display, b.display] };
  }
  console.log('SEED', seeded);
  console.log('IDLE', JSON.stringify(idle, null, 1));
  console.log('HOVERED', JSON.stringify(hovered, null, 1));
  console.log('DELTA', JSON.stringify(delta, null, 1));
  console.log('BELOW-TOP', 'idle', idle.belowTop, 'hover', hovered.belowTop, '→', hovered.belowTop - idle.belowTop, 'px jump');
  console.log('ERRORS', JSON.stringify(errors.slice(0, 6)));

  await browser.close();
  harness.kill();
})().catch((e) => { console.error(e); process.exit(1); });
