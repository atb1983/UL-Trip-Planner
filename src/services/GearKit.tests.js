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
  // Shelter and Sleep are OVERNIGHT categories, and the lookup now applies the
  // engine's category-level shape gate itself (a day trip has no Sleep or
  // Shelter plan at all — that verdict is `categoryInShape`, reported by
  // `strategyPlan` as `inShape`, and it used to be re-decided per surface, or
  // forgotten: a day simulation still recommended a sleeping pad in the Sleep
  // column). An omitted shape is the documented 'day' default, so every
  // overnight lookup states its shape.
  const shelterCool = k.suggestFor('Shelter', 'range5_8', 'any', 'recommended', 'overnight');
  const shelterMidHot = k.suggestFor('Shelter', 'range12_15', 'any', 'recommended', 'overnight');
  const shelterHot = k.suggestFor('Shelter', 'gt18', 'any', 'recommended', 'overnight');
  assert.equal(k.suggestFor('Shelter', 'range5_8', 'any').length, 0,
    'a DAY lookup of an overnight category offers nothing (the engine owns the shape gate)');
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
  const sleepCold = k.suggestFor('Sleep', 'lt0', 'any', 'recommended', 'overnight');
  assert.ok(sleepCold.some((s) => s.layer === 'pad' && /Xtherm/.test(s.name))
    && sleepCold.some((s) => s.layer === 'bag' && /Quilt/.test(s.name)), 'cold sleep suggests pad + quilt');
  assert.ok(sleepCold.some((s) => s.layer === 'top') && sleepCold.some((s) => s.layer === 'bottom'),
    'cold sleep suggests sleep clothing (top + bottom)');
  const sleepWarm = k.suggestFor('Sleep', 'gt18', 'any', 'recommended', 'overnight');
  assert.equal(k.suggestFor('Sleep', 'gt18', 'any').length, 0,
    '...and a day trip asks for no sleep system in any band');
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
  // Equivalent inputs from both sides → identical plan data. The pack's
  // number is deliberately at the ADVISORY value: a bare token carries no
  // magnitude, so the two sides can only be compared at equal information.
  // A forecast past the critical threshold is extra knowledge the optimizer
  // simulator has no way to express, and it escalates the CATALOG answer
  // (never the requirement spec) — pinned separately below.
  const fromOptimizer = k.strategyPlan('recommended', { tempKey: 'range0_2', activity: 'hiking', weather: 'rain' });
  const fromPack = k.strategyPlan('recommended', { tempLow: 1, tempHigh: 8, activity: 'hiking', rain: 25 });
  assert.equal(fromOptimizer.bandKey, fromPack.bandKey, 'band agrees (optimizer token vs pack temps)');
  assert.equal(fromOptimizer.weatherToken, fromPack.weatherToken, 'weather agrees (optimizer token vs pack rain %)');
  assert.deepEqual(fromOptimizer.required.req, fromPack.required.req, 'required spec identical on both sides');
  assert.equal(fromOptimizer.suggestions.length, fromPack.suggestions.length, 'suggestion set identical on both sides');
  // The same trip, forecast into a storm: the requirement spec is UNCHANGED
  // (the ladder never escalated) and only the shell ANSWER is promoted.
  const stormyPack = k.strategyPlan('recommended', { tempLow: 1, tempHigh: 8, activity: 'hiking', rain: 60 });
  assert.deepEqual(stormyPack.required.req, fromPack.required.req,
    'a 60% forecast requires exactly the same layers as a 25% one (critical is a catalog promotion, not a new requirement)');
  assert.equal(stormyPack.weatherSeverity, 'critical', 'the plan reports the severity it resolved');
  assert.ok(stormyPack.suggestions.some((s) => s.name === 'Full Technical Shell'),
    'a 60% forecast promotes the shell answer to the Full Technical Shell');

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

  // ── Every weather trigger is WIRED, or declared advisory-only ──────────
  // The fixture's `weatherTriggers.triggerDispositions` is the contract, and
  // this block checks it in both directions (no undeclared threshold, no
  // declaration of a threshold that does not exist, no recommendation rule
  // reading a path nobody declared) and then VERIFIES the declared effect
  // against the engine. An `advisory` entry is verified as a negative: a
  // realistic forecast object carrying feels-like / UV / heat / month fields
  // must leave the ladder and the catalog byte-identical to a clear day, so
  // "advisory-only" is a measured fact rather than a comment. The last pin
  // is the structural one — the source that names a threshold is the
  // threshold that is wired — so silently wiring a fourth rail without
  // updating the fixture fails here instead of rotting.
  const fx = loadKit({ WEATHER_GEAR_CONFIG: ENGINE_FIXTURE });
  const THRESHOLDS = ENGINE_FIXTURE.weatherTriggers.thresholds;
  const DISPOSITIONS = ENGINE_FIXTURE.weatherTriggers.triggerDispositions;
  const declaredPaths = Object.keys(DISPOSITIONS);
  const allThresholdPaths = [];
  (function walkThresholds(node, prefix) {
    for (const key of Object.keys(node)) {
      // `months` is an insect SEASON list, not a comparable threshold — it
      // is read by the advisory engine's monthInOneOf trigger, not by a
      // magnitude comparison.
      if (key === 'months') continue;
      const p = prefix ? prefix + '.' + key : key;
      if (node[key] != null && typeof node[key] === 'object') walkThresholds(node[key], p);
      else allThresholdPaths.push(p);
    }
  })(THRESHOLDS, '');
  for (const p of allThresholdPaths) {
    assert.ok(declaredPaths.indexOf(p) !== -1, `threshold ${p} has a triggerDispositions entry`);
  }
  for (const p of declaredPaths) {
    assert.ok(allThresholdPaths.indexOf(p) !== -1, `triggerDispositions.${p} names a real threshold`);
    assert.ok(['ladder', 'catalog', 'advisory'].indexOf(DISPOSITIONS[p].feeds) !== -1,
      `triggerDispositions.${p}.feeds is one of ladder|catalog|advisory (got "${DISPOSITIONS[p].feeds}")`);
    assert.ok(String(DISPOSITIONS[p].why || '').length > 20,
      `triggerDispositions.${p} carries a reason, so the declaration is reviewable`);
  }
  for (const rec of ENGINE_FIXTURE.weatherTriggers.recommendations) {
    for (const trig of rec.triggers || []) {
      for (const op of ['ge', 'gt', 'lt', 'le']) {
        if (!trig[op]) continue;
        assert.ok(declaredPaths.indexOf(trig[op]) !== -1,
          `${rec.id} reads ${op}:${trig[op]}, which is a declared disposition`);
      }
    }
  }

  // The four thresholds that are allowed to act, verified as behaviour.
  const MILD = 'range8_12';
  const shellAnswers = (w, t) => fx.suggestFor('Clothing', t, 'hiking', 'recommended', 'day', w)
    .filter((s) => s.layer === 'shell').map((s) => s.name);
  for (const [path, forecast] of [
    ['rain.advisoryMinPercent', { rainPercent: THRESHOLDS.rain.advisoryMinPercent }],
    ['wind.advisoryMinKmh', { windKmh: THRESHOLDS.wind.advisoryMinKmh }],
  ]) {
    assert.ok(DISPOSITIONS[path].feeds === 'ladder', `${path} is declared as a ladder feed`);
    assert.ok(fx.requiredLayersForBand('Clothing', MILD, forecast).req.indexOf('shell') !== -1,
      `${path} at its own threshold forces the shell at a mild band`);
  }
  for (const [path, forecast] of [
    ['rain.criticalMinPercent', { rainPercent: THRESHOLDS.rain.criticalMinPercent }],
    ['wind.criticalMinKmh', { windKmh: THRESHOLDS.wind.criticalMinKmh }],
  ]) {
    assert.ok(DISPOSITIONS[path].feeds === 'catalog', `${path} is declared as a catalog feed`);
    const token = fx.normWeather(forecast);
    assert.equal(
      JSON.stringify(fx.requiredLayersForBand('Clothing', MILD, forecast)),
      JSON.stringify(fx.requiredLayersForBand('Clothing', MILD, token)),
      `${path} changes the shell ANSWER only — the required roles are identical to the advisory ${token} case`);
    const names = shellAnswers(forecast, MILD);
    assert.ok(names.indexOf('Full Technical Shell') !== -1 && names.indexOf('Rain Shell') === -1 && names.indexOf('Windbreaker') === -1,
      `${path} promotes the shell to the Full Technical Shell (got ${names.join(', ') || 'none'})`);
  }
  // …and the OTHER direction, which is the one a promotion flag can silently
  // lose: without it the storm jacket is offered on a clear 30 °C day, which
  // is worse than the bug it was added for. `severeOnly` is the whole
  // contract, so it is pinned in every weather the catalog must NOT promote.
  for (const w of ['clear', 'rain', 'wind', 'snow', { rainPercent: 0 }, { windKmh: 0 },
    { rainPercent: THRESHOLDS.rain.advisoryMinPercent }, { windKmh: THRESHOLDS.wind.advisoryMinKmh }]) {
    const label = typeof w === 'object' ? JSON.stringify(w) : w;
    assert.equal(shellAnswers(w, 'gt18').indexOf('Full Technical Shell'), -1,
      `the Full Technical Shell is never offered in ${label} — only a critical forecast earns it`);
    assert.equal(shellAnswers(w, MILD).indexOf('Full Technical Shell'), -1,
      `the Full Technical Shell is never offered at a mild band in ${label}`);
  }
  assert.equal(k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'day', { rainPercent: 70 })
    .filter((s) => s.severeOnly).length, 1, 'exactly one storm-grade shell entry exists to be promoted');
  // The deep-cold Softshell is the must-have shell of its own bands, and a
  // storm must not retire it: `replaceOnSevere` is on the Rain Shell and the
  // Windbreaker, never on the Softshell, because a wrong pick is better than
  // no pick. WIND is the one case where the long-standing "only the
  // wind-specific answer" rule applies at every band, so the storm shell
  // inherits that rule and stands alone there — unchanged behaviour, stated
  // here so the asymmetry is a decision on record rather than a surprise.
  const criticalRain = { rainPercent: THRESHOLDS.rain.criticalMinPercent };
  assert.ok(shellAnswers(criticalRain, 'lt0').indexOf('Softshell') !== -1
    && shellAnswers(criticalRain, 'range0_2').indexOf('Softshell') !== -1,
    'critical RAIN leaves the freezing bands\' own Softshell in place beside the storm shell');
  // Joined, not deepEqual'd: `shellAnswers` builds its array inside the vm
  // realm, so its prototype is not this realm's Array.prototype.
  assert.equal(shellAnswers({ windKmh: THRESHOLDS.wind.criticalMinKmh }, 'lt0').join(','), 'Full Technical Shell',
    'critical WIND inherits the "only the wind-specific answer" rule at every band (storm shell alone)');
  // The boundary is the fixture's own number, inclusive, on both rails.
  assert.equal(fx.weatherSeverity({ rainPercent: THRESHOLDS.rain.criticalMinPercent - 1 }), 'advisory',
    'one point under the critical rain threshold stays advisory');
  assert.equal(fx.weatherSeverity({ rainPercent: THRESHOLDS.rain.criticalMinPercent }), 'critical',
    'the critical rain threshold is inclusive');
  assert.equal(fx.weatherSeverity({ windKmh: THRESHOLDS.wind.criticalMinKmh - 1 }), 'advisory',
    'one point under the critical wind threshold stays advisory');
  // A bare token carries no magnitude, so severe gear is never FORCED on the
  // strength of a dropdown choice; and a storm forecast never retires the
  // deep-cold Softshell, which is its own bands' must-have.
  assert.equal(fx.weatherSeverity('rain'), 'advisory', "the simulator's bare rain token is advisory (no magnitude to compare)");
  assert.equal(fx.weatherSeverity('wind'), 'advisory', "the simulator's bare wind token is advisory");
  assert.ok(shellAnswers({ rainPercent: 70 }, 'lt0').indexOf('Softshell') !== -1,
    'a storm at a freezing band still offers the band-appropriate Softshell');

  // The advisory-only six, proven inert: a forecast that carries every one of
  // them at its most extreme value answers exactly like a clear day, at every
  // band and for every category.
  const extremeForecast = {
    condition: 'clear', rainPercent: 0, windKmh: 0,
    feelsLikeC: THRESHOLDS.thermal.criticalLowFeelC - 20,
    tempC: THRESHOLDS.thermal.hotTempC + 15,
    uvi: THRESHOLDS.uv.sunscreenMinUvi * 2,
    month: 7,
  };
  for (const p of ['thermal.hotTempC', 'thermal.advisoryLowFeelC', 'thermal.criticalLowFeelC',
    'uv.sunscreenMinUvi', 'insects.bugs.tempMinC', 'insects.ticks.tempMinC']) {
    assert.equal(DISPOSITIONS[p].feeds, 'advisory', `${p} is declared advisory-only`);
  }
  for (const cat of Object.keys(ENGINE_FIXTURE.coverageModel)) {
    for (const band of k.TEMPS.map((b) => b.key)) {
      assert.equal(
        JSON.stringify(k.requiredLayersForBand(cat, band, extremeForecast)),
        JSON.stringify(k.requiredLayersForBand(cat, band, 'clear')),
        `${cat} ${band}: an extreme feel-like/UV/heat/insect forecast requires exactly the same layers as a clear day`);
    }
    assert.equal(
      JSON.stringify(k.suggestFor(cat, 'gt18', 'hiking', 'recommended', 'day', extremeForecast)),
      JSON.stringify(k.suggestFor(cat, 'gt18', 'hiking', 'recommended', 'day', 'clear')),
      `${cat}: the same forecast offers exactly the same catalog as a clear day`);
  }
  // And the positive form of the heat declaration: at the hot band the gear a
  // 30 °C day needs is ALREADY in the answer, which is why no heat rule is
  // needed — sun protection is an unconditional Essentials role, the active
  // layer resolves to the Sun Hoody and the headwear role to a sun hat.
  assert.equal(k.requiredLayersForBand('Essentials', 'gt18', 'clear').req.indexOf('sun') !== -1, true,
    'Sun Protection is an unconditional Essentials role, so heat needs no extra layer');
  const hotCatalog = k.suggestFor('Clothing', 'gt18', 'hiking').map((s) => s.name);
  assert.ok(hotCatalog.indexOf('Sun Hoody') !== -1 && hotCatalog.indexOf('Sun Hat / Cap') !== -1,
    'the >18 °C catalog already answers heat with a sun hoody and a sun hat');

  // Structural half of the same contract: the source that names a threshold
  // is the threshold that is wired into the engine.
  const kitSource = fs.readFileSync(path.join(__dirname, 'GearKit.mjs'), 'utf8');
  for (const p of ['rain.advisoryMinPercent', 'rain.criticalMinPercent', 'wind.advisoryMinKmh', 'wind.criticalMinKmh']) {
    assert.ok(kitSource.indexOf("'" + p + "'") !== -1, `GearKit reads the wired threshold ${p}`);
  }
  for (const p of ['thermal.hotTempC', 'thermal.advisoryLowFeelC', 'thermal.criticalLowFeelC',
    'uv.sunscreenMinUvi', 'insects.bugs.tempMinC', 'insects.ticks.tempMinC']) {
    assert.equal(kitSource.indexOf("'" + p + "'"), -1,
      `GearKit does not read the advisory-only ${p} — if this now fails, wire it AND update triggerDispositions`);
  }

  // ── The pack's cold + light-rain rule actually reaching the ladder ─────
  // rain above 10% counts as rain at a low of ≤8 °C. The rule needs the
  // NUMERIC low, which only `strategyPlan` has — so the plan has to hand the
  // requirement ladder the resolved token. It used to hand it the raw value
  // instead, and the ladder re-normalized with no low in hand, which made the
  // rule unreachable in every production path: a 15% rain at 3 °C produced a
  // requirement set byte-identical to a dry trip (no shell) while the token
  // printed beside it said 'rain'. 11–19% at ≤8 °C was the dead window, and
  // it is exactly the cold drizzle you least want to under-protect.
  const coldRain = (rain, low) => k.strategyPlan('recommended', { tempLow: low, tempHigh: 8, rain: rain, activity: 'hiking' });
  assert.equal(coldRain(15, 3).required.req.indexOf('shell') !== -1, true,
    '15% rain at a 3 °C low requires a shell (the cold + light-rain rule)');
  assert.equal(coldRain(15, 3).required.req.join(','), coldRain(25, 3).required.req.join(','),
    'a cold 15% rain and a cold 25% rain require the same layers');
  for (const [rain, low] of [[0, 3], [10, 3], [15, 9], [15, 20], [11, 12]]) {
    assert.equal(coldRain(rain, low).required.req.indexOf('shell'), -1,
      `${rain}% rain at a ${low} °C low does NOT require a shell (the rule is bounded on both axes)`);
  }
  assert.equal(coldRain(11, 3).required.req.indexOf('shell') !== -1, true, 'the cold-rain floor is exclusive: 11% counts, 10% does not');
  assert.equal(coldRain(15, 8).required.req.indexOf('shell') !== -1, true, 'the cold-rain ceiling is inclusive: an 8 °C low still counts');
  assert.equal(coldRain(15, 3).weatherToken, 'rain', 'the plan reports the same rain token the ladder acted on');

  // ── A BLANK temperature is a missing reading, not 0 °C ──────────────────
  // `Number('')`, `Number('   ')` and `Number(null)` are all 0 and all pass an
  // isNaN test, so an empty temperature field fell through to the coldest
  // band and answered with a full winter kit — gloves, shell and static — for
  // a trip nobody had entered a temperature for. `undefined` and a
  // non-numeric string already resolved to the `range5_8` fallback, so every
  // spelling of "we don't know" has to agree on that one answer.
  for (const blank of ['', '   ', null, undefined, NaN, 'abc', '-']) {
    assert.equal(k.bandForTemp(blank), 'range5_8',
      `bandForTemp(${JSON.stringify(blank)}) is a missing reading, not the coldest band`);
    assert.notEqual(k.bandForTemp(blank), 'range0_2',
      `bandForTemp(${JSON.stringify(blank)}) never invents a sub-zero band`);
  }
  assert.equal(k.bandForTemp(0), 'range0_2', 'a REAL 0 °C is still sub-zero (the fix is not "everything unknown")');
  assert.equal(k.bandForTemp(1), 'range0_2', '1 °C still resolves to the 0–2 band');
  // …and the plan treats an empty field exactly like a missing one, so a
  // touched-and-cleared temperature box is the same question as an untouched
  // one (and still defers to a real high when only the low is blank).
  assert.equal(k.strategyPlan('recommended', {}).bandKey, k.strategyPlan('recommended', { tempLow: '' }).bandKey,
    'an empty low resolves the same band as no low at all');
  assert.equal(k.strategyPlan('recommended', { tempLow: '  ' }).bandKey, k.strategyPlan('recommended', {}).bandKey,
    'a whitespace low is a missing low, not a cold one');
  assert.equal(k.strategyPlan('recommended', { tempLow: '', tempHigh: 1 }).bandKey, 'range0_2',
    'a blank low still defers to a real high');
  assert.equal(k.strategyPlan('recommended', { tempLow: 0 }).bandKey, 'range0_2',
    'a real 0 °C low is honoured, not treated as blank');
  // A band asked for by name always wins over a temperature reading.
  assert.equal(k.strategyPlan('recommended', { tempKey: 'lt0', tempLow: '' }).bandKey, 'lt0',
    'an explicit band key overrides a blank temperature');

  // ── TRIP SHAPE: what a night out adds to a day out ─────────────────────
  // The shape axis is the one strategy axis that shipped for years as a
  // single hardcoded line with no spec behind it — the same hole the weather
  // triggers had, and the same fix: a declared table, drift-pinned, and
  // behaviour-pinned so the roles cannot quietly stop being added.
  assert.equal(JSON.stringify(k.STRATEGY_SHAPE_POLICY), JSON.stringify(ENGINE_FIXTURE.strategyShapePolicy),
    'GearKit shape policy matches the canonical fixture');
  const overnightAdds = ENGINE_FIXTURE.strategyShapePolicy.overnight;
  assert.deepEqual(Object.keys(overnightAdds).sort(), ['Clothing', 'Shelter', 'Sleep'],
    'the overnight shape declares exactly the three categories it acts on');
  for (const [cat, spec] of Object.entries(overnightAdds)) {
    // The invariant that made this worth declaring: for every band, the
    // overnight requirement is the DAY requirement plus the declared roles —
    // never fewer, never a different role, and never in Ultralight.
    for (const band of k.TEMPS.map((b) => b.key)) {
      const day = k.requiredLayersForMode(cat, band, 'clear', 'recommended', 'day').req;
      const night = k.requiredLayersForMode(cat, band, 'clear', 'recommended', 'overnight').req;
      const expected = day.slice();
      for (const layer of spec.addLayers) if (expected.indexOf(layer) === -1) expected.push(layer);
      assert.equal(JSON.stringify(night), JSON.stringify(expected),
        `${cat} ${band}: overnight is day plus ${spec.addLayers.join('+')}`);
      for (const layer of spec.addLayers) {
        if (day.indexOf(layer) !== -1) continue;
        assert.notEqual(night.indexOf(layer), -1, `${cat} ${band}: an overnight carries ${layer}`);
      }
      const ultraNight = k.requiredLayersForMode(cat, band, 'clear', 'ultralight', 'overnight').req;
      const ultraDay = k.requiredLayersForMode(cat, band, 'clear', 'ultralight', 'day').req;
      assert.equal(JSON.stringify(ultraNight), JSON.stringify(ultraDay),
        `${cat} ${band}: Ultralight makes its own trades, so the shape adds nothing`);
    }
    // A DAY trip is a different question, not a smaller one: nothing the
    // shape declares may leak into it. A role the BAND already requires is
    // exempt — `atBandIndex: 1` covers every band from `lt0` up to and
    // including the one it names, not just the named band.
    const tiers = ENGINE_FIXTURE.coverageModel[cat].temperatureTiers || [];
    for (const band of k.TEMPS.map((b) => b.key)) {
      const bandIdx = k.TEMPS.findIndex((b) => b.key === band);
      const day = k.requiredLayersForMode(cat, band, 'clear', 'recommended', 'day').req;
      for (const layer of spec.addLayers) {
        if (tiers.some((tier) => bandIdx <= tier.atBandIndex)) continue;
        assert.equal(day.indexOf(layer), -1, `${cat} ${band}: a day trip does not require ${layer}`);
      }
    }
  }
  // The three roles, stated plainly, because "the night is colder, longer and
  // closer to the ground than the day" is the whole rationale.
  assert.equal(k.requiredLayersForMode('Clothing', 'gt18', 'clear', 'recommended', 'overnight').req.indexOf('static') !== -1, true,
    'a warm NIGHT still carries the static layer — it is the coldest hour, not the coldest band');
  assert.equal(k.requiredLayersForMode('Sleep', 'gt18', 'clear', 'recommended', 'day').req.join(','), 'pad,bag',
    'a warm DAY needs no sleep clothing (precondition)');
  assert.equal(k.requiredLayersForMode('Sleep', 'gt18', 'clear', 'recommended', 'overnight').req.join(','), 'pad,bag,top,bottom,acc',
    'a warm NIGHT needs something to sleep in and a mask — the bag insulates, it does not clean the layer you sweated in');
  assert.equal(k.requiredLayersForMode('Shelter', 'gt18', 'clear', 'recommended', 'overnight').req.join(','), 'stakes,ground',
    'a night out is on the ground, whatever shelter system answers it');

  // `ground` is UNCONDITIONAL, and specifically NOT a group-conditional rule.
  // The Shelter anyOf group picks a WEATHER SYSTEM (tent / tarp / bivy) and the
  // ground role is not a member of it. A pin of the form "required only when
  // the group is a tarp or a bivy" would be the WRONG test: a trekking-pole
  // single-wall tent has a floor, and still needs the ground, because that
  // floor is a thin silnylon bathtub that passes cold soil straight through —
  // the same conductive chill the role answers under a tarp.
  const shelterNight = k.requiredLayersForMode('Shelter', 'gt18', 'clear', 'recommended', 'overnight');
  const shelterGroups = shelterNight.anyOf.flat();
  assert.equal(shelterGroups.join(','), 'tent,tarp,bivy',
    'precondition: the shelter group still offers its three weather systems');
  assert.equal(shelterGroups.indexOf('ground'), -1,
    'the ground role is NOT a member of the shelter anyOf group — it is a separate, unconditional role');
  for (const band of k.TEMPS.map((b) => b.key)) {
    assert.equal(k.requiredLayersForMode('Shelter', band, 'clear', 'recommended', 'overnight').req.indexOf('ground') !== -1, true,
      `Shelter ${band}: an overnight trip requires the ground role at EVERY band, not only under a floorless shelter`);
  }
  // …and the same rule does not leak into a day trip or into Ultralight, which
  // is what makes it a SHAPE rule rather than a Shelter rule.
  assert.equal(k.requiredLayersForMode('Shelter', 'gt18', 'clear', 'recommended', 'day').req.indexOf('ground'), -1,
    'a day trip still requires no ground under the shelter');
  // …and every required role must have an ANSWER. This is the check that
  // caught the two catalog holes the new sleep roles exposed: `top` had no
  // entry at 2–5 °C (a hole the model already had) and `bottom` had none at
  // 2–12 °C. A required role with nothing to suggest is a gap the optimizer
  // cannot close, so it is a gate, not a nicety.
  for (const cat of Object.keys(ENGINE_FIXTURE.coverageModel)) {
    for (const band of k.TEMPS.map((b) => b.key)) {
      const need = k.requiredLayersForMode(cat, band, 'clear', 'recommended', 'overnight').req;
      const offered = k.suggestFor(cat, band, 'hiking', 'recommended', 'overnight', 'clear').map((s) => s.layer);
      for (const layer of need) {
        assert.ok(offered.indexOf(layer) !== -1,
          `${cat} ${band}: the required "${layer}" role has a catalog answer for an overnight trip`);
      }
    }
  }
  // A multi-day trip is the overnight shape, and the pack speaks it.
  for (const raw of [true, 'overnight', 'multi', 'multiday', 2, { nights: 1 }]) {
    assert.equal(k.requiredLayersForMode('Sleep', 'gt18', 'clear', 'recommended', raw).req.indexOf('acc') !== -1, true,
      `"${JSON.stringify(raw)}" resolves to the overnight shape`);
  }
  for (const raw of [null, '', 'day', 0, false]) {
    assert.equal(k.requiredLayersForMode('Sleep', 'gt18', 'clear', 'recommended', raw).req.indexOf('acc'), -1,
      `"${JSON.stringify(raw)}" stays a day trip`);
  }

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

  // ── Trigger badges: the ONE owner both gear surfaces read ──────────────
  // The Gear Pack's forecast strip and the Gear Optimizer's Live Simulator
  // both render `triggerBadges` / `triggerBadgesHtml`. They used to disagree,
  // and the badge side was worse than merely separate: it carried its own
  // literal thresholds, so it claimed heat / wind / rain rules the requirement
  // ladder had not applied. These assert the badges are READ from the fixture
  // block the engine reads, and that every boundary lands where the engine's
  // does.
  const th = k.triggerThresholds();
  const fixtureTh = ENGINE_FIXTURE.weatherTriggers.thresholds;
  assert.equal(th.hotC, fixtureTh.thermal.hotTempC, 'the Hot badge reads weatherTriggers.thresholds.thermal.hotTempC');
  assert.equal(th.windKmh, fixtureTh.wind.advisoryMinKmh, 'the Windy badge reads the ADVISORY wind (where the ladder can change)');
  assert.equal(th.rainPct, fixtureTh.rain.advisoryMinPercent, 'the Rainy badge reads the ADVISORY rain (where the ladder can change)');

  const keys = (r, o) => k.triggerBadges(r, Object.assign({ hasWeather: true }, o || {})).map((b) => b.key);
  assert.ok(keys({ tempLow: 29, tempHigh: 29, wind: 0, rain: 0 }).indexOf('gear.trigger.hot') === -1
    && keys({ tempLow: 29, tempHigh: 29, wind: 0, rain: 0 }).indexOf('gear.trigger.maxTemp') !== -1,
    '29°C is below the engine heat threshold — Max Temp, not Hot');
  assert.ok(keys({ tempLow: 30, tempHigh: 30, wind: 0, rain: 0 }).indexOf('gear.trigger.hot') !== -1,
    '30°C (the engine heat threshold) triggers the Hot badge');
  assert.ok(keys({ tempLow: 5, tempHigh: 5, wind: 14, rain: 0 }).indexOf('gear.trigger.windy') === -1, '14 km/h is below the advisory wind');
  assert.ok(keys({ tempLow: 5, tempHigh: 5, wind: 15, rain: 0 }).indexOf('gear.trigger.windy') !== -1, '15 km/h (the advisory wind) triggers Windy');
  assert.ok(keys({ tempLow: 5, tempHigh: 5, wind: 0, rain: 19 }).indexOf('gear.trigger.rainy') === -1, '19% is below the advisory rain');
  assert.ok(keys({ tempLow: 5, tempHigh: 5, wind: 0, rain: 20 }).indexOf('gear.trigger.rainy') !== -1, '20% (the advisory rain) triggers Rainy');

  // Min/Max are DATA, not triggers: they must not suppress the neutral pill,
  // or every trip that merely has temperatures would lose it.
  assert.ok(keys({ tempLow: 5, tempHigh: 15, wind: 0, rain: 0 }).indexOf('gear.trigger.nominal') !== -1,
    'a 5–15°C dry calm day states "Conditions Nominal" (temps alone are not triggers)');
  assert.ok(keys({ tempLow: 5, tempHigh: 15, wind: 0, rain: 0 }, { hasWeather: false }).indexOf('gear.trigger.nominal') === -1,
    'no weather data → no Nominal badge');
  assert.ok(keys({ tempLow: 5, tempHigh: 15, wind: 0, rain: 0 }, { overnight: true, nightsText: '1 night' }).indexOf('gear.trigger.overnight') !== -1,
    'an overnight shape states the Overnight badge');

  // One canonical ORDER, so the two strips are not merely equal in content.
  // Compared as a string: the badges are built inside this file's vm realm,
  // so a cross-realm Array prototype makes deepStrictEqual report a false
  // mismatch on two visibly identical lists.
  assert.equal(JSON.stringify(keys({ tempLow: -12, tempHigh: 32, wind: 38, rain: 65 })),
    JSON.stringify(['gear.trigger.minTemp', 'gear.trigger.veryCold', 'gear.trigger.hot', 'gear.trigger.uv', 'gear.trigger.windy', 'gear.trigger.rainy']),
    'badge order is Min → conditions in the fixed trigger order');

  // The renderer takes a SURFACE PREFIX so no consumer copies another's CSS.
  // The optimizer's own copy is retired, so `gp-fc` is the live consumer —
  // the prefix is still honoured, which is what the parameter is for.
  const packHtml = k.triggerBadgesHtml(k.triggerBadges({ tempLow: 5, tempHigh: 5, wind: 0, rain: 0 }, { hasWeather: true }), 'gp-fc');
  const altHtml = k.triggerBadgesHtml(k.triggerBadges({ tempLow: 5, tempHigh: 5, wind: 0, rain: 0 }, { hasWeather: true }), 'alt-fc');
  assert.ok(packHtml.indexOf('class="gp-fc-pill"') !== -1, 'the Gear Pack strip renders with its own pill classes');
  assert.ok(altHtml.indexOf('class="alt-fc-pill"') !== -1 && altHtml.indexOf('gp-fc-pill') === -1,
    'the prefix parameter is honoured — a caller gets its own classes, never another surface\'s');
  assert.equal(k.triggerBadgesHtml([], 'gp-fc'), '', 'no badges → empty markup (not an empty strip)');

  // ── CONSUMABLES ───────────────────────────────────────────────────────────
  // Water and food are the two things a trip carries that are NOT closet items
  // you can own per band, so they are derived from trip LENGTH. This replaces a
  // flat 500 g / 1200 g lump that ignored length for two of three shapes.
  assert.equal(JSON.stringify(k.CONSUMABLE_MODEL), JSON.stringify(ENGINE_FIXTURE.consumableModel),
    'GearKit consumable model matches the canonical fixture');

  const oneDay = k.consumableLoad({ shape: 'day', tempC: 10, days: 1 });
  const threeDays = k.consumableLoad({ shape: 'multi', tempC: 10, days: 3 });
  const sixDays = k.consumableLoad({ shape: 'multi', tempC: 10, days: 6 });
  assert.ok(threeDays.foodG > oneDay.foodG && sixDays.foodG > threeDays.foodG,
    `food scales with trip LENGTH (${oneDay.foodG}g → ${threeDays.foodG}g → ${sixDays.foodG}g)`);
  assert.equal(threeDays.foodG, oneDay.foodG * 3, 'food is exactly per-day × days');

  // The shape floor: a night out eats twice whatever the draft claims, because
  // you wake on day two and that breakfast was carried too. This is the case
  // the old 1200 g lump got wrong for a 1-night and a 6-night trip alike.
  const overnightNoDays = k.consumableLoad({ shape: 'overnight', tempC: 10, days: 1 });
  assert.equal(overnightNoDays.days, 2, 'an overnight is at least two days of eating');
  assert.equal(overnightNoDays.foodG, oneDay.foodG * 2, 'and carries two days of food for it');
  const overnightSix = k.consumableLoad({ shape: 'overnight', tempC: 10, days: 6 });
  assert.equal(overnightSix.foodG, oneDay.foodG * 6, 'a 6-night trip is no longer the same 1.2 kg as a 1-night one');

  // Water is the one axis the BAND moves, and it moves it upward with heat.
  const cold = k.consumableLoad({ shape: 'day', tempKey: 'lt0', days: 1 });
  const temperate = k.consumableLoad({ shape: 'day', tempKey: 'range8_12', days: 1 });
  const hot = k.consumableLoad({ shape: 'day', tempKey: 'gt18', days: 1 });
  assert.ok(cold.waterG < temperate.waterG && temperate.waterG < hot.waterG,
    `water scales with the band (${cold.waterG}g < ${temperate.waterG}g < ${hot.waterG}g)`);
  assert.equal(hot.waterG, 4000, 'a >18 °C day carries 4 L');
  assert.equal(cold.waterG, 2000, 'a sub-zero day carries 2 L');
  // Food does NOT move with the band — it is calories, not heat.
  assert.equal(cold.foodG, hot.foodG, 'food is the same weight in every band');

  // Water and food never overlap: food is DRY weight, so the two masses add.
  assert.equal(oneDay.totalG, oneDay.waterG + oneDay.foodG,
    'the total is exactly water + food — no term is counted twice');
  // An unknown band gets the stated default, never a silent zero: a
  // zero-water pack is a wrong number wearing a precise-looking shape.
  const bogus = k.consumableLoad({ shape: 'day', tempKey: 'not-a-band', days: 1 });
  assert.equal(bogus.waterG, ENGINE_FIXTURE.consumableModel.defaultWaterLitresPerDay * 1000,
    'an unrecognised band falls back to the declared default water rate');
  assert.ok(bogus.waterG > 0, 'and never to zero');
  // Absent/absurd length is clamped, not propagated into NaN.
  assert.equal(k.consumableLoad({ shape: 'day' }).days, 1, 'no length given → one day');
  assert.equal(k.consumableLoad({ shape: 'day', days: 0 }).days, 1, 'a zero-length trip is one day');
  assert.equal(k.consumableLoad({ shape: 'day', days: -4 }).days, 1, 'a negative length is one day, not a negative mass');
  assert.ok(isFinite(k.consumableLoad({ shape: 'day', days: NaN }).totalG), 'a NaN length still yields a finite total');

  // ── REQUIREMENT TRIGGERS + SHAPE CATEGORY GATES ────────────────
  // WHY a layer is required is engine data, not a guess a surface makes from
  // an item's name or rating. Every required layer names its trigger, and the
  // attribution must survive the ladder → weather → shape pipeline.
  {
    const base = k.requiredLayers('Clothing', 'gt18');
    assert.equal(base.reasons.active, 'base', 'a base role is attributed to the ladder base');
    assert.equal(base.reasons.shell, undefined, 'a warm clear band carries no shell to attribute');
    const tiered = k.requiredLayers('Clothing', 'range0_2');
    assert.equal(tiered.reasons.static, 'temp', 'a cold tier attributes its adds to TEMP');
    const windy = k.requiredLayersForBand('Clothing', 'gt18', 'wind');
    assert.equal(windy.reasons.shell, 'weather', 'wind attributes the shell to WEATHER, and only to weather');
    assert.equal(windy.reasons.active, 'base', '...without displacing the ladder’s own attribution');
    const rainy = k.requiredLayersForBand('Clothing', 'gt18', 'rain');
    assert.equal(rainy.reasons.shell, 'weather', 'rain attributes the shell to WEATHER too');
    const night = k.requiredLayersForMode('Clothing', 'gt18', 'clear', 'recommended', 'overnight');
    assert.equal(night.reasons.static, 'shape', 'a night out attributes the static layer to SHAPE');
    assert.equal(night.reasons.active, 'base', 'and leaves the base roles alone');
    for (const band of k.TEMPS.map((b) => b.key)) {
      for (const shape of ['day', 'overnight']) {
        const spec = k.requiredLayersForMode('Clothing', band, 'clear', 'recommended', shape);
        for (const layer of spec.req) {
          assert.ok(spec.reasons[layer], `${band}/${shape}: ${layer} is required and says why (${spec.reasons[layer]})`);
        }
        for (const layer of Object.keys(spec.reasons)) {
          assert.notEqual(spec.req.indexOf(layer), -1, `${band}/${shape}: ${layer} has a reason but is not required`);
        }
      }
    }
    // A mode that REMOVES a role must take its reason with it (Ultralight's
    // no-cook stove/fuel) — a reason for a layer that is not required is a
    // stale answer a surface would happily render.
    const ultraCook = k.requiredLayersForMode('Cook & Hydration', 'range8_12', 'clear', 'ultralight', 'day');
    assert.equal(ultraCook.req.indexOf('stove'), -1, 'Ultralight removes the stove role (precondition)');
    assert.equal(ultraCook.reasons.stove, undefined, 'and its trigger is gone with it, not left dangling');
    // The TIER is the same projection of the same trigger: the base ladder,
    // the temperature tiers and the weather are REQUIREMENTS ('must'), while
    // the layer a night out adds "just in case" is the plan's SUGGESTION
    // ('auto'). Both surfaces render this table (the Gear Pack's row tiers,
    // the optimizer's required-slot indicators), so it is pinned here.
    assert.equal(base.tiers.active, 'must', 'a base role is a hard requirement');
    assert.equal(tiered.tiers.static, 'must', 'a cold tier is a requirement too');
    assert.equal(windy.tiers.shell, 'must', 'a weather-forced shell is required, not merely suggested');
    assert.equal(rainy.tiers.shell, 'must', '...and rain agrees with wind');
    assert.equal(night.tiers.static, 'auto', 'the layer a night out adds is the plan’s suggestion');
    assert.equal(k.tierForReason('shape'), 'auto', 'tierForReason exposes the tier rule the tables are built from');
    assert.equal(k.tierForReason('base'), 'must', '...and every other trigger is a requirement');
    assert.equal(k.tierForReason('temp'), 'must', '...including the temperature ladder');
    assert.equal(k.tierForReason('weather'), 'must', '...and the weather');
    for (const cat of ['Clothing', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Companion']) {
      for (const band of k.TEMPS.map((b) => b.key)) {
        const spec = k.requiredLayersForMode(cat, band, 'rain', 'recommended', 'overnight');
        for (const layer of spec.req) {
          assert.ok(spec.tiers[layer] === 'must' || spec.tiers[layer] === 'auto',
            `${cat}/${band}: ${layer} states a tier`);
          assert.equal(spec.tiers[layer], k.tierForReason(spec.reasons[layer]),
            `${cat}/${band}: ${layer}’s tier matches its trigger`);
        }
        for (const layer of Object.keys(spec.tiers)) {
          assert.notEqual(spec.req.indexOf(layer), -1, `${cat}/${band}: ${layer} has a tier but is not required`);
        }
      }
    }
  }

  // The shape gate decides which CATEGORIES a trip has, not just which extra
  // roles it carries: a day out has no Sleep plan and no Shelter plan.
  {
    assert.equal(k.categoryInShape('Sleep', 'day'), false, 'a day trip has no Sleep plan');
    assert.equal(k.categoryInShape('Shelter', 'day'), false, 'a day trip has no Shelter plan');
    assert.equal(k.categoryInShape('Clothing', 'day'), true, 'and it certainly has a Clothing plan');
    assert.equal(k.categoryInShape('Sleep', 'overnight'), true, 'a night out plans its sleep');
    assert.equal(k.categoryInShape('Sleep', ''), false, 'an unknown shape is the documented day default');
    assert.equal(k.categoryInShape('Sleep', true), true, 'a caller may pass the boolean overnight flag');
    const plan = k.strategyPlan('recommended', { tempLow: 10, activity: 'hiking', shape: 'day' });
    const nightPlan = k.strategyPlan('recommended', { tempLow: 10, activity: 'hiking', shape: 'overnight' });
    assert.equal(plan.categories.Sleep.inShape, false, 'the plan states the gate per category (day)');
    assert.equal(plan.categories.Shelter.inShape, false, '...for Shelter too');
    assert.equal(plan.categories['Cook & Hydration'].inShape, true, 'a day trip still cooks and drinks');
    assert.equal(nightPlan.categories.Sleep.inShape, true, 'and an overnight plans both');
    assert.equal(nightPlan.categories.Shelter.inShape, true, '...Shelter included');
  }

  // The backpack is a NIGHT-OUT catalog entry (the carry layer), so the gate
  // lives in the catalog beside the other shape-gated entry — not in either
  // surface's own overnight check.
  {
    // (The carry entry is catalogued under Essentials, beside the kit roles.)
    const daySuggest = k.suggestFor('Essentials', 'range8_12', 'hiking', 'recommended', 'day', 'clear');
    const nightSuggest = k.suggestFor('Essentials', 'range8_12', 'hiking', 'recommended', 'overnight', 'clear');
    assert.equal(JSON.stringify(daySuggest.filter((s) => s.layer === 'carry')), '[]',
      'a day trip is offered no backpack recommendation');
    assert.equal(nightSuggest.filter((s) => s.layer === 'carry').length, 1,
      'a night out is — the catalog carries the gate');
    const plan = k.strategyPlan('recommended', { tempKey: 'range8_12', activity: 'hiking', shape: 'overnight' });
    assert.equal(plan.categories.Essentials.suggestions.filter((s) => s.layer === 'carry').length, 1,
      'and the plan (the one thing both surfaces read) carries it too');
  }

  // ── ONE LAYER VOCABULARY ──────────────────────────────────
  // The layer KEY is the engine's; its LABEL belongs beside it. The two
  // surfaces had invented their own ('Static/Carry' vs 'Camp Layer'), which is
  // how one layer wore two names on two screens.
  {
    assert.equal(k.layerLabel('static'), 'Static / Carry', 'the static layer has ONE label');
    assert.equal(k.layerLabel('static', 'Clothing'), 'Static / Carry', '...the same for the Clothing category');
    assert.equal(k.layerLabel('Camp Layer'), 'Static / Carry', 'a stored subcategory folds onto the same label');
    assert.equal(k.layerLabel('active'), 'Active', 'the active layer is Active');
    assert.equal(k.layerLabel('bottom'), 'Bottoms', 'the Clothing bottom role is Bottoms');
    assert.equal(k.layerLabel('bottom', 'Sleep'), 'Sleep Bottom', 'Sleep’s bottom role is not the Clothing one');
    assert.equal(k.layerLabel('top', 'Sleep'), 'Sleep Top', 'and its top role says so');
    assert.equal(k.layerLabel('unknown-key', null, 'Fallback'), 'Fallback', 'an unknown key keeps the caller’s fallback');
    assert.equal(JSON.stringify(k.LAYER_LABELS.static), '"Static / Carry"', 'the map itself is exported for renderers');
  }

  console.log(`GearKit.tests.js → ${Object.keys(k).length} exports OK (vocabulary + strategy-plan contract verified)`);
}

run();
