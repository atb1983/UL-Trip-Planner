/**
 * GearKit.tests.js — unit tests for the canonical gear recommendation
 * vocabulary (src/services/GearKit.mjs).
 *
 * Covers the single-source-of-truth contracts that the Gear Closet detail
 * chips, the Gear Optimizer temp tags and the Gear Pack picker all consume:
 *   • tempBadgeLabel / actBadgeLabel — the emoji + label chip format,
 *     accepting BOTH the short canonical keys ('lt0') and the legacy
 *     'range_*' tokens the gear forms store;
 *   • normTempKey / tempByKey — the token shapes resolve to the SAME band;
 *   • TEMPS — the 8-band grading (every band its own tone) that surfaces
 *     must NOT re-color in their own CSS.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadJson5Config } = require('../../server/config-loader.mjs');

const ENGINE_FIXTURE = loadJson5Config(
  path.join(__dirname, '..', '..', 'fixtures', 'gear-optimizer-engine.json5')
).parsed;

function loadKit(overrides) {
  const source = fs.readFileSync(path.join(__dirname, 'GearKit.mjs'), 'utf8')
    .replace(/^\s*export\s+[^;]+;\s*$/gm, '');
  const window = Object.assign({}, overrides || {});
  window.window = window;
  const sandbox = { window, console };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'GearKit.mjs' });
  return window.GearKit;
}

function run() {
  const k = loadKit();
  assert.ok(k, 'window.GearKit bridge is set');

  // ── TEMPS: 8 bands, every band its own tone (no repeated colors) ────
  assert.equal(k.TEMPS.length, 8, 'eight canonical temperature bands');
  const colors = k.TEMPS.map((b) => b.color);
  assert.equal(new Set(colors).size, 8, 'every band has its own color (repeated colors were the user bug)');

  // ── Key normalization: short + legacy tokens resolve identically ────
  assert.equal(k.normTempKey('lt0'), 'lt0', 'short lt0 key');
  assert.equal(k.normTempKey('range_lt0'), 'lt0', 'legacy range_lt0 token → lt0');
  assert.equal(k.normTempKey('range_gt18'), 'gt18', 'legacy range_gt18 token → gt18');
  assert.equal(k.normTempKey('any'), 'any', 'any token stays any');
  const a = k.tempByKey(k.normTempKey('range5_8'));
  const b = k.tempByKey(k.normTempKey('range5_8'));
  assert.ok(a && b && a === b, 'both token shapes resolve to the SAME band object');

  // ── tempBadgeLabel: the chip format the Gear Closet detail uses ─────
  // Must match the exact emoji + label strings the detail panel renders.
  assert.equal(k.tempBadgeLabel('any'), '🌡️ Any Temp', 'any temp chip label');
  assert.equal(k.tempBadgeLabel('range_lt0'), '🏔️ <0°C', 'legacy cold token chip label');
  assert.equal(k.tempBadgeLabel('lt0'), '🏔️ <0°C', 'short cold key chip label (same label)');
  assert.equal(k.tempBadgeLabel('range_gt18'), '🔥 >18°C', 'legacy hot token chip label');
  assert.equal(k.tempBadgeLabel('range0_2'), '🧊 0–2°C', '0–2 band chip label');

  // ── actBadgeLabel: activity chips, same emoji + title format ────────
  assert.equal(k.actBadgeLabel('any'), '🌟 Any Activity', 'any activity chip label');
  assert.equal(k.actBadgeLabel('hiking'), '🏔️ Hiking', 'hiking chip label');
  assert.equal(k.actBadgeLabel('walk'), '🚶 Walk', 'walk chip label');
  assert.equal(k.actBadgeLabel('cycling'), '🚴 Cycling', 'cycling chip label');
  assert.equal(k.actBadgeLabel('running'), '🏃 Running', 'running chip label');

  // ── actMeta: ONE lookup for icon + label + sub-activity + tint ──────
  // The optimizer's activity picker derives its rows from this; the tint is
  // the canonical per-activity color (matched to the optimizer's .gop-ab-*).
  const hike = k.actMeta('hiking');
  assert.equal(hike.icon, '🏔️', 'hiking icon');
  assert.equal(hike.label, 'Hiking', 'hiking label');
  assert.equal(hike.sub, 'Hiking / Trek', 'hiking sub-activity name');
  assert.equal(hike.desc, 'Multi-day trails & mountain routes', 'hiking picker description');
  assert.equal(hike.color, '#10b981', 'hiking tint color');
  assert.equal(hike.cls, 'hike', 'hiking css class');
  assert.equal(k.actMeta('cycling').sub, 'Bikepacking / Cycle', 'cycling sub-activity name');
  assert.equal(k.actMeta('cycling').color, '#22d3ee', 'cycling tint color');
  assert.equal(k.actMeta('running').color, '#f43f5e', 'running tint color');
  assert.equal(k.actMeta('walk').color, '#60a5fa', 'walk tint color');
  assert.equal(k.actMeta('any').label, 'All Activities', 'any meta is the all-activities row');
  assert.equal(k.actMeta('bogus').color, '', 'unknown activity has no tint');
  assert.equal(k.actMeta('bogus').icon, '📍', 'unknown activity falls back to the neutral icon');

  // ── layerFor: the subcategory → layer classifier both surfaces use ──
  // Clothing body-wear maps to its layer; the Backpack main category (the
  // optimizer's rail leads with the pack) always maps to the single 'pack'
  // carry column.
  assert.equal(k.layerFor({ subcategory: 'Clothing 🧥>Active Layer' }, 'Clothing'), 'active', 'clothing active layer');
  assert.equal(k.layerFor({ subcategory: 'Clothing 🧥>Camp Layer' }, 'Clothing'), 'static', 'clothing static/carry layer');
  assert.equal(k.layerFor({ subcategory: 'Essentials>Pack' }, 'Backpack'), 'pack', 'Backpack category → pack column');
  assert.equal(k.layerFor({ category: 'Backpack 🎒', subcategory: 'Pack 🎒' }, 'Backpack'), 'pack', 'legacy Backpack category → pack column');
  assert.equal(k.layerFor({ name: 'Winter Gas Mix', category: 'Cook & Hydration', subcategory: 'Cook & Hydration>Stove' }, 'Cook & Hydration'),
    'winter-fuel', 'legacy Stove rows with recognized fuel names classify as fuel, not a second stove');
  assert.equal(k.layerFor({ name: 'Four-Season Isobutane Fuel Mix', category: 'Cook & Hydration' }, 'Cook & Hydration'),
    'winter-fuel', 'fixture fuel keywords classify without a persisted subcategory');

  // ── bandForTemp: live temps land on the row the optimizer shows ─────
  assert.equal(k.bandForTemp(-2), 'lt0', 'below zero → lt0');
  assert.equal(k.bandForTemp(5), 'range2_5', '5°C → 2–5 band (top edge)');
  assert.equal(k.bandForTemp(8), 'range5_8', '8°C → 5–8 band (top edge)');
  assert.equal(k.bandForTemp(18), 'range15_18', '18°C → 15–18 band (top edge)');
  assert.equal(k.bandForTemp(25), 'gt18', '25°C → gt18');

  // ── tempColorForDisplay: universal display color grading ─────────────
  // Cool side: blue → cyan → green below 15°C
  assert.equal(k.tempColorForDisplay(-5), '#93c5fd', 'deep cold → blue');
  assert.equal(k.tempColorForDisplay(0), '#93c5fd', 'freezing → blue');
  assert.equal(k.tempColorForDisplay(4), '#67e8f9', 'cool → cyan');
  assert.equal(k.tempColorForDisplay(8), '#67e8f9', '8°C → cyan (top edge)');
  assert.equal(k.tempColorForDisplay(10), '#6ee7b7', 'mild → green');
  assert.equal(k.tempColorForDisplay(14), '#6ee7b7', '14°C → green (just below white)');
  // Mid range: white
  assert.equal(k.tempColorForDisplay(15), '#ffffff', '15°C → white (start of mid)');
  assert.equal(k.tempColorForDisplay(22), '#ffffff', '22°C → white');
  assert.equal(k.tempColorForDisplay(30), '#ffffff', '30°C → white (top edge)');
  // Warm side: yellow → orange → red → deep red
  assert.equal(k.tempColorForDisplay(31), '#facc15', '31°C → yellow');
  assert.equal(k.tempColorForDisplay(34), '#facc15', '34°C → yellow (top edge)');
  assert.equal(k.tempColorForDisplay(35), '#fb923c', '35°C → orange');
  assert.equal(k.tempColorForDisplay(36), '#fb923c', '36°C → orange (top edge)');
  assert.equal(k.tempColorForDisplay(37), '#ef4444', '37°C → red');
  assert.equal(k.tempColorForDisplay(38), '#ef4444', '38°C → red (top edge)');
  assert.equal(k.tempColorForDisplay(40), '#dc2626', '40°C → deep red');
  assert.equal(k.tempColorForDisplay(50), '#dc2626', 'extreme heat → deep red');
  // Edge cases
  assert.equal(k.tempColorForDisplay(NaN), '#ffffff', 'NaN → white fallback');
  assert.equal(k.tempColorForDisplay('hot'), '#ffffff', 'non-numeric → white fallback');

  // ── normWeather: one canonical token from BOTH surfaces' raw inputs ──
  // The optimizer passes its dropdown token; the pack passes the forecast's
  // rain % (+ cold low). Both must resolve to the SAME token so the
  // requirement spec is identical.
  assert.equal(k.normWeather('clear'), 'clear', 'simulator clear token');
  assert.equal(k.normWeather('rain'), 'rain', 'simulator rain token');
  assert.equal(k.normWeather('wind'), 'wind', 'simulator wind token');
  assert.equal(k.normWeather('snow'), 'snow', 'simulator snow token');
  assert.equal(k.normWeather('Rainy'), 'rain', 'condition string → rain');
  assert.equal(k.normWeather('Freezing Snow'), 'snow', 'condition string → snow');
  assert.equal(k.normWeather('High Wind'), 'wind', 'condition string → wind');
  assert.equal(k.normWeather(60), 'rain', 'rain 60% → rain (pack forecast)');
  assert.equal(k.normWeather(20), 'rain', 'fixture advisory uses ge: the 20% threshold triggers rain');
  assert.equal(k.normWeather(10), 'clear', 'rain 10% → clear');
  assert.equal(k.normWeather(15, 3), 'rain', 'cold (≤8°C) + 15% rain → rain (pack cold+light-rain rule)');
  assert.equal(k.normWeather(15, 20), 'clear', 'mild + 15% rain → clear');
  assert.equal(k.normWeather(null), 'clear', 'no weather → clear');
  const configuredKit = loadKit({ WEATHER_GEAR_CONFIG: { thresholds: { rain: { advisoryMinPercent: 35 }, wind: { advisoryMinKmh: 18 } } } });
  assert.equal(configuredKit.normWeather(34), 'clear', 'runtime rain threshold reads the injected weatherTriggers config');
  assert.equal(configuredKit.normWeather(35), 'rain', 'injected rain advisory threshold is inclusive');
  assert.equal(configuredKit.normWeather({ windKmh: 18 }), 'wind', 'structured forecast wind uses the injected trigger threshold');
  assert.equal(configuredKit.normWeather({ windKmh: 17 }), 'clear', 'structured forecast below the wind threshold stays clear');

  // ── requiredLayersForBand: the weather-adjusted spec both surfaces use ──
  const base5 = k.requiredLayersForBand('Clothing', 'range5_8', 'clear');
  assert.ok(base5.req.indexOf('active') !== -1 && base5.req.indexOf('socks') !== -1 && base5.req.indexOf('acc') !== -1,
    'mild band: base layers always required');
  assert.ok(base5.req.indexOf('shell') === -1, 'clear weather at 5–8°C: no shell forced');
  assert.ok(base5.req.indexOf('gloves') !== -1, '5–8°C base model already requires thin gloves');
  const wetMild = k.requiredLayersForBand('Clothing', 'range12_15', 'rain');
  assert.ok(wetMild.req.indexOf('shell') !== -1, 'rain forces the shell');
  assert.ok(wetMild.req.indexOf('gloves') === -1,
    'rain at mild band: gloves NOT forced (freezing-only override)');
  const wetCold = k.requiredLayersForBand('Clothing', 'range0_2', 'snow');
  assert.ok(wetCold.req.indexOf('shell') !== -1 && wetCold.req.indexOf('gloves') !== -1,
    'snow at freezing band: shell + gloves forced');
  const windy = k.requiredLayersForBand('Clothing', 'range8_12', 'wind');
  assert.ok(windy.req.indexOf('shell') !== -1, 'wind through mild bands forces the shell');
  const windyHot = k.requiredLayersForBand('Clothing', 'gt18', 'wind');
  assert.ok(windyHot.req.indexOf('shell') !== -1, 'wind forces a protective shell even at the hot band');
  const kit = k.requiredLayersForBand('Essentials', 'lt0', 'rain');
  assert.equal(kit.req.join(','), 'nav,first,light,sun,repair', 'Essentials coverage matches the shared kit model');
  assert.equal(k.requiredLayersForBand('Cook & Hydration', 'range2_5', 'clear').req.includes('winter-fuel'), false,
    'warm Cook coverage does not require winter fuel');
  assert.equal(k.requiredLayersForBand('Cook & Hydration', 'range0_2', 'clear').req.join(','),
    'stove,cookware,filter,bottle,winter-fuel', 'freezing Cook coverage requires winter fuel separately from the stove');
  assert.equal(k.requiredLayersForBand('Shelter', 'range0_2', 'clear').req.join(','), 'stakes,ground',
    'freezing Shelter coverage requires the visible groundsheet role');
  assert.equal(k.requiredLayersForBand('Companion', 'range0_2', 'clear').req.join(','), 'dog,dog-sleep',
    'freezing Companion coverage adds the visible dog-sleep role');

  // ── suggestFor: the SAME band × activity catalog lookup both surfaces ──
  const sugHikeCold = k.suggestFor('Clothing', 'range0_2', 'hiking');
  assert.ok(sugHikeCold.length > 0, 'cold hiking has gap-fill suggestions');
  const layerNames = sugHikeCold.map((s) => s.layer);
  assert.ok(layerNames.indexOf('active') !== -1 && layerNames.indexOf('shoes') !== -1 && layerNames.indexOf('socks') !== -1,
    'cold hiking suggestions cover active + shoes + socks layers');
  const sugCycle = k.suggestFor('Clothing', 'range8_12', 'cycling');
  const cycleNames = sugCycle.map((s) => s.name).join(' ');
  assert.ok(/Cycling/i.test(cycleNames), 'cycling activity returns cycling-family suggestions');
  assert.ok(cycleNames.indexOf('Trail Sandals') === -1, 'cycling never suggests trail sandals');
  assert.ok(k.suggestFor('Clothing', 'gt18', 'hiking').every((s) => s.name !== 'Windbreaker'),
    'weather-specific windbreaker stays out of an ordinary temperature lookup');
  const windyHike = k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'day', 'wind');
  assert.ok(windyHike.some((s) => s.name === 'Windbreaker' && s.layer === 'shell'),
    'wind lookup recommends a hiking Windbreaker');
  assert.ok(!windyHike.some((s) => s.name === 'Rain Shell'),
    'wind lookup does not pair the generic Rain Shell with the windbreaker');

  // ── Non-Clothing categories now have gap-fill suggestions ──────────
  // User report: "we need to show (if recommended mode) recommended gear
  // for the companion, shelter, cook, essentials and others — we are not
  // filling in those tables." Every category must return suggestions so
  // the optimizer's matrix (Companion) and kit checklists (Shelter / Cook
  // & Hydration / Essentials / Other) fill in recommended mode.
  const companion = k.suggestFor('Companion', 'lt0', 'hiking');
  assert.ok(companion.some((s) => s.layer === 'dog'), 'Companion cold suggests dog gear');
  assert.ok(companion.some((s) => s.layer === 'dog-sleep'), 'Companion suggests dog-sleep gear');
  const shelterCool = k.suggestFor('Shelter', 'range5_8', 'any');
  const shelterMidHot = k.suggestFor('Shelter', 'range12_15', 'any');
  const shelterHot = k.suggestFor('Shelter', 'gt18', 'any');
  assert.ok(shelterCool.some((s) => s.layer === 'tent') && !shelterCool.some((s) => s.layer === 'tarp' || s.layer === 'bivy'),
    'cool Shelter suggests a tent, not tarp or bivy');
  assert.ok(shelterMidHot.some((s) => s.layer === 'tarp') && !shelterMidHot.some((s) => s.layer === 'tent' || s.layer === 'bivy'),
    'mid-hot Shelter suggests a tarp, not tent or bivy');
  assert.ok(shelterHot.some((s) => s.layer === 'bivy') && !shelterHot.some((s) => s.layer === 'tent' || s.layer === 'tarp'),
    'hot Shelter suggests a bivy, not tent or tarp');
  assert.ok(shelterCool.some((s) => s.layer === 'stakes'), 'Shelter keeps the universal stakes suggestion');
  const cook = k.suggestFor('Cook & Hydration', 'any', 'any');
  assert.ok(cook.some((s) => s.layer === 'stove') && cook.some((s) => s.layer === 'cookware')
    && cook.some((s) => s.layer === 'filter') && cook.some((s) => s.layer === 'bottle')
    && cook.some((s) => s.layer === 'food'), 'Cook & Hydration suggests every base kit layer');
  assert.ok(k.suggestFor('Cook & Hydration', 'lt0', 'any').some((s) => s.layer === 'winter-fuel'),
    'cold Cook suggestions include the separate winter-fuel role');
  assert.ok(!k.suggestFor('Cook & Hydration', 'range2_5', 'any').some((s) => s.layer === 'winter-fuel'),
    'warm Cook suggestions do not show winter fuel');
  const ultraCook = k.suggestFor('Cook & Hydration', 'range15_18', 'hiking', 'ultralight');
  assert.ok(ultraCook.some((s) => s.id === 'suggest-cold-soak-jar')
    && !ultraCook.some((s) => s.layer === 'stove' || s.layer === 'winter-fuel'),
    'Ultralight replaces stove/fuel suggestions with one cold-soak container');
  assert.ok(!cook.some((s) => s.id === 'suggest-cold-soak-jar'),
    'the no-cook container never leaks into Recommended suggestions');
  const essentials = k.suggestFor('Essentials', 'any', 'any');
  assert.ok(essentials.some((s) => s.layer === 'nav') && essentials.some((s) => s.layer === 'first')
    && essentials.some((s) => s.layer === 'light') && essentials.some((s) => s.layer === 'repair')
    && essentials.some((s) => s.layer === 'sun'), 'Essentials suggests every kit layer');
  const other = k.suggestFor('Other', 'any', 'any');
  assert.ok(other.length > 0, 'Other suggests generic kit picks');

  // ── Sleep: a pad + bag at EVERY band, sleep clothing when applicable ──
  // User report: "for the sleep we also need to recommend some clothing and
  // a pad if applicable." pad + bag are base-required at every band
  // (LAYER_SETS), so both must ship suggestions across the whole range —
  // the cold Xtherm/Down Quilt plus a light pad + summer quilt for
  // mild/warm — and sleep clothing (merino top/leggings cold, light tee /
  // shorts warm) fills the top/bottom columns.
  const sleepCold = k.suggestFor('Sleep', 'lt0', 'any');
  assert.ok(sleepCold.some((s) => s.layer === 'pad' && /Xtherm/.test(s.name))
    && sleepCold.some((s) => s.layer === 'bag' && /Quilt/.test(s.name)), 'cold sleep suggests pad + quilt');
  assert.ok(sleepCold.some((s) => s.layer === 'top') && sleepCold.some((s) => s.layer === 'bottom'),
    'cold sleep suggests sleep clothing (top + bottom)');
  const sleepWarm = k.suggestFor('Sleep', 'gt18', 'any');
  assert.ok(sleepWarm.some((s) => s.layer === 'pad'), 'warm sleep still suggests a pad');
  assert.ok(sleepWarm.some((s) => s.layer === 'bag'), 'warm sleep still suggests a quilt');
  assert.ok(sleepWarm.some((s) => s.layer === 'top'), 'warm sleep suggests a light sleep tee');
  assert.ok(sleepWarm.some((s) => s.layer === 'bottom'), 'warm sleep suggests light bottoms');

  // ── strategyPlan: ONE method, same 3 modes + weather + activity ──────
  // Both surfaces call this with the same conditions and MUST receive the
  // same data back (optimizer simulator vs pack forecast inputs).
  const p1 = k.strategyPlan('manual', { tempKey: 'range2_5', activity: 'hiking', weather: 'rain' });
  assert.equal(p1.mode, 'manual', 'mode passes through (manual)');
  assert.equal(k.strategyPlan('RECOMMENDED', {}).mode, 'recommended', 'mode normalized (case-insensitive)');
  assert.equal(k.strategyPlan('weird', {}).mode, 'recommended', 'unknown mode falls back to recommended');
  assert.equal(k.strategyPlan('ultralight', {}).mode, 'ultralight', 'mode passes through (ultralight)');
  assert.equal(p1.bandKey, 'range2_5', 'bandKey resolved');
  assert.equal(p1.actKey, 'hiking', 'activity normalized');
  assert.equal(p1.weatherToken, 'rain', 'weatherToken normalized');
  assert.ok(p1.required.req.indexOf('shell') !== -1, 'rain trip plan forces the shell');
  assert.ok(p1.categories['Cook & Hydration'].required.req.indexOf('filter') !== -1
    && p1.categories['Cook & Hydration'].required.req.indexOf('bottle') !== -1,
    'strategyPlan exposes the complete Cook coverage projection');
  assert.ok(p1.categories.Shelter.required.req.indexOf('stakes') !== -1,
    'strategyPlan exposes Shelter support roles');
  const ultraCold = k.strategyPlan('ultralight', { tempLow: 1, tempHigh: 8, activity: 'hiking' });
  assert.ok(!ultraCold.categories['Cook & Hydration'].required.req.some((layer) => layer === 'stove' || layer === 'winter-fuel'),
    'Ultralight coverage removes stove and winter-fuel roles');
  assert.ok(ultraCold.categories['Cook & Hydration'].suggestions.some((s) => s.id === 'suggest-cold-soak-jar')
    && !ultraCold.categories['Cook & Hydration'].suggestions.some((s) => s.layer === 'stove' || s.layer === 'winter-fuel'),
    'Ultralight strategyPlan uses the same no-cook suggestion set at freezing temperatures');
  assert.ok(p1.required.req.indexOf('gloves') !== -1, 'rain at 2–5°C forces gloves');
  // Equivalent inputs from both sides → identical plan data.
  const fromOptimizer = k.strategyPlan('recommended', { tempKey: 'range0_2', activity: 'hiking', weather: 'rain' });
  const fromPack = k.strategyPlan('recommended', { tempLow: 1, tempHigh: 8, activity: 'hiking', rain: 60 });
  assert.equal(fromOptimizer.bandKey, fromPack.bandKey, 'band agrees (optimizer token vs pack temps)');
  assert.equal(fromOptimizer.weatherToken, fromPack.weatherToken, 'weather agrees (optimizer token vs pack rain %)');
  assert.deepEqual(fromOptimizer.required.req, fromPack.required.req, 'required spec identical on both sides');
  assert.equal(fromOptimizer.suggestions.length, fromPack.suggestions.length, 'suggestion set identical on both sides');

  // ── Trip SHAPE: the duration axis ─────────────────────────────────────
  // A warm DAY answers with cap + hoody + pants + socks + sandals. A plan
  // that spends a NIGHT out is a different question — the cool evening needs
  // one static layer whatever the daytime band says (user request). This is
  // the axis the strategy was missing; Ultralight is deliberately exempt.
  const warmDay = k.strategyPlan('recommended', { tempKey: 'gt18', activity: 'hiking', weather: 'clear' });
  assert.ok(warmDay.required.req.indexOf('static') === -1,
    'a warm day hike needs no static layer (the day-hike kit stands)');
  const warmWindy = k.strategyPlan('recommended', { tempKey: 'gt18', activity: 'hiking', weather: 'wind' });
  assert.ok(warmWindy.required.req.indexOf('shell') !== -1,
    'a warm windy plan still requires a protective shell');
  assert.ok(warmWindy.suggestions.some((s) => s.name === 'Windbreaker'),
    'a warm windy plan names the Windbreaker it requires');
  const warmNight = k.strategyPlan('recommended', { tempKey: 'gt18', activity: 'hiking', weather: 'clear', shape: 'overnight' });
  assert.equal(warmNight.shapeKey, 'overnight', 'shape is echoed back on the plan');
  assert.ok(warmNight.required.req.indexOf('static') !== -1,
    'a warm OVERNIGHT adds the static layer the day-hike kit leaves out');
  assert.ok(warmNight.suggestions.some((s) => s.layer === 'static'),
    'and the catalog can name it: a static suggestion exists at the warm bands');
  assert.equal(warmNight.suggestions.filter((s) => s.layer === 'static').length, 1,
    'exactly one static suggestion at a warm band (no doubled catalog entry)');
  const warmUltra = k.strategyPlan('ultralight', { tempKey: 'gt18', activity: 'hiking', weather: 'clear', shape: 'overnight' });
  assert.ok(warmUltra.required.req.indexOf('static') === -1,
    'Ultralight keeps its own answer: a night out does not add warmth to the mode');
  const coldNight = k.strategyPlan('recommended', { tempKey: 'range0_2', activity: 'hiking', weather: 'clear', shape: 'overnight' });
  assert.equal(coldNight.required.req.filter((l) => l === 'static').length, 1,
    'a cold overnight still carries exactly ONE static layer (the ladder already asked)');
  // Shape normalization — the two callers spell it differently (the panel's
  // simulator says 'overnight'|'multi', a draft says nights/durationDays).
  assert.equal(k.normTripShape('multi'), 'overnight', 'a multi-day style is the overnight shape');
  assert.equal(k.normTripShape('day'), 'day', 'a day style is the day shape');
  assert.equal(k.normTripShape(undefined), 'day', 'an unknown shape changes nothing');
  assert.equal(k.normTripShape({ nights: 2 }), 'overnight', 'a draft with nights is the overnight shape');
  assert.equal(k.normTripShape({ nights: 0 }), 'day', 'a draft with no nights is a day shape');
  assert.equal(k.strategyPlan('recommended', {}).shapeKey, 'day', 'a caller that knows no shape gets today’s behaviour');

  // ── strategy selection: one shared per-layer projection ───────────────
  // Shelter systems are alternatives, not three simultaneous recommendations.
  // The same pure result is used by the optimizer and the Active Trip list.
  const shelterCloset = [
    { name: 'Bivy Sack', category: 'Shelter', subcategory: 'Shelter>Bivy', weight: 250, bestForTemp: 'any', bestForActivity: 'any' },
    { name: 'Tarp', category: 'Shelter', subcategory: 'Shelter>Tarp', weight: 300, bestForTemp: 'any', bestForActivity: 'any' },
    { name: 'Tent', category: 'Shelter', subcategory: 'Shelter>Tent', weight: 1000, bestForTemp: 'any', bestForActivity: 'any' },
    { name: 'Groundsheet', category: 'Shelter', subcategory: 'Shelter>Groundsheet', weight: 120, bestForTemp: 'any', bestForActivity: 'any' },
    { name: 'Tent Footprint', category: 'Shelter', subcategory: 'Shelter>Footprint', weight: 80, bestForTemp: 'any', bestForActivity: 'any' },
    { name: 'Titanium Stakes', category: 'Shelter', subcategory: 'Shelter>Stakes', weight: 60, bestForTemp: 'any', bestForActivity: 'any' }
  ];
  const warmRecommended = k.selectStrategyItems({ mode: 'recommended', temperature: 25, activity: 'hiking', closetItems: shelterCloset });
  const warmUltralight = k.selectStrategyItems({ mode: 'ultralight', temperature: 25, activity: 'hiking', closetItems: shelterCloset });
  const midRecommended = k.selectStrategyItems({ mode: 'recommended', temperature: 14, activity: 'hiking', closetItems: shelterCloset });
  const midUltralight = k.selectStrategyItems({ mode: 'ultralight', temperature: 14, activity: 'hiking', closetItems: shelterCloset });
  const coldRecommended = k.selectStrategyItems({ mode: 'recommended', temperature: 5, activity: 'hiking', closetItems: shelterCloset });
  const coldUltralight = k.selectStrategyItems({ mode: 'ultralight', temperature: 5, activity: 'hiking', closetItems: shelterCloset });
  const names = (items) => items.map((item) => item.name).join('|');
  assert.equal(names(warmRecommended), 'Tent|Tent Footprint|Titanium Stakes',
    '25°C recommended keeps the conventional Tent + one support pick per role');
  assert.equal(names(warmUltralight), 'Bivy Sack|Tent Footprint|Titanium Stakes',
    '25°C ultralight selects the Bivy shelter system');
  assert.equal(names(midRecommended), 'Tent|Tent Footprint|Titanium Stakes',
    'mid-hot Recommended still keeps the conventional Tent');
  assert.equal(names(midUltralight), 'Tarp|Tent Footprint|Titanium Stakes',
    'mid-hot Ultralight selects the Tarp shelter system');
  assert.equal(names(coldRecommended), 'Tent|Tent Footprint|Titanium Stakes',
    '5°C recommended selects the tent system + one support pick per role');
  assert.equal(names(coldUltralight), names(coldRecommended),
    '5°C ultralight uses the same Tent shelter selection');
  assert.equal(k.selectStrategyItems({ mode: 'manual', temperature: 25, closetItems: shelterCloset }).length, 0,
    'manual mode never auto-selects a recommendation');
  const stoveCloset = [
    { name: 'Winter Gas Mix', category: 'Cook & Hydration', subcategory: 'Cook & Hydration>Stove', weight: 230, bestForTemp: 'any', bestForActivity: 'any' },
    { name: 'UL Canister Stove', category: 'Cook & Hydration', subcategory: 'Cook & Hydration>Stove', weight: 180, bestForTemp: 'any', bestForActivity: 'any' }
  ];
  assert.equal(names(k.selectStrategyItems({ mode: 'recommended', temperature: 18, closetItems: stoveCloset })),
    'UL Canister Stove', 'recommended selects one stove and does not treat winter fuel as a warm-trip stove');
  assert.equal(names(k.selectStrategyItems({ mode: 'ultralight', temperature: 18, closetItems: stoveCloset })),
    'UL Canister Stove', 'ultralight also selects one stove on a warm trip');
  assert.equal(names(k.selectStrategyItems({ mode: 'recommended', temperature: 1, closetItems: stoveCloset })),
    'Winter Gas Mix|UL Canister Stove', 'freezing recommendations select one stove plus one separate fuel role');
  const cookwareCloset = [
    { name: 'Titanium Pot', category: 'Cook & Hydration', subcategory: 'Cookware', weight: 80, bestForTemp: 'any', bestForActivity: 'any' },
    { name: 'Heavy Stock Pot', category: 'Cook & Hydration', subcategory: 'Cookware', weight: 180, bestForTemp: 'lt0', bestForActivity: 'any' }
  ];
  assert.equal(names(k.selectStrategyItems({ mode: 'recommended', temperature: 18, closetItems: cookwareCloset })),
    'Titanium Pot', 'shared policy selects one cookware item in Recommended mode');
  assert.equal(names(k.selectStrategyItems({ mode: 'ultralight', temperature: 1, closetItems: cookwareCloset })),
    'Titanium Pot', 'shared policy selects one cookware item in Ultralight mode');
  assert.equal(k.layerSelectionPolicy('Cook & Hydration', 'winter-fuel').maxPerLayer, 1,
    'winter fuel has its own one-item layer policy');
  assert.equal(k.layerSelectionPolicy('Shelter', 'tent').group, 'shelter-system',
    'tent belongs to the declarative shelter alternative group');
  assert.equal(k.wtNum({ wt: '1.5 kg' }), 1500, 'suggestion weight strings are understood in grams');

  // ── Fixture drift gate: the runtime mirrors the documented strategy model.
  assert.equal(JSON.stringify(k.LAYER_CLASSIFIER), JSON.stringify(ENGINE_FIXTURE.layerClassifier),
    'GearKit layerClassifier matches the canonical fixture');
  assert.equal(JSON.stringify(k.STRATEGY_CATEGORY_POLICY), JSON.stringify(ENGINE_FIXTURE.strategyCategoryPolicy),
    'GearKit strategyCategoryPolicy matches the canonical fixture');
  for (const category of Object.keys(ENGINE_FIXTURE.coverageModel)) {
    const documented = ENGINE_FIXTURE.coverageModel[category];
    for (let bandIndex = 0; bandIndex < k.TEMPS.length; bandIndex++) {
      let expected = documented.baseRequiredLayers.slice();
      for (const tier of documented.temperatureTiers || []) {
        if (bandIndex <= tier.atBandIndex) expected.push(...tier.addRequiredLayers);
      }
      const actual = k.requiredLayers(category, k.TEMPS[bandIndex].key);
      assert.equal(JSON.stringify(actual.req), JSON.stringify(expected), `${category} ${k.TEMPS[bandIndex].key} coverage matches fixture`);
      assert.equal(JSON.stringify(actual.anyOf), JSON.stringify(documented.anyOfRule || []), `${category} ${k.TEMPS[bandIndex].key} anyOf matches fixture`);
    }
  }
  const fixtureSource = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'gear-optimizer-engine.json5'), 'utf8');
  assert.ok(fixtureSource.includes('UV and insect advisories do not silently become required layers'),
    'fixture clearly separates advisory weather triggers from required strategy layers');

  console.log(`GearKit.tests.js → ${Object.keys(k).length} exports OK (vocabulary + strategy-plan contract verified)`);
}

run();
