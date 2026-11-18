/**
 * when-pace-note.tests.js — the WHEN section says when a chosen window is
 * unrealistic for the route (user request 2026-11-18: "in the WHEN section we
 * do have the BEST departure and the BEST return … show a little note if the
 * user has already selected something and mention that perhaps it is too
 * unrealistic").
 *
 * The note is a READER of the one feasibility verdict
 * (ActiveTripView.atRouteFeasibility, published on window) — these tests pin
 * that it says nothing without a chosen window, nothing when the route fits,
 * and otherwise states the verdict's own numbers at the right tier. They also
 * pin that no feasibility seam means no note: a second pace model in the
 * designer is exactly what must not appear.
 *
 * Run: node js/views/trip-designer/when-pace-note.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('  \u2713 ' + name);
  } catch (err) {
    failed++;
    console.log('  \u2717 ' + name + '\n      ' + (err && err.message));
  }
}

function eq(actual, expected, what) {
  if (actual !== expected) {
    throw new Error((what || 'value') + ' — expected ' + JSON.stringify(expected)
      + ', got ' + JSON.stringify(actual));
  }
}

function makeHost() {
  const host = {
    hidden: true,
    textContent: '',
    attrs: {},
    classes: {},
    classList: {
      add: function (c) { host.classes[c] = true; },
      remove: function (c) { delete host.classes[c]; },
      toggle: function (c, on) { if (on) host.classes[c] = true; else delete host.classes[c]; }
    },
    setAttribute: function (k, v) { host.attrs[k] = v; },
    removeAttribute: function (k) { delete host.attrs[k]; }
  };
  return host;
}

function load(overrides) {
  const src = fs.readFileSync(path.join(__dirname, 'when.mjs'), 'utf8');
  const ctx = {
    console: console,
    Date: Date,
    Math: Math,
    JSON: JSON,
    Number: Number,
    String: String,
    isFinite: isFinite,
    Intl: Intl,
    __state: null,
    __i18n: {},
    __canvasHost: null
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.tdGetState = function () { return ctx.__state; };
  ctx.tdI18nText = function (key, fallback) {
    return Object.prototype.hasOwnProperty.call(ctx.__i18n, key) ? ctx.__i18n[key] : fallback;
  };
  ctx.tdI18nFmt = function (key, fallback, vars) {
    const raw = Object.prototype.hasOwnProperty.call(ctx.__i18n, key) ? ctx.__i18n[key] : fallback;
    return String(raw).replace(/\{(\w+)\}/g, function (m, k) {
      return Object.prototype.hasOwnProperty.call(vars || {}, k) ? String(vars[k]) : m;
    });
  };
  Object.keys(overrides || {}).forEach(function (k) { ctx[k] = overrides[k]; });
  vm.runInNewContext(src, ctx, { filename: 'when.mjs' });
  ctx.__canvas = { querySelector: function (sel) { return sel === '#td-when-pace-note' ? ctx.__canvasHost : null; } };
  return ctx;
}

function noteCtx(state, feasibility) {
  const ctx = load(feasibility === undefined ? {} : { atRouteFeasibility: feasibility });
  ctx.__state = state;
  ctx.__canvasHost = makeHost();
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  return ctx.__canvasHost;
}

const infeasible = function () {
  return {
    canScore: true, verdict: 'infeasible', sev: 'high', penalty: 24,
    kmPerDay: 50, neededMin: 933, availableMin: 600, overrunMin: 333
  };
};
const tight = function () {
  return {
    canScore: true, verdict: 'tight', sev: 'med', penalty: 6,
    kmPerDay: 13, neededMin: 540, availableMin: 600, overrunMin: 0
  };
};
const fits = function () {
  return {
    canScore: true, verdict: 'ok', sev: '', penalty: 0,
    kmPerDay: 8, neededMin: 240, availableMin: 600, overrunMin: 0
  };
};

console.log('\nwhen-pace-note.tests.js — the WHEN section\'s pace note\n');

check('no chosen start → no note (an empty WHEN has nothing to grade)', function () {
  const host = noteCtx({ startDate: '', durationDays: 1, distance: 50 }, infeasible);
  eq(host.hidden, true, 'hidden');
  eq(host.textContent, '', 'text');
});

check('a route that fits says nothing', function () {
  const host = noteCtx({ startDate: '2026-11-18T09:00:00', durationDays: 3, distance: 24, activity: 'hike' }, fits);
  eq(host.hidden, true, 'hidden');
});

check('an infeasible window is stated as unrealistic, severe, with its own numbers', function () {
  const host = noteCtx({ startDate: '2026-11-18T09:00:00', durationDays: 1, distance: 50, activity: 'hike' }, infeasible);
  eq(host.hidden, false, 'visible');
  if (!/unrealistic/.test(host.textContent)) throw new Error('copy: ' + host.textContent);
  if (!/50\.0 km\/day/.test(host.textContent)) throw new Error('rate missing: ' + host.textContent);
  if (!/15 h 33 m/.test(host.textContent)) throw new Error('needed time missing: ' + host.textContent);
  if (!/5 h 33 m/.test(host.textContent)) throw new Error('overrun missing: ' + host.textContent);
  eq(host.classes['is-severe'], true, 'severe class');
  eq(host.classes['is-tight'], undefined, 'tight class absent');
  eq(host.attrs['data-tier'], 'high', 'tier');
});

check('a tight window is amber and quotes the window it leaves', function () {
  const host = noteCtx({ startDate: '2026-11-18T09:00:00', durationDays: 2, distance: 26, activity: 'hike' }, tight);
  eq(host.hidden, false, 'visible');
  if (!/tight/.test(host.textContent)) throw new Error('copy: ' + host.textContent);
  if (!/10 h 00 m/.test(host.textContent)) throw new Error('window missing: ' + host.textContent);
  eq(host.classes['is-tight'], true, 'tight class');
  eq(host.attrs['data-tier'], 'med', 'tier');
});

check('the note reads the ONE feasibility seam, never its own pace model', function () {
  const host = noteCtx({ startDate: '2026-11-18T09:00:00', durationDays: 1, distance: 50, activity: 'hike' });
  eq(host.hidden, true, 'hidden without window.atRouteFeasibility');
});

check('unscorable or uncharged routes stay silent', function () {
  const unscorable = noteCtx({ startDate: '2026-11-18T09:00:00', durationDays: 1, distance: 50, activity: 'hike' },
    function () { return { canScore: false, verdict: 'ok', penalty: 0 }; });
  eq(unscorable.hidden, true, 'hidden when unscorable');
  const free = noteCtx({ startDate: '2026-11-18T09:00:00', durationDays: 1, distance: 10, activity: 'walk' },
    function () { return { canScore: true, verdict: 'ok', mitigation: '', penalty: 0 }; });
  eq(free.hidden, true, 'hidden when nothing is charged');
});

check('a note from a previous window is cleared when the new one fits', function () {
  const ctx = load({ atRouteFeasibility: infeasible });
  ctx.__state = { startDate: '2026-11-18T09:00:00', durationDays: 1, distance: 50, activity: 'hike' };
  ctx.__canvasHost = makeHost();
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  eq(ctx.__canvasHost.hidden, false, 'shown for the infeasible window');
  ctx.atRouteFeasibility = fits;
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  eq(ctx.__canvasHost.hidden, true, 'hidden after the window fits');
  eq(ctx.__canvasHost.textContent, '', 'text cleared');
  eq(ctx.__canvasHost.attrs['data-tier'], undefined, 'tier cleared');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed\n');
process.exit(failed ? 1 : 0);
