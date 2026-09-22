'use strict';
/**
 * .freebuff/atf-cond-detail.cjs — the Active Trip "Conditions" card's detail
 * region (metric grid + sun chips + hourly strip) in the REAL built app
 * (headless Chromium against the served public/ bundle).
 *
 * User request: `class="atf-cond-grid" class="atf-sun-row" class="atf-hstrip"`
 * "add a collapsable/expandable toggle".
 *
 * What this measures, against an ACTIVE trip with an injected live weather
 * payload (so all three detail blocks are present at once):
 *   - ONE row (not one per block), a real <button> whose aria-controls resolves;
 *   - the region really CONTAINS the grid, the sun row and the hourly strip, and
 *     the row is not inside it;
 *   - clicking hides the region (measured: the card gets shorter by ~the
 *     region's height) while the now reading + day pills stay on screen;
 *   - the state persists under its OWN key and never touches the card key;
 *   - and the interaction the class-not-inline contract exists for: with the
 *     detail collapsed, collapsing and re-expanding the CARD must NOT hand the
 *     region back — the card toggle writes `style.display` on the card's
 *     children, so an inline hide here would be wiped.
 *
 * Run: node .freebuff/atf-cond-detail.cjs    (exit 0 = all checks pass)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4996;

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

/** An ACTIVE trip that started today, so the card renders its live reading. */
const SEED = () => {
  try {
    window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      // A 2-day trip, so the card renders its day-pill row: the whole point of
      // the detail collapse is that the card's ANSWER (day pills + now reading)
      // stays while the numbers go away, and a sub-day draft has no pills to keep.
      name: 'Evening Loop', origin: 'Ciudad Real', activity: 'hike',
      durationDays: 2, distance: 8, startDate: new Date(Date.now() - 30 * 60000).toISOString(),
    }));
    window.localStorage.setItem('td_active_trip_confirm_state',
      JSON.stringify({ weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' }));
    window.localStorage.setItem('mission_deployed_at', String(Date.now() - 30 * 60000));
    window.localStorage.setItem('plugin_weather', 'true');
    window.localStorage.setItem('plugin_journal', 'true');
    window.localStorage.setItem('plugin_map', 'true');
    window.localStorage.setItem('plugin_gearManager', 'true');
  } catch (e) { return 'seed failed: ' + e.message; }
  return 'seeded';
};

const MOUNT = () => {
  // The live enrichment (sun row + hourly strip) needs a weather payload; the
  // harness page has no network forecast, so inject the shape the widget reads
  // (the same payload the widget's own tests use).
  const now = Date.now();
  window.__tdWeatherService = {
    getWeatherData: function () {
      return {
        current: { temp: 26, condition: 'Clear', rain: 10, wind: 8, feel: 26 },
        sunriseRaw: Math.floor((now - 6 * 3600000) / 1000),
        sunsetRaw: Math.floor((now + 4 * 3600000) / 1000),
        // TWO days: the card's day-pill row only renders for a multi-day window
        // (`_atfBriefDayPillsHtml` returns '' for a single day), and the pills
        // are the half of the card that must SURVIVE the detail collapse.
        days: [{
          dt: Math.floor(now / 1000),
          actualHigh: 30, actualLow: 18,
          start: { temp: 26, rain: 10, wind: 8 },
          peak: { temp: 30, rain: 10, wind: 12 },
          cold: { temp: 18, rain: 5, wind: 5 },
          hourly: [
            { time: null, dt: Math.floor((now + 60 * 60000) / 1000), slot: { temp: 26, rain: 10, condition: 'Clear' } },
            { time: null, dt: Math.floor((now + 150 * 60000) / 1000), slot: { temp: 27, rain: 5, condition: 'Clouds' } },
            { time: null, dt: Math.floor((now + 240 * 60000) / 1000), slot: { temp: 25, rain: 20, condition: 'Rain' } },
          ],
        }, {
          dt: Math.floor((now + 24 * 3600000) / 1000),
          actualHigh: 24, actualLow: 12,
          start: { temp: 15, rain: 20, wind: 9 },
          peak: { temp: 24, rain: 30, wind: 14 },
          cold: { temp: 12, rain: 10, wind: 6 },
        }],
      };
    },
  };
  const host = document.createElement('div');
  host.id = 'atf-harness';
  host.style.cssText = 'position:fixed;left:0;top:0;width:900px;z-index:99999;background:#0b1220;';
  document.body.appendChild(host);
  window.mountActiveTripFull(host, {});
  return document.getElementById('atf-harness').innerHTML.length;
};

const READ = () => {
  const host = document.getElementById('atf-harness');
  if (!host) return null;
  const card = host.querySelector('[data-atf-card="conditions"]');
  if (!card) return { found: false };
  const cs = (el) => (el ? getComputedStyle(el) : null);
  const h = (el) => (el ? Math.round(el.getBoundingClientRect().height) : null);
  const text = (el) => (el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null);
  const row = card.querySelector('.atf-cond-more');
  const region = card.querySelector('#atf-cond-detail');
  const grid = card.querySelector('.atf-cond-detail .atf-cond-grid') || card.querySelector('.atf-cond-grid');
  const sun = card.querySelector('.atf-sun-row');
  const strip = card.querySelector('.atf-hstrip');
  const cardToggle = card.querySelector('.br-card-toggle');
  let controlsOk = false;
  try {
    const id = row && row.getAttribute('aria-controls');
    controlsOk = !!(id && document.getElementById(id));
  } catch (_) { controlsOk = false; }
  return {
    found: true,
    rowCount: card.querySelectorAll('.atf-cond-more').length,
    rowTag: row ? row.tagName : null,
    rowLabel: text(row && row.querySelector('.atf-cond-more-lbl')),
    rowAria: row ? row.getAttribute('aria-expanded') : null,
    chev: row ? text(row.querySelector('.atf-cond-more-chev')) : null,
    controlsOk: controlsOk,
    regionExists: !!region,
    regionDisplay: region ? cs(region).display : null,
    rowInsideRegion: !!(region && row && region.contains(row)),
    gridInside: !!(region && region.querySelector('.atf-cond-grid')),
    sunInside: !!(region && sun && region.contains(sun)),
    stripInside: !!(region && strip && region.contains(strip)),
    gridExists: !!grid,
    hasSun: !!sun,
    hasStrip: !!strip,
    rowH: h(row),
    rowW: h(row) === null ? null : Math.round(row.getBoundingClientRect().width),
    cardW: Math.round(card.getBoundingClientRect().width),
    cardH: h(card),
    regionH: h(region),
    heroVisible: (() => {
      const now = card.querySelector('.atf-cond-now');
      return !!now && cs(now).display !== 'none';
    })(),
    pillsVisible: (() => {
      const p = card.querySelector('.atf-day-pills');
      return !!p && cs(p).display !== 'none';
    })(),
    cardChev: cardToggle ? text(cardToggle) : null,
    cardAria: cardToggle ? cardToggle.getAttribute('aria-expanded') : null,
  };
};

(async () => {
  const server = await startHarness();
  const browser = await launchAny();
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 1600 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
    await page.addInitScript(SEED);
    await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.mountActiveTripFull === 'function', null, { timeout: 20000 });
    await page.evaluate(() => { window.globalGetUserTier = function () { return 'pro'; }; });
    const mounted = await page.evaluate(MOUNT);
    await page.waitForTimeout(600);
    // The harness boots without a session, so the app raises its server-error
    // modal; its overlay would swallow the real pointer clicks below (same
    // dismissal the sibling ATF probes do).
    const dismiss = () => page.evaluate(() => {
      try { window.globalCloseSharedModal('smc-server-error'); } catch (_) {}
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    });
    await dismiss();
    ok('the panel mounts', mounted > 0, 'html length ' + mounted);

    const open = await page.evaluate(READ);
    ok('the Conditions card renders', !!(open && open.found));
    if (open && open.found) {
      ok('exactly ONE detail row, a real button', open.rowCount === 1 && open.rowTag === 'BUTTON',
        'count=' + open.rowCount + ' tag=' + open.rowTag);
      ok('the row names the region it governs', open.controlsOk,
        'aria-controls resolves: ' + open.controlsOk);
      ok('it starts expanded (▾ + aria-expanded=true)', open.chev === '\u25be' && open.rowAria === 'true',
        open.chev + ' / ' + open.rowAria);
      ok('the region contains the grid, the sun row AND the hourly strip',
        open.gridInside && open.sunInside && open.stripInside && !open.rowInsideRegion,
        JSON.stringify({ grid: open.gridInside, sun: open.sunInside, strip: open.stripInside,
          rowInRegion: open.rowInsideRegion }));
      ok('the row is a full-width control, not a tiny target',
        open.rowW !== null && open.cardW > 0 && open.rowW >= Math.round(open.cardW * 0.9) && open.rowH >= 22,
        'row ' + open.rowW + '×' + open.rowH + ' in a ' + open.cardW + 'px card');

      // ── Collapse ───────────────────────────────────────────────────────
      await dismiss();
      await page.click('#atf-harness [data-atf-card="conditions"] .atf-cond-more');
      await page.waitForTimeout(300);
      const shut = await page.evaluate(READ);
      ok('clicking hides the region (display:none, not merely shorter)',
        shut.regionDisplay === 'none', 'region display ' + shut.regionDisplay);
      ok('the card gets genuinely shorter by the region it dropped',
        shut.cardH < open.cardH - 40,
        'card ' + open.cardH + 'px → ' + shut.cardH + 'px, region was ' + open.regionH + 'px');
      ok('the answer stays on screen (now reading + day pills)',
        shut.heroVisible && shut.pillsVisible,
        JSON.stringify({ hero: shut.heroVisible, pills: shut.pillsVisible }));
      ok('the row states the collapsed state (▸ + aria-expanded=false)',
        shut.chev === '\u25b8' && shut.rowAria === 'false', shut.chev + ' / ' + shut.rowAria);
      ok('the collapse persists under its OWN key',
        await page.evaluate(() => window.localStorage.getItem('td_atf_cond_details_expanded')) === '0',
        'td_atf_cond_details_expanded');
      ok('the card-level key is untouched',
        await page.evaluate(() => window.localStorage.getItem('td_atf_cond_card_expanded')) === null,
        'td_atf_cond_card_expanded');

      // THE regression this contract exists for: the card toggle writes
      // `style.display` on every card child, so a collapsed detail must survive
      // a card collapse + re-expand in both directions.
      await dismiss();
      await page.click('#atf-harness [data-atf-card="conditions"] .br-card-toggle');
      await page.waitForTimeout(250);
      await page.click('#atf-harness [data-atf-card="conditions"] .br-card-toggle');
      await page.waitForTimeout(250);
      const afterCard = await page.evaluate(READ);
      ok('re-expanding the CARD does not resurrect the collapsed detail',
        afterCard.regionDisplay === 'none' && afterCard.chev === '\u25b8',
        'region display ' + afterCard.regionDisplay + ' chevron ' + afterCard.chev);

      await page.screenshot({ path: path.join(__dirname, 'atf-cond-detail-collapsed.png'), clip: await page.evaluate(() => {
        const c = document.getElementById('atf-harness').querySelector('[data-atf-card="conditions"]');
        const r = c.getBoundingClientRect();
        return { x: Math.max(0, Math.floor(r.x) - 8), y: Math.max(0, Math.floor(r.y) - 8),
          width: Math.ceil(r.width) + 16, height: Math.ceil(r.height) + 16 };
      }) });

      // ── Expand again ───────────────────────────────────────────────────
      await dismiss();
      await page.click('#atf-harness [data-atf-card="conditions"] .atf-cond-more');
      await page.waitForTimeout(300);
      const back = await page.evaluate(READ);
      ok('clicking again brings the region back (▾ + visible)',
        back.regionDisplay !== 'none' && back.chev === '\u25be' && back.rowAria === 'true'
          && back.gridInside && back.sunInside && back.stripInside,
        'display ' + back.regionDisplay + ' chevron ' + back.chev);
      ok('and the card returns to its full height',
        Math.abs(back.cardH - open.cardH) <= 2,
        open.cardH + 'px → ' + back.cardH + 'px');
      // Same guard in the other direction: an OPEN detail must survive the
      // card collapse/expand cycle too (this is what the inline version broke).
      await dismiss();
      await page.click('#atf-harness [data-atf-card="conditions"] .br-card-toggle');
      await page.waitForTimeout(250);
      await page.click('#atf-harness [data-atf-card="conditions"] .br-card-toggle');
      await page.waitForTimeout(250);
      const afterCard2 = await page.evaluate(READ);
      ok('and an OPEN detail survives the card cycle as well',
        afterCard2.regionDisplay !== 'none' && afterCard2.chev === '\u25be',
        'region display ' + afterCard2.regionDisplay);

      await page.screenshot({ path: path.join(__dirname, 'atf-cond-detail.png') });
    }

    const real = errors.filter((e) => !/favicon|Failed to load resource|tile/i.test(e));
    ok('no page errors', real.length === 0, real.slice(0, 3).join(' // '));
  } finally {
    await browser.close();
    server.kill();
  }

  let failed = 0;
  for (const c of checks) {
    if (!c.p) failed++;
    console.log((c.p ? '  \u2713 ' : '  \u2717 ') + c.n + (c.d ? '  \u2014 ' + c.d : ''));
  }
  console.log('\n' + (checks.length - failed) + '/' + checks.length + ' checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('harness crashed:', e); process.exit(2); });
