'use strict';
/**
 * .freebuff/at-hero-day-chip.cjs — the Active Trip hero's Day badge, as the
 * SERVED app paints it, for three trip lengths.
 *
 * User report: `<span class="trip-chip ha-stat" data-stat="day">… data-bind=
 * "at-hero-day">Day 1/1</span>` — "in this case we don't need to show this. as
 * it is only 1 day's trip so the 1/1 is not useful". A sub-day loop has no day
 * concept at all, so it must stay hidden too; only a trip that spans MORE than
 * one day earns the chip.
 *
 * Run: node .freebuff/at-hero-day-chip.cjs   (exit 0 = every check passes)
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
    const t = setTimeout(() => reject(new Error('harness did not start')), 25000);
    child.stdout.on('data', (d) => {
      if (String(d).indexOf('serving public/') !== -1) { clearTimeout(t); resolve(child); }
    });
  });
}

const checks = [];
function ok(label, pass, detail) {
  checks.push({ label, pass: !!pass });
  console.log((pass ? '  ok   ' : '  FAIL ') + label + (pass || detail === undefined ? '' : '  → ' + detail));
}

/** A deployed trip of the given length (fractional d = a sub-day loop). */
const SEED = (days) => {
  window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    name: 'Day Chip Trip', origin: 'Madrid', activity: 'hike', intensity: 'Moderate',
    durationDays: days, distance: 30, startDate: '2026-09-18T07:00',
  }));
  window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
  window.localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
  window.localStorage.setItem('plugin_map', 'true');
};

/** Mount the real AT view (it renders into #shell-canvas) — the same seam
 *  .freebuff/ep-at-canvas.cjs drives — and read the hero's day badge. */
const MOUNT = `(function () {
  var prev = document.getElementById('at-day-host');
  if (prev) prev.remove();
  var host = document.createElement('div');
  host.id = 'at-day-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:900px;z-index:99999;background:#0b1220;overflow:auto';
  document.body.appendChild(host);
  try { window.globalMountActiveTripView(host, {}); } catch (e) { return { error: String(e && e.message) }; }
  return { mounted: true };
}())`;

const READ = `(function () {
  var chip = document.querySelector('.ha-stat[data-stat="day"]');
  if (!chip) return {
    error: 'no day chip in the served hero',
    diag: {
      stats: Array.prototype.slice.call(document.querySelectorAll('.ha-stat[data-stat]')).map(function (e) { return e.getAttribute('data-stat'); }),
      chipRows: document.querySelectorAll('#at-hero-chips').length,
    },
  };
  var bind = chip.querySelector('[data-bind="at-hero-day"]');
  return {
    exact: !chip.hidden && chip.offsetParent !== null,
    hiddenAttr: chip.hasAttribute('hidden'),
    display: getComputedStyle(chip).display,
    text: bind ? String(bind.textContent).trim() : null,
    aria: chip.getAttribute('aria-label'),
    inChipRow: !!chip.closest('#at-hero-chips'),
  };
}())`;

(async () => {
  let harness = null; let browser = null;
  try {
    harness = await startHarness();
    browser = await launchAny();
    const results = {};
    // ONE page per case: the hero's chips row is built (and hydrated) at mount,
    // so re-seeding a page that already mounted the view measures the FIRST
    // mount's draft, not the new one.
    for (const days of [1, 3, 0.4]) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e && e.message)));
      await page.addInitScript(SEED, days);
      await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction('typeof window.globalMountActiveTripView === "function"', null, { timeout: 45000 });
      await page.evaluate(() => {
        try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
        document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      });
      const mounted = await page.evaluate(MOUNT);
      const read = Object.assign({}, mounted, await page.evaluate(READ));
      results[days] = read;
      console.log('  days=' + days + ' → ' + JSON.stringify(read));
      if (errors.length) results[days].errors = errors.slice(0, 2);
      await page.close();
    }

    ok('a ONE-DAY trip shows no Day chip at all ("Day 1/1" says nothing)',
      results[1] && results[1].hiddenAttr === true && results[1].text === '',
      JSON.stringify(results[1]));
    ok('a sub-day loop shows no Day chip either (there is no day to be on)',
      results[0.4] && results[0.4].hiddenAttr === true && results[0.4].text === '',
      JSON.stringify(results[0.4]));
    ok('a multi-day trip keeps the chip, reading day/total',
      results[3] && results[3].hiddenAttr === false && results[3].text === 'Day 1/3',
      JSON.stringify(results[3]));
    ok('no page errors during the run',
      Object.values(results).every((r) => !r.errors), JSON.stringify(results));

    const failed = checks.filter((c) => !c.pass).length;
    console.log('\n  ' + checks.length + ' checks, ' + failed + ' failed\n');
    process.exitCode = failed ? 1 : 0;
  } catch (e) {
    console.log('  FAIL probe crashed — ' + (e && e.stack ? e.stack : e));
    process.exitCode = 1;
  } finally {
    if (browser) { try { await browser.close(); } catch (_) {} }
    if (harness) { try { harness.kill(); } catch (_) {} }
  }
})();
