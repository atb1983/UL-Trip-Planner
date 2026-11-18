/**
 * HydrationOnTrailDialog.tests.js — the On-trail dialog's own rules.
 *
 * The dialog is a READER of the planner's row list and the consumption store;
 * what it owns, and what this suite pins, is: the litres a row's name states,
 * the grouping the plan uses, the two limit bars' arithmetic, and the markup
 * contract (one press per row, a guide door only on a meal, escaped names).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  onTrailBodyHtml, onTrailGuideHtml, onTrailGroups, onTrailTotals, onTrailLitres,
  onTrailCategory, onTrailCss, todayISO, onTrailPartAmounts, sumRowLitres,
} from './HydrationOnTrailDialog.mjs';

const ITEMS = [
  { name: 'Water Carry 0.4L', category: 'water', isMeal: false },
  { name: 'Water Carry 0.8L', category: 'water', isMeal: false },
  { name: 'Oats & nuts <b>bold</b>', category: 'meals', isMeal: true },
  { name: 'Electrolyte Tabs', category: 'electrolytes', isMeal: false },
];

test('a row states its litres, never its share of a budget', () => {
  assert.equal(onTrailLitres('Water Carry 0.4L'), 0.4);
  assert.equal(onTrailLitres('Water 1,5 l'), 1.5);
  assert.equal(onTrailLitres('500ml bottle'), 0.5);
  assert.equal(onTrailLitres('Electrolyte Tabs'), 0, 'a row with no volume invents none');
  assert.equal(onTrailLitres(''), 0);
});

test('rows are grouped the way the planner files them', () => {
  const groups = onTrailGroups(ITEMS);
  assert.equal(groups.water.length, 2);
  assert.equal(groups.meals.length, 1);
  assert.equal(groups.electrolytes.length, 1);
  // A row that arrives without a category falls back to its name, and a meal
  // is a meal whatever its name says.
  assert.equal(onTrailCategory({ name: 'Water Carry 1L' }), 'water');
  assert.equal(onTrailCategory({ name: 'Electrolyte Tabs' }), 'electrolytes');
  assert.equal(onTrailCategory({ name: 'Anything', isMeal: true }), 'meals');
});

test('the bars count only what is stated and only what is logged', () => {
  const totals = onTrailTotals(ITEMS, { 'Water Carry 0.4L': true, 'Oats & nuts <b>bold</b>': true });
  assert.equal(totals.waterTotalL, 1.2);
  assert.equal(totals.waterLoggedL, 0.4);
  assert.equal(totals.mealsTotal, 1);
  assert.equal(totals.mealsLogged, 1);
  assert.equal(totals.logged, 2);
  assert.equal(totals.total, 4);
  // Nothing logged: the bars say zero, and no row is counted as eaten.
  const none = onTrailTotals(ITEMS, {});
  assert.equal(none.waterLoggedL, 0);
  assert.equal(none.logged, 0);
});

test('every row is one press, and a state is spoken, not coloured', () => {
  const html = onTrailBodyHtml(ITEMS, { 'Water Carry 0.4L': true });
  assert.equal((html.match(/data-htot-log="/g) || []).length, 4, 'one log button per row');
  assert.ok(/data-htot-log="Water Carry 0\.4L"[^>]*aria-pressed="true"/.test(html),
    'the logged row is pressed');
  assert.ok(/data-htot-log="Water Carry 0\.8L"[^>]*aria-pressed="false"/.test(html),
    'and the unlogged one is not');
  assert.equal((html.match(/data-htot-cook="/g) || []).length, 1,
    'only a meal carries the step-by-step door');
  assert.ok(/data-htot-cook="Oats &amp; nuts &lt;b&gt;bold&lt;\/b&gt;"/.test(html),
    'the meal door names the meal, escaped');
  assert.ok(html.indexOf('<b>bold</b>') === -1, 'a meal name is text, never markup');
});

test('the dialog states the log against the plan in words', () => {
  const html = onTrailBodyHtml(ITEMS, { 'Water Carry 0.4L': true });
  assert.ok(/data-htot-limit="water"/.test(html) && /data-htot-limit="meals"/.test(html),
    'one bar per half of the plan');
  assert.ok(html.indexOf('0.4 L / 1.2 L') !== -1, 'the water bar states logged against carried');
  assert.ok(/aria-label="0\.4 of 1\.2 L of the water you carry \(33%\)"/.test(html),
    'and the same fact is in words for a screen reader');
  assert.ok(/data-htot-count="1"[^>]*>1 of 4 logged/.test(html), 'the count is stated');
});

test('a water row states what it has against what it holds, and offers its parts', () => {
  const row = { name: 'Water Carry 0.4L', category: 'water' };
  const html = onTrailBodyHtml([row], {}, { progress: { 'Water Carry 0.4L': 0.2 }, openPart: 'Water Carry 0.4L' });
  assert.ok(/class="htot-prog"[^>]*>0\.2 \/ 0\.4 L</.test(html),
    'the row states the part inside the whole');
  assert.ok(/data-htot-log="Water Carry 0\.4L"[^>]*aria-pressed="false"/.test(html),
    'a part does not tick the row — it is not finished');
  assert.ok(/data-htot-part="Water Carry 0\.4L"[^>]*aria-expanded="true"/.test(html),
    'the part control is open and says so');
  assert.ok(/data-htot-ml="100"/.test(html) && /data-htot-ml="200"/.test(html),
    'and it offers the quarter and the half of the row');
});

test('the parts are fractions of the row, never the whole row', () => {
  assert.deepEqual(onTrailPartAmounts(0.4), [100, 200]);
  assert.deepEqual(onTrailPartAmounts(1), [250, 500]);
  assert.deepEqual(onTrailPartAmounts(0.1), [50], 'a small bottle still offers one usable part');
  assert.deepEqual(onTrailPartAmounts(0), [], 'a row without a stated volume offers none');
});

test('a finished row is pressed and stops offering parts', () => {
  const html = onTrailBodyHtml([{ name: 'Water Carry 0.4L', category: 'water' }], {},
    { progress: { 'Water Carry 0.4L': 0.4 } });
  assert.ok(/data-htot-log="Water Carry 0\.4L"[^>]*aria-pressed="true"/.test(html),
    'the amounts add up to the row, so the row reads as done');
  assert.ok(html.indexOf('data-htot-part=') === -1, 'and there is nothing left to part-log');
});

test('progress counts only the entries this row owns', () => {
  const entries = [
    { kind: 'water', amountMl: 200, source: 'onTrail', label: 'Water Carry 0.4L' },
    { kind: 'water', amountMl: 500, source: 'onTrail', label: 'Water Carry 0.8L' },
    { kind: 'water', amountMl: 250, source: 'nearbyTrails' },
    { kind: 'food', grams: 90, source: 'onTrail', label: 'Water Carry 0.4L' },
  ];
  assert.equal(sumRowLitres(entries, 'Water Carry 0.4L'), 0.2);
  assert.equal(sumRowLitres(entries, 'Water Carry 0.8L'), 0.5);
  assert.equal(sumRowLitres(entries, 'Water Carry 1.5L'), 0, 'a row nobody drank from is zero');
});

test('the water bar counts a part as the part drunk', () => {
  const totals = onTrailTotals([{ name: 'Water Carry 0.4L', category: 'water' }], {},
    { 'Water Carry 0.4L': 0.2 });
  assert.equal(totals.waterLoggedL, 0.2);
  assert.equal(totals.logged, 0, 'the row is not counted as finished');
});

test('an empty plan says so instead of showing an empty list', () => {
  const html = onTrailBodyHtml([], {});
  assert.ok(html.indexOf('htot-empty') !== -1);
  assert.ok(html.indexOf('data-htot-log=') === -1);
});

test('the controls keep a 44px target and a visible focus ring', () => {
  const css = onTrailCss();
  assert.ok(/\.htot-log\{[^}]*min-height:44px/.test(css), 'the log row is a 44px target');
  assert.ok(/\.htot-cook\{[^}]*min-width:44px/.test(css) && /\.htot-cook\{[^}]*min-height:44px/.test(css),
    'and so is the guide door');
  assert.ok(/:focus-visible/.test(css), 'keyboard focus is visible');
  assert.ok(/prefers-reduced-motion:reduce/.test(css), 'the bar transition respects reduced motion');
});

test('the step-by-step opens IN the dialog, with one way back to the list', () => {
  // User request 2026-11-18: "when the user taps … instead of showing the meal
  // panel and then the right panel with the step by step, let us embed it here …
  // and the user can cancel or go back then I will see the normal dialog again".
  const html = onTrailGuideHtml('Oats & nuts <b>bold</b>');
  assert.ok(/data-htot-guide="1"/.test(html), 'the guide shell replaces the list in place');
  assert.ok(/data-htot-guide-back="1"/.test(html), 'a Back control returns to the list');
  assert.ok(/data-htot-guide-host="1"/.test(html), 'and the panel renders its steps into the host');
  assert.ok(/Oats &amp; nuts &lt;b&gt;bold&lt;\/b&gt;/.test(html), 'the meal name is stated, escaped');
  assert.equal(html.indexOf('<b>bold</b>'), -1, 'a meal name is text, never markup');
  assert.equal((html.match(/data-htot-log="/g) || []).length, 0, 'the guide is not a second list');
  const css = onTrailCss();
  assert.ok(/\.htot-guide-back\{[^}]*min-height:44px/.test(css), 'Back keeps a 44px target');
  assert.ok(/\.htot-guide-back:focus-visible/.test(css), 'and shows keyboard focus');
});

test('today is the reader own date, not UTC', () => {
  assert.equal(todayISO(new Date(2026, 10, 18, 23, 30)), '2026-11-18');
  assert.equal(todayISO(new Date(2026, 0, 2, 0, 5)), '2026-01-02');
});
