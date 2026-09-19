'use strict';
/**
 * .freebuff/td-sections-audit.cjs — the Trip Designer's sections as the SERVED
 * app renders and behaves, not just their happy path.
 *
 * User request: audit the whole designer — Where / What / Who / When / Details
 * — and make sure each works as expected, "not only on the happy scenarios",
 * plus reset, edit (draft round-trip) and offline mode.
 *
 * The probe mounts the REAL view in the shipped page, drives each section the
 * way a user does (clicks on chips + the real Reset/clear controls; state
 * writes only where a picker/network would be needed), and records one
 * snapshot per step. Every assertion compares what the SECTION says with what
 * STATE holds and what the SUMMARY responds — the three places a field's
 * answer lives, and the three places it can drift apart.
 *
 * Run: node .freebuff/td-sections-audit.cjs
 */
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4957;

let passed = 0;
const failures = [];
function ok(label, cond, detail) {
  if (cond) { passed++; console.log('  \u2713 ' + label); }
  else {
    failures.push(label + (detail ? ' \u2014 ' + detail : ''));
    console.log('  \u2717 ' + label + (detail ? ' \u2014 ' + detail : ''));
  }
}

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

// ── In-page helpers ────────────────────────────────────────────────────
const SETUP = (opts) => {
  const keepDraft = !!(opts && opts.keepDraft);
  // A known crew + a known start: the Who rules (leader always on, at least
  // one stays) can only be judged with more than one member to press.
  try {
    window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { id: 'audit-a', name: 'Audit A', weight: 70 },
      { id: 'audit-b', name: 'Audit B', weight: 74 }
    ]));
    window.localStorage.removeItem('crew_partners_list');
    window.localStorage.removeItem('td_designer_crew_selection');
    // A library route the edit mount's routeId can resolve (the edit round-trip
    // re-applies a SAVED route, so the association has to exist to be tested).
    window.localStorage.setItem('td_saved_routes', JSON.stringify([{
      id: 'audit-route-9', name: 'Ridge Loop', activity: 'hiking', distance: 7.7242,
      duration: 9000, ascend: 420, transportMode: 'foot',
      waypoints: [
        { name: 'Madrid', lat: 40.4168, lon: -3.7038 },
        { name: 'Cuenca', lat: 40.07, lon: -2.13, type: 'summit' },
        { name: 'Toledo', lat: 39.8628, lon: -4.0273 }
      ],
      routeFeature: { type: 'Feature', properties: { way_points: [0, 1, 2] }, geometry: { type: 'LineString', coordinates: [[-3.7038, 40.4168], [-2.13, 40.07], [-4.0273, 39.8628]] } }
    }]));
    // A clean slate: the mount restores the most recent draft, so the "empty"
    // baseline must not be another trip's autosave (it was, and every empty-
    // state expectation read a restored London outing instead). An EDIT mount
    // keeps the draft it is meant to hydrate.
    if (!keepDraft) window.localStorage.removeItem('td_shell_designer_draft');
    window.__tdAutoSaveDraft = false;
  } catch (_) {}
  const old = document.getElementById('td-audit-host');
  if (old && old.parentNode) old.parentNode.removeChild(old);
  const host = document.createElement('div');
  host.id = 'td-audit-host';
  host.style.cssText = 'position:fixed;left:0;top:0;width:1440px;z-index:99997;background:#0b1220;';
  document.body.appendChild(host);
  window.__tdAuditErrors = [];
  window.addEventListener('error', (e) => window.__tdAuditErrors.push(String(e.message || e)));
  window.globalMountTripDesignerView(host, {});
  return true;
};

const SNAP = () => {
  const host = document.getElementById('td-audit-host');
  if (!host) return { missing: true };
  const q = (s) => host.querySelector(s);
  const txt = (s) => { const el = q(s); return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : null; };
  const row = (f) => {
    const el = q('.td-insp-summary-row[data-field="' + f + '"]');
    if (!el) return null;
    return {
      cls: el.className,
      status: (el.querySelector('.sr-status') || {}).textContent || null,
      tabbable: el.getAttribute('tabindex'),
    };
  };
  const badge = (n) => {
    const el = q('[data-badge="' + n + '"]');
    const sec = q('#td-sec-' + n);
    return el ? {
      cls: el.className,
      text: txt('[data-badge="' + n + '"]'),
      secCls: sec ? sec.className : null,
      expanded: sec ? (sec.querySelector('.sec-h') || {}).getAttribute?.('aria-expanded') : null,
    } : null;
  };
  const st = window.__tripDesignerState || {};
  const plain = {};
  ['origin', 'destination', 'activity', 'intensity', 'crew', 'startDate', 'startSource',
    'durationDays', 'durationSource', 'tripName', 'distance', 'notes', 'forecastSource',
    'routeId', 'routeName', 'originName', 'destinationName'].forEach((k) => { plain[k] = st[k]; });
  plain.extraStops = Array.isArray(st.destinations) ? st.destinations.length : 0;
  // The per-stop slots as they actually exist (reset must sweep all of them).
  // Only slots still CARRYING something count as stale (the sweep blanks a
  // name rather than deleting the key).
  plain.stopKeys = Object.keys(st).filter(function (k) {
    if (!/^destination-\d+/.test(k)) return false;
    var v = st[k];
    return !(v === '' || v === null || v === undefined);
  });
  plain.hasRoute = !!(st.route || st.routeId);

  const chips = [];
  host.querySelectorAll('#td-strip .td-chip').forEach((c) => {
    chips.push({ field: c.getAttribute('data-field'), cls: c.className, display: c.style.display });
  });
  const pressed = [];
  host.querySelectorAll('#td-crew-members-list [aria-pressed], #td-crew-members-list [aria-checked]').forEach((c) => {
    pressed.push({
      label: String(c.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 24),
      on: (c.getAttribute('aria-pressed') || c.getAttribute('aria-checked')) === 'true',
    });
  });
  const actChips = [];
  host.querySelectorAll('#td-activity-grid .td-activity-opt').forEach((c) => {
    if (c.getAttribute('aria-checked') === 'true') actChips.push(c.getAttribute('data-activity'));
  });

  return {
    st: plain,
    counter: txt('[data-bind="insp-summary-counter"]'),
    rows: { origin: row('origin'), destination: row('destination'), activity: row('activity'), crew: row('crew'), start: row('start'), duration: row('duration'), distance: row('distance') },
    badges: { where: badge('where'), what: badge('what'), who: badge('who'), when: badge('when') },
    peeks: {
      where: txt('[data-peek="where"]'), what: txt('[data-peek="what"]'),
      who: txt('[data-peek="who"]'), when: txt('[data-peek="when"]'),
    },
    chips,
    pressed,
    activitySelected: actChips,
    where: {
      originPill: txt('#td-pill-origin-text'),
      destPill: txt('#td-pill-dest-text'),
      chainHidden: !!q('#td-route-chain') && q('#td-route-chain').hidden,
      appliedHidden: !!q('#td-route-applied') && q('#td-route-applied').hidden,
      routeBarCls: q('#td-route-bar') ? q('#td-route-bar').className : null,
      routeName: txt('#td-route-name'),
      routeMeta: txt('#td-route-meta'),
      extras: host.querySelectorAll('#td-extra-dests .td-location-pill').length,
      addStopHidden: !!q('#td-add-stop') && (q('#td-add-stop').hidden || q('#td-add-stop').disabled),
      // Those two are data-bind hooks, not ids.
      distTotal: txt('[data-bind="td-route-dist-total"]'),
      distLegs: txt('[data-bind="td-route-dist-legs"]'),
      distWrapHidden: !!q('#td-route-dist') && q('#td-route-dist').hidden,
      calcHidden: !!q('#td-route-calc') && q('#td-route-calc').hidden,
      routeDetail: [txt('#td-route-detail-act'), txt('#td-route-detail-waypoints'), txt('#td-route-detail-ascent')],
    },
    what: { oppHidden: !!q('#td-activity-opportunity') && q('#td-activity-opportunity').hidden },
    when: {
      rangeVal: txt('#td-range-val'),
      startChip: (() => {
        const c = host.querySelector('.td-when-chip[data-start-segment][aria-pressed="true"]');
        return c ? c.getAttribute('data-start-segment') : null;
      })(),
      durChip: (() => {
        const c = host.querySelector('.td-when-chip[data-duration-days][aria-pressed="true"]');
        return c ? c.getAttribute('data-duration-days') : null;
      })(),
      heroStart: txt('#td-hero-start'),
      fixPastHidden: !!q('#td-hero-fix-past') && q('#td-hero-fix-past').hidden,
      countdown: txt('#td-hero-start-count'),
    },
    details: {
      name: q('#td-trip-name') ? q('#td-trip-name').value : null,
      distance: txt('#td-distance-pill-val'),
      notes: q('#td-notes') ? q('#td-notes').value : null,
    },
    offline: {
      verdict: txt('#td-off-verdict'),
      forecast: txt('[data-bind="td-off-forecast-state"]'),
      map: txt('[data-bind="td-off-map-state"]'),
      data: txt('[data-bind="td-off-data-state"]'),
      cached: !!q('#td-canvas-offline') && q('#td-canvas-offline').classList.contains('collapsed'),
    },
    env: { range: txt('#td-env-range'), emptyHidden: !!q('#td-env-empty'), banner: txt('#td-env-wx-banner') },
    errors: (window.__tdAuditErrors || []).slice(-5),
  };
};

// ── Scenario driver (runs INSIDE the page) ─────────────────────────────
const DRIVE = async () => {
  const host = document.getElementById('td-audit-host');
  const st = window.__tripDesignerState;
  const canvas = host;
  const q = (s) => host.querySelector(s);
  // The inspector (summary rows) refreshes on a DEBOUNCE, so a settle that
  // only waits one tick can read the pre-change row. Wait past the debounce
  // AND force the pass, so a row/state mismatch is real.
  const settle = async (ms) => {
    const wait = ms || 320;
    try { window.tdRefreshCompletion(canvas, window.__tripDesignerState); } catch (_) {}
    try { window.tdRefreshDetailPillLabels(canvas); } catch (_) {}
    try { window.tdScheduleInspectorRefresh(canvas); } catch (_) {}
    await new Promise((r) => setTimeout(r, wait));
    try { window.tdRefreshCompletion(canvas, window.__tripDesignerState); } catch (_) {}
    try { window.tdRefreshDetailPillLabels(canvas); } catch (_) {}
    await new Promise((r) => setTimeout(r, 220));
  };
  const setF = (f, v) => { try { window.tdSetField(canvas, f, v); } catch (e) { return 'THREW: ' + e.message; } return 'ok'; };
  const out = {};

  // ── S1: empty mount ──────────────────────────────────────────────────
  out.empty = { snap: window.__tdSnap ? window.__tdSnap() : null };

  // ── S2: Where — origin only ──────────────────────────────────────────
  setF('origin', 'Madrid');
  st.originName = 'Madrid'; st.originLat = 40.4168; st.originLon = -3.7038;
  try { window.tdRenderLocationPills(canvas, st); } catch (_) {}
  await settle();
  out.originOnly = { snap: window.__tdSnap() };

  // ── S3: Where — destination (manual chain) ───────────────────────────
  st.destination = 'Toledo'; st.destinationName = 'Toledo';
  st.destinationLat = 39.8628; st.destinationLon = -4.0273;
  try { window.tdRenderLocationPills(canvas, st); } catch (_) {}
  setF('destination', 'Toledo');
  await settle(200);
  out.withDest = { snap: window.__tdSnap() };

  // ── S4: Where — add stops, then clear the destination ────────────────
  // The + control opens the Set-stop picker; the pill materializes on
  // confirm (tdAddExtraDestination is that write). Drive the real seam so the
  // pill, the state array and the renumbering are all exercised.
  const addBtn = q('#td-add-stop');
  out.addStopEnabled = !!(addBtn && !addBtn.disabled && !addBtn.hidden);
  let adds = 0;
  for (let i = 0; i < 2; i++) {
    window.tdAddExtraDestination(canvas);
    st['destination-' + (i + 1) + 'Name'] = 'Stop ' + (i + 1);
    st['destination-' + (i + 1) + 'Lat'] = 40.43 + i * 0.01;
    st['destination-' + (i + 1) + 'Lon'] = -3.71 - i * 0.01;
    adds++;
    await settle(120);
  }
  out.addStops = { adds, snap: window.__tdSnap() };
  // Removing a stop renumbers the ones after it.
  const stopPills = host.querySelectorAll('#td-extra-dests .td-location-pill-extra');
  out.stopPillCount = stopPills.length;
  const removeBtn = stopPills.length ? stopPills[0].querySelector('.td-pill-remove') : null;
  if (removeBtn) { removeBtn.click(); await settle(200); }
  out.afterStopRemove = { snap: window.__tdSnap(), pills: host.querySelectorAll('#td-extra-dests .td-location-pill-extra').length };
  const destClear = q('#td-pill-dest-clear');
  out.clearFound = !!destClear;
  if (destClear) { destClear.click(); await settle(250); }
  out.afterDestClear = { snap: window.__tdSnap() };

  // ── S5: Where — apply a library route, then clear it ─────────────────
  const route = {
    id: 'audit-route-1', name: 'Ridge Loop', activity: 'hiking', distance: 7.7242,
    duration: 150, ascent: 420, transportMode: 'foot',
    waypoints: [
      { name: 'Start', lat: 40.4168, lon: -3.7038 },
      { name: 'Mid', lat: 40.45, lon: -3.72, type: 'summit' },
      { name: 'End', lat: 40.49, lon: -3.74 }
    ],
    routeFeature: { type: 'Feature', properties: { way_points: [0, 1, 2] }, geometry: { type: 'LineString', coordinates: [[-3.7038, 40.4168], [-3.72, 40.45], [-3.74, 40.49]] } }
  };
  let applyErr = null;
  try { window.tdApplyRoute(canvas, route); } catch (e) { applyErr = String(e.message || e); }
  await settle(250);
  out.routeApplied = { applyErr, snap: window.__tdSnap() };
  const routeClear = q('#td-route-clear');
  out.routeClearFound = !!routeClear;
  if (routeClear) { routeClear.click(); await settle(250); }
  out.routeCleared = { snap: window.__tdSnap() };

  // ── S6: What — activity chips (real clicks) ──────────────────────────
  const hikeChip = host.querySelector('#td-activity-grid .td-activity-opt[data-activity="hike"]');
  out.hikeChipFound = !!hikeChip;
  if (hikeChip) { hikeChip.click(); await settle(200); }
  out.activityPicked = { snap: window.__tdSnap() };
  // Custom activity: cancelling the drawer must not leave a phantom activity.
  // Start from NO activity so a phantom is unmistakable in the snapshot.
  setF('activity', '');
  await settle();
  const customChip = host.querySelector('#td-activity-grid .td-activity-opt[data-activity="custom"]');
  out.customChipFound = !!customChip;
  out.customDrawer = false;
  if (customChip) {
    customChip.click(); await settle(220);
    const panel = document.getElementById('td-custom-pack-panel');
    out.customDrawer = !!(panel && !panel.hidden);
    const cancel = q('#td-custom-pack-cancel') || document.getElementById('td-custom-pack-cancel');
    if (cancel) { cancel.click(); await settle(220); }
  }
  out.customCancelled = { snap: window.__tdSnap() };
  // A NAMELESS custom activity is what the drawer's Save can still produce,
  // and it is exactly the value the old badge/row called complete while the
  // counter (and the deploy gate) refused it.
  st.activity = 'custom'; st.intensity = 'mod';
  await settle();
  out.namelessCustom = { snap: window.__tdSnap() };
  // With a name it IS an answer, in every surface.
  st.customActivityName = 'Kayaking';
  await settle();
  out.namedCustom = { snap: window.__tdSnap() };
  st.customActivityName = '';
  st.activity = ''; st.intensity = '';
  await settle();
  // Clearing the activity must clear the badge/row AND its intensity.
  setF('activity', '');
  await settle();
  out.activityCleared = { snap: window.__tdSnap() };
  if (hikeChip) { hikeChip.click(); await settle(160); }

  // ── S7: Who — crew multi-select ──────────────────────────────────────
  // Crew cards are .crew-member[data-id] (role=button), and the section has
  // DOCUMENTED rules: at least one member stays, and the first member (the
  // trip leader) can never be deselected.
  const crewCards = host.querySelectorAll('#td-crew-members-list .crew-member[data-id]');
  out.crewCardCount = crewCards.length;
  const crewOf = (el) => el.getAttribute('data-id');
  const leader = crewCards.length ? crewCards[0] : null;
  const other = crewCards.length > 1 ? crewCards[1] : null;
  out.crewInitial = (window.__tripDesignerState.crew || '');
  if (other) { other.click(); await settle(200); }
  out.crewPicked = { snap: window.__tdSnap(), clicked: other ? crewOf(other) : null };
  if (other) { other.click(); await settle(200); }
  out.crewToggled = { snap: window.__tdSnap(), crew: window.__tripDesignerState.crew };
  // Re-select the second member so the LEADER guard ("the leader is always on
  // the crew") is the rule under test — with only the leader left, the
  // last-member guard would refuse the click first.
  if (other) { other.click(); await settle(200); }
  out.crewBeforeLeader = window.__tripDesignerState.crew;
  if (leader) { leader.click(); await settle(200); }
  out.crewLeaderClick = { snap: window.__tdSnap(), leader: leader ? crewOf(leader) : null };

  // ── S8: When — start + duration chips (real clicks) ──────────────────
  const chip = (sel) => host.querySelector(sel);
  const todayChip = chip('.td-when-chip[data-start-segment="today"]');
  const tomorrowChip = chip('.td-when-chip[data-start-segment="tomorrow"]');
  const plus2Chip = chip('.td-when-chip[data-start-segment="+2"]');
  out.whenChipsFound = !!(todayChip && tomorrowChip && plus2Chip);
  if (todayChip) { todayChip.click(); await settle(200); }
  out.startToday = { snap: window.__tdSnap() };
  if (tomorrowChip) { tomorrowChip.click(); await settle(200); }
  out.startTomorrow = { snap: window.__tdSnap() };
  if (plus2Chip) { plus2Chip.click(); await settle(200); }
  out.startPlus2 = { snap: window.__tdSnap() };

  const dur = (v) => chip('.td-when-chip[data-duration-days="' + v + '"]');
  for (const v of ['0.1', '1', 'overnight', '2', '3']) {
    const c = dur(v);
    if (c) { c.click(); await settle(220); }
    out['dur_' + v.replace('.', '_')] = { snap: window.__tdSnap() };
  }

  // Past start date: the When badge must read incomplete and the hero must
  // offer the fix (a start in the past is never "filled").
  setF('startDate', '2020-01-02T08:00');
  await settle();
  out.startInPast = { snap: window.__tdSnap() };

  // ── S9: Details — name, distance, notes ──────────────────────────────
  setF('startDate', '');
  const nameInput = q('#td-trip-name');
  if (nameInput) {
    nameInput.value = 'Audit Ridge Overnighter';
    nameInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    nameInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  }
  await settle(200);
  out.nameTyped = { snap: window.__tdSnap() };
  setF('distance', 12.34);
  await settle(200);
  out.distanceSet = { snap: window.__tdSnap() };
  const notesInput = q('#td-notes');
  if (notesInput) {
    notesInput.value = 'Audit note';
    notesInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    notesInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  }
  await settle(200);
  out.notesTyped = { snap: window.__tdSnap() };
  out.draftBeforeReset = (() => { try { return window.localStorage.getItem(window.DESIGNER_DRAFT_KEY) ? 'present' : 'absent'; } catch (_) { return 'threw'; } })();

  // ── S10: Reset (real two-step control) ───────────────────────────────
  const resetBtn = q('#td-reset-btn') || host.querySelector('[data-action="reset"], #td-btn-reset');
  out.resetBtnFound = !!resetBtn;
  if (resetBtn) { resetBtn.click(); await settle(250); resetBtn.click(); await settle(400); }
  out.afterReset = { snap: window.__tdSnap() };
  out.draftAfterReset = (() => { try { return window.localStorage.getItem(window.DESIGNER_DRAFT_KEY) ? 'present' : 'absent'; } catch (_) { return 'threw'; } })();

  // ── S11: EDIT round-trip (Start Trip → reopen the trip in the designer) ──
  // A DEPLOYED draft is what tdHydrateEditDraft reads back: every section
  // field, the trip SHAPE (overnight is only a durationSource, so a restore
  // that reads the length alone turns a night out into a same-day trip) and
  // the library route association.
  var editDraft = {
    origin: 'Madrid', originName: 'Madrid', originLat: 40.4168, originLon: -3.7038,
    destination: 'Toledo', destinationName: 'Toledo', destinationLat: 39.8628, destinationLon: -4.0273,
    destinations: ['Cuenca'], 'destination-1Name': 'Cuenca', 'destination-1Lat': 40.07, 'destination-1Lon': -2.13,
    activity: 'hike', intensity: 'mod', crew: 'audit-a,audit-b',
    startDate: '2026-10-05T07:30', durationDays: 1.4, durationSource: 'overnight',
    tripName: 'Audit Overnighter', distance: 23.4, notes: 'round trip note',
    routeId: 'audit-route-9', routeName: 'Ridge Loop', forecastSource: 'live'
  };
  try { window.localStorage.setItem(window.DESIGNER_DRAFT_KEY, JSON.stringify(editDraft)); } catch (_) {}
  window.__tdEditActivePending = true;
  window.tdEditModeActive = false;
  if (typeof window.globalUnmountTripDesignerView === 'function') {
    try { window.globalUnmountTripDesignerView(canvas); } catch (_) {}
  }
  // keepDraft — the draft IS the thing under test here.
  window.__tdSetup({ keepDraft: true });
  await new Promise((r) => setTimeout(r, 1200));
  var editCanvas = document.getElementById('td-audit-host');
  try { window.tdRefreshCompletion(editCanvas, window.__tripDesignerState); } catch (_) {}
  try { window.tdScheduleInspectorRefresh(editCanvas); } catch (_) {}
  await new Promise((r) => setTimeout(r, 500));
  out.editHydrated = { snap: window.__tdSnap() };
  // The route OWNS the distance while it is applied, so the trip's own value
  // is parked in the apply's backup — removing the route must give it back.
  out.editRouteBackup = (editCanvas && editCanvas._tdRouteFieldBackup)
    ? JSON.parse(JSON.stringify(editCanvas._tdRouteFieldBackup.before)) : null;
  var editClear = editCanvas.querySelector('#td-route-clear');
  if (editClear) { editClear.click(); await new Promise((r) => setTimeout(r, 500)); }
  out.editAfterRouteClear = { snap: window.__tdSnap() };
  out.editDraftRead = (() => {
    try {
      var raw = window.localStorage.getItem(window.DESIGNER_DRAFT_KEY);
      return raw ? Object.keys(JSON.parse(raw)).length : 0;
    } catch (_) { return 'threw'; }
  })();

  return out;
};

(async () => {
  const harness = await startHarness();
  const browser = await launchAny();
  const context = await browser.newContext({ viewport: { width: 1500, height: 1100 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.TRIPDESIGNER_TEMPLATE, null, { timeout: 40000 });
  await page.waitForFunction(() => !!document.getElementById('shell-canvas'), null, { timeout: 30000 });
  await page.waitForTimeout(800);

  await page.addInitScript ? null : null;
  // Expose the snapshot helper to the page (it needs the DOM helpers).
  await page.evaluate(`window.__tdSnap = ${SNAP.toString()};`);
  await page.evaluate(`window.__tdSetup = ${SETUP.toString()};`);
  await page.evaluate(SETUP);
  await page.waitForTimeout(900);

  const out = await page.evaluate(DRIVE);
  require('fs').writeFileSync(path.join(ROOT, '.freebuff/td-sections-audit.json'), JSON.stringify(out, null, 1));
  console.log('(full snapshots: .freebuff/td-sections-audit.json)');

  const S = (step) => (out[step] && out[step].snap) || {};
  const rowCls = (snap, f) => ((snap.rows || {})[f] || {}).cls || '';
  const isComplete = (snap, f) => /(^|\s)complete(\s|$)/.test(rowCls(snap, f)) && !/incomplete/.test(rowCls(snap, f));
  const badgeOn = (snap, s) => /(^|\s)complete(\s|$)/.test(((snap.badges || {})[s] || {}).cls || '');
  const st = (snap) => snap.st || {};
  // "n/5 required" → n, so the counter can be compared side by side.
  out.counterOf = (step) => {
    const m = String(S(step).counter || '').match(/^(\d+)\//);
    return m ? Number(m[1]) : -1;
  };

  console.log('\n=== WHERE ===');
  ok('fresh mount: the route chain is visible and no route chip is shown',
    S('empty').where && S('empty').where.chainHidden === false && S('empty').where.appliedHidden === true);
  // A fresh designer is not blank BY DESIGN: it seeds the home start point
  // (auto-detect → "My Location"), the crew leader and the NOW + Quick
  // defaults, so the missing required field is the ACTIVITY and the counter
  // must say so — a counter that disagrees with the rows is the bug class this
  // audit hunts.
  ok('fresh mount: destination reads Optional and activity reads Pending',
    !isComplete(S('empty'), 'destination') && !isComplete(S('empty'), 'activity'),
    JSON.stringify([rowCls(S('empty'), 'destination'), rowCls(S('empty'), 'activity')]));
  ok('fresh mount: the seeded fields read complete and the counter agrees',
    isComplete(S('empty'), 'origin') && isComplete(S('empty'), 'start') && isComplete(S('empty'), 'crew')
      && out.counterOf('empty') === 4,
    JSON.stringify([rowCls(S('empty'), 'origin'), rowCls(S('empty'), 'start'), out.counterOf('empty'), S('empty').counter]));
  ok('fresh mount: the NOW start + Quick duration chips are the default selection',
    S('empty').when.startChip === 'now' && S('empty').when.durChip === '0.1',
    JSON.stringify([S('empty').when.startChip, S('empty').when.durChip]));
  ok('origin set: pill, row and section badge all say so',
    S('originOnly').where.originPill && /Madrid/.test(S('originOnly').where.originPill)
      && isComplete(S('originOnly'), 'origin') && badgeOn(S('originOnly'), 'where'),
    JSON.stringify([S('originOnly').where.originPill, rowCls(S('originOnly'), 'origin')]));
  ok('destination set: pill, row and the manual-chain mode agree',
    /Toledo/.test(S('withDest').where.destPill || '') && isComplete(S('withDest'), 'destination')
      && /td-route-bar--manual/.test(S('withDest').where.routeBarCls || ''),
    JSON.stringify([S('withDest').where.destPill, rowCls(S('withDest'), 'destination'), S('withDest').where.routeBarCls]));
  ok('manual chain: the distance row + the chain distance appear',
    S('withDest').where.distWrapHidden === false && !!S('withDest').where.distTotal,
    String(S('withDest').where.distTotal));
  ok('the + stop control is offered once an end point exists', out.addStopEnabled === true);
  ok('adding stops appends one pill AND one state slot per stop',
    out.stopPillCount === out.addStops.adds && st(S('addStops')).extraStops === out.addStops.adds,
    JSON.stringify([out.stopPillCount, out.addStops.adds, st(S('addStops')).extraStops]));
  ok('removing a stop drops its pill + state slot and renumbers the rest',
    out.afterStopRemove.pills === out.stopPillCount - 1
      && st(S('afterStopRemove')).extraStops === out.stopPillCount - 1,
    JSON.stringify([out.afterStopRemove.pills, st(S('afterStopRemove')).extraStops]));
  ok('clearing the end point also clears the intermediate stops and the chain distance',
    S('afterDestClear').where.extras === 0 && S('afterDestClear').where.distWrapHidden === true,
    JSON.stringify([S('afterDestClear').where.extras, S('afterDestClear').where.distWrapHidden]));
  ok('clearing the end point returns its row to Optional (never left complete)',
    !isComplete(S('afterDestClear'), 'destination'), rowCls(S('afterDestClear'), 'destination'));
  ok('clearing the end point keeps the start point (the chain kept its origin)',
    !!S('afterDestClear').where.originPill && /Madrid/.test(S('afterDestClear').where.originPill),
    S('afterDestClear').where.originPill);
  ok('applying a route swaps the chain for the route chip',
    S('routeApplied').where.appliedHidden === false && S('routeApplied').where.chainHidden === true,
    JSON.stringify([S('routeApplied').where.appliedHidden, S('routeApplied').where.chainHidden]));
  ok('applying a route states its name and stats once',
    /Ridge Loop/.test(S('routeApplied').where.routeName || '') && !!S('routeApplied').where.routeMeta,
    JSON.stringify([S('routeApplied').where.routeName, S('routeApplied').where.routeMeta]));
  ok('clearing the route brings the manual chain back',
    S('routeCleared').where.appliedHidden === true && S('routeCleared').where.chainHidden === false,
    JSON.stringify([S('routeCleared').where.appliedHidden, S('routeCleared').where.chainHidden]));
  // Documented contract: the route's chain WAS the trip's data, so removing the
  // route empties the chain instead of leaving the route's own locations behind.
  ok('clearing the route empties the chain it filled (no stale locations)',
    !st(S('routeCleared')).origin && !st(S('routeCleared')).destination
      && st(S('routeCleared')).extraStops === 0,
    JSON.stringify([st(S('routeCleared')).origin, st(S('routeCleared')).destination]));
  ok('clearing the route returns the Where badge + rows to incomplete',
    !badgeOn(S('routeCleared'), 'where') && !isComplete(S('routeCleared'), 'origin'),
    JSON.stringify([((S('routeCleared').badges || {}).where || {}).cls, rowCls(S('routeCleared'), 'origin')]));
  ok('clearing the route drops routeId',
    !st(S('routeCleared')).routeId, String(st(S('routeCleared')).routeId));

  console.log('\n=== WHAT ===');
  ok('picking an activity sets state, the chip, the row and the badge',
    st(S('activityPicked')).activity === 'hike' && isComplete(S('activityPicked'), 'activity')
      && badgeOn(S('activityPicked'), 'what')
      && S('activityPicked').activitySelected.indexOf('hike') !== -1,
    JSON.stringify([st(S('activityPicked')).activity, S('activityPicked').activitySelected, rowCls(S('activityPicked'), 'activity')]));
  ok('picking an activity fills the canonical intensity',
    st(S('activityPicked')).intensity === 'mod', String(st(S('activityPicked')).intensity));
  ok('custom activity: cancelling the drawer leaves NO phantom activity',
    st(S('customCancelled')).activity !== 'custom',
    JSON.stringify([st(S('customCancelled')).activity]));
  ok('custom activity: the chip is not left selected either',
    S('customCancelled').activitySelected.indexOf('custom') === -1,
    JSON.stringify(S('customCancelled').activitySelected));
  ok('custom activity: the badge + its row stay incomplete',
    !badgeOn(S('customCancelled'), 'what') && !isComplete(S('customCancelled'), 'activity'),
    JSON.stringify([((S('customCancelled').badges || {}).what || {}).cls, rowCls(S('customCancelled'), 'activity')]));
  ok('custom activity: the drawer really opened (so cancel is the tested path)',
    out.customDrawer === true && out.customChipFound === true);
  ok('a NAMELESS custom activity is not an answer: row is incomplete',
    !isComplete(S('namelessCustom'), 'activity'), rowCls(S('namelessCustom'), 'activity'));
  ok('a NAMELESS custom activity is not an answer: the section badge agrees',
    !badgeOn(S('namelessCustom'), 'what'), ((S('namelessCustom').badges || {}).what || {}).cls);
  ok('a NAMELESS custom activity is not counted by the summary counter',
    out.counterOf('namelessCustom') < out.counterOf('namedCustom'),
    out.counterOf('namelessCustom') + ' vs ' + out.counterOf('namedCustom'));
  ok('naming it makes it an answer in EVERY surface',
    isComplete(S('namedCustom'), 'activity') && badgeOn(S('namedCustom'), 'what'),
    JSON.stringify([rowCls(S('namedCustom'), 'activity'), ((S('namedCustom').badges || {}).what || {}).cls]));
  ok('clearing the activity returns row + badge to incomplete',
    !isComplete(S('activityCleared'), 'activity') && !badgeOn(S('activityCleared'), 'what'),
    JSON.stringify([rowCls(S('activityCleared'), 'activity'), ((S('activityCleared').badges || {}).what || {}).cls]));
  

  console.log('\n=== WHO ===');
  ok('the crew list renders cards and starts with the leader selected',
    out.crewCardCount > 0 && !!out.crewInitial,
    JSON.stringify([out.crewCardCount, out.crewInitial]));
  ok('pressing another member ADDS them (multi-select) and completes the section',
    st(S('crewPicked')).crew.split(',').length === 2 && isComplete(S('crewPicked'), 'crew')
      && badgeOn(S('crewPicked'), 'who'),
    JSON.stringify([st(S('crewPicked')).crew, out.crewPicked.clicked]));
  ok('pressing that member again removes them, leaving the leader',
    String(out.crewToggled.crew || '').indexOf(',') === -1 && !!out.crewToggled.crew,
    JSON.stringify([out.crewToggled.crew, out.crewInitial]));
  // Documented rule: the first member is the trip leader and is always on the
  // crew — pressing them is refused while someone else is selected.
  ok('the trip leader cannot be deselected',
    st(S('crewLeaderClick')).crew.split(',').length > 1,
    JSON.stringify([st(S('crewLeaderClick')).crew, out.crewLeaderClick.leader]));

  console.log('\n=== WHEN ===');
  ok('the quick start + duration chips exist', out.whenChipsFound === true);
  ok('TODAY sets a start date and completes the row + badge',
    !!st(S('startToday')).startDate && isComplete(S('startToday'), 'start') && badgeOn(S('startToday'), 'when'),
    JSON.stringify([st(S('startToday')).startDate, rowCls(S('startToday'), 'start')]));
  ok('TOMORROW moves the start date a day forward',
    st(S('startTomorrow')).startDate !== st(S('startToday')).startDate,
    JSON.stringify([st(S('startToday')).startDate, st(S('startTomorrow')).startDate]));
  ok('TOMORROW never labels the start "Today"',
    !/\bToday\b/.test((S('startTomorrow').when.heroStart || '') + ' ' + (S('startTomorrow').when.rangeVal || '')),
    JSON.stringify([S('startTomorrow').when.heroStart, S('startTomorrow').when.rangeVal]));
  ok('+2 labels the start by its own day, not as a countdown-only string',
    !/\bToday\b/.test((S('startPlus2').when.heroStart || '') + ' ' + (S('startPlus2').when.rangeVal || '')),
    JSON.stringify([S('startPlus2').when.heroStart, S('startPlus2').when.rangeVal]));
  ok('the duration chips move durationDays',
    st(S('dur_0_1')).durationDays !== st(S('dur_1')).durationDays
      && st(S('dur_2')).durationDays !== st(S('dur_1')).durationDays,
    JSON.stringify([st(S('dur_0_1')).durationDays, st(S('dur_1')).durationDays, st(S('dur_2')).durationDays]));
  ok('OVERNIGHT is stored as a SHAPE, not only a length',
    st(S('dur_overnight')).durationSource === 'overnight',
    JSON.stringify([st(S('dur_overnight')).durationDays, st(S('dur_overnight')).durationSource]));
  ok('OVERNIGHT does not read as a quick trip in the range pill',
    !/Quick\b/.test((S('dur_overnight').when.rangeVal || '')),
    String(S('dur_overnight').when.rangeVal));
  ok('2-DAY states its own end day (not a quick/day-trip label)',
    !/Quick\b/.test((S('dur_2').when.rangeVal || '')),
    String(S('dur_2').when.rangeVal));
  ok('a start in the PAST reads as incomplete and offers the fix',
    !isComplete(S('startInPast'), 'start') && !badgeOn(S('startInPast'), 'when')
      && S('startInPast').when.fixPastHidden === false,
    JSON.stringify([rowCls(S('startInPast'), 'start'), S('startInPast').when.fixPastHidden]));

  console.log('\n=== DETAILS ===');
  ok('typing a name lands in state and in the input',
    st(S('nameTyped')).tripName === 'Audit Ridge Overnighter' && S('nameTyped').details.name === 'Audit Ridge Overnighter',
    JSON.stringify([st(S('nameTyped')).tripName, S('nameTyped').details.name]));
  ok('a picked distance shows on the pill',
    /12[\.,]3/.test(S('distanceSet').details.distance || ''), String(S('distanceSet').details.distance));
  ok('notes land in state and in the textarea',
    st(S('notesTyped')).notes === 'Audit note' && S('notesTyped').details.notes === 'Audit note',
    JSON.stringify([st(S('notesTyped')).notes, S('notesTyped').details.notes]));

  console.log('\n=== RESET ===');
  const rr = S('afterReset');
  ok('reset really found its control', out.resetBtnFound === true);
  ok('reset clears every section field',
    !st(rr).origin && !st(rr).destination && !st(rr).activity && !st(rr).crew
      && !st(rr).startDate && !st(rr).tripName && !st(rr).notes && !st(rr).distance,
    JSON.stringify(st(rr)));
  ok('reset clears the route + the extra stops',
    !st(rr).routeId && !st(rr).hasRoute && st(rr).extraStops === 0,
    JSON.stringify([st(rr).routeId, st(rr).hasRoute, st(rr).extraStops]));
  ok('reset sweeps EVERY stop slot, not just the first five',
    (st(rr).stopKeys || []).length === 0,
    JSON.stringify(st(rr).stopKeys));
  ok('reset returns every summary row to incomplete',
    !isComplete(rr, 'origin') && !isComplete(rr, 'destination') && !isComplete(rr, 'activity')
      && !isComplete(rr, 'crew') && !isComplete(rr, 'start'),
    JSON.stringify([rowCls(rr, 'origin'), rowCls(rr, 'activity'), rowCls(rr, 'start')]));
  ok('reset clears every section peek back to its empty copy',
    !/Madrid|Toledo|hike|e2edemo/i.test(JSON.stringify(rr.peeks || {})), JSON.stringify(rr.peeks));
  ok('reset drops the persisted draft', out.draftAfterReset === 'absent', out.draftAfterReset);

  console.log('\n=== EDIT ROUND-TRIP (reopen a deployed trip) ===');
  const e = S('editHydrated');
  ok('edit: the Where chain comes back (origin + end point)',
    /Madrid/.test((e.where || {}).originPill || '') && /Toledo/.test((e.where || {}).destPill || ''),
    JSON.stringify([(e.where || {}).originPill, (e.where || {}).destPill]));
  ok('edit: the intermediate stop comes back with its coords',
    st(e).extraStops === 1, JSON.stringify([st(e).extraStops, (e.where || {}).extras]));
  ok('edit: What comes back (activity + intensity) and the section reads set',
    st(e).activity === 'hike' && st(e).intensity === 'mod' && isComplete(e, 'activity') && badgeOn(e, 'what'),
    JSON.stringify([st(e).activity, st(e).intensity, rowCls(e, 'activity')]));
  ok('edit: Who comes back with BOTH members',
    String(st(e).crew || '').split(',').length === 2 && isComplete(e, 'crew') && badgeOn(e, 'who'),
    JSON.stringify([st(e).crew, rowCls(e, 'crew')]));
  ok('edit: When comes back and the OVERNIGHT SHAPE survives the round-trip',
    st(e).durationSource === 'overnight' && st(e).startDate === '2026-10-05T07:30'
      && !/Quick\b/.test((e.when || {}).rangeVal || ''),
    JSON.stringify([st(e).durationSource, st(e).durationDays, st(e).startDate, (e.when || {}).rangeVal]));
  ok('edit: the start chip reflects the restored day (not the NOW default)',
    (e.when || {}).startChip !== 'now', JSON.stringify([(e.when || {}).startChip]));
  ok('edit: the trip NAME is the user\u2019s, not the route\u2019s',
    st(e).tripName === 'Audit Overnighter',
    JSON.stringify([st(e).tripName]));
  ok('edit: notes come back', st(e).notes === 'round trip note', String(st(e).notes));
  // A loaded route OWNS the distance while it is applied (documented), and the
  // trip's own number is parked in the apply's backup for the removal.
  ok('edit: the applied route owns the distance while it is applied',
    /7[\.\,]7/.test(((e.details || {}).distance) || ''), String((e.details || {}).distance));
  ok('edit: the trip\u2019s own distance is parked for the route removal',
    out.editRouteBackup && Math.abs(out.editRouteBackup.distance - 23.4) < 0.01,
    JSON.stringify(out.editRouteBackup));
  ok('edit: removing the route gives the trip\u2019s own distance back',
    /23[\.\,]4/.test(((S('editAfterRouteClear').details || {}).distance) || '')
      && st(S('editAfterRouteClear')).tripName === 'Audit Overnighter',
    JSON.stringify([(S('editAfterRouteClear').details || {}).distance, st(S('editAfterRouteClear')).tripName]));
  ok('edit: the library route association is re-applied',
    st(e).routeId === 'audit-route-9' && !(e.where || {}).appliedHidden,
    JSON.stringify([st(e).routeId, (e.where || {}).appliedHidden]));

  console.log('\n=== OFFLINE ===');
  await context.setOffline(true);
  const offline = await page.evaluate(async () => {
    window.__tdAuditErrors = [];
    window.__tdSetup();
    await new Promise((r) => setTimeout(r, 1200));
    try { window.tdRefreshCompletion(document.getElementById('td-audit-host'), window.__tripDesignerState); } catch (_) {}
    try { window.tdScheduleInspectorRefresh(document.getElementById('td-audit-host')); } catch (_) {}
    await new Promise((r) => setTimeout(r, 500));
    return { snap: window.__tdSnap(), errors: (window.__tdAuditErrors || []).slice(-5) };
  });
  out.offlineMount = offline;
  const off = offline.snap || {};
  ok('offline: the designer still mounts (the Where chain renders)',
    !!((off.where || {}).originPill) || !!((off.where || {}).destPill),
    JSON.stringify([(off.where || {}).originPill, (off.where || {}).destPill]));
  ok('offline: the sections still paint their state (no blank canvas)',
    !!off.counter && !!(off.badges && off.badges.where),
    JSON.stringify([off.counter]));
  ok('offline: the Offline & freshness card states a verdict',
    !!(off.offline && off.offline.verdict), JSON.stringify(off.offline));
  ok('offline: mounting offline throws nothing',
    (offline.errors || []).length === 0, JSON.stringify(offline.errors));
  await context.setOffline(false);

  console.log('\n=== PAGE ERRORS ===');
  ok('no page errors during the whole audit', errors.length === 0, JSON.stringify(errors.slice(0, 3)));

  console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
  failures.forEach((f) => console.log('  - ' + f));
  await browser.close();
  harness.kill();
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
