'use strict';
/**
 * .freebuff/at-hero-footer-geometry.cjs — MEASUREMENT probe (read-only).
 *
 * Question this answers: the hero footer already carries the two tool chips
 * (🎒 Gear · 🗒 Journal) at its right end, and the proposal under review is to
 * move them to the right of `#at-rm-stepper` instead (compact, journal stacked
 * below gear). Before choosing, measure what the footer row actually costs and
 * how much slack the hint slot has at each width.
 *
 * Measured on the REAL built app: a live trip with a 2-stop route, the shell
 * flipped to `deployed`, read out of the live hero at six viewport widths.
 *
 * Two states are measured because the two are mutually exclusive by design
 * (`atHydrateHeroTools` reads the SAME predicate the footer gear pill is painted
 * with — ActiveTripView.mjs `gearChipOn = gearOn && !footerGearShown`):
 *   A. pack confirmed / live  → the 🎒 chip is a SHORTCUT and the count is
 *      printed by the hero chip row (2026-10-02; see the ONE-fact step below)
 *   B. pre-deploy, unconfirmed pack, no red hazard → the amber PILL carries the
 *      nudge and the chip stands down
 * B is the wider row (pill + journal + sep + CTA), so it decides whether the
 * footer is actually busy.
 *
 * WHAT CHANGED HERE (2026-10-02, user request): both tool chips lost their
 * visible status line and the cluster now drops its NAME at ≤900px, because the
 * footer is a wrapping flex row whose only elastic element is the hint — so the
 * hazards copy was what clipped away at 375px while two rigid shortcuts held
 * 219.23px. The cluster is now 144.67px at 1440px (was 219.23) and the gear chip
 * 62.86px (was 137.42), and the hint is no longer clipped at 375px. The count
 * moved to the hero chip row, which was already the surface for it, so the fact
 * is printed once and announced on the chip.
 *
 * It also measures the COMPACT candidate (`.ha-tool-name` hidden → icon+status
 * only) by injecting the rule at runtime and re-reading, so the px it buys is a
 * measurement and not an estimate.
 *
 * Read-only: it injects CSS into the live page and never edits source.
 *
 * Run: node .freebuff/at-hero-footer-geometry.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4998;

async function launchAny() {
  const fs = require('fs');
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

const results = [];
function check(ok, label, detail) {
  results.push({ ok: !!ok, label });
  console.log((ok ? '  ok   ' : '  FAIL ') + label + (ok || detail === undefined ? '' : '  → ' + detail));
}

const WIDTHS = [1440, 1100, 900, 700, 520, 375];

/** Runs IN THE PAGE. A live trip whose route describes the draft's own chain. */
function SEED(confirm) {
  const c = confirm || {};
  const draft = {
    origin: 'My Location', originName: 'My Location', originLat: 38.984, originLon: -3.9298,
    destination: 'madrid', destinationName: 'madrid', destinationLat: 40.4168, destinationLon: -3.7038,
    activity: 'hike', crew: 'solo', startDate: '2026-09-22T07:00', durationDays: 2, distance: 46.1,
    packWeight: 8, tripName: 'Footer Geometry', routeId: 'td-footer-geom',
    tripState: (c.tripState) || 'active',
    route: {
      name: 'Footer Geometry Route',
      waypoints: [
        { name: 'Camp Ridge', lat: 38.984, lon: -3.9298 },
        { name: 'madrid', lat: 40.4168, lon: -3.7038 },
      ],
    },
  };
  localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
  localStorage.setItem('td_active_trip_confirm_state', JSON.stringify(c));
  // mission_deployed_at is what makes the trip derive as LIVE, so a pre-deploy
  // seed MUST clear it — leaving it set measured state A twice and silently
  // never exercised the pill state this probe exists to compare against.
  if (c.tripState === 'pre-deploy') localStorage.removeItem('mission_deployed_at');
  else localStorage.setItem('mission_deployed_at', String(Date.now() - 3 * 3600 * 1000));
  localStorage.setItem('plugin_map', 'true');
  return 'seeded';
}

/**
 * Runs IN THE PAGE. Read the footer's four children out of the live DOM:
 * rendered box, computed display (the cluster + its rule are hidden together by
 * one predicate), and whether the CTA has dropped to its own line (the footer
 * wraps rather than crushing anything — the recorded contract).
 */
function MEASURE() {
  const q = (s) => document.querySelector(s);
  const r2 = (n) => Math.round(n * 100) / 100;
  function box(el) {
    if (!el) return null;
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none') return { hidden: true, w: 0, top: null, bottom: null, right: null };
    const r = el.getBoundingClientRect();
    return { hidden: false, w: r2(r.width), left: r2(r.left), right: r2(r.right), top: r2(r.top), bottom: r2(r.bottom) };
  }
  const footer = q('#at-hero-footer');
  const hint = q('#at-footer-hint');
  const tools = q('#at-hero-tools');
  const sep = q('.hf-tool-sep');
  const cta = q('#at-hero-footer .hf-btn-group');
  const gearChip = q('#sc-gear');
  const journalChip = q('#sc-journal');
  const gearPill = q('#at-footer-gear-btn');
  const warnBtn = q('#at-footer-warn-btn');
  const fb = box(footer), hb = box(hint), tb = box(tools), sb = box(sep), cb = box(cta);
  const gb = box(gearChip);
  // Width the hint's own TEXT needs, so we can tell a slot with slack from one
  // already clamped by its flex siblings.
  const hintText = hint ? hint.querySelector('.hint-txt') : null;
  const textW = hintText ? r2(hintText.scrollWidth) : null;
  const textClipped = hintText ? (hintText.scrollWidth - hintText.clientWidth) > 1 : false;
  // The CTA on its own line = the footer WRAPPED. When it has, the hint and the
  // CTA each own the footer's full width, so summing them double-counts the row
  // and the "slack" number is meaningless (it read as -977px). Slack is only a
  // real answer while the row is a single line.
  const wrapped = (hb && cb) ? (cb.top > hb.bottom + 0.5) : null;
  let occupied = 0;
  if (!wrapped) [hb, tb, sb, cb].forEach((b) => { if (b && !b.hidden) occupied += b.w; });
  // How many text lines the hint slot is rendering, so a one-line slot and a
  // three-line slot are distinguishable from the same pixel height.
  const hintH = hb ? r2(hb.bottom - hb.top) : null;
  const gearStatusEl = gearChip ? gearChip.querySelector('.ha-tool-status') : null;
  return {
    vw: window.innerWidth,
    footerW: fb ? fb.w : null, footerLeft: fb ? fb.left : null,
    hintW: hb ? hb.w : null, hintH: hintH, hintTextW: textW, textClipped: !!textClipped,
    toolsW: tb ? tb.w : null, toolsHidden: tb ? tb.hidden : null,
    sepW: sb ? sb.w : null, sepHidden: sb ? sb.hidden : null,
    ctaW: cb ? cb.w : null,
    gearChipW: gb ? gb.w : null,
    gearChipHidden: gb ? gb.hidden : null,
    gearStatusW: gearStatusEl ? r2(gearStatusEl.getBoundingClientRect().width) : null,
    gearNameW: (function () {
      const n = gearChip ? gearChip.querySelector('.ha-tool-name') : null;
      return n && window.getComputedStyle(n).display !== 'none' ? r2(n.getBoundingClientRect().width) : 0;
    })(),
    journalChipW: box(journalChip) ? box(journalChip).w : null,
    gearPillHidden: gearPill ? window.getComputedStyle(gearPill).display === 'none' : null,
    warnBtnHidden: warnBtn ? window.getComputedStyle(warnBtn).display === 'none' : null,
    occupiedW: wrapped ? null : r2(occupied),
    slackW: (!wrapped && fb) ? r2(fb.w - occupied) : null,
    ctaOnOwnLine: wrapped,
    toolsOverCta: (tb && cb && !tb.hidden && !cb.hidden)
      ? (tb.right > cb.left + 0.5 && tb.bottom > cb.top + 0.5 && tb.top < cb.bottom - 0.5)
      : false,
    gearStatus: gearStatusEl ? (gearStatusEl.textContent || '').trim() : null,
    // The state the chip no longer PRINTS still has to reach someone, so the
    // accessible name is measured too — a chip that drops its visible status
    // without moving it into aria-label is mute, not compact.
    gearAria: gearChip ? (gearChip.getAttribute('aria-label') || '') : null,
    // …and the hero chip row is now the one place that PRINTS the count.
    rowGearStat: (function () {
      var el = document.querySelector('.ha-stat[data-stat="gear"]');
      if (!el) return null;
      var cs = window.getComputedStyle(el);
      var txt = el.querySelector('.trip-chip-txt');
      return { hidden: el.hidden || cs.display === 'none', text: txt ? (txt.textContent || '').trim() : '' };
    }()),
  };
}

/** Runs IN THE PAGE. The slot the proposal would move them into. */
function MEASURE_STEPPER() {
  const r2 = (n) => Math.round(n * 100) / 100;
  const road = document.querySelector('#at-rm-stepper');
  if (!road) return { error: 'no-stepper' };
  const rr = road.getBoundingClientRect();
  const steps = Array.prototype.map.call(document.querySelectorAll('.ha-step'), (el) => {
    const r = el.getBoundingClientRect();
    return { w: r2(r.width), h: r2(r.height), step: el.getAttribute('data-rm-step') };
  });
  const hero = document.querySelector('.at-hero');
  // The stepper is NOT 3 steps: two `.ha-road-track` connector spans sit
  // between them (ActiveTripView.mjs track-1/track-2), so the steps share what
  // is left AFTER the tracks. "Do the steps fill the stepper" is therefore the
  // wrong question — what matters is the space to the stepper's right INSIDE
  // the hero, and that turns out to be the hero's own padding.
  const tracks = Array.prototype.map.call(document.querySelectorAll('.ha-road-track'), (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 ? r2(r.width) : 0;
  });
  return {
    vw: window.innerWidth,
    roadW: r2(rr.width), roadRight: r2(rr.right),
    heroRight: hero ? r2(hero.getBoundingClientRect().right) : null,
    gutterRight: (hero ? r2(hero.getBoundingClientRect().right - rr.right) : null),
    roadPadLR: r2((parseFloat(window.getComputedStyle(road).paddingLeft) || 0)
      + (parseFloat(window.getComputedStyle(road).paddingRight) || 0)),
    tracksW: r2(tracks.reduce((a, b) => a + b, 0)),
    stepsW: r2(steps.reduce((a, s) => a + s.w, 0)),
    steps,
  };
}

/** Runs IN THE PAGE. The COMPACT candidate, and the decisive A/B on what is wide. */
function APPLY_COMPACT() {
  let s = document.getElementById('atg-compact');
  if (!s) {
    s = document.createElement('style');
    s.id = 'atg-compact';
    s.textContent = '.ha-tool-chip .ha-tool-name { display: none; }';
    document.body.appendChild(s);
  }
  return true;
}
/** Hide the STATUS instead — the A/B half that says which cell actually drives width. */
function APPLY_HIDE_STATUS() {
  let s = document.getElementById('atg-compact');
  if (!s) {
    s = document.createElement('style');
    s.id = 'atg-compact';
    s.textContent = '.ha-tool-chip .ha-tool-status { display: none; }';
    document.body.appendChild(s);
  }
  return true;
}
/** Runs IN THE PAGE. A real gear pack, so the pre-deploy caution is actually owed. */
function SEED_PACK() {
  // `atGearPackPending` answers `atGearPackedRatio().total > 0` (ActiveTripView.mjs
  // :4531) — a gear-LESS trip owes no caution, so with an empty list the pill
  // never appears and the "state B" this probe compares against is silently
  // state A. The count resolves from `lastApiResult.totalList`, so seed it.
  const names = ['Down Parka', 'Tent', 'Sleeping Bag', 'Stove', 'Pot', 'Headlamp',
    'Water Filter', 'First Aid Kit', 'Repair Kit', 'Map & Compass', 'Insulation',
    'Rain Shell', 'Socks', 'Trekking Poles', 'Phone', 'Power Bank'];
  const totalList = names.map((n, i) => ({ name: n, category: 'Clothing', _must: i < 3 }));
  window.lastApiResult = { totalList: totalList };
  if (window.ApiResults && typeof window.ApiResults.set === 'function') window.ApiResults.set({ totalList: totalList });
  return totalList.length;
}

function DROP_COMPACT() {
  const s = document.getElementById('atg-compact');
  if (s) s.remove();
  return true;
}

function line(m) {
  return '  ' + String(m.vw).padStart(5) + 'px  footer=' + m.footerW
    + '  hint=' + m.hintW + (m.textClipped ? '(CLIPPED)' : '')
    + '  tools=' + (m.toolsHidden ? 'hidden' : m.toolsW)
    + '  sep=' + (m.sepHidden ? 'hidden' : m.sepW)
    + '  cta=' + m.ctaW
    + '  gearChip=' + (m.gearChipHidden ? 'hidden' : m.gearChipW)
    + '  slack=' + m.slackW
    + '  wraps=' + m.ctaOnOwnLine;
}

(async () => {
  const child = await startHarness();
  const browser = await launchAny();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message)));
  const mount = async () => {
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      if (window.globalMountActiveTripView) window.globalMountActiveTripView();
    });
    await page.waitForTimeout(2500);
    await page.evaluate(() => { document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove()); });
  };
  try {
    // ── State A: pack confirmed, live trip → the CHIP carries the count ──────
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalShellMode && window.globalMountActiveTripView), { timeout: 40000 });
    await page.evaluate(SEED, { weatherConfirmed: true, packedComplete: true, hazardsAcknowledged: true, tripState: 'active' });
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      window.globalShellMode.set('deployed');
    });
    await page.waitForSelector('.at-hero', { timeout: 30000 }).catch(() => {});
    await mount();

    console.log('\n── STATE A: live, pack confirmed (the chip is a shortcut; the chip ROW carries the count) ──');
    const A = [];
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(400);
      const m = await page.evaluate(MEASURE);
      A.push(m);
      console.log(line(m));
    }
    check(A[0].gearChipHidden === false, 'state A paints the gear CHIP (the pill stands down)', 'hidden=' + A[0].gearChipHidden + ' status=' + JSON.stringify(A[0].gearStatus));
    check(A.every((m) => !m.toolsOverCta), 'state A: the tools never paint over the CTA');
    check(A.every((m) => m.toolsHidden === false), 'state A: the tool cluster is on screen at every width');

    console.log('\n── the slot the proposal would move them into ──');
    let widest = null;
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(300);
      const s = await page.evaluate(MEASURE_STEPPER);
      if (s.error) { console.log('  ' + w + 'px  ' + s.error); continue; }
      const gutter = s.heroRight === null ? null : Math.round((s.heroRight - s.roadRight) * 100) / 100;
      console.log('  ' + String(w).padStart(5) + 'px  stepper=' + s.roadW
        + '  steps=' + s.stepsW + '  tracks=' + s.tracksW
        + '  hero-gutter-right=' + s.gutterRight
        + '  steps=' + s.steps.map((x) => x.step + ':' + x.w).join(' '));
      if (w === 1440) widest = s;
    }
    check(widest && widest.gutterRight !== null && widest.gutterRight <= 32,
      'there is no usable gutter to the right of the stepper — only the hero\'s own padding ('
        + (widest ? widest.gutterRight + 'px, constant at every width' : '?') + ')');
    check(widest && widest.tracksW > 0,
      'the stepper is steps + two connector tracks, not 3 bare steps ('
        + (widest ? widest.tracksW + 'px of tracks' : '?') + ')');

    console.log('\n── COMPACT candidate (.ha-tool-name hidden) ──');
    const compact = [];
    for (const w of [1440, 1100, 700, 375]) {
      const before = A[WIDTHS.indexOf(w)];
      await page.setViewportSize({ width: w, height: 900 });
      await page.evaluate(APPLY_COMPACT);
      await page.waitForTimeout(300);
      const m = await page.evaluate(MEASURE);
      compact.push({ w, gearChipW: m.gearChipW, was: before.gearChipW, slackW: m.slackW });
      console.log('  ' + String(w).padStart(5) + 'px  gearChip=' + m.gearChipW + ' (was ' + before.gearChipW + ')'
        + '  saved=' + Math.round((before.gearChipW - m.gearChipW) * 100) / 100
        + '  slack=' + m.slackW + '  wraps=' + m.ctaOnOwnLine);
    }
    await page.evaluate(DROP_COMPACT);
    // This check INVERTED when the status line was removed (2026-10-02), and the
    // inversion is the finding: while a status line existed, the NAME was worth
    // 0px (the grid stretches both text nodes across the same column, so the
    // status was the whole width) and the footer's rigid tools held 219.23px
    // while the elastic hint clipped to nothing at 375px. With the status gone
    // the name is the only thing left to yield — 24.86px at the widths where it
    // is shown, and already 0px below 900px because the media query has hidden
    // it there. Both halves are asserted, because "saves nothing" is only a
    // result at ONE width and would have passed a probe that measured the other.
    const wide = compact.filter((c) => c.w === 1440 || c.w === 1100);
    const narrow = compact.filter((c) => c.w === 700 || c.w === 375);
    check(wide.every((c) => c.was - c.gearChipW > 15),
      'hiding the tool NAME now saves real width where the name is shown ('
        + compact.map((c) => c.w + 'px: ' + c.was + '→' + c.gearChipW).join(' ') + ')',
      compact.map((c) => c.was + '→' + c.gearChipW).join(' '));
    check(narrow.every((c) => c.was === c.gearChipW),
      'and saves 0px at ≤700px because the ≤900px media query has already hidden it — the two '
        + 'mechanisms must not be counted as one', narrow.map((c) => c.was + '→' + c.gearChipW).join(' '));
    // Per-element width cannot answer what a text node is worth: the chip is a
    // grid with `minmax(0,1fr)`, so name and status BOTH report the stretched
    // column. The decisive test is which one, when hidden, shrinks the chip —
    // and since the change there is nothing left to hide.
    check(A[0].gearStatus === null,
      'the STATUS node is GONE — the chip states nothing but "Gear", and the count lives in the hero chip row',
      JSON.stringify(A[0].gearStatus));
    check(A[0].gearChipW < 80,
      'so the chip is icon + name only (' + A[0].gearChipW + 'px, was 137.42px with the status line)');
    // The contract is not a WORD: it is that the accessible name says MORE than
    // the visible chip. With an empty pack the state is the nudge, not "n/m", so
    // the check below asks the shape question (non-empty, and longer than the
    // visible "Gear") and the COUNT case is measured separately, below.
    check(String(A[0].gearAria || '').length > 'Gear'.length + 8,
      'and the state it stopped printing still reaches assistive tech through the accessible name ('
        + JSON.stringify(A[0].gearAria) + ')');

    // ── ONE fact, ONE place: with a real count, the ROW prints it and the chip
    //    does not. This is the half that cannot be checked from a unit sandbox —
    //    both strings come from atGearToolStatus() and only the DOM decides
    //    which one the user sees.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
      // Two of the seeded must-haves packed, one still out → "2/3 packed · 1
      // required", the string BOTH hero surfaces derive from atGearToolStatus().
      window.localStorage.setItem('td_gear_checklist', JSON.stringify({
        'Down Parka': true, 'Tent': true, 'Sleeping Bag': false }));
    });
    // A RELOAD, not a remount: _atPackedKeys() prefers the live
    // `gearPackChecklistProgress.packedKeys()` seam, and that store is built at
    // boot — writing localStorage under a mounted app leaves the seam (and
    // therefore the count) on the previous value, which is exactly how this
    // probe first measured "0 packed" while the storage said otherwise.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalShellMode && window.globalMountActiveTripView), { timeout: 40000 });
    await page.evaluate(SEED_PACK);
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      window.globalShellMode.set('deployed');
    });
    await mount();
    await page.waitForTimeout(400);
    const counted = await page.evaluate(MEASURE);
    console.log('  with a count: rowGearStat=' + JSON.stringify(counted.rowGearStat)
      + '  chipStatus=' + JSON.stringify(counted.gearStatus)
      + '  chipAria=' + JSON.stringify(counted.gearAria));
    check(counted.rowGearStat && counted.rowGearStat.hidden === false
      && /\d+\/\d+ packed/.test(counted.rowGearStat.text || ''),
      'the hero CHIP ROW prints the count once there is one ('
        + (counted.rowGearStat && counted.rowGearStat.text) + ')',
      JSON.stringify(counted.rowGearStat));
    check(counted.gearStatus === null,
      'and the footer chip still prints nothing — the fact is stated once, not twice in one banner');

    // ── State B: pre-deploy + unconfirmed pack → the amber PILL replaces the chip ──
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(SEED, { weatherConfirmed: true, packedComplete: false, hazardsAcknowledged: true, tripState: 'pre-deploy' });
    // A RELOAD, not a remount: `tdTripConfirmState` is a module-level cache, so
    // re-mounting in place re-reads the ALREADY-loaded confirm state and state B
    // silently stays state A. localStorage survives the reload in this context —
    // but `window.lastApiResult` does NOT, so the pack must be seeded AFTER it.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!(window.globalShellMode && window.globalMountActiveTripView), { timeout: 40000 });
    await page.evaluate(SEED_PACK);
    await page.evaluate(() => {
      document.querySelectorAll('.shared-modal-overlay').forEach((el) => el.remove());
      window.globalShellMode.set('deployed');
    });
    await mount();

    console.log('\n── STATE B: pre-deploy, pack unconfirmed (the amber PILL replaces the chip) ──');
    const B = [];
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(400);
      const m = await page.evaluate(MEASURE);
      B.push(m);
      console.log(line(m) + '  pill=' + (m.gearPillHidden ? 'hidden' : 'shown'));
    }
    check(B[0].gearChipHidden === true && B[0].gearPillHidden === false,
      'state B swaps the chip for the pill (the shared predicate holds)',
      JSON.stringify({ chipHidden: B[0].gearChipHidden, pillHidden: B[0].gearPillHidden }));
    check(B.every((m) => !m.toolsOverCta), 'state B: the tools never paint over the CTA');
    check(B.every((m) => m.slackW === null || m.slackW >= -1),
      'state B: while the row is a single line it never overflows the footer',
      B.map((m) => m.slackW).join(' / '));
    check(B.filter((m) => m.vw >= 1100).every((m) => m.ctaOnOwnLine === false)
        && B.filter((m) => m.vw <= 900).every((m) => m.ctaOnOwnLine === true),
      'the row is ONE line at >=1100px and WRAPS (CTA to its own line) at <=900px — both states',
      B.map((m) => m.vw + ':' + m.ctaOnOwnLine).join(' '));
    check(B[0].toolsW < A[0].toolsW,
      'the tools SHRINK when the chip stands down — the pill lands in the HINT slot, not the tools ('
        + A[0].toolsW + '→' + B[0].toolsW + 'px, hint ' + A[0].hintW + '→' + B[0].hintW + 'px)');

    console.log('\n── summary ──');
    const single = B.filter((m) => !m.ctaOnOwnLine);
    const worst = (single.length ? single : B).reduce((a, m) => ((a.slackW || 0) < (m.slackW || 0) ? m : a), B[0]);
    console.log('  footer wraps below: ' + (A.find((m) => m.ctaOnOwnLine) || {}).vw + 'px  (ctaOnOwnLine from here down)');
    console.log('  worst single-line slack: ' + (single.length ? worst.slackW + 'px at ' + worst.vw + 'px' : 'never single-line'));
    console.log('  gear chip: ' + A[0].gearChipW + 'px  (icon + "Gear"; no status node'
      + ' — was 137.42px while the status line was here, and the count is printed by the chip row)');

    check(errors.length === 0, 'no page errors', JSON.stringify(errors.slice(0, 3)));
  } finally {
    await browser.close();
    try { child.kill(); } catch (_) {}
  }
  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
})();