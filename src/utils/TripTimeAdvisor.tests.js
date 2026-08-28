/**
 * src/utils/TripTimeAdvisor.tests.js — unit tests for the civil-twilight
 * helper additions (PR-TF.6).
 *
 * Covers:
 *   1. civilTwilightWindow — dawn/dusk endpoints relative to sunrise/sunset,
 *      offset scaling with the season, override support.
 *   2. civilTwilightCountdown — phase classification (dawn/day/dusk/night)
 *      for a fixed "now", plus mins-to-boundary and human label.
 *   3. Public API exposure (window + module export for the include pipeline).
 *
 * Run: node src/utils/TripTimeAdvisor.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// TripTimeAdvisor is a self-contained IIFE that attaches `window.TripTimeAdvisor`
// and `module.exports`. Node treats `.mjs` as ESM on require(), so load it
// through a vm sandbox (the same pattern as the js/*.tests.js modules) to
// exercise the include-pipeline contract and read the attached global.
function loadAdvisor() {
  const src = fs.readFileSync(path.join(__dirname, 'TripTimeAdvisor.mjs'), 'utf8');
  const win = { TripTimeAdvisor: undefined };
  const sb = {
    console: console,
    window: win,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { dispatchEvent() {} },
    module: { exports: {} },
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.TripTimeAdvisor;
}

const TripTimeAdvisor = loadAdvisor();

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } });
}
function assert(t, cond, msg) { t(cond, msg); }

// Fixed sun times for a deterministic day (minutes-from-midnight).
const SUN = { sunrise: 380, sunset: 1170 }; // 06:20 → 19:30

// Helper: build a Date for a given wall clock on a fixed day.
const DAY = new Date(2026, 6, 10); // 10 Jul 2026 (mid-summer → larger offset)
function at(hr, min) {
  const d = new Date(DAY);
  d.setHours(hr, min, 0, 0);
  return d;
}

// ── civilTwilightWindow ───────────────────────────────────────────
group('civilTwilightWindow: endpoints + overrides', (t) => {
  const win = TripTimeAdvisor.civilTwilightWindow(DAY, SUN);
  // With SUN override the offset is deterministic for the mid-summer date.
  assert(t, win.sunriseMinutes === 380 && win.sunsetMinutes === 1170, 'passes through sunrise/sunset');
  assert(t, win.dawnMinutes < 380, 'civil dawn precedes sunrise');
  assert(t, win.duskMinutes > 1170, 'civil dusk follows sunset');
  assert(t, win.duskMinutes - win.sunsetMinutes === win.sunriseMinutes - win.dawnMinutes,
    'dusk and dawn offsets are symmetric');
  // No override → falls back to the app's sine-model sun times.
  const win2 = TripTimeAdvisor.civilTwilightWindow(DAY);
  assert(t, typeof win2.sunriseMinutes === 'number' && typeof win2.duskMinutes === 'number',
    'works without an explicit sunTimes override');
  assert(t, win2.duskMinutes > win2.sunsetMinutes, 'dusk after sunset when auto-computed');
});

// ── civilTwilightCountdown phases ─────────────────────────────────
group('civilTwilightCountdown: phases at fixed times', (t) => {
  // 10:00 → full day, dusk 36-40 min after 19:30.
  const mid = TripTimeAdvisor.civilTwilightCountdown(at(10, 0), SUN);
  assert(t, mid.phase === 'day', '10:00 classifies as day');
  assert(t, typeof mid.minsToDusk === 'number' && mid.minsToDusk > 400, 'day reports mins to civil dusk');
  assert(t, /Civil twilight in/.test(mid.label), 'day label mentions upcoming twilight');

  // Just after sunset → civil dusk.
  const dusk = TripTimeAdvisor.civilTwilightCountdown(at(19, 50), SUN);
  assert(t, dusk.phase === 'dusk', '19:50 classifies as dusk');
  assert(t, dusk.minsToDusk > 0 && dusk.minsToDusk < 60, 'dusk reports remaining usable light');
  assert(t, /civil twilight/.test(dusk.label), 'dusk label mentions civil twilight');

  // Just before sunrise → civil dawn.
  const dawn = TripTimeAdvisor.civilTwilightCountdown(at(6, 5), SUN);
  assert(t, dawn.phase === 'dawn', '06:05 classifies as dawn');
  assert(t, /first light/.test(dawn.label), 'dawn label mentions first light');

  // Middle of the night → full dark, next light tomorrow morning.
  const night = TripTimeAdvisor.civilTwilightCountdown(at(23, 0), SUN);
  assert(t, night.phase === 'night', '23:00 classifies as night');
  assert(t, /next light/.test(night.label), 'night label mentions next light');
});

// ── Label pluralization + guards ──────────────────────────────────
group('civilTwilightCountdown: labels + guards', (t) => {
  const near = TripTimeAdvisor.civilTwilightCountdown(at(19, 31), SUN); // 1 min into dusk
  const d = near;
  // Boundary: at+slightly after sunset → dusk, platform-safe singleton.
  assert(t, d.phase === 'dusk', 'just after sunset is dusk');
  // A date far enough that the offset is smaller (mid-winter).
  const winter = new Date(2026, 0, 10);
  const wSun = TripTimeAdvisor.civilTwilightWindow(winter, SUN);
  assert(t, wSun.duskMinutes < TripTimeAdvisor.civilTwilightWindow(DAY, SUN).duskMinutes,
    'winter civil-dusk offset is smaller than summer');
});

// ── Public API exposure ───────────────────────────────────────────
group('public API exposure', (t) => {
  assert(t, typeof TripTimeAdvisor.civilTwilightWindow === 'function', 'civilTwilightWindow exported');
  assert(t, typeof TripTimeAdvisor.civilTwilightCountdown === 'function', 'civilTwilightCountdown exported');
  const src = fs.readFileSync(path.join(__dirname, 'TripTimeAdvisor.mjs'), 'utf8');
  assert(t, /window\.TripTimeAdvisor\s*=/.test(src), 'attaches window.TripTimeAdvisor');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);