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
 *   • TEMPS — the 9-band grading (every band its own tone) that surfaces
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
  const icons = k.TEMPS.map((b) => b.icon);
  assert.equal(new Set(icons).size, 8, 'every band has its own icon (repeated marks were the user bug)');
  const warmBand = k.TEMPS.find((b) => b.key === 'range15_18') || {};
  assert.equal(warmBand.label, '17–20°C', 'the warm band states its 17–20°C window');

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
  assert.equal(k.tempBadgeLabel('range_lt0'), '🏔️ ≤−5°C', 'legacy cold token chip label');
  assert.equal(k.tempBadgeLabel('lt0'), '🏔️ ≤−5°C', 'short cold key chip label (same label)');
  assert.equal(k.tempBadgeLabel('range_gt18'), '🔥 21°C+', 'legacy hot token chip label');
  assert.equal(k.tempBadgeLabel('range0_2'), '🧊 −4–0°C', '−4…0 band chip label');

  // ── actBadgeLabel: activity chips, same emoji + title format ────────
  assert.equal(k.actBadgeLabel('any'), '🌟 Any Activity', 'any activity chip label');
  assert.equal(k.actBadgeLabel('hiking'), '🏔️ Hiking', 'hiking chip label');
  assert.equal(k.actBadgeLabel('walk'), '🚶 Walking', 'walk chip label');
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
  const walk = k.actMeta('walk');
  assert.equal(walk.label, 'Walking', 'walk label');
  assert.equal(walk.sub, 'Casual Walking', 'walk sub-activity name');
  assert.equal(k.actMeta('cycling').sub, 'Bikepacking / Cycle', 'cycling sub-activity name');
  assert.equal(k.actMeta('cycling').color, '#22d3ee', 'cycling tint color');
  assert.equal(k.actMeta('running').color, '#f43f5e', 'running tint color');
  assert.equal(k.actMeta('walk').color, '#60a5fa', 'walk tint color');
  assert.deepEqual(Array.from(k.ACT_DISPLAY_ORDER), ['walk', 'hiking', 'cycling', 'running'], 'canonical display order tokens');
  assert.deepEqual(Object.keys(k.ACT_ID_LABELS), ['walk', 'hiking', 'cycling', 'running'], 'ACT_ID_LABELS keys follow display order');
  assert.equal(k.actMeta('any').label, 'All Activities', 'any meta is the all-activities row');
  assert.equal(k.actMeta('bogus').color, '', 'unknown activity has no tint');
  assert.equal(k.actMeta('bogus').icon, '📍', 'unknown activity falls back to the neutral icon');

  // ── layerFor: the subcategory → layer classifier both surfaces use ──
  // Clothing body-wear maps to its layer; the Backpack main category (the
  // taxonomy's LEADING category — the pack is the primary carry) always maps to
  // the single `carry` column. `carry`, not `pack`: it is the token
  // `SUGGEST.Backpack` publishes, `estimatedWeight` weights and the gear pack's
  // own layer class uses, so the column, the catalog and the weight table meet
  // on one name. It answered 'pack' while nothing else in the app used that
  // token, which is how the pack recommendation ended up with a layer no
  // surface could render.
  assert.equal(k.layerFor({ subcategory: 'Clothing 🧥>Active Layer' }, 'Clothing'), 'active', 'clothing active layer');
  assert.equal(k.layerFor({ subcategory: 'Clothing 🧥>Camp Layer' }, 'Clothing'), 'static', 'clothing static/carry layer');
  assert.equal(k.layerFor({ subcategory: 'Essentials>Pack' }, 'Backpack'), 'carry', 'Backpack category → carry column');
  assert.equal(k.layerFor({ category: 'Backpack 🎒', subcategory: 'Pack 🎒' }, 'Backpack'), 'carry', 'legacy Backpack category → carry column');
  assert.equal(k.layerFor({ name: 'Winter Gas Mix', category: 'Cook & Hydration', subcategory: 'Cook & Hydration>Stove' }, 'Cook & Hydration'),
    'winter-fuel', 'legacy Stove rows with recognized fuel names classify as fuel, not a second stove');
  assert.equal(k.layerFor({ name: 'Four-Season Isobutane Fuel Mix', category: 'Cook & Hydration' }, 'Cook & Hydration'),
    'winter-fuel', 'fixture fuel keywords classify without a persisted subcategory');

  // ── A WORN role is answered by the NAME, not by a slip in the filing ────
  // User report: "Ankle Liner Socks … (active layer → socks) should usually be
  // worn" — socks filed under `Clothing > Active` classified as the generic
  // baselayer, because the token was read before the word "Socks" in the item's
  // own name, so a WORN layer was filed as a carried baselayer. Same shape as
  // the name-first insulation rule above it, and deliberately narrow: the three
  // roles a name states unambiguously, and only against the GENERIC tokens.
  assert.equal(k.layerFor({ name: 'Ankle Liner Socks', subcategory: 'Clothing 🧥>Active Layer' }, 'Clothing'),
    'socks', 'a sock whose name says so is socks, even filed as Active');
  assert.equal(k.layerFor({ name: 'Ankle Liner Socks', subcategory: 'Clothing 🧥>Base Layer' }, 'Clothing'),
    'socks', '…and against the Base Layer spelling of the same generic role');
  assert.equal(k.layerFor({ name: 'Ankle Liner Socks', subcategory: 'Clothing 🧥>Socks' }, 'Clothing'),
    'socks', 'the correct filing still answers socks (unchanged)');
  assert.equal(k.layerFor({ name: 'Trail Runners', subcategory: 'Clothing 🧥>Active Layer' }, 'Clothing'),
    'shoes', 'footwear filed as Active is footwear');
  assert.equal(k.layerFor({ name: 'Liner Gloves', subcategory: 'Clothing 🧥>Active Layer' }, 'Clothing'),
    'gloves', 'gloves filed as Active are gloves');
  // …and the rule must NOT swallow a name that states nothing worn, nor a
  // SPECIFIC filing: a generic baselayer with no worn word is still active, and
  // a deliberate filing outranks the name.
  assert.equal(k.layerFor({ name: 'Merino Base Layer Tee', subcategory: 'Clothing 🧥>Active Layer' }, 'Clothing'),
    'active', 'an Active item whose name says nothing worn is still active');
  assert.equal(k.layerFor({ name: 'Ankle Liner Socks', subcategory: 'Clothing 🧥>Bottom' }, 'Clothing'),
    'bottom', 'a specific filing still outranks the name — only the generic tokens yield');
  assert.equal(k.wornRoleByName('Ankle Liner Socks'), 'socks', 'the seam answers the role from the name');
  assert.equal(k.wornRoleByName('Wool Socks for Trail Shoes') === 'socks', true,
    'socks outrank shoes when a name carries both');
  assert.equal(k.wornRoleByName('Smartwool Ankle Liners'), '',
    'a name that never says "sock" states no worn role — "liner" alone is a SLEEP word, not a Clothing one');
  assert.equal(k.wornRoleByName(''), '', 'no name, no worn role');

  // ── bandForTemp: live temps land on the row the optimizer shows ─────
  assert.equal(k.bandForTemp(-6), 'lt0', '−5 and below → lt0');
  assert.equal(k.bandForTemp(-4), 'range0_2', '−4°C starts the −4…0 band');
  assert.equal(k.bandForTemp(0), 'range0_2', '0°C → the −4…0 band');
  assert.equal(k.bandForTemp(1), 'range2_5', '1°C starts the 1–4 band');
  assert.equal(k.bandForTemp(5), 'range5_8', '5°C starts the 5–8 band');
  assert.equal(k.bandForTemp(9), 'range8_12', '9°C starts the 9–12 band');
  assert.equal(k.bandForTemp(13), 'range12_15', '13°C starts the 13–16 band');
  assert.equal(k.bandForTemp(17), 'range15_18', '17°C starts the 17–20 band');
  assert.equal(k.bandForTemp(20), 'range15_18', '20°C is the last warm band');
  assert.equal(k.bandForTemp(21), 'gt18', '21°C starts the hot band');
  assert.equal((k.TEMPS.find((t) => t.key === 'range15_18') || {}).label, '17–20°C', 'the chip states the window');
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

  // The cold + light-rain refinement must fire on the STRUCTURED forecast too:
  // it used to live only in the numeric-string branch, so the same 15% at a
  // 3°C low was 'clear' for both surfaces (no shell), while the fixture
  // declared the rule folded into this function.
  assert.equal(k.normWeather({ rainPercent: 15, windKmh: 0 }, 3), 'rain',
    'structured 15% rain at a 3°C low is rain (the cold rule fires)');
  assert.equal(k.normWeather({ rainPercent: 15, windKmh: 0 }, 20), 'clear',
    'structured 15% rain at a mild low stays clear');
  assert.equal(k.normWeather({ rainPercent: 10, windKmh: 0 }, 3), 'clear',
    'the cold rule keeps the >10% floor the numeric branch uses');
  assert.equal(k.normWeather({ rainPercent: 15, windKmh: 40 }, 3), 'rain',
    'cold light rain outranks the wind token (rain precedence)');

  // ── normWeather / weatherSeverity: the AMOUNT tier ─────────────────────
  // A probability cannot say how hard it will rain, so the same structured
  // forecast now carries the amount (mm per 3h block, the WeatherSlot unit).
  // The amount settles the token BEFORE the percentage does: a 20% chance of
  // 12 mm is a rain trip that a percent-only reading called "clear".
  assert.equal(k.normWeather({ precipMm: 12, rainPercent: 10 }), 'rain',
    '12 mm/3h at 10% chance is still rain');
  assert.equal(k.normWeather({ precipMm: 0.4, rainPercent: 10 }), 'clear',
    '0.4 mm/3h at 10% chance stays clear (the drizzle line is 1 mm)');
  assert.equal(k.normWeather({ precipMm: 1 }), 'rain', '1 mm/3h reaches the advisory amount threshold');
  assert.equal(k.normWeather({ snowMm: 3, precipMm: 3 }), 'snow',
    'a stated snow amount resolves to snow, not rain');
  assert.equal(k.weatherSeverity({ precipMm: 6 }), 'critical',
    '6 mm/3h grades CRITICAL (heavy rain), whatever the chance figure says');
  assert.equal(k.weatherSeverity({ precipMm: 2 }), 'advisory',
    '2 mm/3h stays advisory — the promotion line is 5 mm');
  // …and the promotion is the ANSWER, not a new requirement: the roles are the
  // same the advisory rain token asks for, and the shell catalog swaps the
  // ordinary Rain Shell for the Full Technical Shell.
  const heavy = { precipMm: 12, rainPercent: 10 };
  assert.deepEqual(k.requiredLayersForBand('Clothing', 'range8_12', heavy),
    k.requiredLayersForBand('Clothing', 'range8_12', 'rain'),
    'heavy rain adds no role the advisory rain token did not');
  const heavyShells = k.suggestFor('Clothing', 'range8_12', 'hiking', 'recommended', 'day', heavy)
    .filter((s) => s.layer === 'shell').map((s) => s.name);
  assert.ok(heavyShells.indexOf('Full Technical Shell') !== -1 && heavyShells.indexOf('Rain Shell') === -1,
    `heavy rain promotes the shell answer (got ${heavyShells.join(', ') || 'none'})`);
  // The pack's waterproofing is WET-WEATHER kit (user question 2026-12-14: "if it
  // is not raining during the trip this item shouldn't be recommended, right?" —
  // a clear hike was offered a rain cover). Both rows are offered only when the
  // forecast is rain or snow, on any activity that can be handed one; the
  // requirement line beside them is unchanged (a liner is REQUIRED at critical
  // precipitation).
  const wetKit = (re, act, w) => k.suggestFor('Backpack', 'range8_12', act, 'recommended', 'day', w)
    .filter((s) => re.test(s.name)).length;
  const liner = (act, w) => wetKit(/liner/i, act, w);
  const cover = (act, w) => wetKit(/cover/i, act, w);
  assert.equal(liner('hiking', heavy), 1, 'heavy rain offers the waterproof pack liner');
  assert.equal(cover('hiking', heavy), 1, 'and the cover beside it');
  assert.equal(liner('hiking', { precipMm: 0.4, rainPercent: 25 }), 1, 'a wet hike is offered both');
  assert.equal(cover('hiking', { precipMm: 0.4, rainPercent: 25 }), 1, '…liner and cover');
  assert.equal(liner('hiking', 'snow'), 1, 'snow counts as wet too');
  assert.equal(liner('hiking', 'clear'), 0, 'a dry hike is not offered a liner');
  assert.equal(cover('hiking', 'clear'), 0, '…and never a rain cover');
  assert.equal(liner('walk', 'clear'), 0, 'a dry walk is not');
  assert.equal(liner('walk', { precipMm: 0.4, rainPercent: 25 }), 1, 'a wet walk is');
  assert.equal(liner('running', heavy), 0, 'a ride or a run is never handed pack waterproofing');

  // ── requiredLayersForBand: the weather-adjusted spec both surfaces use ──
  const base5 = k.requiredLayersForBand('Clothing', 'range5_8', 'clear');
  assert.ok(base5.req.indexOf('active') !== -1 && base5.req.indexOf('socks') !== -1 && base5.req.indexOf('acc') !== -1,
    'mild band: base layers always required');
  // A cool, CLEAR walk needs a shell whether or not it is raining (user
  // report: "at 9 degrees walk, with a hoodie only it is too little … we are
  // missing some shell clothing"), so the shell is a temperature role from the
  // mild band down — it used to wait for 0–1°C or for rain/wind.
  assert.ok(base5.req.indexOf('shell') !== -1,
    'clear weather at 5–7°C still asks for a shell over the active layer');
  assert.ok(base5.req.indexOf('gloves') !== -1, '5–7°C base model already requires thin gloves');
  assert.equal(k.requiredLayersForBand('Clothing', 'range12_15', 'clear').req.indexOf('shell'), -1,
    '12–14°C clear is warm enough to leave the shell as an offer, not a role');
  assert.ok(k.requiredLayersForBand('Clothing', 'range8_12', 'clear').req.indexOf('shell') !== -1,
    '8–11°C clear requires the shell too');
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
  assert.equal(kit.req.join(','), 'nav,phone,first,light,sun,repair', 'Essentials coverage matches the shared kit model');
  // ...and the DAY shape trims the headlamp out of it (user: "this is added
  // (as a recommendation) only if its an overnight trip"). A trim rather than
  // an overnight addLayers row: shape ADDS are skipped in Ultralight, so the
  // add spelling also removed the headlamp from an Ultralight night out.
  const kitNight = k.requiredLayersForMode('Essentials', 'lt0', 'rain', 'recommended', 'overnight');
  assert.ok(kitNight.req.indexOf('light') !== -1, 'a night out requires the headlamp');
  const kitDay = k.requiredLayersForMode('Essentials', 'lt0', 'rain', 'recommended', 'day');
  assert.equal(kitDay.req.indexOf('light'), -1, 'a day trip asks for no headlamp at all');
  // The half that makes the trim the right shape: every MODE a night out can be
  // planned in keeps it (an Ultralight night out is still a night out).
  for (const mode of ['recommended', 'manual', 'ultralight']) {
    assert.ok(k.requiredLayersForMode('Essentials', 'lt0', 'rain', mode, 'overnight').req.indexOf('light') !== -1,
      mode + ' overnight keeps the headlamp');
    assert.equal(k.requiredLayersForMode('Essentials', 'lt0', 'rain', mode, 'day').req.indexOf('light'), -1,
      mode + ' day trims it');
  }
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
  const shelterMidHot = k.suggestFor('Shelter', 'range15_18', 'any', 'recommended', 'overnight');
  const shelterHot = k.suggestFor('Shelter', 'gt18', 'any', 'recommended', 'overnight');
  assert.equal(k.suggestFor('Shelter', 'range5_8', 'any').length, 0,
    'a DAY lookup of an overnight category offers nothing (the engine owns the shape gate)');
  assert.ok(shelterCool.some((s) => s.layer === 'tent') && !shelterCool.some((s) => s.layer === 'tarp' || s.layer === 'bivy'),
    'cool Shelter suggests a tent, not tarp or bivy');
  // 15–18 °C is the band the two strategies disagree on, so the CATALOG offers
  // both systems and `selectStrategyItems` keeps one — the same anyOf shape a
  // closet with several owned systems has.
  assert.ok(shelterMidHot.some((s) => s.layer === 'tent') && shelterMidHot.some((s) => s.layer === 'tarp')
    && !shelterMidHot.some((s) => s.layer === 'bivy'),
    'mid-hot Shelter carries BOTH systems the two strategies pick between, and no bivy');
  assert.ok(shelterHot.some((s) => s.layer === 'bivy') && !shelterHot.some((s) => s.layer === 'tent' || s.layer === 'tarp'),
    'hot Shelter suggests a bivy, not tent or tarp');
  assert.ok(shelterCool.some((s) => s.layer === 'stakes'), 'Shelter keeps the universal stakes suggestion');
  const cook = k.suggestFor('Cook & Hydration', 'any', 'any');
  assert.ok(cook.some((s) => s.layer === 'stove') && cook.some((s) => s.layer === 'cookware')
    && cook.some((s) => s.layer === 'filter') && cook.some((s) => s.layer === 'bottle'),
  'Cook & Hydration suggests every base kit layer');
  // No food row on purpose. Food is a consumable derived from trip length (see
  // consumableModel in fixtures/gear-optimizer-engine.json5), so suggesting one
  // 120 g "Freeze-Dried Meal" made a one-meal pack look complete and
  // double-counted against the food the user actually owns. A meal the user
  // owns is still classified correctly — consumedRoleByName reads the NAME.
  assert.ok(!cook.some((s) => s.layer === 'food'),
    'the Cook catalogue ships no food row; food is derived, not suggested');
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
    && essentials.some((s) => s.layer === 'repair') && essentials.some((s) => s.layer === 'sun'),
    'Essentials suggests every base kit layer');
  // ...and the headlamp is night-only in the CATALOG too, not just the ladder:
  // dropping it from LAYER_SETS alone left the day projection naming one
  // (the same leak the Backpack row is gated against). Both halves are one
  // contract, so they are asserted together.
  assert.ok(!essentials.some((s) => s.layer === 'light'),
    'no-shape (day) Essentials suggestions carry no headlamp');
  const essentialsNight = k.suggestFor('Essentials', 'any', 'any', 'recommended', 'overnight');
  assert.ok(essentialsNight.some((s) => s.layer === 'light'),
    'overnight Essentials suggestions include the headlamp');
  const other = k.suggestFor('Other', 'any', 'any');
  assert.ok(other.length > 0, 'Other suggests generic kit picks');

  // ── Sleep: a pad + bag at EVERY band, sleep clothing when applicable ──
  // User report: "for the sleep we also need to recommend some clothing and
  // a pad if applicable." pad + bag are base-required at every band
  // (LAYER_SETS), so both must ship suggestions across the whole range —
  // the cold Xtherm + Down Sleeping Bag, the Down Quilt for the 5–15 °C
  // middle, the Summer Quilt above it — and sleep clothing (merino
  // top/leggings cold, light tee / shorts warm) fills the top/bottom columns.
  //
  // The bag ladder is pinned band-by-band rather than as a shape, because the
  // defect it exists for was a SHAPE-shaped one: every cold trip was told to
  // carry a 560 g quilt rated to freezing. Measured across the whole grid, so a
  // row that stops being the band answer cannot hide behind another row that
  // also claims `bag`.
  const SLEEP_BAG_BY_BAND = {
    lt0: 'Down Sleeping Bag',
    range0_2: 'Down Sleeping Bag',
    range2_5: 'Down Sleeping Bag',
    range5_8: 'Down Quilt',
    range8_12: 'Down Quilt',
    range12_15: 'Down Quilt',
    range15_18: 'Summer Quilt',
    range15_18: 'Summer Quilt',
    gt18: 'Summer Quilt'
  };
  // The BUDGET rows sit beside the ultralight one (user request: "lets have a
  // normal sleeping bag and the ultra light version"). The invariant that
  // matters is that ONE row is the band ANSWER — `LAYER_SELECTION_POLICY` admits
  // one pick per layer — so the pin is the first (ranked) row plus an allowlist
  // for the standard-weight alternatives, not "one row in the whole catalog".
  const BUDGET_SLEEP_BAGS = ['Synthetic Sleeping Bag', 'Synthetic Quilt',
    // The UL row is the mode's answer, never the band answer: `pick` prefers
    // the flagged ordinary bag, and only `ultralight` ranks by weight.
    'UL Sleeping Bag'];
  for (const band of k.TEMPS.map((t) => t.key)) {
    const bags = k.suggestFor('Sleep', band, 'any', 'recommended', 'overnight')
      .filter((s) => s.layer === 'bag').map((s) => s.name);
    assert.equal(bags[0], SLEEP_BAG_BY_BAND[band],
      `${band} sleep bag is the expected band answer, ranked first (got ${JSON.stringify(bags)})`);
    for (const extra of bags.slice(1)) {
      assert.ok(BUDGET_SLEEP_BAGS.indexOf(extra) !== -1,
        `${band}: ${extra} is a documented budget alternative, not a second band answer`);
    }
  }
  // The weights must keep descending with the warmth, or the ladder is decorative.
  const bagWeight = (name) => parseInt(String(
    k.SUGGEST.Sleep.find((s) => s.name === name).wt), 10);
  assert.ok(bagWeight('Down Sleeping Bag') > bagWeight('Down Quilt')
    && bagWeight('Down Quilt') > bagWeight('Summer Quilt'),
    'the sleep bag/quilt/summer-quilt weights descend with the warmth they cover');

  const sleepCold = k.suggestFor('Sleep', 'lt0', 'any', 'recommended', 'overnight');
  assert.ok(sleepCold.some((s) => s.layer === 'pad' && /Xtherm/.test(s.name))
    && sleepCold.some((s) => s.layer === 'bag' && /Down Sleeping Bag/.test(s.name)),
    'cold sleep suggests pad + down sleeping bag');
  assert.ok(sleepCold.some((s) => s.layer === 'top') && sleepCold.some((s) => s.layer === 'bottom'),
    'cold sleep suggests sleep clothing (top + bottom)');
  const sleepWarm = k.suggestFor('Sleep', 'gt18', 'any', 'recommended', 'overnight');
  assert.equal(k.suggestFor('Sleep', 'gt18', 'any').length, 0,
    '...and a day trip asks for no sleep system in any band');
  assert.ok(sleepWarm.some((s) => s.layer === 'pad'), 'warm sleep still suggests a pad');
  assert.ok(sleepWarm.some((s) => s.layer === 'bag'), 'warm sleep still suggests a quilt');
  assert.ok(sleepWarm.some((s) => s.layer === 'top'), 'warm sleep suggests a light sleep tee');
  assert.ok(sleepWarm.some((s) => s.layer === 'bottom'), 'warm sleep suggests light bottoms');

  // ── A dedicated UL sleep pair, and a sub-zero boot — not a mild shoe ──
  // User request: the UL mode had nothing lighter than the ordinary bag below
  // 5 °C, and a 230 g mesh runner was claiming the below-zero band.
  const ulPair = k.suggestFor('Sleep', 'range0_2', 'any', 'ultralight', 'overnight');
  assert.ok(ulPair.some((s) => s.name === 'UL Sleeping Bag'),
    'ultralight at 0–2 °C offers the UL bag');
  assert.ok(ulPair.some((s) => s.name === 'UL Sleeping Pad'),
    '...and the UL pad — a pair, not one lighter row');
  assert.equal(k.pickLayerItem(ulPair.filter((s) => s.layer === 'bag'), 'ultralight').name,
    'UL Sleeping Bag', 'and the mode actually picks the UL bag');
  assert.ok(k.suggestFor('Clothing', 'range12_15', 'hiking', 'recommended', 'day')
    .every((s) => !s.tags || !/sample/i.test(String(s.tags))),
    'catalog rows carry no starter-sample tag — the pick rule would not age badly');
  assert.equal(k.pickLayerItem(ulPair.filter((s) => s.layer === 'pad'), 'ultralight').name,
    'UL Sleeping Pad', '...and the UL pad');
  assert.ok(k.suggestFor('Sleep', 'lt0', 'any', 'ultralight', 'overnight')
    .every((s) => s.name.indexOf('UL ') !== 0),
    'the sub-zero night keeps the warm rows: no UL sleep row claims it');

  const shoesAt = (band, mode) => k.suggestFor('Clothing', band, 'walk', mode)
    .filter((s) => s.layer === 'shoes').map((s) => s.name);
  assert.equal(shoesAt('lt0', 'recommended')[0], 'Insulated Boots',
    'recommended below zero answers with insulated boots (got ' + JSON.stringify(shoesAt('lt0', 'recommended')) + ')');
  assert.equal(shoesAt('range0_2', 'recommended')[0], 'Walking Shoes',
    'the ordinary walking shoe starts at 0–2 °C');
  // The shoe a MISSING-item suggestion names is the garment the trip's activity
  // wears — a walking trip is not handed a runner's shoe (user report
  // 2026-11-25). One row per foot sport, same window.
  const shoeFor = (band, act) => k.suggestFor('Clothing', band, act, 'recommended')
    .filter((s) => s.layer === 'shoes').map((s) => s.name);
  assert.equal(shoeFor('range5_8', 'walk')[0], 'Walking Shoes',
    'a walking trip is offered walking shoes');
  assert.equal(shoeFor('range5_8', 'hiking')[0], 'Hiking Shoes',
    'a hike is offered hiking shoes');
  assert.equal(shoeFor('range5_8', 'running')[0], 'Trail Running Shoes',
    'a run keeps the trail runner');
  // The UL row does not win by list order — the mode's own pick rule decides,
  // exactly as it does for the UL sleep pair above.
  const ulShoes = k.suggestFor('Clothing', 'range5_8', 'walk', 'ultralight')
    .filter((s) => s.layer === 'shoes');
  assert.equal(k.pickLayerItem(ulShoes, 'ultralight').name, 'UL Walking Shoes',
    'and the UL answer is activity-specific too');
  assert.ok(shoesAt('lt0', 'ultralight').indexOf('UL Trail Runners') === -1,
    'the UL runner never claims the freezing band (got ' + JSON.stringify(shoesAt('lt0', 'ultralight')) + ')');
  assert.equal(shoesAt('lt0', 'ultralight')[0], 'Insulated Boots',
    'ultralight falls back to the insulated boot below zero rather than a mesh shoe');

  // ── strategyPlan: ONE method, same 3 modes + weather + activity ──────
  // Both surfaces call this with the same conditions and MUST receive the
  // same data back (optimizer simulator vs pack forecast inputs).
  const p1 = k.strategyPlan('manual', { tempKey: 'range2_5', activity: 'hiking', weather: 'rain' });
  assert.equal(p1.mode, 'manual', 'mode passes through (manual)');
  assert.equal(k.strategyPlan('RECOMMENDED', {}).mode, 'recommended', 'mode normalized (case-insensitive)');
  assert.equal(k.strategyPlan('weird', {}).mode, 'recommended', 'unknown mode falls back to recommended');

  // ── ONE pick rule for a layer (`pickLayerItem`) ──────────────────────
  // "Which item wins this layer" used to be answered in three places (this
  // projection, the optimizer's `_bestItem`/`_lightestOf`, the pack's strategy
  // weights). Every surface asks this one now, so the ranking cannot be
  // re-derived — and the WEIGHT parser behind it reads kilograms.
  assert.equal(k.pickLayerItem([
    { name: 'Any-any shell', wt: '300 g', temp: ['any'], act: ['any'] },
    { name: 'Band shell', wt: '450 g', temp: ['range12_15'], act: ['hiking'] },
  ], 'recommended').name, 'Band shell',
    'Recommended takes the MOST SPECIFIC answer, not the lightest wildcard');
  assert.equal(k.pickLayerItem([
    { name: 'Heavier exact', wt: '900 g', temp: ['range12_15'], act: ['hiking'] },
    { name: 'Lighter wildcard', wt: '200 g', temp: ['any'], act: ['any'] },
  ], 'recommended').name, 'Heavier exact',
    'specificity outranks weight in Recommended; weight is the TIEBREAK');
  assert.equal(k.pickLayerItem([
    { name: 'Recommended pick', wt: '900 g', temp: ['range12_15'], act: ['hiking'], recommended: true },
    { name: 'Light alternative', wt: '200 g', temp: ['any'], act: ['any'] },
  ], 'ultralight').name, 'Light alternative',
    'Ultralight ranks on WEIGHT ALONE — the `recommended` flag is not a weight');
  assert.equal(k.pickLayerItem([
    { name: 'Tent', wt: '1.2 kg' },
    { name: 'Bivy', wt: '420 g' },
  ], 'ultralight').name, 'Bivy',
    'a `kg` weight is read as kilograms — the local parser this replaced read "1.2 kg" as 12 g');
  // A WEIGHTLESS ROW IS NOT THE LIGHTER ANSWER (user request 2026-11-24:
  // "ignore elements that don't have weight (0)"). Ultralight ranks on
  // weight alone, so an unweighed row won its role by default and the item
  // the user actually carries dropped to the alternative.
  assert.equal(k.pickLayerItem([
    { name: 'Unweighed shell', wt: '0 g' },
    { name: 'Real shell', wt: '210 g' },
  ], 'ultralight').name, 'Real shell',
    'a 0 g row is not a lighter version of the item the user carries');
  assert.equal(k.pickLayerItem([
    { name: 'No weight field' },
    { name: 'Real shell', wt: '210 g' },
  ], 'recommended').name, 'Real shell',
    'an unweighed row does not win Recommended either');
  assert.equal(k.pickLayerItem([
    { name: 'Unweighed A', wt: '' },
    { name: 'Unweighed B', wt: '' },
  ], 'ultralight').name, 'Unweighed A',
    'a wholly unweighed group still answers (closet mid-import)');
  // Starter gear (`tags: ['sample']`) is the fallback, not the answer. The
  // seeded daypack is lighter than most real packs, so before this the
  // optimizer's cells and the pack's strategy weights both answered a day trip
  // with the placeholder the user never chose.
  assert.equal(k.pickLayerItem([
    { name: 'Daypack 20–25 L', wt: '450 g', tags: ['sample'] },
    { name: 'Osprey Kestrel 28', wt: '1100 g' },
  ], 'recommended').name, 'Osprey Kestrel 28',
    'a real item outranks a lighter starter sample in Recommended');
  assert.equal(k.pickLayerItem([
    { name: 'Daypack 20–25 L', wt: '450 g', tags: ['sample'] },
    { name: 'Osprey Kestrel 28', wt: '1100 g' },
  ], 'ultralight').name, 'Osprey Kestrel 28',
    '…and in Ultralight: a sample is not a lighter version of the gear they own');
  assert.equal(k.pickLayerItem([
    { name: 'Daypack 20–25 L', wt: '450 g', tags: 'starter,sample' },
    { name: 'Osprey Kestrel 28', wt: '1100 g' },
  ], 'recommended').name, 'Osprey Kestrel 28',
    'the comma-string tag form is read the same way');
  assert.equal(k.pickLayerItem([
    { name: 'Daypack 20–25 L', wt: '450 g', tags: ['sample'] },
  ], 'recommended').name, 'Daypack 20–25 L',
    'a sample-only closet still answers with the sample');
  // The sample filter must not disturb specificity among REAL gear.
  assert.equal(k.pickLayerItem([
    { name: 'Any-any real shell', wt: '200 g', temp: ['any'], act: ['any'] },
    { name: 'Band real shell', wt: '450 g', temp: ['range12_15'], act: ['hiking'] },
  ], 'recommended').name, 'Band real shell',
    'real gear still ranks by specificity first');
  // The FORECAST's own row outranks the catalog's `recommended` flag: one
  // pick rule for the optimizer matrix and the pack's checklist rows, so a
  // downpour never has the matrix answer Full Technical Shell while the pack
  // packs the plain Softshell beside it.
  assert.equal(k.pickLayerItem([
    { name: 'Softshell', wt: '480 g', recommended: true },
    { name: 'Full Technical Shell', wt: '450 g', weather: ['rain', 'wind'], severeOnly: true },
  ], 'recommended').name, 'Full Technical Shell',
    'a severe-weather row wins over the recommended fair-weather row');
  assert.equal(k.pickLayerItem([
    { name: 'Softshell', wt: '480 g', recommended: true },
    { name: 'Rain Shell', wt: '450 g', weather: ['rain'] },
  ], 'recommended').name, 'Rain Shell',
    'the weather-declared row wins over a recommended row that declares no weather');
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
  // The no-cook SUBSTITUTE is measured on a trip that has a kitchen. Ultralight
  // answers "you were going to cook, so cook cold" with the cold-soak jar,
  // which is a `cookware` row — and `cookware` is one of the roles the day
  // shape now drops. An unnamed shape folds to `day`, so measuring there would
  // assert against a plan with no kitchen at all, which is a true statement
  // about the wrong thing.
  const ultraCold = k.strategyPlan('ultralight', { tempLow: 1, tempHigh: 8, activity: 'hiking', shape: 'overnight' });
  assert.ok(!ultraCold.categories['Cook & Hydration'].required.req.some((layer) => layer === 'stove' || layer === 'winter-fuel'),
    'Ultralight coverage removes stove and winter-fuel roles');
  // …UNLESS the meal plan cooks. Ultralight's no-cook premise is "nothing is
  // cooked, so soak instead", and a planned hot meal is the fact it cannot
  // survive (user request: hot meals must keep the stove and fuel, whatever the
  // mode would otherwise pick). One input, one answer: the ROLES and the
  // CATALOGUE both come from it.
  const ultraCooking = k.strategyPlan('ultralight', { tempLow: 0, tempHigh: 8, activity: 'hiking', shape: 'overnight', hotMeals: true });
  const cookCat = ultraCooking.categories['Cook & Hydration'];
  assert.ok(cookCat.required.req.indexOf('stove') !== -1 && cookCat.required.req.indexOf('winter-fuel') !== -1,
    'a trip whose meals cook keeps the stove AND the cold-band fuel in Ultralight (got ' + JSON.stringify(cookCat.required.req) + ')');
  assert.ok(cookCat.suggestions.some((s) => s.id === 'suggest-ul-stove'),
    'and is offered the stove');
  assert.ok(!cookCat.suggestions.some((s) => s.id === 'suggest-cold-soak-jar'),
    'the soak container is not offered to a trip that cooks');
  assert.ok(cookCat.suggestions.some((s) => s.layer === 'cookware'),
    'a pot is: cooking needs cookware the soak answer does not');
  assert.strictEqual(ultraCooking.hotMeals, true, 'and the plan states the fact it decided on');
  // The recommendation mode is untouched by the flag: it keeps its own kitchen
  // whether or not anything is cooked, so a caller that has no meal list (every
  // existing one) gets the plan it always got.
  const recCooking = k.strategyPlan('recommended', { tempLow: 1, tempHigh: 8, activity: 'hiking', shape: 'overnight', hotMeals: true });
  const recPlain = k.strategyPlan('recommended', { tempLow: 1, tempHigh: 8, activity: 'hiking', shape: 'overnight' });
  assert.deepEqual(recCooking.categories['Cook & Hydration'].required.req,
    recPlain.categories['Cook & Hydration'].required.req,
    'the flag changes nothing in Recommended — only the mode that trims the kitchen');
  // A DAY trip still has no kitchen: the shape trim runs on every mode and on
  // this fact too (there is nothing to cook on a fastpack).
  const ultraCookingDay = k.strategyPlan('ultralight', { tempLow: 1, tempHigh: 8, activity: 'hiking', shape: 'day', hotMeals: true });
  assert.ok(!ultraCookingDay.categories['Cook & Hydration'].required.req.some((layer) => layer === 'stove'),
    'hot meals do not invent a kitchen on a day trip');
  assert.ok(ultraCold.categories['Cook & Hydration'].suggestions.some((s) => s.id === 'suggest-cold-soak-jar')
    && !ultraCold.categories['Cook & Hydration'].suggestions.some((s) => s.layer === 'stove' || s.layer === 'winter-fuel'),
    'Ultralight strategyPlan uses the same no-cook suggestion set at freezing temperatures');
  // And the day shape is the stronger statement: there is no cold soak either,
  // because there is nothing to cook in the first place.
  const ultraDay = k.strategyPlan('ultralight', { tempLow: 1, tempHigh: 8, activity: 'hiking', shape: 'day' });
  assert.ok(!ultraDay.categories['Cook & Hydration'].suggestions.some((s) => s.layer === 'cookware'),
    'a day trip has no kitchen in Ultralight either — the cold-soak jar substitutes for cooking, it does not create it');
  assert.ok(p1.required.req.indexOf('gloves') !== -1, 'rain at 2–4°C forces gloves');
  // Equivalent inputs from both sides → identical plan data. The pack's
  // number is deliberately at the ADVISORY value: a bare token carries no
  // magnitude, so the two sides can only be compared at equal information.
  // A forecast past the critical threshold is extra knowledge the optimizer
  // simulator has no way to express, and it escalates the CATALOG answer
  // (never the requirement spec) — pinned separately below.
  const fromOptimizer = k.strategyPlan('recommended', { tempKey: 'range0_2', activity: 'hiking', weather: 'rain' });
  const fromPack = k.strategyPlan('recommended', { tempLow: 0, tempHigh: 8, activity: 'hiking', rain: 25 });
  assert.equal(fromOptimizer.bandKey, fromPack.bandKey, 'band agrees (optimizer token vs pack temps)');
  assert.equal(fromOptimizer.weatherToken, fromPack.weatherToken, 'weather agrees (optimizer token vs pack rain %)');
  assert.deepEqual(fromOptimizer.required.req, fromPack.required.req, 'required spec identical on both sides');
  assert.equal(fromOptimizer.suggestions.length, fromPack.suggestions.length, 'suggestion set identical on both sides');
  // The same trip, forecast into a storm: the requirement spec is UNCHANGED
  // (the ladder never escalated) and only the shell ANSWER is promoted.
  const stormyPack = k.strategyPlan('recommended', { tempLow: 0, tempHigh: 8, activity: 'hiking', rain: 60 });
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
  // 'multi' is its OWN answer, not a relabelled overnight: it used to fold in
  // here, which made the simulator's Multi-Day Trip style a filter that
  // changed nothing at all. It is now separated by LENGTH and shares the
  // overnight's gear through `$inherits` (pinned in the shape-policy group).
  assert.equal(k.normTripShape('multi'), 'multi', 'a multi-day style is its own shape, not the overnight one');
  for (const spelling of ['multiday', 'multi-day', 'MULTI-DAY', ' multi ']) {
    assert.equal(k.normTripShape(spelling), 'multi', `the "${spelling}" spelling is the multi-day shape`);
  }
  assert.equal(k.normTripShape('overnight'), 'overnight', 'an overnight style is the overnight shape');
  for (const spelling of ['night', 'camping', 'bivvy', 'bivy']) {
    assert.equal(k.normTripShape(spelling), 'overnight', `the "${spelling}" spelling is a night out`);
  }
  assert.equal(k.normTripShape('day'), 'day', 'a day style is the day shape');
  assert.equal(k.normTripShape(undefined), 'day', 'an unknown shape changes nothing');
  assert.equal(k.normTripShape({ nights: 2 }), 'overnight', 'a draft with nights is the overnight shape');
  assert.equal(k.normTripShape({ nights: 0 }), 'day', 'a draft with no nights is a day shape');
  assert.equal(k.strategyPlan('recommended', {}).shapeKey, 'day', 'a caller that knows no shape gets today’s behaviour');
  // A draft that reports nights is a NIGHT OUT whatever the caller called the
  // style, so `multi` + a 1-night draft still plans a night out's gear and its
  // two days of food — the explicit number from the draft is authoritative and
  // `multi` is the floor, not an override of a shorter claim.
  assert.equal(k.consumableLoad({ shape: 'multi', tempC: 10, days: 1 }).days, 3,
    'a multi-day shape with no trip detail still carries three days of food');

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
  const midUltralight = k.selectStrategyItems({ mode: 'ultralight', temperature: 17, activity: 'hiking', closetItems: shelterCloset });
  const coldRecommended = k.selectStrategyItems({ mode: 'recommended', temperature: 5, activity: 'hiking', closetItems: shelterCloset });
  const coldUltralight = k.selectStrategyItems({ mode: 'ultralight', temperature: 5, activity: 'hiking', closetItems: shelterCloset });
  const names = (items) => items.map((item) => item.name).join('|');
  assert.equal(names(warmRecommended), 'Bivy Sack|Tent Footprint|Titanium Stakes',
    '25°C recommended selects the Bivy shelter system — above 18 °C a tent is the wrong answer');
  assert.equal(names(warmUltralight), names(warmRecommended),
    '25°C ultralight selects the same Bivy system: both strategies agree on a hot night');
  assert.equal(names(midRecommended), 'Tent|Tent Footprint|Titanium Stakes',
    'mid-hot Recommended stays on the conventional Tent');
  assert.equal(names(k.selectStrategyItems({ mode: 'recommended', temperature: 15, activity: 'hiking', closetItems: shelterCloset })),
    'Tent|Tent Footprint|Titanium Stakes',
    '15 °C recommended keeps the Tent, the system the catalog carries up to 18 °C');
  assert.equal(names(midUltralight), 'Tarp|Tent Footprint|Titanium Stakes',
    '17 °C Ultralight selects the Tarp — the lightest system that band admits');
  assert.equal(names(k.selectStrategyItems({ mode: 'ultralight', temperature: 14, activity: 'hiking', closetItems: shelterCloset })),
    'Tent|Tent Footprint|Titanium Stakes',
    '14 °C Ultralight still keeps the Tent, which is the mode’s own 15 °C boundary');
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
  assert.equal(names(k.selectStrategyItems({ mode: 'recommended', temperature: 0, closetItems: stoveCloset })),
    'Winter Gas Mix|UL Canister Stove', 'freezing recommendations select one stove plus one separate fuel role');
  const cookwareCloset = [
    { name: 'Titanium Pot', category: 'Cook & Hydration', subcategory: 'Cookware', weight: 80, bestForTemp: 'any', bestForActivity: 'any' },
    { name: 'Heavy Stock Pot', category: 'Cook & Hydration', subcategory: 'Cookware', weight: 180, bestForTemp: 'lt0', bestForActivity: 'any' }
  ];
  assert.equal(names(k.selectStrategyItems({ mode: 'recommended', temperature: 18, closetItems: cookwareCloset })),
    'Titanium Pot', 'shared policy selects one cookware item in Recommended mode');
  assert.equal(names(k.selectStrategyItems({ mode: 'ultralight', temperature: 1, closetItems: cookwareCloset })),
    'Titanium Pot', 'shared policy selects one cookware item in Ultralight mode');
  // The SHAPE is an input here too. The ladder and the catalog already drop a
  // day trip's kitchen; the projection is what keeps an OWNED row visible, so
  // without the shape it re-selected a stove the trip does not carry (user
  // report: the Gear Pack named a stove + pot the simulator did not). An
  // ABSENT shape stays NO TRIP, so the assertions above are unchanged.
  assert.equal(names(k.selectStrategyItems({ mode: 'recommended', temperature: 18, shape: 'day', closetItems: stoveCloset })), '',
    'a DAY trip has no stove role: the shape trim reaches the projection');
  assert.equal(names(k.selectStrategyItems({ mode: 'recommended', temperature: 18, shape: 'overnight', closetItems: stoveCloset })),
    'UL Canister Stove', '...while the night out (the trip that cooks) keeps it');
  assert.equal(names(k.selectStrategyItems({ mode: 'recommended', temperature: 18, shape: 'day', closetItems: stoveCloset.concat([
    { name: 'Squeeze Filter', category: 'Cook & Hydration', subcategory: 'Cook & Hydration>Filter', weight: 95, bestForTemp: 'any', bestForActivity: 'any' }
  ]) })), 'Squeeze Filter', 'no cook is not no water: the day trim drops the kitchen roles only');
  // The ACTIVITY axis on its own — the gate a requirement's stand-in answers
  // to. An off-band item of the right activity is the deliberate risky reuse;
  // a wrong-activity item is not this trip's layer at all (user report: cold
  // cycling tights offered as a walking day trip's bottom answer).
  assert.equal(k.matchForActivity({ bestForTemp: 'range_lt0', bestForActivity: 'walk' }, 'walk'), true,
    'an off-BAND item of the trip\'s own activity still matches on this axis');
  assert.equal(k.matchForActivity({ bestForTemp: 'any', bestForActivity: 'cycling' }, 'walk'), false,
    'an item rated for another activity does not');
  assert.equal(k.matchForActivity({ name: 'No ratings at all' }, 'walk'), true,
    'an unrated item reads any/any and still stands in');
  assert.equal(k.matchForActivity({ bestForActivity: 'cycling' }, 'any'), true,
    'a trip with no activity axis accepts everything');
  assert.equal(k.layerSelectionPolicy('Cook & Hydration', 'winter-fuel').maxPerLayer, 1,
    'winter fuel has its own one-item layer policy');
  assert.equal(k.layerSelectionPolicy('Shelter', 'tent').group, 'shelter-system',
    'tent belongs to the declarative shelter alternative group');
  // The band × mode → system table, and the invariant that makes it safe: the
  // catalog must CARRY whatever the table picks for every band and both modes
  // (the condition used to be a mode-only ternary with Recommended pinned to
  // 'tent', which filtered every warm band down to no shelter at all).
  assert.equal(k.shelterSystemForBand('lt0', 'recommended'), 'tent', 'sub-freezing is the tent system');
  assert.equal(k.shelterSystemForBand('range8_12', 'ultralight'), 'tent', 'up to 12 °C is the tent system in both strategies');
  assert.equal(k.shelterSystemForBand('range12_15', 'recommended'), 'tent', '12–15 °C is still the tent for Recommended');
  assert.equal(k.shelterSystemForBand('range12_15', 'ultralight'), 'tent', 'Ultralight keeps the tent to 15 °C');
  assert.equal(k.shelterSystemForBand('range15_18', 'recommended'), 'tent',
    '15–18 °C Recommended stays on the conventional Tent');
  assert.equal(k.shelterSystemForBand('range15_18', 'ultralight'), 'tarp',
    '15–18 °C Ultralight drops to the lightest system the band admits — the Tarp');
  assert.equal(k.shelterSystemForBand('gt18', 'recommended'), 'bivy', 'above 18 °C is the bivy for Recommended');
  assert.equal(k.shelterSystemForBand('gt18', 'ultralight'), 'bivy', 'above 18 °C is the bivy for Ultralight too');
  assert.equal(k.shelterSystemForBand('any', 'ultralight'), 'tent',
    'a band nothing covers falls back to the most capable system, never to none');
  for (const mode of ['recommended', 'ultralight']) {
    for (const band of ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18']) {
      const system = k.shelterSystemForBand(band, mode);
      assert.ok(['tent', 'tarp', 'bivy'].indexOf(system) !== -1
        && k.suggestFor('Shelter', band, 'any', mode, 'overnight').some((s) => s.layer === system),
        mode + ' ' + band + ' picks the ' + system + ' and the CATALOG carries it at that band');
    }
  }
  // One table, one answer: the surfaces must read the seam, not restate it.
  const kitSrc = fs.readFileSync(path.join(__dirname, 'GearKit.mjs'), 'utf8');
  assert.ok(/var shelter = shelterSystemForBand\(tempKey, mode\);/.test(kitSrc),
    'selectStrategyItems takes its shelter system from the shared band × mode seam');
  assert.ok(/return SHELTER_SYSTEMS\[i\];/.test(kitSrc)
    && kitSrc.indexOf('SUGGEST.Shelter') !== -1,
    'every band the table does not state is answered by the catalog itself, so the two cannot drift');
  assert.equal(k.wtNum({ wt: '1.5 kg' }), 1500, 'suggestion weight strings are understood in grams');

  // ── The per-category AXIS PROFILE (§14.4) ──────────────────────
  // "Which axes does this category have?" used to be answered by two hand-kept
  // lists — this file's `isKit` (a rendering shape) and the optimizer's own
  // `_categoryHasActivities` — and neither matched the engine: that gate removed
  // Companion's activity axis (three of its six catalog rows are activity-pinned)
  // while preserving Essentials', where nothing varies (docs §14.1/§14.3 D1).
  // The profile is the ONE answer, derived from `LAYER_SETS` + `SUGGEST`.
  //
  // The numbers below are the doc's §14.2 table, cell by cell — that table is
  // rendered from this function by `scripts/gear-axis-profile.mjs`, so pinning it
  // here is what keeps the printed table and the panel's gate from ever
  // describing different category shapes.
  {
    assert.equal(typeof k.categoryAxisProfile, 'function',
      'categoryAxisProfile is exported (the panel reads it as the activity gate)');
    const PROFILE_TABLE = {
      'Clothing': { isKit: false, baseRoles: 5, tempTiers: 2, anyOf: 0, planVariesByTemp: true, weatherVaries: true, actVaries: true, declaresActivityAxis: true },
      'Sleep': { isKit: false, baseRoles: 2, tempTiers: 2, anyOf: 0, planVariesByTemp: true, weatherVaries: false, actVaries: false, declaresActivityAxis: false },
      'Shelter': { isKit: true, baseRoles: 1, tempTiers: 1, anyOf: 1, planVariesByTemp: true, weatherVaries: false, actVaries: false, declaresActivityAxis: false },
      'Cook & Hydration': { isKit: true, baseRoles: 4, tempTiers: 1, anyOf: 0, planVariesByTemp: true, weatherVaries: false, actVaries: false, declaresActivityAxis: false },
      // Essentials gained an activity axis with trekking poles (2026-12-10): the
      // pole role is a HIKE's, so the catalogue is no longer uniformly `act:
      // ['any']` and the category's suggestions change with the activity.
      'Essentials': { isKit: true, baseRoles: 6, tempTiers: 0, anyOf: 0, planVariesByTemp: false, weatherVaries: false, actVaries: true, declaresActivityAxis: true },
      'Companion': { isKit: false, baseRoles: 2, tempTiers: 0, anyOf: 0, planVariesByTemp: false, weatherVaries: false, actVaries: true, declaresActivityAxis: true },
      // Other has NO base role: miscellaneous gear is optional by definition,
      // and calling it base made every Other row claim "always carried" (user
      // report). It is still a kit category whose row renders.
      'Other': { isKit: true, baseRoles: 0, tempTiers: 0, anyOf: 0, planVariesByTemp: false, weatherVaries: false, actVaries: false, declaresActivityAxis: false },
      // Backpack gained an activity axis with the waterproof pack kit: its
      // liner/cover rows are hiking kit and walking-in-rain kit, so the catalog
      // now pins three of its rows to activities.
      'Backpack': { isKit: true, baseRoles: 1, tempTiers: 0, anyOf: 0, planVariesByTemp: false, weatherVaries: false, actVaries: true, declaresActivityAxis: true },
    };
    for (const cat of Object.keys(PROFILE_TABLE)) {
      const want = PROFILE_TABLE[cat];
      const got = k.categoryAxisProfile(cat);
      assert.ok(got, cat + ': the profile exists (it is derived from LAYER_SETS)');
      for (const field of Object.keys(want)) {
        assert.equal(got[field], want[field],
          cat + '.' + field + ' is ' + JSON.stringify(want[field]) + ' (got ' + JSON.stringify(got[field]) + ')');
      }
      assert.equal(got.catKey, cat, cat + ': the profile names its own category');
      assert.equal(got.tierTriggers.length, got.tempTiers, cat + ': one trigger string per declared tier');
    }
    // The two rows D1 was about, spelled out so the fix cannot be undone by a
    // catalogue edit that is otherwise reasonable: a category that GAINS a
    // pinned row gains an axis. Companion was the live one the old gate removed;
    // Essentials was the dead one it kept, until trekking poles (user request
    // 2026-12-10) gave it the hike-pinned role it now has.
    assert.equal(k.categoryAxisProfile('Companion').actVariedRows, 3,
      'Companion pins 3 of its 6 catalog rows to activities (the live axis the old gate removed)');
    assert.equal(k.categoryAxisProfile('Essentials').actVariedRows, 2,
      'Essentials pins its two pole rows to hiking (the axis trekking poles made live)');
    assert.equal(k.categoryAxisProfile('Backpack').actVariedRows, 4,
      'Backpack pins its waterproof kit rows (liner, cover, ultralight trash bag) to hiking/walking, plus the running belt');
    // The declared and measured halves agree — the same contract `--check`
    // enforces, asserted on the engine side so a divergence fails here too.
    for (const cat of Object.keys(PROFILE_TABLE)) {
      const p = k.categoryAxisProfile(cat);
      assert.equal(p.declaresActivityAxis, p.suggestionsVaryByActivity,
        cat + ': the declared activity axis matches the measured one');
      assert.equal(p.actVaries, p.declaresActivityAxis || p.suggestionsVaryByActivity,
        cat + ': actVaries is the OR of the two halves (the gate the panel reads)');
    }
    // The tier text the doc's table prints comes from here, so the strings are
    // the contract rather than a detail of the renderer.
    assert.equal(k.categoryAxisProfile('Shelter').tierTriggers.join(', '), '≤ 0 °C',
      'Shelter states its tier trigger (the card rendering cannot show it)');
    assert.equal(k.categoryAxisProfile('Shelter').tierAdds.join(', '), 'ground',
      'and names the role it adds');
    assert.equal(k.categoryAxisProfile('Cook & Hydration').tierAdds.join(', '), 'winter-fuel',
      'Cook & Hydration states its winter-fuel tier');
    assert.equal(k.categoryAxisProfile('Sleep').tierTriggers.join(', '), '≤ 4 °C, < 0 °C',
      'Sleep states both of its tiers');
    assert.equal(k.categoryAxisProfile('Companion').baseLayers.join(','), 'dog,dog-sleep',
      'Companion declares both of its base roles (the pet pad is not a tier)');
    // Exactly one weather axis, which is the §14.2 table's own claim.
    const weatherAxes = Object.keys(PROFILE_TABLE).filter((c) => k.categoryAxisProfile(c).weatherVaries);
    assert.equal(weatherAxes.join(','), 'Clothing',
      'Clothing is the only category whose plan moves with weather');
    // A category the ladder does not know is not profiled: the caller gets the
    // honest nothing and keeps its own default, rather than a profile invented
    // from an empty `LAYER_SETS` entry.
    assert.equal(k.categoryAxisProfile('Not A Category'), null,
      'an unknown category has no profile (null, not an empty profile)');
    assert.equal(k.categoryAxisProfile(null), null, 'and neither has a missing key');
    // Memoised: the profile is asked for on every panel rebuild, and the measured
    // half is a sweep — one identity per category is what makes that affordable.
    assert.equal(k.categoryAxisProfile('Clothing'), k.categoryAxisProfile('Clothing'),
      'the same profile object is returned for the same category (cached, measured once)');
  }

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
  // ONE storm-grade entry PER ROLE, counted by the role it answers rather than
  // as a category total. The promotion flags are a pair (`replaceOnSevere` on
  // the ordinary row, `severeOnly` on the storm one) and a category total can
  // no longer state that: bottoms and footwear have their own storm rows now,
  // and counting them in the shell's number would have "passed" a catalog that
  // had lost the shell's promotion entirely. Counting per layer is the contract
  // the shell half is really asserting — exactly one answer to be promoted for
  // each role a critical forecast re-answers.
  const stormGrade = (layer, w) => k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'day', w)
    .filter((s) => s.severeOnly && s.layer === layer).map((s) => s.name);
  assert.equal(stormGrade('shell', { rainPercent: 70 }).length, 1,
    'exactly one storm-grade shell entry exists to be promoted');
  assert.equal(stormGrade('bottom', { rainPercent: 70 }).join(','), 'Storm Pants',
    'exactly one storm-grade bottom exists to be promoted');
  assert.equal(stormGrade('shoes', { rainPercent: 70 }).join(','), 'Storm Boots',
    'exactly one storm-grade footwear entry exists to be promoted');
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

  // ── The same promotion on the BOTTOM and the SHOES ──────────────────────
  // The shell pair above was the only role a critical forecast re-answered, and
  // that was the gap: `rain` forces the shell through the ladder (advisory rain
  // already does), so a wet trip changed its JACKET and kept the mild-band
  // trousers and trail shoes it would have worn on a dry one. These pins hold
  // the two new pairs to the same contract as the shell's — promoted at
  // critical severity, inert everywhere else — and to the two constraints the
  // wider layer set adds:
  //
  //   · WIND. `replaceOnSevere` retires the ordinary row on ANY critical
  //     severity, so a storm row scoped to `['rain']` alone would empty a
  //     REQUIRED role (`bottom` and `shoes` are base roles of every band) in a
  //     dry gale. The rows carry both tokens for that reason, and the wind
  //     case is pinned, not assumed.
  //   · EVERY BAND. The rows are `temp: ['any']` because `severeOnly` already
  //     scopes them: at 30 °C in a downpour the ordinary row is retired exactly
  //     as it is at 5 °C, so a band-limited storm row would leave the hot bands
  //     with nothing. The hot-band case is therefore pinned too, not just the
  //     mild one the catalog's own comments talk about.
  //   · CYCLING KEEPS ITS OWN ANSWER. Its rows carry no `replaceOnSevere`, so a
  //     wet or windy ride is answered by the same garments as a clear one
  //     rather than by a storm row that fits no pedal.
  const layerAnswers = (w, t, act, mode, layer) => fx.suggestFor('Clothing', t, act, mode, 'day', w)
    .filter((s) => s.layer === layer).map((s) => s.name).join(',');
  const criticalWx = { rainPercent: THRESHOLDS.rain.criticalMinPercent };
  const criticalWind = { windKmh: THRESHOLDS.wind.criticalMinKmh };
  const ordinaryBands = { lt0: 'Insulated Pants', range8_12: 'Softshell Pants',
    range15_18: 'Trail Pants / Shorts', gt18: 'Trail Pants / Shorts' };
  for (const band of Object.keys(ordinaryBands)) {
    // Advisory rain (the ladder's own trigger) must NOT promote: the catalog's
    // ordinary answer stays exactly as it is on a dry day.
    assert.equal(layerAnswers({ rainPercent: THRESHOLDS.rain.advisoryMinPercent }, band, 'hiking', 'recommended', 'bottom'),
      ordinaryBands[band], `${band}: advisory rain keeps the ordinary bottom`);
    // Critical rain promotes it, at EVERY band — including the hot ones, where
    // the ordinary answer is shorts and nothing else is left to answer with.
    assert.equal(layerAnswers(criticalRain, band, 'hiking', 'recommended', 'bottom'), 'Storm Pants',
      `${band}: critical rain promotes the bottom to the storm row`);
    assert.equal(layerAnswers(criticalRain, band, 'hiking', 'recommended', 'shoes'), 'Storm Boots',
      `${band}: critical rain promotes the footwear to the storm row`);
    // …and critical WIND does the same, which is the half that keeps the role
    // from going empty in a dry gale.
    assert.equal(layerAnswers(criticalWind, band, 'hiking', 'recommended', 'bottom'), 'Storm Pants',
      `${band}: critical wind promotes the bottom too (else a required role has no answer)`);
    assert.equal(layerAnswers(criticalWind, band, 'hiking', 'recommended', 'shoes'), 'Storm Boots',
      `${band}: critical wind promotes the footwear too`);
    // The boundary is the fixture's own number, inclusive, on both rails — the
    // same two assertions the shell half makes, on the layer that now shares it.
    for (const [label, oneUnder] of [
      ['rain', { rainPercent: THRESHOLDS.rain.criticalMinPercent - 1 }],
      ['wind', { windKmh: THRESHOLDS.wind.criticalMinKmh - 1 }],
    ]) {
      assert.equal(layerAnswers(oneUnder, band, 'hiking', 'recommended', 'bottom'), ordinaryBands[band],
        `${band}: one point under the critical ${label} threshold stays ordinary`);
    }
  }
  // Neither row is ever offered outside a critical forecast — the same
  // negative direction the shell pins, because a storm pant on a clear 30 °C
  // day is worse than the gap it was added for.
  for (const w of ['clear', 'rain', 'wind', 'snow', { rainPercent: 0 }, { windKmh: 0 }, { uvi: 8 }]) {
    const label = typeof w === 'object' ? JSON.stringify(w) : w;
    for (const band of ['lt0', 'range8_12', 'gt18']) {
      assert.equal(layerAnswers(w, band, 'hiking', 'recommended', 'bottom').indexOf('Storm Pants'), -1,
        `Storm Pants is never offered in ${label} at ${band} — only a critical forecast earns it`);
      assert.equal(layerAnswers(w, band, 'hiking', 'recommended', 'shoes').indexOf('Storm Boots'), -1,
        `Storm Boots is never offered in ${label} at ${band} — only a critical forecast earns it`);
    }
  }
  // Ultralight answers the same condition with its own lighter row, and that
  // row is MODE-SCOPED rather than a second chip beside the heavy one. The
  // heavy row is left un-gated on purpose: a `strategies` list is an equality
  // filter on the mode string, so gating the only answer a REQUIRED role has
  // would empty the column for a caller that passes no mode at all.
  assert.equal(layerAnswers(criticalRain, 'range8_12', 'hiking', 'recommended', 'bottom'), 'Storm Pants',
    'Recommended gets the heavy storm bottom and no UL chip');
  assert.equal(layerAnswers(criticalRain, 'range8_12', 'hiking', 'ultralight', 'bottom'), 'Storm Pants,UL Storm Pants',
    'Ultralight is offered its own lighter storm bottom as well');
  assert.equal(layerAnswers(criticalRain, 'range8_12', 'hiking', 'ultralight', 'shoes'), 'Storm Boots,UL Storm Boots',
    'Ultralight is offered its own lighter storm footwear as well');
  const stormRow = (name) => k.SUGGEST.Clothing.filter((r) => r.name === name)[0];
  assert.ok(stormRow('UL Storm Pants') && stormRow('UL Storm Boots') && stormRow('Storm Pants') && stormRow('Storm Boots'),
    'the four storm rows are in the catalog (precondition for the weight pins below)');
  assert.ok(k.wtNum(stormRow('UL Storm Pants')) < k.wtNum(stormRow('Storm Pants'))
    && k.wtNum(stormRow('UL Storm Boots')) < k.wtNum(stormRow('Storm Boots')),
    'each UL storm row is lighter than the heavy one — Ultralight\'s pick policy takes the lightest, so a rename with the same weight would make the extra row a second chip and nothing else');
  // No mode argument at all is a real call shape (a surface with no mode input),
  // and it must still find an answer for a required role at critical severity.
  assert.equal(fx.suggestFor('Clothing', 'range8_12', 'hiking', undefined, 'day', criticalRain)
    .filter((s) => s.layer === 'bottom').map((s) => s.name).join(','), 'Storm Pants',
    'a mode-less caller still finds a required bottom at critical severity');
  // The asymmetry, pinned in the direction that matters: a cyclist is answered
  // by the same rows in every condition, and the storm rows never reach them.
  for (const band of ['lt0', 'range8_12', 'gt18']) {
    const dryBottom = layerAnswers('clear', band, 'cycling', 'recommended', 'bottom');
    assert.equal(layerAnswers(criticalRain, band, 'cycling', 'recommended', 'bottom'), dryBottom,
      `${band}: a cyclist keeps the same bottom in critical rain (its rows are deliberately unmarked)`);
    assert.equal(layerAnswers(criticalRain, band, 'cycling', 'recommended', 'shoes'),
      layerAnswers('clear', band, 'cycling', 'recommended', 'shoes'),
      `${band}: a cyclist keeps the same shoes in critical rain`);
    assert.equal(layerAnswers(criticalRain, band, 'cycling', 'recommended', 'bottom').indexOf('Storm Pants'), -1,
      `${band}: the storm rows are scoped to the foot sports whose ordinary rows were retired`);
  }
  // Both rows answer a layer the LADDER requires at every band, so a promotion
  // that ever left a role unanswered is a defect in the pair rather than a
  // taste — the property `activityCoverageHoles` sweeps for.
  for (const band of ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18']) {
    const req = fx.requiredLayersForBand('Clothing', band, criticalRain).req;
    assert.ok(req.indexOf('bottom') !== -1 && req.indexOf('shoes') !== -1,
      `${band}: bottom and shoes are required layers, so a storm row that failed to answer would empty a column`);
  }
  // The names deliberately avoid the keyword sets the fixture's `missingAllOf`
  // triggers match against: those are matched against the NAMES in the pack, so
  // a row called 'Rain Pants' would satisfy the rain-gear rule and silently
  // retire the `rain.critical.shell` advice that exists to add the storm shell.
  const nameKeywords = [].concat(ENGINE_FIXTURE.weatherTriggers.keywords.rainy,
    ENGINE_FIXTURE.weatherTriggers.keywords.windy);
  for (const name of ['Storm Pants', 'UL Storm Pants', 'Storm Boots', 'UL Storm Boots']) {
    for (const kw of nameKeywords) {
      assert.equal(name.toLowerCase().indexOf(kw) === -1, true,
        `${name} does not carry the keyword "${kw}" — a storm row must not satisfy a missing-gear trigger by its name`);
    }
  }

  // The advisory-only five, proven inert: a forecast that carries every one of
  // them at its most extreme value answers exactly like a clear day, at every
  // band and for every category.
  //
  // `uv.sunscreenMinUvi` USED to be in this group and is deliberately not any
  // more — it is a ladder feed now (see the eye-protection group below). The
  // forecast here therefore carries no UV index at all: the point of this group
  // is the thresholds that must change NOTHING, and a reading that is declared
  // to act cannot be part of the proof that nothing acts.
  const extremeForecast = {
    condition: 'clear', rainPercent: 0, windKmh: 0,
    feelsLikeC: THRESHOLDS.thermal.criticalLowFeelC - 20,
    tempC: THRESHOLDS.thermal.hotTempC + 15,
    month: 7,
  };
  for (const p of ['thermal.hotTempC', 'thermal.advisoryLowFeelC', 'thermal.criticalLowFeelC',
    'insects.bugs.tempMinC', 'insects.ticks.tempMinC']) {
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
  // …and heat adds NOTHING, which is the half that makes the declaration
  // meaningful: the sun-protection ROLE the fixture's UV threshold feeds is
  // driven by a stated UV index, never by the temperature (see the eye-protection
  // group below). Without this, "thermal.hotTempC is advisory" would be a claim
  // the engine no longer honours.
  assert.equal(k.requiredLayersForBand('Essentials', 'gt18', 'clear').req.indexOf('eyewear'), -1,
    'heat alone adds no eye-protection role — only a stated UV index does');
  const hotCatalog = k.suggestFor('Clothing', 'gt18', 'hiking').map((s) => s.name);
  assert.ok(hotCatalog.indexOf('Sun Hoody') !== -1 && hotCatalog.indexOf('Sun Hat / Cap') !== -1,
    'the >18 °C catalog already answers heat with a sun hoody and a sun hat');

  // ── The UV threshold: the sun-gated CATALOG half ────────────────────────
  // The engine used to turn a stated UV index into an `eyewear` REQUIREMENT.
  // Eyewear is not an Essentials role — sunglasses, goggles and eye protection
  // are Clothing > Head, where the user files them, and that accessory is
  // required on every trip anyway — so the role is retired. The reading now
  // feeds the catalog only: a UVI-6+ trip is offered the sun-gated `Sunglasses`
  // row on the Head column and no requirement set moves.
  assert.equal(DISPOSITIONS['uv.sunscreenMinUvi'].feeds, 'catalog',
    'uv.sunscreenMinUvi is declared as a catalog feed');
  const UV = THRESHOLDS.uv.sunscreenMinUvi;
  const reqOf = (cat, band, forecast) => fx.requiredLayersForBand(cat, band, forecast).req;
  const uvForecast = { condition: 'clear', rainPercent: 0, windKmh: 0, uvi: UV };
  // No band, in any category, gains a layer from UV — the claim the retirement
  // makes, checked on the whole ladder rather than on one category.
  for (const cat of Object.keys(ENGINE_FIXTURE.coverageModel)) {
    for (const band of k.TEMPS.map((b) => b.key)) {
      assert.equal(
        JSON.stringify(reqOf(cat, band, uvForecast)),
        JSON.stringify(reqOf(cat, band, 'clear')),
        `${cat} ${band}: a UV index adds no required layer (eyewear is Clothing > Head)`);
    }
  }
  assert.equal(k.strategyPlan('recommended', { tempLow: 6, tempHigh: 12, activity: 'hiking', uvi: UV })
    .categories.Essentials.required.req.indexOf('eyewear'), -1,
  'a UVI-index trip plans no eye-protection role — the reading adds advice, not a layer');
  // The catalog half. The row is band-independent, so without the gate it would
  // be offered on every trip; it must appear exactly when the reading does.
  // Sunglasses are filed under Clothing > Head (layer 'acc'), so the catalog
  // check looks at Clothing, not Essentials.
  const sunRows = (band, forecast) => fx.suggestFor('Clothing', band, 'hiking', 'recommended', 'day', forecast)
    .filter((s) => s.layer === 'acc' && s.name.toLowerCase().indexOf('sunglass') !== -1).map((s) => s.name);
  assert.ok(sunRows('range5_8', uvForecast).length === 1,
    `a UVI ${UV} forecast offers exactly one sunglasses row (got ${sunRows('range5_8', uvForecast).join(', ') || 'none'})`);
  assert.equal(sunRows('range5_8', 'clear').length, 0,
    'a token-only forecast (no UV reading anywhere) offers no sunglasses row');
  assert.equal(sunRows('range5_8', { condition: 'clear', rainPercent: 0, windKmh: 0, uvi: UV - 1 }).length, 0,
    'a sub-threshold UV index offers no sunglasses row');
  // ONE sunglasses row in the whole catalog. The retired Essentials role used
  // to ship a second `Sunglasses (Eye Protection)` row, so a high-UV trip drew
  // the same physical item twice in adjacent columns (user report: "this is a
  // duplicate, we have already this"). The item is Clothing > Head and it is
  // offered once; no row may claim the retired `eyewear` role either.
  const allSunglassRows = [];
  const eyewearRows = [];
  for (const cat of Object.keys(ENGINE_FIXTURE.coverageModel)) {
    for (const row of fx.suggestFor(cat, 'range5_8', 'hiking', 'recommended', 'day', uvForecast)) {
      if (/sunglass/i.test(row.name)) allSunglassRows.push(cat + ': ' + row.name);
      if (row.layer === 'eyewear') eyewearRows.push(cat + ': ' + row.name);
    }
  }
  assert.equal(allSunglassRows.length, 1,
    `exactly one sunglasses row in the catalog (got ${allSunglassRows.join(', ') || 'none'})`);
  assert.equal(eyewearRows.length, 0,
    `no catalog row claims the retired eyewear role (got ${eyewearRows.join(', ') || 'none'})`);
  // ONE sunglasses row in the WHOLE catalog, not one per category. The engine
  // used to publish a second one (`Sunglasses (Eye Protection)`, Essentials)
  // beside the Clothing accessory, and the optimizer drew both as two chips
  // for one physical item (user report: "this is a duplicate"). The row is
  // retired with the eyewear role; this pins the catalog so it cannot come back
  // in any bucket, not just the one that held it.
  const allSunRows = Object.keys(ENGINE_FIXTURE.coverageModel).reduce((acc, cat) =>
    acc.concat(fx.suggestFor(cat, 'range5_8', 'hiking', 'recommended', 'day', uvForecast)
      .filter((s) => /sunglass/i.test(String(s.name || '')))), []);
  assert.equal(allSunRows.length, 1,
    `the catalog carries exactly ONE sunglasses row, got ${allSunRows.map((s) => s.name).join(', ') || 'none'}`);
  assert.equal(allSunRows[0].layer, 'acc',
    'and it is the Clothing accessory row — no second eye-protection role');
  // Sunscreen stays what it was: unconditional. Sunglasses and eye protection
  // are the ACCESSORY role, so neither can stand in for the sunscreen one.
  assert.ok(k.requiredLayersForBand('Essentials', 'range5_8', 'clear').req.indexOf('sun') !== -1,
    'the sunscreen role is still an unconditional Essentials base role');
  assert.equal(k.layerFor({ name: 'Sunscreen', category: 'Essentials' }, 'Essentials'), 'sun',
    'an owned sunscreen classifies as the SUNSCREEN role');
  assert.equal(k.layerFor({ name: 'Sunglasses', category: 'Essentials' }, 'Essentials'), 'acc',
    'an owned pair of sunglasses classifies as the ACCESSORY role');
  assert.equal(k.layerFor({ name: 'Goggles', category: 'Essentials' }, 'Essentials'), 'acc',
    'and so does owned eye protection — eyewear is a clothing accessory, not an Essentials role');

  // Structural half of the same contract: the source that names a threshold
  // is the threshold that is wired into the engine.
  const kitSource = fs.readFileSync(path.join(__dirname, 'GearKit.mjs'), 'utf8');
  for (const p of ['rain.advisoryMinPercent', 'rain.criticalMinPercent', 'wind.advisoryMinKmh', 'wind.criticalMinKmh',
    'uv.sunscreenMinUvi']) {
    assert.ok(kitSource.indexOf("'" + p + "'") !== -1, `GearKit reads the wired threshold ${p}`);
  }
  for (const p of ['thermal.hotTempC', 'thermal.advisoryLowFeelC', 'thermal.criticalLowFeelC',
    'insects.bugs.tempMinC', 'insects.ticks.tempMinC']) {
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
  // Asserted on the REASON, not on the absence of the layer, because the ladder
  // attributes every required layer to the trigger that required it — and a
  // 20 °C plan now legitimately contains `shell` for a DIFFERENT reason (the hot
  // bands' just-in-case windbreaker, reason 'optional'). "The cold-rain rule did
  // not fire" is the fact this group is about; "the plan has no shell" was only
  // ever a proxy for it, and the proxy broke the moment a second rule owned a
  // layer.
  for (const [rain, low] of [[0, 3], [10, 3], [15, 9], [15, 20], [11, 12]]) {
    const plan = coldRain(rain, low);
    assert.notEqual(plan.required.reasons.shell, 'weather',
      `${rain}% rain at a ${low} °C low does NOT trigger the cold-rain shell (the rule is bounded on both axes)`);
  }
  const warmRainShell = coldRain(15, 20).required;
  assert.equal(warmRainShell.req.indexOf('shell') !== -1, true
    && warmRainShell.reasons.shell === 'optional' && warmRainShell.tiers.shell === k.TIER.OPTIONAL,
    'a 20 °C rain carries the hot-band just-in-case windbreaker instead, and says which rule asked for it');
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
  assert.equal(k.bandForTemp(1), 'range2_5', 'a real 1 °C resolves to the 1–4 band');
  // …and the plan treats an empty field exactly like a missing one, so a
  // touched-and-cleared temperature box is the same question as an untouched
  // one (and still defers to a real high when only the low is blank).
  assert.equal(k.strategyPlan('recommended', {}).bandKey, k.strategyPlan('recommended', { tempLow: '' }).bandKey,
    'an empty low resolves the same band as no low at all');
  assert.equal(k.strategyPlan('recommended', { tempLow: '  ' }).bandKey, k.strategyPlan('recommended', {}).bandKey,
    'a whitespace low is a missing low, not a cold one');
  assert.equal(k.strategyPlan('recommended', { tempLow: '', tempHigh: 1 }).bandKey, 'range2_5',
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
  // The DAY shape's own list, which carries the headlamp trim beside the
  // Sleep/Shelter exclusions, the kitchen roles and the pet's bed.
  assert.deepEqual(Object.keys(ENGINE_FIXTURE.strategyShapePolicy.day).sort(),
    ['Companion', 'Cook & Hydration', 'Essentials', 'Shelter', 'Sleep'],
    'the day shape declares the categories it acts on (two exclusions + three trims)');
  // The pet's sleep pad is the newest trim, and it is a SHAPE rule rather than a
  // Companion one: a pet comes along on a day hike, but nothing sleeps out
  // (user report: "we recommend sleep pad for a pet companion even if the trip
  // is not overnight"). Companion is not an `exclude`d category — the harness,
  // the leash and the bowl are day-trip gear — so the night role has to be
  // trimmed out of it instead.
  const petColdDay = k.requiredLayersForMode('Companion', 'range0_2', 'clear', 'recommended', 'day').req;
  const petColdNight = k.requiredLayersForMode('Companion', 'range0_2', 'clear', 'recommended', 'overnight').req;
  assert.equal(petColdDay.indexOf('dog-sleep'), -1,
    'a cold DAY trip asks a pet companion for no sleep pad (got ' + petColdDay.join(',') + ')');
  assert.notEqual(petColdNight.indexOf('dog-sleep'), -1,
    '…while a cold NIGHT out still does (got ' + petColdNight.join(',') + ')');
  assert.notEqual(petColdDay.indexOf('dog'), -1,
    'and the rest of the Companion kit is untouched — the pet still brings its own gear');
  // The pad is a NIGHT role at EVERY band, not only a freezing one. The report
  // that started this ("never recommends a sleep pad for the dog if overnight")
  // was a MILD night, where the old band tier `{ at: 1, add: ['dog-sleep'] }`
  // silently dropped it: a warm overnight asked for the harness and the bowl
  // and no bed. A base role plus the day trim is what makes the shape — not the
  // temperature — the thing that decides whether a pet sleeps out.
  for (const band of ['range8_12', 'gt18']) {
    const petNight = k.requiredLayersForMode('Companion', band, 'clear', 'recommended', 'overnight').req;
    assert.ok(petNight.indexOf('dog-sleep') !== -1,
      `a ${band} NIGHT out asks a pet companion for its sleep pad (got ${petNight.join(',')})`);
    const petDay = k.requiredLayersForMode('Companion', band, 'clear', 'recommended', 'day').req;
    assert.equal(petDay.indexOf('dog-sleep'), -1,
      `…and a ${band} day trip still does not`);
    // Ultralight is not exempt: the base role is not a mode trade (a night out
    // is still a night out, exactly like the headlamp).
    assert.ok(k.requiredLayersForMode('Companion', band, 'clear', 'ultralight', 'overnight').req.indexOf('dog-sleep') !== -1,
      `Ultralight ${band} night out still packs the pet sleep pad`);
  }
  for (const [cat, spec] of Object.entries(overnightAdds)) {
    // The invariant that made this worth declaring: for every band, the
    // overnight requirement is the DAY requirement plus the declared roles —
    // never fewer, never a different role, and never in Ultralight.
    for (const band of k.TEMPS.map((b) => b.key)) {
      const day = k.requiredLayersForMode(cat, band, 'clear', 'recommended', 'day').req;
      const night = k.requiredLayersForMode(cat, band, 'clear', 'recommended', 'overnight').req;
      // Compared as SETS, which is the invariant this group states ("never fewer,
      // never a different role"). It used to compare the arrays verbatim, which
      // also pinned the ORDER in which independent rules happened to push layers —
      // and the hot bands' just-in-case windbreaker made that order depend on
      // which rule ran first. Nothing consumes `req`'s order (the panel renders
      // its own column list), so pinning it was a contract nobody had asked for.
      const expected = day.slice();
      for (const layer of spec.addLayers) if (expected.indexOf(layer) === -1) expected.push(layer);
      assert.equal(JSON.stringify(night.slice().sort()), JSON.stringify(expected.slice().sort()),
        `${cat} ${band}: overnight is day plus ${spec.addLayers.join('+')}`);
      for (const layer of spec.addLayers) {
        if (day.indexOf(layer) !== -1) continue;
        assert.notEqual(night.indexOf(layer), -1, `${cat} ${band}: an overnight carries ${layer}`);
      }
      const ultraNight = k.requiredLayersForMode(cat, band, 'clear', 'ultralight', 'overnight').req;
      const ultraDay = k.requiredLayersForMode(cat, band, 'clear', 'ultralight', 'day').req;
      // ONE declared exception: the mode's own `keepShapeLayers`. Ultralight
      // declines the night's comfort gear (it sleeps in what it wore) but keeps
      // the GROUND, because its 15–18 °C system is the tarp and a tarp has no
      // floor. The exception is read off the fixture, so the test and the mode
      // cannot disagree about which adds survive.
      const keptShape = ((ENGINE_FIXTURE.strategyCategoryPolicy.ultralight || {})[cat] || {}).keepShapeLayers || [];
      const ultraExpected = ultraDay.slice();
      for (const layer of keptShape) if (ultraExpected.indexOf(layer) === -1) ultraExpected.push(layer);
      assert.equal(JSON.stringify(ultraNight.slice().sort()), JSON.stringify(ultraExpected.slice().sort()),
        `${cat} ${band}: Ultralight makes its own trades, so the shape adds nothing`
          + (keptShape.length ? ` except ${keptShape.join('+')}` : ''));
      for (const layer of keptShape) {
        assert.notEqual(ultraNight.indexOf(layer), -1,
          `${cat} ${band}: the shape add Ultralight keeps (${layer}) is in the night plan`);
      }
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

  // …and ULTRALIGHT keeps the ground while declining the night's comfort
  // layers. It sleeps in what it wore, but it still sleeps ON the ground — and
  // its 15–18 °C system is the TARP, which has no floor at all. The shape add
  // used to be skipped for the whole mode, so an Ultralight tarp trip required
  // `stakes` and no floor (measured: Recommended `stakes,ground` from 2–5 °C up).
  assert.equal(k.requiredLayersForMode('Shelter', 'gt18', 'clear', 'ultralight', 'overnight').req.join(','), 'stakes,ground',
    'an Ultralight night out still requires the ground role — the tarp has no floor');
  assert.equal(k.requiredLayersForMode('Clothing', 'gt18', 'clear', 'ultralight', 'overnight').req.indexOf('static'), -1,
    'but Ultralight still declines the comfort layer the shape adds — the exception is the ground, not the mode');
  assert.equal(k.requiredLayersForMode('Shelter', 'gt18', 'clear', 'ultralight', 'day').req.indexOf('ground'), -1,
    'and a day trip never gets it in either mode');

  // ── 'multi' INHERITS the overnight's gear, and differs only in LENGTH ────
  // The invariant: a multi-day trek is not a smaller or a bigger night out, it
  // is the SAME equipment for longer. So every GEAR question — the ladder, the
  // category gate, the catalog shape filter — must answer for 'multi' exactly
  // as it answers for 'overnight', at every band, in both modes, and for every
  // catalog row that declares a shape.
  //
  // This is the group that makes the simulator's Multi-Day filter a real one.
  // It used to fold 'multi' into 'overnight' at normalization, so the picker's
  // "extra food & fuel" style produced byte-identical weights.
  assert.deepEqual(ENGINE_FIXTURE.strategyShapePolicy.multi, { $inherits: 'overnight' },
    "the multi-day shape declares its gear by INHERITING the overnight, not by copying its rows");
  for (const cat of ['Clothing', 'Sleep', 'Shelter', 'Cook & Hydration', 'Companion', 'Essentials']) {
    for (const band of k.TEMPS.map((b) => b.key)) {
      for (const mode of ['recommended', 'ultralight']) {
        const night = k.requiredLayersForMode(cat, band, 'clear', mode, 'overnight');
        const multi = k.requiredLayersForMode(cat, band, 'clear', mode, 'multi');
        assert.equal(JSON.stringify(multi), JSON.stringify(night),
          `${cat} ${band} ${mode}: a multi-day trek requires exactly what a night out requires`);
      }
    }
  }
  assert.equal(k.categoryInShape('Sleep', 'multi'), k.categoryInShape('Sleep', 'overnight'),
    "a multi-day trek's category gate is the overnight's, not a second answer");
  assert.equal(k.categoryInShape('Sleep', 'multi'), true,
    'a multi-day trek still plans Sleep and Shelter (precondition)');
  // The catalog filter resolves the same way, or a long trip would silently
  // lose every entry declared `shapes: ['overnight']` — the carry layer and the
  // static layer, both of which a multi-day trek plainly still needs.
  const overnightOnlySuggestion = k.SUGGEST.Clothing.find((s) => Array.isArray(s.shapes) && s.shapes.indexOf('overnight') !== -1)
    || k.SUGGEST['Cook & Hydration'].find((s) => Array.isArray(s.shapes) && s.shapes.indexOf('overnight') !== -1);
  assert.ok(overnightOnlySuggestion, 'precondition: the catalog declares at least one overnight-only entry');
  assert.equal(k.suggestMatchesShape(overnightOnlySuggestion, 'multi'), true,
    "a catalog entry declared shapes:['overnight'] still matches a multi-day trek (it inherits that shape)");
  assert.equal(k.suggestMatchesShape(overnightOnlySuggestion, 'day'), false,
    'and it still does not match a day trip (precondition)');
  // …and the ONE axis that separates them is the length floor.
  const multiLoad = k.consumableLoad({ shape: 'multi', tempC: 10 });
  const nightLoad = k.consumableLoad({ shape: 'overnight', tempC: 10 });
  assert.equal(multiLoad.days, 3, 'a multi-day trek carries three days of food and water');
  assert.equal(nightLoad.days, 2, 'a night out carries two (precondition)');
  assert.ok(multiLoad.totalG > nightLoad.totalG,
    `so a multi-day trip weighs more to carry than a night out (${multiLoad.totalG}g > ${nightLoad.totalG}g)`);
  assert.equal(k.strategyPlan('recommended', { shape: 'multi', tempKey: 'range0_2', activity: 'hiking', weather: 'clear' }).shapeKey,
    'multi', 'and a plan built for it REPORTS the multi shape rather than relabelling itself overnight');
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
  // THE PLANNED SET, pinned to the taxonomy from both directions. It used to be
  // a third hand-written list inside `strategyPlan`, and that list was the one
  // that went stale: it had no `Backpack`, so a category the engine published
  // was a category no plan could name — and a plan that cannot name it is a
  // recommendation no surface has a reason to render (measured: the pack was
  // recommended by `suggestFor` and painted by nothing, in every mode/shape).
  // `strategyPlan` now walks `Object.keys(LAYER_SETS)`, so these two pins make
  // "the ladder, the plan and the taxonomy" one set that cannot drift.
  {
    const txSource = fs.readFileSync(path.join(__dirname, 'GearTaxonomy.mjs'), 'utf8')
      .replace(/^\s*export\s+[^;]+;\s*$/gm, '');
    const txWindow = { window: null, console };
    txWindow.window = txWindow;
    const txSandbox = { window: txWindow, console };
    vm.createContext(txSandbox);
    vm.runInContext(txSource, txSandbox, { filename: 'GearTaxonomy.mjs' });
    const order = txWindow.GearTaxonomy.ORDER.slice();
    // The claim is about the SET, not the object's key order: `LAYER_SETS` and
    // the documented model are read by key, and the taxonomy's display order is
    // A–Z (2026-11-25) while these literals stay in the historical writing
    // order. Comparing sorted copies keeps the drift guard and stops a display
    // sort from forcing two edits in two unrelated files.
    const sorted = (arr) => arr.slice().sort();
    assert.equal(JSON.stringify(sorted(Object.keys(k.LAYER_SETS))), JSON.stringify(sorted(order)),
      'the ladder plans exactly the taxonomy ORDER set (Backpack included) — no third list');
    assert.equal(JSON.stringify(sorted(Object.keys(ENGINE_FIXTURE.coverageModel))), JSON.stringify(sorted(order)),
      'and the documented coverage model covers exactly that set');
    assert.equal(order[0], 'Backpack',
      'the pack LEADS the order — the pack is the primary carry, so its group, tab and rail entry come first');
  }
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
  // ── Trekking poles are a HIKE's role (user request 2026-12-10) ──────────
  {
    const hike = k.requiredLayersForMode('Essentials', 'range2_5', '', 'recommended', 'overnight', 'hiking');
    const walk = k.requiredLayersForMode('Essentials', 'range2_5', '', 'recommended', 'overnight', 'walk');
    const run = k.requiredLayersForMode('Essentials', 'range2_5', '', 'recommended', 'overnight', 'running');
    assert.ok(hike.req.indexOf('poles') !== -1,
      'a hike asks for poles (got ' + JSON.stringify(hike.req) + ')');
    assert.ok(walk.req.indexOf('poles') === -1 && run.req.indexOf('poles') === -1,
      'a walk or a run does not');
    assert.equal(hike.tiers.poles, k.TIER.RECOMMENDED,
      'and they are a recommendation, not a footnote');
    const ul = k.requiredLayersForMode('Essentials', 'range2_5', '', 'ultralight', 'overnight', 'hiking');
    assert.ok(ul.req.indexOf('poles') === -1 && ul.optional.indexOf('poles') !== -1,
      'Ultralight OFFERS poles without counting them (got ' + JSON.stringify(ul) + ')');
    // The phone is the role a demotion once stranded: never again.
    assert.ok(hike.req.indexOf('phone') !== -1 && ul.req.indexOf('phone') !== -1,
      'the phone stays REQUIRED in every mode');
    const sugg = k.suggestFor('Essentials', 'range2_5', 'hiking', 'recommended', 'overnight', '');
    assert.ok(sugg.some((s) => s.layer === 'poles'),
      'and the catalog answers the role with a row (got '
        + JSON.stringify(sugg.map((s) => s.layer)) + ')');
    const suggUl = k.suggestFor('Essentials', 'range2_5', 'hiking', 'ultralight', 'overnight', '');
    assert.ok(suggUl.some((s) => s.layer === 'poles' && /UL /.test(String(s.name))),
      'Ultralight is offered the lighter poles');
    const walkSugg = k.suggestFor('Essentials', 'range2_5', 'walk', 'recommended', 'overnight', '');
    assert.ok(!walkSugg.some((s) => s.layer === 'poles'),
      'and a walk is not offered any');
  }
  const fixtureSource = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'gear-optimizer-engine.json5'), 'utf8');
  // The fixture states the advisory/required boundary in PROSE as well as in
  // `triggerDispositions`, and this reads both halves of it. UV left the prose
  // sentence when its threshold became a ladder feed (the Essentials eyewear
  // role), so the prose half now covers the advisory-only family that remains
  // and the UV entry's own declaration is read where it moved to.
  assert.ok(fixtureSource.includes('Insect advisories do not silently become required layers'),
    'fixture clearly separates the advisory-only insect triggers from required strategy layers');
  assert.ok(/uv\.sunscreenMinUvi":\s*\{[^}]{0,600}?feeds:\s*"catalog"/.test(fixtureSource),
    'fixture declares the UV threshold itself as a CATALOG feed — the sunglasses row is a stated decision, and eyewear adds no required layer');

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

  // `shapeKnown` defaults to true here: these cases all describe a trip that
  // exists. The strip's own caller passes the real signal, and a case below
  // pins the default-off behaviour.
  const keys = (r, o) => k.triggerBadges(r, Object.assign({ hasWeather: true, shapeKnown: true }, o || {})).map((b) => b.key);
  assert.ok(keys({ tempLow: 29, tempHigh: 29, wind: 0, rain: 0 }).indexOf('gear.trigger.hot') === -1
    && keys({ tempLow: 29, tempHigh: 29, wind: 0, rain: 0 }).indexOf('gear.trigger.maxTemp') !== -1,
    '29°C is below the engine heat threshold — WARMEST, not Hot');
  assert.ok(keys({ tempLow: 30, tempHigh: 30, wind: 0, rain: 0 }).indexOf('gear.trigger.hot') !== -1,
    '30°C (the engine heat threshold) triggers the Hot badge');
  assert.ok(keys({ tempLow: 5, tempHigh: 5, wind: 14, rain: 0 }).indexOf('gear.trigger.windy') === -1, '14 km/h is below the advisory wind');
  assert.ok(keys({ tempLow: 5, tempHigh: 5, wind: 15, rain: 0 }).indexOf('gear.trigger.windy') !== -1, '15 km/h (the advisory wind) triggers Windy');
  assert.ok(keys({ tempLow: 5, tempHigh: 5, wind: 0, rain: 19 }).indexOf('gear.trigger.rainy') === -1, '19% is below the advisory rain');
  assert.ok(keys({ tempLow: 5, tempHigh: 5, wind: 0, rain: 20 }).indexOf('gear.trigger.rainy') !== -1, '20% (the advisory rain) triggers Rainy');

  // ── Sun is a CONDITION, not a temperature proxy ─────────────────────────
  // Reported: a cloudy, rainy 23 °C trip wore "… UV · Sun protection" beside the
  // Rainy pill describing the same day. The badge fired on `tHigh >= 20` alone,
  // consulting no cloud, no rain and no UVI — a claim about a reading the app never
  // took, while the engine's own sunscreen rule is a UV INDEX.
  assert.equal(th.sunUvi, fixtureTh.uv.sunscreenMinUvi,
    'the UV badge reads weatherTriggers.thresholds.uv.sunscreenMinUvi (not a second number)');
  const WET = { tempLow: 12, tempHigh: 23, wind: 14, rain: 100, uvi: 1 };
  assert.ok(keys(WET).indexOf('gear.trigger.uv') === -1,
    'THE REPORT: a 23°C downpour with UVI 1 states no sun protection');
  assert.ok(keys(WET).indexOf('gear.trigger.rainy') !== -1,
    '...and still states Rainy, because the pills are a SET');
  // The fallback is only for a payload that states NO uvi at all — widening is
  // never narrowing, so a forecast without the reading keeps the old behaviour
  // rather than silently losing the sun hat it has always shown.
  assert.ok(keys({ tempLow: 12, tempHigh: 23, wind: 0, rain: 0 }).indexOf('gear.trigger.uv') !== -1,
    'no UVI in the payload at all falls back to the 20°C temperature rule');
  assert.ok(keys({ tempLow: 12, tempHigh: 19, wind: 0, rain: 0, uvi: 2 }).indexOf('gear.trigger.uv') === -1,
    'a stated low UVI suppresses it on a mild day too (the reading wins)');
  assert.ok(keys({ tempLow: 12, tempHigh: 19, wind: 0, rain: 0, uvi: 8 }).indexOf('gear.trigger.uv') !== -1,
    '...and a stated high UVI states it below 20°C as well');
  // Coexistence is the point: a sunny morning and a rainy afternoon is BOTH.
  const bothKeys = keys({ tempLow: 12, tempHigh: 23, wind: 16, rain: 80, uvi: 9 });
  assert.ok(bothKeys.indexOf('gear.trigger.uv') !== -1 && bothKeys.indexOf('gear.trigger.rainy') !== -1
      && bothKeys.indexOf('gear.trigger.windy') !== -1,
    'a sunny-then-rainy-then-windy trip states UV, Rainy AND Windy together');
  // The badge now states the reading it claims (the value column), so it cannot
  // claim a UV index it never measured.
  const uvBadge = k.triggerBadges({ tempLow: 12, tempHigh: 23, wind: 0, rain: 0, uvi: 8 },
    { hasWeather: true }).filter((b) => b.key === 'gear.trigger.uv')[0];
  assert.equal(uvBadge.value, 'UVI 8', 'the UV badge states the UVI it read');
  const uvFallback = k.triggerBadges({ tempLow: 12, tempHigh: 23, wind: 0, rain: 0 },
    { hasWeather: true }).filter((b) => b.key === 'gear.trigger.uv')[0];
  assert.equal(uvFallback.value, 'Sun protection', 'the no-UVI fallback keeps the translated wording (it has no number to state)');

  // "Conditions Nominal" pill intentionally hidden per UI request.
  assert.ok(keys({ tempLow: 5, tempHigh: 15, wind: 0, rain: 0 }).indexOf('gear.trigger.nominal') === -1,
    'calm weather does not emit the hidden Conditions Nominal pill');
  assert.ok(keys({ tempLow: 5, tempHigh: 15, wind: 0, rain: 0 }, { hasWeather: false }).indexOf('gear.trigger.nominal') === -1,
    'no weather data → no Nominal badge');
  assert.ok(keys({ tempLow: 5, tempHigh: 15, wind: 0, rain: 0 }, { overnight: true, nightsText: '1 night' }).indexOf('gear.trigger.overnight') !== -1,
    'an overnight shape states the Overnight badge');

  // ── The trip SHAPE is stated, never implied ─────────────────────────────
  const CALM = { tempLow: 5, tempHigh: 15, wind: 0, rain: 0 };
  assert.ok(keys(CALM).indexOf('gear.trigger.notOvernight') !== -1,
    'a day trip states "Not overnight" instead of staying silent about the shape');
  assert.ok(keys(CALM).indexOf('gear.trigger.nominal') === -1
    && keys(CALM).indexOf('gear.trigger.notOvernight') !== -1,
    'calm dry day trip states shape without hidden Conditions Nominal pill');
  assert.ok(keys(CALM, { hasWeather: false }).indexOf('gear.trigger.notOvernight') !== -1
    && keys(CALM, { hasWeather: false }).indexOf('gear.trigger.nominal') === -1,
    'no weather data still states the shape, and still no Nominal pill');
  const noShape = k.triggerBadges(CALM, { hasWeather: true }).map((b) => b.key);
  assert.ok(noShape.indexOf('gear.trigger.notOvernight') === -1
    && noShape.indexOf('gear.trigger.nominal') === -1,
    'an unstated shape is NOT assumed and Nominal stays hidden');
  assert.ok(k.triggerBadges(CALM, { hasWeather: true, shapeKnown: false, overnight: true }).length > 0
    && k.triggerBadges(CALM, { hasWeather: true, shapeKnown: false, overnight: true })
      .map((b) => b.key).indexOf('gear.trigger.overnight') !== -1,
    'a positive overnight shape is still stated when shapeKnown is false — it needs no inference');
  assert.ok(keys(CALM, { overnight: true, nightsText: '1 night' }).indexOf('gear.trigger.notOvernight') === -1,
    'an overnight trip states the positive shape, never both');

  // Shape and length are DIFFERENT questions, so they are independent. They
  // were one `else if`, which meant a 5 h day trip could only ever say one.
  const quick = keys(CALM, { quickTrip: true });
  assert.ok(quick.indexOf('gear.trigger.quickTrip') !== -1,
    'a quick trip states the Quick Trip badge');
  assert.ok(quick.indexOf('gear.trigger.notOvernight') !== -1,
    'a quick trip ALSO states its shape — length and shape answer different questions');
  assert.ok(keys({ tempLow: 29, tempHigh: 29, wind: 0, rain: 0 }, { quickTrip: true }).indexOf('gear.trigger.quickTrip') !== -1,
    'Quick Trip still fires alongside a weather trigger, not instead of the strip');

  // One canonical ORDER, so the two strips are not merely equal in content.
  // Compared as a string: the badges are built inside this file's vm realm,
  // so a cross-realm Array prototype makes deepStrictEqual report a false
  // mismatch on two visibly identical lists.
  // `notOvernight` trails the weather conditions and leads the neutral pill:
  // the shape is a property of the trip, stated after what the weather said.
  assert.equal(JSON.stringify(keys({ tempLow: -12, tempHigh: 32, wind: 38, rain: 65 })),
    JSON.stringify(['gear.trigger.minTemp', 'gear.trigger.veryCold', 'gear.trigger.hot', 'gear.trigger.uv', 'gear.trigger.windy', 'gear.trigger.rainy', 'gear.trigger.notOvernight']),
    'badge order is Min → conditions in the fixed trigger order → shape');
  assert.equal(JSON.stringify(keys({ tempLow: 5, tempHigh: 15, wind: 0, rain: 0 })),
    JSON.stringify(['gear.trigger.minTemp', 'gear.trigger.maxTemp', 'gear.trigger.notOvernight']),
    'calm dry day trip states shape without hidden Nominal pill');

  // The renderer takes a SURFACE PREFIX so no consumer copies another's CSS.
  // Use a case that emits badges (nominal is hidden per UI request).
  const packHtml = k.triggerBadgesHtml(k.triggerBadges({ tempLow: -5, tempHigh: 5, wind: 0, rain: 0 }, { hasWeather: true }), 'gp-fc');
  const altHtml = k.triggerBadgesHtml(k.triggerBadges({ tempLow: -5, tempHigh: 5, wind: 0, rain: 0 }, { hasWeather: true }), 'alt-fc');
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

    // ── THE DAY KITCHEN TRIM (`strategyShapePolicy.day` excludeLayers) ─────
    // A day trip has no kitchen. Five things have to hold, and each was a way
    // this could have shipped broken:
    //
    //  1. The trim is a real trim. `excludeLayers` was a MODE-table key, so
    //     writing it on the SHAPE table was a silent no-op until the ladder
    //     learned to read it — found by mutation, not by reading. These two
    //     assertions are that test.
    //  2. The trim is the whole KITCHEN, not just the burner: a pot is only
    //     carried to cook with, so `cookware` goes with the stove.
    //  3. The trim does not consult the activity. It used to — a day hike,
    //     walk or camp kept the stove via a `cookActivities` exception — and
    //     that was worse than the straight trim, because `any` was deliberately
    //     NOT in the list, so narrowing a day trip's activity made the plan
    //     HEAVIER than leaving it unnarrowed. The trip you cook on is an
    //     overnight one, and `overnight` declares no trim, so the capability
    //     is still reachable; the escape hatch itself is gone with the row,
    //     because a mechanism nothing declares is one that silently rots.
    //  4. Water is never the casualty: "no cook" must not read as "no water".
    //  5. The requirement and the CATALOG agree. They are two lookups, and a
    //     trim applied to only one of them is how a surface ends up naming a
    //     role the plan does not have.
    const dayRun = k.requiredLayersForMode('Cook & Hydration', 'range8_12', 'clear', 'recommended', 'day', 'running');
    assert.equal(dayRun.req.join(','), 'filter,bottle',
      'a day run requires only the water kit');
    // The activity is not an input to the trim, so every activity must give
    // the SAME answer. This is the assertion that fails if the exception is
    // ever reintroduced — and it is checked by VALUE across the whole set,
    // not by spot-checking one activity, because the old bug was a value that
    // differed for exactly three of the seven.
    for (const act of ['any', 'hiking', 'walk', 'camping', 'running', 'cycling', 'climbing']) {
      assert.equal(k.requiredLayersForMode('Cook & Hydration', 'range8_12', 'clear', 'recommended', 'day', act).req.join(','),
        'filter,bottle', `a day ${act} plans the same kitchen — the trim takes no activity`);
    }
    // The stove is NOT deleted from the engine. A night out is a trip you cook
    // on, so the capability survives there — including on the activities that
    // lose it by day.
    for (const act of ['any', 'running', 'cycling', 'climbing', 'hiking', 'camping']) {
      assert.equal(k.requiredLayersForMode('Cook & Hydration', 'range8_12', 'clear', 'recommended', 'overnight', act).req.join(','),
        'stove,cookware,filter,bottle', `an overnight ${act} trip still carries the whole kitchen`);
    }
    // It runs on EVERY mode, not only Recommended: a day trip has no kitchen
    // whatever you asked for.
    assert.equal(k.requiredLayersForMode('Cook & Hydration', 'range8_12', 'clear', 'ultralight', 'day', 'hiking').req.indexOf('stove'), -1,
      'Ultralight on a day is still no-cook, and the activity does not buy the stove back');
    // The cold band trims winter fuel on the same rule, at every activity now.
    for (const act of ['any', 'hiking', 'cycling']) {
      assert.equal(k.requiredLayersForMode('Cook & Hydration', 'range0_2', 'clear', 'recommended', 'day', act).req.indexOf('winter-fuel'), -1,
        `a 0 °C day ${act} carries no winter fuel`);
    }
    assert.equal(k.requiredLayersForMode('Cook & Hydration', 'range0_2', 'clear', 'recommended', 'overnight', 'hiking').req.indexOf('winter-fuel') !== -1, true,
      'a 0 °C night out still carries winter fuel — the tier is the trip\u2019s, not the day\u2019s');
    // …and an unnamed SHAPE is not a day trip, it is no trip: the
    // whole-catalog checklist renders every layer the catalog owns and must
    // not lose one.
    assert.equal(k.requiredLayersForMode('Cook & Hydration', 'range8_12', 'clear', 'recommended').req.indexOf('stove') !== -1, true,
      'a caller that supplies no shape is projecting no trip, so no shape trim applies');
    assert.equal(k.requiredLayersForMode('Cook & Hydration', 'range8_12', 'clear', 'recommended', null, 'cycling').req.indexOf('stove') !== -1, true,
      '...including when it is explicit about the activity it still does not know the shape');
    // The CATALOG half. One trim, two lookups, and they must not disagree.
    for (const act of ['any', 'walk', 'hiking', 'running', 'cycling', 'camping', 'climbing']) {
      for (const shape of ['day', 'overnight']) {
        const plan = k.strategyPlan('recommended', { tempKey: 'range8_12', activity: act, shape, weather: 'clear' });
        const cook = plan.categories['Cook & Hydration'];
        for (const layer of ['stove', 'winter-fuel', 'cookware']) {
          const required = cook.required.req.indexOf(layer) !== -1;
          const offered = cook.suggestions.some((s) => s.layer === layer);
          assert.equal(required, offered,
            `${shape}/${act}: the catalog offers ${layer} exactly when the ladder requires it`);
        }
      }
    }
    assert.equal(k.suggestFor('Cook & Hydration', 'range8_12', 'hiking', 'recommended', 'day', 'clear')
      .some((s) => s.layer === 'stove'), false, 'a day HIKE is offered no stove from the catalog either');
    // `completeCatalog` has exactly ONE job left: keep every CATEGORY listed
    // for a surface with no trip to project (the rail must not hide a category
    // its own matrix still renders). It deliberately does NOT exempt the
    // per-ROLE trim, which is what used to hand the simulator-off "Day
    // Fastpack" checklist a stove the ladder had already dropped — one trip,
    // two answers. Both halves are pinned, because "it no longer exempts the
    // trim" is only meaningful while "it still exempts the category gate"
    // holds.
    assert.equal(k.suggestFor('Cook & Hydration', 'any', 'any', 'recommended', 'day', '', { completeCatalog: true })
      .some((s) => s.layer === 'stove'), false,
      'completeCatalog does not buy back a role the day shape drops');
    assert.equal(k.suggestFor('Cook & Hydration', 'any', 'running', 'recommended', 'day', '', { completeCatalog: true })
      .some((s) => s.layer === 'stove'), false,
      '...on any activity, because the trim no longer has one');
    assert.equal(k.suggestFor('Cook & Hydration', 'any', 'any', 'recommended', null, '', { completeCatalog: true })
      .some((s) => s.layer === 'stove'), true, 'a caller that supplies no shape is projecting no trip, so no shape trim applies');
    assert.equal(k.suggestFor('Shelter', 'any', 'any', 'recommended', 'day', '', { completeCatalog: true }).length > 0, true,
      'completeCatalog still does its remaining job: a day shape still lists every CATEGORY');
    // The TIER is the same projection of the same trigger. There are exactly
    // TWO words for it, declared once as `GearKit.TIER`: 'recommended' for the
    // base ladder, the temperature ladder and the weather, and 'optional' for
    // the layer a night out adds "just in case". The old vocabulary was
    // 'must' / 'auto', which is why no surface may hardcode a tier literal —
    // both read this table (the Gear Pack's row tiers, the optimizer's
    // required-slot indicators), and it is pinned here.
    // Compared value by value rather than with `deepStrictEqual`: this module
    // is loaded in a `vm` sandbox, so its object literals carry the SANDBOX's
    // Object.prototype and a prototype-identity check fails on two visibly
    // identical objects.
    assert.equal(JSON.stringify(k.TIER),
      JSON.stringify({ RECOMMENDED: 'recommended', OPTIONAL: 'optional' }),
      'the tier vocabulary is exactly these two words');
    assert.equal(base.tiers.active, k.TIER.RECOMMENDED, 'a base role is recommended');
    assert.equal(tiered.tiers.static, k.TIER.RECOMMENDED, 'a cold tier is recommended too');
    assert.equal(windy.tiers.shell, k.TIER.RECOMMENDED, 'a weather-forced shell is recommended, not merely optional');
    assert.equal(rainy.tiers.shell, k.TIER.RECOMMENDED, '...and rain agrees with wind');
    assert.equal(night.tiers.static, k.TIER.OPTIONAL, 'the layer a night out adds is optional');
    assert.equal(k.tierForReason('shape'), k.TIER.OPTIONAL, 'tierForReason exposes the tier rule the tables are built from');
    assert.equal(k.tierForReason('base'), k.TIER.RECOMMENDED, '...and every other trigger is recommended');
    assert.equal(k.tierForReason('temp'), k.TIER.RECOMMENDED, '...including the temperature ladder');
    assert.equal(k.tierForReason('weather'), k.TIER.RECOMMENDED, '...and the weather');
    for (const cat of ['Clothing', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Companion']) {
      for (const band of k.TEMPS.map((b) => b.key)) {
        const spec = k.requiredLayersForMode(cat, band, 'rain', 'recommended', 'overnight');
        for (const layer of spec.req) {
          assert.ok(spec.tiers[layer] === k.TIER.RECOMMENDED || spec.tiers[layer] === k.TIER.OPTIONAL,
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

  // \u2500\u2500 The NAME beats the filing, for a warm garment in the shell bucket \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  // `shell` is a broad outerwear bucket, so a Down Parka filed under
  // `Clothing > Shell` classified as a shell and then SATISFIED a rain
  // requirement: the pack offered a down bag where the optimizer named a Fleece
  // / Grid Layer (user report). The same item filed as `> Insulation` was
  // already `static`, so one garment had two answers decided by the filing.
  //
  // The name is the better signal ONLY for a garment with no water/wind claim
  // of its own. That guard is the whole difficulty: without it the same rule
  // reclassifies "Softshell Pants" and "Camp Booties", both of which are
  // correct today. Every row below is a case that must not move.
  {
    const CASES = [
      // [name, subcategory, expected]
      ['Down Parka', 'Clothing \U0001F9E5>Shell', 'static', 'the reported case'],
      ['Down Parka', 'Clothing \U0001F9E5>Insulation', 'static', 'unchanged on the other filing'],
      ['Patagonia Nano Puff', 'Clothing \U0001F9E5>Shell', 'static', '"puff", not only "puffy"'],
      ['Fleece / Grid Jacket', 'Clothing \U0001F9E5>Shell', 'static', 'the engine\u2019s own static pick'],
      ['Rain Shell', 'Clothing \U0001F9E5>Shell', 'shell', 'the guard: it stops at "rain"'],
      ['Rain Vest', 'Clothing \U0001F9E5>Shell', 'shell', '...on a compound the list does not name'],
      ['Windbreaker', 'Clothing \U0001F9E5>Shell', 'shell', 'the guard: a wind layer'],
      ['Softshell', 'Clothing \U0001F9E5>Shell', 'shell', 'the guard: "softshell" is a shell word'],
      ['Waterproof Smock', 'Clothing \U0001F9E5>Shell', 'shell', '...and so is "waterproof"'],
      ['Softshell Pants', 'Clothing \U0001F9E5>Bottoms', 'bottom', 'NOT reclassified to static'],
      ['Camp Booties', 'Clothing \U0001F9E5>Head', 'acc', 'NOT reclassified: "camp" is a role word'],
      ['Camp Hoodie', 'Clothing \U0001F9E5>Active Layer', 'active', 'NOT reclassified either'],
      ['Merino Base Layer', 'Clothing \U0001F9E5>Active Layer', 'active', 'unchanged'],
      ['Insulated Pants', 'Clothing \U0001F9E5>Bottoms', 'bottom', 'unchanged'],
    ];
    for (const [name, sub, want, why] of CASES) {
      const cat = sub.indexOf('Clothing') === 0 ? 'Clothing' : 'Shelter';
      const got = k.layerFor({ name, subcategory: sub, category: sub.split('>')[0] }, cat);
      assert.equal(got, want, `"${name}" [${sub.split('>')[1]}] \u2192 ${want} \u2014 ${why} (got ${got})`);
    }
    // The probe is the engine's own, and it is exported so no surface keeps a
    // second copy of the word list.
    assert.equal(typeof k.isInsulatingGarment, 'function', 'the insulating probe is part of the public surface');
    assert.equal(k.isInsulatingGarment('Down Parka'), true, '...and it recognises a parka');
    assert.equal(k.isInsulatingGarment('Camp Booties'), false, '...and not a role word');
    // The probe answers ONE question ("does this name claim insulation?"); the
    // water/wind guard is a separate test, and it is the PAIR that decides.
    // A shell must not match the insulating list, or the guard would be
    // redundant and the rule would be one word away from eating a rain jacket.
    assert.equal(k.isInsulatingGarment('Rain Shell'), false, '...a rain shell is not an insulating word');
    assert.equal(k.isInsulatingGarment('Windbreaker'), false, '...nor is a windbreaker');
  }

  // \u2500\u2500 `foot` is retired: a groundsheet and a footprint are one role \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  // It was in no requirement ladder, and the engine already folded a footprint
  // into `ground` \u2014 so `foot` was a dead key that still produced a SECOND
  // matrix column and a SECOND checklist row for the same job.
  {
    assert.equal(k.LAYER_CLASSIFIER.Shelter.foot, undefined,
      'the duplicate Shelter role is gone from the classifier');
    assert.equal(k.LAYER_CLASSIFIER.Shelter.ground.indexOf('footprint') !== -1, true,
      '...and its words belong to `ground`');
    // A label for a role nothing produces is worse than no label: it is a live
    // second vocabulary entry for a retired key. Swept rather than spot-checked,
    // because the first pass of this change left exactly one behind.
    for (const [name, table] of Object.entries({ LAYER_LABELS: k.LAYER_LABELS, LAYER_CLASSIFIER: k.LAYER_CLASSIFIER })) {
      for (const [cat, roles] of Object.entries(table)) {
        for (const role of Object.keys(roles)) {
          assert.notEqual(role, 'foot', `${name}.${cat} still declares the retired \u2018foot\u2019 role`);
        }
      }
    }
    assert.equal(k.LAYER_SETS.Shelter && k.LAYER_SETS.Shelter.foot, undefined,
      'and no requirement ladder asks for it');
    // Repo-wide, because the retirement touched four files and two of them
    // kept a vestigial entry long after the role stopped existing: a typical
    // WEIGHT of 150 g and a subcategory LABEL, both of which made the retired
    // Footprint row look like a real second requirement. Read the sources, not
    // just the exported tables \u2014 an unexported table is exactly what was missed.
    const SRC = path.join(__dirname, '..', '..');
    const SWEPT = [
      'src/services/GearKit.mjs',
      'src/views/widgets/GearPackCore.mjs',
      'src/panels/GearOptimizerPanel.mjs',
      'fixtures/gear-optimizer-engine.json5',
    ];
    for (const rel of SWEPT) {
      const text = fs.readFileSync(path.join(SRC, rel), 'utf8');
      const hits = [];
      // A `foot` KEY or a `foot` role string. Comments and prose are excluded
      // deliberately \u2014 this document describes the retirement.
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      if (/\bfoot\s*:/.test(code)) hits.push('a foot key');
      // Quoted on BOTH sides, so the English word in a description
      // ("quick-drying foot protection") is prose, not a role key.
      if (/["']foot["']/.test(code)) hits.push('a "foot" role string');
      assert.equal(hits.length, 0, `${rel} still carries ${hits.join(' and ')}`);
    }
    const groundCases = [
      ['Tent Footprint', 'Shelter \u26FA>Footprint'],
      ['Groundsheet', 'Shelter \u26FA>Groundsheet'],
      ['Tyvek', 'Shelter \u26FA>Groundsheet'],
      ['Polycro', 'Shelter \u26FA>Groundsheet'],
    ];
    for (const [name, sub] of groundCases) {
      assert.equal(k.layerFor({ name, subcategory: sub, category: 'Shelter' }, 'Shelter'), 'ground',
        `"${name}" answers the one ground role`);
    }
    // And the catalogue: ONE row serves that role. It used to ship both, which
    // made a plain, unconditionally-offered pair for one job — the same shape as
    // the Pack Liner duplicate (user request: "remove as we already have"). The
    // layer still accepts a footprint BY NAME (the cases above), so owning one
    // is unaffected; what no longer exists is a second catalog row to advise.
    const shelterSug = k.SUGGEST['Shelter'] || [];
    const groundSugs = shelterSug.filter((s) => s.layer === 'ground').map((s) => s.name).sort();
    // JSON-compared, not `deepStrictEqual`: the catalogue is parsed inside the
    // `vm` sandbox, so its arrays carry the SANDBOX's Array.prototype.
    assert.equal(JSON.stringify(groundSugs), JSON.stringify(['Groundsheet']),
      'one catalogue row answers the ground role (the Tent Footprint duplicate is gone)');
    assert.equal(shelterSug.filter((s) => s.name === 'Tent Footprint').length, 0,
      'and no second floor row is offered for the same job');
    for (const s of shelterSug) {
      assert.notEqual(s.layer, 'foot', `${s.name} does not claim the retired foot role`);
    }
    // The requirement ladder never asked for it, which is why deleting it is
    // safe: the Shelter requirement set is unchanged by the merge.
    const shelter = k.requiredLayers('Shelter', 'range0_2');
    assert.equal(shelter.req.indexOf('ground') !== -1, true, 'Shelter still requires the ground role when it is cold');
    assert.equal(shelter.req.indexOf('foot') === -1, true, '...and never required a foot role');
  }

  // \u2500\u2500 The catalogue's own tier flag carries the SAME word \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
  // It means something different from the requirement tier \u2014 "this is THE pick
  // for this band", not "this is required" \u2014 but it must not be a third word.
  {
    const all = [];
    for (const cat of Object.keys(k.SUGGEST || {})) for (const s of k.SUGGEST[cat]) all.push([cat, s]);
    assert.ok(all.length > 0, 'the sweep read a catalogue (otherwise this proves nothing)');
    for (const [cat, s] of all) {
      assert.equal(s.must, undefined, `${s.name} carries no retired \u2018must\u2019 flag`);
      if (s.recommended !== undefined) {
        assert.equal(typeof s.recommended, 'boolean', `${s.name}: recommended is a boolean`);
      }
    }
    // The flag is load-bearing: without it there is no way to say "the one pick
    // for this band", and the pack's row badge would flatten.
    const flagged = all.filter(([, s]) => s.recommended === true);
    assert.ok(flagged.length > 0, 'some catalogue entries ARE the definitive pick for their band');
    const unflagged = all.filter(([, s]) => s.recommended === undefined);
    assert.ok(unflagged.length > 0, '...and some are not, so the flag discriminates');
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

  // The pack is a SHAPE-SIZED catalog entry (the carry layer), so the gate
  // lives in the catalog beside the other shape-gated entry — not in either
  // surface's own overnight check. It used to be ONE entry gated
  // `shapes: ['overnight']`, which meant a day trip got no pack at all; the
  // gate is now a SIZE gate with an answer for each shape (engine doc §12a is
  // deliberately overturned and records why).
  {
    // The carry entries are catalogued in their OWN `Backpack` category, which
    // is the taxonomy's leading category — so the engine plans them and the
    // optimizer has a column to paint them in. They used to sit under
    // `Essentials` on a `carry` layer that no category declared, so the panel
    // asked for no such column and the recommendation was unreachable.
    const daySuggest = k.suggestFor('Backpack', 'range8_12', 'hiking', 'recommended', 'day', 'clear');
    const nightSuggest = k.suggestFor('Backpack', 'range8_12', 'hiking', 'recommended', 'overnight', 'clear');
    const dayCarry = daySuggest.filter((s) => s.layer === 'carry');
    const nightCarry = nightSuggest.filter((s) => s.layer === 'carry');
    assert.equal(dayCarry.length, 1, 'a day trip IS offered a pack — the small one');
    assert.equal(dayCarry[0] && dayCarry[0].name, 'Daypack 20–25 L',
      'and the day answer is the daypack entry, not the overnight pack');
    assert.equal(nightCarry.length, 1, 'a night out is offered exactly one pack');
    assert.equal(nightCarry[0] && nightCarry[0].name, 'Backpack 45–65 L',
      'and the night answer is the full pack');
    // The sizes are the point: a day trip must not be handed a 45–65 L pack.
    assert.equal(dayCarry[0] && dayCarry[0].wt, '450 g', 'the daypack declares 450 g');
    assert.equal(nightCarry[0] && nightCarry[0].wt, '1100 g', 'the full pack declares 1100 g');
    const plan = k.strategyPlan('recommended', { tempKey: 'range8_12', activity: 'hiking', shape: 'overnight' });
    assert.equal(plan.categories.Backpack.suggestions.filter((s) => s.layer === 'carry').length, 1,
      'and the plan (the one thing both surfaces read) carries it too');
    const dayPlan = k.strategyPlan('recommended', { tempKey: 'range8_12', activity: 'hiking', shape: 'day' });
    assert.equal(dayPlan.categories.Backpack.suggestions.filter((s) => s.layer === 'carry').length, 1,
      '…at the day shape as well, with the small pack');
    // The category is PLANNED, not merely catalogued: a trip's own requirement
    // spec names the carry role, which is what a surface asks to learn what the
    // trip asks for. Without it the row existed and no surface had a reason to
    // show it — the state this whole change exists to end. (JSON.stringify,
    // not deepEqual: the kit is evaluated in a `vm` context, so its arrays are
    // a different realm's and `assert/strict` compares their prototypes.)
    assert.equal(JSON.stringify(k.requiredLayers('Backpack', 'gt18').req), JSON.stringify(['carry']),
      'the pack is a required role at EVERY band (it is chosen by capacity, not temperature)');
    assert.equal(JSON.stringify(k.requiredLayersForMode('Backpack', 'lt0', 'snow', 'ultralight', 'day').req), JSON.stringify(['carry']),
      '…and in every mode at every shape, weather notwithstanding');
    assert.equal(k.categoryInShape('Backpack', 'day'), true,
      'a day trip is not a shape that excludes the pack');
  }

  // ── ONE LAYER VOCABULARY ──────────────────────────────────
  // The layer KEY is the engine's; its LABEL belongs beside it. The two
  // surfaces had invented their own ('Static/Carry' vs 'Camp Layer'), which is
  // how one layer wore two names on two screens — and the taxonomy value that
  // fed the second name is now 'Static' as well (user request), so every name
  // this layer wears is one word.
  {
    assert.equal(k.layerLabel('static'), 'Static', 'the static layer has ONE label');
    assert.equal(k.layerLabel('static', 'Clothing'), 'Static', '...the same for the Clothing category');
    assert.equal(k.layerLabel('Camp Layer'), 'Static', 'the pre-rename stored value folds onto the same label');
    assert.equal(k.layerLabel('Static'), 'Static', 'and the stored value itself does too');
    assert.equal(k.layerLabel('active'), 'Active', 'the active layer is Active');
    assert.equal(k.layerLabel('bottom'), 'Bottoms', 'the Clothing bottom role is Bottoms');
    assert.equal(k.layerLabel('bottom', 'Sleep'), 'Sleep Bottom', 'Sleep’s bottom role is not the Clothing one');
    assert.equal(k.layerLabel('top', 'Sleep'), 'Sleep Top', 'and its top role says so');
    assert.equal(k.layerLabel('unknown-key', null, 'Fallback'), 'Fallback', 'an unknown key keeps the caller’s fallback');
    assert.equal(JSON.stringify(k.LAYER_LABELS.static), '"Static"', 'the map itself is exported for renderers');
  }

  // ── THE MATCHER, PER AXIS ───────────────────────────────
  // `matchForBandActivity` answers one boolean, and every surface that
  // EXPLAINED a risky pick through it named the temperature — which is wrong
  // for the item that matches the band and misses the activity (a Cycling Cap
  // standing in for a hiking layer). `matchAxes` is the decomposition those
  // explanations read, so it is pinned here, per axis, and as the exact
  // conjunction the boolean is defined to be.
  {
    const cap = { temp: ['range8_12'], act: ['cycling'] };
    const warmHat = { temp: ['gt18'], act: ['hiking'] };
    const neither = { temp: ['gt18'], act: ['cycling'] };
    const anyBoth = { temp: ['any'], act: ['any'] };

    assert.deepEqual(
      { ...k.matchAxes(cap, 'range8_12', 'hiking') },
      { temp: true, act: false, covers: false },
      'a Cycling Cap in a covered band but the wrong activity misses the ACTIVITY axis only'
    );
    assert.deepEqual(
      { ...k.matchAxes(warmHat, 'range8_12', 'hiking') },
      { temp: false, act: true, covers: false },
      '...and a warm-rated hat in the right activity misses the TEMPERATURE axis only'
    );
    assert.deepEqual(
      { ...k.matchAxes(neither, 'range8_12', 'hiking') },
      { temp: false, act: false, covers: false },
      '...and an item that misses both reports both, not the first one'
    );
    assert.deepEqual(
      { ...k.matchAxes(cap, 'range8_12', 'cycling') },
      { temp: true, act: true, covers: true },
      'the covered pair covers, and the two axes are each reported true'
    );
    assert.deepEqual(
      { ...k.matchAxes(anyBoth, 'lt0', 'cycling') },
      { temp: true, act: true, covers: true },
      'a wildcard passes both axes at any band and any activity'
    );
    assert.deepEqual(
      { ...k.matchAxes(cap, 'range8_12', 'any') },
      { temp: true, act: true, covers: true },
      "an 'any' ACTIVITY asks nothing of the activity axis"
    );

    // The boolean IS the conjunction — the two cannot drift, and the
    // name-normalising forms (bestForTemp / bestForActivity strings, legacy
    // 'range_*' tokens) feed the same answer as the arrays.
    for (const [item, tKey, aKey] of [
      [cap, 'range8_12', 'hiking'], [cap, 'range8_12', 'cycling'],
      [warmHat, 'range8_12', 'hiking'], [warmHat, 'gt18', 'hiking'],
      [neither, 'range8_12', 'hiking'], [anyBoth, 'lt0', 'cycling'],
    ]) {
      assert.equal(k.matchForBandActivity(item, tKey, aKey), k.matchAxes(item, tKey, aKey).covers,
        `matchForBandActivity === matchAxes().covers for ${JSON.stringify(item.temp)}×${JSON.stringify(item.act)} @ ${tKey}/${aKey}`);
    }
    assert.deepEqual(
      { ...k.matchAxes({ bestForTemp: 'range_8_12', bestForActivity: 'Cycling' }, 'range8_12', 'hiking') },
      { temp: true, act: false, covers: false },
      'the legacy token and label spellings normalise onto the same axes as the arrays'
    );
    assert.deepEqual(
      { ...k.matchAxes(null, 'range8_12', 'hiking') },
      { temp: false, act: false, covers: false },
      'no item is a mismatch, never a crash and never a silent cover'
    );
  }

  // ── The projection cache: a hit must be indistinguishable from a miss ────
  //
  // `suggestFor` / `requiredLayersForMode` are memoized because the Gear
  // Optimizer's sheet build re-projected every category — including the seven
  // it was not showing — and that re-projection was ~35 ms of a category
  // switch, which is what made the switch feel like it invalidated the live
  // simulator. Memoizing a RULES ENGINE is only safe if a hit cannot differ
  // from a miss, so these four properties are the whole contract:
  //
  //   1. the same inputs answer the same thing, however many times asked;
  //   2. a caller that MUTATES the answer cannot poison the next caller;
  //   3. the key covers every argument, so two different trips never share a
  //      projection — including the STRUCTURED weather spelling the Gear Pack
  //      passes, which is a different argument type from a token;
  //   4. the item-axis memo does not survive a rating edited in place, and
  //      does not leak into a JSON payload.
  {
    const sig = (arr) => (arr || []).map((s) => (s && (s.id || s.name)) || s).join(',');

    // 1 + 2 — repeat answers, and a hostile caller.
    const first = k.requiredLayersForMode('Clothing', 'gt18', 'rain', 'recommended', 'overnight', 'hiking');
    const second = k.requiredLayersForMode('Clothing', 'gt18', 'rain', 'recommended', 'overnight', 'hiking');
    assert.deepEqual({ ...first, req: [...first.req] }, { ...second, req: [...second.req] },
      'a cached requirement projection equals the uncached one');
    first.req.push('__poison__');
    const third = k.requiredLayersForMode('Clothing', 'gt18', 'rain', 'recommended', 'overnight', 'hiking');
    assert.ok(third.req.indexOf('__poison__') === -1,
      'a caller pushing into the requirement list cannot poison the cache');

    const sFirst = k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'overnight', 'rain');
    sFirst.push({ id: '__poison__' });
    const sSecond = k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'overnight', 'rain');
    assert.ok(sig(sSecond).indexOf('__poison__') === -1,
      'a caller pushing into the suggestion list cannot poison the cache');
    assert.ok(sFirst !== sSecond, 'and the two callers get DIFFERENT array objects, so neither can alias the other');

    // 3 — every argument is in the key. A shared projection across two
    // different trips is the failure this cache could cause, so each argument
    // is varied on its own and the answer must move with it.
    const baseArgs = ['Clothing', 'gt18', 'clear', 'recommended', 'overnight', 'hiking'];
    const baseReq = k.requiredLayersForMode(...baseArgs).req.join(',');
    const vary = [
      ['category', ['Sleep', 'gt18', 'clear', 'recommended', 'overnight', 'hiking']],
      ['band', ['Clothing', 'range0_2', 'clear', 'recommended', 'overnight', 'hiking']],
      ['weather', ['Clothing', 'gt18', 'rain', 'recommended', 'overnight', 'hiking']],
      ['mode', ['Clothing', 'gt18', 'clear', 'ultralight', 'overnight', 'hiking']],
      ['shape', ['Clothing', 'gt18', 'clear', 'recommended', 'day', 'hiking']],
    ];
    for (const [label, args] of vary) {
      const changed = k.requiredLayersForMode(...args).req.join(',');
      assert.ok(changed !== baseReq || label === 'weather' || label === 'activity',
        `changing the ${label} does not change the projection — it is missing from the cache key`);
    }
    // The day shape is the one that must differ (its kitchen trim), so pin it
    // explicitly rather than relying on the loop above.
    assert.notDeepEqual(
      k.requiredLayersForMode('Cook & Hydration', 'gt18', 'clear', 'recommended', 'overnight', 'hiking').req,
      k.requiredLayersForMode('Cook & Hydration', 'gt18', 'clear', 'recommended', 'day', 'hiking').req,
      'the same category answers differently for a day and an overnight trip (the shape is in the key)'
    );

    // The STRUCTURED weather spelling (the Gear Pack passes
    // `{rainPercent, windKmh}`, not a token) must key on its numbers.
    const wet = k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'overnight', { rainPercent: 70, windKmh: 30 });
    const wetAgain = k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'overnight', { rainPercent: 70, windKmh: 30 });
    const dry = k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'overnight', { rainPercent: 0, windKmh: 0 });
    assert.equal(sig(wet), sig(wetAgain), 'a structured forecast is stable across calls');
    assert.notEqual(sig(wet), sig(dry), 'a 70%/30 km/h forecast and a dry one are DIFFERENT projections');
    // The same conditions spelled as a token answer the same, which is what
    // makes the two spellings one key space rather than two caches. (A 70% /
    // 30 km/h reading is CRITICAL severity, so it is deliberately not equal to
    // the plain `rain` token — the severe-only catalog rules apply to it.)
    assert.equal(sig(dry), sig(k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'overnight', 'clear')),
      'a dry structured forecast answers exactly as the `clear` token does');
    assert.equal(sig(k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'overnight', 'rain')),
      sig(k.suggestFor('Clothing', 'gt18', 'hiking', 'recommended', 'overnight', { rainPercent: 30, windKmh: 5 })),
      'a 30% / 5 km/h structured forecast answers exactly as the `rain` token does');

    // 4 — the item-axis memo invalidates on an in-place rating edit and stays
    // out of the serialized record.
    const item = { name: 'Probe', bestForTemp: 'range_gt18', bestForActivity: 'hiking' };
    assert.equal(k.matchForBandActivity(item, 'gt18', 'hiking'), true, 'the item covers its own band to start with');
    item.bestForTemp = 'range0_2';
    assert.equal(k.matchForBandActivity(item, 'gt18', 'hiking'), false,
      'a rating edited IN PLACE is re-read — the axis memo is keyed on the references, not trusted blindly');
    assert.equal(JSON.stringify(item), '{"name":"Probe","bestForTemp":"range0_2","bestForActivity":"hiking"}',
      'the axis memo never reaches a JSON payload');
  }

  // ── estimatedWeight: the ENGINE owns estimation ───────────────────────
  // User request: "estimations should be done by the gear engine. a
  // recommendation should state the estimated weight." The catalog already
  // carries a per-item weight for every suggestion, so the engine can answer
  // "how heavy is this?" for gear the user has NOT weighed — and the answer MUST
  // be the same number the recommendation row shows, or a pack built from
  // recommendations and a pack of the user's own gear would state different
  // weights for the same item.
  assert.equal(typeof k.estimatedWeight, 'function', 'estimatedWeight exported');
  const est = k.estimatedWeight;
  // A catalog item → EXACTLY the catalog's own weight, not a layer average.
  assert.equal(est('Merino Base Layer', 'active'), 150,
    'a catalog item estimates to its own stated weight (150 g), not the layer average');
  // A catalog item the user's OWN pack also holds: the estimate must be the
  // catalog's own 450 g, so packing the recommendation and owning the real
  // jacket cannot state two different weights for the same thing.
  assert.equal(est('Down Jacket', 'static'), 450,
    'a catalog item estimates to the SAME weight its recommendation states (450 g)');
  // The RENAME (user: "rename down parkas, we prefer down jacket or down puff")
  // is a name the engine KNOWS, not a key it forgets. The catalog says
  // 'Down Jacket'; a parka the user already owns, and the other common
  // spelling, must both still find that row — otherwise their item silently
  // falls back to the layer typical (350 g) and the weight beside their own
  // jacket changes by 100 g with nothing to explain it.
  assert.equal(est('Down Parka', 'insulation'), 450,
    "the RETIRED spelling still finds the catalog row (450 g, not the 350 g layer typical)");
  assert.equal(est('down parka', 'static'), 450, '…through case and spacing, like every other lookup');
  assert.equal(est('Down Puff', 'static'), 450, 'and so does the other common spelling of the same garment');
  assert.equal(k.catalogNameFor('Down Parka'), 'Down Jacket', 'the alias resolves to the canonical catalog name');
  assert.equal(k.catalogNameFor('  DOWN PUFF '), 'Down Jacket', '…however the user spelled or spaced it');
  assert.equal(k.catalogNameFor('My old merino midlayer'), 'My old merino midlayer',
    "a name the catalog does not carry is returned UNTOUCHED — the alias never rewrites the user's own wording");
  assert.equal(k.catalogNameFor(''), '', 'and nothing resolves to nothing');
  // The seeded band strings are the ENGINE's mapping (`catalogBandsFor`), so the
  // starter closet and the one-pass heal of an already-seeded cache derive the
  // same values from the same row.
  const ulRoute = k.catalogRouteFor('ul down jacket');
  assert.ok(ulRoute && ulRoute.catKey === 'Clothing', 'the catalog route finds the UL jacket by name');
  assert.equal(k.catalogBandsFor(ulRoute.catKey, ulRoute.row).bestForTemp, 'range0_2;range2_5',
    'a UL row seeds the narrower 0–5 °C window, not the ordinary row\'s freezing pair');
  assert.equal(k.catalogBandsFor(ulRoute.catKey, ulRoute.row).bestForActivity, 'any');
  assert.equal(k.catalogRouteFor('not a catalog item'), null, 'an unknown name has no route');
  // Sleep clothing seeds the catalog's OWN rating, not a blanket 'any' (user
  // report 2026-11: the closet's duplicate view sold the thermal leggings
  // against the summer pair, each "covering the same temperature range").
  const sleepRoute = k.catalogRouteFor('Merino Sleep Top');
  assert.equal(k.catalogBandsFor(sleepRoute.catKey, sleepRoute.row).bestForTemp, 'range2_5',
    'seeded sleep clothing carries the catalog rating (merino: 2–5 °C)');
  const sleepLeggingsRoute = k.catalogRouteFor('Sleep Leggings');
  const thermalLeggingsRoute = k.catalogRouteFor('Thermal Sleep Leggings');
  const seededTemp = (route) => k.catalogBandsFor(route.catKey, route.row).bestForTemp;
  assert.notEqual(seededTemp(sleepLeggingsRoute), seededTemp(thermalLeggingsRoute),
    'the two sleep-legging rows seed different windows, so neither can cover the other');
  assert.notEqual(seededTemp(thermalLeggingsRoute), 'any',
    '…and the thermal pair is not a wildcard');
  const downRoute = k.catalogRouteFor('Down Parka');
  assert.ok(downRoute && downRoute.row.name === 'Down Jacket',
    'the retired spelling routes to the live row (the same alias estimatedWeight uses)');
  // One canonical spelling in the catalog itself: the rename must not have left
  // two rows behind, which is how a "rename" turns into an extra recommendation.
  // SUGGEST is bucketed by CATEGORY, so the row is found by name across the
  // buckets rather than through a layer key.
  const allRows = Object.keys(k.SUGGEST || {}).reduce(function (acc, key) {
    return acc.concat(k.SUGGEST[key] || []);
  }, []);
  const downRows = allRows.filter(function (r) { return /down|jacket|parka|puff/i.test(r.name || ''); });
  assert.equal(downRows.filter(function (r) { return r.name === 'Down Jacket'; }).length, 1,
    'the catalog publishes "Down Jacket" exactly once');
  assert.equal(downRows.filter(function (r) { return r.layer === 'static' && /parka|puff/i.test(r.name); }).length, 0,
    'and publishes no second spelling of it as a static row (found: '
      + downRows.filter(function (r) { return r.layer === 'static'; }).map(function (r) { return r.name; }).join(', ') + ')');
  // A name with no catalog twin → its layer's typical.
  assert.equal(est('My old merino midlayer', 'insulation'), 350,
    'a name with no catalog twin falls back to its layer typical (350 g)');
  // Name matching is case/whitespace tolerant, like every other GearKit lookup.
  assert.equal(est('  merino base layer  ', 'active'), 150,
    'the lookup tolerates case and surrounding space');
  // An unknown name on an unknown layer is genuinely unknown → 0, not a guess.
  assert.equal(est('Something Unheard Of', 'not-a-layer'), 0,
    'an unmatched name on an unknown layer is 0 (honest), never invented');
  assert.equal(est('', ''), 0, 'an empty name resolves to nothing');
  assert.equal(est(null, undefined), 0, 'null/undefined are safe');

  // The user's OWN backpack, named for its model. The catalog can only rescue
  // it by exact name ('Daypack 20–25 L'), which a pack the user bought never
  // is — so this row is answered by the carry LAYER entry alone. The entry was
  // a dead `pack` key (not a layer token anywhere), so the branch never ran
  // and an unweighed backpack estimated 0 g. The carry entry is the daypack's
  // figure, the smaller of the two carry answers.
  assert.equal(est('Kestrel 28', 'carry'), 450,
    'an OWNED unweighed backpack estimates the carry layer, not 0 g (the dead `pack` key)');
  assert.equal(est('Osprey Atmos 65', 'carry'), 450,
    'the same for any other pack the catalog cannot name');

  // ── The estimate table's VOCABULARY is pinned to the layer classes ─────
  // This table is now the ONLY one in the tree (GearPackCore's duplicate was
  // deleted), so a key that is not a live layer class is dead weight that no
  // assertion would otherwise catch — which is exactly how `pack` shipped
  // beside `carry`.
  //
  // The vocabulary is read from the PACK's own classifier (`LAYERS` in
  // GearPackCore, whose `cls` token is what `_typicalWeight` passes here), not
  // from this module's `LAYER_LABELS`: the two are deliberately different
  // vocabularies (labels carry `acc`/`static`, classes carry
  // `insulation`/`accessory`/`other`), so asking the labels would report three
  // live classes as dead and the check would be noise. Comments are stripped
  // first, or a commented-out class would count as vocabulary.
  const corePath = path.join(__dirname, '..', 'views', 'widgets', 'GearPackCore.mjs');
  const coreCode = fs.readFileSync(corePath, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const layersBlock = (coreCode.match(/var LAYERS = \{[\s\S]*?\n  \};/) || [''])[0];
  const LAYER_CLASSES = Array.from(new Set(
    (layersBlock.match(/cls: '([^']+)'/g) || []).map((m) => m.slice(6, -1))
  ));
  assert.ok(LAYER_CLASSES.length >= 30,
    'the layer vocabulary was read from the pack classifier (' + LAYER_CLASSES.length + ' classes), not an empty list');
  const table = k.TYPICAL_LAYER_ESTIMATE;
  assert.ok(table && typeof table === 'object', 'the estimate table is exported for this drift check');
  const dead = Object.keys(table).filter((key) => LAYER_CLASSES.indexOf(key) === -1);
  assert.deepEqual(dead, [],
    'every estimate key is a LIVE layer class (no dead aliases like the old `pack`)');
  const uncovered = LAYER_CLASSES.filter((cls) => !(cls in table));
  assert.deepEqual(uncovered, [],
    'every layer class has a typical estimate, so no class can estimate 0 g');
  for (const cls of LAYER_CLASSES) {
    assert.ok(est('', cls) > 0, 'layer `' + cls + '` estimates above 0 g on its own');
  }

  // ── THE CATALOG IS ACTIVITY-AWARE, AND ULTRALIGHT IS ITS FLOOR ────────
  // User report: "we shouldn't recommend a trail sandal for running or cycling
  // activities … we could recommend specific activity clothing (cycling jersey,
  // cycling shorts, running shirt etc.) … also even in hot conditions I think we
  // should suggest a windbreaker just in case (in recommended) … in ultralight we
  // could almost leave things as they are as the priority is ultralight and as
  // fewer items as possible, with certain risk".
  //
  // All four asks are CATALOG facts, not engine work: a row carries `temp`, `act`
  // and `strategies` axes and `suggestFor` filters on all three. Cycling already
  // had a complete set of its own, which is what made the missing running rows a
  // defect rather than a feature: every sport except running inherited the hiking
  // set verbatim. These assertions read the ANSWER (what `suggestFor` returns for
  // a trip), not the row's fields, because the row's fields are the input and the
  // answer is what a user is told.
  {
    const names = (cat, band, act, mode, shape, weather) => k.suggestFor(cat, band, act, mode, shape || 'day', weather || 'clear')
      .map((r) => r.name);

    // 1. Sandals are a walking/hiking choice. Cycling never had them (its own
    //    shoes row at every band); running did, which is the report.
    for (const act of ['running', 'cycling']) {
      for (const band of ['range15_18', 'gt18']) {
        assert.ok(!names('Clothing', band, act, 'recommended').includes('Trail Sandals'),
          `no trail sandals for a ${act} trip at ${band} (the user report)`);
      }
    }
    assert.ok(names('Clothing', 'gt18', 'hiking', 'recommended').includes('Trail Sandals'),
      '…and a hiker is still offered them — the split is per activity, not a removal');
    assert.ok(names('Clothing', 'gt18', 'walking' in {} ? 'walking' : 'walk', 'recommended').includes('Trail Sandals'),
      '…as is a walker');

    // 2. Each sport names its own garment, and does not inherit another sport's.
    assert.ok(names('Clothing', 'gt18', 'running', 'recommended').includes('Running Tee')
      && names('Clothing', 'gt18', 'running', 'recommended').includes('Running Shorts')
      && names('Clothing', 'gt18', 'running', 'recommended').includes('Running Cap'),
      'a hot run is answered with running clothes (tee, shorts, cap)');
    assert.ok(!names('Clothing', 'gt18', 'running', 'recommended').includes('Sun Hoody'),
      '…and not with the hiking sun hoody it used to inherit');
    assert.ok(!names('Clothing', 'gt18', 'walk', 'recommended').includes('Running Tee')
      && !names('Clothing', 'gt18', 'hiking', 'recommended').includes('Running Shorts'),
      'the running rows do not leak back into walking or hiking');
    assert.ok(names('Clothing', 'gt18', 'cycling', 'recommended').includes('Cycling Jersey')
      && names('Clothing', 'gt18', 'cycling', 'recommended').includes('Padded Cycling Shorts'),
      'cycling keeps its own set at the hot bands too');
    assert.ok(names('Clothing', 'range5_8', 'running', 'recommended').includes('Running Tights')
      && !names('Clothing', 'range5_8', 'running', 'recommended').includes('Running Shorts'),
      'a cool run is answered with tights, not shorts — the temp axis still grades');

    // 3. The hot windbreaker: offered in Recommended, in every weather, and
    //    ABOVE 15 °C only (below that the Rain Shell is the shell).
    for (const act of ['walk', 'hiking', 'running']) {
      for (const band of ['range15_18', 'gt18']) {
        assert.ok(names('Clothing', band, act, 'recommended').includes('Packable Windbreaker'),
          `a ${band} ${act} trip is offered a windbreaker "just in case" (Recommended)`);
      }
    }
    assert.ok(!names('Clothing', 'range12_15', 'hiking', 'recommended').includes('Packable Windbreaker'),
      '…and NOT at 12–15 °C, where the Rain Shell is already the shell layer\'s answer');
    assert.ok(!names('Clothing', 'gt18', 'cycling', 'recommended').includes('Packable Windbreaker'),
      'cycling is not offered the foot row — it has its own windbreaker, which now reaches the hot bands');
    assert.ok(names('Clothing', 'gt18', 'cycling', 'recommended').includes('Cycling Windbreaker'),
      '…and does get the cycling one');

    // It is a JUST-IN-CASE plan layer, not a requirement (user decision): the
    // ladder carries it at the two hot bands in RECOMMENDED ONLY, at TIER
    // OPTIONAL, with reason 'optional' — so it is in the plan (which is what both
    // surfaces paint), it is not required, and Ultralight's plan does not contain
    // it at all. `tier` is the only place that says OPTIONAL, `reasons` names the
    // trigger, and a cell's "why" note has to be able to say "just in case".
    {
      const hot = k.requiredLayersForMode('Clothing', 'gt18', 'clear', 'recommended', 'day');
      // TWO LISTS, and that is the whole point. The layer is OFFERED (so the
      // suggestion has a renderable home) and it is NOT REQUIRED (so nothing
      // counts it). It used to be pushed onto `req` with reason 'optional',
      // which is how a five-requirement trip reported "covered — 6/6 layers"
      // and how the readiness gauge scored a just-in-case 180 g windbreaker as
      // coverage the user was missing.
      assert.equal(hot.req.indexOf('shell'), -1,
        'a hot clear trip does NOT REQUIRE a shell — `req` is what the trip needs, and it needs five layers');
      assert.equal(hot.optional.length === 1 && hot.optional[0] === 'shell', true,
        'it is OFFERED instead, in its own list, which is what gives the suggestion a renderable home');
      assert.equal(hot.optionalTiers.shell, k.TIER.OPTIONAL,
        '…at TIER OPTIONAL in the engine\'s own projection, so no reader can invent a severity');
      assert.equal(hot.reasons.shell, undefined,
        '…and it carries no `reasons` entry, because nothing ASKED for it');
      const mild = k.requiredLayersForMode('Clothing', 'range12_15', 'clear', 'recommended', 'day');
      assert.equal(mild.optional.indexOf('shell'), -1,
        'and it does not leak below the hot bands (12–15 °C still has the Rain Shell as its own answer)');
      const ultra = k.requiredLayersForMode('Clothing', 'gt18', 'clear', 'ultralight', 'day');
      assert.equal(ultra.optional.indexOf('shell'), -1,
        'ULTRALIGHT IS NOT OFFERED IT AT ALL — the policy is keyed on the mode, which is what keeps "ultralight is the floor" true');
      // A layer that IS required is never re-declared as an offer: a snowy
      // 15 °C trip needs a shell, and it must be counted once, as a
      // requirement, with the weather's own reason.
      const snow = k.requiredLayersForMode('Clothing', 'range15_18', 'snow', 'recommended', 'day');
      assert.equal(snow.req.indexOf('shell') !== -1, true, 'a snowy 15 °C trip REQUIRES a shell');
      assert.equal(snow.optional.indexOf('shell'), -1,
        '…and does not also offer it — one layer, one list, one count');
      assert.equal(snow.reasons.shell, 'weather', '…keeping the weather as the reason it is there');
      // The band ladder itself is untouched: the same six roles as before, and the
      // ladder's own per-band spec has not moved.
      assert.equal(JSON.stringify(k.requiredLayers('Clothing', 'gt18').req),
        JSON.stringify(['active', 'bottom', 'shoes', 'socks', 'acc']),
        'the BAND ladder is unchanged — the just-in-case layer is the mode\'s, and it is additive');
    }

    // 4. ULTRALIGHT IS THE FLOOR, in TWO halves, and the second is the one the
    //    first cannot see.
    //
    //    (a) SUBSET: Ultralight never offers something Recommended does not.
    //        This is the "fewer items as possible" half.
    //
    //    (b) NO GATED ROW LEAKS: a row whose `strategies` name Recommended and
    //        not Ultralight is not offered in Ultralight. The subset half
    //        CANNOT see this: an un-gated row is in BOTH sets, so deleting its
    //        `strategies` leaves `ultra ⊆ rec` true while handing the ultralight
    //        pack a layer the mode was asked to decline. Measured: the mutant
    //        below (the `strategies` key removed from the windbreaker) passes the
    //        subset assertion and fails this one.
    const rowByName = {};
    for (const cat of Object.keys(k.SUGGEST)) {
      for (const row of k.SUGGEST[cat]) rowByName[row.name] = row;
    }
    const gatedToRecommended = Object.keys(rowByName).filter((name) => {
      const st = rowByName[name].strategies;
      return Array.isArray(st) && st.length && st.indexOf('ultralight') === -1;
    });
    assert.ok(gatedToRecommended.indexOf('Packable Windbreaker') !== -1,
      'the windbreaker IS declared Recommended-only in the catalog (the gate under test)');
    let subsetChecked = 0;
    let leakChecked = 0;
    // The canonical activity ids, read from the engine rather than listed here:
    // `ACT_ID_LABELS` is the vocabulary, and a hand-typed list would quietly
    // sweep an id that does not exist (`climbing` normalizes but is not an
    // activity the app offers) while missing one that does.
    const activityIds = Object.keys(k.ACT_ID_LABELS || {});
    for (const act of activityIds) {
      for (const band of k.TEMPS.map((t) => t.key)) {
        for (const weather of ['clear', 'rain', 'wind', 'snow']) {
          const rec = new Set(names('Clothing', band, act, 'recommended', 'day', weather));
          const ultra = names('Clothing', band, act, 'ultralight', 'day', weather);
          subsetChecked++;
          // AMENDED (user request: "let's have a few more elements that are
          // ultralight … a more expensive and lighter version of some elements we
          // have"). The subset rule now admits the mode's OWN rows — a row that
          // declares `strategies: ['ultralight']`, which is how the catalog has
          // always carried UL Storm Pants / UL Storm Boots / the cold-soak jar.
          // Everything else must still be a row Recommended already offers, so a
          // stray un-gated addition remains a failure. The UL rows' weight
          // relationship — the only reason they exist — is pinned just below.
          const isUlOwnRow = (n) => {
            const st = rowByName[n] && rowByName[n].strategies;
            return Array.isArray(st) && st.indexOf('ultralight') !== -1;
          };
          const extra = ultra.filter((n) => !rec.has(n) && !isUlOwnRow(n));
          assert.equal(extra.length, 0,
            `ultralight offers nothing Recommended does not, beyond its own UL rows (${act} ${band} ${weather}: ${JSON.stringify(extra)})`);
          const leaked = ultra.filter((n) => gatedToRecommended.indexOf(n) !== -1);
          leakChecked++;
          assert.equal(leaked.length, 0,
            `a Recommended-only row is never offered in ultralight (${act} ${band} ${weather}: ${JSON.stringify(leaked)})`);
        }
      }
    }
    // …and every UL-only row is LIGHTER than the ordinary row it sits beside.
    // That is the whole point of the pair the user asked for ("a more expensive
    // and lighter version of some elements we have"): if a UL variant ever came
    // out heavier than the garment it replaces, the mode would be lying about
    // what it buys.
    const wtOf = (r) => parseFloat(String((r && r.wt) || ''));
    [['UL Softshell', 'Softshell'], ['UL Rain Shell', 'Rain Shell'],
      ['UL Down Jacket', 'Down Jacket'], ['UL Insulated Pants', 'Insulated Pants']].forEach((pair) => {
      const ul = rowByName[pair[0]];
      const std = rowByName[pair[1]];
      assert.ok(ul && std, 'the UL row and the ordinary row it improves on both exist (' + pair[0] + ')');
      assert.ok(Number.isFinite(wtOf(ul)) && Number.isFinite(wtOf(std)) && wtOf(ul) < wtOf(std),
        pair[0] + ' is lighter than ' + pair[1] + ' (' + (ul && ul.wt) + ' vs ' + (std && std.wt) + ')');
    });
    // …and the lighter row is a LESS WARM row, not the same garment in lighter
    // fabric. A UL row may only cover bands its ordinary twin already covers,
    // and it must give up the freezing band: a 310 g down jacket is a 0–5 °C
    // static layer, so below zero the ordinary 450 g row is the answer in BOTH
    // modes. Pinned because copying the ordinary row's `temp` array is exactly
    // how the catalogue claimed two very different jackets for `<0°C · 0–1°C`.
    [['UL Softshell', 'Softshell'], ['UL Down Jacket', 'Down Jacket'],
      ['UL Insulated Pants', 'Insulated Pants']].forEach((pair) => {
      const ul = rowByName[pair[0]];
      const std = rowByName[pair[1]];
      assert.ok(ul && std, 'both rows exist for the warmth comparison (' + pair[0] + ')');
      assert.equal(ul.temp.indexOf('lt0'), -1,
        pair[0] + ' does not claim the below-zero band — the ordinary row owns it');
      assert.equal(std.temp.indexOf('lt0') !== -1, true,
        pair[1] + ' still answers the below-zero band the UL row gave up');
      assert.ok(k.TEMP_IDX[ul.temp[0]] > k.TEMP_IDX[std.temp[0]],
        pair[0] + ' starts at a WARMER band than ' + pair[1] + ' (' + ul.temp[0] + ' vs ' + std.temp[0] + ')');
    });
    // …and a UL row NEVER covers everything its ordinary twin covers. Full
    // coverage at a lower weight is exactly what the closet's duplicate view
    // offers to sell the heavy item on (user report 2026-11: "UL Rain Shell 220 g
    // vs Rain Shell 450 g — sell the 450 g"); a lighter garment is less warm,
    // dearer and less durable, so it gives up the band the heavy row is for.
    const bandCovers = (outer, inner) => outer.indexOf('any') !== -1
      || inner.every((b) => outer.indexOf(b) !== -1);
    [['UL Rain Shell', 'Rain Shell'], ['UL Storm Pants', 'Storm Pants'],
      ['UL Storm Boots', 'Storm Boots'], ['UL Trail Runners', 'Trail Running Shoes']].forEach((pair) => {
      const ul = rowByName[pair[0]];
      const std = rowByName[pair[1]];
      assert.ok(ul && std, 'both rows exist for the coverage comparison (' + pair[0] + ')');
      assert.ok(k.wtNum(ul) < k.wtNum(std), pair[0] + ' is the lighter garment');
      assert.equal(bandCovers(ul.temp, std.temp), false,
        pair[0] + ' cannot stand in for every band ' + pair[1] + ' covers ('
          + JSON.stringify(ul.temp) + ' vs ' + JSON.stringify(std.temp) + ')');
    });
    // The two windbreakers are not the same garment twice: the ordinary shell
    // carries every band, the packable one is the hot-weather just-in-case
    // layer — and it is now 110 g against 250 g, so the pair cannot be offered
    // as a 180 g "saving" on a 180 g item.
    assert.ok(k.wtNum(rowByName['Windbreaker']) > k.wtNum(rowByName['Packable Windbreaker']),
      'the ordinary windbreaker is heavier than the packable one ('
        + rowByName['Windbreaker'].wt + ' vs ' + rowByName['Packable Windbreaker'].wt + ')');
    // The mode split the warmth grading exists for: below zero Ultralight is
    // answered by the ordinary jacket, and at 0–2 °C it is answered by its own
    // lighter one.
    const staticPick = (band, mode) => {
      const rows = k.suggestFor('Clothing', band, 'hiking', mode, 'day', 'clear')
        .filter((r) => r.layer === 'static');
      const pick = k.pickLayerItem(rows, mode);
      return pick ? pick.name : null;
    };
    assert.equal(staticPick('lt0', 'recommended'), 'Down Jacket', 'Recommended answers <0 °C with the ordinary jacket');
    assert.equal(staticPick('lt0', 'ultralight'), 'Down Jacket',
      '…and so does Ultralight, because its lighter jacket is not rated below zero');
    assert.equal(staticPick('range0_2', 'recommended'), 'Down Jacket', 'Recommended answers 0–2 °C with the ordinary jacket');
    assert.equal(staticPick('range0_2', 'ultralight'), 'UL Down Jacket',
      'Ultralight answers 0–2 °C with its own lighter jacket — the mode difference the grading buys');
    // Sleep clothing grades the same way: the WARMER (heavier) garment answers
    // the COLDER night. The two pairs were inverted in the catalogue.
    const sleepRow = (n) => rowByName[n];
    assert.ok(sleepRow('Thermal Sleep Top').temp.indexOf('lt0') !== -1
      && sleepRow('Merino Sleep Top').temp.indexOf('lt0') === -1,
      'the 195 g thermal sleep top answers the freezing bands, not the 160 g merino one');
    assert.ok(sleepRow('Thermal Sleep Leggings').temp.indexOf('lt0') !== -1
      && sleepRow('Sleep Leggings').temp.indexOf('lt0') === -1,
      'the 160 g thermal sleep leggings answer the freezing bands, not the 140 g pair');

    assert.equal(subsetChecked, activityIds.length * k.TEMPS.length * 4,
      `the ultralight floor was measured across ${subsetChecked} activity × band × weather combinations`);
    assert.equal(leakChecked, subsetChecked,
      '…and the gate half was measured on the same grid, not on one case');
    assert.equal(activityIds.length, 4,
      '…over the four activities the engine labels (walk, hike, run, cycle)');

    // …and the two mode-specific rows are the whole of the difference, so the
    // subset is not passing because the modes are identical.
    const gatedBands = k.TEMPS.map((t) => t.key).filter((b) =>
      names('Clothing', b, 'hiking', 'recommended').includes('Packable Windbreaker')
      && !names('Clothing', b, 'hiking', 'ultralight').includes('Packable Windbreaker'));
    // Two bands: the warm band (17–20 °C) and the hot band (21 °C+). The gate
    // is still exact — every OTHER band is excluded, which is what this asserts.
    assert.equal(JSON.stringify(gatedBands), JSON.stringify(['range15_18', 'gt18']),
      'the windbreaker is the Recommended-only row, gated at exactly the warm bands it was asked for');

    // 5. NO ROW IS DEAD. Every catalog row must be renderable by SOME input: a
    //    typo in an `act` token (`runing`) or a `temp` band that does not exist
    //    is otherwise a recommendation the app publishes and never shows — the
    //    exact class of defect the carry rows lived in, and the reason this
    //    check is here rather than in the parity gate's absence half (that half
    //    asks about REQUIRED layers; this asks about every row).
    // The activity vocabulary is `ACT_ID_LABELS` (there is no `ACTS` array on the
    // engine — reading one would make every row look dead, which is precisely the
    // false green this check must not have).
    const acts = Object.keys(k.ACT_ID_LABELS || {});
    // A row can now be gated on a WEATHER READING rather than a band (the sun
    // gate on the eye-protection row), so an input that states one belongs in
    // this sweep: the question is "is every row reachable by SOME input", and a
    // UV index is an input the pack really passes. Without it the row would be
    // reported dead while being exactly as reachable as the app makes it.
    const weathers = ['clear', 'rain', 'wind', 'snow', { rainPercent: 70 }, { windKmh: 45 },
      { rainPercent: 0, windKmh: 0, uvi: ENGINE_FIXTURE.weatherTriggers.thresholds.uv.sunscreenMinUvi }];
    const dead = [];
    let rowCount = 0;
    for (const cat of Object.keys(k.SUGGEST)) {
      for (const row of k.SUGGEST[cat]) {
        rowCount++;
        let reachable = false;
        for (const mode of ['recommended', 'ultralight']) {
          if (reachable) break;
          for (const band of k.TEMPS.map((t) => t.key)) {
            for (const act of acts) {
              for (const shape of ['day', 'overnight', 'multi']) {
                for (const weather of weathers) {
                  if (k.suggestFor(cat, band, act, mode, shape, weather).some((r) => r.name === row.name)) {
                    reachable = true; break;
                  }
                }
                if (reachable) break;
              }
              if (reachable) break;
            }
            if (reachable) break;
          }
        }
        if (!reachable) dead.push(cat + ' :: ' + row.name);
      }
    }
    assert.equal(dead.length, 0,
      `every one of the ${rowCount} catalog rows is renderable by some mode × band × activity × shape × weather (dead: ${JSON.stringify(dead)})`);

    // 5b. EVERY required layer, EVERY sport. The two holes this series found
    //     were both of this class and neither was visible to the panel sweep
    //     (it mounts ONE activity): taking `running` off the sandals row left
    //     `shoes` — required at every band — with no pick above 12 °C, and the
    //     cycling set answered headwear only in the heat, so a 0 °C ride had
    //     nothing for a required role. Asserted here over the whole grid, and
    //     `audit:gear-parity` fails on the same question engine-side
    //     (`activityCoverageHoles`).
    {
      let holes = [];
      let plans = 0;
      for (const act of Object.keys(k.ACT_ID_LABELS || {})) {
        for (const band of k.TEMPS.map((t) => t.key)) {
          for (const weather of ['clear', 'rain', 'wind', 'snow']) {
            for (const mode of ['recommended', 'ultralight']) {
              for (const shape of ['day', 'overnight', 'multi']) {
                const plan = k.strategyPlan(mode, { tempKey: band, activity: act, shape, weather });
                plans++;
                for (const cat of Object.keys(plan.categories || {})) {
                  const entry = plan.categories[cat];
                  if (!entry || entry.inShape === false) continue;
                  const answerable = new Set((entry.suggestions || []).map((r) => r.layer));
                  for (const layer of (entry.required && entry.required.req) || []) {
                    if (!answerable.has(layer)) holes.push(mode + ' ' + cat + '/' + act + '/' + layer + '@' + band);
                  }
                }
              }
            }
          }
        }
      }
      assert.equal(holes.length, 0,
        `every required layer has a catalog answer across ${plans} plans — a role the plan asks for and the catalog cannot suggest is a hole, not a suggestion (${JSON.stringify(holes.slice(0, 6))})`);
      assert.ok(plans >= 4 * k.TEMPS.length * 4 * 2 * 3,
        'the sweep covered every activity × band × weather × mode × shape, not a sample');
    }

    // 6. THE ACTIVITY AXIS IS TOTAL. `act: [...]` is an equality filter, so a
    //    token the engine cannot resolve reaches the catalog as itself and
    //    matches only the `act: ['any']` rows. Measured before the fix: a
    //    `fastpacking` trip — the app's OWN documented alias for running, and the
    //    word the user report used — got ONE clothing row against a six-layer
    //    ladder, with no error anywhere. Two things make that impossible now: the
    //    alias table is complete against the fixture, and the catalog seam is
    //    total by construction.
    {
      // (a) every alias the FIXTURE declares resolves to its activity. The
      // fixture is the vocabulary's source of truth; a table that is a subset of
      //     it is a table with missing catalogs.
      const declared = [];
      for (const a of ENGINE_FIXTURE.activities) {
        declared.push(a.id);
        for (const alias of a.aliases || []) declared.push(alias);
      }
      // The property is COMPLETENESS OF THE TABLE, not "every activity has rows":
      // an unmapped token passes through `normActivityId` as itself, which is
      // the defect. A mapped token lands on an id the engine KNOWS — the four it
      // has catalog rows for, plus the two it deliberately answers as the foot
      // family (camping, climbing).
      const KNOWN = new Set([...Object.keys(k.ACT_ID_LABELS || {}), 'camping', 'climbing']);
      const unresolved = declared.filter((token) => !KNOWN.has(k.normActivityId(token)));
      assert.deepEqual(unresolved, [],
        `every declared activity + alias maps to a KNOWN activity id — an unmapped token reaches the catalog as itself (unresolved: ${JSON.stringify(unresolved)})`);
      assert.equal(declared.length >= 24, true,
        `…and the fixture's vocabulary really is that wide (${declared.length} tokens), so the table is measured against the full set`);

      // (b) the mapping is TOTAL: no input at all produces an empty clothing
      //     column. This is the half a table cannot assert — it is about what
      //     happens to a value nobody wrote down.
      const junk = ['fastpacking', 'bogus', '', '   ', 'zzz9', 'hiking,cycling', 'trail running',
        'FASTPACKING', 'Camping', 'Climbing', 'unknown-activity', '0', 'null', 'undefined'];
      const collapsed = [];
      for (const token of junk) {
        for (const band of ['lt0', 'range8_12', 'gt18']) {
          if (k.suggestFor('Clothing', band, token, 'recommended', 'day', 'clear').length < 4) {
            collapsed.push(JSON.stringify(token) + '@' + band);
          }
        }
      }
      assert.deepEqual(collapsed, [],
        `no activity token — declared, legacy, garbled or empty — can collapse the clothing catalog (collapsed: ${JSON.stringify(collapsed)})`);

      // The LABEL is still the user's word: the fallback lives on the catalog seam
      // only, so a picker or a card that says "Fastpacking" keeps saying it.
      assert.equal(k.actDisplay('fastpacking'), 'Running',
        'the label seam still names the activity the user asked for');
      assert.equal(k.actForCatalog('fastpacking'), 'running',
        'while the catalog answers for the activity that HAS rows');
      assert.equal(k.actForCatalog('climbing'), 'hiking',
        'an activity with no rows of its own answers as the foot family, not as nothing');
      assert.equal(k.actForCatalog('cycling'), 'cycling', 'a catalog-answering activity is itself');
    }

    // 7. Cycling's rain hole is closed: rain forces `shell` at every band, so a
    //    wet 10 °C ride needed a pick its own set could not fill.
    assert.ok(names('Clothing', 'range8_12', 'cycling', 'recommended', 'day', 'rain').includes('Cycling Rain Shell'),
      'a wet 10 °C ride is answered with a cycling rain shell (the required shell it had no pick for)');
    const wetRideShell = k.requiredLayersForMode('Clothing', 'range8_12', 'rain', 'recommended', 'day').req;
    assert.ok(wetRideShell.indexOf('shell') !== -1
      && names('Clothing', 'range8_12', 'cycling', 'recommended', 'day', 'rain').some((n) => /Shell|Windbreaker/.test(n)),
      '…and the required role now has a cycling answer at that band');
  }

  // ── The PHONE: one role, every mode ────────────────────────────────────────
  // The phone is a base Essentials role and it stays REQUIRED in every mode.
  // It USED to be demoted to optional in Ultralight, on the theory that a
  // demoted role is "offered, not required" — but no surface paints an OFFER
  // inside a required column, so the practical effect was that an Ultralight
  // plan showed no phone at all (user report: "I don't see recommended a mobile
  // phone"). Both modes are asserted, so a demotion creeping back in (or a
  // missing base role) fails here rather than in a screenshot.
  {
    const band = 'range8_12';
    const rec = k.requiredLayersForMode('Essentials', band, 'clear', 'recommended', 'overnight', 'any');
    const ult = k.requiredLayersForMode('Essentials', band, 'clear', 'ultralight', 'overnight', 'any');
    assert.ok(rec.req.includes('phone'), 'Recommended REQUIRES the phone role');
    assert.ok(!rec.optional.includes('phone'), '…and does not also offer it as optional (one role, one answer)');
    assert.ok(ult.req.includes('phone'), 'Ultralight REQUIRES the phone too — it is navigation and emergency contact on every trip');
    assert.ok(!ult.optional.includes('phone'), '…and does not ALSO offer it as optional (one role, one answer)');
    // Every OTHER Essentials role survives too: a mode policy that removed more
    // than it declared would be a much quieter bug.
    for (const layer of ['nav', 'first', 'sun', 'repair']) {
      assert.ok(ult.req.includes(layer), `Ultralight still requires ${layer}`);
    }

    // The catalogue answers the role in BOTH modes, or Ultralight would offer a
    // role nothing can fill.
    for (const mode of ['recommended', 'ultralight']) {
      const picks = k.suggestFor('Essentials', band, 'any', mode, 'overnight', { rainPercent: 0, windKmh: null });
      const phone = picks.filter((p) => p.layer === 'phone');
      assert.equal(phone.length, 1, `${mode}: the catalog answers the phone role with exactly one pick`);
      assert.equal(phone[0].name, 'Mobile Phone', `${mode}: and it is the Mobile Phone`);
      assert.equal(phone[0].recommended, true, `${mode}: the pick carries the definitive-answer flag`);
      assert.ok(picks.some((p) => p.layer === 'nav'), `${mode}: the map is still answered too — two roles, not one replaced`);
    }

    // A DAY trip keeps it: the demotion is keyed on the MODE, never on the
    // shape (the same rule the day `light` trim follows).
    const day = k.requiredLayersForMode('Essentials', band, 'clear', 'recommended', 'day', 'any');
    assert.ok(day.req.includes('phone'), 'a day trip still requires the phone — the tier is mode-scoped, not shape-scoped');

    // The weight estimate resolves through BOTH paths the engine offers, so an
    // owned phone the pack has never seen still weighs like the catalog row.
    assert.equal(k.estimatedWeight('Mobile Phone'), 220, 'the catalog answers the estimate by name');
    assert.equal(k.estimatedWeight('an unnamed thing', 'phone'), 220, 'and the layer estimate answers it otherwise');

    // An OWNED phone must be able to COVER the role, or the closet's own phone
    // would leave the pack still asking for one. `layerFor` reads the category
    // as its SECOND argument (the first is the item) — pass it, or the call
    // quietly classifies against no category and answers '' for everything,
    // which is a test that proves nothing.
    assert.equal(k.layerFor({ name: 'iPhone 15' }, 'Essentials'), 'phone',
      'an owned iPhone classifies into the phone role');
    // POLES is its own Essentials role, and the keyword sweep must not match
    // 'light' inside a word: 'Ultralight Carbon Trekking Poles' used to classify
    // as a headlamp because its NAME contains 'light' (user report 2026-11-25).
    assert.equal(k.layerFor({ name: 'Ultralight Carbon Trekking Poles', subcategory: 'Essentials>Poles' }, 'Essentials'), 'poles',
      'trekking poles filed as poles stay poles');
    assert.equal(k.layerFor({ name: 'Ultralight Carbon Trekking Poles' }, 'Essentials'), 'poles',
      'and the name alone classifies them as poles, not a headlamp');
    assert.equal(k.layerFor({ name: 'Mobile Phone' }, 'Essentials'), 'phone',
      '…and so does a phone named in full');
    // …and the new keywords did not STEAL a neighbouring role. `nav` owns the
    // GPS words, `light` the lamp ones: a phone keyword list that matched 'map'
    // would quietly move every map and compass into the phone column.
    assert.equal(k.layerFor({ name: 'Map & Compass' }, 'Essentials'), 'nav',
      'the map is still classified as navigation, not as a phone');
    assert.equal(k.layerFor({ name: 'GPS Device' }, 'Essentials'), 'nav',
      '…and so is a GPS');
    assert.equal(k.layerFor({ name: 'Headlamp' }, 'Essentials'), 'light',
      '…and the headlamp is still a headlamp');
  }

  // ── SUN-ONLY OWNED GEAR: the owned half of the catalog's `sunOnly` gate ────
  // An owned pair of sunglasses classifies into the always-required `acc`
  // role, so without this predicate a cold, clear trip that states no UV was
  // still told to pack them (user report: "the app is still recommending me
  // sunglasses"). The predicate is the SAME name rule the catalog row's
  // `sunOnly` flag stands for, kept in one place so the two halves — the
  // catalog gate in `suggestFor` and the owned gate at every surface that
  // paints closet gear — cannot drift apart. It is deliberately NARROW:
  // goggles / "eye protection" are the `eyewear` role, which the ladder only
  // requires while the sun fires, not a sun-only ACCESSORY.
  assert.equal(typeof k.isSunOnlyItem, 'function', 'GearKit exports the sun-only owned-item predicate');
  for (const name of ['Sunglasses', 'sunglasses', 'Sun Shades', 'Polarized Sunglasses']) {
    assert.equal(k.isSunOnlyItem({ name }), true, `"${name}" is a sun-only owned item`);
  }
  for (const name of ['Beanie', 'Sun Hat', 'Buff', 'Goggles', 'Glacier Glasses', 'Sunscreen', '']) {
    assert.equal(k.isSunOnlyItem({ name }), false, `"${name}" is NOT a sun-only owned item`);
  }

  // ── The day's DARK WINDOW (user request: "if detecting starting the trip or
  // finishing when it is dark, we need to recommend a headlamp"). The rule is
  // a CLOCK fact, not a shape fact, so it answers from the trip's own start and
  // duration against the day's sun times — and it refuses to guess.
  assert.equal(typeof k.tripDarkWindow, 'function', 'GearKit exports the dark-window rule');
  assert.equal(typeof k.readTripDarkWindow, 'function', 'and the seam-fed reader both surfaces call');
  assert.equal(typeof k.minutesToHhmm, 'function', 'and the clock formatter they print it with');

  const weather = { sunrise: '06:00', sunset: '20:00' };
  const draft = (startDate, durationHours) => ({ startDate, durationHours });

  // A pre-dawn start is dark: 04:30 is before 06:00 + the 30-minute margin.
  const preDawn = k.tripDarkWindow(draft('2026-08-01T04:30', 10), weather);
  assert.equal(preDawn.known, true, 'a start time plus sun times is a known window');
  assert.equal(preDawn.startsDark, true, '04:30 is before first light');
  assert.equal(preDawn.dark, true, 'so the trip is dark');
  assert.equal(k.minutesToHhmm(preDawn.startMin), '04:30', 'and the clock is stated as HH:MM');

  // A late finish is dark even with a civilised departure.
  const lateEnd = k.tripDarkWindow(draft('2026-08-01T10:00', 11), weather);
  assert.equal(lateEnd.startsDark, false, '10:00 is daylight');
  assert.equal(lateEnd.endsDark, true, '21:00 is after last light (20:00)');
  assert.equal(lateEnd.dark, true, 'so the trip is still dark');

  // The ordinary day trip is NOT dark — this rule adds an exception, it does not
  // tell every trip to carry a lamp.
  const ordinary = k.tripDarkWindow(draft('2026-08-01T09:00', 6), weather);
  assert.equal(ordinary.known, true, '09:00–15:00 is a known window');
  assert.equal(ordinary.dark, false, 'an ordinary day trip is not dark');

  // ABSENT IS NOT DARK: a date-only start, no duration and no sun times each
  // answer unknown instead of "dark" (the app's standing rule).
  assert.equal(k.tripDarkWindow(draft('2026-08-01', 10), weather).known, false,
    'a date-only start carries no clock, so the window is unknown');
  assert.equal(k.tripDarkWindow(draft('2026-08-01T04:30', 10), null).known, false,
    'no sun times means no dark window (a missing reading is not a negative one)');
  assert.equal(k.tripDarkWindow(draft('2026-08-01T04:30', 10), weather).endsDark, false,
    'an unstated duration cannot claim a dark finish');

  // The sun window reads every payload shape the app publishes: the flat pair,
  // a `current` block, and the provider's day list.
  for (const shape of [
    { sunrise: 1780000000, sunset: 1780050000 },
    { current: { sunrise: '06:00', sunset: '20:00' } },
    { days: [{ sunriseRaw: 1780000000, sunsetRaw: 1780050000 }] },
  ]) {
    const sun = k.sunWindowMinutes(shape);
    assert.ok(sun.sunriseMin !== null && sun.sunsetMin !== null,
      'sunWindowMinutes reads ' + JSON.stringify(Object.keys(shape)) + ' (got ' + JSON.stringify(sun) + ')');
  }

  // ── A DARK DAY TRIP ASKS FOR THE LAMP THE DAY SHAPE TRIMS ────────────────
  // User request: "if the trip starts or finished (or overnight) trip we need
  // to include a headlamp as a recommendation". The clock is a fact the LENGTH
  // cannot carry, so the trip that runs into the dark gets its own shape: the
  // day plan (no Sleep, no Shelter, no kitchen) that keeps Essentials' lamp.
  const dayShapePlan = (shape) => k.strategyPlan('recommended',
    { tempKey: 'range12_15', activity: 'hiking', shape: shape, weather: 'clear' });
  const plainDayPlan = dayShapePlan('day');
  const darkDayPlan = dayShapePlan('day-dark');
  assert.ok(!plainDayPlan.categories.Essentials.suggestions.some((s) => s.layer === 'light'),
    'a plain day trip is offered no headlamp (today’s behaviour)');
  assert.ok(plainDayPlan.categories.Essentials.required.req.indexOf('light') === -1,
    'and the ladder does not require one');
  assert.ok(darkDayPlan.categories.Essentials.suggestions.some((s) => s.layer === 'light'),
    'a day trip that runs into the dark IS offered one');
  assert.ok(darkDayPlan.categories.Essentials.required.req.indexOf('light') !== -1,
    'and the ladder keeps it, so the pack and the optimizer agree');
  assert.equal(darkDayPlan.shapeKey, 'day-dark', 'the shape is echoed back on the plan');
  assert.equal(darkDayPlan.categories.Sleep.inShape, false,
    'the dark end does not turn the day trip into a night out (no Sleep)');
  assert.equal(darkDayPlan.categories.Shelter.inShape, false, '…nor a shelter');
  assert.equal(darkDayPlan.categories['Cook & Hydration'].required.req.indexOf('stove'), -1,
    '…nor a kitchen: the inherited day trim still applies');
  assert.ok(dayShapePlan('overnight').categories.Essentials.suggestions.some((s) => s.layer === 'light'),
    'an overnight trip still gets its lamp');
  assert.equal(k.categoryInShape('Essentials', 'day-dark'), true,
    'the shape gate keeps the Essentials category');
  assert.equal(k.consumableLoad({ shape: 'day-dark', tempKey: 'range12_15', days: 1 }).days, 1,
    'a dark day is still ONE day of food and water');

  // ── Waterproof pack kit is HIKING kit ─────────────────────────────────────
  // User request: "recommend waterproof pack liner or and waterproof pack cover
  // only for hiking, and do it for walking only if it rains" + "in ultralight
  // mode do not recommend a water pack cover or waterproof pack liner, just a
  // trash bag liner should be enough".
  const packKit = (activity, mode, weather) => k
    .suggestFor('Backpack', 'range8_12', activity, mode, 'overnight', weather)
    .map((row) => row.name);
  // A DRY HIKE IS NOT OFFERED A RAIN COVER (user question 2026-12-14). The rows
  // are wet-weather kit for every activity that can be handed one.
  const dryHike = packKit('hiking', 'recommended', null);
  assert.equal(dryHike.indexOf('Waterproof Pack Liner'), -1,
    'a dry hike is not offered the waterproof pack liner');
  assert.equal(dryHike.indexOf('Waterproof Pack Cover'), -1,
    '…and never the rain cover');
  assert.ok(packKit('hiking', 'recommended', 'rain').indexOf('Waterproof Pack Cover') !== -1,
    'a wet hike is offered the cover');
  assert.equal(packKit('walk', 'recommended', null).indexOf('Waterproof Pack Liner'), -1,
    'a dry walk is not offered pack waterproofing');
  const wetWalk = packKit('walk', 'recommended', 'rain');
  assert.ok(wetWalk.indexOf('Waterproof Pack Liner') !== -1
    && wetWalk.indexOf('Waterproof Pack Cover') !== -1,
    'a wet walk is');
  assert.equal(packKit('cycling', 'recommended', 'rain').indexOf('Waterproof Pack Liner'), -1,
    'a ride is never offered it, however wet');
  const ulKit = packKit('hiking', 'ultralight', 'rain');
  assert.equal(ulKit.indexOf('Waterproof Pack Liner'), -1,
    'ultralight drops the purpose-made liner');
  assert.equal(ulKit.indexOf('Waterproof Pack Cover'), -1,
    '…and the cover');
  assert.ok(ulKit.indexOf('Trash Bag Liner') !== -1,
    'a refuse bag is the ultralight liner');
  assert.equal(packKit('hiking', 'recommended', 'rain').indexOf('Trash Bag Liner'), -1,
    'while the heavier modes keep the waterproof liner');
  // The plan may not REQUIRE a role the mode's own catalog refuses to offer.
  const heavyRain = { precipMm: 12, rainPercent: 10 };
  const ulReq = k.requiredLayersForMode('Backpack', 'range8_12', heavyRain, 'ultralight', 'overnight', 'hiking');
  const recReq = k.requiredLayersForMode('Backpack', 'range8_12', heavyRain, 'recommended', 'overnight', 'hiking');
  assert.equal(ulReq.req.indexOf('cover'), -1, 'ultralight does not require a cover');
  assert.ok(recReq.req.indexOf('cover') !== -1, 'recommended still does at critical rain');
  assert.equal(k.requiredLayersForMode('Backpack', 'range8_12', heavyRain, 'recommended', 'overnight', 'cycling').req.indexOf('liner'), -1,
    'a ride is not required to carry pack waterproofing');
  const linerRow = k.SUGGEST.Backpack.find((row) => row.name === 'Waterproof Pack Liner');
  assert.ok(linerRow && Array.isArray(linerRow.tags) && linerRow.tags.indexOf('waterproof') !== -1,
    'the waterproof rows carry the waterproof tag the seeded closet inherits');

  // Running belt (user request): a 1 L, 150 g, any-temperature carry row
  // scoped to running. It must live in the Backpack catalog (that is what
  // seeds the starter closet) and answer the running activity band.
  const beltRow = k.SUGGEST.Backpack.find((row) => row.name === 'Running Belt 1 L');
  assert.ok(beltRow, 'the starter catalog carries the running belt');
  assert.equal(beltRow.layer, 'carry', 'the belt is the running carry answer');
  assert.equal(beltRow.wt, '150 g', 'its stated weight is 150 g');
  // `.join` rather than deepEqual: the catalog lives in the harness's vm
  // realm, so its arrays fail a cross-realm prototype comparison.
  assert.equal(beltRow.temp.join(','), 'any', 'rated for any temperature');
  assert.equal(beltRow.act.join(','), 'running', 'and scoped to running');
  assert.equal(k.catalogBandsFor('Backpack', beltRow).bestForActivity, 'running',
    'the seeded closet row records running as its best-for activity');

  // ── catalogEntryForName: a LOCALIZED import name still finds its entry ──
  // The starter closet is imported under the reader's language, so a Spanish
  // owner holds 'Botines para perro' while the catalogue says 'Dog Booties'.
  // Every name→catalogue match (closet glyph, pack origin, optimizer's
  // owned-item set) goes through this one resolver.
  assert.equal(k.suggestNameKey('Dog Booties'), 'gear.suggest.dog-booties',
    'the key derivation matches the starter import\'s (one spelling, one key)');
  assert.equal(k.suggestNameKey('Waterproof Pack Liner'), 'gear.suggest.waterproof-pack-liner',
    'punctuation folds to one dash, as in the import');
  const enHit = k.catalogEntryForName('Dog Booties');
  assert.ok(enHit && enHit.entry && enHit.catKey, 'the catalogue name resolves');
  assert.equal(enHit.entry.icon, k.SUGGEST[enHit.catKey].find((r) => r.name === 'Dog Booties').icon,
    'and carries the row the closet glyph needs');
  assert.equal(k.catalogEntryForName(' dog booties '), enHit, 'trim + case fold like every other name match');
  assert.equal(k.catalogEntryForName('Booties'), null, 'a fragment is not an exact match');
  assert.equal(k.catalogEntryForName('Booties', { prefix: true }), null,
    'prefix mode matches from the START of the row name, not anywhere in it');
  assert.equal(k.catalogEntryForName('Rain Shell (Waterproof Jacket)', { prefix: true }), k.catalogEntryForName('Rain Shell') || k.catalogEntryForName('Rain Shell (Waterproof Jacket)'),
    'the pack\'s decorated picks still resolve through prefix mode');

  const es = loadKit({ globalT: (key) => (key === 'gear.suggest.dog-booties' ? 'Botines para perro' : key) });
  const esHit = es.catalogEntryForName('Botines para perro');
  assert.ok(esHit && esHit.entry && esHit.entry.icon,
    'the Spanish name the starter import stored resolves to the same catalogue row');
  assert.equal(esHit.entry.name, 'Dog Booties', 'and it is the catalogue row, not a copy');
  assert.equal(es.catalogEntryForName('Dog Booties').entry.name, esHit.entry.name,
    'so the optimizer recognises an owned row and will not offer it as a purchase');
  assert.equal(es.catalogEntryForName('Nope'), null, 'an unknown name still falls through (no invented match)');

  console.log(`GearKit.tests.js → ${Object.keys(k).length} exports OK (vocabulary + strategy-plan + dark-window contract verified)`);
}

run();

// ── Every starter-catalogue row is translatable in BOTH locales ───────────
// The starter closet is imported under the name the reader SEES, resolved by
// `suggestNameKey(name)` → `gear.suggest.<slug>`. A catalogue row added
// without a dict entry is therefore imported in ENGLISH in every locale —
// which is what left 'Trash Bag Liner', 'Waterproof Pack Cover' and the whole
// Essentials block in English in a Spanish closet (user report 2026-11-28).
// The two values must also differ: a Spanish entry that repeats the English
// text translates nothing.
(async function catalogueNamesAreTranslatable() {
  const dictMod = await import('../../js/i18n-dict.mjs');
  const dict = dictMod.i18nDict || dictMod.default;
  const k = loadKit();
  const has = (block, key) => Object.prototype.hasOwnProperty.call(block, key);
  const missing = [];
  const untranslated = [];
  Object.keys(k.SUGGEST).forEach((catKey) => {
    (k.SUGGEST[catKey] || []).forEach((row) => {
      const key = k.suggestNameKey(row.name);
      if (!key) return;
      if (!has(dict.en, key) || !has(dict.es, key)) { missing.push(row.name + ' → ' + key); return; }
      if (dict.es[key] === dict.en[key]) untranslated.push(key);
    });
  });
  assert.deepEqual(missing, [],
    'every catalogue row needs an en AND es gear.suggest.* key, or the starter import stays English: '
    + missing.join(' | '));
  assert.deepEqual(untranslated, [],
    'a Spanish name key must not repeat the English text: ' + untranslated.join(', '));
  console.log(`GearKit.tests.js → starter catalogue: every row has an en+es name key (${Object.keys(k.SUGGEST).length} categories)`);
})().catch((err) => { console.error(err); process.exitCode = 1; });

// ── HEAD AND NECK ARE TWO RECOMMENDATIONS AT 5–8 °C ─────────────────────────
// User direction 2026-12-02: "in recommendation mode (gear optimizer and gear
// engine) should recommend neck and head gear items for under 5-8º degrees
// (including that range too)". Two things had to be true: the catalogue rates
// the beanie at 5–8 (it stopped at 2–5), and the one-per-role projection groups
// the `acc` layer by the taxonomy's Head/Neck filing (one group kept one
// accessory and left the other column empty).
(function () {
  const kit = loadKit();
  const accNames = (band) => kit.suggestFor('Clothing', band, 'hiking', 'recommended', 'day', {})
    .filter((row) => row.layer === 'acc').map((row) => row.name);
  const at58 = accNames('range5_8');
  assert.ok(at58.indexOf('Warm Beanie') !== -1,
    'the head role is recommended at 5–8 °C (got ' + JSON.stringify(at58) + ')');
  assert.ok(at58.indexOf('Buff / Neck Gaiter') !== -1,
    'and the neck role beside it (got ' + JSON.stringify(at58) + ')');
  assert.equal(accNames('range8_12').indexOf('Warm Beanie'), -1,
    '9–12 °C keeps the neck answer and drops the beanie — the ask covers 5–8, not 8–12');
  // Cycling has its own beanie/buff pair; the buff must cover every band its
  // beanie does, or the coldest rows get a hat with no neck answer.
  const cycCold = kit.suggestFor('Clothing', 'lt0', 'cycling', 'recommended', 'day', {})
    .filter((row) => row.layer === 'acc').map((row) => row.name);
  assert.ok(cycCold.indexOf('Cycling Beanie') !== -1 && cycCold.indexOf('Cycling Buff') !== -1,
    'a sub-zero cycling trip gets both (got ' + JSON.stringify(cycCold) + ')');

  // The projection the optimizer and the pack both read keeps one row per ROLE:
  // with the taxonomy bridge, Head and Neck are two roles and both survive.
  const txSource = fs.readFileSync(path.join(__dirname, 'GearTaxonomy.mjs'), 'utf8')
    .replace(/^\s*export\s+[^;]+;\s*$/gm, '');
  const txWindow = { window: null, console };
  txWindow.window = txWindow;
  const txSandbox = { window: txWindow, console };
  vm.createContext(txSandbox);
  vm.runInContext(txSource, txSandbox, { filename: 'GearTaxonomy.mjs' });
  const bridged = loadKit({ GearTaxonomy: txWindow.GearTaxonomy });
  const picked = bridged.selectStrategyItems({
    mode: 'recommended', tempKey: 'range5_8', activity: 'hiking', shape: 'day',
    closetItems: bridged.suggestFor('Clothing', 'range5_8', 'hiking', 'recommended', 'day', {}),
  }).filter((row) => row.layer === 'acc').map((row) => row.name).sort();
  assert.equal(JSON.stringify(picked), JSON.stringify(['Buff / Neck Gaiter', 'Warm Beanie']),
    'the one-per-role projection keeps BOTH accessories (got ' + JSON.stringify(picked) + ')');
  console.log('GearKit.tests.js → 5–8 °C recommends a head AND a neck item, and the projection keeps both');
})();

// ── THE COMPLETE CATALOGUE ANSWER (SIMULATOR OFF) ──────────────────────────
// User direction 2026-12-02: "if live simulator is disabled, we need to show
// ALL the recommendations. the live simulator is just a filter." `suggestFor`
// answers ONE band × ONE activity, and it reads band 'any' as the literal
// any-temperature AXIS — so a surface with no scenario to project lost every
// band-rated row, and the hiking default lost the activity-specific ones (the
// Pack row answered with the daypack instead of the running belt).
// `suggestForComplete` is the union over both axes, and it must stay a UNION:
// every engine gate (shape, mode, weather) still applies inside it.
(function () {
  const kit = loadKit();
  const names = (rows) => rows.map((row) => row.name);
  const oneBand = names(kit.suggestFor('Backpack', 'any', 'hiking', 'recommended', 'day', {}, { completeCatalog: true })
    .filter((row) => row.layer === 'carry'));
  assert.equal(JSON.stringify(oneBand), JSON.stringify(['Daypack 20–25 L']),
    'one band + the hiking default answers the Pack role with the daypack alone (got ' + JSON.stringify(oneBand) + ')');
  const all = names(kit.suggestForComplete('Backpack', 'hiking', 'recommended', 'day', '', { completeCatalog: true }));
  assert.ok(all.indexOf('Daypack 20–25 L') !== -1 && all.indexOf('Running Belt 1 L') !== -1,
    'the complete answer keeps the daypack AND the running belt (got ' + JSON.stringify(all) + ')');
  // The band axis is walked for real: a row rated only for one band is in.
  const clothing = names(kit.suggestForComplete('Clothing', 'hiking', 'recommended', 'day', '', { completeCatalog: true }));
  assert.ok(clothing.indexOf('Warm Beanie') !== -1 && clothing.indexOf('Trail Pants') !== -1,
    'band-rated rows survive the union (got ' + JSON.stringify(clothing) + ')');
  // …and the SHAPE axis is walked for the ROW gate: a catalog row that names
  // the trip needing it (`Backpack 45–65 L` is `shapes: ['overnight']`) is a
  // recommendation this surface has no trip to rule out, so it is in the
  // complete answer beside the daypack. One band + one activity still answers
  // with the daypack alone (pinned above), and the ROLE trim below stays the
  // trip's — the two halves are different questions.
  assert.ok(all.indexOf('Backpack 45–65 L') !== -1,
    'the overnight pack is in the complete answer (got ' + JSON.stringify(all) + ')');
  assert.equal(names(kit.suggestForComplete('Clothing', 'hiking', 'recommended', 'day', '', { completeCatalog: true }))
    .indexOf('Light Fleece / Grid Layer') !== -1, true,
    'and so is the overnight-only fleece, in the category that carries it');
  // …and the SHAPE is not a simulator filter, so it keeps trimming: a day
  // fastpack still carries no kitchen, and its stove/cookware stay out.
  const dayKitchen = kit.suggestForComplete('Cook & Hydration', 'hiking', 'recommended', 'day', '', { completeCatalog: true });
  const nightKitchen = kit.suggestForComplete('Cook & Hydration', 'hiking', 'recommended', 'overnight', '', { completeCatalog: true });
  assert.equal(dayKitchen.filter((row) => row.layer === 'stove').length, 0,
    'the day shape still trims the stove from the complete answer');
  assert.ok(nightKitchen.filter((row) => row.layer === 'stove').length > 0,
    'while an overnight trip is offered one (got ' + JSON.stringify(names(nightKitchen)) + ')');
  // One answer per NAME: the union is deduped, not a multiset of every band.
  const seen = {};
  all.forEach((name) => { assert.ok(!seen[name], 'no duplicate row for ' + name); seen[name] = true; });
  console.log('GearKit.tests.js → the simulator-off catalogue is the complete answer, shape trim included');
})();

// ── A RECOMMENDED PACK STATES WHAT IT HOLDS ───────────────────────────────
// User request 2026-12-02: "make sure that those suggestions got filled in the
// liters and capacity and confort weight. this should be applicable to any PACK
// item recommended by the engine." The carry rows carry the closet's own pack
// columns, and `packSpecFor` is the ONE reader every create-dialog prefill uses
// (the optimizer's chip popover and the pack's "+ Add to Closet").
(function () {
  const kit = loadKit();
  const packs = kit.SUGGEST.Backpack.filter((row) => row.layer === 'carry');
  assert.ok(packs.length >= 3, 'the catalogue still offers the pack answers (got ' + packs.length + ')');
  packs.forEach((row) => {
    assert.equal(row.isBackpack, true, row.name + ' is filed as a pack');
    assert.ok(row.capacityL != null && row.capacityL > 0, row.name + ' states its capacity');
    assert.ok(row.comfortWeightG != null && row.comfortWeightG > 0, row.name + ' states its comfort load');
  });
  assert.equal(JSON.stringify(kit.packSpecFor('Running Belt 1 L')),
    JSON.stringify({ isBackpack: true, capacityL: 1, comfortWeightG: 1500 }),
    'a name resolves to the row it came from (the pack\'s ghost paths only have the name)');
  assert.equal(kit.packSpecFor('Sunscreen'), null,
    'a non-pack recommends no pack spec — nothing is invented for it');
  assert.equal(kit.packSpecFor(null), null, 'an absent row is safe');
  // THE SUB DECIDES THE PACK (user report 2026-12-13: "don't treat this as a
  // backpack, as it is just an 'other' subcategory — the real backpack is the
  // one that has the pack subcategory"). The Backpack CATEGORY holds liners,
  // covers and Other accessories, and a stale `isBackpack` flag on one of them
  // must not make the pack state a capacity or a comfort load.
  assert.equal(kit.packSpecFor({
    name: 'Invisible Travel Waist Belt', category: 'Backpack 🎒',
    subcategory: 'Backpack 🎒>Other', isBackpack: true, comfortWeightG: 12000,
  }), null, 'a Backpack › Other accessory states no pack spec, flag or not');
  assert.equal(kit.packSpecFor({
    name: 'Trash Bag Liner', category: 'Backpack 🎒',
    subcategory: 'Backpack 🎒>Pack Liner', isBackpack: true, capacityL: 30,
  }), null, 'and neither does the pack liner filed beside it');
  assert.equal(JSON.stringify(kit.packSpecFor({
    name: 'Osprey Exos 58', category: 'Backpack 🎒',
    subcategory: 'Backpack 🎒>Pack', isBackpack: true, capacityL: 58, comfortWeightG: 14000,
  })), JSON.stringify({ isBackpack: true, capacityL: 58, comfortWeightG: 14000 }),
  'while the row whose sub IS the pack states both figures');
  assert.equal(JSON.stringify(kit.packSpecFor({
    name: 'Legacy Pack', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack', capacityL: 45,
  })), JSON.stringify({ isBackpack: true, capacityL: 45 }),
  'the legacy Essentials › Pack home answers too');
  console.log('GearKit.tests.js → every recommended pack states its capacity and comfort load');
})();

// ── ULTRALIGHT TEMPERATURE REACH — ONE BAND, NOT FOUR ─────────────────────
// User request 2026-12-16: a 13–16 / 17–20 / 21 °C+ item is too risky for a
// ≤−5 °C trip; one band colder or warmer is acceptable (and still flagged),
// four bands down is not. The engine owns the distance and the owned-slot pick.
(function () {
  const kit = loadKit();
  const warmTee = { name: 'Warm Tee', temp: ['range12_15', 'range15_18', 'gt18'], act: ['running'], wt: '90 g' };
  const nearTee = { name: 'Light Tee', temp: ['range8_12'], act: ['running'], wt: '90 g' };
  const anyTee = { name: 'Any Tee', temp: ['any'], act: ['running'], wt: '90 g' };

  assert.equal(kit.tempBandDistance(warmTee, 'lt0'), 5,
    'a 13–16 °C+ item sits five bands from a ≤−5 °C trip');
  assert.equal(kit.tempBandDistance(nearTee, 'range5_8'), 1,
    'a 9–12 °C item sits one band from a 5–8 °C trip');
  assert.equal(kit.tempBandDistance(anyTee, 'lt0'), 0, 'an any-temp item has no distance');
  assert.equal(kit.withinBandReach(warmTee, 'lt0'), false,
    'four+ bands away is refused');
  assert.equal(kit.withinBandReach(nearTee, 'range5_8'), true,
    'one band away is allowed');
  assert.equal(kit.withinBandReach({ temp: ['range2_5'] }, 'range5_8'), true,
    'one band colder is allowed too');

  const farPick = kit.ownedSlotAnswer([warmTee], {
    tempKey: 'lt0', actKey: 'running', mode: 'ultralight', required: true, layer: 'active',
  });
  assert.equal(farPick, null,
    'Ultralight refuses the far-off warm pick instead of flagging it as merely risky');
  const nearPick = kit.ownedSlotAnswer([nearTee], {
    tempKey: 'range5_8', actKey: 'running', mode: 'ultralight', required: true, layer: 'active',
  });
  assert.ok(nearPick && nearPick.item.name === 'Light Tee' && nearPick.risk === true,
    'Ultralight still takes the ONE-band stretch and flags it as risk (got ' + JSON.stringify(nearPick) + ')');
  const pickWithBoth = kit.ownedSlotAnswer([warmTee, nearTee], {
    tempKey: 'range5_8', actKey: 'running', mode: 'ultralight', required: true, layer: 'active',
  });
  assert.ok(pickWithBoth && pickWithBoth.item.name === 'Light Tee',
    'the farther warm pick cannot win even when the nearer item is available');
  console.log('GearKit.tests.js → Ultralight temperature reach is one band');
})();

// ── TEMPERATURE BAND DISPLAY ORDER — COLDEST TO WARMEST ───────────────────
// User report 2026-12-16: the item-details chip listed bands in storage order
// (5–8°C · ≤−5°C · −4–0°C · 1–4°C). The shared sorter reads the canonical TEMPS
// order so every surface shows the same cold→warm sequence.
(function () {
  const kit = loadKit();
  assert.deepEqual(
    Array.from(kit.sortTempKeys(['range5_8', 'range_lt0', 'range0_2', 'range2_5'])),
    ['range_lt0', 'range0_2', 'range2_5', 'range5_8'],
    'bands sort coldest to warmest (legacy tokens included)');
  assert.deepEqual(
    Array.from(kit.sortTempKeys(['gt18', 'range12_15', 'lt0'])),
    ['lt0', 'range12_15', 'gt18'],
    'short canonical keys use the same order');
  assert.deepEqual(
    Array.from(kit.sortTempKeys(['range8_12', 'any', 'lt0'])),
    ['range8_12', 'any', 'lt0'],
    'an any-temp list is left untouched (the chip says Any temp)');
  console.log('GearKit.tests.js → temperature bands sort coldest to warmest');
})();
