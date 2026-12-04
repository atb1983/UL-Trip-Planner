#!/usr/bin/env node
/**
 * The autofill button's promise is the pack's action.
 *
 * Every Apply row states a number of gear rows ("Add 19 recommended gear rows").
 * That number used to be computed by the engine's WEIGHT model
 * (`_strategyModeWeights().items`) while the press wrote `strategyPickRows`, and
 * the card drew a third list — so a button could promise rows the press did not
 * add (user report 2026-12-01: an empty closet showed four suggestions beside a
 * sheet offering nineteen; with the closet-limit switch off the card showed none
 * beside a sheet offering seventeen).
 *
 * This gate boots the card in a VM, reads each Apply row's stated count, PRESSES
 * it, and compares that number with the rows that actually landed on the
 * checklist. It fails on the first disagreement, scenario by scenario, so the
 * promise and the action cannot drift apart again.
 *
 * Scope: the promise, the press, and the DRAW. A row the press writes but the
 * card cannot render is not added in any sense the user can see (user report
 * 2026-12-02: a sheet promising 19 rows, a press writing them, and the card
 * still drawing its 3 mandatory gaps). So after the press the gate re-mounts on
 * the resulting storage and requires every added row to appear on the card. The
 * card's own gap rows answer a different question ("what does this closet lack
 * for these conditions") and are NOT asserted equal to the offer — they
 * legitimately differ (see docs/02-plugins/GEAR_OPTIMIZER_ENGINE.md §16.2b).
 *
 * Exit 1 on any disagreement; exit 0 (with the measured table) otherwise.
 */
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// The browser sources the card needs, in include order. Mirrors the boot the
// widget's own suite builds; ESM keywords are stripped so the modules land in
// one VM context, the way the classic include pipeline ships them.
const SOURCES = [
  'src/services/GearTaxonomy.mjs',
  'src/services/GearKit.mjs',
  'src/services/GearLogicCore.mjs',
  'src/utils/WeatherGrades.mjs',
  'src/components/GearItemDetail.mjs',
  'src/stores/lastApiResult.mjs',
  'src/views/widgets/GearPackCore.mjs',
  'js/card-toggle.mjs',
  'js/i18n-bridge.mjs',
  'src/views/widgets/GearPackRender.mjs',
  'js/route-ui-helpers.mjs',
  'src/views/widgets/GearAdviceWidget.mjs',
  'src/views/widgets/GearPackEditModal.mjs',
  'src/services/EffortGrade.mjs',
  'src/services/HydrationScenario.mjs',
  'src/views/widgets/GearPackWidget.mjs',
];

const strip = (src) => src
  .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
  .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
  .replace(/^\s*export\s+/gm, '');

const CLEAR = (low, high, wind) => ({
  current: JSON.stringify({ temp: high, feels_like: high, weather: [{ main: 'Clear' }], wind: { speed: wind || 4 }, rain: { '1h': 0 } }),
  forecast: JSON.stringify({ daily: [{ dt: 1760000000, temp: { min: low, max: high } }], hourly: [] }),
});

const STORAGE_STUB = (low, high, wind) => {
  const wx = CLEAR(low, high, wind);
  return {
    td_weather_current: wx.current,
    td_weather_forecast: wx.forecast,
  };
};

/**
 * Boot one card on an existing storage object.
 *
 * @param {object} storage — the pack's localStorage mirror
 * @param {Array} gear — the closet/trip list the card reads
 * @returns {{ html: Function, press: Function }}
 */
function bootCard(storage, gear) {
  const win = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: (k) => { delete storage[k]; },
    },
    lastApiResult: { totalList: gear || [], packedItems: {} },
    navigator: { language: 'en-XX' },
    addEventListener() {},
    globalShowToast() {},
    UL_ICONS: {},
    NUTRITION_CONFIG: {
      intensity: {
        rates: {
          low: { hWR: 3.5, dWR: 5, hCR: 3.5, dCR: 4.5 },
          standard: { hWR: 5, dWR: 8, hCR: 5.5, dCR: 7 },
          aerobic: { hWR: 8, dWR: 12, hCR: 10, dCR: 12 },
        },
      },
      environment: {
        tiers: [
          { tempC: 35, envMult: 1.5, exclusive: false },
          { tempC: 28, envMult: 1.3, exclusive: false },
          { tempC: 25, envMult: 1.1, exclusive: true },
        ],
      },
      electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
      human: { restWater: 0.6, restCal: 1 },
      dog: { restWater: 0.9, restCal: 1.6 },
      consumables: { kcalPerKg: 4000 },
    },
    console,
  };

  const doc = {
    createElement() { return { id: '', textContent: '', appendChild() {} }; },
    getElementById() { return null; },
    head: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
  };

  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval,
    document: doc, window: win, Date,
  };
  vm.createContext(sandbox);
  for (const rel of SOURCES) {
    try {
      vm.runInContext(strip(read(rel)), sandbox, { filename: rel });
    } catch (err) {
      throw new Error('boot failed on ' + rel + ': ' + err.message);
    }
  }

  // The card binds ONE delegated click handler on the slot (and one on the card
  // node it looked up); capturing them is what lets the gate press the real
  // control instead of re-implementing the action. The mount resolves
  // `.at-card` before it wires anything, so that lookup must answer.
  const cardClicks = [];
  const slotClicks = [];
  const cardStub = {
    _innerHTML: '',
    className: 'at-card',
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {},
    getAttribute: () => null,
    removeAttribute() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    focus() {},
    addEventListener(type, fn) { if (type === 'click') cardClicks.push(fn); },
    removeEventListener() {},
  };
  const slot = {
    _innerHTML: '',
    querySelector: (sel) => (sel === '.at-card' ? cardStub : null),
    querySelectorAll: () => [],
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    addEventListener(type, fn) { if (type === 'click') slotClicks.push(fn); },
    removeEventListener() {},
  };
  win.mountGearPackWidget(slot);

  return {
    html: () => String(slot._innerHTML || cardStub._innerHTML),
    press(mode) {
      const clicks = slotClicks.length ? slotClicks : cardClicks;
      if (!clicks.length) throw new Error('the card bound no click handler — cannot press');
      for (const fn of clicks) {
        fn({
          target: {
            closest: (sel) => (sel === '[data-gp-af-apply]' ? { getAttribute: () => mode } : null),
          },
          stopPropagation() {},
          preventDefault() {},
        });
      }
    },
  };
}

/** Boot one card on a storage object — the same boot the mount uses. */
function mountCard(spec) {
  const storage = Object.assign({
    td_gear_pack_strategy: spec.strategy || 'recommended',
    td_gear_checklist: JSON.stringify({}),
    td_shell_designer_draft: JSON.stringify(spec.draft),
  }, STORAGE_STUB(spec.wx[0], spec.wx[1], spec.wx[2]), spec.storage || {});
  return Object.assign({ storage: storage }, bootCard(storage, spec.gear || []));
}

/** Attribute text as the DOM would read it (the row attributes are escaped). */
const decodeAttr = (s) => String(s)
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&amp;/g, '&');

/** The names the card actually DREW (its rows carry the key they tick). */
const drawnNames = (html) => {
  const out = new Set();
  const re = /data-gp-(?:item|missing)="([^"]*)"/g;
  let m = re.exec(html);
  while (m) { out.add(decodeAttr(m[1])); m = re.exec(html); }
  return out;
};

/** The Apply row's own words: the count it promises, or null when it states none. */
function offerFor(html, mode) {
  // Read the label from INSIDE the button block: the row now leads with a
  // decorative stroke icon and wraps its words in `.gp-af-opt-body` (user
  // request 2026-12-04), so the text is no longer the byte after the attribute.
  const btn = new RegExp('data-gp-af-apply="' + mode + '"[\\s\\S]*?</button>').exec(html);
  const m = btn ? /class="gp-af-opt-t">([^<]*)</.exec(btn[0]) : null;
  if (!m) return { present: false, label: '', count: null };
  const label = m[1];
  const n = /^Add (\d+) /.exec(label);
  return { present: true, label, count: n ? Number(n[1]) : null };
}

const checklistKeys = (storage) => {
  try { return Object.keys(JSON.parse(storage.td_gear_checklist || '{}')); } catch { return []; }
};

const RUNNING = { origin: 'Sierra', tempLow: 3, tempHigh: 4, activity: 'running', nights: 0 };
const SNOW_NIGHT = { origin: 'Sierra', tempLow: -4, tempHigh: 2, activity: 'hiking', nights: 1, durationDays: 2 };

const SCENARIOS = [
  {
    name: 'empty closet, 3–4 °C running day, Recommended',
    spec: { draft: RUNNING, wx: [3, 4, 4], gear: [], strategy: 'recommended' },
    mode: 'recommended',
  },
  {
    name: 'empty closet, 3–4 °C running day, Ultralight',
    spec: { draft: RUNNING, wx: [3, 4, 4], gear: [], strategy: 'ultralight' },
    mode: 'ultralight',
  },
  {
    name: 'one owned item, 3–4 °C running day, Recommended',
    spec: {
      draft: RUNNING, wx: [3, 4, 4],
      gear: [{ name: 'Sun Hoody', category: 'Clothing', weight: 180 }],
      strategy: 'recommended',
    },
    mode: 'recommended',
  },
  {
    name: 'empty closet, −4–2 °C overnight hike, Recommended',
    spec: { draft: SNOW_NIGHT, wx: [-4, 2, 20], gear: [], strategy: 'recommended' },
    mode: 'recommended',
  },
  {
    // The switch narrows the LIST, so the sheet must stop promising rows the
    // press will not write (2026-12-01: card 0 rows, sheet 17).
    name: 'closet-limit switch OFF, empty closet, Recommended',
    spec: {
      draft: RUNNING, wx: [3, 4, 4], gear: [], strategy: 'recommended',
      storage: { td_gp_autofill_prefs: JSON.stringify({ outside: false }) },
    },
    mode: 'recommended',
  },
];

const failures = [];
const rows = [];

for (const scenario of SCENARIOS) {
  let card;
  try {
    card = mountCard(scenario.spec);
  } catch (err) {
    failures.push(scenario.name + ' — ' + err.message);
    continue;
  }
  const offer = offerFor(card.html(), scenario.mode);
  if (!offer.present) {
    failures.push(scenario.name + ' — the Apply row for ' + scenario.mode + ' is missing from the sheet');
    continue;
  }
  const before = checklistKeys(card.storage);
  try {
    card.press(scenario.mode);
  } catch (err) {
    failures.push(scenario.name + ' — the press threw: ' + err.message);
    continue;
  }
  const after = checklistKeys(card.storage);
  const addedNames = after.filter((k) => before.indexOf(k) === -1);
  const added = addedNames.length;
  // WHAT THE CARD DRAWS ON THE NEXT PAINT. A written row the card cannot render
  // is a row the user never got (2026-12-02: sheet 19, press wrote 19, card
  // still drew its 3 mandatory gaps), so the gate re-mounts on the resulting
  // storage and requires every added name to be on the card.
  let undrawn = [];
  try {
    const redrawn = drawnNames(bootCard(card.storage, scenario.spec.gear || []).html());
    undrawn = addedNames.filter((n) => !redrawn.has(n));
  } catch (err) {
    failures.push(scenario.name + ' — the card could not be re-mounted after the press: ' + err.message);
  }
  rows.push({
    scenario: scenario.name,
    promise: offer.count === null ? '(none)' : String(offer.count),
    wrote: String(added),
    drawn: String(added - undrawn.length),
    label: offer.label,
  });
  if (undrawn.length) {
    failures.push(scenario.name + ' — the press wrote ' + undrawn.length
      + ' row(s) the card cannot draw: ' + JSON.stringify(undrawn));
  }
  if (offer.count === null) {
    if (added !== 0) {
      failures.push(scenario.name + ' — the row states no count ("' + offer.label + '") yet the press wrote '
        + added + ' row(s): ' + JSON.stringify(after.filter((k) => before.indexOf(k) === -1)));
    }
    continue;
  }
  if (added !== offer.count) {
    failures.push(scenario.name + ' — the row promises ' + offer.count + ' row(s) ("' + offer.label
      + '") and the press wrote ' + added + ': '
      + JSON.stringify(after.filter((k) => before.indexOf(k) === -1)));
  }
}

const pad = (s, n) => (s + ' '.repeat(n)).slice(0, n);
console.log('[gear-pack-offer-parity] what the Apply row promises vs what its press writes and the card draws');
for (const r of rows) {
  console.log('  ' + pad(r.scenario, 52) + ' promise ' + pad(r.promise, 6) + ' wrote ' + pad(r.wrote, 4) + ' drawn ' + r.drawn);
}

if (failures.length) {
  console.error('\n✗ audit-gear-pack-offer-parity: ' + failures.length + ' disagreement(s)');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('\n✓ audit-gear-pack-offer-parity: every Apply row adds exactly the rows it names, and the card draws them ('
  + rows.length + ' scenario(s))');
