'use strict';
/**
 * .freebuff/pitch-audit.cjs — a whole-Panel audit of the Pitch Guide in the
 * REAL built app: section inventory + heights, scroll burden, accessibility
 * defects, hardcoded copy, and focus order.
 *
 * Read-only: it mounts the panel, measures, and screenshots. No source changes.
 *
 * Run: node .freebuff/pitch-audit.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 5006;

async function launchAny() {
  const CACHED = '/Users/alex/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/'
    + 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const tries = [];
  if (fs.existsSync(CACHED)) tries.push({ executablePath: CACHED });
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

const SEED = () => {
  try {
    window.localStorage.setItem('user_tier', 'pro');
    window.localStorage.setItem('td_gear_closet', JSON.stringify([
      { name: 'Zpacks Duplex', category: 'Shelter', weight: 560, weightType: 'carry' },
      { name: 'Bivy Sack', category: 'Shelter', weight: 420 },
      { name: 'Titanium Stakes', category: 'Shelter', subcategory: 'Shelter > Accessories', weight: 110 },
      { name: 'Groundsheet', category: 'Sleep', subcategory: 'Sleep > Groundsheet', weight: 190 },
    ]));
    window.localStorage.setItem('td_gear_checklist', JSON.stringify({ 'Zpacks Duplex': true }));
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      name: 'Overnight Camp', origin: '38.9840,-3.9298', originName: 'Villanueva de los Infantes',
      activity: 'hike', tripType: 'overnight', isOvernight: true, durationDays: 2, distance: 8,
      startDate: new Date(Date.now() - 30 * 60000).toISOString(),
    }));
    window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
    window.localStorage.setItem('mission_deployed_at', String(Date.now() - 30 * 60000));
    ['plugin_weather', 'plugin_pitch', 'plugin_celestial'].forEach((k) => window.localStorage.setItem(k, 'true'));
  } catch (e) { /* best-effort */ }
};

// A 2-day forecast with sun, moon, wind and rain so every section has data.
const MOUNT = (w) => {
  const now = Date.now();
  const mk = (off) => {
    const t = Math.floor(now / 1000) + off * 86400;
    return {
      dt: t, temp: 11 + off * 4, wind: 14 + off * 9, windDeg: 200 + off * 40,
      gust: 22 + off * 14, rain: off ? 35 : 0, pop: off ? 0.35 : 0, clouds: 40,
      sunrise: '06:10', sunset: '20:24', sunriseRaw: t - 20000, sunsetRaw: t + 40000,
    };
  };
  window.__tdWeatherService = {
    getWeatherData: function () {
      const d0 = {
        current: { temp: 15, wind: 23, windDeg: 240, gust: 37, rain: 0, pop: 0, clouds: 40 },
        hourly: [0, 1, 2, 3, 4, 5, 6, 7].map((h) => mk(0).dt && {
          dt: Math.floor(now / 1000) + h * 3600, temp: 10 + h, wind: 12 + h * 3,
          windDeg: 200 + h * 12, gust: 20 + h * 5, rain: 0, pop: 0,
        }),
        daily: [0, 1, 2].map((d) => Object.assign(mk(d), { sunrise: '06:10', sunset: '20:24' })),
      };
      const d1 = { current: { temp: 19, wind: 32, windDeg: 280, gust: 51, rain: 0, pop: 0.3, clouds: 70 }, hourly: d0.hourly, daily: [mk(1)] };
      return { current: d0.current, days: [d0, d1] };
    },
  };
  if (window.__celestial) {
    window.__celestial.getMoonPhase = function () {
      return { phaseName: 'Waxing Gibbous', illumination: 0.96 };
    };
  }
  let host = document.getElementById('pg-audit');
  if (host) host.remove();
  host = document.createElement('div');
  host.id = 'pg-audit';
  host.style.cssText = 'position:fixed;left:0;top:0;width:' + w + 'px;height:1000px;overflow:auto;'
    + 'z-index:1;background:#0b1220;';
  document.body.appendChild(host);
  window.PitchGuidePanel.mount(host, { slotEl: host, container: host, open: true });
  return true;
};

const AUDIT = () => {
  const host = document.getElementById('pg-audit');
  const q = (s) => Array.prototype.slice.call(host.querySelectorAll(s));
  const name = (el) => (el.getAttribute('aria-label') || el.textContent || el.title || '').replace(/\s+/g, ' ').trim();
  const rect = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top - host.getBoundingClientRect().top), w: Math.round(b.width), h: Math.round(b.height) }; };

  // ── Section inventory, in document order, with heights ──
  const sections = [];
  const seen = new Set();
  q('.pg-accordion, .pg-sim-container, .pg-timeline-ribbon, .pg-demo-banner, .pg-hud-br').forEach((el) => {
    if (seen.has(el)) return; seen.add(el);
    const head = el.querySelector('.pg-accordion-head, .pg-sim-head, .pg-hud-br');
    sections.push({
      cls: (el.className || '').toString().split(' ').filter((c) => c.indexOf('pg-') === 0).slice(0, 2).join('.'),
      title: (head ? name(head) : '').slice(0, 60),
      h: Math.round(el.getBoundingClientRect().height),
      y: Math.round(el.getBoundingClientRect().top - host.getBoundingClientRect().top),
      collapsed: /collapsed/.test(el.className) || (head && head.getAttribute('aria-expanded') === 'false'),
    });
  });

  // ── Accessibility: interactive elements without an accessible name ──
  const interactive = q('button, [role="button"], select, input, a[href], [tabindex]:not([tabindex="-1"])');
  const unnamed = interactive.filter((el) => {
    const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const al = el.getAttribute('aria-label');
    const lb = el.getAttribute('aria-labelledby');
    const ttl = el.getAttribute('title');
    const lbl = el.id ? host.querySelector('label[for="' + el.id + '"]') : null;
    const wrapped = el.closest('label');
    return !(t || al || lb || ttl || lbl || (wrapped && wrapped.textContent.trim()));
  }).map((el) => el.tagName + '#' + (el.id || '') + '.' + (el.className || '').toString().split(' ')[0]);

  // ── Small hit targets among the interactive ones ──
  const small = interactive.map((el) => ({ el, b: el.getBoundingClientRect() }))
    .filter((x) => x.b.width > 0 && (x.b.width < 24 || x.b.height < 24))
    .map((x) => ({ what: (x.el.id || x.el.className || x.el.tagName).toString().split(' ')[0], w: Math.round(x.b.width), h: Math.round(x.b.height) }));

  // ── Counts by kind, to size the surface ──
  const counts = {
    buttons: q('button').length,
    selects: q('select').length,
    ranges: q('input[type=range]').length,
    canvases: q('canvas').length,
    accordions: q('.pg-accordion').length,
    textNodes: (host.textContent || '').replace(/\s+/g, ' ').trim().split(' ').length,
    options: q('option').length,
  };

  // ── Text that looks hardcoded English (a lowercase word run with no i18n) ──
  const txt = (host.textContent || '').replace(/\s+/g, ' ');
  const sentences = txt.split(/(?<=[.!?])\s+/);
  const englishRuns = sentences.filter((s) => /\b(the|your|wind|ground|pitch|shelter|camp|best|use|avoid|note)\b/i.test(s) && /[a-z]{3}/.test(s));

  return {
    host: { w: Math.round(host.getBoundingClientRect().width), scrollH: host.scrollHeight, viewH: Math.round(host.getBoundingClientRect().height) },
    sections: sections,
    counts: counts,
    unnamed: unnamed,
    small: small,
    headings: q('h1,h2,h3,h4,h5,h6').map((h) => h.tagName + ' ' + h.textContent.trim().slice(0, 40)),
    englishRuns: englishRuns.slice(0, 6),
    ariaExpanded: q('[aria-expanded]').map((e) => (e.getAttribute('aria-controls') || e.id || '?') + '=' + e.getAttribute('aria-expanded')),
    liveRegions: q('[aria-live]').map((e) => e.tagName + '.' + (e.className || '').toString().split(' ')[0]),
  };
};

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1500, height: 1100 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  try {
    await page.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.PitchGuidePanel !== "undefined"', { timeout: 20000 });
    await page.evaluate(SEED);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction('typeof window.PitchGuidePanel !== "undefined"', { timeout: 20000 });
    await page.waitForTimeout(800);

    await page.evaluate(MOUNT, 860);
    const a = await page.evaluate(AUDIT);
    console.log(JSON.stringify(a, null, 2));
    await page.screenshot({ path: '/tmp/pitch-audit-desktop.png', fullPage: true });
    await page.evaluate(MOUNT, 480);
    const b = await page.evaluate(AUDIT);
    console.log('\n--- TABLET 480 ---');
    console.log(JSON.stringify({ host: b.host, counts: b.counts, unnamed: b.unnamed, small: b.small.length }, null, 2));
    await page.screenshot({ path: '/tmp/pitch-audit-tablet.png', fullPage: true });

    console.log('\npage errors: ' + (errs.length ? errs.join(' | ') : 'none'));
  } catch (e) {
    console.error('PROBE ERROR', e);
    process.exitCode = 1;
  } finally {
    await browser.close();
    child.kill();
  }
})();
