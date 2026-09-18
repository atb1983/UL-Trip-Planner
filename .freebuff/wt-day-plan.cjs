'use strict';
/**
 * .freebuff/wt-day-plan.cjs — the per-day departure plan in the REAL built app
 * (headless Chromium against the served public/ bundle).
 *
 * User request: "we show the start and departure times in a trip. if we have a
 * multiday trip and the trip has STARTED, the timeline should show the
 * recommended start and camp for each day ... and it shows when the user has
 * started the trip but it doesn't mean that the user has left yet."
 *
 * So, against the served bundle: a 3-day trip gets its OWN advice per day (each
 * day's own point along the route ⇒ different sunrise, own camp sunset, own
 * stretch), and a trip that is deployed but has no check-in says so instead of
 * pretending the plan was rewritten.
 *
 * Run: node .freebuff/wt-day-plan.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4974;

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

/** Seed the trip (draft + deployment marker + route envelope) and mount the
 *  FULL timeline widget, which lays every day out at once. `moving` writes a
 *  check-in, which is the app's actual "we are on the trail" marker. */
const MOUNT = (opts) => {
  const now = new Date();
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  const draft = {
    origin: 'Trailhead', originObj: { lat: 40, lon: -3 },
    startDate: iso(new Date(day0.getFullYear(), day0.getMonth(), day0.getDate(), 7, 0)),
    durationDays: 3, activity: 'hike',
  };
  try { window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft)); } catch (_) {}
  try { window.localStorage.removeItem('td_wt_stats_visible'); } catch (_) {}
  // Started at 06:00 today; whether a check-in exists is the caller's choice.
  const deploy = new Date(day0.getFullYear(), day0.getMonth(), day0.getDate(), 6, 0).getTime();
  try { window.localStorage.setItem('mission_deployed_at', String(deploy)); } catch (_) {}
  try { window.localStorage.removeItem('td_wp_checkins'); } catch (_) {}
  if (opts.moving) {
    try {
      window.localStorage.setItem('td_wp_checkins', JSON.stringify([
        { wpId: 'wp-1', routeKey: 'wt-day-plan', timestamp: harnesstDeploy(), lat: 40.02, lon: -3 }
      ]));
    } catch (_) {}
  }
  // The route's own day-slices: three days, each ~6 km, each at its own place
  // (day 3's camp is 0.25° north of the trailhead).
  window.__tdTripEnvelope = {
    entries: [
      { dayIndex: 0, distKm: 0, lat: 40, lon: -3 },
      { dayIndex: 0, distKm: 6, lat: 40.05, lon: -3 },
      { dayIndex: 1, distKm: 12, lat: 40.1, lon: -3.1 },
      { dayIndex: 1, distKm: 18, lat: 40.15, lon: -3.1 },
      { dayIndex: 2, distKm: 24, lat: 40.2, lon: -3.2 },
      { dayIndex: 2, distKm: 30, lat: 40.25, lon: -3.2 },
    ],
  };

  const host = document.createElement('div');
  host.id = 'wt-day-plan-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:1400px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.mountWeatherTimelineFull(host, {});
  return { nowIso: pad(now.getHours()) + ':' + pad(now.getMinutes()) };
  function harnesstDeploy() { return deploy + 3600000; }
};

/** Every day section with the rows that belong to it, read off the DOM: the
 *  day separators are in document order and each day's `.wtf-event-row`s come
 *  after its own separator, so the section is the slice up to the next one. */
const READ_DAYS = () => {
  const host = document.getElementById('wt-day-plan-host');
  const kids = Array.from(host.querySelectorAll('[id^="wtf-day-sep-"], .wtf-event-row'));
  const days = [];
  let cur = null;
  for (const el of kids) {
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (/^wtf-day-sep/.test(el.id || '')) {
      cur = { id: el.id, label: text, rows: [] };
      days.push(cur);
    } else if (cur) {
      cur.rows.push({ text, time: (text.match(/^\d{2}:\d{2}/) || [])[0] || null });
    }
  }
  return { days, text: (host.textContent || '').replace(/\s+/g, ' ').trim() };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1500 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountWeatherTimelineFull === 'function', null, { timeout: 20000 });

    const seeded = await page.evaluate(MOUNT, { moving: false });
    await page.waitForTimeout(400);

    const first = await page.evaluate(READ_DAYS);
    const dayTexts = first.days.map((d) => d.label + ' :: ' + d.rows.map((r) => r.text).join(' | '));
    ok('the 3-day trip renders one day section per day', first.days.length === 3,
      first.days.length + ' sections: ' + JSON.stringify(first.days.map((d) => d.label)));

    const departs = [];
    const camps = [];
    for (const d of first.days) {
      const dep = d.rows.find((r) => /Recommended depart|Depart now/.test(r.text));
      const camp = d.rows.find((r) => /Recommended (camp|return)/.test(r.text));
      departs.push(dep ? dep.time : null);
      camps.push(camp ? camp.time : null);
    }
    ok('every day carries its own recommended start', departs.every(Boolean),
      JSON.stringify(departs));
    ok('the days do NOT all inherit one start time', new Set(departs).size === departs.length,
      JSON.stringify(departs));
    ok('every day carries its own end (camp / return)', camps.every(Boolean),
      JSON.stringify(camps));
    ok('the days end at their own camp sunset', new Set(camps).size === camps.length,
      JSON.stringify(camps));
    const lastDay = first.days[2].label;
    ok('the last day ends as a RETURN, not a camp',
      /Recommended return/.test(dayTexts[2]) && !/Recommended camp/.test(dayTexts[2]),
      lastDay);
    ok('mid-trip days end at a camp',
      /Recommended camp/.test(dayTexts[0]) && /Recommended camp/.test(dayTexts[1]));

    // Deployed ≠ departed.
    const notLeft = /not on the trail yet — the plan’s start is (\d{2}:\d{2}) and it is (\d{2}:\d{2})/.exec(first.text);
    ok('a live trip with no check-in says it has not left yet', !!notLeft,
      notLeft ? notLeft[0] : 'no such sentence in the rendered timeline');
    ok('it names the plan\u2019s start and the CURRENT clock',
      !!notLeft && notLeft[2] === seeded.nowIso && notLeft[1] !== notLeft[2],
      notLeft ? 'plan ' + notLeft[1] + ', now ' + notLeft[2] + ' (clock ' + seeded.nowIso + ')' : '');
    ok('it says where leaving NOW lands the day',
      /Leaving now (still )?ends the day at \d{2}:\d{2}/.test(first.text),
      (first.text.match(/Leaving now[^.]*\./) || [''])[0]);
    ok('the not-left sentence rides day 1 only',
      (first.text.match(/not on the trail yet/g) || []).length === 1,
      String((first.text.match(/not on the trail yet/g) || []).length));

    // A check-in is the movement marker: the sentence must go away.
    await page.evaluate(() => {
      const host = document.getElementById('wt-day-plan-host');
      host.innerHTML = '';
      document.getElementById('wt-day-plan-host').remove();
    });
    await page.evaluate(MOUNT, { moving: true });
    await page.waitForTimeout(400);
    const moving = await page.evaluate(READ_DAYS);
    ok('once a check-in exists the timeline drops the not-left sentence',
      !/not on the trail yet/.test(moving.text),
      (moving.text.match(/Trip started[^.]*\./) || ['(none)'])[0]);
    ok('and the per-day plan is still there while moving',
      moving.days.length === 3 && moving.days.every((d) => /Recommended depart|Depart now/.test(JSON.stringify(d.rows))));

    const real = errors.filter((e) => !/favicon|Failed to load resource|tile/i.test(e));
    ok('no page errors from the timeline', real.length === 0, real.slice(0, 3).join(' // '));
  } finally {
    await browser.close();
    server.kill();
  }

  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  → ' + c.d : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})();
