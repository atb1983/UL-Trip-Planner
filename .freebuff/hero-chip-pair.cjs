'use strict';
/**
 * .freebuff/hero-chip-pair.cjs — the hero trip-chip rows as the SERVED app
 * renders them (headless Chromium against public/), so the "extra span" in the
 * activity-dist pair is judged from real markup instead of a guess.
 *
 * User report: the activity-dist pair carries a span that should not be there.
 * The pair exists on the Dashboard hero; the Active Trip hero's own comment
 * promises the same pair. This dumps BOTH rows: every chip or pair in order,
 * each child's hidden state, computed display and box, and whether a chip is
 * EMPTY yet still occupying space (the shape a stray span would take).
 *
 * Run: node .freebuff/hero-chip-pair.cjs   (exit 0 = every check passes)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4991;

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

/** An ACTIVE routed trip with a known activity + distance, so both heroes have
 *  real chip values to render (a paired pill and a flat one look identical when
 *  everything is empty). */
const SEED = () => {
  const route = {
    id: 'hero-pair-route', name: 'Ridge Loop', distance: 7.7242,
    routeFeature: { geometry: { type: 'LineString', coordinates: [
      [-3.0, 40.0], [-3.0, 40.05], [-3.0, 40.1],
    ] } },
    waypoints: [
      { name: 'Trailhead', distance: 0, lat: 40.0, lon: -3.0 },
      { name: 'Camp', distance: 6, lat: 40.1, lon: -3.0 },
    ],
  };
  window.localStorage.setItem('td_saved_routes', JSON.stringify([route]));
  window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
    name: 'Ridge Loop', origin: 'Yosemite', activity: 'hike', intensity: 'Moderate',
    durationDays: 1, distance: 7.7242, routeId: route.id, startDate: '2026-09-18T07:00',
  }));
  window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
  window.localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
  window.localStorage.setItem('plugin_map', 'true');
  window.localStorage.setItem('plugin_journal', 'true');
  window.localStorage.setItem('plugin_gearManager', 'true');
};

/** Read a chip row: each direct child in order, with pair children expanded. */
const READ_ROW = (rowId) => {
  const row = document.getElementById(rowId);
  if (!row) return { found: false };
  const describe = (el) => {
    const b = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return {
      chip: el.getAttribute('data-chip') || null,
      stat: el.getAttribute('data-stat') || null,
      cls: el.className,
      hiddenAttr: el.hasAttribute('hidden'),
      display: cs.display,
      text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
      w: Math.round(b.width), h: Math.round(b.height),
      left: Math.round(b.left), top: Math.round(b.top),
      occupies: b.width > 0 && b.height > 0,
    };
  };
  const out = [];
  Array.from(row.children).forEach((child, i) => {
    if (child.hasAttribute('data-chip-pair')) {
      out.push({
        kind: 'pair', index: i, name: child.getAttribute('data-chip-pair'),
        cls: child.className, hiddenAttr: child.hasAttribute('hidden'),
        display: getComputedStyle(child).display,
        children: Array.from(child.children).map((c) => (c.tagName === 'SPAN' ? describe(c) : {
          kind: 'comment-or-other', tag: c.tagName, text: (c.textContent || '').slice(0, 40),
        })),
      });
    } else {
      out.push(Object.assign({ kind: 'chip', index: i }, describe(child)));
    }
  });
  return {
    found: true,
    rowHidden: row.hasAttribute('hidden'),
    entries: out,
    // Every VISIBLE chip that says nothing — the shape a stray span takes.
    emptyVisible: out.filter((e) => e.kind === 'chip' && e.occupies && !e.text).length
      + out.reduce((n, e) => n + ((e.children || []).filter((c) => c.occupies && !c.text).length), 0),
    visibleChipCount: out.filter((e) => e.kind === 'chip' && e.occupies).length
      + out.reduce((n, e) => n + ((e.children || []).filter((c) => c.occupies).length), 0),
  };
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.addInitScript(() => { window.__HERO_SEED__ = true; });
  await page.addInitScript(SEED);
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!(window.globalMountDashboardView && window.globalMountActiveTripView),
    null, { timeout: 40000 });

  // ── Dashboard hero ────────────────────────────────────────────────────
  // Chips keep their OWN hidden state (hydrated from the seeded trip): forcing
  // them all visible would show empty pills and prove nothing. Set
  // REVEAL=1 to inspect the row's full composition instead.
  const REVEAL = process.env.REVEAL === '1';
  const dash = await page.evaluate((reveal) => {
    const host = document.createElement('div');
    host.id = 'hero-dash-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;z-index:99999;background:#0b1220;';
    document.body.appendChild(host);
    window.globalMountDashboardView(host, {});
    if (reveal) {
      document.querySelectorAll('#dashboard-trip-chips .trip-chip')
        .forEach((c) => c.removeAttribute('hidden'));
    }
    return document.getElementById('dashboard-trip-chips') ? 'mounted' : 'no-row';
  }, REVEAL);
  await page.waitForTimeout(600);
  const dashRow = await page.evaluate(READ_ROW, 'dashboard-trip-chips');

  // ── Active Trip hero ──────────────────────────────────────────────────
  const at = await page.evaluate((reveal) => {
    const host = document.createElement('div');
    host.id = 'hero-at-host';
    host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;z-index:99998;background:#0b1220;';
    document.body.appendChild(host);
    window.globalMountActiveTripView(host, {});
    if (typeof window.atSyncChipPairs === 'function') window.atSyncChipPairs(host);
    if (reveal) {
      document.querySelectorAll('#at-hero-chips .trip-chip').forEach((c) => c.removeAttribute('hidden'));
      document.querySelectorAll('#at-hero-chips [data-chip-pair]').forEach((p) => p.removeAttribute('hidden'));
    }
    return document.getElementById('at-hero-chips') ? 'mounted' : 'no-row';
  }, REVEAL);
  await page.waitForTimeout(900);
  await page.evaluate((reveal) => {
    if (typeof window.atSyncChipPairs === 'function') window.atSyncChipPairs(document);
    if (reveal) {
      document.querySelectorAll('#at-hero-chips .trip-chip').forEach((c) => c.removeAttribute('hidden'));
      document.querySelectorAll('#at-hero-chips [data-chip-pair]').forEach((p) => p.removeAttribute('hidden'));
    }
  }, REVEAL);
  await page.waitForTimeout(200);
  const atRow = await page.evaluate(READ_ROW, 'at-hero-chips');

  console.log('DASHBOARD mount=' + dash + '\n' + JSON.stringify(dashRow, null, 1));
  console.log('ACTIVE TRIP mount=' + at + '\n' + JSON.stringify(atRow, null, 1));

  const pairOf = (row, name) => (row.entries || []).find((e) => e.kind === 'pair' && e.name === name) || null;
  const chipOf = (row, key) => {
    for (const e of (row.entries || [])) {
      if (e.kind === 'chip' && (e.chip === key || e.stat === key)) return e;
      for (const c of (e.children || [])) {
        if (c.chip === key || c.stat === key) return c;
      }
    }
    return null;
  };

  ok('the dashboard hero builds an activity-dist pair', !!pairOf(dashRow, 'activity-dist'));
  ok('the Active Trip hero builds the SAME activity-dist pair (its own comment promises one)',
    !!pairOf(atRow, 'activity-dist'),
    atRow.found ? 'top-level entries: ' + atRow.entries.map((e) => e.kind === 'pair' ? 'pair:' + e.name : (e.chip || e.stat)).join(' · ') : 'no row');
  ok('the dashboard pair holds activity + intensity + distance',
    (pairOf(dashRow, 'activity-dist') || { children: [] }).children.filter((c) => c.kind !== 'comment-or-other').length === 3);
  ok('the Active Trip pair holds activity + intensity + distance',
    ((pairOf(atRow, 'activity-dist') || { children: [] }).children || []).filter((c) => c.kind !== 'comment-or-other').length === 3);
  // An empty chip that still occupies space would be a real blank pill (a
  // stray span). In the natural state only chips WITH values may be visible.
  ok('no hero row renders an empty chip that still occupies space',
    dashRow.emptyVisible === 0 && atRow.emptyVisible === 0,
    'dashboard=' + dashRow.emptyVisible + ' at=' + atRow.emptyVisible);
  const visiblePairs = (row) => (row.entries || []).filter((e) => e.kind === 'pair' && e.display !== 'none');
  console.log('VISIBLE dashboard pairs: ' + JSON.stringify(visiblePairs(dashRow).map((p) => p.name)));
  console.log('VISIBLE at pairs: ' + JSON.stringify(visiblePairs(atRow).map((p) => p.name)));
  console.log('VISIBLE dashboard chips: ' + JSON.stringify((dashRow.entries || [])
    .filter((e) => e.kind === 'chip' && e.display !== 'none').map((e) => (e.chip || e.stat))));
  console.log('VISIBLE at chips: ' + JSON.stringify((atRow.entries || [])
    .filter((e) => e.kind === 'chip' && e.display !== 'none').map((e) => (e.chip || e.stat))));

  // The same stop must read the same way on both heroes: a chip that is merged
  // on one hero and standalone on the other is the "extra span" a user sees.
  const dAct = chipOf(dashRow, 'activity');
  const aAct = chipOf(atRow, 'activity');
  ok('activity renders the same label on both heroes',
    !!(dAct && aAct && dAct.text && dAct.text === aAct.text),
    (dAct && dAct.text) + ' vs ' + (aAct && aAct.text));

  await page.screenshot({ path: path.join(ROOT, '.freebuff/hero-chip-pair.png'), fullPage: false });
  const failed = checks.filter((c) => !c.p);
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' hero chip checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
