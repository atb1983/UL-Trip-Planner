/**
 * js/route-live.tests.js — the full map's ON-ROUTE HUD (js/route-live.mjs).
 * ========================================================================
 * Pure Node. Run: node js/route-live.tests.js
 *
 * The module is one ES module with no imports, so the harness drops the
 * `export ` keywords and evaluates it in this realm — the functions become
 * globals here, exactly as `stripEsmKeywords` leaves them for a classic include.
 * The DOM half is exercised against a few fake elements: what matters is WHICH
 * seam a press reaches (the one check-in writer, the map centre, the follow
 * flag), not how a browser lays the HUD out.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC_PATH = path.join(__dirname, 'route-live.mjs');
const SRC = fs.readFileSync(SRC_PATH, 'utf8');

vm.runInThisContext(SRC.replace(/\bexport function /g, 'function '), { filename: 'route-live.mjs' });

let passed = 0;
let failed = 0;
function run(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e && e.message)); }
}

/* ── fake DOM ─────────────────────────────────────────────────────────── */
function fakeEl(label) {
  return {
    label: label || '',
    textContent: '',
    innerHTML: '',
    hidden: false,
    disabled: false,
    style: {},
    attrs: {},
    listeners: {},
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'hidden') this.hidden = true;
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
    fire(t, ev) { (this.listeners[t] || []).forEach((fn) => fn(ev || { target: this })); },
    click() { this.fire('click', { target: this }); },
    appendChild() {},
    closest() { return null; }
  };
}
function fakeRoot() {
  const map = Object.create(null);
  const root = fakeEl('root');
  root.querySelector = function (sel) {
    if (!map[sel]) map[sel] = fakeEl(sel);
    return map[sel];
  };
  return { root, map };
}

const WAYPOINTS = [
  { name: 'Salida', lat: 38.98, lon: -3.93 },
  { name: 'Miguelturra', lat: 38.95, lon: -3.89 },
  { name: 'Ciudad Real', lat: 38.98, lon: -3.92 }
];
const NOW = 1700000000000;

function progressStub(over) {
  return Object.assign({
    ok: true,
    total: 3,
    completedCount: 1,
    next: { index: 1, name: 'Miguelturra' },
    doneKm: 1.5,
    remainingKm: 3.2,
    complete: false
  }, over || {});
}

/* ── pure arithmetic ──────────────────────────────────────────────────── */
run('distance: one degree of latitude is ~111 km', () => {
  const m = routeLiveDistanceM({ lat: 38, lon: -3 }, { lat: 39, lon: -3 });
  assert.ok(m > 110000 && m < 112000, 'got ' + m);
});

run('distance: no fix means null, never a fabricated zero', () => {
  assert.strictEqual(routeLiveDistanceM(null, { lat: 1, lon: 1 }), null);
  assert.strictEqual(routeLiveDistanceM({ lat: 'x', lon: 1 }, { lat: 1, lon: 1 }), null);
});

run('bearing/arrow: north is ↑, east is →, and a heading rotates it', () => {
  assert.strictEqual(routeLiveArrow(0), '↑');
  assert.strictEqual(routeLiveArrow(90), '→');
  assert.strictEqual(routeLiveArrow(180), '↓');
  // Facing east, a stop to the north is on your left.
  assert.strictEqual(routeLiveArrow(0, 90), '←');
});

run('model: elapsed, measured pace, ETA and distance to the next stop', () => {
  const m = routeLiveModel({
    waypoints: WAYPOINTS,
    progress: progressStub(),
    userPos: { lat: 38.955, lon: -3.895 },
    nowMs: NOW,
    tripStartMs: NOW - 3600000
  });
  assert.strictEqual(m.ok, true);
  assert.strictEqual(m.elapsedMs, 3600000, 'elapsed is the trip clock');
  assert.ok(Math.abs(m.paceKph - 1.5) < 0.01, 'pace is distance actually covered: ' + m.paceKph);
  assert.strictEqual(m.next.name, 'Miguelturra');
  assert.ok(m.toNextM > 0 && m.toNextM < 2000, 'next stop is ~600 m away, got ' + m.toNextM);
  assert.ok(m.arrow !== '', 'a fix and a stop give a direction');
  assert.ok(m.remainingMin > 0, 'remaining time comes from the pace');
  assert.strictEqual(m.etaMs, NOW + m.remainingMin * 60000);
});

run('model: no progress = not ok, and nothing invented', () => {
  const m = routeLiveModel({ waypoints: WAYPOINTS, progress: null });
  assert.strictEqual(m.ok, false);
  assert.strictEqual(m.remainingKm, null);
  assert.strictEqual(m.etaMs, null);
  assert.strictEqual(m.next, null);
});

run('model: an early walk still gets an ETA from the PLAN pace, but not a fake pace', () => {
  const m = routeLiveModel({
    waypoints: WAYPOINTS,
    progress: progressStub({ doneKm: 0, remainingKm: 4 }),
    nowMs: NOW,
    tripStartMs: NOW - 120000,
    planKm: 8,
    planMin: 120
  });
  assert.strictEqual(m.paceKph, null, 'no distance covered is no measured pace');
  assert.strictEqual(m.remainingMin, 60, 'the plan rate fills the ETA only');
});

run('model: complete route keeps the total but offers no next stop', () => {
  const m = routeLiveModel({
    waypoints: WAYPOINTS,
    progress: progressStub({ complete: true, next: null, remainingKm: 0, completedCount: 3 })
  });
  assert.strictEqual(m.complete, true);
  assert.strictEqual(m.next, null);
  assert.strictEqual(m.checked, 3);
});

/* ── labels ───────────────────────────────────────────────────────────── */
run('labels: durations, distances and the arrival clock', () => {
  // The trip clock spells out minutes: "32 m" beside "Quedan 6,8 km" was read
  // as 32 METRES (screenshot).
  assert.strictEqual(routeLiveElapsedLabel(0), '1 min');
  assert.strictEqual(routeLiveElapsedLabel(32000), '1 min');
  assert.strictEqual(routeLiveElapsedLabel(32 * 60000), '32 min');
  assert.strictEqual(routeLiveElapsedLabel(65 * 60000), '1 h 05 min');
  assert.strictEqual(routeLiveElapsedLabel(120 * 60000), '2 h');
  assert.strictEqual(routeLiveDurationLabel(0), '0 m');
  assert.strictEqual(routeLiveDurationLabel(48 * 60000), '48 m');
  assert.strictEqual(routeLiveDurationLabel(82 * 60000), '1 h 22 m');
  assert.strictEqual(routeLiveDurationLabel(120 * 60000), '2 h');
  assert.strictEqual(routeLiveDistanceLabel(640), '640 m');
  assert.strictEqual(routeLiveDistanceLabel(999), '999 m');
  // Round to the metre BEFORE choosing the unit: 999.6 m printed as "1000 m".
  assert.strictEqual(routeLiveDistanceLabel(999.6), '1,0 km');
  assert.strictEqual(routeLiveDistanceLabel(3450), '3,5 km');
  const eta = new Date(2026, 10, 28, 18, 5, 0).getTime();
  assert.strictEqual(routeLiveClockLabel(eta), '18:05');
  assert.strictEqual(routeLiveClockLabel(null), '');
});

/* ── markup ───────────────────────────────────────────────────────────── */
run('markup: every live value has a hook, and the current stop is drawn ONCE', () => {
  const t = (k, fb) => fb;   // English fallbacks are the source strings
  const html = routeLiveHudHtml(t);
  ['elapsed', 'pace', 'eta', 'remaining', 'follow', 'stops', 'pois', 'undo', 'status', 'collapse']
    .forEach((hook) => assert.ok(html.includes('data-rl-' + hook), 'missing hook ' + hook));
  // ONE surface for the stop being walked to (user report: the "next stop" card
  // and row 1 of the list named the same stop and offered two Registrar
  // buttons).
  assert.ok(!html.includes('rl-next'), 'no second "next stop" block above the list');
  assert.ok(!html.includes('data-rl-checkin'), 'no second check-in beside the list');
  assert.ok(html.includes('aria-pressed="false"'), 'follow is a toggle with a state');
  assert.ok(html.includes('aria-live="polite"'), 'check-in result is announced');
  assert.ok(html.includes('role="status"'));
  // Two groups, not six siblings: the four numbers share one grid and the two
  // map controls share one divided cluster, so the row can distribute instead
  // of sizing itself to the translations (user request: "a bit more compact and
  // better distributed").
  const top = html.slice(html.indexOf('class="rl-top"'), html.indexOf('data-rl-stops'));
  assert.ok(/\.rl-stats/.test(routeLiveCss()), 'the numbers are their own group');
  assert.ok(top.includes('class="rl-actions"'), 'the controls are their own group');
  const actions = top.slice(top.indexOf('class="rl-actions"'));
  assert.ok(actions.includes('data-rl-follow') && actions.includes('data-rl-collapse'),
    'both map controls live inside the actions cluster');
});

run('css: 44px touch targets and a reduced-motion branch', () => {
  const css = routeLiveCss();
  assert.ok(css.includes('min-height:44px'));
  assert.ok(css.includes('prefers-reduced-motion'));
  assert.ok(css.includes('.rl-host{position:absolute'));
  // One cell for state + distance: the current row (state, km, action) used to
  // overflow its four tracks and wrap its button onto a second line.
  assert.ok(css.includes('.rl-stop-meta{display:flex'), 'the row meta is one cell');
  // The place chips are ONE line: they never wrap, and the row only lets them
  // share the width (ellipsising) once it has been switched to the two-chip
  // tight layout.
  assert.ok(css.includes('.rl-pois{display:flex;flex-wrap:nowrap'), 'the chip row never wraps');
  assert.ok(css.includes('.rl-pois[data-rl-pois-tight="1"] .rl-poi{flex:0 1 auto}'),
    'sharing the width is opt-in, so the three-chip row can be measured');
});

run('css: the HUD floats over the MAP only, above Leaflet, off the details strip', () => {
  const css = routeLiveCss();
  // It used to be anchored to the panel, which put it on top of the route
  // details / elevation profile at the bottom (user report: "are overlapping").
  assert.ok(/z-index:1100/.test(css), 'above Leaflet panes (<=1000) in the map stacking context');
  assert.ok(/bottom:22px/.test(css), 'the attribution line stays readable under it');
  assert.ok(/max-height:calc\(100% - 22px\)/.test(css), 'a long stop list scrolls inside the map');
  assert.ok(!/min-width: 900px/.test(css), 'the sidebar clamp went with the panel anchor');
});

/* ── wiring ───────────────────────────────────────────────────────────── */
run('wiring: the ONE Registrar reaches the check-in seam for the current stop', () => {
  const { root, map } = fakeRoot();
  const calls = [];
  const hud = attachRouteLiveHud({
    root: root,
    tickMs: 0,
    document: null,
    getState: () => ({
      waypoints: WAYPOINTS,
      progress: progressStub(),
      stopIds: ['wp-0', 'wp-1', 'wp-2'],
      stopNames: ['Salida', 'Miguelturra', 'Ciudad Real'],
      tripStartMs: NOW - 3600000,
      planKm: 5,
      planMin: 100
    }),
    now: () => NOW,
    onCheckIn: (target) => { calls.push(target); return { ok: true }; }
  });
  assert.ok(hud, 'the HUD mounts');
  assert.strictEqual(map['[data-rl-elapsed]'].textContent, '1 h');
  // The row is the only action, and rows are re-painted, so it is delegated:
  // drive it the way a browser does.
  const btn = fakeEl('row');
  btn.getAttribute = (k) => (k === 'data-rl-stop-checkin' ? '1' : null);
  btn.closest = (sel) => (sel === '[data-rl-stop-checkin]' ? btn : null);
  root.fire('click', { target: btn });
  assert.strictEqual(calls.length, 1);
  assert.deepStrictEqual(calls[0], { kind: 'stop', index: 1, name: 'Miguelturra' });
  assert.strictEqual(map['[data-rl-status]'].textContent, '✓ Checked in');
  hud.destroy();
});

run('wiring: follow is a toggle that centres the map and wakes the screen', () => {
  const { root, map } = fakeRoot();
  const centres = [];
  let wakeAsked = 0;
  const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { wakeLock: { request: () => { wakeAsked++; return Promise.resolve({ release() {} }); } } }
  });
  try {
    const hud = attachRouteLiveHud({
      root: root,
      tickMs: 0,
      document: null,
      getState: () => ({
        waypoints: WAYPOINTS,
        progress: progressStub(),
        userPos: { lat: 38.955, lon: -3.895 },
        tripStartMs: NOW - 60000
      }),
      now: () => NOW,
      onCenter: (p) => centres.push(p),
      onCheckIn: () => ({ ok: true })
    });
    assert.strictEqual(hud.isFollowing(), false);
    map['[data-rl-follow]'].click();
    assert.strictEqual(hud.isFollowing(), true);
    assert.strictEqual(map['[data-rl-follow]'].attrs['aria-pressed'], 'true');
    assert.ok(centres.length >= 1, 'switching follow on centres on the fix');
    assert.ok(wakeAsked >= 1, 'and asks for a screen wake lock');
    map['[data-rl-follow]'].click();
    assert.strictEqual(hud.isFollowing(), false);
    assert.strictEqual(map['[data-rl-follow]'].attrs['aria-pressed'], 'false');
    hud.destroy();
  } finally {
    if (navDesc) Object.defineProperty(globalThis, 'navigator', navDesc);
    else delete globalThis.navigator;
  }
});

run('wiring: a place chip centres the map and never checks anything in', () => {
  const { root } = fakeRoot();
  const calls = [];
  const centres = [];
  const stopBtn = fakeEl('stop-poi');
  stopBtn.getAttribute = (k) => (k === 'data-rl-poi' ? '0' : null);
  stopBtn.closest = (sel) => (sel === '[data-rl-poi]' ? stopBtn : null);
  const placebtn = fakeEl('place-poi');
  placebtn.getAttribute = (k) => (k === 'data-rl-poi' ? '1' : null);
  placebtn.closest = (sel) => (sel === '[data-rl-poi]' ? placebtn : null);
  const state = {
    waypoints: WAYPOINTS,
    progress: progressStub(),
    tripStartMs: NOW - 60000,
    pois: [
      { kind: 'resupply', stopIndex: 2, name: 'Súper Centro' },
      { kind: 'poi', id: 'fuente-plaza', name: 'Fuente', lat: 38.9, lon: -3.9 }
    ]
  };
  const hud = attachRouteLiveHud({
    root: root,
    tickMs: 0,
    document: null,
    getState: () => state,
    now: () => NOW,
    onCheckIn: (t) => { calls.push(t); return { ok: true }; },
    onCenter: (p) => { centres.push(p); }
  });
  // User request: tapping the POI centres the map on it — it is a map control,
  // not a record. Logging a place stays in the place's own details.
  root.fire('click', { target: placebtn });
  assert.deepStrictEqual(centres, [{ lat: 38.9, lon: -3.9 }],
    'the chip centres the map on its pin');
  assert.strictEqual(calls.length, 0, 'and writes no check-in');
  // A route stop can only reach this path from a stale chip; it still logs.
  root.fire('click', { target: stopBtn });
  assert.deepStrictEqual(calls[0], { kind: 'stop', index: 2, name: 'Súper Centro' });
  hud.destroy();
});

run('i18n: every route-live string exists in English AND Spanish', () => {
  const dict = fs.readFileSync(path.join(__dirname, 'i18n-dict.mjs'), 'utf8');
  const keys = ['elapsed', 'pace', 'eta', 'remaining', 'follow', 'following', 'followAria',
    'checkIn', 'checkInAria', 'checkInPlace', 'centerOnPlace', 'collapse', 'expand',
    'nextStop', 'etaIn', 'backToStart',
    'complete', 'noFix', 'noRoute', 'checkedIn', 'checkInFailed'];
  keys.forEach((k) => {
    const hits = dict.split("'at.routeLive." + k + "':").length - 1;
    assert.strictEqual(hits, 2, k + ' needs one entry per locale (found ' + hits + ')');
  });
});

/* ── the live pace, the place chips and take-back ─────────────────────── */
run('model: the GPS track is the pace, so a walker with no check-in still moves', () => {
  const base = {
    waypoints: WAYPOINTS,
    progress: progressStub({ doneKm: 0 }),
    nowMs: NOW,
    tripStartMs: NOW - 20 * 60000
  };
  const noTrack = routeLiveModel(base);
  assert.strictEqual(noTrack.paceKph, null, 'nothing measured is no number');
  assert.strictEqual(noTrack.etaMs, null, 'and no plan rate means no ETA either');
  const walking = routeLiveModel(Object.assign({ walkedM: 1200, walkedMs: 18 * 60000 }, base));
  assert.ok(Math.abs(walking.paceKph - 4) < 0.05, 'track pace is distance over time (got ' + walking.paceKph + ')');
  assert.strictEqual(walking.paceFrom, 'track');
  assert.ok(walking.remainingMin > 0 && walking.etaMs > NOW, 'so the ETA exists and advances');
  const stillStanding = routeLiveModel(Object.assign({ walkedM: 9, walkedMs: 18 * 60000 }, base));
  assert.strictEqual(stillStanding.paceKph, null, 'jitter-sized movement is not a pace');
});

run('layout: the card folds and remembers it', () => {
  const { root, map } = fakeRoot();
  const saved = [];
  const prev = globalThis.window;
  globalThis.window = {
    TripDialedStorage: { get: () => null, set: (k, v) => saved.push({ k, v }) },
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  try {
    const hud = attachRouteLiveHud({
      root: root,
      doc: null,
      document: { addEventListener: () => {}, removeEventListener: () => {} },
      tickMs: 0,
      now: () => NOW,
      getState: () => ({ waypoints: WAYPOINTS, progress: progressStub(), tripStartMs: NOW - 60000 })
    });
    const hudEl = map['[data-rl-hud]'];
    const collapse = map['[data-rl-collapse]'];
    assert.ok(collapse, 'the card carries a fold toggle');
    assert.ok(!map['[data-rl-grip]'], 'the drag grip is gone');

    assert.strictEqual(hudEl.getAttribute('data-rl-collapsed'), '0', 'open to begin with');
    assert.strictEqual(collapse.getAttribute('aria-expanded'), 'true');
    collapse.fire('click', { target: collapse });
    assert.strictEqual(hudEl.getAttribute('data-rl-collapsed'), '1', 'the fold hides the list');
    assert.strictEqual(collapse.getAttribute('aria-expanded'), 'false', 'and says so');
    assert.strictEqual(saved[saved.length - 1].v.collapsed, true, 'the fold is remembered');
    collapse.fire('click', { target: collapse });
    assert.strictEqual(hudEl.getAttribute('data-rl-collapsed'), '0', 'and opens again');

    hud.destroy();
  } finally {
    if (prev === undefined) delete globalThis.window;
    else globalThis.window = prev;
  }
});

run('handle: the HUD exposes the node it lives in, so a host can spot a stale one', () => {
  const { root } = fakeRoot();
  const hud = attachRouteLiveHud({ root: root, tickMs: 0, document: null, now: () => NOW });
  assert.strictEqual(hud.root, root,
    'a replaced card can tell its HUD is detached instead of re-rendering into nothing');
  hud.destroy();
});

run("status: an action result yields to the walk's own condition", () => {
  const { root, map } = fakeRoot();
  let clock = NOW;
  const hud = attachRouteLiveHud({
    root: root,
    tickMs: 0,
    document: null,
    now: () => clock,
    getState: () => ({
      waypoints: WAYPOINTS,
      progress: progressStub(),
      stopIds: ['wp-0', 'wp-1', 'wp-2'],
      stopNames: ['Salida', 'Miguelturra', 'Ciudad Real'],
      tripStartMs: NOW - 60000
    }),
    onCheckIn: () => ({ ok: true })
  });
  assert.strictEqual(map['[data-rl-status]'].textContent, 'Waiting for a GPS fix…',
    'with no fix the line says so');
  const pressRow = fakeEl('row');
  pressRow.getAttribute = (k) => (k === 'data-rl-stop-checkin' ? '1' : null);
  pressRow.closest = (sel) => (sel === '[data-rl-stop-checkin]' ? pressRow : null);
  root.fire('click', { target: pressRow });
  assert.strictEqual(map['[data-rl-status]'].textContent, '✓ Checked in', 'a press is confirmed');
  // The confirmation must not freeze the line: the same mount has to be able to
  // say "waiting for a fix" again, which it could not before the expiry.
  clock += 7000;
  hud.render();
  assert.strictEqual(map['[data-rl-status]'].textContent, 'Waiting for a GPS fix…',
    'the action result yields after a few seconds');
  hud.destroy();
});

run('model: an unmeasured pace is not a stopped walk', () => {
  const base = {
    waypoints: WAYPOINTS,
    progress: progressStub({ doneKm: 0 }),
    nowMs: NOW,
    tripStartMs: NOW - 60000,
    planKm: 5,
    planMin: 100
  };
  // GpsTrail says `null` when it has nothing to measure and 0 when the walker is
  // standing still. Collapsing the two (Number(null) === 0) printed "Stopped" for
  // a walk just starting and dropped the ETA the plan pace could still give.
  const unknown = routeLiveModel(Object.assign({ paceKph: null }, base));
  assert.strictEqual(unknown.paceKph, null, 'nothing measured is NOT zero');
  assert.strictEqual(unknown.paceFrom, null);
  assert.ok(unknown.remainingMin > 0, 'and the plan pace still supplies an ETA');
  const stopped = routeLiveModel(Object.assign({ paceKph: 0 }, base));
  assert.strictEqual(stopped.paceKph, 0, 'a measured standstill IS zero');
  assert.strictEqual(stopped.paceFrom, 'gps');
});

run('model: the caller states the pace, so the HUD and the footer cannot disagree', () => {
  const base = {
    waypoints: WAYPOINTS,
    progress: progressStub({ doneKm: 0 }),
    nowMs: NOW,
    tripStartMs: NOW - 60 * 60000
  };
  // GpsTrail's 3-minute window is the one owner of "how fast am I going now".
  // The HUD's own track is a session AVERAGE, so after a long pause the two
  // surfaces used to state different speeds for the same walk.
  const given = routeLiveModel(Object.assign({ paceKph: 4.5, walkedM: 9000, walkedMs: 3600000 }, base));
  assert.strictEqual(given.paceKph, 4.5, 'the stated pace wins over the session average');
  assert.strictEqual(given.paceFrom, 'gps');
  const stopped = routeLiveModel(Object.assign({ paceKph: 0 }, base));
  assert.strictEqual(stopped.paceKph, 0, 'zero is a measurement, not an absence');
  assert.strictEqual(stopped.paceFrom, 'gps');
  const noSeam = routeLiveModel(Object.assign({ walkedM: 3600, walkedMs: 3600000 }, base));
  assert.ok(Math.abs(noSeam.paceKph - 3.6) < 0.05,
    'a host without GpsTrail still gets the track average (got ' + noSeam.paceKph + ')');
});

run('pace: the HUD reads GpsTrail, and says Stopped instead of "0,0 km/h"', () => {
  const { root, map } = fakeRoot();
  const prev = globalThis.window;
  let kph = 0;
  globalThis.window = { GpsTrail: { currentPaceKph: function () { return kph; } } };
  try {
    const hud = attachRouteLiveHud({
      root: root,
      tickMs: 0,
      document: null,
      now: () => NOW,
      getState: () => ({
        waypoints: WAYPOINTS,
        progress: progressStub(),
        tripStartMs: NOW - 3600000,
        planKm: 5,
        planMin: 100
      })
    });
    assert.strictEqual(map['[data-rl-pace]'].textContent, 'Stopped',
      'standing still is stated the same way the footer popover states it');
    kph = 4.26;
    hud.render();
    assert.strictEqual(map['[data-rl-pace]'].textContent, '4,3 km/h', 'and a walk states its measured pace');
    assert.strictEqual(map['[data-rl-pace]'].getAttribute('data-rl-pace-src'), 'gps',
      'the source of the number is on the element');
    hud.destroy();
  } finally {
    if (prev === undefined) delete globalThis.window;
    else globalThis.window = prev;
  }
});

run('places: only places beside the route are chips — a stop already owns a row', () => {
  const { root, map } = fakeRoot();
  const hud = attachRouteLiveHud({
    root: root,
    tickMs: 0,
    document: null,
    now: () => NOW,
    getState: () => ({
      waypoints: WAYPOINTS,
      progress: progressStub(),
      tripStartMs: NOW - 60000,
      userPos: { lat: 38.955, lon: -3.895 },
      pois: [
        { kind: 'resupply', stopIndex: 2, name: 'Súper Centro', lat: 38.98, lon: -3.92 },
        { kind: 'poi', name: 'Fuente', lat: 38.9401, lon: -3.8950, pointType: 'water' }
      ]
    }),
    placeIcon: (key, size) => '<svg data-type="' + key + '" width="' + size + '"></svg>',
    placeTint: (key) => (key === 'water' ? '#38bdf8' : '#a78bfa'),
    onCheckIn: () => ({ ok: true })
  });
  const html = map['[data-rl-pois]'].innerHTML;
  // Súper Centro is a ROUTE STOP (stopIndex 2): it has its own numbered row in
  // the ordered list, so a chip for it both duplicated the name and offered a
  // check-in the list said was still locked (screenshot).
  assert.ok(!html.includes('S\u00faper Centro'), 'a route stop is never repeated as a chip');
  assert.ok(html.includes('rl-poi--place'), 'a place beside the route is a chip');
  assert.ok(html.includes('data-rl-poi="1"'),
    'the chip keeps the index of its place in the caller\'s list, so a press logs the right one');
  assert.ok(html.includes('data-type="water"'), 'the place wears its canonical glyph');
  assert.ok(html.includes('--rl-tint:#38bdf8'), 'and its canonical tint');
  assert.ok(/rl-poi-dist">[\d,.]+\s?(m|km)</.test(html), 'each place states how far it is from the walker');
  assert.ok(!html.includes('{name}'), 'the label is interpolated, never a raw template');
  hud.destroy();
});

run('places: the chips stay on ONE line — three when they fit, two when they do not', () => {
  const { root, map } = fakeRoot();
  const many = [1, 2, 3, 4, 5].map((n) => ({
    kind: 'poi', name: 'Fuente ' + n, lat: 38.94 + n / 1000, lon: -3.895, pointType: 'water'
  }));
  const hud = attachRouteLiveHud({
    root: root, tickMs: 0, document: null, now: () => NOW,
    getState: () => ({
      waypoints: WAYPOINTS, progress: progressStub(), tripStartMs: NOW - 60000,
      userPos: { lat: 38.955, lon: -3.895 }, pois: many
    }),
    placeIcon: () => '<svg></svg>',
    placeTint: () => '#38bdf8',
    onCheckIn: () => ({ ok: true })
  });
  const row = map['[data-rl-pois]'];
  const chips = (html) => (html.match(/rl-poi--place/g) || []).length;
  // No layout to read in this harness: three is what it paints and what a real
  // HUD keeps whenever the row fits.
  assert.strictEqual(chips(row.innerHTML), 3, 'three places when the row has room');
  assert.ok(row.innerHTML.includes('See all 5 places'), 'the rest stay one tap away');
  // …and when three cannot share the line, two places plus the same See all.
  row.clientWidth = 300;
  row.scrollWidth = 900;
  hud.render();
  assert.strictEqual(chips(row.innerHTML), 2, 'two places when three would not fit on one line');
  assert.ok(row.innerHTML.includes('See all 5 places'), 'and the count still names every place');
  assert.strictEqual(row.attrs['data-rl-pois-tight'], '1',
    'the row is marked tight, so the two chips ellipsise instead of pushing it wider');
  hud.destroy();
});

run('undo: the last check-in is taken back through the caller seam', () => {
  const { root, map } = fakeRoot();
  let undos = 0;
  const hud = attachRouteLiveHud({
    root: root,
    tickMs: 0,
    document: null,
    now: () => NOW,
    getState: () => ({
      waypoints: WAYPOINTS,
      progress: progressStub({ completedCount: 2 }),
      tripStartMs: NOW - 60000,
      canUndo: true
    }),
    onCheckIn: () => ({ ok: true }),
    onUndo: () => { undos++; return true; }
  });
  assert.strictEqual(map['[data-rl-undo]'].hidden, false, 'a taken check-in offers take-back');
  map['[data-rl-undo]'].click();
  assert.strictEqual(undos, 1);
  assert.strictEqual(map['[data-rl-status]'].textContent, '↶ Check-in taken back');
  hud.destroy();
});

run('a thumbnail host hides the follow toggle it cannot honour', () => {
  const { root, map } = fakeRoot();
  const hud = attachRouteLiveHud({
    root: root,
    tickMs: 0,
    document: null,
    allowFollow: false,
    now: () => NOW,
    getState: () => ({ waypoints: WAYPOINTS, progress: progressStub() }),
    onCheckIn: () => ({ ok: true })
  });
  assert.strictEqual(map['[data-rl-follow]'].hidden, true);
  assert.strictEqual(hud.isFollowing(), false);
  hud.destroy();
});

/* ── the walk's order (one engine, one list) ──────────────────────────── */
run('stops: order and state come from the progress engine, not a second rule', () => {
  const m = routeLiveModel({
    waypoints: WAYPOINTS,
    progress: progressStub({ visitedIds: ['wp-0'], next: { index: 1, name: 'Miguelturra' } }),
    stopIds: ['wp-0', 'wp-1', 'wp-2'],
    stopNames: ['Salida', 'Miguelturra', 'Ciudadreal'],
    nowMs: NOW,
    tripStartMs: NOW - 60000
  });
  assert.deepStrictEqual(m.stops.map((s) => s.state), ['done', 'current', 'ahead']);
  assert.deepStrictEqual(m.stops.map((s) => s.name), ['Salida', 'Miguelturra', 'Ciudadreal']);
  assert.strictEqual(m.stops[2].locked, true, 'a stop behind the current one is locked, as on the card');
  assert.strictEqual(m.stops[1].locked, false);
  assert.strictEqual(m.lastDone, 0, 'only one row can offer take-back');
});

run('stops: the list is numbered, offers ONE check-in and says where the walk is', () => {
  const { root, map } = fakeRoot();
  const calls = [];
  const hud = attachRouteLiveHud({
    root: root,
    tickMs: 0,
    document: null,
    now: () => NOW,
    getState: () => ({
      waypoints: WAYPOINTS,
      progress: progressStub({ visitedIds: ['wp-0'], next: { index: 1, name: 'Miguelturra' } }),
      stopIds: ['wp-0', 'wp-1', 'wp-2'],
      stopNames: ['Salida', 'Miguelturra', 'Ciudadreal'],
      tripStartMs: NOW - 60000,
      userPos: { lat: 38.955, lon: -3.895 }
    }),
    onCheckIn: (t) => { calls.push(t); return { ok: true }; },
    onUndo: () => true
  });
  const html = map['[data-rl-stops]'].innerHTML;
  // The CURRENT row is the card (arrow instead of a number, distance, arrival),
  // so it is drawn once and only once.
  assert.ok(/rl-stop-idx rl-stop-idx--arrow" aria-hidden="true">[^<]+</.test(html),
    'the current row wears the direction arrow');
  assert.ok(html.includes('>1<') && html.includes('>3<'),
    'the numbered rows keep their order numbers (1 done, 3 still ahead)');
  assert.ok(!html.includes('>2<'),
    'the row being walked to spends its badge on the arrow, not on a number');
  assert.strictEqual((html.match(/data-rl-stop-checkin=/g) || []).length, 1,
    'only the stop the walk is heading to can be checked in');
  assert.strictEqual((html.match(/data-rl-stop-undo=/g) || []).length, 0,
    'take-back lives once, under the list, not on a row');
  assert.ok(html.includes('✓ Checked in'), 'a done stop says so');
  assert.ok(html.includes('Heading to'), 'and the current one names where the walk is going');
  assert.ok(html.includes('arrival in'), 'with when the walker gets there');
  // Pressing the current row logs THAT stop.
  const btn = fakeEl('row');
  btn.getAttribute = (k) => (k === 'data-rl-stop-checkin' ? '1' : null);
  btn.closest = (sel) => (sel === '[data-rl-stop-checkin]' ? btn : null);
  root.fire('click', { target: btn });
  assert.deepStrictEqual(calls[0], { kind: 'stop', index: 1, name: 'Miguelturra' });
  hud.destroy();
});

run('stops: a locked row press is a no-op', () => {
  const { root } = fakeRoot();
  const calls = [];
  const hud = attachRouteLiveHud({
    root: root,
    tickMs: 0,
    document: null,
    now: () => NOW,
    getState: () => ({
      waypoints: WAYPOINTS,
      progress: progressStub({ visitedIds: ['wp-0'], next: { index: 1 } }),
      stopIds: ['wp-0', 'wp-1', 'wp-2'],
      stopNames: ['Salida', 'Miguelturra', 'Ciudadreal']
    }),
    onCheckIn: (t) => { calls.push(t); return { ok: true }; }
  });
  const btn = fakeEl('row');
  btn.getAttribute = (k) => (k === 'data-rl-stop-checkin' ? '2' : null);
  btn.closest = (sel) => (sel === '[data-rl-stop-checkin]' ? btn : null);
  root.fire('click', { target: btn });
  assert.strictEqual(calls.length, 0, 'a later stop cannot be logged before the current one');
  hud.destroy();
});

run('wiring: See all presses the map\u2019s own POIs tab when the map is on screen', () => {
  // User report 2026-12-11: "fix see all". The chip used to call
  // globalShowPanel('map') and hope #mp-tab-pois existed 120 ms later; for the
  // Map panel that entry point does not mount it at all, and the timer is a
  // race. On a map that IS mounted the answer is its own tab.
  const prev = globalThis.window;
  const mounts = [];
  const shows = [];
  let tabPresses = 0;
  globalThis.window = {
    globalRightInspector: { mountPanel: (id, props, opts) => { mounts.push({ id, props, opts }); } },
    globalShowPanel: (id, props) => { shows.push({ id, props }); }
  };
  try {
    const { root } = fakeRoot();
    const hud = attachRouteLiveHud({
      root: root,
      tickMs: 0,
      document: { head: null, getElementById: (id) => (id === 'mp-tab-pois' ? { click() { tabPresses++; } } : null) },
      getState: () => ({ waypoints: WAYPOINTS, progress: progressStub(), tripStartMs: NOW - 60000 }),
      now: () => NOW
    });
    const btn = fakeEl('seeall');
    btn.closest = (sel) => (sel === '[data-rl-pois-all]' ? btn : null);
    root.fire('click', { target: btn });
    assert.strictEqual(tabPresses, 1, 'the mounted map\u2019s POIs tab is pressed');
    assert.strictEqual(mounts.length, 0, 'an on-screen map is not re-mounted');
    assert.strictEqual(shows.length, 0, 'and the shared-modal entry point is never used');
    hud.destroy();
  } finally {
    if (prev === undefined) delete globalThis.window; else globalThis.window = prev;
  }
});

run('wiring: See all mounts the Map panel on its POIs tab when no map is open', () => {
  const prev = globalThis.window;
  const mounts = [];
  const shows = [];
  globalThis.window = {
    globalRightInspector: { mountPanel: (id, props, opts) => { mounts.push({ id, props, opts }); } },
    globalShowPanel: (id, props) => { shows.push({ id, props }); }
  };
  try {
    // A HUD host with no map sidebar of its own (the Active Trip's canvas
    // preview): its root answers no tab, so the panel has to be mounted.
    const root = fakeEl('root');
    const hudEls = Object.create(null);
    root.querySelector = (sel) => (sel === '#mp-tab-pois'
      ? null
      : (hudEls[sel] = hudEls[sel] || fakeEl(sel)));
    const hud = attachRouteLiveHud({
      root: root,
      tickMs: 0,
      document: { head: null, getElementById: () => null },
      getState: () => ({ waypoints: WAYPOINTS, progress: progressStub(), tripStartMs: NOW - 60000 }),
      now: () => NOW
    });
    const btn = fakeEl('seeall');
    btn.closest = (sel) => (sel === '[data-rl-pois-all]' ? btn : null);
    root.fire('click', { target: btn });
    assert.strictEqual(mounts.length, 1, 'the press mounts the map panel');
    assert.strictEqual(mounts[0].id, 'map');
    assert.deepStrictEqual(mounts[0].props, { openTab: 'pois' }, 'with the POIs tab requested by its own contract');
    assert.deepStrictEqual(mounts[0].opts, { push: true, fullscreen: true }, 'drilled in through the nav stack, full screen');
    assert.strictEqual(shows.length, 0, 'the modal fallback is not used when the rail answers');
    hud.destroy();
  } finally {
    if (prev === undefined) delete globalThis.window; else globalThis.window = prev;
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
