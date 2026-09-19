'use strict';
/**
 * .freebuff/wt-actual-vs-planned.cjs — a PAST trip day's actual vs planned times
 * in the SERVED weather timeline (headless Chromium against public/).
 *
 * User request: "Show each past trip day's actual vs planned times in the
 * weather timeline, using the check-ins as the record of what happened."
 *
 * Page A — a 3-day trip that started two days ago WITH check-ins on its first
 *          day: the day's stats cells and event rows must state the RECORD
 *          (when the user was actually on the trail, and how far off the plan
 *          that was) with the planned clock in the tooltip.
 * Page B — the same trip with no check-ins: the plain plan, unchanged.
 *
 * Run: node .freebuff/wt-actual-vs-planned.cjs   (exit 0 = every check passes)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4994;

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

/** The FULL timeline renders its own rows from the same `buildEvents` output
 *  (title + sub-line), so the record has to read there too — not only in the
 *  mini card's headline + tooltip. */
const MOUNT_FULL = () => {
  const host = document.createElement('div');
  host.id = 'wt-full-host';
  host.style.cssText = 'position:fixed;left:450px;top:0;width:540px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.mountWeatherTimelineFull(host, {});
  return typeof window.mountWeatherTimelineFull === 'function';
};

const READ_FULL = () => {
  const txt = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  return Array.from(document.querySelectorAll('#wt-full-host .wtf-event-row')).map((r) => ({
    time: txt(r.querySelector('.wtf-ev-time')),
    title: txt(r.querySelector('.wtf-ev-title')),
    sub: txt(r.querySelector('.wtf-ev-sub')),
  }));
};

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

/** A 3-day hike that started two days ago. With `records`, the FIRST day gets a
 *  departure (08:30) and a camp arrival (19:10) — the check-in record the
 *  timeline must report instead of re-advising a finished day. */
const seedTrip = (withRecords) => {
  const day = 24 * 3600 * 1000;
  const start = new Date(Date.now() - 2 * day);
  const at = (h, m) => new Date(start.getFullYear(), start.getMonth(), start.getDate(), h, m).getTime();
  const draft = {
    tripName: 'Ridge Loop', origin: 'Yosemite', originLat: 40, originLon: -3,
    activity: 'hike', intensity: 'mod', durationDays: 3, crew: 'solo', distance: 18,
    startDate: new Date(start.getFullYear(), start.getMonth(), start.getDate(), 7, 0).toISOString(),
  };
  window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
  window.localStorage.setItem('mission_deployed_at', String(at(6, 30)));
  window.localStorage.setItem('td_active_trip_confirm_state',
    JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
  // The bucket the timeline reads (no routeId on the draft → 'default').
  window.localStorage.setItem('td_wp_checkins', JSON.stringify(withRecords
    ? [
      { wpId: 'wp-1', routeKey: 'default', timestamp: at(8, 30), lat: 40.05, lon: -3 },
      { wpId: 'wp-2', routeKey: 'default', timestamp: at(19, 10), lat: 40.1, lon: -3 },
    ]
    : []));
};

const MOUNT = () => {
  const host = document.createElement('div');
  host.id = 'wt-actual-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:420px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.mountWeatherTimelineWidget(host, {});
  return typeof window.mountWeatherTimelineWidget === 'function';
};

/** The rendered day: the stats cells + the event rows as the user reads them. */
const READ_WIDGET = () => {
  const txt = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : null);
  const cells = Array.from(document.querySelectorAll('.wt-stats .wt-stat')).map((c) => ({
    time: txt(c.querySelector('b')),
    label: txt(c.querySelector('em')),
    title: c.getAttribute('title') || '',
  }));
  const rows = Array.from(document.querySelectorAll('#wt-mn-next-list .mn-next-row')).map((r) => ({
    time: txt(r.querySelector('.mn-next-time')),
    ico: txt(r.querySelector('.mn-next-ico')),
    title: txt(r.querySelector('.mn-next-txt')),
    day: txt(r.querySelector('.mn-next-day')) || '',
    tip: r.getAttribute('title') || '',
  }));
  const tabs = Array.from(document.querySelectorAll('.jfs-pill-btn, .mn-day-tab, [data-wt-day-tab]'))
    .map((b) => txt(b)).filter(Boolean);
  return { cells, rows, tabs, text: txt(document.getElementById('wt-actual-host')) };
};

/** The mini list pages 3 rows at a time (stats visible), so a row that is not on
 *  page 1 is still a row the user reads. Walk every page and return them all,
 *  then put the pager back at the top. */
const READ_ALL_ROWS = () => {
  const txt = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : null);
  const read = () => Array.from(document.querySelectorAll('#wt-mn-next-list .mn-next-row')).map((r) => ({
    time: txt(r.querySelector('.mn-next-time')),
    ico: txt(r.querySelector('.mn-next-ico')),
    title: txt(r.querySelector('.mn-next-txt')),
    day: txt(r.querySelector('.mn-next-day')) || '',
    tip: r.getAttribute('title') || '',
  }));
  const host = document.getElementById('wt-actual-host');
  const down = host.querySelector('.mn-next-down');
  const up = host.querySelector('.mn-next-up');
  const seen = [];
  const collect = () => read().forEach((r) => {
    if (!seen.some((s) => s.time === r.time && s.title === r.title)) seen.push(r);
  });
  collect();
  let guard = 0;
  while (down && !down.disabled && guard++ < 20) { down.click(); collect(); }
  let back = 0;
  while (up && !up.disabled && back++ < 20) up.click();
  return seen;
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });

  // ── Page A: the past day WITH its check-in record ─────────────────────
  const pageA = await ctx.newPage();
  await pageA.addInitScript(seedTrip, true);
  await pageA.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await pageA.waitForFunction(() => !!window.mountWeatherTimelineWidget, null, { timeout: 40000 });
  await pageA.evaluate(MOUNT);
  await pageA.waitForTimeout(900);
  const a = await pageA.evaluate(READ_WIDGET);
  a.rows = await pageA.evaluate(READ_ALL_ROWS);
  console.log('page A stats: ' + JSON.stringify(a.cells));
  console.log('page A rows:  ' + JSON.stringify(a.rows));

  ok('the timeline mounted and rendered the trip', !!a.text && a.rows.length > 0,
    a.rows.length + ' rows / cells ' + a.cells.length);
  const startCell = a.cells.find((c) => c.time === '08:30');
  const endCell = a.cells.find((c) => c.time === '19:10');
  ok('the stats row states the ACTUAL start from the check-ins (08:30)', !!startCell,
    JSON.stringify(a.cells));
  ok('the stats row states the ACTUAL day end from the check-ins (19:10)', !!endCell,
    JSON.stringify(a.cells));
  ok('the start cell is labelled in the past tense, not "Recommended depart"',
    !!startCell && startCell.label === 'Departed', startCell && startCell.label);
  ok('the end cell is labelled as the day end it actually was',
    !!endCell && /^(At camp|Returned)$/.test(endCell.label || ''), endCell && endCell.label);
  ok('the cell tooltip carries the PLAN and the signed delta',
    !!startCell && /^Planned \d{2}:\d{2} · (right on time|\d+ min (later|earlier))$/.test(startCell.title || ''),
    startCell && startCell.title);

  const depRow = a.rows.find((r) => /^(Departed|On trail) /.test(r.title || ''));
  const endRow = a.rows.find((r) => /^(Reached camp|Back at the trailhead) /.test(r.title || ''));
  ok('the event list states the actual departure with its delta',
    !!depRow && depRow.time === '08:30'
      && /^Departed (\d+ min (later|earlier)|right on time)$/.test(depRow.title || ''),
    depRow && JSON.stringify(depRow));
  ok('the event list states the actual day end',
    !!endRow && endRow.time === '19:10'
      && /^(Reached camp|Back at the trailhead) /.test(endRow.title || ''),
    endRow && JSON.stringify(endRow));
  ok('the record row carries the plan as its tooltip',
    !!depRow && /^Planned \d{2}:\d{2} · /.test(depRow.tip || ''), depRow && depRow.tip);
  // The record replaces ONLY the reported day's own plan — the trip's later
  // days keep their recommendations. Scope by the day label the row carries.
  const recDay = depRow ? depRow.day : '';
  const recRows = recDay ? a.rows.filter((r) => r.day === recDay) : a.rows;
  const stalePlanRow = recRows.find((r) => /^Recommended (depart|camp|return)$/.test(r.title || ''));
  const stalePlanCell = a.cells.find((c) => /Recommended (depart|camp|return)/.test(c.label || ''));
  ok('the reported day is one day among the trip\'s rows', !!recDay, recDay || '(no day label)');
  ok('a reported day no longer claims a "Recommended depart" row or cell',
    !stalePlanRow && !stalePlanCell,
    (stalePlanRow ? 'row: ' + stalePlanRow.title + ' @' + stalePlanRow.time : 'no stale row')
      + ' / ' + (stalePlanCell ? 'cell: ' + stalePlanCell.label : 'no stale cell')
      + ' / day ' + recDay);
  const applyCount = await pageA.evaluate(
    () => document.querySelectorAll('#wt-actual-host [data-wt-apply]').length);
  ok('a recorded day offers nothing to "apply" (a record is not a recommendation)',
    applyCount === 0, 'apply buttons: ' + applyCount);

  // ── The FULL timeline reads the same records (its own row renderer) ───
  await pageA.evaluate(MOUNT_FULL);
  await pageA.waitForTimeout(700);
  const fullRows = await pageA.evaluate(READ_FULL);
  const fullDep = fullRows.find((r) => /^Departed /.test(r.title || ''));
  const fullCamp = fullRows.find((r) => /^Reached camp /.test(r.title || ''));
  console.log('page A full rows: ' + JSON.stringify(fullRows.filter((r) => /Departed|Reached camp|Recommended depart/.test(r.title || ''))));
  ok('the full timeline states the record on its own rows',
    !!fullDep && !!fullCamp, JSON.stringify([fullDep, fullCamp]));
  ok('the full timeline carries the plan + delta as the row\u2019s sub-line',
    !!fullDep && /^Planned \d{2}:\d{2} · \d+ min (earlier|later)$/.test(fullDep.sub || ''),
    fullDep && fullDep.sub);

  // ── Page B: the same trip with NO check-ins — the plain plan ──────────
  const pageB = await ctx.newPage();
  await pageB.addInitScript(seedTrip, false);
  await pageB.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await pageB.waitForFunction(() => !!window.mountWeatherTimelineWidget, null, { timeout: 40000 });
  await pageB.evaluate(MOUNT);
  await pageB.waitForTimeout(900);
  const b = await pageB.evaluate(READ_WIDGET);
  b.rows = await pageB.evaluate(READ_ALL_ROWS);
  console.log('page B stats: ' + JSON.stringify(b.cells));
  console.log('page B rows:  ' + JSON.stringify(b.rows));
  ok('with no check-ins the past day keeps the plain plan (Recommended depart)',
    b.cells.some((c) => c.label === 'Recommended depart')
    && b.rows.some((r) => r.title === 'Recommended depart'),
    JSON.stringify(b.cells.map((c) => c.label)));
  ok('and no record is invented for it',
    !b.rows.some((r) => /^Departed |^Reached camp /.test(r.title || ''))
    && !b.cells.some((c) => c.label === 'Departed'),
    JSON.stringify(b.rows.map((r) => r.title)));

  await pageA.screenshot({ path: path.join(ROOT, '.freebuff/wt-actual-vs-planned.png'), fullPage: false });
  const failed = checks.filter((c) => !c.p);
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' actual-vs-planned checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
