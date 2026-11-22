/**
 * MealPlanDoorway.tests.js — the shared meal-plan line + doorway.
 * ============================================================================
 *
 * Two hydration surfaces point at the same panel, so the line that states the
 * plan's progress and the opener behind it live here once. These assertions pin
 * the parts a second copy used to get wrong:
 *
 *   - no brief → no markup (a surface with no plan must say nothing, never 0%);
 *   - picks → the panel's two numbers, in the visible text AND the aria-label;
 *   - no picks → stated plainly, with the pending look rather than a shortfall;
 *   - the opener prefers the canonical `globalShowPanel` and falls back to the
 *     inspector mount;
 *   - its tap does not fall through to the whole-card tap, and wiring twice does
 *     not bind twice.
 *
 * Run: node src/views/widgets/MealPlanDoorway.tests.js
 */

'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const calls = [];
globalThis.window = {
  globalShowPanel(panel) { calls.push(['panel', panel]); return true; },
};

(async () => {
  // The doorway names the service by its SERVED path (`/js/services/…`), which is
  // what the browser resolves and what the source tree cannot: `src/views/
  // widgets` and `src/services` sit at different depths from `/js/widgets` and
  // `/js/services`. So the suite loads the same sources the build ships, with
  // the two imports supplied by inlining — the pattern the widget suites use.
  const inline = (rel) => fs.readFileSync(path.join(__dirname, rel), 'utf8')
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
  const doorwaySandbox = { window: globalThis.window, console };
  vm.createContext(doorwaySandbox);
  vm.runInContext(
    inline(path.join('..', '..', 'services', 'MealPlanBrief.mjs')) + '\n' +
    inline('MealPlanDoorway.mjs') + '\n' +
    'var __apiOut = { mealPlanLineHtml: mealPlanLineHtml, openMealsPanel: openMealsPanel, wireMealPlanLine: wireMealPlanLine };\n',
    doorwaySandbox
  );
  const { mealPlanLineHtml, openMealsPanel, wireMealPlanLine } = doorwaySandbox.__apiOut;

  const t = (key, fallback) => fallback || key;
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

  // ── Nothing to state ────────────────────────────────────────────────────
  assert.strictEqual(mealPlanLineHtml(null, t, esc), '', 'no brief → no line');
  assert.strictEqual(mealPlanLineHtml(undefined, t, esc), '', 'undefined is no brief too');

  // ── A planned trip, shopping not confirmed ──────────────────────────────
  // Green means BOUGHT (user report 2026-11-22: the row was green while it
  // printed "3 ingredients to buy"). With no shopping seam the claim cannot
  // be made, so a plan alone stays amber.
  const planned = mealPlanLineHtml({ servings: 4, coveragePct: 62, hasPicks: true }, t, esc);
  assert.ok(planned.includes('class="ht-meals is-shopping"'),
    'a plan with no shopping seam is not green');
  assert.ok(planned.includes('4 servings · 62% of the day'), 'the panel’s two numbers are the line');
  assert.ok(planned.includes('aria-label="Open the meal planner — 4 servings picked, 62% of the day covered"'),
    'and the accessible name says the same thing');
  assert.ok(planned.includes('data-ht-meals="1"'), 'the line is the control the card wires');

  // ── Green only once every ingredient is bought ─────────────────────────
  const bought = mealPlanLineHtml({ servings: 4, coveragePct: 62, hasPicks: true }, t, esc, { total: 5, toBuy: 0 });
  assert.ok(bought.includes('class="ht-meals is-planned"'), 'all ingredients bought → green');
  assert.ok(bought.includes('All ingredients bought'), 'and the line states it');
  const shopping = mealPlanLineHtml({ servings: 4, coveragePct: 62, hasPicks: true }, t, esc, { total: 5, toBuy: 3 });
  assert.ok(shopping.includes('class="ht-meals is-shopping"'), 'ingredients still to buy → amber');
  assert.ok(shopping.includes('3 ingredients to buy'), 'and the line states the count');

  // ── A single serving ────────────────────────────────────────────────────
  // "1 servings" is the card talking about one meal in the plural.
  const one = mealPlanLineHtml({ servings: 1, coveragePct: 5, hasPicks: true }, t, esc);
  assert.ok(one.includes('1 serving · 5% of the day'), 'one serving is singular');
  assert.ok(one.includes('aria-label="Open the meal planner — 1 serving picked, 5% of the day covered"'),
    'and so is its accessible name');
  assert.ok(!one.includes('1 servings'), 'nowhere does it say "1 servings"');

  // ── Nothing picked yet ─────────────────────────────────────────────────
  const empty = mealPlanLineHtml({ servings: 0, coveragePct: 0, hasPicks: false }, t, esc);
  assert.ok(empty.includes('No meals picked yet'), 'no picks is said plainly');
  assert.ok(empty.includes('class="ht-meals is-empty"'), 'and styled as pending');
  assert.ok(!empty.includes('0% of the day'), 'never a measured shortfall before anything is picked');
  assert.ok(empty.includes('aria-label="Open the meal planner — no meals picked yet"'),
    'the accessible name carries the same message');

  // ── The opener ─────────────────────────────────────────────────────────
  calls.length = 0;
  openMealsPanel();
  assert.deepStrictEqual(calls, [['panel', 'hydration-and-nutrition']],
    'the canonical panel opener is used, with the panel’s own id');

  delete globalThis.window.globalShowPanel;
  const mounted = [];
  globalThis.window.globalRightInspector = { mountPanel(id) { mounted.push(id); } };
  openMealsPanel();
  assert.deepStrictEqual(mounted, ['hydration-and-nutrition'],
    'with no shell opener, the inspector mount is the fallback');

  // A throwing opener must not stop the fallback from being tried.
  globalThis.window.globalShowPanel = () => { throw new Error('shell not ready'); };
  mounted.length = 0;
  openMealsPanel();
  assert.deepStrictEqual(mounted, ['hydration-and-nutrition'], 'a throwing shell seam degrades to the mount');

  // ── Wiring ─────────────────────────────────────────────────────────────
  calls.length = 0;
  globalThis.window.globalShowPanel = (panel) => { calls.push(panel); return true; };
  const handlers = [];
  const slots = [];
  const btn = {
    _wired: false,
    addEventListener(type, fn) { if (type === 'click') handlers.push(fn); },
  };
  const slot = {
    querySelector(sel) { slots.push(sel); return btn; },
  };
  wireMealPlanLine(slot);
  assert.deepStrictEqual(slots, ['[data-ht-meals]'], 'the line is found by its own hook');
  assert.strictEqual(handlers.length, 1, 'one click listener');

  let stopped = 0;
  handlers[0]({ stopPropagation() { stopped++; } });
  assert.strictEqual(stopped, 1, 'the tap is owned by the line (the card opens another surface)');
  assert.deepStrictEqual(calls, ['hydration-and-nutrition'], 'and it opens the meal planner');

  wireMealPlanLine(slot);
  assert.strictEqual(handlers.length, 1, 'wiring twice does not bind twice');

  // A card with no line (no plan) wires nothing and throws nothing.
  wireMealPlanLine({ querySelector() { return null; } });
  wireMealPlanLine(null);

  console.log('MealPlanDoorway: all assertions passed');
})().catch((err) => {
  console.error('MealPlanDoorway: FAILED —', err && err.message);
  process.exit(1);
});
