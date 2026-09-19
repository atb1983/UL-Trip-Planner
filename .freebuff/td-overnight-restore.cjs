'use strict';
/**
 * .freebuff/td-overnight-restore.cjs — the 🌙 Overnight SHAPE across the draft
 * restore paths, in the SERVED app (headless Chromium against public/).
 *
 * User report: "overnight option is not working as expected ... it shows
 * Sep 19 07:46 → Sep 19 19:47 as the range".
 *
 * Root cause: every restore path called `tdSetDuration(canvasEl, days)` with NO
 * source, which reset `state.durationSource` to '' — and an overnight plan's
 * stored length is the FRACTIONAL distance to sunrise, so the length ladder
 * re-read it as a day trip (end = sunset − 30 ⇒ the same-day 19:47).
 *
 * Run: node .freebuff/td-overnight-restore.cjs   (exit 0 = every check passes)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4939;
const MADRID = { name: 'Madrid', lat: 38.9733, lon: -3.9198 };
const DRAFT_KEY = 'td_shell_designer_draft';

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

/**
 * Seed a draft, mount the designer, run one restore path, read the outcome.
 * `pathName` picks the production hydration function; 'old-call' reproduces
 * the pre-fix sequence (tdSetDuration without a source) as the root-cause probe.
 */
const RUN = (arg) => {
  const canvas = document.getElementById('shell-canvas');
  document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
  try { localStorage.setItem('td_shell_designer_draft', JSON.stringify(arg.draft)); } catch (e) {}
  if (typeof window.globalMountTripDesignerView === 'function') {
    window.globalMountTripDesignerView(canvas, { locale: 'en' });
  }
  const st = window.__tripDesignerState;
  // A deterministic restored start: today at 07:46 (the reported plan).
  const start = new Date();
  start.setHours(7, 46, 0, 0);
  const iso = window.tdFormatDateToISO(start);
  if (arg.startViaDraft !== false) {
    // The production payload carries startDate; keep it in step with the seed.
    arg.draft.startDate = iso;
    try { localStorage.setItem('td_shell_designer_draft', JSON.stringify(arg.draft)); } catch (e) {}
  }
  if (arg.pathName === 'old-call') {
    // Exactly what the restore paths used to do.
    st.startDate = iso;
    window.tdSetDuration(canvas, arg.draft.durationDays);
    window.tdRefreshWhenSummary(canvas);
  } else if (arg.pathName === 'tdHydrateEditDraft') {
    window.tdHydrateEditDraft(canvas);
  } else if (arg.pathName === 'tdLoadMostRecentDraft') {
    window.tdLoadMostRecentDraft(canvas);
  } else if (arg.pathName === 'tdHydrateInspirationDraft') {
    st.startDate = iso;
    window.tdHydrateInspirationDraft(canvas);
  }
  return true;
};

const READ = () => {
  const canvas = document.getElementById('shell-canvas');
  const st = window.__tripDesignerState;
  const txt = (sel) => {
    const el = canvas.querySelector(sel);
    return el ? String(el.textContent).replace(/\s+/g, ' ').trim() : null;
  };
  const pressedDur = [];
  canvas.querySelectorAll('.td-when-chip[data-duration-days]').forEach((c) => {
    if (c.getAttribute('aria-pressed') === 'true') pressedDur.push(c.getAttribute('data-duration-days'));
  });
  const end = (typeof window.tdTripEndDate === 'function') ? window.tdTripEndDate(st) : null;
  const sunrise = (() => {
    const base = new Date(st.startDate);
    const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
    const s = window.tdComputeSunTimes ? window.tdComputeSunTimes(next) : null;
    if (!s || typeof s.sunrise !== 'number') return null;
    return new Date(next.getFullYear(), next.getMonth(), next.getDate(),
      Math.floor(s.sunrise / 60), Math.round(s.sunrise % 60));
  })();
  const clock = (d) => d ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : null;
  const dayKey = (d) => d ? (d.getMonth() + 1) + '/' + d.getDate() : null;
  return {
    durationSource: st.durationSource,
    durationDays: st.durationDays,
    pressedDur: pressedDur,
    rangeStart: txt('[data-bind="env-range-start-day"]') + ' ' + txt('[data-bind="env-range-start-time"]'),
    rangeEnd: txt('[data-bind="env-range-end-day"]') + ' ' + txt('[data-bind="env-range-end-time"]'),
    endClock: end ? clock(end) : null,
    endDay: end ? dayKey(end) : null,
    startDay: st.startDate ? dayKey(new Date(st.startDate)) : null,
    sunriseClock: sunrise ? clock(sunrise) : null,
    sunriseDay: sunrise ? dayKey(sunrise) : null,
    pill: txt('#td-range-val'),
  };
};

const checks = [];
const ok = (n, p, d) => checks.push({ n, p: !!p, d: d === undefined ? '' : String(d) });

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));

  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.evaluate((madrid) => {
    try {
      if (window.globalLocationStore && typeof window.globalLocationStore === 'object') {
        window.globalLocationStore.getHomeLocationFlat = function () { return madrid; };
      } else {
        window.globalLocationStore = { getHomeLocationFlat: function () { return madrid; } };
      }
    } catch (e) { /* readings fail loudly instead */ }
  }, MADRID);
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });

  const overnightDraft = (extra) => Object.assign({
    origin: 'Madrid', originName: 'Madrid', destination: 'Camp', activity: 'hike',
    crew: 'solo', durationDays: 1.02, durationSource: 'overnight', tripType: 'overnight',
  }, extra || {});

  const run = async (arg) => {
    await page.evaluate(RUN, arg);
    await page.waitForTimeout(1600);
    return page.evaluate(READ);
  };

  // ── 0. Root cause: the pre-fix call sequence reproduces the report ──────
  const oldCall = await run({ pathName: 'old-call', draft: overnightDraft() });
  console.log('\nOLD CALL (pre-fix sequence) ' + JSON.stringify(oldCall, null, 2));
  ok('root cause: the old call loses the shape and the range reads same-day',
    oldCall.durationSource === '' && oldCall.endDay === oldCall.startDay,
    JSON.stringify({ src: oldCall.durationSource, start: oldCall.startDay, end: oldCall.endDay }));

  // ── 1..3. Every production restore path keeps the shape ────────────────
  for (const pathName of ['tdHydrateEditDraft', 'tdLoadMostRecentDraft', 'tdHydrateInspirationDraft']) {
    const out = await run({ pathName: pathName, draft: overnightDraft() });
    console.log('\n' + pathName + ' ' + JSON.stringify(out, null, 2));
    ok(pathName + ': restores durationSource = "overnight"',
      out.durationSource === 'overnight', out.durationSource);
    ok(pathName + ': the 🌙 chip is the pressed duration chip',
      out.pressedDur.length === 1 && out.pressedDur[0] === 'overnight', JSON.stringify(out.pressedDur));
    ok(pathName + ': the range ends at the NEXT morning\\u2019s sunrise',
      out.endDay === out.sunriseDay && out.endClock === out.sunriseClock,
      out.rangeStart + ' → ' + out.rangeEnd + ' (sunrise ' + out.sunriseDay + ' ' + out.sunriseClock + ')');
    ok(pathName + ': the range crosses into the next calendar day',
      out.endDay !== out.startDay, out.startDay + ' → ' + out.endDay);
    ok(pathName + ': the range no longer reads the same-day 19:47 end',
      out.rangeEnd !== out.startDay + ' 19:47' && out.endClock !== '19:47', out.rangeEnd);
    ok(pathName + ': the When pill states that same morning return',
      !!out.pill && out.pill.indexOf(out.sunriseClock) !== -1, out.pill);
  }

  // ── 4. The app-wide alias alone is enough (deploy payloads write both) ──
  const aliasOnly = await run({ pathName: 'tdHydrateEditDraft', draft: overnightDraft({ durationSource: '' }) });
  ok('tripType alone restores the shape (no durationSource key)',
    aliasOnly.durationSource === 'overnight' && aliasOnly.endDay === aliasOnly.sunriseDay,
    JSON.stringify({ src: aliasOnly.durationSource, end: aliasOnly.rangeEnd }));

  // ── 5. A legacy draft (no shape keys) keeps the length ladder ───────────
  const legacy = await run({
    pathName: 'tdHydrateEditDraft',
    draft: overnightDraft({ durationDays: 1, durationSource: '', tripType: '' }),
  });
  ok('legacy draft (no shape keys): stays a length plan, no 🌙 chip pressed',
    legacy.durationSource === '' && legacy.endDay === legacy.startDay
    && legacy.pressedDur.length === 1 && legacy.pressedDur[0] === '1',
    JSON.stringify({ src: legacy.durationSource, pressed: legacy.pressedDur, end: legacy.rangeEnd }));

  // ── 6. A stale fraction is re-measured from the RESTORED start ──────────
  const stale = await run({
    pathName: 'tdHydrateEditDraft',
    draft: overnightDraft({ durationDays: 0.4 }),
  });
  ok('a stale saved fraction is re-measured from the restored start',
    stale.durationSource === 'overnight' && Math.abs(stale.durationDays - 1.02) < 0.03,
    JSON.stringify({ days: stale.durationDays, end: stale.rangeEnd }));

  if (errors.length) console.log('\nPAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));
  const failed = checks.filter((c) => !c.p);
  checks.forEach((c) => console.log((c.p ? '  ✓ ' : '  ✗ ') + c.n + (c.d ? '  [' + c.d + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' overnight-restore checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.n).join('; ') : ''));
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
