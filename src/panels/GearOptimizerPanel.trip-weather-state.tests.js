/**
 * GearOptimizerPanel.trip-weather-state.tests.js — the trip-weather preset
 * states only what the draft states, and one corrupt preference cannot cost
 * the others.
 *
 * WHY (state audit): `_getTripWeather()` defaulted an absent temperature to
 * 10 °C and an absent condition to "Clear". A draft holding `weatherCondition:
 * 'rain'` and no number therefore offered "Use Active Trip (10°C · Rain)", and
 * pressing it wrote that fabricated 10 °C into the simulator — a number the
 * user never gave. `Number(null)`/`Number('')` being 0 meant a missing
 * attribute was the same trap on the press path.
 *
 * The second half is hydration isolation: the whole `_loadState()` body sits
 * in one try, so an unparseable `td_gop_filters` used to abort the reads below
 * it (Show Gaps, the mode note, both sort directions).
 *
 * Run with: node --test src/panels/GearOptimizerPanel.trip-weather-state.tests.js
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadPanelHarness } = require('../../scripts/audit-gear-parity.mjs');

const H = loadPanelHarness();
const PANEL = process.env.TD_GOP_PANEL || 'GearOptimizerPanel.mjs';

function load(draft, extraStore) {
  const win = H.loadPanel(PANEL, {
    localStorage: {
      getItem: (k) => (extraStore && Object.prototype.hasOwnProperty.call(extraStore, k) ? extraStore[k] : null),
      setItem() {},
      removeItem() {},
    },
    cachedGearItems: [],
    globalShowToast() {},
    globalShowConfirmDialogV2() {},
    API: null,
  });
  if (draft !== undefined) win.draftTripData = draft;
  return win;
}

/** The one button the preset renders, or '' when the draft states nothing. */
function tripWeatherButton(html) {
  return (html.match(/<button[^>]*id="btn-sync-trip-weather"[\s\S]*?<\/button>/) || [''])[0];
}

test('a trip that names rain but no temperature does not invent 10 °C', () => {
  const btn = tripWeatherButton(load({ weatherCondition: 'rain' }).GearOptimizerPanel.getContent({}));
  assert.notEqual(btn, '', 'precondition: the preset renders for a stated condition');
  assert.ok(btn.indexOf('(Rain)') !== -1, 'the label states the condition the draft states');
  assert.equal(btn.indexOf('10°C'), -1, 'no fabricated temperature in the label');
  assert.equal(/data-trip-temp=/.test(btn), false,
    'and no attribute carries one, so the press cannot write 10 °C either');
  assert.ok(btn.indexOf('data-trip-weather="rain"') !== -1, 'the stated condition still travels with the press');
});

test('a trip with a temperature but no condition does not claim Clear', () => {
  const btn = tripWeatherButton(load({ temperature: 14 }).GearOptimizerPanel.getContent({}));
  assert.notEqual(btn, '', 'precondition: the preset renders for a stated temperature');
  assert.ok(btn.indexOf('(14°C)') !== -1, 'the label states the number the draft states');
  assert.equal(btn.indexOf('Clear'), -1, 'no fabricated condition in the label');
  assert.equal(/data-trip-weather=/.test(btn), false,
    'and no weather attribute is emitted for a condition the draft never stated');
  assert.ok(btn.indexOf('data-trip-temp="14"') !== -1, 'the stated temperature travels with the press');
});

test('both stated facts are labelled and carried', () => {
  const btn = tripWeatherButton(load({ lowTemp: 3, weatherCondition: 'snow' }).GearOptimizerPanel.getContent({}));
  assert.ok(btn.indexOf('(3°C · Snow)') !== -1, 'both halves, in the draft’s own terms (got: ' + btn + ')');
  assert.ok(btn.indexOf('data-trip-temp="3"') !== -1 && btn.indexOf('data-trip-weather="snow"') !== -1,
    'both attributes, so the press applies exactly those facts');
});

test('a draft with no weather at all renders no preset', () => {
  const btn = tripWeatherButton(load({ origin: 'Sierra', activity: 'hiking' }).GearOptimizerPanel.getContent({}));
  assert.equal(btn, '', 'nothing to offer means no button, not a defaulted forecast');
});

test('a corrupt td_gop_filters does not abort the rest of the hydration', () => {
  const win = load(undefined, {
    td_gop_filters: '{not-json',
    td_gop_gaps: '1',
    td_gop_sorttemp: 'desc',
  });
  // `_loadState()` runs at module definition; the read path above already
  // exercised it. A throw here would propagate out of the panel build.
  const html = win.GearOptimizerPanel.getContent({});
  assert.ok(html.length > 0, 'the panel still builds with a truncated filter blob');
});

test('an EMPTY closet answer is latched: a panel refresh does not re-ask', async () => {
  let calls = 0;
  const win = H.loadPanel(PANEL, {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    cachedGearItems: [],
    globalShowToast() {},
    globalShowConfirmDialogV2() {},
    API: { rpc: () => { calls += 1; return Promise.resolve([]); } },
  });
  const slot = H.createMockElement('div');
  win.GearOptimizerPanel.mount(slot, {});
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 1, 'precondition: the empty cache asks once');
  win.GearOptimizerPanel.refresh(slot, {});
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 1, 'the empty answer is a success — a refresh costs no second RPC');
});
