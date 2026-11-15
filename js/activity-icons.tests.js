/**
 * activity-icons.tests.js — the ONE activity glyph/tint owner.
 *
 * Pins the contract every surface now reads: stroke SVG markup (never an
 * emoji), the designer's own five tints, and one id normaliser for the two
 * vocabularies in use (designer `walk/hike/cycle/run` and route
 * `walking/hiking/cycling/running`).
 *
 * Run: node js/activity-icons.tests.js
 */
'use strict';

const {
  ACTIVITY_ICON_PATHS, ACTIVITY_TINTS, activityIconKey, activityTint,
  activityIconSvg, activityIconHtml
} = require('./activity-icons.mjs');

let passed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) passed++;
  else { failures.push(msg); console.log('  ✗ ' + msg); }
}
function eq(actual, expected, msg) {
  ok(actual === expected, msg + ' (got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected) + ')');
}

console.log('\nthe five activities are stroke SVGs with their own tint');
for (const id of ['custom', 'walk', 'hike', 'cycle', 'run']) {
  const svg = activityIconSvg(id);
  ok(svg.indexOf('<svg') === 0, id + ': renders an inline <svg>');
  ok(svg.indexOf('stroke="currentColor"') !== -1, id + ': stroke SVG (currentColor), not a font glyph');
  ok(svg.indexOf('ul-ico-svg') !== -1, id + ': uses the app icon class');
  ok(/^#[0-9a-f]{6}$/i.test(activityTint(id)), id + ': has a real tint (' + activityTint(id) + ')');
  ok(!/[\u{1F300}-\u{1FAFF}]/u.test(svg), id + ': the output carries no emoji');
}
ok(new Set(['custom', 'walk', 'hike', 'cycle', 'run'].map(activityTint)).size === 5,
  'the five tints are distinct');
ok(Object.keys(ACTIVITY_ICON_PATHS).length === 5, 'the path table is exactly the five activities');

console.log('\none normaliser covers both vocabulary sets');
eq(activityIconKey('walking'), 'walk', 'walking → walk');
eq(activityIconKey('hiking'), 'hike', 'hiking → hike');
eq(activityIconKey('cycling'), 'cycle', 'cycling → cycle');
eq(activityIconKey('running'), 'run', 'running → run');
eq(activityIconKey('bike'), 'cycle', 'bike → cycle');
eq(activityIconKey('TRAIL RUN'), 'run', 'a stem match resolves "trail run"');
eq(activityIconKey(''), 'hike', 'an unknown/blank activity keeps the trip default');
eq(activityIconSvg('walking'), activityIconSvg('walk'),
  'a route id and a designer id draw the SAME glyph');

console.log('\nthe tinted wrapper carries the colour');
const html = activityIconHtml('cycle');
ok(/^<span class="act-ico"[^>]*style="color:#f59e0b"/.test(html), 'the span states the activity tint');
ok(html.indexOf(ACTIVITY_ICON_PATHS.cycle) !== -1, 'and wraps that activity\u2019s own paths');
ok(html.indexOf('aria-hidden="true"') !== -1, 'decorative by default (the name is the label)');

console.log('\nnoted on one global for the non-ESM seams');
ok(globalThis.ActivityIcons
  && typeof globalThis.ActivityIcons.svg === 'function'
  && globalThis.ActivityIcons.ACTIVITY_TINTS === ACTIVITY_TINTS,
  'globalThis.ActivityIcons publishes the same functions and tables');

console.log('\nthe surfaces ASK the module instead of carrying a copy');
const fs = require('fs');
const path = require('path');
const designerGrid = (() => {
  const src = fs.readFileSync(path.join(__dirname, 'views/trip-designer/state.mjs'), 'utf8');
  const grid = src.slice(src.indexOf('id="td-activity-grid"'), src.indexOf('globalThis.WHO_TEMPLATE'));
  // Comments in that slice \u201dthe tile story — strip them before looking for glyphs.
  return grid.replace(/<!--[\s\S]*?-->/g, '');
})();
ok(/tdActivityIcon\('custom'\)/.test(designerGrid) && /tdActivityTint\('walk'\)/.test(designerGrid)
  && /tdActivityIcon\('run'\)/.test(designerGrid),
  'the designer grid renders every tile through the canonical module');
ok(designerGrid.indexOf('<svg class="ul-ico-svg"') === -1,
  'and carries no inline SVG copies of its own');
ok(!/[\u{1F300}-\u{1FAFF}]/u.test(designerGrid),
  'and no emoji glyphs (the retired way of drawing an activity)');

const triggersSrc = fs.readFileSync(path.join(__dirname, 'views/trip-designer/triggers.mjs'), 'utf8');
ok(/globalThis\.ActivityIcons/.test(triggersSrc), 'the \u2728 Triggers row reads the same module');
ok(!/TD_TRIGGER_ACTIVITY_ICONS/.test(triggersSrc), 'its old emoji table is gone');

const routeHelpers = fs.readFileSync(path.join(__dirname, 'route-ui-helpers.mjs'), 'utf8');
ok(/globalThis\.ActivityIcons/.test(routeHelpers), 'the route vocabulary reads the same module');
ok(routeHelpers.indexOf("hiking: '\u26F0\uFE0F'") === -1, 'and no longer holds activity emoji');

console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
if (failures.length) failures.forEach((f) => console.log('  - ' + f));
process.exitCode = failures.length ? 1 : 0;
