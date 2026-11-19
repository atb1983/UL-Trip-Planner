/**
 * deploy-warn.tests.js — the CREATE TRIP bar states a severe pace verdict
 * (user request 2026-11-19: "the CREATE TRIP could become amber and show the
 * simpler version of the pace note ... and a little cta to just fix it, so we
 * allow the user to create the trip but there is that warning").
 *
 * Pins three things:
 *  - severe ⇒ the button carries data-pace-warn="high" and the short line names
 *    the same numbers as the WHEN note (one derivation, no second pace model);
 *  - not severe / nothing to grade ⇒ the amber state and the line go away, so a
 *    warning cannot linger over a window that now holds the route;
 *  - the fix applies exactly the days the probe approved, and the button is
 *    never disabled by the warning itself.
 *
 * Run: node js/views/trip-designer/deploy-warn.tests.js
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

function makeEl(id) {
  const el = {
    id: id,
    hidden: true,
    textContent: '',
    disabled: false,
    attrs: {},
    classes: {},
    handlers: {},
    classList: {
      add: function (c) { el.classes[c] = true; },
      remove: function (c) { delete el.classes[c]; },
      toggle: function (c, on) { if (on) el.classes[c] = true; else delete el.classes[c]; }
    },
    setAttribute: function (k, v) { el.attrs[k] = v; },
    removeAttribute: function (k) { delete el.attrs[k]; },
    addEventListener: function (type, fn) { el.handlers[type] = fn; },
    click: function () { if (el.handlers.click) el.handlers.click(); }
  };
  return el;
}

function load(overrides) {
  const src = fs.readFileSync(path.join(__dirname, 'when.mjs'), 'utf8');
  const ctx = {
    console: console, Date: Date, Math: Math, JSON: JSON, Number: Number,
    String: String, isFinite: isFinite, Intl: Intl,
    __state: null, __i18n: {}, __els: {}
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.tdGetState = function () { return ctx.__state; };
  // The recommended-window probe reads the departure day through this seam; the
  // production build always has it, and a null departure is the neutral input.
  ctx.tdDepartureDayFields = function () { return null; };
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
  const selectors = {
    '#td-when-pace-note': 'note',
    '#td-when-pace-apply': 'apply',
    '#td-deploy-warn': 'warn',
    '#td-deploy-warn-text': 'warnText',
    '#td-deploy-warn-fix': 'warnFix',
    '#td-btn-deploy-sticky': 'deploy'
  };
  ctx.__els.note = makeEl('td-when-pace-note');
  ctx.__els.apply = makeEl('td-when-pace-apply');
  ctx.__els.warn = makeEl('td-deploy-warn');
  ctx.__els.warnText = makeEl('td-deploy-warn-text');
  ctx.__els.warnFix = makeEl('td-deploy-warn-fix');
  ctx.__els.deploy = makeEl('td-btn-deploy-sticky');
  ctx.__canvas = {
    querySelector: function (sel) {
      const key = selectors[sel];
      return key ? ctx.__els[key] : null;
    }
  };
  return ctx;
}

const severe = function (over) {
  return Object.assign({
    canScore: true, verdict: 'infeasible', sev: 'high', penalty: 24,
    kmPerDay: 160.1, neededMin: 2261, availableMin: 1142, overrunMin: 1119
  }, over || {});
};
const fits = function () {
  return {
    canScore: true, verdict: 'ok', sev: '', penalty: 0,
    kmPerDay: 20, neededMin: 600, availableMin: 900, overrunMin: 0
  };
};
const chosen = { startDate: '2026-11-18T09:00:00', durationDays: 1, distance: 160, activity: 'hike' };

function run(state, feasibility, extra) {
  const ctx = load(Object.assign({ atRouteFeasibility: feasibility }, extra || {}));
  // when.mjs publishes these seams itself, so an override has to land AFTER the
  // module has run — otherwise the module's own global (which needs the real
  // sun/duration seams of the page) wins and the probe never sees the stub.
  Object.keys(extra || {}).forEach(function (k) { ctx[k] = extra[k]; });
  ctx.__state = state;
  ctx.tdRefreshWhenPaceNote(ctx.__canvas);
  return ctx;
}

console.log('\ndeploy-warn.tests.js — the CREATE TRIP bar mirrors a severe pace verdict\n');

check('a severe window tints the CTA and states the shortfall in one line', function () {
  const ctx = run(chosen, severe);
  const els = ctx.__els;
  eq(els.deploy.attrs['data-pace-warn'], 'high', 'amber state');
  eq(els.deploy.attrs['aria-describedby'], 'td-deploy-warn-text', 'warning described to a focused button');
  eq(els.warn.hidden, false, 'warning strip shown');
  eq(/160\.1 km\/day needs 37 h 41 m of walking/.test(els.warnText.textContent), true,
    'the short line names the same numbers as the WHEN note (got "' + els.warnText.textContent + '")');
  eq(els.deploy.disabled, false, 'the warning never locks the trip');
});

check('the short line is the SIMPLE version, not a copy of the note', function () {
  const ctx = run(chosen, severe);
  const els = ctx.__els;
  eq(els.warnText.textContent.length < els.note.textContent.length, true,
    'shorter than the WHEN note');
  eq(/breaks|nights/i.test(els.warnText.textContent), false,
    'the caveats stay in WHEN; the bar keeps the finding');
});

check('no fix is offered unless the recommendation actually fits', function () {
  const noRec = run(chosen, severe);
  eq(noRec.__els.warnFix.hidden, true, 'no recommendation means no button');
  const withRec = run(chosen, function (d) {
    return d.durationDays >= 3 ? fits() : severe();
  }, { tdRecommendedDurationInfo: function () { return { days: 6 }; } });
  eq(withRec.__els.warnFix.hidden, false, 'and it appears when one does');
  eq(withRec.__els.warn.hidden, false, 'the warning stays either way');
});

check('the fix applies the days the probe approved', function () {
  const applied = [];
  const ctx = run(chosen, function (d) {
    return d.durationDays >= 3 ? fits() : severe();
  }, {
    tdRecommendedDurationInfo: function () { return { days: 6 }; },
    tdSetDuration: function (canvas, days, source) { applied.push([days, source]); }
  });
  ctx.__els.warnFix.click();
  eq(applied.length, 1, 'one apply');
  eq(applied[0][0], 6, 'the recommended length');
  eq(applied[0][1], 'recommended', 'through the intent flag the chip owns');
});

check('a window that fits clears the amber state and the line', function () {
  const ctx = run(chosen, fits);
  eq(ctx.__els.deploy.attrs['data-pace-warn'], undefined, 'no amber');
  eq(ctx.__els.deploy.attrs['aria-describedby'], undefined, 'no stale description');
  eq(ctx.__els.warn.hidden, true, 'strip hidden');
  eq(ctx.__els.warnText.textContent, '', 'line cleared');
});

check('nothing to grade clears it too', function () {
  const ctx = run({ startDate: '', durationDays: 1, distance: 160 }, severe);
  eq(ctx.__els.deploy.attrs['data-pace-warn'], undefined);
  eq(ctx.__els.warn.hidden, true);
});

check('a tight window is not amber — only the severe one is', function () {
  const ctx = run(chosen, function () {
    return { canScore: true, verdict: 'tight', sev: 'med', penalty: 6, kmPerDay: 21, neededMin: 640, availableMin: 720, overrunMin: 0 };
  });
  eq(ctx.__els.deploy.attrs['data-pace-warn'], undefined);
  eq(ctx.__els.warn.hidden, true);
});

process.stdout.write(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
