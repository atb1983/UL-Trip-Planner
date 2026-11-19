/**
 * when-pace-note.tests.js — the WHEN section says what the chosen window means
 * for the route (user request 2026-11-18: "in the WHEN section we do have the
 * BEST departure and the BEST return … show a little note if the user has
 * already selected something and mention that perhaps it is too unrealistic").
 *
 * The note is a READER of the one feasibility verdict
 * (ActiveTripView.atRouteFeasibility, published on window) — these tests pin
 * that it says nothing without a chosen window, nothing when the route cannot
 * be graded, and otherwise states the verdict's own numbers at the right tier.
 * They also pin that no feasibility seam means no note: a second pace model in
 * the designer is exactly what must not appear.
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
    console: console, Date: Date, Math: Math, JSON: JSON, Number: Number,
    String: String, isFinite: isFinite, Intl: Intl,
    __state: null, __i18n: {}, __canvasHost: null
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
  ctx.__canvas = {
    querySelector: function (sel) { return sel === '#td-when-pace-note' ? ctx.__canvasHost : null; }
  };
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
const chosen = { startDate: '2026-11-18T09:00:00', durationDays: 1, distance: 50, activity: 'hike' };

console.log('\nwhen-pace-note.tests.js — the WHEN section\'s pace note\n');

check('no chosen start → no note (an empty WHEN has nothing to grade)', function () {
  const host = noteCtx({ startDate: '', durationDays: 1, distance: 50 }, infeasible);
  eq(host.hidden, true, 'hidden');
  eq(host.textContent, '', 'text');
});

check('a route that fits still says so, quietly — the check is visible when it passes', function () {
  const host = noteCtx({ startDate: chosen.startDate, durationDays: 3, distance: 24, activity: 'hike' }, fits);
  eq(host.hidden, false, 'visible');
  if (!/fits/.test(host.textContent)) throw new Error('copy: ' + host.textContent);
  if (!/8\.0 km\/day/.test(host.textContent)) throw new Error('rate missing: ' + host.textContent);
  if (!/10 h 00 m/.test(host.textContent)) throw new Error('window missing: ' + host.textContent);
  eq(host.classes['is-ok'], true, 'ok class');
  eq(host.attrs['data-tier'], 'ok', 'tier');
});

check('the pace sentence names the ACTIVITY the verdict paced', function () {
  const run = noteCtx({ startDate: chosen.startDate, durationDays: 1, distance: 14.4, activity: 'run' }, fits);
  if (!/of running/.test(run.textContent)) throw new Error('activity missing: ' + run.textContent);
  if (/of walking/.test(run.textContent)) throw new Error('still calls a run walking: ' + run.textContent);
  if (!/running time/.test(run.textContent)) throw new Error('caveat still says walking: ' + run.textContent);
  const ride = noteCtx({ startDate: chosen.startDate, durationDays: 1, distance: 60, activity: 'cycle' }, fits);
  if (!/of cycling/.test(ride.textContent)) throw new Error('cycling missing: ' + ride.textContent);
});

check('an infeasible window is stated as unrealistic, severe, with its own numbers', function () {
  const host = noteCtx(chosen, infeasible);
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
  const host = noteCtx({ startDate: chosen.startDate, durationDays: 2, distance: 26, activity: 'hike' }, tight);
  eq(host.hidden, false, 'visible');
  if (!/tight/.test(host.textContent)) throw new Error('copy: ' + host.textContent);
  if (!/10 h 00 m/.test(host.textContent)) throw new Error('window missing: ' + host.textContent);
  eq(host.classes['is-tight'], true, 'tight class');
  eq(host.attrs['data-tier'], 'med', 'tier');
});

check('the note reads the ONE feasibility seam, never its own pace model', function () {
  const host = noteCtx(chosen);
  eq(host.hidden, true, 'hidden without window.atRouteFeasibility');
});

check('an unscorable route stays silent rather than guessing', function () {
  const unscorable = noteCtx(chosen, function () {
    return { canScore: false, verdict: 'ok', penalty: 0 };
  });
  eq(unscorable.hidden, true, 'hidden when unscorable');
});

check('found by id when the pass hands over the inspector root', function () {
  const host = makeHost();
  const ctx = load({ atRouteFeasibility: infeasible });
  ctx.__state = chosen;
  ctx.document = { getElementById: function (id) { return id === 'td-when-pace-note' ? host : null; } };
  ctx.tdRefreshWhenPaceNote({ querySelector: function () { return null; } });
  eq(host.hidden, false, 'visible through the document lookup');
  eq(host.classes['is-severe'], true, 'severe class');
});

check('a note from a previous window is replaced, never left stale', function () {
  const ctx = load({ atRouteFeasibility: infeasible });
  ctx.__state = chosen;
  ctx.__canvasHost = makeHost();
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  eq(ctx.__canvasHost.hidden, false, 'shown for the infeasible window');
  eq(ctx.__canvasHost.classes['is-severe'], true, 'severe first');
  ctx.atRouteFeasibility = fits;
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  eq(ctx.__canvasHost.hidden, false, 're-read, not hidden');
  eq(ctx.__canvasHost.classes['is-severe'], undefined, 'severe cleared');
  eq(ctx.__canvasHost.classes['is-ok'], true, 'ok after the window fits');
  if (!/fits/.test(ctx.__canvasHost.textContent)) throw new Error('stale copy: ' + ctx.__canvasHost.textContent);
});

check('grades the score draft, so a routed distance is not read as 0', function () {
  let seen = null;
  const ctx = load({
    atRouteFeasibility: function (d) {
      seen = d;
      return { canScore: true, verdict: 'infeasible', sev: 'high', penalty: 28,
        kmPerDay: 160, neededMin: 2259, availableMin: 600, overrunMin: 1659 };
    },
    tdEnvScoreDraft: function () {
      return { distance: 160, activity: 'walk', durationDays: 0.0833, intensity: 'low' };
    }
  });
  // The live state holds no distance of its own — the 160 km are measured from
  // the located points by the score draft's resolver (user report: "2h for
  // doing a 160km trip. I still dont see any point deductions or warning").
  ctx.__state = { startDate: '2026-11-18T20:55', durationDays: 0.0833, distance: 0, activity: 'walk' };
  ctx.__canvasHost = makeHost();
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  eq(ctx.__canvasHost.hidden, false, 'visible for the 160 km trip');
  if (!seen || seen.distance !== 160) throw new Error('graded ' + JSON.stringify(seen));
  eq(ctx.__canvasHost.classes['is-severe'], true, 'severe class');
});

check('re-reads when any trip value changes, not only the WHEN chips', function () {
  let listener = null;
  const ctx = load({
    atRouteFeasibility: function (d) {
      const km = Number(d.distance) || 0;
      return {
        canScore: true,
        verdict: km > 30 ? 'infeasible' : 'ok',
        sev: km > 30 ? 'high' : '',
        penalty: km > 30 ? 24 : 0,
        kmPerDay: km, neededMin: km * 20, availableMin: 600,
        overrunMin: Math.max(0, km * 20 - 600)
      };
    },
    tdStateStore: { onChange: function (fn) { listener = fn; } }
  });
  // The debounce is one repaint; this stub runs it immediately and leaves no
  // pending timer, so a second change is not swallowed.
  ctx.setTimeout = function (fn) { fn(); return null; };
  ctx.document = {
    getElementById: function (id) { return id === 'td-when-pace-note' ? ctx.__canvasHost : null; }
  };
  ctx.__state = { startDate: '2026-11-18T21:04', durationDays: 0.0833, distance: 26, activity: 'hike' };
  ctx.__canvasHost = makeHost();
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  eq(ctx.__canvasHost.classes['is-ok'], true, 'fits at the one-way 26 km');
  eq(typeof listener, 'function', 'the store subscription is armed');

  // Round trip doubles the trip's distance — a writer that knows nothing about
  // this note. The line must follow it anyway.
  ctx.__state.distance = 52;
  listener(ctx.__state);
  eq(ctx.__canvasHost.classes['is-severe'], true, 're-read as the distance doubled');
  eq(ctx.__canvasHost.classes['is-ok'], undefined, 'the old verdict is cleared');
  if (!/52\.0 km\/day/.test(ctx.__canvasHost.textContent)) {
    throw new Error('stale text: ' + ctx.__canvasHost.textContent);
  }
});

check('an overnight plan says the nights are already paid for', function () {
  const two = noteCtx(chosen, function () {
    return { canScore: true, verdict: 'tight', sev: 'med', penalty: 6, kmPerDay: 13,
      neededMin: 540, availableMin: 700, overrunMin: 0, nights: 2 };
  });
  if (!/2 nights/.test(two.textContent)) throw new Error('nights missing: ' + two.textContent);
  if (!/tight/.test(two.textContent)) throw new Error('tier copy missing: ' + two.textContent);

  const one = noteCtx(chosen, function () {
    return { canScore: true, verdict: 'ok', sev: '', penalty: 0, kmPerDay: 8,
      neededMin: 240, availableMin: 600, overrunMin: 0, nights: 1 };
  });
  if (!/one night/i.test(one.textContent)) throw new Error('singular night missing: ' + one.textContent);

  const day = noteCtx(chosen, function () {
    return { canScore: true, verdict: 'ok', sev: '', penalty: 0, kmPerDay: 8,
      neededMin: 240, availableMin: 600, overrunMin: 0, nights: 0 };
  });
  if (/night/i.test(day.textContent)) throw new Error('a day trip has no nights to state: ' + day.textContent);
});

check('the copy says what it counted: breaks, and that nights are for rest', function () {
  const host = noteCtx(chosen, function () {
    return { canScore: true, verdict: 'tight', sev: 'med', penalty: 6, kmPerDay: 51,
      neededMin: 856, availableMin: 610, overrunMin: 0, movingMin: 796, breakMin: 60, nights: 1 };
  });
  if (!/Breaks are already included/.test(host.textContent)) throw new Error('breaks clause missing: ' + host.textContent);
  if (!/Night hours are for sleeping, not walking/.test(host.textContent)) throw new Error('night clause missing: ' + host.textContent);
});

check('a sub-day budget says breaks are not counted (because they are not)', function () {
  const host = noteCtx(chosen, function () {
    return { canScore: true, verdict: 'tight', sev: 'med', penalty: 4, kmPerDay: 10,
      neededMin: 141, availableMin: 144, overrunMin: 0, movingMin: 141, breakMin: 24, nights: 0 };
  });
  if (!/breaks are not counted/.test(host.textContent)) throw new Error('sub-day clause missing: ' + host.textContent);
  if (/Breaks are already included/.test(host.textContent)) throw new Error('wrong break clause: ' + host.textContent);
});

check('an unrealistic window offers Best return, only when it fixes the trip', function () {
  const noteHost = makeHost();
  const apply = makeHost();
  const ctx = load({
    atRouteFeasibility: function (d) {
      const days = Number(d.durationDays) || 0;
      return days >= 2
        ? { canScore: true, verdict: 'ok', sev: '', penalty: 0, kmPerDay: 26, neededMin: 600,
          availableMin: 1200, overrunMin: 0, nights: 1, movingMin: 540, breakMin: 60 }
        : { canScore: true, verdict: 'infeasible', sev: 'high', penalty: 28, kmPerDay: 51, neededMin: 856,
          availableMin: 610, overrunMin: 246, nights: 1, movingMin: 796, breakMin: 60 };
    },
  });
  ctx.tdRecommendedDurationInfo = function () { return { days: 2, label: '2d' }; };
  ctx.__state = { startDate: '2026-11-19T08:00', durationDays: 1.0167, distance: 52, activity: 'hike' };
  ctx.__canvas = {
    querySelector: function (sel) {
      if (sel === '#td-when-pace-note') return noteHost;
      if (sel === '#td-when-pace-apply') return apply;
      return null;
    }
  };
  ctx.document = { querySelector: function () { return null; } };
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  eq(noteHost.classes['is-severe'], true, 'severe verdict');
  eq(apply.hidden, false, 'the fix is offered');
  if (!/2 days/.test(noteHost.textContent)) throw new Error('suggestion missing: ' + noteHost.textContent);
});

check('a route that fits hides the action instead of offering it', function () {
  const noteHost = makeHost();
  const apply = makeHost();
  const ctx = load({ atRouteFeasibility: fits });
  ctx.__state = { startDate: '2026-11-19T08:00', durationDays: 1, distance: 20, activity: 'walk' };
  ctx.__canvas = {
    querySelector: function (sel) {
      if (sel === '#td-when-pace-note') return noteHost;
      if (sel === '#td-when-pace-apply') return apply;
      return null;
    }
  };
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  eq(apply.hidden, true, 'no action when nothing needs fixing');
});

check('Best return is sized to the route, not just to the daylight', function () {
  const ctx = load({
    atRouteFeasibility: function (d) {
      const days = Number(d.durationDays) || 0;
      return { canScore: true, verdict: days >= 3 ? 'ok' : 'infeasible', sev: '', penalty: 0,
        kmPerDay: 20, neededMin: 1800, availableMin: days * 600, overrunMin: 0, nights: 0 };
    },
    tdComputeSunTimes: function () { return { sunrise: 480, sunset: 1020 }; },
    tdClock: function (m) { return String(m); },
    tdResolveBadgeText: function (k, f) { return f; },
    tdDurationLabel: function (d) { return d + 'd'; },
    tdTripDistanceLabel: function () { return '60 km'; }
  });
  ctx.tdTripDistanceLabel.km = function () { return 60; };
  const rec = ctx.tdRecommendedDurationInfo({ startDate: '2026-11-19T08:00', activity: 'hike', distance: 60 });
  eq(rec.days, 3, 'a 60 km hike is not recommended as a one-day trip');
});

check('a 3-day trip with two nights says both nights are rest, and budgets breaks', function () {
  const host = noteCtx({ startDate: '2026-11-19T08:00', durationDays: 3, distance: 90, activity: 'hike' },
    function () {
      return { canScore: true, verdict: 'ok', sev: '', penalty: 0, kmPerDay: 30, neededMin: 1200,
        availableMin: 1800, overrunMin: 0, movingMin: 1110, breakMin: 90, nights: 2 };
    });
  if (!/2 nights/.test(host.textContent)) throw new Error('plural nights missing: ' + host.textContent);
  if (!/Night hours are for sleeping/.test(host.textContent)) throw new Error('night clause missing: ' + host.textContent);
  if (!/Breaks are already included/.test(host.textContent)) throw new Error('breaks clause missing: ' + host.textContent);
});

check('a route that needs three days is recommended as three, not as its daylight day', function () {
  const ctx = load({
    atRouteFeasibility: function (d) {
      const days = Number(d.durationDays) || 0;
      return { canScore: true, verdict: days >= 3 ? 'ok' : 'infeasible', sev: '', penalty: 0,
        kmPerDay: 30, neededMin: 1800, availableMin: days * 600, overrunMin: 0, nights: 0 };
    },
    tdComputeSunTimes: function () { return { sunrise: 480, sunset: 1020 }; },
    tdClock: function (m) { return String(m); },
    tdResolveBadgeText: function (k, f) { return f; },
    tdDurationLabel: function (d) { return d + 'd'; },
    tdTripDistanceLabel: function () { return '90 km'; }
  });
  ctx.tdTripDistanceLabel.km = function () { return 90; };
  const rec = ctx.tdRecommendedDurationInfo({ startDate: '2026-11-19T08:00', activity: 'hike', distance: 90 });
  eq(rec.days, 3, 'a 90 km hike over three days');
});

check('Best return respects a late departure when it widens the window', function () {
  let lastDraft = null;
  const ctx = load({
    atRouteFeasibility: function (d) {
      lastDraft = d;
      const days = Number(d.durationDays) || 0;
      // The departure-day model: day one lends only what is left before sunset.
      const first = (isFinite(d.sunsetMin) && isFinite(d.startMin))
        ? Math.max(0, Math.min(600, d.sunsetMin - d.startMin)) : 600;
      const available = days <= 1 ? first : first + (days - 1) * 600;
      return { canScore: true, verdict: available >= 900 ? 'ok' : 'infeasible', sev: '', penalty: 0,
        kmPerDay: 30, neededMin: 900, availableMin: available, overrunMin: 0, nights: 0 };
    },
    tdComputeSunTimes: function () { return { sunrise: 480, sunset: 1020 }; },
    tdClock: function (m) { return String(m); },
    tdResolveBadgeText: function (k, f) { return f; },
    tdDurationLabel: function (d) { return d + 'd'; },
    tdTripDistanceLabel: function () { return '45 km'; }
  });
  ctx.tdTripDistanceLabel.km = function () { return 45; };
  const rec = ctx.tdRecommendedDurationInfo({ startDate: '2026-11-19T16:00', activity: 'hike', distance: 45 });
  eq(rec.days, 3, 'a 16:00 departure cannot hold the first day, so it needs a third');
  if (!lastDraft || Number(lastDraft.startMin) !== 960) {
    throw new Error('probe did not see the chosen departure: ' + JSON.stringify(lastDraft));
  }
  if (Number(lastDraft.sunsetMin) !== 1020) {
    throw new Error('probe did not see the departure day end: ' + JSON.stringify(lastDraft));
  }
});

check('the note judges a late departure against the light day one has', function () {
  const host = makeHost();
  const seen = [];
  const ctx = load({
    atRouteFeasibility: function (d) {
      seen.push(d);
      const days = Number(d.durationDays) || 0;
      const first = (isFinite(d.sunsetMin) && isFinite(d.startMin))
        ? Math.max(0, Math.min(600, d.sunsetMin - d.startMin)) : 600;
      const available = days <= 1 ? first : first + (days - 1) * 600;
      return available < 900
        ? { canScore: true, verdict: 'infeasible', sev: 'high', penalty: 28, kmPerDay: 24,
          neededMin: 900, availableMin: available, overrunMin: 900 - available, nights: 1,
          movingMin: 820, breakMin: 80 }
        : { canScore: true, verdict: 'ok', sev: '', penalty: 0, kmPerDay: 24, neededMin: 900,
          availableMin: available, overrunMin: 0, nights: 1, movingMin: 820, breakMin: 80 };
    },
    tdComputeSunTimes: function () { return { sunrise: 480, sunset: 1020 }; }
  });
  ctx.__state = { startDate: '2026-11-19T16:00', durationDays: 2, distance: 48, activity: 'hike' };
  ctx.__canvas = {
    querySelector: function (sel) { return sel === '#td-when-pace-note' ? host : null; }
  };
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  eq(host.classes['is-severe'], true, 'a late start is judged severe');
  const draft = seen[seen.length - 1];
  if (Number(draft.startMin) !== 960 || Number(draft.sunsetMin) !== 1020) {
    throw new Error('the note did not give the derivation its departure: ' + JSON.stringify(draft));
  }
  if (!/4 h 00 m more than the window leaves/.test(host.textContent)) {
    throw new Error('day-one shortfall not quoted: ' + host.textContent);
  }
});

check('an early departure is still judged by the day it does have', function () {
  const host = makeHost();
  const seen = [];
  const ctx = load({
    atRouteFeasibility: function (d) {
      seen.push(d);
      return { canScore: true, verdict: 'ok', sev: '', penalty: 0, kmPerDay: 24, neededMin: 300,
        availableMin: 564, overrunMin: 0, nights: 0, movingMin: 280, breakMin: 20 };
    },
    tdComputeSunTimes: function () { return { sunrise: 480, sunset: 1020 }; }
  });
  ctx.__state = { startDate: '2026-11-19T08:00', durationDays: 1, distance: 20, activity: 'walk' };
  ctx.__canvas = {
    querySelector: function (sel) { return sel === '#td-when-pace-note' ? host : null; }
  };
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  eq(host.classes['is-ok'], true, 'still a comfortable window');
  const draft = seen[seen.length - 1];
  if (Number(draft.startMin) !== 480 || Number(draft.sunsetMin) !== 1020) {
    throw new Error('08:00 departure not passed: ' + JSON.stringify(draft));
  }
});

check('a suggested idea is capped to what its own window can hold', function () {
  const ctx = load({
    atRouteFeasibility: function (d) {
      const km = Number(d.distance) || 0;
      return { canScore: true, verdict: km > 20 ? 'infeasible' : 'ok', sev: '', penalty: 0,
        kmPerDay: km, neededMin: km * 15, availableMin: 600, overrunMin: 0, nights: 0 };
    },
    tdSuggestedChipDesc: function (a, d, km) { return a + ' · ' + d + 'd · ' + km + 'km'; }
  });
  ctx.__state = { startDate: '2026-11-19T08:00', activity: 'walk' };
  const idea = ctx.tdFitSuggestedIdea({ id: 'x', activity: 'walk', durationDays: 1, distance: 40, desc: 'stale' });
  eq(idea.distance, 20, 'the largest distance that still fits');
  eq(idea.desc, 'walk · 1d · 20km', 'and the caption states the capped distance');
});

check('an idea that already fits is left exactly as it was authored', function () {
  const ctx = load({
    atRouteFeasibility: function () {
      return { canScore: true, verdict: 'ok', sev: '', penalty: 0, kmPerDay: 8,
        neededMin: 120, availableMin: 600, overrunMin: 0, nights: 0 };
    }
  });
  ctx.__state = { startDate: '2026-11-19T08:00', activity: 'walk' };
  const idea = ctx.tdFitSuggestedIdea({ id: 'y', activity: 'walk', durationDays: 2, distance: 8, desc: 'Walk · 2d · 8km' });
  eq(idea.distance, 8, 'distance untouched');
  eq(idea.desc, 'Walk · 2d · 8km', 'caption untouched');
});

check('a departure change has its own stamp, so the ideas row knows to re-fit', function () {
  const ctx = load({});
  const early = ctx.tdIdeasRefitStamp({ startDate: '2026-11-19T08:00' });
  const late = ctx.tdIdeasRefitStamp({ startDate: '2026-11-19T16:00' });
  const same = ctx.tdIdeasRefitStamp({ startDate: '2026-11-19T08:00', distance: 99 });
  if (early === late) throw new Error('a moved departure must change the stamp');
  eq(early, same, 'an unrelated edit does not re-fit the row');
});

check('a draft handed over by an ideas surface is fitted too', function () {
  const ctx = load({
    atRouteFeasibility: function (d) {
      const km = Number(d.distance) || 0;
      return { canScore: true, verdict: km > 20 ? 'infeasible' : 'ok', sev: '', penalty: 0,
        kmPerDay: km, neededMin: km * 15, availableMin: 600, overrunMin: 0, nights: 0 };
    }
  });
  ctx.__state = { startDate: '2026-11-19T08:00', activity: 'walk' };
  let aliasRead = 0;
  ctx.TripDistance = { km: function (d, o) { aliasRead++; return 40; } };
  const seed = { activity: 'walk', durationDays: 1, durationHours: 8, distanceKm: 40 };
  ctx.tdFitIdeaDraft(seed);
  eq(aliasRead, 1, 'the seed distance is resolved through the canonical alias family');
  eq(seed.distance, 20, 'and the seed is capped like the chip would be');
  eq(seed.distanceKm, 20, 'the alias the seed carried stays in step');
});

check('a seed that already fits is not rewritten', function () {
  const ctx = load({
    atRouteFeasibility: function () {
      return { canScore: true, verdict: 'ok', sev: '', penalty: 0, kmPerDay: 6,
        neededMin: 90, availableMin: 600, overrunMin: 0, nights: 0 };
    }
  });
  ctx.__state = { startDate: '2026-11-19T08:00', activity: 'walk' };
  const seed = { activity: 'walk', durationDays: 1, distance: 6 };
  ctx.tdFitIdeaDraft(seed);
  eq(seed.distance, 6, 'distance untouched');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed\n');
process.exit(failed ? 1 : 0);
