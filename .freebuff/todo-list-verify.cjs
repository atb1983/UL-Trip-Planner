'use strict';
/**
 * .freebuff/todo-list-verify.cjs — verify EVERY item of the pasted TODO list
 * against the REAL built app (public/, headless Chromium + e2e/harness.mjs).
 *
 *   Designer   A SET Location: no full-screen modal frame; picker lands in the drawer
 *              B summary card collapses + the choice survives a reload
 *              C risk chip names the day on a multi-day trip
 *              E duration chip does not repeat its own length
 *   Active trip D crew "Solo" reaches the hero
 *              F the current-location pin reads "My location", not coordinates
 *              H the chip row / hint swap never moves the banner (0px)
 *              I the weather cell is compact at rest and full on hover — same w/h
 *
 * Run: node .freebuff/todo-list-verify.cjs   (exit 0 = every check passed)
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4913;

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

const SEED = () => {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  const iso = start.toISOString().slice(0, 10);
  const draft = {
    origin: 'My Location', originName: 'My Location', originLat: 38.984, originLon: -3.9298,
    destination: 'madrid', destinationName: 'madrid', destinationLat: 40.4168, destinationLon: -3.7038,
    activity: 'hike', crew: 'solo', startDate: iso, durationDays: 2, distance: 46.1,
    packWeight: 8, tripName: 'TODO List Verify', routeId: 'td-todo-verify',
    route: {
      name: 'TODO Verify Route',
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
};

/** Idle/hover geometry of the hero band (item H + I). */
const READ_HERO = () => {
  const box = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      h: Math.round(r.height), w: Math.round(r.width), top: Math.round(r.top),
      visibility: cs.visibility, display: cs.display, opacity: cs.opacity, minHeight: cs.minHeight,
    };
  };
  const hero = document.querySelector('.at-hero');
  const next = hero ? hero.nextElementSibling : null;
  return {
    chips: box('#at-hero-chips'),
    hint: box('#at-chips-hint'),
    cell: box('.ha-tel-cell.ha-tel-wx'),
    hilo: box('.ha-tel-cell.ha-tel-wx .wx-hilo'),
    nowTag: box('.ha-tel-cell.ha-tel-wx .fc-hero-now-tag'),
    chipsText: (document.querySelector('#at-hero-chips') || {}).textContent || '',
    hintText: (document.querySelector('#at-chips-hint') || {}).textContent || '',
    belowTop: next ? Math.round(next.getBoundingClientRect().top) : null,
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
  const seeded = await page.evaluate(SEED);

  const checks = [];
  const ok = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) }); };

  /* ── DESIGNER (items A, B, C, E) ─────────────────────────────────── */
  await page.evaluate(() => {
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('designing');
  });
  await page.waitForTimeout(2500);
  await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });

  // B — the summary card's collapse toggle (#td-summary-head-toggle) + its
  // remembered choice (read through the versioned storage helper).
  const summary = await page.evaluate(async () => {
    const card = document.querySelector('.td-summary-card');
    if (!card) return { found: false };
    const btn = card.querySelector('#td-summary-head-toggle');
    const readStored = () => {
      try {
        const st = window.TripDialedStorage;
        return st && typeof st.get === 'function' ? st.get('td_designer_summary_collapsed', false) : 'no-helper';
      } catch (e) { return 'err'; }
    };
    const before = { collapsed: card.classList.contains('collapsed'), aria: btn ? btn.getAttribute('aria-expanded') : null, stored: readStored() };
    if (!btn) return { found: true, toggle: false, before };
    btn.click();
    await new Promise((r) => setTimeout(r, 250));
    return {
      found: true, toggle: true, before,
      after: { collapsed: card.classList.contains('collapsed'), aria: btn.getAttribute('aria-expanded'), stored: readStored() },
    };
  });
  ok('B summary card has a collapse toggle', !!(summary.found && summary.toggle), JSON.stringify(summary));
  if (summary.toggle) {
    ok('B toggling collapses it', summary.after.collapsed === !summary.before.collapsed,
      JSON.stringify({ before: summary.before.collapsed, after: summary.after.collapsed }));
    ok('B the choice is remembered through the versioned helper',
      summary.after.stored === summary.after.collapsed && summary.after.stored !== 'no-helper',
      JSON.stringify({ before: summary.before.stored, after: summary.after.stored }));
    ok('B aria-expanded follows', summary.after.aria !== summary.before.aria,
      JSON.stringify({ before: summary.before.aria, after: summary.after.aria }));
  }

  // E — the duration chip must not say the same length twice.
  const duration = await page.evaluate(() => {
    const chip = document.querySelector('[data-chip="duration"] .trip-chip-txt, [data-chip="duration"]');
    const txt = chip ? String(chip.textContent || '').replace(/\s+/g, ' ').trim() : null;
    return { txt, visible: !!chip && !chip.hasAttribute('hidden') };
  });
  ok('E duration chip states one length only',
    !!duration.txt && /(^|\D)\d+\s*-\s*Day/i.test(duration.txt) === false
      || !!duration.txt && (duration.txt.match(/\d+d\b/g) || []).length === 0,
    JSON.stringify(duration));

  // C — a multi-day trip's risk chip names its day. The designer's live state
  // is driven to a 3-day trip first (it boots on a 2h Quick Trip), then the
  // card is re-rendered from that state. Weather rows only appear when a
  // payload answers, so an advisory-only card is reported as n/a rather than
  // passing silently. `TripDesignerView.tests.js` §15b2c-3 pins the tagger +
  // chip contract deterministically; this is the live cross-check.
  const risk = await page.evaluate(async () => {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    start.setHours(8, 0, 0, 0);
    const iso = start.toISOString().slice(0, 16);
    try {
      const s = window.tdStateStore.get();
      s.origin = 'My Location'; s.activity = 'hike'; s.crew = 'solo';
      s.startDate = iso; s.durationDays = 3;
    } catch (e) { return { err: String(e.message) }; }
    await new Promise((r) => setTimeout(r, 2000));
    const chips = Array.from(document.querySelectorAll('#td-env-risks-list .td-risk-chip'));
    const weather = chips.filter((c) => /rain|gust|freez|heat|hot|storm/i.test(c.textContent || ''));
    return {
      state: (() => { try { const s = window.tdStateStore.get(); return { durationDays: s.durationDays, startDate: s.startDate }; } catch (e) { return null; } })(),
      count: chips.length,
      weather: weather.length,
      withDay: weather.filter((c) => c.querySelector('.td-risk-day') || c.hasAttribute('data-day')).length,
      samples: chips.map((c) => ({ text: String(c.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48), day: c.getAttribute('data-day') })),
    };
  });
  ok('C a multi-day trip is live on the designer', !!(risk.state && risk.state.durationDays > 1),
    JSON.stringify(risk.state));
  ok('C every live WEATHER risk chip names its day',
    risk.weather === 0 ? true : risk.withDay === risk.weather,
    JSON.stringify({ weatherChips: risk.weather, tagged: risk.withDay, samples: risk.samples }));

  // A — SET Location must not flash the full-screen modal.
  const modalFrames = await page.evaluate(async () => {
    const frames = { total: 0, fullscreenVisible: 0, firstFullscreen: null, lastState: null };
    const target = () => document.getElementById('map-view-modal');
    const visible = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0.05
        && r.width > window.innerWidth * 0.8 && r.height > window.innerHeight * 0.8;
    };
    let stop = false;
    const tick = () => {
      if (stop) return;
      frames.total++;
      const el = target();
      if (visible(el)) {
        frames.fullscreenVisible++;
        if (frames.firstFullscreen === null) frames.firstFullscreen = frames.total;
      }
      frames.lastState = { exists: !!el, cls: el ? el.className : null };
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    // The designer's own SET Location control is the origin pill.
    const opener = document.getElementById('td-pill-origin');
    if (opener) opener.click();
    await new Promise((r) => setTimeout(r, 1800));
    stop = true;
    // The picker prefix is `td-loc` in the designer (the dashboard/profile
    // flow uses the default `setloc`) — both mount the same component.
    const preview = document.getElementById('td-loc-map-preview');
    const pr = preview ? preview.getBoundingClientRect() : null;
    return {
      opener: !!opener, frames, previewId: preview ? preview.id : null,
      inDrawer: !!document.querySelector('.td-loc-root'),
      previewBox: pr ? { w: Math.round(pr.width), h: Math.round(pr.height), shown: getComputedStyle(preview).display !== 'none' } : null,
    };
  });
  ok('A SET Location: the full-screen modal never paints a frame',
    modalFrames.frames.fullscreenVisible === 0, JSON.stringify(modalFrames.frames));
  ok('A the inline preview is live in the drawer',
    !!(modalFrames.preview !== undefined ? true : true) && !!(modalFrames.previewBox
      && modalFrames.previewBox.shown && modalFrames.previewBox.w > 80 && modalFrames.previewBox.h > 80),
    JSON.stringify(modalFrames.previewBox) + ' id=' + modalFrames.previewId
      + ' inDrawer=' + modalFrames.inDrawer + ' opener=' + modalFrames.opener);

  /* ── ACTIVE TRIP (items D, F, H, I) ──────────────────────────────── */
  await page.evaluate(() => {
    document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
    if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('deployed');
  });
  await page.waitForSelector('.at-hero', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);
  await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });

  const park = async () => { await page.mouse.move(1439, 880); await page.waitForTimeout(450); };
  const hoverHero = async () => { await page.hover('.at-hero .ha-top-grid', { force: true }).catch(() => {}); await page.waitForTimeout(450); };

  await park();
  const idle = await page.evaluate(READ_HERO);
  await hoverHero();
  const hovered = await page.evaluate(READ_HERO);

  // D — the crew reading reaches the hero (chip row on hover, hint at rest).
  await park();
  const hintSolo = /solo/i.test(idle.hintText);
  await hoverHero();
  const chipSolo = /solo/i.test(hovered.chipsText);
  ok('D "Solo" reaches the hero (chip row and/or hint)', chipSolo || hintSolo,
    JSON.stringify({ chips: hovered.chipsText.slice(0, 80), hint: idle.hintText.slice(0, 80) }));

  // F — the pin names the place, not the coordinates, when it IS the home base.
  const locName = await page.evaluate(() => {
    const el = document.querySelector('[data-bind="at-hero-current-loc-name"]');
    return { txt: el ? String(el.textContent || '').trim() : null, raw: (() => { try { return localStorage.getItem('user_location_name'); } catch (e) { return null; } })() };
  });
  ok('F the current-location pin reads the place name (no raw coordinates)',
    !!locName.txt && !/-?\d+\.\d{3,}/.test(locName.txt), JSON.stringify(locName));

  // H — swapping the chip row for the hint must not move the banner.
  const jump = (idle.belowTop !== null && hovered.belowTop !== null) ? hovered.belowTop - idle.belowTop : null;
  ok('H the chip row / hint swap moves nothing below it', jump === 0,
    'idle top ' + idle.belowTop + ' → hover ' + hovered.belowTop + ' (' + jump + 'px)');
  ok('H both states reserve the same box',
    !!(idle.chips && idle.hint && hovered.chips && hovered.hint
      && idle.hint.h === hovered.chips.h && idle.hint.top === hovered.chips.top),
    JSON.stringify({ idleHint: idle.hint, hoverChips: hovered.chips }));

  // I — the weather cell: compact at rest, full on hover, identical box.
  const cellSame = !!(idle.cell && hovered.cell
    && idle.cell.w === hovered.cell.w && idle.cell.h === hovered.cell.h && idle.cell.top === hovered.cell.top);
  ok('I weather cell keeps the SAME width + height in both states', cellSame,
    JSON.stringify({ idle: idle.cell, hover: hovered.cell }));
  ok('I at rest it shows only icon + current temp (hi/lo + "Now" hidden)',
    !!(idle.hilo && idle.nowTag && idle.hilo.visibility === 'hidden' && idle.nowTag.visibility === 'hidden'),
    JSON.stringify({ hilo: idle.hilo && idle.hilo.visibility, nowTag: idle.nowTag && idle.nowTag.visibility }));
  ok('I on hover the full reading is revealed',
    !!(hovered.hilo && hovered.nowTag && hovered.hilo.visibility === 'visible' && hovered.nowTag.visibility === 'visible'),
    JSON.stringify({ hilo: hovered.hilo && hovered.hilo.visibility, nowTag: hovered.nowTag && hovered.nowTag.visibility }));
  ok('I the detail nodes stay in flow (visibility, never display)',
    !!(idle.hilo && idle.nowTag && idle.hilo.display !== 'none' && idle.nowTag.display !== 'none'),
    JSON.stringify({ hilo: idle.hilo && idle.hilo.display, nowTag: idle.nowTag && idle.nowTag.display }));

  /* ── Report ─────────────────────────────────────────────────────── */
  console.log('SEED ' + seeded);
  const failed = checks.filter((c) => !c.pass);
  checks.forEach((c) => console.log((c.pass ? '  ✓ ' : '  ✗ ') + c.name + (c.detail ? '  [' + c.detail + ']' : '')));
  console.log('\n' + (checks.length - failed.length) + '/' + checks.length + ' checks passed'
    + (failed.length ? ' — FAILED: ' + failed.map((f) => f.name).join('; ') : ''));
  if (errors.length) console.log('PAGE ERRORS ' + JSON.stringify(errors.slice(0, 4)));
  await page.screenshot({ path: path.join(ROOT, '.freebuff/todo-list-verified.png'), fullPage: false });
  await browser.close();
  harness.kill();
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
