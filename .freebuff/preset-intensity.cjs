'use strict';
/**
 * .freebuff/preset-intensity.cjs — the quick-preset effort grade, end to end in
 * the SERVED app (headless Chromium against public/).
 *
 * User report: the activity · intensity · distance pill carries a span that
 * "shouldn't be there" — an EMPTY ⚡ chip. Root cause: the suggested-preset
 * fill (presets.mjs) sets activity/duration/distance/crew but never the
 * intensity, so a preset-built trip deployed `intensity: ''`; the Active Trip
 * and Dashboard heroes hydrate their ⚡ badge from `draft.intensity` RAW and
 * left it a permanently blank chip, while the picker, the Conditions summary
 * and the AT heat/cold + hydration ladders all grade the trip from its
 * activity.
 *
 * Part 1 (page A) — the REPORTED state: a draft with intensity '' leaves the
 *                   hero badge hidden (the blank span).
 * Part 2 (page B) — the REAL flow: click a suggested quick preset in the
 *                   mounted designer, deploy, and read both the stored draft
 *                   and the hero badge the deployed trip produces.
 *
 * Run: node .freebuff/preset-intensity.cjs   (exit 0 = every check passes)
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

/** An active routed hike, with the draft's intensity as the only variable. */
const seedTrip = (intensity) => {
  window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    tripName: 'Peak Challenge', origin: 'Yosemite', activity: 'hike',
    intensity: intensity,
    durationDays: 1, crew: 'solo', distance: 7.7242,
    startDate: new Date(Date.now() + 86400000).toISOString(),
  }));
  window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
  window.localStorage.setItem('mission_deployed_at', String(Date.now() - 3600 * 1000));
};

/** Mount whatever view the caller names and hand back its hero chip row. */
const MOUNT_AT = () => {
  const host = document.createElement('div');
  host.id = 'preset-intensity-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.globalMountActiveTripView(host, {});
  return 'mounted';
};

const READ_INTENSITY_CHIP = () => {
  const row = document.getElementById('at-hero-chips');
  if (!row) return { found: false };
  const chip = row.querySelector('.ha-stat[data-stat="intensity"]');
  if (!chip) return { found: true, chip: false };
  const b = chip.getBoundingClientRect();
  const bound = chip.querySelector('[data-bind="at-hero-intensity"]');
  return {
    found: true,
    chip: true,
    hidden: chip.hasAttribute('hidden'),
    display: getComputedStyle(chip).display,
    // The VALUE alone — the chip's textContent also carries the ⚡ glyph.
    label: bound ? (bound.textContent || '').trim() : null,
    text: (chip.textContent || '').replace(/\s+/g, ' ').trim(),
    occupies: b.width > 0 && b.height > 0,
  };
};

/** The designer's own state + the suggested chip the preset click targets. */
const CLICK_SUGGESTION = (id) => {
  const container = document.getElementById('td-suggested-presets');
  if (!container) return { clicked: false, reason: 'no suggested row' };
  const chip = Array.from(container.querySelectorAll('[data-suggested]'))
    .find((c) => c.getAttribute('data-suggested') === id);
  if (!chip) return { clicked: false, reason: 'no chip ' + id };
  chip.click();
  const st = window.__tripDesignerState;
  return {
    clicked: true,
    activity: st && st.activity,
    intensity: st && st.intensity,
    durationDays: st && st.durationDays,
  };
};

const MOUNT_DESIGNER = () => {
  const host = document.createElement('div');
  host.id = 'preset-intensity-td';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.globalMountTripDesignerView(host, {});
  return 'mounted';
};

/** Deploy the filled trip through the real CREATE TRIP control. */
const DEPLOY = () => {
  const st = window.__tripDesignerState;
  if (st && !st.origin) st.origin = 'Yosemite';   // the gate's required origin
  const btn = document.getElementById('td-btn-deploy-sticky');
  if (!btn) return { clicked: false, reason: 'no deploy button' };
  btn.click();
  return { clicked: true };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });

  // ── Part 1: the REPORTED state — a blank stored grade ──────────────────
  const pageA = await ctx.newPage();
  await pageA.addInitScript(seedTrip, '');
  await pageA.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await pageA.waitForFunction(() => !!window.globalMountActiveTripView, null, { timeout: 40000 });
  await pageA.evaluate(MOUNT_AT);
  await pageA.waitForTimeout(1200);
  const blank = await pageA.evaluate(READ_INTENSITY_CHIP);
  console.log('page A (draft intensity "") → ' + JSON.stringify(blank));
  ok('a blank stored grade leaves the hero ⚡ badge hidden — the empty span the user saw',
    blank.found && blank.chip && (blank.hidden || blank.display === 'none') && !blank.occupies,
    JSON.stringify(blank));

  // ── Part 2: the REAL quick-preset flow ────────────────────────────────
  const pageB = await ctx.newPage();
  await pageB.addInitScript(() => { window.localStorage.clear(); });
  await pageB.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await pageB.waitForFunction(() => !!(window.globalMountTripDesignerView && window.globalMountActiveTripView),
    null, { timeout: 40000 });
  await pageB.evaluate(MOUNT_DESIGNER);
  await pageB.waitForTimeout(800);

  const hike = await pageB.evaluate(CLICK_SUGGESTION, 'challenge');
  console.log('page B suggested "challenge" → ' + JSON.stringify(hike));
  ok('the suggested quick preset is clickable in the served designer', hike.clicked, JSON.stringify(hike));
  ok('a hike preset stores the canonical grade "mod" (was undefined → "")',
    hike.intensity === 'mod', JSON.stringify(hike.intensity));
  ok('the preset still fills its own values (activity + duration untouched by the fix)',
    hike.activity === 'hike' && hike.durationDays === 1,
    hike.activity + ' / ' + hike.durationDays);

  await pageB.evaluate(DEPLOY);
  await pageB.waitForTimeout(1500);
  const stored = await pageB.evaluate(() => {
    const raw = window.localStorage.getItem('td_shell_designer_draft');
    const d = raw ? JSON.parse(raw) : null;
    return d ? { activity: d.activity, intensity: d.intensity } : null;
  });
  console.log('deployed draft → ' + JSON.stringify(stored));
  ok('CREATE TRIP hands the grade to the Active Trip instead of an empty string',
    !!stored && stored.intensity === 'mod', JSON.stringify(stored));

  await pageB.evaluate(MOUNT_AT);
  await pageB.waitForTimeout(1500);
  const filled = await pageB.evaluate(READ_INTENSITY_CHIP);
  console.log('page B hero ⚡ chip → ' + JSON.stringify(filled));
  ok('the deployed hero ⚡ badge renders the grade (no blank span in the pill)',
    filled.found && filled.chip && !filled.hidden && filled.occupies
    && String(filled.label || '').toLowerCase() === 'mod',
    JSON.stringify(filled));

  // The pill's whole point: activity · intensity · distance, all three real.
  const pill = await pageB.evaluate(() => {
    const row = document.getElementById('at-hero-chips');
    const read = (sel) => {
      const el = row && row.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { text: (el.textContent || '').replace(/\s+/g, ' ').trim(), visible: !el.hasAttribute('hidden') && b.width > 0 };
    };
    return {
      activity: read('[data-chip="activity"]'),
      distance: read('.ha-stat[data-stat="distance"]'),
      env: read('.ha-stat[data-stat="envelope"]'),
    };
  });
  console.log('page B pill siblings → ' + JSON.stringify(pill));
  ok('the activity + distance chips beside it stay as they were (fix is additive)',
    !!(pill.activity && pill.activity.visible && pill.distance && pill.distance.visible),
    JSON.stringify(pill));

  await pageB.screenshot({ path: path.join(ROOT, '.freebuff/preset-intensity.png'), fullPage: false });
  const failed = checks.filter((c) => !c.p);
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' preset-intensity checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
