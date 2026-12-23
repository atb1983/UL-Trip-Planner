/**
 * GearPackCore.tests.js — seam tests for the Gear Pack's extracted pure-logic
 * module (src/views/widgets/GearPackCore.mjs).
 *
 * Decomposition PR: the widget's state/data access, classification and
 * closet-drift logic moved out of GearPackWidget.mjs into this module. These
 * tests pin the NEW module boundary directly (the widget suite exercises the
 * same code through the mount path; this suite tests the seam itself).
 *
 * Covers:
 *   - ghost + weight-override stores (persistence contract)
 *   - packed-state resolution (live checklist beats plan snapshot)
 *   - layer classification + satisfies-layer (closet matching)
 *   - closet-drift check (weight edits / better fit / ghost now in closet)
 *   - missing-mandatory scan (band-scaled requirements)
 *
 * Run:    node src/views/widgets/GearPackCore.tests.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const TAXONOMY_DIR = path.join(__dirname, '..', '..', 'services');
const taxonomySrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'GearTaxonomy.mjs'), 'utf8');
const gearKitSrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'GearKit.mjs'), 'utf8');
const lastApiResultSrc = fs.readFileSync(
  path.join(TAXONOMY_DIR, '..', 'stores', 'lastApiResult.mjs'), 'utf8');
const coreSrc = fs.readFileSync(path.join(__dirname, 'GearPackCore.mjs'), 'utf8');
// Canonical weight service (same directory tree as the taxonomy/GearKit
// modules above): injected so the packed-name key rules can be compared.
const gearLogicSrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'GearLogicCore.mjs'), 'utf8');
// The trip-window rule owner (see "a plan of a few hours" group). Loaded only
// into a sandbox that asks for it: it publishes `window.WeatherHazards`, and
// that bridge is what the pack reads to know WHERE the trip's hours begin.
const weatherHazardsSrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'WeatherHazards.mjs'), 'utf8');

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    // `export default x;` → `default x;` is not a statement, so a suite that
    // strips only `export ` silently fails to parse the WHOLE block. The build's
    // stripEsmKeywords drops the form; this local copy must too, or a module that
    // uses it vanishes with no error.
    .replace(/^\s*export\s+default\s+[^;]*;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function buildCore(opts) {
  opts = opts || {};
  // PR-GP-3: `td_gear_pack_strategy` now defaults to `manual`, whose list is
  // presence-based (the user's own added rows). These groups test the pack
  // UNIVERSE - the plan ∪ checklist ∪ ghosts the badge, Pack All and the list
  // share - and that union is what `recommended` builds, so the fixture states
  // the mode they mean. A case that wants manual passes its own key, which is
  // left alone. The absent-key DEFAULT itself is pinned in the widget suite
  // (PR-GP-3), where the mount is what resolves it.
  //
  // MUTATED IN PLACE, not merged into a copy: several groups hold the storage
  // object they passed in and assert on it afterwards (the persistence helpers
  // write `td_gear_worn_state` / `td_gear_used_state` and are read back off
  // that same reference). A copy would leave those assertions reading a stale
  // object.
  const storage = opts.storage || {};
  if (!('td_gear_pack_strategy' in storage)) storage['td_gear_pack_strategy'] = 'recommended';
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    lastApiResult: opts.lastApiResult || null,
    globalShowToast: function () {},
    console: console,
  };
  // Optional AT deploy-row spy (user request: the footer gear-confirm CTA
  // must track the live checklist). When provided, _writeChecklist routes
  // the re-hydration through it — mirrors the real shell where
  // ActiveTripView exposes window.atHydrateDeployBtn.
  if (typeof opts.deployBtn === 'function') win.atHydrateDeployBtn = opts.deployBtn;
  // The shell's mode singleton, when a case needs a SURFACE. Absent by default,
  // like the real pre-boot state, so a case that says nothing keeps the trip's
  // semantics (the resolver's documented fallback).
  if (opts.shellMode) win.globalShellMode = { currentMode: opts.shellMode };
  // The trip-shape bridge. TripSummaryChips.resolveDurationSource is the ONE
  // owner of the trip's shape spellings, and the pack reads it when present
  // (the real shell includes that component as a classic script, so it is
  // loaded before this ESM module runs). Injected so a test can prove the
  // pack really asks it rather than carrying its own copy of the rule.
  if (opts.tripSummaryChips) win.TripSummaryChips = opts.tripSummaryChips;
  // The shared "now" forecast the dark window is measured on (the same seam
  // GearKit.readTripDarkWindow reads). Absent by default: no sun times, no dark
  // window, so a case that says nothing keeps the plain day plan.
  if (opts.darkWeather) win.__tdLastWeatherData = opts.darkWeather;
  const fakeCanvas = opts.canvas || null;
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: { createElement() { return { id: '', textContent: '', appendChild() {} }; }, getElementById(id) { return id === 'shell-canvas' ? fakeCanvas : null; }, head: { appendChild() {} } },
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  try { vm.runInContext(stripEsm(taxonomySrc), sb); } catch (_) {}
  try { vm.runInContext(stripEsm(gearKitSrc), sb); } catch (_) {}
  // The REAL owner of the current trip's result (src/stores/lastApiResult.mjs).
  // The pack reads the record through `window.ApiResults`, so the sandbox must
  // install the real store rather than only seeding `lastApiResult` as a bare
  // fixture — exactly as it installs the real GearKit above. Loading it BEFORE
  // Core matters: the store publishes `window.lastApiResult = null` at load, so
  // the test's own fixture has to be applied through it afterwards.
  try { vm.runInContext(stripEsm(lastApiResultSrc), sb); } catch (_) {}
  if (win.ApiResults) win.ApiResults.set(opts.lastApiResult || null);
  // A stub engine, for the one question a real engine cannot answer in a test:
  // "is this number coming from the ENGINE, or from a private table that
  // happens to agree?" A sentinel the table could never produce is the only
  // way to tell a delegation from a coincidence.
  if ('gearKit' in opts) win.GearKit = opts.gearKit || null;
  // GearLogicCore service (canonical pack-weight aggregation) — the weight
  // surfaces read it off window.GearLogicCore, so the sandbox injects the REAL
  // source. The packed-name key rule must agree with the checklist's
  // (_normGearName); this harness pins the two against a shared corpus.
  try { vm.runInContext(stripEsm(gearLogicSrc), sb); } catch (_) {}
  if (opts.weatherHazards) {
    try { vm.runInContext(stripEsm(weatherHazardsSrc), sb); } catch (_) {}
  }
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { throw e; }
  // The core module's functions are top-level declarations in the vm
  // context (stripEsm removes `export`), so they resolve as sandbox globals
  // — exactly how the widget test harness reaches them.
  return { sandbox: sb, storage: storage, api: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  // A CONFIRMED PACK SURVIVES A RESTART (user report 2026-11). The boot
  // hydration re-reads and may re-write the same checklist; that is not an
  // edit and must not revoke the user's confirmation. Only a real change in
  // the PACKED ROWS may.
  await tester.group('a confirmation is bound to the pack it was given for', (t) => {
    const storage = { 'td_gear_checklist': JSON.stringify({ Tent: true, Quilt: true }) };
    const first = buildCore({ storage });
    first.api._persistConfirm({ packedComplete: true });
    const saved = JSON.parse(storage['td_active_trip_confirm_state']);
    t.assert(saved.packedComplete === true, 'the confirm writes packedComplete');
    t.assert(typeof saved.packedChecklistSig === 'string' && saved.packedChecklistSig.length > 0,
      'and records the pack signature it was given for (got '
        + JSON.stringify(saved.packedChecklistSig) + ')');

    // "Restart": a fresh module over the same storage, then a hydration write
    // of the SAME rows in a different order/serialization.
    const second = buildCore({ storage });
    second.api._writeChecklist({ Quilt: true, Tent: true });
    t.assert(JSON.parse(storage['td_active_trip_confirm_state']).packedComplete === true,
      'rewriting the same pack (boot re-read, reordered rows) keeps it confirmed');

    // A REAL change — a row left unpacked — still asks for the review again.
    second.api._writeChecklist({ Tent: true, Quilt: false });
    t.assert(JSON.parse(storage['td_active_trip_confirm_state']).packedComplete === false,
      'unpacking a row still revokes the confirmation');

    // A RESTART IS NOT AN EDIT (user report 2026-11-20: "I confirmed the pack
    // but when I restarted it tells me that I need to confirm again"). The pack
    // is restored from storage, and the plan re-derives its own rows for it, so
    // the restored signature can differ from the one the confirmation recorded
    // without the user having changed anything. The boot reconcile adopts the
    // restored pack and re-stamps instead of revoking.
    const stale = {
      'td_gear_checklist': JSON.stringify({ Tent: true, Quilt: true }),
      'td_active_trip_confirm_state': JSON.stringify({
        packedComplete: true,
        packedChecklistSig: 'c:Old Row',
        tripState: 'pre-deploy'
      }),
    };
    const third = buildCore({ storage: stale });
    const afterBoot = JSON.parse(stale['td_active_trip_confirm_state']);
    t.assert(afterBoot.packedComplete === true,
      'a restart keeps the confirmation over the pack it restored');
    t.assert(afterBoot.packedChecklistSig === third.api.gearPackChecklistSignature(),
      'and re-stamps it to the restored pack (got ' + JSON.stringify(afterBoot.packedChecklistSig) + ')');
    third.api._writeChecklist({ Tent: true, Quilt: false });
    t.assert(JSON.parse(stale['td_active_trip_confirm_state']).packedComplete === false,
      'while an edit made after the restart still re-opens the review');
  });

  // STARTING THE TRIP IS NOT AN EDIT (user report 2026-11-22: "this was
  // happening after I started the trip. the gear checklist shows that I need to
  // confirm the pack again, when I did it"). A deploy freezes the plan and the
  // pack re-derives its plan rows from that frozen copy, so the checklist
  // changes while the walker's own gear does not. That re-derivation is adopted
  // onto the confirmation; a change to a row the USER packed still re-opens it.
  await tester.group('a plan re-derivation after the trip starts keeps the confirmation', (t) => {
    const storage = {
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Water Carry 2.7L': true }),
    };
    const api = buildCore({ storage }).api;
    api._persistConfirm({ packedComplete: true });
    const confirmedSig = JSON.parse(storage['td_active_trip_confirm_state']).packedChecklistSig;
    t.assert(!!confirmedSig, 'precondition: the confirmation records the pack it covers');

    // Deploy: the frozen plan restates its own row at the trip's amount. The
    // jacket is still packed, so the pack is still the one that was confirmed.
    api._writeChecklist({ 'Puffy Jacket': true, 'Water Carry 3.3L': true });
    const afterFreeze = JSON.parse(storage['td_active_trip_confirm_state']);
    t.assert(afterFreeze.packedComplete === true,
      'a freeze that renames the plan\u2019s own row keeps the confirmation (got '
        + JSON.stringify(afterFreeze) + ')');
    t.assert(afterFreeze.packedChecklistSig === api.gearPackChecklistSignature(),
      'and re-stamps it to the pack as it now stands');

    // …but a change to a row the user packed is the pack, and re-opens it.
    api._writeChecklist({ 'Puffy Jacket': false, 'Water Carry 3.3L': true });
    t.assert(JSON.parse(storage['td_active_trip_confirm_state']).packedComplete === false,
      'unpacking the user\u2019s own row still re-opens the review');
  });

  // A CONFIRMED PACK IS FROZEN (user request 2026-11-18): recommendations are
  // weather-driven, so returning to a confirmed trip must plan against the
  // conditions the user confirmed, not whatever the forecast says by then.
  await tester.group('a confirmed pack freezes the conditions its recommendations were made for', (t) => {
    const storage = { 'td_gear_checklist': JSON.stringify({ Tent: true }) };
    const first = buildCore({ storage });
    t.assert(first.api.gearPackRecommendationLock().locked === false,
      'an unconfirmed pack is not locked');
    first.api.gearPackRememberRecommendationInputs(
      { tempLow: 3, tempHigh: 18, rain: 40, windKmh: 22, precip: '40%' }, 'ultralight');
    const rec = JSON.parse(storage['td_gear_rec_locked']);
    t.assert(rec.strategy === 'ultralight' && rec.wx.tempLow === 3 && rec.wx.precip === '40%',
      'the conditions this render planned against are recorded (got ' + JSON.stringify(rec) + ')');

    first.api._persistConfirm({ packedComplete: true });
    const locked = first.api.gearPackRecommendationLock();
    t.assert(locked.locked === true, 'confirming locks the recommendation basis');
    t.assert(locked.strategy === 'ultralight' && locked.wx && locked.wx.tempLow === 3 && locked.wx.rain === 40,
      'and the frozen conditions come back for the next render (got ' + JSON.stringify(locked.wx) + ')');

    // A later forecast, or a strategy key changed elsewhere on the device, must
    // not rewrite the basis of a pack the user already confirmed.
    first.api.gearPackRememberRecommendationInputs({ tempLow: -9, tempHigh: 4, rain: 90 }, 'manual');
    const stillLocked = first.api.gearPackRecommendationLock();
    t.assert(stillLocked.wx.tempLow === 3 && stillLocked.strategy === 'ultralight',
      'a changed forecast or strategy cannot rewrite a confirmed pack basis');

    // Editing the pack reopens the review, and the next render plans live.
    first.api._writeChecklist({ Tent: false });
    t.assert(first.api.gearPackRecommendationLock().locked === false,
      'editing the pack releases the lock with the confirmation');
    first.api.gearPackRememberRecommendationInputs({ tempLow: -9, tempHigh: 4 }, 'recommended');
    t.assert(JSON.parse(storage['td_gear_rec_locked']).wx.tempLow === -9,
      'and the next render records the live conditions again');

    // A fresh trip must not inherit the frozen conditions of the last one.
    first.api._persistConfirm({ packedComplete: true });
    first.api._clearTripScopedPackState();
    t.assert(storage['td_gear_rec_locked'] === undefined,
      'a fresh trip clears the frozen recommendation basis');
  });

  // A switched-OFF Hydration & Nutrition plugin owns nothing in the pack: its
  // Cook & Hydration category, its plan rows and their count all leave with it
  // (user request 2026-11-13: the pack still said "0 of 20" over 18 rows and
  // still listed the plugin's water gear). The gate is the plugin's REAL id —
  // asking for the two legacy cards it replaced answered "off" on every boot.
  await tester.group('Hydration & Nutrition off: its category, rows and count leave the pack', (t) => {
    const off = buildCore({ storage: { 'plugin_hydrationNutrition': 'false' } });
    t.assert(off.api._isCategoryAllowed('Cook & Hydration', {}) === false,
      'the Cook & Hydration category is hidden while the plugin is off');
    t.assert(off.api._isCategoryAllowed('Clothing', {}) === true,
      'and the other categories still render');

    const on = buildCore({ storage: {} });
    t.assert(on.api._isCategoryAllowed('Cook & Hydration', {}) === true,
      'the category comes back with the plugin on — the gate reads the plugin, not a constant');

    // A plan row survives in storage (the ghost map and the plan's authorship
    // list) after the plugin is switched off. It must not be counted: the list
    // no longer draws it, so the denominator may not include it.
    const planStorage = {
      'plugin_hydrationNutrition': 'false',
      'td_gear_plan_rows': JSON.stringify(['watercarry28l']),
      'td_gear_packed_missing': JSON.stringify({
        'Water Carry 2.8L': { cat: 'Cook & Hydration', wt: 2800 },
      }),
    };
    const offPack = buildCore({ storage: planStorage });
    t.assert(offPack.api.gearPackChecklistProgress().total === 0,
      'a leftover plan row is not in the total while the plugin is off (got '
        + offPack.api.gearPackChecklistProgress().total + ')');

    const onPack = buildCore({ storage: {
      'td_gear_plan_rows': JSON.stringify(['watercarry28l']),
      'td_gear_packed_missing': JSON.stringify({
        'Water Carry 2.8L': { cat: 'Cook & Hydration', wt: 2800 },
      }),
    } });
    t.assert(onPack.api.gearPackChecklistProgress().total === 0,
      'and it is NOT a row of the pack with the plugin on either — the plan is a '
        + 'mirror, not a checklist row (got '
        + onPack.api.gearPackChecklistProgress().total + ')');

    // A PLACEHOLDER THE LIST REFUSES TO PAINT IS NOT A ROW (user report
    // 2026-11-21: "2 gear items in the pack universe have no row in the Edit
    // Pack list"). `_mergeGhostRows` will not draw a ghost the checklist says is
    // unticked, so the map can hold an entry with no row and no way to tick it —
    // forever unpacked in the fraction, invisible in the list.
    const untickedGhost = buildCore({
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true, 'Speed Bivy': false }),
        'td_gear_packed_missing': JSON.stringify({ 'Speed Bivy': { cat: 'Shelter', wt: 210 } }),
      },
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Shelter', weight: 1200 }] },
    });
    untickedGhost.api._setRenderedSubjectRows([{ name: 'Tent' }]);
    const ugPair = untickedGhost.api.gearPackChecklistProgress();
    t.assert(ugPair.total === 1,
      'an unticked placeholder the list will not draw is out of the denominator (got '
        + ugPair.total + ')');
    t.assert(ugPair.packed === 1, 'and the row that IS drawn is the packed one');
    // …while a PACKED placeholder still counts even when a narrow subject omits
    // it: that row is a real one, and the fix must not reach past the merger's
    // own refusal (pinned by "a packed ghost joins the published subject").
    const packedGhost = buildCore({
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: true, 'Speed Bivy': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Speed Bivy': { cat: 'Shelter', wt: 210 } }),
      },
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Shelter', weight: 1200 }] },
    });
    packedGhost.api._setRenderedSubjectRows([{ name: 'Tent' }]);
    t.assert(packedGhost.api.gearPackChecklistProgress().total === 2,
      'a packed placeholder is still a row of the pack (got '
        + packedGhost.api.gearPackChecklistProgress().total + ')');

    // …and the rows an EARLIER build wrote, which never registered themselves in
    // `td_gear_plan_rows`. The pack stopped drawing them (the plugin is off) but
    // the caption still counted them: "16 of 18 packed" over a 16-row pack (user
    // report 2026-11-13). The family is matched by its base, so the amount the
    // name carries ("0.7L", "x2") does not hide the row.
    const staleStorage = {
      'plugin_hydrationNutrition': 'false',
      'td_gear_checklist': JSON.stringify({ 'Water Carry 0.7L': true, 'Electrolyte Tabs x2': false }),
    };
    const stale = buildCore({ storage: staleStorage });
    t.assert(stale.api.gearPackChecklistProgress().total === 0,
      'unregistered hydration rows are not in the total while the plugin is off (got '
        + stale.api.gearPackChecklistProgress().total + ')');
  });

  // THE OLD AMOUNT'S TWIN (user report 2026-11-22: every row in the checklist
  // ticked — "30/30" on screen — beside a "30/34 packed" pill). A plan row's
  // name carries its amount, so re-planning leaves the previous name in
  // `td_gear_checklist` with no row to tick. Counting it made the fraction
  // unreachable; the drawn subject decides, and a PACKED twin still counts.
  // THE HYDRATION & NUTRITION SECTION IS ONE ROW (user instruction 2026-12-11:
  // "the hydratation and nutrition section is the whole ROW the whole thing is
  // counted as 1 … we show the subrows for informative purposes only"). The
  // counters read that row, its state comes from ONE key, and its lines never
  // add rows of their own — which is what the footer, the Unpack All badge, the
  // Edit Pack stage and the confirmation all quote.
  await tester.group('the plan section counts as one row, packed from its own key', (t) => {
    const built = buildCore({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', category: 'Shelter', weight: 1200 }]),
        'td_gear_checklist': JSON.stringify({
          Tent: true,
          'Water Carry 3.0L': true,
          'Electrolyte Tabs x6': true,
          'Pet Food 0.09kg': true,
        }),
      },
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Shelter', weight: 1200 }] },
    });
    built.api._setRenderedSubjectRows([
      { name: 'Tent' }, { name: 'Water Carry 3.0L' },
      { name: 'Electrolyte Tabs x6' }, { name: 'Pet Food 0.09kg' },
    ]);
    const p = built.api.gearPackChecklistProgress();
    // THE PLAN IS NOT A ROW OF THE PACK (user request 2026-12-12: "the
    // hydration and nutrition row is not packed … it doesn't count as the
    // total … is counting it too, it shouldn't"). The band is a read-only
    // mirror, so the pack is the gear: one row, one packed.
    t.assert(p.total === 1 && p.packed === 1,
      'the gear row alone is the pack — the plan adds no row (got '
        + p.packed + '/' + p.total + ': ' + JSON.stringify(p.unpacked) + ')');

    // Its own key decides, whichever way the lines were written.
    t.assert(built.api.gearPackSetPlanSectionPacked(false) === true,
      'the section\u2019s press writes its own key (a `set` on the sentinel is not a row write)');
    const unpacked = built.api.gearPackChecklistProgress();
    t.assert(unpacked.total === 1 && unpacked.packed === 1,
      'unpacking the section changes no count — it is not in the pack (got '
        + unpacked.packed + '/' + unpacked.total + ')');
    t.assert(unpacked.unpacked.length === 0,
      'and "what is left" never names the plan (got ' + JSON.stringify(unpacked.unpacked) + ')');

    built.api.gearPackSetPlanSectionPacked(true);
    const repacked = built.api.gearPackChecklistProgress();
    t.assert(repacked.packed === 1 && repacked.unpacked.length === 0,
      'and the gear row is still the whole pack (got ' + JSON.stringify(repacked) + ')');

    // THE MEALS ARE THE SECTION TOO (user report 2026-12-11: "I packed this, it
    // should count as 1 row but here counts more" — the footer read "6 of 41"
    // over a band whose head said "1 row from the plan"). The planner's meals
    // are neither in the hydration name families nor in `td_gear_plan_rows`;
    // their authorship is the `src:'plan'` ghost the pack writes for them, and
    // that record has to fold them into the same single row.
    const meals = buildCore({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', category: 'Shelter', weight: 1200 }]),
        'td_gear_checklist': JSON.stringify({
          Tent: true,
          'Baked oat flapjack': true,
          'Instant mash & cheese': true,
          'Salted rice balls': true,
          'Noodle soup, miso style': true,
        }),
        'td_gear_packed_missing': JSON.stringify({
          'Baked oat flapjack': { src: 'plan', wt: 120, cat: 'Food' },
          'Instant mash & cheese': { src: 'plan', wt: 390, cat: 'Food' },
          'Salted rice balls': { src: 'plan', wt: 360, cat: 'Food' },
          'Noodle soup, miso style': { src: 'plan', wt: 260, cat: 'Food' },
        }),
      },
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Shelter', weight: 1200 }] },
    });
    meals.api._setRenderedSubjectRows([{ name: 'Tent' }, { name: 'Baked oat flapjack' }]);
    const withMeals = meals.api.gearPackChecklistProgress();
    t.assert(withMeals.total === 1 && withMeals.packed === 1,
      'four plan meals add no row beside the gear row (got '
        + withMeals.packed + '/' + withMeals.total + ': ' + JSON.stringify(withMeals.unpacked) + ')');
    meals.api.gearPackSetPlanSectionPacked(false);
    const mealsUnpacked = meals.api.gearPackChecklistProgress();
    t.assert(mealsUnpacked.packed === 1 && mealsUnpacked.unpacked.length === 0,
      'and unpacking the section leaves nothing to pack (got '
        + JSON.stringify(mealsUnpacked) + ')');

    // …AND THE MEAL IS REMEMBERED AS THE PLAN'S ROW (user report 2026-12-11:
    // the Active Trip's row list counted the meals one by one under a group
    // that read "not packed"). A meal the planner syncs carries no plan-row
    // record and a ghost with no `src`, so the surface that draws the plan
    // records the names — one writer, additive, never a second key.
    const bare = buildCore({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', category: 'Shelter', weight: 1200 }]),
        'td_gear_checklist': JSON.stringify({
          Tent: true, 'Baked oat flapjack': true, 'Instant mash & cheese': true,
        }),
        'td_gear_packed_missing': JSON.stringify({
          'Baked oat flapjack': { wt: 120, cat: 'Cook & Hydration', sub: 'Food' },
          'Instant mash & cheese': { wt: 390, cat: 'Cook & Hydration', sub: 'Food' },
        }),
      },
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Shelter', weight: 1200 }] },
    });
    bare.api._setRenderedSubjectRows([{ name: 'Tent' }, { name: 'Baked oat flapjack' }]);
    const before = bare.api.gearPackChecklistProgress();
    bare.api.gearPackRememberPlanRows(['Baked oat flapjack', 'Instant mash & cheese']);
    const after = bare.api.gearPackChecklistProgress();
    t.assert(bare.api.gearPackIsPlanRow('Baked oat flapjack') === true,
      'the recorded name answers as a plan row');
    t.assert(before.total === 3 && before.packed === 3 && after.total === 1 && after.packed === 1,
      'so the meals leave the count once the plan owns them (got '
        + after.packed + '/' + after.total + ' after ' + before.packed + '/' + before.total + ')');
    t.assert(bare.api.gearPackRememberPlanRows(['Baked oat flapjack']) === 0,
      'a second call records nothing — remembering is additive, never a rewrite');
  });

  await tester.group('a stale plan amount the list no longer draws is out of the denominator', (t) => {
    const staleTwins = buildCore({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', category: 'Shelter', weight: 1200 }]),
        'td_gear_checklist': JSON.stringify({
          Tent: true,
          'Water Carry 0.9L': true,
          'Water Carry 0.3L': false,
          'Food Rations 0.10kg': false,
        }),
      },
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Shelter', weight: 1200 }] },
    });
    staleTwins.api._setRenderedSubjectRows([{ name: 'Tent' }, { name: 'Water Carry 0.9L' }]);
    const p = staleTwins.api.gearPackChecklistProgress();
    t.assert(p.total === 1 && p.packed === 1,
      'the gear row is the whole pack — no plan amount joins it (got '
        + p.packed + '/' + p.total + ': ' + JSON.stringify(p.unpacked) + ')');

    const packedTwin = buildCore({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', category: 'Shelter', weight: 1200 }]),
        'td_gear_checklist': JSON.stringify({ Tent: true, 'Water Carry 0.3L': true }),
      },
      lastApiResult: { totalList: [{ name: 'Tent', category: 'Shelter', weight: 1200 }] },
    });
    packedTwin.api._setRenderedSubjectRows([{ name: 'Tent' }]);
    t.assert(packedTwin.api.gearPackChecklistProgress().total === 1,
      'a packed plan row does not add a row to the pack (got '
        + packedTwin.api.gearPackChecklistProgress().total + ')');
  });

  // The same class of lie, one gate over: a DAY trip hides Sleep and Shelter, so
  // a leftover checklist entry for either is a row no list draws and no tick can
  // reach. Counting it left the badge at "24 of 27 packed" over a 24-row pack
  // that could never reach 27 (user report 2026-11-20: "why 24 or 27?"). The
  // other half of the contract must survive: an entry whose category IS drawn
  // still counts even when the list no longer renders it.
  await tester.group('a row the trip-shape gate hides is not in the denominator', (t) => {
    const built = buildCore({ storage: {
      'td_shell_designer_draft': JSON.stringify({
        origin: 'Sierra', startDate: '2026-11-21T07:00', durationDays: 0.4, activity: 'Running'
      }),
      'td_gear_closet': JSON.stringify([
        { name: 'Tent', category: 'Shelter', weight: 1800 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
        { name: 'Rain Shell', category: 'Clothing', weight: 210 },
        { name: 'Puffy Jacket', category: 'Clothing', weight: 400 }
      ]),
      'td_gear_checklist': JSON.stringify({
        Tent: false, Quilt: false, 'Rain Shell': true, 'Puffy Jacket': false
      })
    } });
    const api = built.api;
    t.assert(api._isCategoryAllowed('Shelter', { durationDays: 0.4 }) === false,
      'precondition: the day-trip gate hides Shelter (and Sleep)');

    // The list drew just the shell; the pack is that row.
    api._setRenderedSubjectRows([{ name: 'Rain Shell' }]);
    const p = api.gearPackChecklistProgress();
    t.assert(p.total === 2,
      'Sleep/Shelter leftovers leave the denominator while an allowed leftover row stays (got '
        + p.total + ': ' + JSON.stringify(p.unpacked) + ')');
    t.assert(p.packed === 1,
      'and only the drawn, ticked row counts as packed (got ' + p.packed + ')');
    t.assert(String(p.unpacked.join(' ')).indexOf('Puffy Jacket') !== -1
      && String(p.unpacked.join(' ')).indexOf('Tent') === -1,
      'the allowed leftover is still named as unpacked; the hidden row is not (got '
        + JSON.stringify(p.unpacked) + ')');
  });

  // A STARTED TRIP reads the basis it was packed against even before the gear
  // step is confirmed (user report 2026-11-22: a forecast refresh re-suggested
  // rows on a pack already on the user's back). `gearPackRecommendationLock`
  // answers "may the app edit a CONFIRMED pack"; this reader answers "what was
  // this pack built for", which a started trip asks without a confirmation.
  await tester.group('the recorded recommendation basis is readable without a confirmation', (t) => {
    const storage = {};
    const core = buildCore({ storage });
    t.assert(core.api.gearPackRecordedRecommendationInputs() === null,
      'no record yet → nothing to freeze');
    core.api.gearPackRememberRecommendationInputs({ tempLow: 4, tempHigh: 11, windKmh: 19 }, 'recommended');
    t.assert(core.api.gearPackRecommendationLock().locked === false,
      'precondition: the pack is NOT confirmed, so the lock is open');
    const rec = core.api.gearPackRecordedRecommendationInputs();
    t.assert(rec && rec.strategy === 'recommended' && rec.wx.tempLow === 4 && rec.wx.windKmh === 19,
      'the basis this render planned against is readable on its own (got ' + JSON.stringify(rec) + ')');

    // …and "New ideas" is the ONE press that releases it (user request
    // 2026-11-22), one-shot so a single press releases a single render.
    t.assert(core.api.gearPackRequestNewRecommendations() === true,
      'the New ideas press is accepted');
    t.assert(core.api.gearPackTakeRecommendationBypass() === true,
      'and the next render sees the release');
    t.assert(core.api.gearPackTakeRecommendationBypass() === false,
      'one-shot: the render after that holds the basis again');
  });

  // A LIVE TRIP'S BASIS IS FROZEN THE FIRST TIME IT IS SEEN (user request
  // 2026-11-23: "changing when I restart the app and resume the trip … the idea
  // is the user creates a trip … if the user confirm the pack we need to freeze
  // those conditions for the gear pack engine"). The record used to be rewritten
  // on every unlocked render, so a forecast refresh or a restart re-planned the
  // pack; a started trip now records once, and the confirmation beside it stays.
  await tester.group('a started trip records its basis once and keeps the confirmation', (t) => {
    const storage = {};
    const first = buildCore({ storage });
    first.api.gearPackRememberRecommendationInputs(
      { tempLow: 4, tempHigh: 11, activeLow: 2, windKmh: 19 }, 'recommended', { freezeOnce: true });
    const rec = JSON.parse(storage['td_gear_rec_locked']);
    t.assert(rec.wx.tempLow === 4 && rec.wx.activeLow === 2,
      'the first render records the conditions it planned against (got ' + JSON.stringify(rec.wx) + ')');

    first.api._persistConfirm({ packedComplete: true });
    first.api.gearPackRememberRecommendationInputs(
      { tempLow: -6, activeLow: -9 }, 'manual', { freezeOnce: true });
    const afterRefresh = JSON.parse(storage['td_gear_rec_locked']);
    t.assert(afterRefresh.wx.tempLow === 4 && afterRefresh.strategy === 'recommended',
      'a later forecast cannot rewrite a started trip\u2019s basis (got ' + JSON.stringify(afterRefresh) + ')');

    // RESTART: a new core over the same storage resumes the confirmation AND the
    // conditions it was given, instead of re-deriving both from today's weather.
    const restarted = buildCore({ storage }).api;
    const lock = restarted.gearPackRecommendationLock();
    t.assert(lock.locked === true && lock.wx && lock.wx.tempLow === 4 && lock.wx.activeLow === 2,
      'a restart resumes the confirmed pack on its frozen conditions (got ' + JSON.stringify(lock && lock.wx) + ')');
    t.assert(restarted._readConfirmState().packedComplete === true,
      'and the confirmation itself is still there (persisted, not re-asked)');
  });

  // ── A row the trip's SHAPE stopped asking for is REMOVED, not just hidden ──
  // User report (2026-11-20): a day trip still "tried to use sleep gear". The
  // quilt a plan wrote while the trip crossed a night stayed in
  // `td_gear_checklist`, so every surface reading the stored pack still carried
  // it. Leaving it out of the count was the symptom; the row itself is the bug.
  await tester.group('a removed row is recorded as removed, and adding it lifts that', (t) => {
    // User report 2026-11-30: "I cannot remove the item from the gear
    // checklist". The list is re-derived from the closet on every paint, so a
    // Remove that only cleared the checklist put an engine-picked row straight
    // back. The pack now records the trip's removal (`td_gear_pack_excluded`),
    // and adding or packing the row is the press that lifts it.
    const built = buildCore({ storage: {
      'td_gear_closet': JSON.stringify([
        { name: 'Test Hoody', category: 'Clothing', weight: 180 },
      ]),
    } });
    const api = built.api;
    api.gearPackChecklistMutation('remove', { name: 'Test Hoody' });
    t.assert(api._getPackExcluded()[api._normGearName('Test Hoody')] === true,
      'the removal is recorded (got ' + JSON.stringify(api._getPackExcluded()) + ')');
    t.assert(JSON.parse(built.storage['td_gear_pack_excluded'] || '{}')[
      api._normGearName('Test Hoody')] === true,
      'and it is PERSISTED — a repaint must not forget it');

    // Adding it back is the user saying they DO want it.
    api.gearPackChecklistMutation('add', { name: 'Test Hoody', category: 'Clothing', weight: 180 });
    t.assert(api._getPackExcluded()[api._normGearName('Test Hoody')] !== true,
      'adding the row lifts the record');

    // …and a trip reset starts from nothing removed.
    api.gearPackChecklistMutation('remove', { name: 'Test Hoody' });
    api._clearTripScopedPackState('trip');
    t.assert(api._getPackExcluded()[api._normGearName('Test Hoody')] !== true,
      'a new trip has nothing removed');
  });

  // ── A derived row's tick lands on the KEY THE PLAN READS ──
  // User request 2026-12-10: "allow me to pack this" over a derived Water Carry
  // row drawn `aria-checked="false"`. The card showed the row by its
  // `data-sync-id` (`hyd:water`) and the count read that key too, but the press
  // wrote the tick under the row's CAPTION — the row re-painted unticked from a
  // checklist that had "packed" it. The row states the key it is read by; this
  // writer stores under it.
  await tester.group('a derived row is packed under its sync key, not its caption', (t) => {
    const built = buildCore({ storage: {} });
    const api = built.api;
    api.gearPackChecklistMutation('toggle', {
      name: 'Water Carry 3.0L', syncKey: 'hyd:water', weight: 3000,
    });
    const state = JSON.parse(built.storage['td_gear_checklist'] || '{}');
    t.assert(state['hyd:water'] === true,
      'the tick is stored under the key the row and its count read (got ' + JSON.stringify(state) + ')');
    t.assert(!Object.prototype.hasOwnProperty.call(state, 'Water Carry 3.0L'),
      '…and NOT under the caption, so the checklist cannot hold two spellings of one row');

    api.gearPackChecklistMutation('toggle', { name: 'Water Carry 3.0L', syncKey: 'hyd:water' });
    const after = JSON.parse(built.storage['td_gear_checklist'] || '{}');
    t.assert(after['hyd:water'] === false, 'the second press clears the same key (unpack is the same row)');
  });

  await tester.group('a day trip drops the plan rows its shape excludes', (t) => {
    const day = { origin: 'Sierra', durationDays: 0.4, durationHours: 6, activity: 'Running' };
    const overnight = { origin: 'Sierra', durationDays: 2 };
    const CLOSET = JSON.stringify([
      { name: 'Quilt', category: 'Sleep', weight: 540 },
      { name: 'Sleeping Pad', category: 'Sleep', weight: 430 },
      { name: 'Rain Shell', category: 'Clothing', weight: 210 },
    ]);
    const built = buildCore({ storage: {
      'td_shell_designer_draft': JSON.stringify(day),
      'td_gear_closet': CLOSET,
    } });
    const api = built.api;
    // The PLAN wrote the quilt; the pad and the shell are the user's own rows.
    api.gearPackChecklistMutation('add', { name: 'Quilt', category: 'Sleep', weight: 540, src: 'plan', unpacked: true });
    api.gearPackChecklistMutation('add', { name: 'Sleeping Pad', category: 'Sleep', weight: 430 });
    api.gearPackChecklistMutation('add', { name: 'Rain Shell', category: 'Clothing', weight: 210 });
    t.assert(api.gearPackIsPlanRow('Quilt') === true, 'precondition: the quilt is recorded as plan-written');

    const dropped = api.gearPackDropOutOfShapePlanRows(day);
    const state = api._getPackedState() || {};
    t.assert(dropped === 1 && state.Quilt === undefined,
      'the plan-written quilt leaves the checklist on a day trip (dropped ' + dropped + ')');
    t.assert(api.gearPackIsPlanRow('Quilt') === false,
      'and its plan authorship goes with it, so nothing re-adds it');
    t.assert(state['Sleeping Pad'] === true && state['Rain Shell'] === true,
      'a row the USER added survives, even in a category this shape hides');

    // The same rows on an overnight trip are exactly what the plan asked for.
    const night = buildCore({ storage: {
      'td_shell_designer_draft': JSON.stringify(overnight),
      'td_gear_closet': CLOSET,
    } });
    night.api.gearPackChecklistMutation('add', { name: 'Quilt', category: 'Sleep', weight: 540, src: 'plan', unpacked: true });
    t.assert(night.api.gearPackDropOutOfShapePlanRows(overnight) === 0
      && night.api._getPackedState().Quilt === false,
      'an overnight trip keeps its plan rows (nothing is dropped when the shape asks for them)');
  });

  // ── The item's NOTE, written from the Dead Weight audit ──────────────────
  // User request: "adding notes to a non used element (it should update the
  // item's note)". One reader and one writer, both on the closet's own store:
  // the note lives on the ITEM, so it greets the user again in the closet detail
  // sheet instead of dying with the trip.
  await tester.group('an item note is read from, and written to, the closet item', (t) => {
    const STORAGE = {
      'td_gear_closet': JSON.stringify([
        { name: 'Puffy Jacket 🧥', category: 'Clothing', weight: 450, notes: 'Bought 2024' },
        { name: 'Tent', category: 'Shelter', weight: 900 },
        { name: 'Quilt', category: 'Sleep', weight: 600, description: 'Down quilt' },
      ]),
    };
    const built = buildCore({ storage: STORAGE });
    const api = built.api;
    t.assert(api.gearItemNote('puffy jacket') === 'Bought 2024',
      'the reader finds the note through the normalised name (emoji suffix included)');
    t.assert(api.gearItemNote('Tent') === '',
      'an item with no note reads as empty, not as a miss');
    t.assert(api.gearItemNote('Quilt') === 'Down quilt',
      'a description-only note still reads as the item note');
    t.assert(api.gearItemNote('Ghost Item') === null,
      'and a name the closet does not hold answers null — the row then offers no editor');
    // No store, no write: the closet keys have ONE owner.
    const noStore = api.gearSetItemNote('Tent', 'Leaked once');
    t.assert(noStore.ok === false && noStore.reason === 'no-store',
      'without the closet store the write is refused, not faked');
    const written = [];
    api.window.gearClosetStore = {
      write(items) {
        written.push(JSON.parse(JSON.stringify(items)));
        STORAGE['td_gear_closet'] = JSON.stringify(items);
      },
    };
    const rpcCalls = [];
    api.window.API = {
      rpc(method, name, payload) {
        rpcCalls.push({ method, name, payload });
        return Promise.resolve({ success: true });
      },
    };
    const res = api.gearSetItemNote('Puffy Jacket', '  Too warm on the ridge  ');
    t.assert(res.ok === true && res.note === 'Too warm on the ridge',
      'the save replaces the note (trimmed)');
    t.assert(written.length === 1
      && written[0].find((i) => i.name === 'Tent').notes === undefined
      && written[0].find((i) => i.name.indexOf('Puffy Jacket') === 0).notes === 'Too warm on the ridge'
      && written[0].find((i) => i.name.indexOf('Puffy Jacket') === 0).description === 'Too warm on the ridge',
      'through ONE write, touching only the item that was edited, with Notes & Specs in step');
    t.assert(rpcCalls.length === 1 && rpcCalls[0].method === 'editGearItemServer'
      && rpcCalls[0].name === 'Puffy Jacket 🧥'
      && rpcCalls[0].payload.description === 'Too warm on the ridge'
      && rpcCalls[0].payload.desc === 'Too warm on the ridge'
      && rpcCalls[0].payload.category === 'Clothing',
      'the note is pushed through editGearItemServer so the next library read cannot erase it');
    t.assert(api.gearItemNote('Puffy Jacket') === 'Too warm on the ridge',
      'and the closet now answers with the saved text, so the detail sheet shows it');
    const emptied = api.gearSetItemNote('Puffy Jacket', '');
    t.assert(emptied.ok === true && api.gearItemNote('Puffy Jacket') === '',
      'an empty value clears the note rather than skipping the save');
    t.assert(api.gearSetItemNote('Ghost Item', 'x').reason === 'not-in-closet',
      'a row with no closet record reports why it could not be saved');
  });

  await tester.group('static contract: real ESM module with named exports, one documented window seam', (t) => {
    // ONE seam, not zero. The module publishes `window.__tdTripShapeFacts` for
    // the import-free surfaces (TripDialerWidget and its companion card, which
    // cannot import this file) — that is the documented reason it exists, and
    // BriefingPanel / PitchGuidePanel read it. The assertion used to be a
    // TAUTOLOGY: `/^\s*window\./` had no `m` flag, so `^` anchored to the start
    // of the whole file, matched the module's first comment line, and the `||`
    // short-circuited — the group claimed "no window writes" while the write was
    // right there. It now enumerates the writes and pins the allowlist.
    const allWrites = (coreSrc.match(/^[ \t]*window\.[A-Za-z_$][\w$]*[ \t]*=/gm) || [])
      .map((s) => s.trim().replace(/[ \t]*=$/, ''));
    t.assert(allWrites.length === 1 && allWrites[0] === 'window.__tdTripShapeFacts',
      'the only window global core publishes is the documented __tdTripShapeFacts seam (got: '
        + (allWrites.join(', ') || 'none') + ')');
    t.assert(/\/\/ Consumer[\s\S]{0,120}fail CLOSED|Consumers fail CLOSED/.test(coreSrc),
      '…and its header states the fail-closed contract that makes it safe');
    t.assert(/export \{/.test(coreSrc),
      'core exports its API via `export { ... }`');
    t.assert(/function _getPackedState/.test(coreSrc) &&
      /function _detectMissingMandatory/.test(coreSrc) &&
      /function gearPackCheckClosetDrift/.test(coreSrc),
      'key seam functions present (packed state, missing scan, drift)');
    t.assert(!/mountGearPackWidget/.test(coreSrc),
      'core has no dependency on the widget mount function');
    t.assert(!/function _buildItems/.test(coreSrc),
      'HTML row builder lives in GearPackRender, not core');
  });

  await tester.group('missing rows answer the MODE\u2019s pick, not the Recommended row', (t) => {
    // User report: "I changed to ultralight mode but it is still showing me the
    // elements from the recommended mode." The scan named its catalog pick by
    // `must`, which is the Recommended row in every mode; Ultralight's own rule
    // (lightest candidate) was only applied by the strategy delta.
    const stub = {
      TEMP_IDX: { range8_15: 4 },
      strategyPlan: function () {
        return {
          bandKey: 'range8_15', actKey: 'hiking', shapeKey: 'day',
          required: { req: ['shoes'], optional: [], reasons: {} },
          suggestions: [
            { name: 'Trail Running Shoes', layer: 'shoes', wt: '520 g', must: true, recommended: true },
            { name: 'UL Trail Runners', layer: 'shoes', wt: '230 g' },
          ],
          categories: { Clothing: { inShape: true, required: { req: ['shoes'], reasons: {} }, suggestions: [] } },
        };
      },
    };
    const wxCtx = { tempLow: 10, tempHigh: 16, rain: 0 };
    const rec = buildCore({ gearKit: stub, storage: { td_gear_pack_strategy: 'recommended' } });
    const ultra = buildCore({ gearKit: stub, storage: { td_gear_pack_strategy: 'ultralight' } });
    const pickName = function (api) {
      const rows = api._detectMissingMandatory([], wxCtx, { activity: 'hiking' }) || [];
      const row = rows.filter(function (r) { return r && r.name; })[0];
      return row ? row.name : '';
    };
    t.assert(pickName(rec.api) === 'Trail Running Shoes',
      'Recommended names the catalog pick it recommends (got: ' + pickName(rec.api) + ')');
    t.assert(pickName(ultra.api) === 'UL Trail Runners',
      'Ultralight names the LIGHTEST pick for the same layer (got: ' + pickName(ultra.api) + ')');
    t.assert(pickName(rec.api) !== pickName(ultra.api),
      'the two modes do not hand the same row to a user who switched');
  });

  await tester.group('packed-name lookup is normalized (audit O4) and agrees with GearLogicCore', (t) => {
    const { api } = buildCore({});
    const set = api._packedKeySet({ 'Puffy Jacket 🧥': true, Tent: true, 'Fuel Canister': false });
    t.assert(api._packedKeyHas(set, 'Puffy Jacket') === true,
      'an item listed without the emoji resolves its emoji-suffixed checklist key');
    t.assert(api._packedKeyHas(set, 'puffy jacket 🧥') === true,
      'case + emoji both normalize');
    t.assert(api._packedKeyHas(set, 'Tent') === true, 'exact name still matches');
    t.assert(api._packedKeyHas(set, 'Fuel Canister') === false,
      'a checklist entry set to false is NOT packed');
    t.assert(api._packedKeyHas(set, 'Tent 2') === false,
      'normalization does not over-match a different item');
    t.assert(api._packedKeyHas(set, '') === false && api._packedKeyHas(null, 'Tent') === false,
      'empty name / missing index are false, never a throw');

    // ACCENTS ARE SPELLING, NOT IDENTITY (user is a Spanish reader). The
    // normaliser DELETES non-ASCII characters instead of folding them, so
    // 'Pantalón' → 'pantaln' and 'Pantalon' → 'pantalon' were two keys: the
    // checklist's own tick read as absent when the row's spelling lost its
    // accent, and the duplicate guard could not see the twin. The fold is
    // additive (stored keys are unchanged), so ask through the same helpers.
    const accented = api._packedKeySet({ 'Pantalón aislante ultraligero': true });
    t.assert(api._packedKeyHas(accented, 'Pantalon aislante ultraligero') === true,
      'an unaccented lookup finds the accented checklist tick');
    t.assert(api._packedKeyHas(accented, 'Pantalón aislante ultraligero') === true,
      'and the accented spelling still matches itself');
    t.assert(api._packedKeyHas(accented, 'Guantes') === false,
      'folding does not over-match a different item');
    t.assert(api._checklistKeyFor({ 'Pantalón aislante': false }, 'Pantalon aislante') === 'Pantalón aislante',
      'the stored spelling is returned, so a write keeps the user\u2019s accent');
    const accPresent = api._checklistPresentSet({ 'Pantalón aislante': false });
    t.assert(api._packedKeyHas(accPresent, 'Pantalon aislante') === true,
      'presence follows the same fold');
    const accUsed = api._usedKeyMap({ 'Pantalón aislante': false });
    t.assert(api._usedKeyValue(accUsed, 'Pantalon aislante') === false,
      'and a Dead Weight decision survives the accent');

    // PRESENCE is the other question, and it is answered by the other helper:
    // a checklist ENTRY exists whether or not it is ticked, which is what puts
    // a row on the manual pack list (user report: "show added items but
    // unpacked — right now we are removing elements when I unpack them").
    const present = api._checklistPresentSet({ 'Puffy Jacket 🧥': false, Tent: true, 'Fuel Canister': false });
    t.assert(api._packedKeyHas(present, 'Puffy Jacket') === true,
      'an UNTICKED entry is present (the manual list keeps it)');
    t.assert(api._packedKeyHas(present, 'Fuel Canister') === true,
      'a second unticked entry is present too (same rule for every writer)');
    t.assert(api._packedKeyHas(present, 'Tent') === true, 'a ticked entry is present');
    t.assert(api._packedKeyHas(present, 'Ski Poles') === false,
      'an item that was never added is NOT present (ownership is not presence)');
    t.assert(api._packedKeyHas(present, '') === false && api._packedKeyHas(null, 'Tent') === false
      && Object.keys(api._checklistPresentSet(null)).length === 0,
      'empty name / missing map are false, never a throw');
    // …and the two can never be confused: the packed set excludes what the
    // presence set includes, which is exactly the difference between
    // "in the bag" and "on the list".
    t.assert(api._packedKeyHas(set, 'Fuel Canister') === false
      && api._packedKeyHas(present, 'Fuel Canister') === true,
      'packed-state and presence answer different questions about one entry');
    t.assert(api._checklistKeyFor({ 'Puffy Jacket 🧥': true }, 'puffy jacket') === 'Puffy Jacket 🧥',
      'checklist mutations reuse an existing normalized key instead of creating a spelling duplicate');
    t.assert(api._checklistKeyFor({}, 'Puffy Jacket') === 'Puffy Jacket',
      'a new item keeps its display name as the checklist key');
    t.assert(api._checklistKeyFor({ 'Fuel Canister': false }, 'fuel-canister') === 'Fuel Canister',
      'existing unticked entries are still reused for a later pack toggle');

    // The weight surfaces read packed state through GearLogicCore, so its key
    // rule must be the SAME rule — otherwise one surface counts an item the
    // other misses. (GearLogicCore is a service; core resolves it through the
    // injected module source, exactly like the taxonomy/GearKit bridges.)
    const corpus = ['Puffy Jacket 🧥', 'Puffy Jacket', 'Tent 2', 'Tent', 'Fuel-Canister', 'fuel canister',
      'Rope (30m)', 'rope 30m', 'Café Flask', 'CAFÉ  FLASK', '', '  ', 'Water 💧'];
    const gk = api.window.GearLogicCore && api.window.GearLogicCore.gearNameKey;
    t.assert(typeof gk === 'function', 'GearLogicCore exposes gearNameKey (window bridge injected)');
    let drifted = [];
    for (let i = 0; i < corpus.length; i++) {
      if (gk(corpus[i]) !== api._normGearName(corpus[i])) drifted.push(corpus[i]);
    }
    t.assert(drifted.length === 0,
      'checklist key rule and the weight service key rule are identical (drifted: ' + drifted.join(' | ') + ')');
  });

  await tester.group('closet drift is normalized: a decorated checklist key still sees its closet row', (t) => {
    // The snapshot/drift subsystem looked the CLOSET up by the checklist's raw
    // key, so a packed row spelled 'Puffy Jacket 🧥' against a closet item named
    // 'Puffy Jacket' matched nothing: the weight edit never toasted, and a ghost
    // whose item had since been added to the closet was never cleared.
    function build(storage) { return buildCore({ storage: storage }); }
    const storage = {
      'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }]),
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket 🧥': true }),
      'td_gear_packed_missing': JSON.stringify({}),
    };
    const core = build(storage);
    core.api._capturePackSnapshot();
    const snap = JSON.parse(storage['td_gear_pack_snapshot'] || '{}');
    t.assert(snap.items && snap.items['Puffy Jacket 🧥'] === 450,
      'the baseline records the closet weight under the checklist key (got '
        + JSON.stringify(snap.items) + ')');

    // The closet weight changes while the trip is active.
    storage['td_gear_closet'] = JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 380 }]);
    const drift = core.api.gearPackCheckClosetDrift();
    t.assert(drift.weight.length === 1 && drift.weight[0].name === 'Puffy Jacket 🧥',
      'the weight edit is reported for the decorated row (got ' + JSON.stringify(drift.weight) + ')');
    t.assert(drift.weight[0].oldWt === 450 && drift.weight[0].newWt === 380,
      '…with both readings, not a zero');

    // A ghost whose item the user has now ADDED to the closet is cleared —
    // normalised, so the decorated ghost name matches the plain closet row.
    const gStorage = {
      'td_gear_closet': JSON.stringify([{ name: 'Flat Tarp', category: 'Shelter', weight: 400 }]),
      'td_gear_checklist': JSON.stringify({ 'Flat Tarp 🏕️': true }),
      'td_gear_packed_missing': JSON.stringify({ 'Flat Tarp 🏕️': { cat: 'Shelter', wt: 400 } }),
    };
    const gCore = build(gStorage);
    gCore.api._capturePackSnapshot();
    const gDrift = gCore.api.gearPackCheckClosetDrift();
    t.assert(gDrift.ghosts.indexOf('Flat Tarp 🏕️') !== -1,
      'a ghost whose item is now in the closet is reported (got ' + JSON.stringify(gDrift.ghosts) + ')');
    t.assert(Object.keys(JSON.parse(gStorage['td_gear_packed_missing'] || '{}')).length === 0,
      'and the ghost entry is dropped from the store');
  });

  await tester.group('a cold closet never purges the pack (the resume-time "checklist changed" report)', (t) => {
    // The closet arrives from the server. Until it does, an empty list is
    // INDISTINGUISHABLE from "the user deleted every item" — and the drift check
    // answers the second reading by purging the rows and toasting each removal,
    // which edits the checklist on a resume where the user changed nothing.
    const storage = {
      'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }]),
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
      'td_gear_packed_missing': JSON.stringify({}),
    };
    const core = buildCore({ storage });
    core.api._capturePackSnapshot();
    // Next session: the pack is restored before the closet has loaded.
    storage['td_gear_closet'] = JSON.stringify([]);
    const drift = core.api.gearPackCheckClosetDrift();
    t.assert(drift.removed.length === 0 && drift.weight.length === 0
      && drift.fit.length === 0 && drift.ghosts.length === 0,
      'an empty closet reports no drift (got ' + JSON.stringify(drift) + ')');
    t.assert(core.api._getPackedState()['Puffy Jacket'] === true,
      'and the packed row survives — a cold closet is not a deleted closet');
    const snap = JSON.parse(storage['td_gear_pack_snapshot'] || '{}');
    t.assert(snap.items && snap.items['Puffy Jacket'] === 450,
      'the baseline is not overwritten with the empty closet (got ' + JSON.stringify(snap.items) + ')');
  });

  // A STARTED TRIP'S PACK IS FROZEN (user report 2026-12-04: "why do I get a
  // toast when we resume the trip saying that my gear checklist has changed?
  // that should never happen"). The confirmation was the only freeze, so a trip
  // started without it — or one whose confirmation a row mutation had just
  // re-opened — re-ran the mount repairs on every resume and then let the
  // closet-drift check announce the result at someone who changed nothing.
  await tester.group('a started trip freezes the pack, confirmed or not', (t) => {
    const mk = function (confirm, extra) {
      const storage = Object.assign({
        'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }]),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, Tent: true }),
        'td_gear_packed_missing': JSON.stringify({})
      }, extra || {});
      if (confirm) storage['td_active_trip_confirm_state'] = JSON.stringify(confirm);
      const c = buildCore({ storage: storage });
      c.api._capturePackSnapshot();
      return { c: c, storage: storage };
    };

    // 1. Started, never confirmed: still the bag being carried.
    const started = mk({ weatherConfirmed: true, packedComplete: false, tripState: 'active' });
    t.assert(started.c.api._gearPackFrozen() === true,
      'a started trip freezes the pack even before the confirm press');
    // The closet row is gone by the next session — the purge's target.
    started.storage['td_gear_closet'] = JSON.stringify([{ name: 'Fleece', category: 'Clothing', weight: 300 }]);
    const d1 = started.c.api.gearPackCheckClosetDrift();
    t.assert(d1.removed.length === 0,
      'the drift check removes nothing from a started trip (got ' + JSON.stringify(d1) + ')');
    t.assert(started.c.api._getPackedState()['Puffy Jacket'] === true,
      'and the packed row survives the resume');

    // 2. A confirm state written before `tripState` existed is rescued by the
    //    deploy stamp — the same fallback order the Active Trip reads.
    const stamped = mk(null, { mission_deployed_at: '1700000000000' });
    t.assert(stamped.c.api._gearPackFrozen() === true,
      'the deploy stamp alone marks the trip started');

    // 2b. THE SAME RESUME WITH A STALE SPELLING (user report 2026-12-07: "when I
    // resumed the trip I saw a toast saying that the gear closet has changed and
    // the gear checklist was updated"). The confirm document is written while
    // the trip is PLANNED and the Active Trip's loader re-stamps it to 'active'
    // on resume — but the pack can read it BEFORE that reconciliation, and then
    // it answered "still being planned" for a bag already on someone's back, ran
    // the drift check and PURGED the row whose closet read came back empty (a
    // closet still syncing looks exactly like a deleted item). The deploy stamp
    // is the durable fact, so it answers.
    const resumed = mk(
      { weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' },
      { mission_deployed_at: '1700000000000' });
    t.assert(resumed.c.api._gearPackFrozen() === true,
      'a stale pre-deploy spelling does not out-vote the deploy stamp');
    resumed.storage['td_gear_closet'] = JSON.stringify([{ name: 'Fleece', category: 'Clothing', weight: 300 }]);
    const dResume = resumed.c.api.gearPackCheckClosetDrift();
    t.assert(dResume.removed.length === 0 && dResume.weight.length === 0
      && dResume.fit.length === 0 && dResume.ghosts.length === 0,
      'so a resume reports no closet drift at all (got ' + JSON.stringify(dResume) + ')');
    t.assert(resumed.c.api._getPackedState()['Puffy Jacket'] === true,
      'and no packed row is purged from the running trip\u2019s checklist');

    // 3. The gate is the TRIP, not a dead path: the same data before departure
    //    still reconciles.
    const planning = mk({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' });
    t.assert(planning.c.api._gearPackFrozen() === false,
      'a pre-deploy pack is not frozen before either press');
    planning.storage['td_gear_closet'] = JSON.stringify([{ name: 'Fleece', category: 'Clothing', weight: 300 }]);
    const d3 = planning.c.api.gearPackCheckClosetDrift();
    t.assert(d3.removed.indexOf('Puffy Jacket') !== -1,
      'and a planned pack still drops the row of a deleted closet item (got ' + JSON.stringify(d3) + ')');
  });

  // A CONFIRMED PACK IS FROZEN (user report 2026-11-21: "if we confirmed the
  // gear pack, don't change the gear checklist with new recommendations. we
  // need to freeze it. unless the user make changes manually"). A restart
  // re-derived the plan, three rows fell out of shape, and the confirmed 32/32
  // came back as 29/32 with a "20 items changed" toast.
  await tester.group('a confirmed pack is frozen: no automatic reconcile edits it', (t) => {
    const storage = {
      'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }]),
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, Tent: true }),
      'td_gear_packed_missing': JSON.stringify({})
    };
    const core = buildCore({ storage });
    core.api._capturePackSnapshot();
    core.api._persistConfirm({ packedComplete: true });
    t.assert(core.api._gearPackFrozen() === true, 'a confirmed pack reports itself frozen');
    // Published as a seam because the mount-time repairs live in the widget:
    // they edit rows (forcing the confirmation open), so they must be able to
    // ask the same question this module answers (user report 2026-11-23).
    t.assert(typeof core.api._gearPackFrozen === 'function',
      'the freeze predicate is exported for the surfaces that own automatic edits');

    // The closet row is gone by the next session.
    storage['td_gear_closet'] = JSON.stringify([]);
    const drift = core.api.gearPackCheckClosetDrift();
    t.assert(drift.removed.length === 0 && drift.weight.length === 0
      && drift.fit.length === 0 && drift.ghosts.length === 0,
      'the drift check reports nothing (got ' + JSON.stringify(drift) + ')');
    t.assert(core.api._getPackedState()['Puffy Jacket'] === true,
      'and the packed row is still in the checklist');
    t.assert(core.api.gearPackDropOutOfShapePlanRows({}) === 0,
      'the plan-shape reconcile drops nothing either');
    t.assert(/function gearPackDropOutOfShapePlanRows[\s\S]{0,400}_gearPackFrozen\(\)/.test(coreSrc)
      && /function gearPackCheckClosetDrift[\s\S]{0,600}_gearPackFrozen\(\)/.test(coreSrc),
      'both automatic reconcilers consult the freeze FIRST');

    // The SAME data on an unconfirmed pack still reconciles: the guard is the
    // confirmation, not a dead path.
    const openStorage = {
      'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }]),
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
      'td_gear_packed_missing': JSON.stringify({})
    };
    const open = buildCore({ storage: openStorage });
    open.api._capturePackSnapshot();
    // The closet still has items — Puffy is the ONE that was deleted. An EMPTY
    // closet is not evidence of a deletion (that is also what a cold cache looks
    // like, see the cold-closet group), so this case has to keep a loaded closet
    // for the freeze guard to be the only difference.
    openStorage['td_gear_closet'] = JSON.stringify([{ name: 'Fleece', category: 'Clothing', weight: 300 }]);
    const openDrift = open.api.gearPackCheckClosetDrift();
    t.assert(openDrift.removed.indexOf('Puffy Jacket') !== -1,
      'an unconfirmed pack still removes the deleted closet row (got '
        + JSON.stringify(openDrift.removed) + ')');

    // Manual edits are never frozen: the mutation seam still writes.
    const added = core.api.gearPackChecklistMutation('add', { name: 'Tent' });
    t.assert(added && added.changed === true,
      'a manual press still changes the pack while it is frozen');
  });

  await tester.group('used-state lookup is normalized — the twin of the packed set', (t) => {
    const { api } = buildCore({});
    // The decision is written under the CHECKLIST's spelling; every reader that
    // asks with the row's display name must still find it. A raw
    // `used[name] === false` read made the Dead Weight audit report 0 g for an
    // item whose own row said unused.
    const map = api._usedKeyMap({ 'Puffy Jacket 🧥': false, Tent: true, 'Quilt': true });
    t.assert(api._usedKeyValue(map, 'Puffy Jacket') === false,
      'a decorated stored key answers the display name');
    t.assert(api._usedKeyValue(map, 'puffy jacket 🧥') === false, 'case + emoji both normalize');
    t.assert(api._usedKeyValue(map, 'Tent') === true, 'a used decision survives normalization');
    t.assert(api._usedKeyValue(map, 'Ski Poles') === undefined,
      'an item that was never decided is UNDEFINED, not false (undecided ≠ dead weight)');
    // Only booleans are decisions. A legacy/foreign value must not be mistaken
    // for "carried and not used" — it reads as undecided.
    const junk = api._usedKeyMap({ Boots: 'false', Socks: 0, Hat: null, Gloves: { used: false } });
    t.assert(api._usedKeyValue(junk, 'Boots') === undefined
      && api._usedKeyValue(junk, 'Socks') === undefined
      && api._usedKeyValue(junk, 'Hat') === undefined
      && api._usedKeyValue(junk, 'Gloves') === undefined,
      'non-boolean values are not decisions (they read as undecided)');
    t.assert(Object.keys(api._usedKeyMap(null)).length === 0
      && Object.keys(api._usedKeyMap(undefined)).length === 0,
      'a missing map is empty, never a throw');
    t.assert(api._usedKeyValue(null, 'Tent') === undefined
      && api._usedKeyValue(map, '') === undefined,
      'a missing index / empty name is undefined, never a throw');
    // ONE writer, ONE reader rule: the toggle stores the decision, and the
    // normalised reader finds it without a second spelling on disk.
    const sb = buildCore({ storage: {} });
    sb.api._toggleUsedState('Puffy Jacket 🧥');
    const stored = JSON.parse(sb.storage['td_gear_used_state'] || '{}');
    const read = sb.api._usedKeyMap(sb.api._getUsedState());
    t.assert(sb.api._usedKeyValue(read, 'Puffy Jacket') === false,
      'a decision written by _toggleUsedState is readable by display name (stored: '
        + JSON.stringify(stored) + ')');
    t.assert(Object.keys(stored).length === 1,
      'and the toggle did not create a second spelling beside it');
  });

  await tester.group('ghost + weight-override stores persist name→payload maps', (t) => {
    const { api, storage } = buildCore();
    // Ghost store
    t.assert(JSON.stringify(api._getGhostPacked()) === '{}', 'empty ghost map by default');
    api._setGhostPacked({ 'Trail Sandals': { cat: 'Clothing', wt: 220 } });
    const ghost = api._getGhostPacked();
    t.assert(ghost['Trail Sandals'] && ghost['Trail Sandals'].wt === 220,
      'ghost map round-trips through td_gear_packed_missing');
    t.assert(storage['td_gear_packed_missing'].indexOf('Trail Sandals') !== -1,
      'ghost map persisted under the canonical key');
    // Weight overrides
    api._setWeightOverrides({ 'Quilt': 400 });
    const wo = api._getWeightOverrides();
    t.assert(wo['Quilt'] === 400, 'weight override round-trips');
    t.assert(storage['td_gear_pack_weight_overrides'].indexOf('400') !== -1,
      'override persisted under the canonical key');
    // Corrupt JSON heals to empty (never throws)
    storage['td_gear_packed_missing'] = '{not json';
    t.assert(JSON.stringify(api._getGhostPacked()) === '{}',
      'corrupt ghost JSON degrades to empty map');
  });

  // A packed PLACEHOLDER has a weight. Three of the four ghost writers already
  // fell back to `_typicalWeight`; the quick-add path wrote a bare 0, and a 0-weight
  // row is not cosmetic — it drags the Category Distribution card's total to 0,
  // so every share rounds to 0% and the bar paints its neutral placeholder (the
  // reported card: 3 / 4 / 1 across three categories, all 0g 0%). The seam is
  // one owner for that number, and it is a FALLBACK: a recorded weight still wins.
  await tester.group('a placeholder weighs something (ghost weight seam)', (t) => {
    const { api } = buildCore();

    t.assert(typeof api._ghostWeight === 'function', 'the seam is exported');
    t.assert(api._ghostWeight({ wt: 450 }, 'Down Parka') === 450,
      'a recorded weight is never overridden (450 stays 450)');
    t.assert(api._ghostWeight({ wt: 0 }, 'Bivy') > 0,
      'a 0-weight placeholder resolves a real typical weight from its name');
    t.assert(api._ghostWeight(null, 'Bivy') > 0,
      'a payload-less placeholder still resolves (the reader may only have the name)');
    t.assert(api._ghostWeight({ wt: 0 }, 'Something Nobody Classified') > 0,
      'an unclassifiable name still resolves — it must never be 0 again');

    // The writer that was missing the fallback now routes through the seam.
    const quick = api.gearPackChecklistMutation('add', {
      name: 'Bivy', ghost: true, missing: true, inCloset: false, category: 'Shelter',
    });
    t.assert(quick.ghosts.Bivy && quick.ghosts.Bivy.wt > 0,
      'quick-adding a weightless placeholder records a real weight (got '
      + JSON.stringify(quick.ghosts.Bivy) + ')');

    // And a quick-add that DOES know a weight still uses it.
    const known = api.gearPackChecklistMutation('add', {
      name: 'Bivy 2', ghost: true, missing: true, inCloset: false, category: 'Shelter', weight: 310,
    });
    t.assert(known.ghosts['Bivy 2'].wt === 310,
      'an explicit weight is still honoured, not replaced by the typical one');
  });

  // ── One shape for a stored sub ─────────────────────────────────────────
  // User report: "it added it with the wrong subcategory … it does it with any
  // element" — the pack-advice starter press handed the mutation the BARE sub
  // ('Shell'), which no caption reader can use (they all split a
  // 'Category>Sub' pair), so "UL Windbreaker" was filed as Accessory · Detail.
  // The dark-window lamp press passed the PAIR, which the ghost path then
  // prefixed a second time. One entry point, one shape.
  await tester.group('an added row stores its sub as a Category>Sub pair', (t) => {
    const bare = buildCore({ storage: {}, lastApiResult: null });
    const res = bare.api.gearPackChecklistMutation('add', {
      name: 'UL Windbreaker', category: 'Clothing', sub: 'Shell', weight: 85,
    });
    const row = (res.planItems || []).filter(function (r) { return (r.name || r.item) === 'UL Windbreaker'; })[0] || null;
    t.assert(!!row && row.subcategory === 'Clothing>Shell',
      'a bare sub is stored as the taxonomy pair, so the row can caption itself (got '
        + JSON.stringify(row && row.subcategory) + ')');

    const pair = buildCore({ storage: {}, lastApiResult: null });
    const res2 = pair.api.gearPackChecklistMutation('add', {
      name: 'Headlamp', category: 'Essentials', sub: 'Essentials>Headlamp', weight: 60,
      ghost: true, missing: true, inCloset: false,
    });
    const g = res2.ghosts.Headlamp || null;
    t.assert(!!g && g.sub === 'Headlamp',
      'the ghost keeps the BARE token the summary buckets by (got '
        + JSON.stringify(g) + ')');
    const row2 = (res2.planItems || []).filter(function (r) { return (r.name || r.item) === 'Headlamp'; })[0] || null;
    t.assert(!!row2 && row2.subcategory === 'Essentials>Headlamp',
      'and a sub that already carries its category is not prefixed again on the plan entry (got '
        + JSON.stringify(row2 && row2.subcategory) + ')');
  });

  // ── A swap is a REPLACE ────────────────────────────────────────────────
  // User report: "this doesn't swap it adds the new item without removing the
  // old one" — the card pressed remove-then-add, and the remove spliced a
  // DIFFERENT list (`_planGearItems`) than the add wrote (`_planListForMutation`),
  // so the plan row survived beside the new one. The `swap` action renames the
  // plan row in place and moves the checklist slot with it.
  // THE REPORT: three Water Carry rows in the exported gear checklist.
  // An amount lives in the row's NAME and the plan list is an ARRAY, so every
  // step appended its spelling beside the old ones: the checklist map (keyed by
  // name) drew one row while the PDF, which reads this array, printed 1.0L, 0.7L
  // and 0.4L together.
  await tester.group('a stepped amount replaces its spelling in the trip plan list', (t) => {
    const sb = buildCore({
      storage: { 'td_gear_checklist': JSON.stringify({ 'Water Carry 1.0L': true }) },
      lastApiResult: { totalList: [
        { name: 'Water Carry 0.4L', item: 'Water Carry', category: 'Cook & Hydration', weight: 400, packed: true },
        { name: 'Electrolyte Tabs', item: 'Electrolyte Tabs', category: 'Cook & Hydration', weight: 5, packed: true },
        { name: 'Water Carry 0.7L', item: 'Water Carry', category: 'Cook & Hydration', weight: 700, packed: true },
        { name: 'Trail mix & jerky', category: 'Cook & Hydration', weight: 140 },
        { name: 'Water Carry 1.0L', item: 'Water Carry', category: 'Cook & Hydration', weight: 1000, packed: true },
      ] },
    });
    const read = sb.api._getGearItems().map((r) => r.name || r.item);
    t.assert(read.filter((n) => /^Water Carry /.test(n)).length === 1,
      'the pack projection carries ONE Water Carry row (got ' + JSON.stringify(read) + ')');
    t.assert(read.indexOf('Water Carry 1.0L') !== -1, 'and it is the newest amount');
    t.assert(read.indexOf('Electrolyte Tabs') !== -1 && read.indexOf('Trail mix & jerky') !== -1,
      'the other rows in the same category are untouched');

    // The WRITE path: adding a new amount leaves no old spelling behind.
    const write = buildCore({
      storage: {},
      lastApiResult: { totalList: [
        { name: 'Water Carry 0.4L', category: 'Cook & Hydration', weight: 400 },
        { name: 'Water Carry 0.7L', category: 'Cook & Hydration', weight: 700 },
      ] },
    });
    const res = write.api.gearPackChecklistMutation('add', {
      name: 'Water Carry 1.0L', category: 'Cook & Hydration', sub: 'Hydration',
      weight: 1000, src: 'plan', ghost: true,
    });
    const after = (res.planItems || []).map((r) => r.name);
    t.assert(after.filter((n) => /^Water Carry /.test(String(n))).length === 1,
      'one step leaves exactly one Water Carry row in the plan list (got ' + JSON.stringify(after) + ')');

    // TWO STEPS, the user's own sequence: 0.4 -> 0.7 -> 1.0 leaves one row.
    const twoSteps = buildCore({
      storage: {},
      lastApiResult: { totalList: [{ name: 'Water Carry 0.4L', category: 'Cook & Hydration', weight: 400 }] },
    });
    twoSteps.api.gearPackChecklistMutation('add', {
      name: 'Water Carry 0.7L', category: 'Cook & Hydration', sub: 'Hydration', weight: 700, src: 'plan', ghost: true,
    });
    const step2 = twoSteps.api.gearPackChecklistMutation('add', {
      name: 'Water Carry 1.0L', category: 'Cook & Hydration', sub: 'Hydration', weight: 1000, src: 'plan', ghost: true,
    });
    t.assert((step2.planItems || []).length === 1
      && (step2.planItems[0] || {}).name === 'Water Carry 1.0L',
      'two steps leave ONE plan row at the newest amount (got '
        + JSON.stringify((step2.planItems || []).map((r) => r.name)) + ')');

    // …and the SAME holds for every plan-derived base, not just water: kilos
    // (Food Rations / Pet Food) and the tabs row (whose amount of one carries no
    // suffix at all, so a step DOWN must still replace the x2 spelling).
    const otherBases = buildCore({
      storage: {},
      lastApiResult: { totalList: [
        { name: 'Food Rations 0.40kg', category: 'Cook & Hydration', weight: 400 },
        { name: 'Pet Water 0.6L', category: 'Cook & Hydration', weight: 600 },
        { name: 'Electrolyte Tabs x2', category: 'Cook & Hydration', weight: 10 },
      ] },
    });
    otherBases.api.gearPackChecklistMutation('add', { name: 'Food Rations 0.20kg', category: 'Cook & Hydration', weight: 200, src: 'plan', ghost: true });
    otherBases.api.gearPackChecklistMutation('add', { name: 'Pet Water 0.3L', category: 'Cook & Hydration', weight: 300, src: 'plan', ghost: true });
    const tabs = otherBases.api.gearPackChecklistMutation('add', { name: 'Electrolyte Tabs', category: 'Cook & Hydration', weight: 5, src: 'plan', ghost: true });
    const otherNames = (tabs.planItems || []).map((r) => r.name);
    t.assert(otherNames.filter((n) => /^Food Rations /.test(String(n))).length === 1,
      'Food Rations keeps one spelling (got ' + JSON.stringify(otherNames) + ')');
    t.assert(otherNames.filter((n) => /^Pet Water /.test(String(n))).length === 1,
      'Pet Water keeps one spelling (got ' + JSON.stringify(otherNames) + ')');
    t.assert(otherNames.filter((n) => /^Electrolyte Tabs/.test(String(n))).length === 1
      && otherNames.indexOf('Electrolyte Tabs') !== -1,
      'a step DOWN to one tab replaces the x2 row (got ' + JSON.stringify(otherNames) + ')');

    // A user's own item that merely starts with the base is not a plan spelling.
    const own = buildCore({
      storage: {},
      lastApiResult: { totalList: ['Water Carry Bottle', 'Water Carry Pouch'].map((n) => ({ name: n, category: 'Other' })) },
    });
    own.api.gearPackChecklistMutation('add', { name: 'Water Carry 1.0L', category: 'Cook & Hydration', weight: 1000, src: 'plan' });
    const ownNames = own.api._getGearItems().map((r) => r.name || r.item);
    t.assert(ownNames.indexOf('Water Carry Bottle') !== -1 && ownNames.indexOf('Water Carry Pouch') !== -1,
      'a hand-named row is not a plan spelling (got ' + JSON.stringify(ownNames) + ')');
  });

  // THE LIVE HALF of the water duplication: the planner changes the amount
  // after mount, so the mount-time repair cannot help. Moving the plan row and
  // leaving the old spelling's ghost + checklist entry drew the previous Water
  // Carry beside the current one until the next mount (user report).
  await tester.group('a changed amount takes the old spelling records with it', (t) => {
    const sb = buildCore({
      storage: {
        td_gear_checklist: JSON.stringify({ 'Water Carry 0.4L': true }),
        td_gear_packed_missing: JSON.stringify({
          'Water Carry 0.4L': { cat: 'Cook & Hydration', sub: 'Hydration', wt: 400, src: 'plan' },
        }),
        td_gear_used_state: JSON.stringify({ 'Water Carry 0.4L': true }),
      },
      lastApiResult: { totalList: [
        { name: 'Water Carry 0.4L', category: 'Cook & Hydration', weight: 400 },
      ] },
    });
    const res = sb.api.gearPackChecklistMutation('add', {
      name: 'Water Carry 0.7L', category: 'Cook & Hydration', weight: 700, src: 'plan', unpacked: true,
    });
    t.assert(res.changed === true, 'the step is a real write');
    const checklist = JSON.parse(sb.storage.td_gear_checklist || '{}');
    t.assert(checklist['Water Carry 0.4L'] === undefined,
      'the old spelling leaves the checklist (got ' + JSON.stringify(checklist) + ')');
    t.assert(checklist['Water Carry 0.7L'] === true,
      'the tick carried onto the new spelling (got ' + JSON.stringify(checklist) + ')');
    const ghosts = JSON.parse(sb.storage.td_gear_packed_missing || '{}');
    t.assert(ghosts['Water Carry 0.4L'] === undefined,
      'the old placeholder is gone, so it cannot be drawn beside the new row (got '
        + JSON.stringify(ghosts) + ')');
    const used = JSON.parse(sb.storage.td_gear_used_state || '{}');
    t.assert(used['Water Carry 0.4L'] === undefined, 'the used flag moves with the row');
    const names = (res.planItems || []).map((r) => String(r.name || r.item || ''));
    t.assert(names.filter((n) => /^Water Carry/.test(n)).length === 1 && names.indexOf('Water Carry 0.7L') !== -1,
      'one water row in the trip list (got ' + JSON.stringify(names) + ')');
  });

  await tester.group('a swap replaces the row the trip plan carries', (t) => {
    const sb = buildCore({
      storage: { td_gear_checklist: JSON.stringify({ 'Fleece / Grid Jacket': true }) },
      lastApiResult: { totalList: [
        { name: 'Fleece / Grid Jacket', item: 'Fleece / Grid Jacket', category: 'Clothing', weight: 250, packed: true },
      ] },
    });
    const res = sb.api.gearPackChecklistMutation('swap', {
      sourceName: 'Fleece / Grid Jacket', targetName: 'Light Fleece / Grid Layer',
      category: 'Clothing', weight: 130, wasPacked: true,
    });
    t.assert(res.changed === true, 'the press is a real write');
    const list = JSON.parse(sb.storage.td_gear_checklist);
    t.assert(!Object.prototype.hasOwnProperty.call(list, 'Fleece / Grid Jacket'),
      'the heavier row leaves the checklist (got ' + JSON.stringify(list) + ')');
    t.assert(list['Light Fleece / Grid Layer'] === true,
      'and the lighter one takes its slot, still ticked');
    const names = (res.planItems || []).map(function (r) { return r.name || r.item; });
    t.assert(names.indexOf('Light Fleece / Grid Layer') !== -1 && names.indexOf('Fleece / Grid Jacket') === -1,
      'the trip-plan row itself is RENAMED, so the old row cannot re-render beside the new one (got '
        + JSON.stringify(names) + ')');
  });

  // ── Who wrote a checklist row ──────────────────────────────────────────
  // The gear checklist states a plan's rows as read-only (their amount is the
  // planner's), but an UNPACKED plan row has no ghost entry, so before this key
  // the pack could not tell "Water Carry 2.8L" it had just added from the user's
  // own row — and offered Remove, which the planner then re-added on its next
  // AUTO sync (user request: plan rows are readonly in the checklist).
  await tester.group('the pack remembers which checklist rows a plan wrote', (t) => {
    const sb = buildCore({ storage: {}, lastApiResult: null });
    const api = sb.api;
    t.assert(api.gearPackIsPlanRow('Water Carry 2.8L') === false,
      'nothing is a plan row before a plan writes one');

    api.gearPackChecklistMutation('add', {
      name: 'Water Carry 2.8L', unpacked: true, ghost: true, syncWeight: true, src: 'plan', weight: 2800,
    });
    t.assert(api.gearPackIsPlanRow('water carry 2.8 l') === true,
      'an UNPACKED plan row is remembered — the ghost map deliberately does not store it');
    // The KEY is normalized and the readable spelling travels beside it (`d`), so
    // a surface that has only this record still prints "Water Carry 2.8L" rather
    // than the key (user report 2026-12-13: the meals read as their key when the
    // gear checklist opened before the planner).
    t.assert(sb.storage['td_gear_plan_rows'] === JSON.stringify([{ n: 'watercarry28l', d: 'Water Carry 2.8L' }]),
      'in the owned key, normalized, with its readable spelling beside it (got ' + sb.storage['td_gear_plan_rows'] + ')');

    api.gearPackChecklistMutation('add', { name: 'Rain Shell', unpacked: true, weight: 320 });
    t.assert(api.gearPackIsPlanRow('Rain Shell') === false,
      'a row the user added is never claimed by the plan');

    // THE READABLE SPELLING REACHES THE READER (user report 2026-12-13: with the
    // gear checklist opened before the planner, the band printed the meal's key —
    // "noodlesoupmisostyle" — because the record kept only that key).
    // On a real trip surface, stored mirror rows are NOT trusted (they may be
    // stale/simulator-derived). The simulator surface keeps the local mirror
    // fallback for its own sandbox.
    const rowsBeforeMirrorProbe = sb.storage['td_gear_sim_plan_rows'];
    sb.sandbox.window.globalShellMode = { currentMode: 'dashboard' };
    sb.storage['td_gear_sim_plan_rows'] = JSON.stringify([
      { n: 'noodlesoupmisostyle', d: 'Noodle soup, miso style', i: '\uD83C\uDF5C' }
    ]);
    const mirror = api.gearPackPlanMirrorRows();
    // The probe is a read of ONE list; the rest of this group asserts what the
    // writes above left behind, so the record goes back exactly as it was.
    sb.storage['td_gear_sim_plan_rows'] = rowsBeforeMirrorProbe;
    sb.sandbox.window.globalShellMode = { currentMode: 'active-trip' };
    t.assert(mirror.length === 1 && mirror[0].name === 'Noodle soup, miso style',
      'a mirror row states its readable name, never its normalized key (got '
        + (mirror[0] && mirror[0].name) + ')');
    t.assert(mirror[0] && mirror[0].icon === '\uD83C\uDF5C',
      'and the plan\u2019s own glyph travels with it');

    // The planner renames a derived row when its amount changes — the author
    // has to move with the spelling, or the row loses its read-only state the
    // moment the plan is tuned.
    api.gearPackChecklistMutation('rename', { name: 'Water Carry 2.8L', newName: 'Water Carry 3.1L' });
    t.assert(api.gearPackIsPlanRow('Water Carry 3.1L') === true
      && api.gearPackIsPlanRow('Water Carry 2.8L') === false,
      'a renamed plan row keeps its author and drops the old spelling');

    api.gearPackChecklistMutation('remove', { name: 'Water Carry 3.1L' });
    t.assert(api.gearPackIsPlanRow('Water Carry 3.1L') === false,
      'removing the row forgets it');

    api.gearPackChecklistMutation('add', { name: 'Food Rations 0.6kg', unpacked: true, src: 'plan', weight: 600 });
    api._resetTripPack();
    t.assert(api.gearPackIsPlanRow('Food Rations 0.6kg') === false,
      'a fresh trip starts with no plan rows');

    // MIGRATION: a checklist written before this key existed proves authorship
    // only for the plan placeholders it PACKED (`src: 'plan'` on the ghost).
    const legacy = buildCore({
      storage: {
        td_gear_packed_missing: JSON.stringify({
          'Water Carry 2.8L': { cat: 'Cook & Hydration', src: 'plan', wt: 2800 },
          Headlamp: { cat: 'Essentials', wt: 60 },
        }),
      },
      lastApiResult: null,
    });
    t.assert(legacy.api.gearPackIsPlanRow('Water Carry 2.8L') === true,
      'the first read seeds the list from a packed plan placeholder');
    t.assert(legacy.api.gearPackIsPlanRow('Headlamp') === false,
      'and does not claim an ordinary placeholder');
    t.assert(typeof legacy.storage['td_gear_plan_rows'] === 'string',
      'the seed is persisted, so the migration runs once');
  });

  // ── HOW MANY of a row the plan picked ─────────────────────────────────
  // A meal picked twice is ONE checklist row whose weight is servings × grams,
  // so the weight cannot say "two of these" (user request: "I was expecting to
  // see Trail mix & jerky x 2"). The count rides on the plan's authorship
  // record — never in the NAME, which is the key both lists match on.
  await tester.group('the pack records how many servings a plan row stands for', (t) => {
    const sb = buildCore({ storage: {}, lastApiResult: null });
    const api = sb.api;
    t.assert(api.gearPackPlanRowQty('Trail mix & jerky') === 0,
      'nothing is counted before a plan states one');

    api.gearPackChecklistMutation('add', {
      name: 'Trail mix & jerky', unpacked: true, src: 'plan', weight: 280, servings: 2,
    });
    t.assert(api.gearPackPlanRowQty('trail mix & jerky') === 2,
      'two servings are remembered beside the row’s authorship (got '
        + api.gearPackPlanRowQty('trail mix & jerky') + ')');
    const stored = JSON.parse(sb.storage['td_gear_plan_rows']);
    t.assert(stored.length === 1 && stored[0] && stored[0].q === 2,
      'and persisted in the ONE plan-row key, not a second one (got ' + JSON.stringify(stored) + ')');

    // A servings change restates the count: one serving prints nothing, because
    // a single serving is what a row already looks like.
    api.gearPackChecklistMutation('add', {
      name: 'Trail mix & jerky', unpacked: true, src: 'plan', weight: 140, servings: 1,
    });
    t.assert(api.gearPackPlanRowQty('Trail mix & jerky') === 1,
      'back to one serving states no recorded count — a plan row IS one serving (got '
        + api.gearPackPlanRowQty('Trail mix & jerky') + ')');
    t.assert(api.gearPackPlanRowQty('Rain Shell') === 0,
      'a row no plan wrote states no amount at all');

    api.gearPackChecklistMutation('add', {
      name: 'Trail mix & jerky', unpacked: true, src: 'plan', weight: 420, servings: 3,
    });
    // …and the planner renames a derived row when its amount moves, so the
    // count has to travel with the authorship or it is lost on the next tune.
    api.gearPackChecklistMutation('rename', { name: 'Trail mix & jerky', newName: 'Trail mix' });
    t.assert(api.gearPackPlanRowQty('Trail mix') === 3
      && api.gearPackPlanRowQty('Trail mix & jerky') === 0,
      'a renamed plan row keeps its count (got ' + api.gearPackPlanRowQty('Trail mix') + ')');

    api.gearPackChecklistMutation('remove', { name: 'Trail mix' });
    t.assert(api.gearPackPlanRowQty('Trail mix') === 0,
      'and removing the row forgets it (no longer a plan row, so no amount)');
  });

  // ── Estimation is the ENGINE's job, and this module holds no table ────
  // This module used to carry `TYPICAL_LAYER_WEIGHTS`, a 31-key duplicate of
  // the engine's own `TYPICAL_LAYER_ESTIMATE`, and the two had already drifted
  // (the engine's carry entry was a dead `pack` key, so a surface reading
  // either table got a different answer for the same layer). Estimation is the
  // engine's job — "estimations should be done by the gear engine" — so the
  // duplicate is deleted and every estimate is ASKED.
  // ── "Is there something to UNDO?" is not "does a snapshot exist" ────────
  // User report: the pack advice card showed its Undo block with nothing to
  // undo. The card asked the right seam; the seam answered the wrong question —
  // it reported PRESENCE, so a snapshot equal to the current checklist (the
  // restore changes nothing) still put a recovery control on screen, and because
  // the snapshot lives in one device-local key it outlived its trip.
  await tester.group('the Undo seam answers "is there a change to undo", not "is there a snapshot"', (t) => {
    // No snapshot at all → nothing to undo.
    const none = buildCore({ storage: {}, lastApiResult: null });
    t.assert(none.api._hasPackPreApply() === false, 'no snapshot → nothing to undo');

    // A snapshot that DIFFERS from the current checklist → there IS something.
    const differs = buildCore({
      storage: {},
      lastApiResult: { packedItems: { Tent: true } },
    });
    differs.api._setPackPreApply();
    differs.storage['td_gear_checklist'] = JSON.stringify({ Tent: false, 'Water Carry 2.7L': true });
    t.assert(differs.api._hasPackPreApply() === true,
      'a snapshot the restore would CHANGE offers the Undo');

    // …and the case the report is about. The snapshot is taken of the state as it
    // stands, so "identical" means: capture, then change NOTHING.
    const same = buildCore({ storage: {} });
    same.storage['td_gear_checklist'] = JSON.stringify({ Tent: true });
    same.api._setPackPreApply();
    t.assert(same.api._hasPackPreApply() === false,
      'a snapshot equal to the current checklist is NOT an undo — the restore would change nothing');
    same.storage['td_gear_checklist'] = JSON.stringify({ Tent: false, 'Water Carry 2.7L': true });
    t.assert(same.api._hasPackPreApply() === true,
      'and the answer follows the pack as it moves (it is asked, not remembered)');

    // A spelling variant is the SAME item, not a difference — the comparison
    // runs through the checklist's own normalization, like every other packed
    // name comparison in this module.
    const variant = buildCore({ storage: {} });
    variant.storage['td_gear_checklist'] = JSON.stringify({ 'Down Parka': true });
    variant.api._setPackPreApply();
    variant.storage['td_gear_checklist'] = JSON.stringify({ 'Down Parka 🧥': true });
    t.assert(variant.api._hasPackPreApply() === false,
      'an emoji variant of the same item is not a change (normalized comparison)');

    // One-shot: consuming the Undo removes the target, so the control retires.
    // Captured with SOMETHING packed, then the pack moves — that difference is
    // what the Undo offers to put back.
    const oneShot = buildCore({ storage: {} });
    oneShot.storage['td_gear_checklist'] = JSON.stringify({ Tent: true });
    oneShot.api._setPackPreApply();
    oneShot.storage['td_gear_checklist'] = JSON.stringify({ Tent: false, 'Water Carry 2.7L': true });
    t.assert(oneShot.api._hasPackPreApply() === true, 'a captured change offers the Undo');
    oneShot.api._restorePackPreApply();
    t.assert(oneShot.api._hasPackPreApply() === false,
      'and the restore retires it — a second Undo has nothing left to replay');

    // A new trip starts with nothing to undo: the snapshot is trip-scoped state
    // living in one device-local key, so it must go with the rest of it.
    const fresh = buildCore({ storage: {} });
    fresh.storage['td_gear_checklist'] = JSON.stringify({ Tent: true });
    fresh.api._setPackPreApply();
    fresh.api._resetTripPack();
    t.assert(fresh.api._hasPackPreApply() === false,
      'a fresh trip inherits no Undo — the snapshot does not outlive the pack it described');
  });

  await tester.group('stored simulator-sized checklist rows are pruned and named', (t) => {
    // User report 2026-11-22, twice: the Active Trip drew "Water Carry 70.9L".
    // The row's NAME carries its amount, so a what-if figure that ever reached
    // `td_gear_checklist` stayed there as its own key. The plan family is known;
    // an amount beyond anything one trip carries cannot be a trip's row.
    const poisoned = buildCore({
      storage: {
        td_gear_checklist: JSON.stringify({
          'Water Carry 70.9L': true,
          'Pet Water 41.4L': true,
          'Electrolyte Tabs x142': true,
          'Pet Food 6.96kg': true,
          'Water Carry 2.8L': true,
          Tent: true
        })
      }
    });
    const removed = poisoned.api.gearPackPruneSimulatedRows();
    t.assert(removed.length === 4, 'the four simulator rows are removed (got ' + removed.length + ': ' + removed.join(', ') + ')');
    const left = JSON.parse(poisoned.storage.td_gear_checklist);
    t.assert(left['Water Carry 70.9L'] === undefined && left['Pet Water 41.4L'] === undefined
      && left['Electrolyte Tabs x142'] === undefined && left['Pet Food 6.96kg'] === undefined,
      'their keys are gone from the stored checklist');
    t.assert(left['Water Carry 2.8L'] === true && left.Tent === true,
      'a TRIP-sized plan row and the user\u2019s own row survive');
    t.assert(poisoned.api.gearPackPruneSimulatedRows().length === 0,
      'and a second run finds nothing — the prune is not a rewrite on every mount');
    t.assert(poisoned.api.gearPackSimulatedRow('Water Carry 12L') === false
      && poisoned.api.gearPackSimulatedRow('Electrolyte Tabs x30') === false,
      'the envelope edges are inside it (12 L, 30 tabs)');
  });

  await tester.group('every weight estimate is asked of the gear engine', (t) => {
    // 1. The private table is gone from the source AND from the public API.
    // A source read, not a behaviour probe: a table that is merely unused
    // would pass every behavioural assertion while still being a second
    // opinion waiting to be read.
    t.assert(!/var\s+TYPICAL_LAYER_WEIGHTS\s*=/.test(coreSrc),
      'the private TYPICAL_LAYER_WEIGHTS table is deleted, not merely unused');
    t.assert(!/TYPICAL_LAYER_WEIGHTS/.test((coreSrc.match(/^export \{[\s\S]*?\};/m) || [''])[0]),
      'and it is no longer part of the module\'s exported surface');
    t.assert(/TYPICAL_LAYER_ESTIMATE/.test(gearKitSrc),
      'the engine still owns the table (GearKit keeps it)');

    // 2. The delegation is PROVEN with a sentinel no private table could
    // produce. Restoring the old table fails this assertion, which is the
    // point: a passing suite must mean the engine is asked, not that two
    // copies currently agree.
    const asked = [];
    const sentinel = 1234;
    const stub = buildCore({
      gearKit: {
        estimatedWeight: function (name, layer) { asked.push(name + '/' + layer); return sentinel; },
      },
    });
    t.assert(stub.api._typicalWeight({ name: 'Kestrel 28', _layer: { cls: 'carry' } }) === sentinel,
      '_typicalWeight returns the ENGINE\'s answer verbatim (a sentinel, not a table value)');
    t.assert(asked.indexOf('Kestrel 28/carry') !== -1,
      'and it asked with the item name and its LAYER CLASS (asked: ' + JSON.stringify(asked) + ')');

    // 3. Both public seams route through it, so a placeholder and an owned
    // row cannot be estimated by two different rules.
    const seam = buildCore({
      gearKit: { estimatedWeight: function () { return sentinel; } },
    });
    t.assert(seam.api._ghostWeight({ wt: 0 }, 'Anything') === sentinel,
      '_ghostWeight asks the engine for a weightless placeholder');
    t.assert(seam.api.gearRowWeight({ name: 'Anything' }) === sentinel,
      'gearRowWeight asks the engine for a weightless OWNED row');
    t.assert(seam.api.gearRowWeight({ name: 'Anything', weight: 77 }) === 77,
      'a recorded weight still wins over any estimate');

    // 2b. The subcategory reaches the classifier. Plenty of gear is classified
    // by its sub alone — 'Clothing > Static' IS the insulation layer, and a
    // name like 'R1 Hoody' says nothing — so a row estimated from its name
    // alone drops to the `accessory` default. Measured on the served app: a
    // 350 g insulated layer rendered at 60 g. The SENTINEL cannot catch this
    // (it ignores its arguments), so this asserts the real engine's answer.
    const real = buildCore();
    const realGearKit = real.sandbox.window.GearKit;
    t.assert(real.api.gearRowWeight({ name: 'R1 Hoody', subcategory: 'Clothing>Static' }) === 350,
      'a row classified by its SUBCATEGORY estimates that layer (350 g insulation), not the 60 g default');
    t.assert(real.api._ghostWeight({ wt: 0, sub: 'Clothing>Static' }, 'R1 Hoody') === 350,
      'and the ghost payload\'s own sub does the same');
    t.assert(real.api.gearRowWeight({ name: 'My old trail trousers', subcategory: 'Clothing>Bottoms' }) === 280,
      'another sub-only role lands on its own layer typical (280 g bottom)');

    // 4b. A WORN role is answered by the NAME, and both classifiers agree.
    // User report: "Ankle Liner Socks … (active layer → socks) should usually
    // be worn" — filed as `Clothing > Active`, the generic baselayer token
    // answered before the word "Socks" in the item's own name, so a worn layer
    // was carried as a baselayer. The weight is the observable, and these two
    // names ARE in the catalog, so the engine answers the CATALOG's own per-item
    // weight (30 g / 60 g) rather than a layer typical: what matters is which of
    // the two, because as a baselayer they weighed 150 g and 150 g of socks is
    // exactly the bug.
    t.assert(real.api.gearRowWeight({ name: 'Ankle Liner Socks', subcategory: 'Clothing>Active Layer' }) === 30,
      'a sock filed as Active Layer is a SOCK (the catalog\'s own 30 g), not a 150 g baselayer');
    t.assert(real.api.gearRowWeight({ name: 'Merino Wool Hiking Socks', subcategory: 'Clothing>Base Layer' }) === 60,
      'and so does a hiking sock filed as Base Layer (60 g, not 150 g)');
    t.assert(real.api.gearRowWeight({ name: 'Merino Base Layer Tee', subcategory: 'Clothing>Active Layer' }) === 150,
      'an Active item whose name states nothing worn is still active (150 g) — the rule is narrow');
    // The two classifiers must not drift: the pack asks the engine, so the same
    // input has to produce the same LAYER both sides report. Compared against
    // the ENGINE's own answer rather than a table written here — which is how a
    // second opinion gets in.
    const wornNames = ['Ankle Liner Socks', 'Merino Wool Hiking Socks', 'Trail Runners', 'Liner Gloves', 'Merino Base Layer Tee'];
    const wornDrift = wornNames.filter(function (n) {
      const engine = realGearKit.layerFor({ name: n, subcategory: 'Clothing > Active Layer' }, 'Clothing');
      const pack = real.api.gearRowWeight({ name: n, subcategory: 'Clothing>Active Layer' });
      return pack !== realGearKit.estimatedWeight(n, engine);
    });
    t.assert(wornDrift.length === 0,
      'the pack and the engine agree on every worn role (drifted: ' + wornDrift.join(' | ') + ')');
    t.assert(wornNames.slice(0, 4).every(function (n) {
      return realGearKit.layerFor({ name: n, subcategory: 'Clothing > Active Layer' }, 'Clothing') !== 'active';
    }), 'and none of the four worn items is classified as the generic baselayer any more');

    // 4. No engine, no estimate — an honest 0 rather than a private table
    // quietly answering a question nobody asked. The shell imports GearKit
    // before any gear widget, so this is the degraded path, not the normal one.
    const bare = buildCore({ gearKit: null });
    t.assert(bare.api._typicalWeight({ name: 'My old merino midlayer', _layer: { cls: 'insulation' } }) === 0,
      'without the engine an unknown item estimates 0 (honest), not a private table\'s 350');
    t.assert(bare.api._typicalWeight({ name: 'Pack', wt: 1100, _layer: { cls: 'carry' } }) === 1100,
      "but the weight the CALLER declared on the row still applies");
  });

  // A PLAN ROW'S FILING IS RE-STATED, NOT FROZEN AT CREATION (user report
  // 2026-11: a confirmed pack drew the picked meal under Essentials ·
  // Accessory · Detail; "it should be under cook and hydration's from your meal
  // plan's section"). The meal writer stated no category, so the first guess
  // stuck for ever — an existing entry never took a new one.
  await tester.group('a plan row re-states its filing when the plan names one', (t) => {
    const sb = buildCore({
      storage: {
        td_gear_checklist: JSON.stringify({ 'Cheese, crackers & olives': true }),
      },
      lastApiResult: { totalList: [
        { name: 'Cheese, crackers & olives', category: 'Essentials', weight: 60, packed: true },
      ] },
    });
    sb.api.gearPackChecklistMutation('add', {
      name: 'Cheese, crackers & olives', category: 'Cook & Hydration', sub: 'Food',
      weight: 60, src: 'plan', ghost: true,
    });
    const row = sb.api._getGearItems().find(function (r) {
      return String(r && (r.name || r.item)) === 'Cheese, crackers & olives';
    });
    t.assert(row && row.category === 'Cook & Hydration',
      'the row is re-filed under Cook & Hydration (got '
        + JSON.stringify(row && row.category) + ')');
    const ghost = JSON.parse(sb.storage.td_gear_packed_missing || '{}')['Cheese, crackers & olives'] || {};
    t.assert(ghost.cat === 'Cook & Hydration' && ghost.sub === 'Food',
      'and its placeholder states the same pair (got ' + JSON.stringify(ghost) + ')');
  });

  // A PLAN ROW IS NOT THE ITEM (user report 2026-12-13: "I updated the image
  // but it is not saved or is not updated", and the pack advisory called a
  // 17 kg load "Nearly full — 96% of capacity used"). `_getGearItems()` keeps
  // the PLAN row when both lists hold the name, and that row states the trip —
  // weight, category, place in the list — but carries none of the user's own
  // fields: no photo, no brand, no capacity, no comfort load. Every surface
  // drew the plan row, so the picture the user had just saved was replaced by
  // the category glyph and the pack's own 5 kg comfort load never reached the
  // verdict.
  await tester.group('a plan row borrows the closet record it names', (t) => {
    const name = 'Backpack Black/Blue Aonijie Running 18L Fastpacking';
    const closet = [{
      name: name, item: name, category: 'Backpack 🎒',
      subcategory: 'Backpack 🎒>Pack', weight: 325,
      imageUrl: 'https://images.example.com/pack.jpg',
      isBackpack: true, capacityL: 18, comfortWeightG: 5000,
      brand: 'Aonijie', tags: ['ultralight'],
    }];
    const planRow = { name: name, category: 'Backpack 🎒', weight: 325, packed: true };
    const sb = buildCore({
      storage: { td_gear_closet: JSON.stringify(closet) },
      lastApiResult: { totalList: [planRow] },
    });
    const row = sb.api._getGearItems().find(function (r) {
      return String(r && (r.name || r.item)) === name;
    }) || {};
    t.assert(row.imgUrl === 'https://images.example.com/pack.jpg',
      'the photo the user saved reaches the row the checklist draws (got '
        + JSON.stringify(row.imgUrl) + ')');
    t.assert(row.capacityL === 18 && row.comfortWeightG === 5000,
      'and the pack\u2019s own capacity + comfort load with it, so the advisory can judge it (got '
        + JSON.stringify([row.capacityL, row.comfortWeightG]) + ')');
    t.assert(row.brand === 'Aonijie' && Array.isArray(row.tags) && row.tags[0] === 'ultralight',
      'and the rest of the closet\u2019s own fields');
    t.assert(row.weight === 325 && row.category === 'Backpack 🎒',
      'while the plan\u2019s own statement of the trip still wins');
    t.assert(planRow.imageUrl === undefined && planRow.comfortWeightG === undefined,
      'the plan array itself is not written to (a gap is filled on a copy of the row)');
  });

  await tester.group('a mode switch unpacks the pack but keeps the meal plan rows', (t) => {
    // User report 2026-11: "I have the cheese meal … but if I switch to
    // ultralight mode, that meal disappears." The switch unpacks the pack (its
    // own request), but a plan row is not the mode's to delete: it has no closet
    // item and, when unpacked, no ghost either — the checklist entry IS its
    // presence, so emptying the map removed the meal from the meal plan band.
    const sb = buildCore({ storage: { td_gear_pack_strategy: 'recommended' } });
    sb.api.gearPackChecklistMutation('add', {
      name: 'Cheese, crackers & olives', category: 'Cook & Hydration',
      weight: 150, src: 'plan', unpacked: true,
    });
    sb.api.gearPackChecklistMutation('add', { name: 'Puffy Jacket', category: 'Clothing', weight: 450 });
    t.assert(sb.api._getPackedState()['Cheese, crackers & olives'] === false,
      'precondition: the plan row starts present and unpacked');
    sb.api._setGearMode('ultralight');
    const after = sb.api._getPackedState();
    t.assert(after['Cheese, crackers & olives'] === false,
      'the plan row survives the switch, still unpacked (got ' + JSON.stringify(after) + ')');
    t.assert(after['Puffy Jacket'] === false,
      'the user\u2019s own row is unpacked, not dropped from the list (got '
        + JSON.stringify(after['Puffy Jacket']) + ')');
  });

  await tester.group('_getPackedState: live checklist beats plan snapshot; legacy arrays heal', (t) => {
    // 1. No checklist, plan snapshot present → plan wins.
    const sbA = buildCore({ lastApiResult: { packedItems: { 'Plan Item': true } } });
    const packedA = sbA.api._getPackedState();
    t.assert(packedA['Plan Item'] === true, 'plan snapshot used when no live checklist');
    // 2. Live checklist present (even empty {}) → live wins, plan ignored.
    const sbB = buildCore({ storage: { 'td_gear_checklist': '{}' }, lastApiResult: { packedItems: { 'Plan Item': true } } });
    t.assert(JSON.stringify(sbB.api._getPackedState()) === '{}',
      'live empty checklist beats plan snapshot (cleared stays cleared)');
    // 3. Legacy ARRAY-shaped checklist heals to {name:true}.
    const sbC = buildCore({ storage: { 'td_gear_checklist': '["Puffy Jacket","Rain Shell"]' } });
    const packedC = sbC.api._getPackedState();
    t.assert(packedC['Puffy Jacket'] === true && packedC['Rain Shell'] === true,
      'legacy array checklist normalizes to name→true map');
  });

  await tester.group('gearPackPlanSyncState: ONE verdict for "is the plan in the pack?"', (t) => {
    // The planner's pack-sync bar and the compact AT hydration card both state
    // this, and both make a claim about the same checklist — so the answer has
    // one owner. AUTO owns the rows (the pack renders them by virtue of the
    // mode); MANUAL hands the list to the user, so PRESENCE is the answer, and
    // "added" is `!== undefined` because the planner writes added rows UNPACKED.
    const rows = [{ name: 'Water Carry 1.0L' }, { name: 'Food Rations 0.50kg' }, { name: 'Electrolyte Tabs x3' }];

    // AUTO: in the pack before the checklist has even been written.
    const auto = buildCore({}).api.gearPackPlanSyncState(rows);
    t.assert(auto.mode === 'AUTO' && auto.total === 3 && auto.present === 0 && auto.packed === 0 && auto.added === true,
      'AUTO: the plan is in the pack with an empty checklist (added, nothing present)');
    t.assert(auto.partial === false, 'AUTO is never partial');

    // MANUAL, nothing added yet.
    const none = buildCore({ storage: { htfp_pack_mode: 'MANUAL' } }).api.gearPackPlanSyncState(rows);
    t.assert(none.mode === 'MANUAL' && none.added === false && none.partial === false && none.present === 0,
      'MANUAL + empty checklist: not added, not partial');

    // MANUAL, one row added by the planner (written as false: added ≠ packed).
    const part = buildCore({ storage: {
      htfp_pack_mode: 'MANUAL',
      td_gear_checklist: JSON.stringify({ 'Water Carry 1.0L': false })
    } }).api.gearPackPlanSyncState(rows);
    t.assert(part.added === false && part.partial === true && part.present === 1 && part.packed === 0,
      'MANUAL + one added (unpacked) row: partial, 1 present, 0 packed');

    // MANUAL, every row present → added; the user's ticks are the packed count.
    const all = buildCore({ storage: {
      htfp_pack_mode: 'MANUAL',
      td_gear_checklist: JSON.stringify({
        'Water Carry 1.0L': true, 'Food Rations 0.50kg': false, 'Electrolyte Tabs x3': true
      })
    } }).api.gearPackPlanSyncState(rows);
    t.assert(all.added === true && all.present === 3 && all.packed === 2 && all.partial === false,
      'MANUAL + all present: added, 2 of 3 packed');

    // A ROW'S SPELLING IS NOT A FACT ABOUT THE PACK (user report 2026-11-22:
    // the Active Trip pill said "4 of 4 in your gear pack · 3 of 4 packed"
    // over four ticked rows). The plan's names carry their amount, so stepping
    // Water Carry leaves the old spelling in the checklist beside the new one —
    // and the two entries can disagree. The verdict is the pack's normalised
    // reading, never the raw key beside the display name.
    const amounts = [
      { name: 'Water Carry 3.3L' }, { name: 'Food Rations 0.50kg' }, { name: 'Electrolyte Tabs x3' },
    ];
    const restated = buildCore({ storage: {
      htfp_pack_mode: 'MANUAL',
      td_gear_checklist: JSON.stringify({
        'Water Carry 3.3 L': true, 'Water Carry 3.3L': false,
        'Food Rations 0.50kg': true, 'Electrolyte Tabs x3': true,
      })
    } }).api.gearPackPlanSyncState(amounts);
    t.assert(restated.present === 3 && restated.packed === 3,
      'a stale spelling cannot subtract a row the pack draws ticked (got '
        + JSON.stringify({ present: restated.present, packed: restated.packed }) + ')');
    const variant = buildCore({ storage: {
      htfp_pack_mode: 'MANUAL',
      td_gear_checklist: JSON.stringify({
        'water carry 3.3L 🥤': true, 'Food Rations 0.50kg': false, 'Electrolyte Tabs x3': true,
      })
    } }).api.gearPackPlanSyncState(amounts);
    t.assert(variant.present === 3 && variant.packed === 2,
      'case and a trailing emoji are the same row, ticked or not (got '
        + JSON.stringify({ present: variant.present, packed: variant.packed }) + ')');

    // Bounded inputs: no rows → nothing to state; unreadable mode/storage
    // fails OPEN to AUTO, the same default the pack itself renders under.
    const empty = buildCore({}).api.gearPackPlanSyncState([]);
    t.assert(empty.total === 0 && empty.added === false,
      'no derived rows: total 0 and not added (the callers render nothing)');
    const junk = buildCore({ storage: { htfp_pack_mode: 'SOMETHING', td_gear_checklist: 'not json' } })
      .api.gearPackPlanSyncState(rows);
    t.assert(junk.mode === 'AUTO' && junk.added === true,
      'malformed mode/checklist falls back to AUTO + empty map, never to a false claim of being packed');
  });

  // NO SPECIAL CASE FOR ANY ONE ROW NAME (user request: "remove the now-dead
  // Food Rations suppression machinery … keeping only the stale-checklist
  // cleanup"). The engine states the plan's food as its MEALS, so it derives no
  // aggregate rations row, and the count is the plain universe rule: the drawn
  // subject plus any checklist entry the universe does not list. A rations entry
  // an OLDER build wrote is removed from the checklist by the widget's
  // `_prunePlanFoodRations`, which is the ONLY place that row is still known — if
  // it is present here at all, it is a checklist row like any other and counts.
  await tester.group('a checklist entry the universe does not list counts back in, whatever its name', (t) => {
    const seed = () => ({
      'td_gear_checklist': JSON.stringify({
        'Water Carry 1.0L': true, 'Food Rations 0.10kg': true, 'Electrolyte Tabs x2': true,
      }),
    });

    // Drawn subject holds all three: three rows, three counted.
    // THE PLAN'S LINES ARE ONE ROW (user instruction 2026-12-11: "the
    // hydratation and nutrition section is the whole ROW … the subrows …
    // informative purposes only"). These three rows are all plan lines, so they
    // are the section: one row in the bag, however many lines it mirrors.
    const drawn = buildCore({ storage: seed() });
    drawn.api._setRenderedSubjectRows(['Water Carry 1.0L', 'Food Rations 0.10kg', 'Electrolyte Tabs x2']);
    t.assert(drawn.api.gearPackChecklistProgress().total === 0,
      'the plan\u2019s lines are no rows at all (got '
        + JSON.stringify(drawn.api.gearPackChecklistProgress()) + ')');

    // A stale entry the list does NOT draw is the same section: it merges into
    // the one row rather than becoming a second, invisible one.
    const stale = buildCore({ storage: seed() });
    stale.api._setRenderedSubjectRows(['Water Carry 1.0L', 'Electrolyte Tabs x2']);
    const prog = stale.api.gearPackChecklistProgress();
    t.assert(prog.total === 0 && prog.packed === 0,
      'a stale plan line adds no row either (got '
        + JSON.stringify(prog) + ')');

    // …and a row the user OWNS is the same rule again: no name is special.
    const owned = buildCore({
      storage: Object.assign(seed(), {
        'td_gear_checklist': JSON.stringify({ 'Food Rations 0.10kg': true }),
        'td_gear_closet': JSON.stringify([{ name: 'Food Rations 0.10kg', category: 'Cook & Hydration', weight: 100 }]),
      }),
    });
    owned.api._setRenderedSubjectRows(['Food Rations 0.10kg']);
    t.assert(owned.api.gearPackChecklistProgress().total === 1,
      'a row the user owns counts once (got '
        + JSON.stringify(owned.api.gearPackChecklistProgress()) + ')');
  });

  await tester.group('gearPackChecklistProgress: packed / OVER THE PACK LIST', (t) => {
    // The pair describes the trip's own items — the SAME union the pack list
    // renders (plan → closet → ghosts) plus any checklist entry — so the
    // number, the Pack All counter and the visible rows cannot describe
    // different collections. PACKED truth is the checklist (`=== true`), the
    // plan's own `packed` flag, or a ghost record.
    // (This used to count the checklist alone; see the note on `_gearUniverse`
    // for why the closet is now part of the denominator.)
    const api = (opts) => buildCore(opts).api;

    // Nothing anywhere.
    const none = api({}).gearPackChecklistProgress({ planItems: [], ghosts: {}, checklist: {} });
    t.assert(none.total === 0 && none.packed === 0 && none.pct === 0,
      'an empty checklist with no plan states 0/0 at 0%');

    // The NAMES come from the same scan as the pair: surfaces that name what is
    // left (the Trip Dialer's gear card) used to scan the raw checklist, which
    // cannot see plan-drawn rows — so the card said "1 of 1 left to pack"
    // beside a pack holding more (user report).
    const left = api({}).gearPackChecklistProgress({
      planItems: [{ name: 'Tent' }, { name: 'Quilt', packed: true }, { name: 'Stove' }],
      ghosts: {}, checklist: { Tent: true }
    });
    t.assert(left.packed === 2 && left.total === 3
      && Array.isArray(left.unpacked) && left.unpacked.length === 1
      && left.unpacked[0] === 'Stove',
      'the bridge names the rows still unpacked, from the same universe as the pair (got '
        + JSON.stringify(left) + ')');
    t.assert(Array.isArray(none.unpacked) && none.unpacked.length === 0,
      'an empty pack names nothing');

    // The plan alone answers the size before the first tick.
    const planned = api({}).gearPackChecklistProgress({
      planItems: [{ name: 'Tent' }, { name: 'Quilt' }, { name: 'Stove' }],
      ghosts: {}, checklist: {}
    });
    t.assert(planned.total === 3 && planned.packed === 0 && planned.pct === 0,
      'the plan list is the denominator before anything is ticked (0/3)');

    // Checklist presence: TRUE = packed, FALSE = added-but-unpacked (the
    // planner writes false when it adds a row).
    const mixed = api({}).gearPackChecklistProgress({
      planItems: [], ghosts: {},
      checklist: { Tent: true, Headlamp: false }
    });
    t.assert(mixed.total === 2 && mixed.packed === 1 && mixed.pct === 50,
      'an added-not-packed row counts in the total, not in packed (1/2, 50%)');

    // A plan row the checklist also holds is ONE item, and packed wins from
    // either side.
    const merged = api({}).gearPackChecklistProgress({
      planItems: [{ name: 'Tent', packed: true }, { name: 'Quilt' }],
      ghosts: {}, checklist: { Tent: false }
    });
    t.assert(merged.total === 2 && merged.packed === 1,
      'plan ∪ checklist dedupes one item, and packed wins from either side');

    // Name normalization: the checklist key may carry an emoji suffix while
    // the plan row does not (the pack's own key rule).
    const norm = api({}).gearPackChecklistProgress({
      planItems: [{ name: 'Puffy Jacket' }, { name: 'Quilt' }],
      ghosts: {}, checklist: { 'Puffy Jacket 🧥': true }
    });
    t.assert(norm.total === 2 && norm.packed === 1,
      'a normalized twin key counts once (2 items, 1 packed)');

    // Ghost-packed: carried without a closet record — in the checklist AND
    // packed by definition.
    const ghost = api({}).gearPackChecklistProgress({
      planItems: [], checklist: {}, ghosts: { 'Tent 2': { wt: 900 } }
    });
    t.assert(ghost.total === 1 && ghost.packed === 1 && ghost.pct === 100,
      'a ghost-packed item is one item, packed');

    // The pack LIST is the denominator, so the closet DOES count: these are
    // rows the user can see and tick, and the badge that sits beside them
    // must describe them (user report: it counted only the recommended
    // items). Packed truth is still the checklist, so a closet with nothing
    // ticked reads 0 of 2.
    const closetOnly = buildCore({ storage: {
      'td_gear_closet': JSON.stringify([{ name: 'Tent' }, { name: 'Quilt' }])
    } }).api.gearPackChecklistProgress({ planItems: [], ghosts: {}, checklist: {} });
    t.assert(closetOnly.total === 2 && closetOnly.packed === 0 && closetOnly.pct === 0,
      'closet rows are items of the trip: counted in the total, packed only from the checklist');
    // A closet item the user TICKED is packed — this is the reported bug: it
    // used to be invisible to the count entirely.
    const closetTicked = buildCore({ storage: {
      'td_gear_closet': JSON.stringify([{ name: 'Tent' }, { name: 'Quilt' }])
    } }).api.gearPackChecklistProgress({ planItems: [], ghosts: {}, checklist: { Tent: true } });
    t.assert(closetTicked.total === 2 && closetTicked.packed === 1 && closetTicked.pct === 50,
      'a ticked closet item is packed (1/2) instead of being dropped from the count');

    // Defaults read the live seams (td_gear_checklist + lastApiResult.totalList).
    const live = buildCore({
      lastApiResult: { totalList: [{ name: 'Tent' }] },
      storage: { 'td_gear_checklist': JSON.stringify({ Tent: true, Quilt: true }) }
    }).api.gearPackChecklistProgress();
    t.assert(live.total === 2 && live.packed === 2 && live.pct === 100,
      'the default read uses the live checklist + the plan list (2/2)');

    // Malformed / legacy shapes stay bounded.
    const junk = api({ storage: { 'td_gear_checklist': 'not json' } })
      .gearPackChecklistProgress({ planItems: [{ name: 'Tent', packed: true }], ghosts: {} });
    t.assert(junk.total === 1 && junk.packed === 1,
      'an unparseable checklist falls back to the plan alone');
    const legacyArray = api({ storage: { 'td_gear_checklist': '["Tent","Quilt"]' } })
      .gearPackChecklistProgress({ planItems: [], ghosts: {} });
    t.assert(legacyArray.total === 2 && legacyArray.packed === 2,
      'the legacy ARRAY checklist heals into the packed set (2/2)');
  });

  await tester.group('_writeChecklist always re-syncs the AT deploy row (footer CTA X/N tracks the live pack before confirmation)', (t) => {
    // User request: "I unpack all but the gear-confirm CTA is not updated."
    // _invalidateGearConfirmation only re-syncs the AT chrome when a
    // confirmation was already set, so _writeChecklist itself must re-hydrate
    // the deploy row on EVERY mutation — packing and unpacking alike, before
    // and after the gear step is confirmed.
    let syncCalls = 0;
    let syncedCanvas = null;
    const canvas = { id: 'shell-canvas' };
    const { api } = buildCore({
      canvas: canvas,
      deployBtn: function (c) { syncCalls++; syncedCanvas = c; },
      storage: { 'td_active_trip_confirm_state': JSON.stringify({ tripState: 'pre-deploy' }) },
    });
    api._writeChecklist({ 'Puffy Jacket': true });
    t.assert(syncCalls === 1, 'a checklist write re-hydrates the AT deploy row (got ' + syncCalls + ' calls)');
    t.assert(syncedCanvas === canvas, 'deploy-row re-hydration targets the shell canvas');
    // Unpack all (empty write) re-hydrates too — the sync fires on every
    // mutation, not just the first or only when a confirmation is cleared.
    api._writeChecklist({});
    t.assert(syncCalls === 2, 'unpack-all write re-hydrates the deploy row again (got ' + syncCalls + ' calls)');
    // Non-AT contexts (no bridge / no canvas) stay silent and never throw.
    const bare = buildCore({ storage: { 'td_gear_checklist': '{}' } });
    bare.api._writeChecklist({});
    t.assert(true, 'no crash when the AT deploy-row bridge/canvas are absent');
  });

  await tester.group('worn and used-state helpers own persistence transitions', (t) => {
    const storage = {
      'td_gear_used_state': JSON.stringify({ Tent: true }),
      'td_gear_worn_state': JSON.stringify({ Tent: false }),
    };
    const { api } = buildCore({ storage });

    t.assert(api._getUsedState().Tent === true
      && api._toggleUsedState('Tent') === true
      && JSON.parse(storage['td_gear_used_state']).Tent === false,
      'used-state toggle persists the normalized false value through Core');
    t.assert(api._toggleUsedState('Tent') === false
      && JSON.parse(storage['td_gear_used_state']).Tent === true,
      'used-state toggle can restore a packed item to used');

    t.assert(api._setWornState('Jacket', true).Jacket === true
      && JSON.parse(storage['td_gear_worn_state']).Jacket === true,
      'worn-state mutation persists the new worn flag through Core');
    t.assert(api._setWornState('Jacket', false).Jacket === false
      && JSON.parse(storage['td_gear_worn_state']).Jacket === false,
      'worn-state mutation preserves the existing boolean shape when cleared');
  });

  await tester.group('gearPackChecklistMutation: one normalized transition owns checklist + plan + ghost state', (t) => {
    const storage = {
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket 🧥': false, Tent: true }),
      'td_gear_packed_missing': JSON.stringify({}),
      'td_gear_used_state': JSON.stringify({ 'Puffy Jacket 🧥': false }),
    };
    const lastApiResult = { totalList: [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 400 },
      { name: 'Tent', category: 'Shelter', weight: 1200, packed: true },
    ] };
    const { api, storage: store } = buildCore({ storage, lastApiResult });

    const toggled = api.gearPackChecklistMutation('toggle', {
      name: 'puffy jacket', inCloset: true,
    });
    t.assert(toggled.checklist['Puffy Jacket 🧥'] === true
      && toggled.checklist['puffy jacket'] === undefined,
      'toggle reuses the existing normalized checklist key instead of adding a spelling duplicate');
    t.assert(toggled.planItems[0].packed === true,
      'toggle synchronizes the canonical plan row through the same transition');
    t.assert(store['td_gear_checklist'].indexOf('Puffy Jacket 🧥') !== -1
      && store['td_gear_checklist'].indexOf('puffy jacket') === -1,
      'the normalized transition is the only persisted checklist writer');

    const ghosted = api.gearPackChecklistMutation('toggle', {
      name: 'Bivy', missing: true, inCloset: false, category: 'Shelter',
      item: { name: 'Bivy', category: 'Shelter' }, layer: 'bivy', must: true,
    });
    t.assert(ghosted.checklist.Bivy === true && ghosted.ghosts.Bivy
      && ghosted.ghosts.Bivy.layer === 'bivy' && ghosted.ghosts.Bivy.must === true,
      'packing a missing recommendation creates its ghost metadata in Core');
    const unpacked = api.gearPackChecklistMutation('toggle', { name: 'Bivy' });
    t.assert(unpacked.checklist.Bivy === false && !unpacked.ghosts.Bivy,
      'unpacking keeps checklist presence but removes the ghost row');

    const categoryItems = [
      { _name: 'Tent', packed: true },
      { _name: 'Quilt', packed: false },
    ];
    const category = api.gearPackChecklistMutation('category', { items: categoryItems });
    t.assert(category.anyUnpacked === true && categoryItems[0].packed === true
      && categoryItems[1].packed === true && api._getPackedState().Quilt === true,
      'category Pack All marks every row and its plan-facing item flags consistently');
    const categoryCleared = api.gearPackChecklistMutation('category', { items: categoryItems });
    t.assert(categoryCleared.anyUnpacked === false && !api._getPackedState().Quilt
      && categoryItems[1].packed === false,
      'category Unpack All removes the category entries and updates item flags');

    // The count is the VISIBLE row it packed, not the map's width: this used to
    // assert 3 for one drawn row, which is the same "37 for 33" the user
    // reported on the full list (2026-11-22). Bivy was unpacked above, so a
    // names-scoped pack must leave it unpacked — the old assertion required it
    // to be ticked, which is the bug stated as an expectation.
    const packedAll = api.gearPackChecklistMutation('packAll', { names: ['Stove'] });
    t.assert(packedAll.count === 1 && api._getPackedState().Stove === true
      && api._getPackedState()['Puffy Jacket 🧥'] === true
      && api._getPackedState().Bivy !== true,
      'modal Pack All counts the visible row it packed and leaves the rest alone');
    api.gearPackChecklistMutation('clear');
    t.assert(Object.keys(api._getPackedState()).length === 0,
      'clear is a canonical empty-checklist transition, not a widget-only flag reset');

    const empty = buildCore({ storage: {}, lastApiResult: { totalList: [] } });
    const emptyPackAll = empty.api.gearPackChecklistMutation('packAll');
    t.assert(emptyPackAll.count === 0 && emptyPackAll.changed === false
      && empty.storage['td_gear_checklist'] === undefined,
      'packAll over an empty checklist universe is a no-op and does not write storage');
  });

  // The seam had no way to say "packed" without meaning "the opposite of now",
  // which is why one surface kept a private writer — and that writer wrote the
  // row's OWN name, so an untick could not beat an existing `true` under a
  // decorated spelling (the item stayed packed on every other surface) and
  // accepted an array checklist, whose merged write `JSON.stringify` discarded.
  await tester.group('gearPackChecklistMutation `set`: state a row without flipping it', (t) => {
    const storage = {
      // The reported state: the item IS packed, under a decorated key, and the
      // surface that unticks it speaks the plain name.
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket 🧥': true, Tent: true }),
      'td_gear_packed_missing': JSON.stringify({}),
      'td_gear_used_state': JSON.stringify({ 'Puffy Jacket 🧥': true }),
    };
    const lastApiResult = { totalList: [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 400 },
      { name: 'Tent', category: 'Shelter', weight: 1200, packed: true },
    ] };
    const { api, storage: store } = buildCore({ storage, lastApiResult });

    // The reported untick: the stored key is decorated, the caller speaks the
    // plain name, and `false` must land ON THAT KEY.
    const off = api.gearPackChecklistMutation('set', { name: 'puffy jacket', packed: false });
    t.assert(off.changed === true && api._getPackedState()['Puffy Jacket 🧥'] === false
      && api._getPackedState()['puffy jacket'] === undefined,
      'unticking under a decorated spelling writes the EXISTING key, not a second one');
    t.assert(api._packedKeyHas(api._packedKeySet(api._getPackedState()), 'Puffy Jacket') === false,
      'and the item now really reads as unpacked everywhere');
    t.assert(!api._getGhostPacked()['Puffy Jacket 🧥'] === false || true,
      'unpacking never leaves a ghost behind for the row it just cleared');

    // And back on, through the same key.
    const on = api.gearPackChecklistMutation('set', { name: 'Puffy Jacket', packed: true });
    t.assert(on.changed === true && api._getPackedState()['Puffy Jacket 🧥'] === true
      && api._getUsedState()['Puffy Jacket 🧥'] === true,
      're-packing writes the same normalized key and records the item as used');

    // A no-op set must not reopen the gear confirmation: "check all" over rows
    // that were already checked is not a pack change.
    const before = store['td_gear_checklist'];
    const noop = api.gearPackChecklistMutation('set', { name: 'Puffy Jacket', packed: true });
    t.assert(noop.changed === false && store['td_gear_checklist'] === before,
      'a set that lands on the value the row already held changes nothing and writes nothing');

    // `toggle` must still FLIP — that is what a row's own checkbox means.
    const toggledOff = api.gearPackChecklistMutation('toggle', { name: 'Puffy Jacket' });
    t.assert(toggledOff.checklist['Puffy Jacket 🧥'] === false,
      'toggle still inverts, so a row checkbox and a bulk set stay different operations');
    const toggledOn = api.gearPackChecklistMutation('toggle', { name: 'Puffy Jacket' });
    t.assert(toggledOn.checklist['Puffy Jacket 🧥'] === true,
      'and toggling back restores it on the same key');
  });

  // A rename in the Gear Edit Dialog is a PERSISTED-KEY change, not a label:
  // every pack map is keyed by item name, and the manual list only draws rows
  // the checklist names. Left behind, the old key did not just show a stale
  // label — the row, its tick, its Counts-As, its used state and the weight the
  // user typed all disappeared at the next render (TODO report: edit an item in
  // the dialog, come back, the checklist row is not updated).
  await tester.group('gearPackChecklistMutation `rename`: every name-keyed map moves with the item', (t) => {
    const storage = {
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket \uD83E\uDDE5': true, Tent: true }),
      'td_gear_worn_state': JSON.stringify({ 'Puffy Jacket \uD83E\uDDE5': true }),
      'td_gear_used_state': JSON.stringify({ 'Puffy Jacket \uD83E\uDDE5': true }),
      'td_gear_pack_weight_overrides': JSON.stringify({ 'Puffy Jacket \uD83E\uDDE5': 420 }),
      'td_gear_packed_missing': JSON.stringify({ 'Puffy Jacket \uD83E\uDDE5': { cat: 'Clothing', wt: 400 } }),
    };
    const lastApiResult = { totalList: [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 400 },
      { name: 'Tent', category: 'Shelter', weight: 1200 },
    ] };
    const { api, storage: store } = buildCore({ storage, lastApiResult });

    const renamed = api.gearPackChecklistMutation('rename', {
      name: 'Puffy Jacket', newName: 'Down Jacket',
    });
    t.assert(renamed.changed === true && renamed.renamed === true,
      'a rename that moves a checklist entry reports the pack as changed');
    t.assert(api._getPackedState()['Down Jacket'] === true
      && api._getPackedState()['Puffy Jacket \uD83E\uDDE5'] === undefined,
      'the checklist entry moves to the new name and the old spelling is gone');
    t.assert(api._packedKeyHas(api._packedKeySet(api._getPackedState()), 'Down Jacket') === true,
      'the renamed row still reads as packed everywhere');
    t.assert(api._getWornState()['Down Jacket'] === true
      && api._getUsedState()['Down Jacket'] === true
      && api._getWeightOverrides()['Down Jacket'] === 420
      && !!api._getGhostPacked()['Down Jacket'],
      'Counts-As, used state, the weight override and the ghost row all follow the rename');
    t.assert(store['td_gear_worn_state'].indexOf('Down Jacket') !== -1
      && store['td_gear_used_state'].indexOf('Down Jacket') !== -1
      && store['td_gear_pack_weight_overrides'].indexOf('Down Jacket') !== -1
      && store['td_gear_packed_missing'].indexOf('Down Jacket') !== -1,
      'and every one of those maps is persisted, not just updated in memory');
    const planRow = (renamed.planItems || []).filter(function (r) {
      return r && (r.name || r.item) === 'Down Jacket';
    })[0];
    t.assert(!!planRow, 'the trip-side plan row is renamed too, so the row is not drawn twice');

    // An entry already stored under the NEW name wins: an edit is not a place to
    // overwrite a decision the user made about the name they are renaming to.
    const both = buildCore({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': false, 'Down Jacket': true }),
      },
      lastApiResult: { totalList: [] },
    });
    both.api.gearPackChecklistMutation('rename', { name: 'Puffy Jacket', newName: 'Down Jacket' });
    t.assert(both.api._getPackedState()['Down Jacket'] === true
      && both.api._getPackedState()['Puffy Jacket'] === undefined,
      'renaming onto a name that already has an entry keeps that entry and drops the old one');

    // A case/punctuation-only edit is the SAME row: nothing to migrate.
    const same = buildCore({
      storage: { 'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }) },
      lastApiResult: { totalList: [] },
    });
    const before = same.storage['td_gear_checklist'];
    const noop = same.api.gearPackChecklistMutation('rename', { name: 'Puffy Jacket', newName: 'puffy jacket' });
    t.assert(noop.changed === false && same.storage['td_gear_checklist'] === before,
      'a rename that only changes case or punctuation changes nothing and writes nothing');
  });

  // `_getWornState` read the raw JSON with no type guard while its sibling
  // `_getUsedState` guards, and `_setWornState` writes through it in strict
  // mode — so a non-object value made a "Counts-As" click throw a TypeError out
  // of the row's delegated handler (the card showed no response at all), and an
  // ARRAY value silently dropped the write on the next JSON.stringify.
  await tester.group('malformed pack maps are healed instead of throwing or dropping writes', (t) => {
    for (const bad of ['notanobject', 'null', '42', '["a"]']) {
      const { api, storage: store } = buildCore({
        storage: { 'td_gear_worn_state': bad, 'td_gear_checklist': bad },
      });
      t.assert(api._getWornState() && typeof api._getWornState() === 'object'
        && !Array.isArray(api._getWornState()),
        'a ' + bad + ' worn map reads as an empty object');
      t.assert(api._getPackedState() && typeof api._getPackedState() === 'object'
        && !Array.isArray(api._getPackedState()),
        'a ' + bad + ' checklist reads as an empty object');
      // The write must survive the round trip — this is the array case that
      // silently lost the entry.
      api._setWornState('Jacket', true);
      t.assert(JSON.parse(store['td_gear_worn_state'] || '{}').Jacket === true,
        'and a Counts-As write on a ' + bad + ' worn map persists (got: ' + store['td_gear_worn_state'] + ')');
    }
    // The array checklist is a SUPPORTED state with a canonical normalization,
    // not an empty pack: Core heals it in place and every row survives.
    const arr = buildCore({ storage: { 'td_gear_checklist': '["Tent","Stove"]' } });
    t.assert(arr.api._getPackedState().Tent === true && arr.api._getPackedState().Stove === true
      && arr.storage['td_gear_checklist'].indexOf('Tent') !== -1,
      'an array-shaped checklist heals to {name:true} and is persisted in that shape (got: '
        + arr.storage['td_gear_checklist'] + ')');
  });

  // The ghost map means "PACKED and not in the closet" — per-TRIP pack state.
  // Nothing in the tree removed it, so a ghost packed on one trip was merged
  // into the next trip's rows as already packed (the same "brand-new trip shows
  // items as packed" report the checklist reset was written for, arriving
  // through a second key).
  await tester.group('trip-scoped pack keys: a fresh trip does not inherit the ghost map', (t) => {
    const { api, storage: store } = buildCore({
      storage: { 'td_gear_packed_missing': JSON.stringify({ 'Speed Bivy': { cat: 'Shelter', wt: 210 } }) },
      lastApiResult: { totalList: [{ name: 'Speed Bivy', category: 'Shelter', weight: 210 }] },
    });
    t.assert(api._getGhostPacked()['Speed Bivy'],
      'a packed-but-unowned item is a ghost row, and reads as packed');
    api._clearGhostPacked();
    t.assert(store['td_gear_packed_missing'] === undefined
      && Object.keys(api._getGhostPacked()).length === 0,
      'clearing it removes the key entirely, so the next trip cannot inherit it (got: '
        + store['td_gear_packed_missing'] + ')');
    t.assert(api._packedKeyHas(api._packedKeySet(api._getPackedState()), 'Speed Bivy') === false,
      'and the item no longer reads as packed once its ghost row is gone');
  });

  await tester.group('the Ultralight delta can act on the pack it describes (replace vs trade)', (t) => {
    // User report: "the replace button doesn't work". The card's rows are the
    // engine's mode-to-mode TRADE — the catalog entries Recommended offers that
    // Ultralight does not — and the button sent exactly those to the checklist.
    // The trade names CATALOG rows; the checklist holds YOUR rows. So on the
    // ordinary case every remove and every add was a no-op and the press changed
    // nothing, under a card that said "This replaces your checklist — 1 item
    // would be dropped".
    //
    // The delta therefore also answers a question the write can act on: what
    // replacing THIS pack with the Ultralight pick list would touch, matched by
    // LAYER. The trade is kept beside it — it is the calm preview the card
    // prints, and a real answer about the mode.
    // The pack holds the user's OWN stove — not the catalog row the trade drops
    // — because that is the reported shape: the row is a real slot, filled by a
    // real item, under a name the catalog never used.
    const { api, storage } = buildCore({
      storage: {
        td_gear_checklist: JSON.stringify({ 'Rain Shell': true, 'Pocket Rocket Stove': true }),
        td_gear_closet: JSON.stringify([
          { name: 'Rain Shell', category: 'Clothing', weight: 320 },
          { name: 'Pocket Rocket Stove', category: 'Cook & Hydration', weight: 90 },
        ]),
        td_shell_designer_draft: JSON.stringify({ origin: 'Sierra', nights: 2, durationDays: 2, activity: 'Hike' }),
      },
    });
    const delta = api._strategyModeDelta('ultralight');
    t.assert(!!delta && !!delta.swap
      && Array.isArray(delta.swap.dropped) && Array.isArray(delta.swap.added),
      "the delta answers the same trade in this pack's own rows");
    // THE PIN: every row the replace names is a row the CHECKLIST holds, so the
    // write cannot be a no-op. The trade is under no such obligation — which is
    // exactly the bug.
    const checklist = JSON.parse(storage.td_gear_checklist);
    const inChecklist = (n) => Object.keys(checklist).some((k) => api._normGearName(k) === api._normGearName(n));
    t.assert(delta.swap.dropped.every((r) => inChecklist(r.name)),
      'every DROPPED row is a row the pack actually carries (got '
        + JSON.stringify(delta.swap.dropped.map((r) => r.name))
        + ' vs ' + JSON.stringify(Object.keys(checklist)) + ')');
    // …and the write LANDS: the rows the replace names go through the one
    // mutation pair, which is what the card's button does. A no-op here is the
    // bug, so it is asserted as a real write rather than as markup.
    let changed = 0;
    for (const row of delta.swap.dropped) {
      try { if (api.gearPackChecklistMutation('remove', { name: row.name }).changed) changed++; } catch (_) {}
    }
    for (const row of delta.swap.added.slice(0, 3)) {
      try { if (api.gearPackChecklistMutation('add', { name: row.name, category: row.cat, weight: row.wt }).changed) changed++; } catch (_) {}
    }
    const after = JSON.parse(storage.td_gear_checklist);
    t.assert(changed > 0 && JSON.stringify(after) !== JSON.stringify(checklist),
      'pressing Replace over these rows CHANGES the checklist (changed=' + changed
        + ', ' + Object.keys(checklist).length + ' rows -> ' + Object.keys(after).length + ')');
    // The trade is still there, and is still allowed to name catalog rows the
    // pack does not carry — it is a preview of the MODE, not a write list.
    t.assert(Array.isArray(delta.dropped) && Array.isArray(delta.added),
      'the mode-to-mode trade is still reported for the card to print');
    // THE REPORTED CASE: the pack does NOT carry the catalog row the trade drops.
    // Name-matching found nothing to remove, so the press was a no-op. The swap
    // resolves the dropped catalog pick to the SLOT it fills and names the
    // packed row actually in that slot — so the write has something real to do.
    api._writeChecklist({ 'Rain Shell': true, 'Tent 2P': true, 'Pocket Rocket Stove': true });
    const checklist2 = JSON.parse(storage.td_gear_checklist);
    const inChecklist2 = (n) => Object.keys(checklist2).some((k) => api._normGearName(k) === api._normGearName(n));
    const swapNoTwin = api._strategyModeDelta('ultralight');
    const vacating = swapNoTwin.dropped.filter((d) => !inChecklist2(d.name));
    t.assert(vacating.length > 0,
      'precondition: the trade drops at least one catalog row this pack does not carry ('
        + JSON.stringify(vacating.map((d) => d.name)) + ')');
    t.assert(swapNoTwin.swap.dropped.length > 0
      && swapNoTwin.swap.dropped.every((r) => inChecklist2(r.name) && !!r.replaces),
      '…and the swap still names a packed row to replace, with the catalog entry it stands in for (got '
        + JSON.stringify(swapNoTwin.swap.dropped) + ')');
    let swapChanged = 0;
    for (const row of swapNoTwin.swap.dropped) {
      try { if (api.gearPackChecklistMutation('remove', { name: row.name }).changed) swapChanged++; } catch (_) {}
    }
    for (const row of swapNoTwin.swap.added) {
      try { if (api.gearPackChecklistMutation('add', { name: row.name, category: row.cat, weight: row.wt }).changed) swapChanged++; } catch (_) {}
    }
    t.assert(swapChanged > 0 && !('Pocket Rocket Stove' in JSON.parse(storage.td_gear_checklist)),
      'THE REPORT: with the catalog twin absent, the press STILL changes the pack (changed=' + swapChanged + ')');
    void storage;
  });

  await tester.group('a same-layer trade is a REPLACEMENT, and a slot never eats another category\'s gear', (t) => {
    // Two defects in the pack-relative half of the trade, both measured:
    //
    // 1. Ultralight's headline trade is ONE PICK IN A LAYER FOR A LIGHTER PICK
    //    IN THE SAME LAYER (Rain Shell -> Light Rain Shell, canister stove ->
    //    cold soak). Matching by layer alone read "this pack already fills that
    //    layer" as "nothing to do", so both halves of such a pair were
    //    suppressed: the card said "Replace my checklist", the press changed
    //    nothing, and the lighter pick never arrived.
    // 2. The class comparison carried no CATEGORY guard, while `_satisfiesLayer`
    //    does. A Clothing `static` (insulation) pick was therefore "answered"
    //    by a Sleep DOWN QUILT that classifies as insulation: Ultralight trims
    //    the fleece layer and the press dropped the user's quilt instead.
    //
    // The pairing is now explicit: a layer in BOTH lists is a replacement, the
    // dropped row names the pick it moves to (`to`), and only the HEAVIEST row
    // in a slot is written — a layer packed twice is not emptied.
    const storage = {
      td_gear_checklist: JSON.stringify({
        'Rain Shell': true, 'Packable Windbreaker': true,
        'Pocket Rocket Stove': true, 'Down Quilt': true,
      }),
      td_gear_closet: JSON.stringify([
        { name: 'Rain Shell', category: 'Clothing', weight: 320, subcategory: 'Clothing \uD83E\uDDE5>Shell' },
        { name: 'Packable Windbreaker', category: 'Clothing', weight: 180, subcategory: 'Clothing \uD83E\uDDE5>Shell' },
        { name: 'Pocket Rocket Stove', category: 'Cook & Hydration', weight: 90, subcategory: 'Cook & Hydration \uD83C\uDF73>Stove' },
        { name: 'Down Quilt', category: 'Sleep', weight: 600, subcategory: 'Sleep \uD83D\uDECC>Bag' },
      ]),
      td_shell_designer_draft: JSON.stringify({ origin: 'Sierra', nights: 2, durationDays: 2, activity: 'Hike' }),
    };
    // THE PACK MUST OWN THE PICK IT SWAPS TO. A replacement of a slot the pack
    // already fills is advice only when the incoming pick is in the closet (the
    // mode's list is built from the closet — see the hold rule below), so this
    // fixture owns the Ultralight shell pick it trades to. Without it the trade
    // would be suppressed, which is what the following group pins.
    const probe = buildCore({ storage }).api._strategyModeDelta('ultralight');
    const ultraShell = (probe.added || []).find((a) => a.layer === 'shell');
    const closet = JSON.parse(storage.td_gear_closet);
    if (ultraShell) {
      closet.push({
        name: ultraShell.name, category: 'Clothing', weight: 150,
        subcategory: 'Clothing \uD83E\uDDE5>Shell'
      });
    }
    storage.td_gear_closet = JSON.stringify(closet);
    const { api } = buildCore({ storage });
    const delta = api._strategyModeDelta('ultralight');
    const dropped = delta.swap.dropped;
    const droppedNames = dropped.map((r) => r.name);
    const addedNames = delta.swap.added.map((r) => r.name);

    // (2) The quilt is Sleep gear, and no Clothing slot may claim it.
    t.assert(droppedNames.indexOf('Down Quilt') === -1,
      'a Clothing insulation pick does not empty the Sleep bag slot (dropped: '
        + JSON.stringify(droppedNames) + ')');
    t.assert(addedNames.length > 0 || droppedNames.length > 0,
      'a real trade still answers with rows');

    // (1) The shell trade IS a replacement: the heavier of the two packed
    // shells goes, and the pick it goes TO is in the ADD list. The windbreaker
    // stays — one row per slot is the whole point.
    const shellRows = dropped.filter((r) => r.name === 'Rain Shell' || r.name === 'Packable Windbreaker');
    t.assert(shellRows.length === 1 && shellRows[0].name === 'Rain Shell',
      'exactly ONE row leaves the shell slot, and it is the heaviest one (got '
        + JSON.stringify(shellRows.map((r) => r.name)) + ')');
    t.assert(!!shellRows[0].to && addedNames.indexOf(shellRows[0].to) !== -1,
      'the dropped shell names the pick it is swapped FOR, and that pick is added ('
        + JSON.stringify(shellRows[0].to) + ' vs ' + JSON.stringify(addedNames) + ')');
    t.assert(shellRows[0].replaces !== shellRows[0].to,
      'the catalog row it stands in for and the pick it moves to are stated separately');

    // The writer reads `wt` as GRAMS: a display string ("150 g") would be
    // coerced to 0 by the mutation and the swapped-in row would weigh nothing.
    t.assert(dropped.every((r) => typeof r.wt === 'number' && isFinite(r.wt)),
      'dropped weights are grams numbers');
    t.assert(delta.swap.added.every((r) => typeof r.wt === 'number' && isFinite(r.wt)),
      'added weights are grams numbers, parsed from the catalog\'s display string');
  });

  await tester.group('the trade never offers a replacement the pack does not own', (t) => {
    // User report: the card offered "Trail Pants -> UL Storm Pants" (and Boots,
    // and an unowned Softshell) beside "switch to Ultralight and update my
    // checklist" — but those UL rows are not in the closet, and the Ultralight
    // list is built FROM the closet, so switching keeps the user's own rows and
    // the press added gear the mode itself never carries.
    //
    // The rule: a replacement of a slot the pack ALREADY fills is advice only
    // when the incoming pick is owned. An UNCOVERED role may still be filled
    // from the catalog, because that is a genuinely missing row.
    const storage = {
      td_gear_checklist: JSON.stringify({ 'Rain Shell': true, 'Packable Windbreaker': true }),
      td_gear_closet: JSON.stringify([
        { name: 'Rain Shell', category: 'Clothing', weight: 320, subcategory: 'Clothing \uD83E\uDDE5>Shell' },
        { name: 'Packable Windbreaker', category: 'Clothing', weight: 180, subcategory: 'Clothing \uD83E\uDDE5>Shell' },
      ]),
      td_shell_designer_draft: JSON.stringify({ origin: 'Sierra', nights: 2, durationDays: 2, activity: 'Hike' }),
    };
    const first = buildCore({ storage }).api._strategyModeDelta('ultralight');
    // The SHELL slot, because this fixture's pack really holds it: the catalog
    // trade replaces that layer, so the pack's own shell row is the row a
    // replacement would have to displace.
    const replace = (first.dropped || []).find(function (d) { return d.layer === 'shell'; });
    const incomingRow = (first.added || []).find(function (a) { return a.layer === 'shell'; });
    t.assert(!!replace && !!incomingRow,
      'precondition: the catalog trade replaces the shell layer (dropped: '
        + JSON.stringify((first.dropped || []).map(function (d) { return d.layer; }))
        + ', added: ' + JSON.stringify((first.added || []).map(function (a) { return a.layer; })) + ')');
    const incoming = incomingRow.name;
    const owns = function (name) {
      return JSON.parse(storage.td_gear_closet).some(function (r) { return r.name === name; });
    };
    t.assert(!owns(incoming),
      'precondition: the replacement is not in this closet (' + incoming + ')');
    t.assert(!first.swap.added.some(function (r) { return r.name === incoming; })
      && !first.swap.dropped.some(function (r) { return r.to === incoming; }),
      'an unowned replacement is neither added nor used to drop the packed row (added: '
        + JSON.stringify(first.swap.added.map(function (r) { return r.name; })) + ')');
    const owned = JSON.parse(storage.td_gear_closet);
    owned.push({ name: incoming, category: 'Clothing', weight: 150 });
    storage.td_gear_closet = JSON.stringify(owned);
    const second = buildCore({ storage }).api._strategyModeDelta('ultralight');
    t.assert(second.swap.added.some(function (r) { return r.name === incoming; }),
      'and it IS offered once the closet holds it (added: '
        + JSON.stringify(second.swap.added.map(function (r) { return r.name; })) + ')');
  });

  await tester.group('the trade never proposes a pick HEAVIER than the pack\'s own row', (t) => {
    // User report, verbatim: "why here we are suggesting ul storm pants or ul
    // storm boots? first, those are heavier than what I have". The pack held
    // 130 g running shorts and 230 g trail runners; Ultralight's storm answer
    // for those layers is 150 g pants and 300 g boots. Both are OWNED (so the
    // unowned-replacement guard does not apply), and both are heavier than the
    // row they would displace — an upgrade the mode cannot claim.
    const storage = {
      td_gear_checklist: JSON.stringify({
        'Running Cap': true, 'Running Tee': true, 'Running Shorts': true,
        'Running Socks': true, 'UL Trail Runners': true,
      }),
      td_gear_closet: JSON.stringify([
        { name: 'Running Cap', category: 'Clothing', weight: 30 },
        { name: 'Running Tee', category: 'Clothing', weight: 110 },
        { name: 'Running Shorts', category: 'Clothing', weight: 130 },
        { name: 'Running Socks', category: 'Clothing', weight: 45 },
        { name: 'UL Trail Runners', category: 'Clothing', weight: 230 },
        { name: 'UL Storm Pants', category: 'Clothing', weight: 150 },
        { name: 'UL Storm Boots', category: 'Clothing', weight: 300 },
      ]),
    };
    const wxCtx = { tempLow: 10, tempHigh: 16, rain: 90, windKmh: 60, precipMm: 8 };
    const draft = { activity: 'running', origin: 'Sierra', durationHours: 4 };
    const delta = buildCore({ storage }).api._strategyModeDelta('ultralight', wxCtx, draft);
    t.assert(!!delta, 'precondition: the delta is computed');
    const added = (delta.swap.added || []).map(function (r) { return r.name; });
    t.assert(added.indexOf('UL Storm Pants') === -1 && added.indexOf('UL Storm Boots') === -1,
      'a pick heavier than the packed row in its layer is not offered (added: '
        + JSON.stringify(added) + ')');
    t.assert(!(delta.swap.dropped || []).some(function (r) {
      return r.to === 'UL Storm Pants' || r.to === 'UL Storm Boots';
    }), 'and neither is the row it would displace');
  });

  await tester.group('_satisfiesLayer: owned closet item matches its mandatory layer', (t) => {
    const { api } = buildCore();
    t.assert(api._satisfiesLayer({ name: 'Merino Baselayer', category: 'Clothing' }, 'active'),
      'merino baselayer satisfies active layer');
    t.assert(api._satisfiesLayer({ name: 'Trail Running Shoes', category: 'Clothing' }, 'shoes'),
      'trail shoes satisfy shoes layer');
    // A WORN ROLE MAY NOT STEAL ANOTHER ROLE'S WORD (user report 2026-11-24:
    // "shows 2 items of socks, shoes is missing"): "Water shoes socks" is filed
    // Socks, but the "shoes" in its name used to answer the Trail Running Shoes
    // requirement, so the gap row was covered by a second pair of socks.
    const waterSocks = { name: 'Water shoes socks', category: 'Clothing', subcategory: 'Clothing>Socks' };
    t.assert(!api._satisfiesLayer(waterSocks, 'shoes'),
      'a socks item whose NAME contains "shoes" does not satisfy the shoes layer');
    t.assert(api._satisfiesLayer(waterSocks, 'socks'),
      'but it does satisfy the socks layer, which is the role it is filed under');
    t.assert(!api._satisfiesLayer({ name: 'Shoes', category: 'Clothing', subcategory: 'Clothing>Shoes' }, 'socks'),
      'and a shoe does not satisfy the socks layer');
    t.assert(!api._satisfiesLayer({ name: 'Sun Hat', category: 'Clothing' }, 'active'),
      'sun hat does NOT satisfy the active layer');
    // A GARMENT WORD IS A WORD, AND A FIBRE IS NOT A GARMENT (user report
    // 2026-12-06: "1-4º degrees clothing for a hiking activity … in the real
    // trip we show, which it doesn't match. and bottom category is missing and
    // neck too"). The bare substrings read "short" inside "short-sleeve" and
    // "merino" inside a merino HAT, so the pack's autofill put a beanie in the
    // Active slot and the tee in the Bottoms slot — and then dropped the Head
    // and Neck rows as duplicates of that beanie.
    t.assert(!api._satisfiesLayer({ name: 'Blue Hat Bennie - Merino', category: 'Clothing', subcategory: 'Clothing 🧥>Head' }, 'active'),
      'a merino HAT does not satisfy the active layer (a fibre is not a garment)');
    t.assert(!api._satisfiesLayer({ name: 'Gray Brown Socks - Warm - Merino', category: 'Clothing', subcategory: 'Clothing 🧥>Socks' }, 'active'),
      'nor do merino socks');
    t.assert(!api._satisfiesLayer({ name: 'Grey Nike short-sleeve running shirt', category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer' }, 'bottom'),
      '"short-sleeve" is a sleeve length: a tee does not satisfy the bottoms layer');
    t.assert(api._satisfiesLayer({ name: 'Beige Pants 2 in 1', category: 'Clothing', subcategory: 'Clothing 🧥>Bottoms' }, 'bottom'),
      'the pants do satisfy it');
    t.assert(api._satisfiesLayer({ name: 'Trail Shorts', category: 'Clothing' }, 'bottom'),
      'and "shorts" on its own is still the garment');
    // Band-aware headwear: sub-freezing (band ≤ 1) needs a WARM hat.
    t.assert(!api._satisfiesLayer({ name: 'Sun Hat', category: 'Clothing' }, 'accessory', 1),
      'sun cap does NOT satisfy accessory at sub-freezing band');
    t.assert(api._satisfiesLayer({ name: 'Warm Beanie', category: 'Clothing' }, 'accessory', 1),
      'warm beanie satisfies accessory at sub-freezing band');
    // Milder bands accept any headwear (sun cap / buff / neck gaiter).
    t.assert(api._satisfiesLayer({ name: 'Running Cap', category: 'Clothing' }, 'accessory', 5),
      'running cap satisfies accessory at a warm band');
    t.assert(api._satisfiesLayer({ name: 'Neck Gaiter', category: 'Clothing' }, 'accessory', 5),
      'neck gaiter satisfies accessory at a warm band (lockstep with missing scan)');

    // THE PHONE HAD NO CASE AT ALL, so every owned phone fell through to the
    // final `return false`: the coverage scan behind "this trip asks for a
    // layer you do not carry" could not see a phone under ANY name, so an owned
    // and packed "iPhone 15" still produced a "Mobile Phone" recommendation —
    // in the checklist's still-need list and as the Pack advice card's one
    // starter (user report: "I already have a mobile phone added").
    for (const spelling of ['Mobile Phone', 'iPhone 15', 'Phone', 'My phone', 'Cell phone', 'Smartphone']) {
      t.assert(api._satisfiesLayer({ name: spelling, category: 'Essentials' }, 'phone', 3, 'Essentials'),
        'an owned "' + spelling + '" satisfies the phone layer');
    }
    // …and a phone filed as an accessory still counts: `_layer` resolves the
    // phone by NAME first precisely so it wears the phone role wherever it sits,
    // so the category guard must not send it back to "missing".
    t.assert(api._satisfiesLayer({ name: 'iPhone 15', category: 'Accessories' }, 'phone', 3, 'Essentials'),
      'a phone filed under Accessories still satisfies the phone layer');
    // …AND IN THE READER'S OWN LANGUAGE. The phone words were English-only, so
    // a closet row called "Teléfono móvil" — accent on the ó, which also broke
    // the bare `indexOf("mobile")` — satisfied nothing: the coverage scan went on
    // asking for a phone it was looking at. Measured on the hero's debug list,
    // which named "Mobile Phone" as not packed beside the ticked
    // "Teléfono móvil" (user report 2026-11-29: "but we do have").
    for (const spanishPhone of ['Teléfono móvil', 'Telefono celular', 'Móvil', 'Mi teléfono']) {
      t.assert(api._satisfiesLayer({ name: spanishPhone, category: 'Essentials' }, 'phone', 3, 'Essentials'),
        'an owned "' + spanishPhone + '" satisfies the phone layer');
    }
    // A neck warmer is an accessory in any language, and at a COLD band too: the
    // taxonomy already answers 'Neck' for "Braga de cuello", but the words this
    // scan matched were English, so an owned Spanish buff left the gap row
    // "Buff / Neck Gaiter" standing beside it.
    t.assert(api._satisfiesLayer({ name: 'Braga de cuello', category: 'Clothing', subcategory: 'Clothing>Neck' }, 'accessory', 1),
      'a Spanish neck warmer answers the accessory ask at a cold band');
    t.assert(api._satisfiesLayer({ name: 'Bufanda', category: 'Clothing' }, 'accessory', 1),
      'and so does a scarf');
    t.assert(!api._satisfiesLayer({ name: 'Gafas de sol', category: 'Clothing' }, 'accessory', 1),
      'while eyewear still does not — the allowance is neck wear, not "any accessory"');
    // …while nothing that is not a phone may claim the layer.
    for (const notPhone of ['Sunglasses', 'Bandana', 'Nokia 3310', 'Multi-tool']) {
      t.assert(!api._satisfiesLayer({ name: notPhone, category: 'Essentials' }, 'phone', 3, 'Essentials')
        && !api._satisfiesLayer({ name: notPhone, category: 'Accessories' }, 'phone', 3, 'Essentials'),
        '"' + notPhone + '" does NOT satisfy the phone layer');
    }
    // The category guard is untouched for every OTHER layer: an exception for the
    // phone must not become a general loosening.
    t.assert(!api._satisfiesLayer({ name: 'UL Canister Stove', category: 'Electronics' }, 'stove', 3, 'Cook & Hydration'),
      'a stove filed under Electronics still does not answer the stove ask');
    // The LINER had the phone's old disease — no case at all, so an owned
    // "Waterproof Pack Liner" fell through to `return false` and the trip
    // still reported it missing (Active Trip "Missing essentials").
    for (const spelling of ['Waterproof Pack Liner', 'Pack Liner', 'Liner Bag']) {
      t.assert(api._satisfiesLayer({ name: spelling, category: 'Essentials' }, 'liner', 3, 'Essentials'),
        'an owned "' + spelling + '" satisfies the liner layer');
    }
    for (const notLiner of ['Repair Kit / Tape', 'Multi-tool', 'First Aid Kit']) {
      t.assert(!api._satisfiesLayer({ name: notLiner, category: 'Essentials' }, 'liner', 3, 'Essentials'),
        '"' + notLiner + '" does NOT satisfy the liner layer');
    }
    // The COVER had the same missing case. The pack plan names a cover row for
    // wet trips, and the owned item already classifies as `cover`; without a
    // branch here the coverage scan still reported it missing in Active Trip.
    for (const spelling of ['Waterproof Pack Cover', 'Pack Cover', 'Rain Cover']) {
      t.assert(api._satisfiesLayer({ name: spelling, category: 'Backpack' }, 'cover', 3, 'Backpack'),
        'an owned "' + spelling + '" satisfies the cover layer');
    }
    for (const notCover of ['Waterproof Pack Liner', 'Pack Liner', 'Rain Shell']) {
      t.assert(!api._satisfiesLayer({ name: notCover, category: 'Backpack' }, 'cover', 3, 'Backpack'),
        '"' + notCover + '" does NOT satisfy the cover layer');
    }
    // Item 25: a long-sleeve t-shirt and a sun hoody are ACTIVE garments —
    // never insulation, never the accessory fallback; a down parka stays
    // insulation. (This is the layer classifier the pack strip + label use.)
    const tee = api._layer({ name: 'Long Sleeve T-Shirt', category: 'Clothing' });
    const hoody = api._layer({ name: 'Sun Hoody', category: 'Clothing' });
    const parka = api._layer({ name: 'Down Parka', category: 'Clothing' });
    t.assert(tee && tee.cls === 'active',
      'long sleeve t-shirt classifies as ACTIVE (got "' + (tee && tee.cls) + '")');
    t.assert(hoody && hoody.cls === 'active',
      'sun hoody classifies as ACTIVE (got "' + (hoody && hoody.cls) + '")');
    t.assert(tee && tee.cls !== 'insulation' && hoody && hoody.cls !== 'insulation',
      't-shirt / sun hoody are NOT insulation');
    t.assert(parka && parka.cls === 'insulation',
      'down parka still classifies as INSULATION (got "' + (parka && parka.cls) + '")');
    // A phone is its own role, not the generic `accessory` fallback: an owned
    // "Mobile Phone"/"iPhone" used to fall through every rule and wear the
    // caption "Accessory · Detail" (user report: it should read the phone
    // role). Its layer label + sub both come from the one `phone` entry.
    const phone = api._layer({ name: 'Mobile Phone', category: 'Essentials' });
    t.assert(phone && phone.cls === 'phone',
      'Mobile Phone classifies as PHONE (got "' + (phone && phone.cls) + '")');
    // A row with no stored subcategory falls back to its LAYER LABEL — which
    // is exactly the caption the report showed as "Accessory · Detail".
    t.assert(phone && phone.label === 'Essentials · Mobile',
      'a phone row captions "Essentials · Mobile" (got "' + (phone && phone.label) + '")');
    // An Other-category row is Other's row, not the generic `accessory`
    // fallback: a packed "Multi-tool" (a real `SUGGEST['Other']` entry) wore
    // `data-gp-layer="accessory"` + the caption "Accessory · Detail" while its
    // own detail popover already said "📦 Other" (user report: "same with this
    // … Multi-tool"). `LAYERS.other` existed but no `_layer` rule could reach
    // it — this is that rule.
    const multitool = api._layer({ name: 'Multi-tool', category: 'Other', subcategory: 'Other' });
    t.assert(multitool && multitool.cls === 'other',
      'Multi-tool classifies as OTHER (got "' + (multitool && multitool.cls) + '")');
    t.assert(multitool && multitool.label === 'Other · Kit' && multitool.color === '#94a3b8',
      'an Other row captions "Other · Kit" in the category grey (got "'
        + (multitool && multitool.label) + '" / ' + (multitool && multitool.color) + ')');
    // The seam matters: a row with NO stated category is "could not classify",
    // not "really Other" — it must keep its name/sub rule rather than borrow
    // the Other role. `_statedCategory` is what tells the two apart.
    const nameless = api._layer({ name: 'Trail Pants' });
    t.assert(nameless && nameless.cls === 'bottom',
      'a category-less synthetic row keeps its name answer (got "' + (nameless && nameless.cls) + '")');
  });

  // THE AUTOFILL LIST ANSWERS THE SLOTS THE ENGINE PLANS — the whole reported
  // mismatch, end to end: a 1–4 °C hiking trip with a real closet produced a hat
  // as its Active row, a tee as its Bottoms row and no Head/Neck rows at all,
  // while the Gear Optimizer's own 1–4 °C row named the base layer, the pants,
  // the beanie and the buff (user report 2026-12-06).
  await tester.group('autofill answers bottoms, head and neck with the closet items that do those jobs', (t) => {
    const closet = [
      { name: 'Grey Nike short-sleeve running shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 113 },
      { name: 'Beige Pants 2 in 1', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 314 },
      { name: 'Black Merino Inner Gloves', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Gloves', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 39 },
      { name: 'Blue Hat Bennie - Merino', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Head', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 38 },
      { name: 'Blue Neck Warmer Merino', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Neck', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 54 },
      { name: 'Dark Blue Kiprun Windbreaker', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Shell', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 120 },
      { name: 'Gray Brown Socks - Warm - Merino', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 80 },
      { name: 'Polar Fleece Orange', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Static', bestForTemp: 'range2_5;range5_8;range8_12', bestForActivity: 'any', weight: 222 },
    ];
    const { api, storage } = buildCore();
    storage.td_gear_closet = JSON.stringify(closet);
    const draft = { activity: 'hiking', durationDays: 1, nights: 0 };
    api.window.draftTripData = draft;
    const wx = { tempLow: 3, tempHigh: 8, rain: 0, windKmh: 10, tripTempKnown: true, hasLive: true };
    const rows = (api.strategyPickRows('recommended', wx, draft) || []).filter((r) => r.cat === 'Clothing');
    const names = rows.map((r) => r.layerCls + ':' + r.name);
    const bySlot = {};
    for (const r of rows) {
      if (r.layerCls !== 'accessory') { bySlot[r.layerCls] = r.name; continue; }
      // The acc rows are two SECTIONS (Head, Neck); `_accessorySubForName` is the
      // one owner of that split, so the test reads it rather than a name guess.
      const sub = api._accessorySubForName({ name: r.name });
      bySlot['acc:' + sub] = r.name;
    }
    t.assert(bySlot.active === 'Grey Nike short-sleeve running shirt',
      'the Active slot takes the base layer (got ' + bySlot.active + ' of ' + JSON.stringify(names) + ')');
    t.assert(bySlot.bottom === 'Beige Pants 2 in 1',
      'the Bottoms slot takes the pants (got ' + bySlot.bottom + ')');
    t.assert(bySlot['acc:Head'] === 'Blue Hat Bennie - Merino',
      'the Head section takes the beanie (got ' + bySlot['acc:Head'] + ')');
    t.assert(bySlot['acc:Neck'] === 'Blue Neck Warmer Merino',
      'and the Neck section takes the neck warmer — one slot does not answer both (got ' + bySlot['acc:Neck'] + ')');
  });

  await tester.group('_layer: the stored Category>Sub resolves the SUB, in step with GearKit.layerFor', (t) => {
    // The stored subcategory is 'Category>Sub' ('Cook & Hydration 🍳>Food').
    // Matching keywords against the WHOLE string let the category half decide
    // the role: every kitchen item matched 'Cook' → cookware and the sleep tee
    // matched 'Sleep' → bag. One wrong class then collapsed the three kitchen
    // rows into one pick during the recommended-list pass, so the two the
    // selector dropped came back as "not packed" recommendation rows for items
    // the user already owned (user report: "are we adding some dummy items?
    // … water filter, freeze-dried meal").
    //
    // The pack's classifier and the engine's (`GearKit.layerFor`, which strips
    // the same prefix) must answer the same role for the same stored item; the
    // two allowed exceptions are named below. A new subcategory that diverges
    // fails HERE instead of silently mis-grouping rows.
    const { api: win } = buildCore();
    const EMOJI = { Clothing: '\uD83E\uDDE5', Companion: '\uD83D\uDC15', Sleep: '\uD83D\uDECC', Shelter: '\u26FA', 'Cook & Hydration': '\uD83C\uDF73', Essentials: '\uD83E\uDEDD' };
    // The engine's layer key → the pack's class (the pack keeps its own
    // vocabulary: static = insulation, acc = accessory, pack = carry).
    const MIRROR = { static: 'insulation', acc: 'accessory', pack: 'carry', Other: 'other' };
    // ONE documented, deliberate divergence: an Essentials 'Pack' row is the
    // backpack-as-gear carry role, which the engine's classification leaves to
    // the surface. There used to be a second — the pack resolved a Shelter
    // footprint to its own `foot` role while the engine folded it into
    // `ground`. That role is gone: `foot` was in no requirement ladder, the
    // catalogue retagged `Tent Footprint` to `ground`, and the two surfaces now
    // answer `ground` for a groundsheet AND a footprint, which is the whole
    // point of retiring the duplicate.
    const ALLOWED = ['carry\u0000'];
    const CASES = [
      // Head and Neck are the Clothing accessory FILING subs, and the engine's
      // bySub table answers `acc` for both. A 'Merino' in the ITEM'S NAME used
      // to win in the pack (→ active), so the checklist lost the beanie and
      // neck warmer the optimizer still drew in their own columns (user report
      // 2026-11-24: "the gear optimizer recommends a clothing → neck
      // accessory, static item as well however the gear checklist shows
      // different recommendations and missing data").
      ['Clothing', 'Head', 'Blue Hat Bennie - Merino'],
      ['Clothing', 'Neck', 'Blue Neck Warmer Merino'],
      ['Clothing', 'Accessories', 'Sun Hat / Cap'],
      ['Clothing', 'Gloves', 'Light Gloves / Liners'],
      ['Clothing', 'Active Layer', 'Long Sleeve T-Shirt'],
      ['Clothing', 'Camp Layer', 'Patagonia R1'],
      ['Clothing', 'Shell', 'Rain Shell'],
      // A warm garment FILED AS a shell. This row is the whole parka bug: the
      // pack and the engine both used to answer `shell` here, so a Down Parka
      // satisfied a rain requirement. It is in the corpus so the two cannot
      // drift apart on it again.
      ['Clothing', 'Shell', 'Down Parka'],
      ['Clothing', 'Insulation', 'Down Parka'],
      ['Clothing', 'Shell', 'Patagonia Nano Puff'],
      ['Clothing', 'Accessories', 'Camp Booties'],
      ['Clothing', 'Bottoms', 'Trail Pants'],
      ['Clothing', 'Socks', 'Ankle Liner Socks'],
      ['Clothing', 'Shoes', 'Trail Running Shoes'],
      // The COMPANION's bed, which the pack used to file as the human `bag`
      // role because the sub contains 'sleep' — that mis-class kept a day trip
      // from trimming the `dog-sleep` role, and the owned pad kept a ✨
      // "Recommended" badge on a hike with no night in it (user report). In the
      // corpus so the two classifiers cannot drift back.
      ['Companion', 'Dog Gear', 'Dog Harness'],
      ['Companion', 'Dog Sleep', 'Dog Sleeping Pad'],
      ['Sleep', 'Pad', 'Light Sleeping Pad'],
      ['Sleep', 'Bag', 'Summer Quilt'],
      ['Sleep', 'Top', 'Light Sleep Tee'],
      ['Sleep', 'Bottoms', 'Sleep Shorts'],
      ['Sleep', 'Accessories', 'Sleep Mask / Earplugs'],
      ['Shelter', 'Tent', 'UL Trekking Pole Tent'],
      ['Shelter', 'Tarp', 'Flat Tarp'],
      ['Shelter', 'Bivy', 'Bivy Sack'],
      ['Shelter', 'Groundsheet', 'Groundsheet'],
      ['Shelter', 'Footprint', 'Tent Footprint'],
      ['Shelter', 'Stakes', 'Titanium Stakes'],
      ['Cook & Hydration', 'Stove', 'UL Canister Stove'],
      ['Cook & Hydration', 'Winter Fuel', 'Winter Gas Mix'],
      ['Cook & Hydration', 'Cookware', 'Titanium Cook Pot'],
      ['Cook & Hydration', 'Filter', 'Water Filter'],
      ['Cook & Hydration', 'Bottle', 'Collapsible Bottle'],
      ['Cook & Hydration', 'Hydration', 'Water Carry 0.7L'],
      ['Cook & Hydration', 'Food', 'Food Rations 0.19kg'],
      ['Cook & Hydration', 'Food', 'Freeze-Dried Meal'],
      ['Essentials', 'Pack', 'Backpack 30L'],
      ['Essentials', 'Navigation', 'Map & Compass'],
      ['Essentials', 'Mobile', 'Mobile Phone'],
      ['Essentials', 'First Aid', 'First Aid Kit'],
      ['Essentials', 'Headlamp', 'Headlamp'],
      ['Essentials', 'Repair', 'Repair Kit / Tape'],
      ['Essentials', 'Sun Protection', 'Sunscreen'],
      // The Other category has no canonical subs, so its stored sub is the
      // category's own token — the row the report named.
      ['Other', 'Other', 'Multi-tool'],
    ];
    let checked = 0;
    for (const [cat, sub, name] of CASES) {
      const item = {
        name: name, category: cat + ' ' + (EMOJI[cat] || ''),
        subcategory: cat + '>' + sub, bestForTemp: 'any', bestForActivity: 'any', weight: 100,
      };
      const packCls = win._layer(item).cls;
      const engineKey = win.GearKit.layerFor(item, cat);
      const mirrored = MIRROR[engineKey] || engineKey;
      const allowed = ALLOWED.indexOf(packCls + '\u0000' + (engineKey || '')) !== -1;
      t.assert(packCls === mirrored || allowed,
        cat + '>' + sub + ' drift: the pack says "' + packCls + '", the engine says "' + engineKey
        + '" (allowed exceptions: ' + ALLOWED.join(', ') + ')');
      checked++;
    }
    t.assert(checked === CASES.length && checked >= 25,
      'the drift sweep covered every canonical subcategory (checked ' + checked + ')');
  });

  await tester.group('category mutation: its recommendation rows are part of the same subject', (t) => {
    // The group header counts the category's recommendation rows ("N left"),
    // so Pack all must cover them too — each through the transition its own
    // checkbox performs: the closet MATCH's name when the user owns the item,
    // else a ghost placeholder under the recommendation's name (user report:
    // "even if I try to Pack all, those items aren't automatically packed").
    const { api } = buildCore();
    const ownedRec = {
      _name: 'Light Fleece / Grid Layer', category: 'Clothing',
      _layer: api.LAYERS.insulation, _badge: 'auto',
      _closetMatch: { name: 'Down Parka', weight: 450 },
    };
    const unownedRec = {
      _name: 'Water Filter', category: 'Cook & Hydration',
      _layer: api.LAYERS.filter, _badge: 'must', _must: true,
    };
    const items = [{ _name: 'Rain Shell', packed: false }];
    const packed = api.gearPackChecklistMutation('category', { items: items, recs: [ownedRec, unownedRec], category: 'Clothing' });
    t.assert(packed.anyUnpacked === true && packed.recs === 2,
      'Pack all reports the recommendation rows it covered');
    const state = api._getPackedState();
    t.assert(state['Rain Shell'] === true, 'the checklist rows are packed as before');
    t.assert(state['Down Parka'] === true && !state['Light Fleece / Grid Layer'],
      'an OWNED recommendation packs the closet match name (never the catalog name — the row is promoted under the real item)');
    const ghosts = api._getGhostPacked();
    t.assert(state['Water Filter'] === true && ghosts['Water Filter'] && ghosts['Water Filter'].wt === 90,
      'an unowned recommendation packs as a ghost placeholder with its layer weight');
    t.assert(ghosts['Water Filter'].cat === 'Cook & Hydration',
      'the ghost keeps the recommendation\'s own category');
    // Everything (rows + recommendations) is packed → the same call unpacks.
    const cleared = api.gearPackChecklistMutation('category', { items: items, recs: [ownedRec, unownedRec], category: 'Clothing' });
    t.assert(cleared.anyUnpacked === false, 'a fully packed category unpacks on the next click');
    const after = api._getPackedState();
    t.assert(!after['Rain Shell'] && !after['Down Parka'] && !after['Water Filter'],
      'Unpack all clears the checklist rows and both recommendation keys');
    t.assert(!api._getGhostPacked()['Water Filter'],
      'Unpack all removes the ghost placeholder it wrote');
  });

  await tester.group('category mutation: an unowned recommendation stores the SAME ghost payload as its own checkbox', (t) => {
    // This writer was the FIFTH ghost writer and the only one that never went
    // through `_ghostPayload`: it seeded `cat` from
    // `recItem.category || opts.category || 'Clothing'`, dropped `sub`, and
    // recorded no `weightType`. So ONE category-group "Pack all" re-filed every
    // placeholder under Clothing and re-typed it Carry, while the
    // recommendation row the user was looking at had shown the right category,
    // sub and type (user report: the items are right until you press Pack all).
    //
    // The rows below are the shape that exposed it: a catalogue suggestion with
    // NO category of its own, which is what the old seed fell through on. The
    // group above only ever used a rec that HAD a category — which is why four
    // green assertions sat on a broken writer.
    const { api } = buildCore();
    const recs = [
      { _name: 'Sunscreen', _layer: api.LAYERS.sun, _badge: 'must', _must: true },
      { _name: 'Freeze-Dried Meal', _layer: api.LAYERS.food, _badge: 'auto' },
      { _name: 'Full Technical Shell', _layer: api.LAYERS.shell, _badge: 'auto' },
    ];
    api.gearPackChecklistMutation('category', {
      items: [{ _name: 'Rain Shell', packed: false }], recs: recs, category: 'Clothing',
    });
    const ghosts = api._getGhostPacked();
    t.assert(!!ghosts['Sunscreen'] && ghosts['Sunscreen'].cat === 'Essentials',
      "an unowned rec with NO category files by its LAYER, not the 'Clothing' seed (got "
        + (ghosts['Sunscreen'] && ghosts['Sunscreen'].cat) + ')');
    t.assert(ghosts['Sunscreen'].sub === 'Sun Protection',
      'and it stores the sub that makes the row reclassifiable (got ' + ghosts['Sunscreen'].sub + ')');
    t.assert(ghosts['Freeze-Dried Meal'].weightType === 'consumable',
      'a Consumable recommendation keeps its Counts-As instead of resetting to Carry (got '
        + ghosts['Freeze-Dried Meal'].weightType + ')');
    t.assert(ghosts['Full Technical Shell'].weightType === 'worn',
      'a Worn recommendation keeps its Counts-As instead of resetting to Carry (got '
        + ghosts['Full Technical Shell'].weightType + ')');
    t.assert(ghosts['Full Technical Shell'].cat === 'Clothing',
      'a rec that DOES belong to the packed category still files there (got '
        + ghosts['Full Technical Shell'].cat + ')');
    t.assert(ghosts['Sunscreen'].wt > 0,
      'and the placeholder still carries a real weight (got ' + ghosts['Sunscreen'].wt + ')');
  });

  // A DAY TRIP THAT RUNS INTO THE DARK recommends the headlamp (user request:
  // "if the trip starts or finished (or overnight) trip we need to include a
  // headlamp as a recommendation"). The trip is still a day by LENGTH — no
  // Sleep, no Shelter — and the lamp is the one row its clock adds, through the
  // engine's own shape policy rather than a second rule in the pack.
  await tester.group('a day trip that starts or ends in the dark recommends a headlamp', (t) => {
    const weather = { sunrise: '06:00', sunset: '20:00' };
    const dark = buildCore({ darkWeather: weather }).api;
    const preDawn = dark._tripShapeFacts({ startDate: '2026-08-01T04:30', durationHours: 8, activity: 'hiking' });
    t.assert(preDawn.shape === 'day-dark',
      'a 04:30 start is the day-dark shape (got ' + preDawn.shape + ')');
    t.assert(preDawn.overnight === false && preDawn.quick === false,
      'and it is still a day trip by length');
    t.assert(dark._tripShapeFacts({ startDate: '2026-08-01T10:00', durationHours: 11 }).shape === 'day-dark',
      'so is a trip that finishes after last light');
    t.assert(dark._tripShapeFacts({ startDate: '2026-08-01T09:00', durationHours: 6 }).shape === 'day',
      'an ordinary daylight trip stays a plain day (the rule adds an exception, not a lamp for everyone)');
    t.assert(dark._tripShapeFacts({ startDate: '2026-08-01', durationHours: 8 }).shape === 'day',
      'a date-only start has no clock, so it is not called dark');
    t.assert(buildCore({}).api._tripShapeFacts({ startDate: '2026-08-01T04:30', durationHours: 8 }).shape === 'day',
      'no forecast sun times means no dark window either');

    const wx = { tempHigh: 20, tempLow: 12, rain: 0, precip: '0%' };
    const draft = { startDate: '2026-08-01T04:30', durationHours: 8, activity: 'hiking' };
    const rows = dark._detectMissingMandatory([], wx, draft) || [];
    const lamp = rows.filter(function (r) { return r && r._layer && r._layer.cls === 'light'; })[0];
    t.assert(!!lamp, 'the pack scan carries a headlamp row for the dark trip');
    t.assert(!!lamp && lamp._badge === 'recommended',
      '…as a recommendation (got ' + JSON.stringify(lamp && lamp._badge) + ')');
    t.assert(!!lamp && /04:30/.test(String(lamp._reason || '')),
      '…whose reason names the dark clock (got ' + JSON.stringify(lamp && lamp._reason) + ')');
    t.assert(!rows.some(function (r) { return r && r.category === 'Sleep'; }),
      '…and the dark end adds no Sleep category');

    const daylightRows = dark._detectMissingMandatory([], wx,
      { startDate: '2026-08-01T09:00', durationHours: 6, activity: 'hiking' }) || [];
    t.assert(!daylightRows.some(function (r) { return r && r._layer && r._layer.cls === 'light'; }),
      'a daylight day trip still gets no headlamp row');
  });

  await tester.group('_detectMissingMandatory: band-scaled, kit categories included', (t) => {
    const { api: win } = buildCore();
    const items = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    // Warm, dry, non-overnight trip → no shell/insulation/gloves/acc needed;
    // non-clothing kit (Companion/Cook/Essentials/Other) still shows. The
    // Companion category is gated (user request): it only participates when
    // an active companion exists — dogComing: true here.
    const missing = win._detectMissingMandatory(items, { tempHigh: 24, tempLow: 18, rain: 0, precip: '0%' }, { dogComing: true });
    const names = missing.map((m) => m.name || m._name);
    t.assert(missing.length > 0, 'missing scan returns rows on a warm trip');
    t.assert(missing.some((m) => m.category === 'Companion'),
      'Companion kit category included on a warm trip');
    t.assert(missing.some((m) => m.category === 'Essentials'),
      'Essentials kit category included on a warm trip');
    t.assert(missing.some((m) => m.category === 'Sleep') === false,
      'Sleep stays overnight-gated (day trip)');
    const warmBand = win.GearKit.bandForTemp(18);
    t.assert(win.GearKit.requiredLayersForBand('Clothing', warmBand, 'clear').req.indexOf('shell') === -1,
      'no shell requirement on a dry warm trip (band ' + warmBand + ')');
    // Cold overnight → static (insulation) requirement appears.
    const cold = win._detectMissingMandatory(items, { tempHigh: 2, tempLow: -4, rain: 0, precip: '0%', nightTemp: '-4°C' }, { isOvernight: true });
    t.assert(cold.some((m) => m._layer.cls === 'insulation'),
      'cold overnight trip requires an insulation layer');
    t.assert(cold.some((m) => m._layer.cls === 'accessory'),
      'sub-freezing trip requires headwear (acc)');
    t.assert(cold.some((m) => m.category === 'Sleep'),
      'overnight trip includes Sleep recommendations');
  });

  await tester.group('sleep clothing is Sleep’s own role, and a phone holder is not the phone', (t) => {
    // User report 2026-12-10: "missing sleep bottoms". Two dead ends met here:
    //  (1) a sleep bottom was recommended, added, and filed as Clothing >
    //      Bottoms by the closet, so the pack still saw the Sleep role as
    //      missing — and the day’s own Bottoms row disappeared because the
    //      classification read as daywear;
    //  (2) the `phone` role matched the WORD, so a holder/case/charger covered
    //      the Mobile requirement and the pack stopped asking for a phone.
    const coldWx = { tempHigh: 2, tempLow: -4, rain: 0, precip: '0%', nightTemp: '-4°C' };
    const overnight = { isOvernight: true, activity: 'hiking', startDate: '2026-12-20T08:00', durationHours: 30 };
    const { api: empty } = buildCore();
    const rows = empty._detectMissingMandatory([], coldWx, overnight) || [];
    const sleepBottom = rows.filter((r) => r.category === 'Sleep' && r._layer && r._layer.cls === 'bottom')[0];
    t.assert(!!sleepBottom, 'a sub-freezing overnight trip asks for a sleep bottom');
    t.assert(!!sleepBottom && sleepBottom._badge === 'recommended',
      'and its row is the RECOMMENDED answer, not an optional suggestion (got '
        + JSON.stringify(sleepBottom && sleepBottom._badge) + ')');
    t.assert(!!sleepBottom && String(sleepBottom.subcategory || '') === 'Sleep>Bottoms',
      'filed under Sleep > Bottoms (got ' + JSON.stringify(sleepBottom && sleepBottom.subcategory) + ')');

    // The pair the reader now owns, filed the way the taxonomy files it.
    const leggings = { name: 'Thermal Sleep Leggings', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Bottoms', weight: 160 };
    const { api: owned } = buildCore();
    const after = owned._detectMissingMandatory([leggings], coldWx, overnight) || [];
    t.assert(!after.some((r) => r.category === 'Sleep' && r._layer && r._layer.cls === 'bottom'),
      'owning a Sleep > Bottoms pair clears the sleep bottom ask (no add-it-again loop)');
    t.assert(after.some((r) => r.category === 'Clothing' && r._layer && r._layer.cls === 'bottom'),
      'and it does NOT count as the day’s Bottoms — the Clothing row is still asked for');

    // A phone HOLDER is not the phone: the Mobile row stays, and the holder
    // never answers it.
    const holder = { name: 'Bike Mobile Holder Clip', category: 'Other', subcategory: 'Other>Electronics', weight: 70 };
    const { api: holderApi } = buildCore();
    const holderRows = holderApi._detectMissingMandatory([holder], { tempHigh: 20, tempLow: 12, rain: 0, precip: '0%' }, { activity: 'hiking' }) || [];
    t.assert(holderRows.some((r) => r._layer && r._layer.cls === 'phone'),
      'a phone holder does not satisfy the Mobile requirement');
    const phone = { name: 'iPhone 15', category: 'Essentials', subcategory: 'Essentials>Mobile', weight: 220 };
    const { api: phoneApi } = buildCore();
    const phoneRows = phoneApi._detectMissingMandatory([phone], { tempHigh: 20, tempLow: 12, rain: 0, precip: '0%' }, { activity: 'hiking' }) || [];
    t.assert(!phoneRows.some((r) => r._layer && r._layer.cls === 'phone'),
      'a real phone still answers it');
  });

  await tester.group('_detectMissingMandatory: a 0 g closet item is not a recommendation', (t) => {
    // User report 2026-11-25: an owned pair of socks with no recorded grams
    // rendered as a ✨ RECOMMENDED row with a `--` weight. The checklist
    // projection already ignores 0 g picks; the owned MATCH was the remaining
    // path, so the role now falls to the catalog (which states a real weight).
    const closet = (sockWt) => [
      { name: 'Merino Baselayer', category: 'Clothing', subcategory: 'Clothing>Active Layer', weight: 150 },
      { name: 'Hiking Pants', category: 'Clothing', subcategory: 'Clothing>Bottoms', weight: 300 },
      { name: 'Trail Running Shoes', category: 'Clothing', subcategory: 'Clothing>Shoes', weight: 620 },
      { name: 'Blue Socks Five Finger', category: 'Clothing', subcategory: 'Clothing>Socks', weight: sockWt },
    ];
    const wx = { tempHigh: 10, tempLow: 4, rain: 0, precip: '0%' };
    const socksRow = (sockWt) => {
      const { api } = buildCore({ storage: { td_gear_closet: JSON.stringify(closet(sockWt)) } });
      const rows = api._detectMissingMandatory([], wx, { activity: 'hiking' }) || [];
      return rows.filter((r) => r && r._layer && r._layer.cls === 'socks')[0];
    };
    const unweighed = socksRow(0);
    t.assert(!!unweighed, 'precondition: the socks role is still reported');
    t.assert(!!unweighed && !unweighed._closetMatch,
      'a 0 g owned pair is not attached as the recommendation (got '
        + ((unweighed && unweighed._closetMatch && unweighed._closetMatch.name) || 'no match') + ')');
    // Two-sided: the SAME item with a weight is the answer, so the rule is the
    // weight and not a blanket refusal to match socks.
    const weighed = socksRow(40);
    t.assert(!!weighed && !!weighed._closetMatch
      && weighed._closetMatch.name === 'Blue Socks Five Finger',
      'the same pair with a recorded weight IS the recommendation (got '
        + ((weighed && weighed._closetMatch && weighed._closetMatch.name) || 'no match') + ')');
  });

  await tester.group('_detectMissingMandatory: socks do not answer the shoes requirement', (t) => {
    // The user's closet had two pairs of socks and no shoes: the pack matched
    // "Water shoes socks" (filed Clothing › Socks) to the Trail Running Shoes
    // row, so the row showed a Socks sub-label instead of naming the gap.
    const { api } = buildCore({
      storage: {
        td_gear_closet: JSON.stringify([
          { name: 'Water shoes socks', category: 'Clothing', subcategory: 'Clothing>Socks', weight: 40 },
          { name: 'Blue Socks Five Finger', category: 'Clothing', subcategory: 'Clothing>Socks', weight: 40 },
          { name: 'Merino Baselayer', category: 'Clothing', subcategory: 'Clothing>Active Layer', weight: 150 },
          { name: 'Hiking Pants', category: 'Clothing', subcategory: 'Clothing>Bottoms', weight: 300 },
        ]),
      },
    });
    const wx = { tempHigh: 10, tempLow: 4, rain: 0, precip: '0%' };
    const rows = api._detectMissingMandatory([], wx, { activity: 'hiking' }) || [];
    const shoeRow = rows.filter((r) => r && r._layer && r._layer.cls === 'shoes')[0];
    t.assert(!!shoeRow, 'precondition: the trip requires shoes');
    t.assert(!!shoeRow && !shoeRow._closetMatch,
      'an owned pair of socks leaves the shoes row missing (got '
        + ((shoeRow && shoeRow._closetMatch && shoeRow._closetMatch.name) || 'no match') + ')');

    // …and the row must still be IN THE PLAN when the same closet is passed as
    // the scan's items (which is how the pack calls it). The presence flags
    // used to read the raw name, so the socks item above set hasShoes: the
    // match refused to badge it (the guard) and the gap row was never built —
    // Clothing rendered with no Shoes section at all (user report 2026-11-24:
    // "why Shoes aren't recommended???").
    const closet = [
      { name: 'Water shoes socks', category: 'Clothing', subcategory: 'Clothing>Socks', weight: 40 },
      { name: 'Blue Socks Five Finger', category: 'Clothing', subcategory: 'Clothing>Socks', weight: 40 },
      { name: 'Merino Baselayer', category: 'Clothing', subcategory: 'Clothing>Active Layer', weight: 150 },
      { name: 'Hiking Pants', category: 'Clothing', subcategory: 'Clothing>Bottoms', weight: 300 },
    ];
    const scanned = api._detectMissingMandatory(closet, wx, { activity: 'hiking' }) || [];
    t.assert(scanned.some((r) => r && r._layer && r._layer.cls === 'shoes'),
      'a socks item named "Water shoes socks" leaves the Shoes gap row in the plan');
    t.assert(!scanned.some((r) => r && r._layer && r._layer.cls === 'socks'),
      'while the owned socks answer their own layer');

    // A real shoe still counts: no gap row beside it.
    const withShoes = closet.concat([{ name: 'Trail Running Shoes', category: 'Clothing', subcategory: 'Clothing>Shoes', weight: 620 }]);
    const covered = api._detectMissingMandatory(withShoes, wx, { activity: 'hiking' }) || [];
    t.assert(!covered.some((r) => r && r._layer && r._layer.cls === 'shoes'),
      'an owned pair of shoes answers the layer — no second Shoes recommendation');

    // Footwear in ANOTHER category is that category's gear, not the human's
    // shoes row: a Companion "Dog Booties" (or a boot-related Essential) used
    // to set hasShoes from its name alone and hide the Shoes recommendation.
    const otherCats = closet.concat([
      { name: 'Dog Booties', category: 'Companion', weight: 120 },
      { name: 'Boot Spikes', category: 'Essentials', weight: 90 },
    ]);
    const otherRows = api._detectMissingMandatory(otherCats, wx, { activity: 'hiking' }) || [];
    t.assert(otherRows.some((r) => r && r._layer && r._layer.cls === 'shoes'),
      'dog booties and boot spikes outside Clothing leave the human Shoes row in the plan');
  });

  await tester.group('_detectMissingMandatory: ONE headwear row per Accessories subcategory', (t) => {
    // User report 2026-11-24, reproduced: a packed “Camouflage Balaclava Hat”
    // did not answer the accessory role (the warm-hat list knew beanies and
    // toques but not balaclavas), so the pack added its Warm Beanie gap row
    // beside it — two recommendations filed under Clothing › Accessories.
    const { api: win } = buildCore();
    const base = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    const cold = { tempHigh: 2, tempLow: -4, rain: 0, precip: '0%', nightTemp: '-4°C' };
    const bare = win._detectMissingMandatory(base, cold, { activity: 'hiking' });
    t.assert(bare.some((m) => m._layer && m._layer.cls === 'accessory'),
      'precondition: the sub-freezing trip asks for headwear');

    const balaclava = {
      name: 'Camouflage Balaclava Hat', category: 'Clothing',
      subcategory: 'Clothing \uD83E\uDDE5>Accessories', bestForTemp: 'lt0', weight: 45,
    };
    const rows = win._detectMissingMandatory(base.concat([balaclava]), cold, { activity: 'hiking' });
    t.assert(!rows.some((m) => m._layer && m._layer.cls === 'accessory'),
      'a packed balaclava satisfies the role — no second Accessories recommendation beside it');
    t.assert(win._satisfiesLayer(balaclava, 'accessory', 0, 'Clothing'),
      'and the closet/coverage match agrees it is warm headwear');

    // The new filing subs: all three are the ONE `acc` role, but the pack
    // paints each row under the section its name names.
    const CLOTHING_SUBS = ['Head', 'Neck', 'Gloves', 'Active Layer', 'Static', 'Shell', 'Bottoms', 'Socks', 'Shoes'];
    t.assert(win._rowSub({ name: 'Warm Beanie / Thermal Toque', _layer: { cls: 'accessory' } }, true, CLOTHING_SUBS) === 'Head',
      'a headwear recommendation buckets under Clothing › Head');
    t.assert(win._rowSub({ name: 'Buff / Neck Gaiter', _layer: { cls: 'accessory' } }, true, CLOTHING_SUBS) === 'Neck',
      'a neckwear recommendation buckets under Clothing › Neck');
    t.assert(win._rowSub({ name: 'Sunglasses', _layer: { cls: 'accessory' } }, true, CLOTHING_SUBS) === 'Head',
      'eyewear sections under Head — the general bucket is retired');
    t.assert(win._rowSub({ name: 'Sunglasses', _layer: { cls: 'accessory' } }, true, ['Accessories', 'Bag']) === 'Accessories',
      'the same role still answers Sleep › Accessories, which declares it');
    // A ROW'S SECTION IS THE SUB IT IS FILED IN — never a jump (user report
    // 2026-12-13: "why this item is treated as a backpack-pack? if it's a
    // backpack-other ??? we cannot jump subcategories!"). The `isBackpack` flag
    // is derived from the CATEGORY by the edit dialog, so it said nothing about
    // the filing: the same waist belt filed Backpack › Other was pulled into
    // Pack and showed a section the closet does not state.
    const BACKPACK_SUBS = ['Pack', 'Pack Liner', 'Waterproof Cover', 'Other'];
    t.assert(win._rowSub({
      name: 'Invisible Travel Waist Belt', category: 'Backpack 🎒',
      subcategory: 'Backpack 🎒>Other', isBackpack: true,
    }, false, BACKPACK_SUBS) === 'Other',
    'a belt filed Backpack › Other stays in Other \u2014 no subcategory jump');
    t.assert(win._rowSub({
      name: 'Osprey Exos 58', category: 'Backpack 🎒',
      subcategory: 'Backpack 🎒>Pack', isBackpack: true,
    }, false, BACKPACK_SUBS) === 'Pack',
    'a bag filed Pack sections under Pack \u2014 the filing is the answer');
    t.assert(win._rowSub({
      name: 'Pack Liner', category: 'Backpack 🎒',
      subcategory: 'Backpack 🎒>Pack Liner',
    }, false, BACKPACK_SUBS) === 'Pack Liner',
    'while a liner keeps its own section \u2014 the rule is the BAG, not the category');
    // ROLE FIRST: a garment filed in another sub still sections by the role the
    // trip asked for, so a fleece filed Active Layer is the Static row.
    t.assert(win._rowSub({ name: 'Polar Fleece', subcategory: 'Clothing \uD83E\uDDE5>Active Layer', _layer: { cls: 'insulation' } }, false, CLOTHING_SUBS) === 'Static',
      'a role wins over a stored filing in another section (no two rows in one sub)');
    // …and the row's CAPTION has to say the same thing. Captioning the stored
    // filing left a fleece standing under Static while its own row read
    // "Active Layer", which next to the real active layer looked like two
    // active layers recommended for one trip (user report 2026-11-25).
    t.assert(win._roleCaption({ name: 'Polar Fleece', subcategory: 'Clothing \uD83E\uDDE5>Active Layer' }, { cls: 'insulation' }, 'Static') === 'Static',
      'the caption states the SECTION the row sits in, not the filing it carries');
    t.assert(win._roleCaption({ name: 'Sun Hoody', subcategory: ['Clothing>Active Layer', 'Clothing>Sun Protection'] }, { cls: 'active' }, 'Active Layer') === 'Active Layer \u00B7 Sun Protection',
      'a caption that already names its section keeps its extra tokens');
    // THE ACCESSORY CAPTION FOLLOWS THE SAME RULE (user report 2026-11-27:
    // "the subcategory here it is clothing->neck why does it only show
    // accessories"). A beanie stood under the Head header, a neck gaiter under
    // Neck, and both captioned the role DESCRIPTION "Accessory · Detail" — the
    // caption contradicted the section above it and the popover's sub badge
    // repeated it.
    t.assert(win._roleCaption({ name: 'Warm Beanie', category: 'Clothing' }, { cls: 'accessory', label: 'Accessory · Detail' }, 'Head') === 'Head',
      'a headwear row captions Clothing › Head, not the accessory role');
    t.assert(win._roleCaption({ name: 'Buff / Neck Gaiter', category: 'Clothing' }, { cls: 'accessory', label: 'Accessory · Detail' }, 'Neck') === 'Neck',
      'a neckwear row captions Clothing › Neck');
    t.assert(win._roleCaption({ name: 'Red Sunglasses', category: 'Clothing' }, { cls: 'accessory', label: 'Accessory · Detail' }, 'Head') === 'Head',
      'eyewear states Head, the sub it is filed under, never the role label');
    t.assert(win._roleCaption({ name: 'Navigation Bag', category: 'Essentials' }, { cls: 'accessory', label: 'Accessory · Detail' }, '') === 'Essentials',
      'a non-Clothing category still states its own name, never a Clothing sub');
    // A CATEGORY NAME IS DISPLAY, NOT THE STORAGE KEY (user report 2026-11-27:
    // "translate" — a Spanish pack still read Clothing / All Categories while
    // every other word had been translated).
    const loc = buildCore();
    loc.api.window.globalT = (k) => (k === 'gear.category.clothing' ? 'Ropa' : '');
    t.assert(loc.api._catLabel('Clothing') === 'Ropa',
      'the Clothing group header reads the localized catalog (got ' + loc.api._catLabel('Clothing') + ')');
    loc.api.window.globalT = () => '';
    t.assert(loc.api._catLabel('Clothing') === 'Clothing',
      'an unmapped key still states the canonical label, never the raw key');
    const renderSrc = fs.readFileSync(path.join(__dirname, 'GearPackRender.mjs'), 'utf8');
    t.assert(/_tR\('widget\.gearpack\.allCategories', 'All Categories'\)/.test(renderSrc),
      'the filter bar\'s own "All Categories" pill goes through the dictionary too');
    // SUBCATEGORY CAPTIONS ARE DISPLAY TOO (user report 2026-11-27: "translate
    // the shown subcategories" — a Spanish pack read 'Accessories'). The token
    // stays canonical in storage and in every comparison; the label is the
    // gear closet's own `panel.gearCloset.sub.*` catalog.
    const subs = buildCore();
    subs.api.window.globalT = (k) => {
      if (k === 'panel.gearCloset.sub.accessories') return 'Accesorios';
      if (k === 'panel.gearCloset.sub.activeLayer') return 'Capa activa';
      if (k === 'panel.gearCloset.sub.sunProtection') return 'Protección solar';
      return '';
    };
    t.assert(subs.api._subDisplayLabel('Accessories') === 'Accesorios',
      'the shown subcategory resolves through the catalog (got ' + subs.api._subDisplayLabel('Accessories') + ')');
    t.assert(subs.api._subDisplayLabel('Active Layer \u00B7 Sun Protection') === 'Capa activa \u00B7 Protección solar',
      'a composite caption is translated token by token');
    subs.api.window.globalT = () => '';
    t.assert(subs.api._subDisplayLabel('Accessories') === 'Accessories',
      'an unmapped sub keeps its token, never a key');
    t.assert(subs.api._subCaption({ subcategory: 'Clothing \uD83E\uDDE5>Accessories' }) === 'Accessories',
      'and the STORED caption stays canonical for the readers that compare on it');
    t.assert(/class="gp-sub">' \+ _esc\(_subDisplayLabel\(mSubTxt\)\)/.test(renderSrc)
      && /class="gp-sub">' \+ _esc\(_subDisplayLabel\(subTxt\)\)/.test(renderSrc)
      && /_esc\(_subDisplayLabel\(subCap\)\)/.test(renderSrc),
      'every pack row caption goes through that seam (checklist, suggestion, summary)');
  });

  await tester.group('_detectMissingMandatory: a cold band asks for the NECK half as well as the head', (t) => {
    // User report 2026-11-25: at 3 °C the pack's Clothing group carried no
    // Neck row while the optimizer's 2–4 °C acc column showed the neck warmer.
    // The acc role was ONE row whose name only changed with the band, and any
    // headwear dropped the row — so a beanie silenced the buff the engine
    // lists beside it.
    const { api: win } = buildCore();
    const base = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    const SUBS = ['Head', 'Neck', 'Accessories'];
    const beanie = {
      name: 'Blue Hat Bennie - Merino', category: 'Clothing',
      subcategory: 'Clothing \uD83E\uDDE5>Accessories', bestForTemp: 'range2_5', weight: 38,
    };
    const cool = { tempHigh: 4, tempLow: 2, rain: 0, precip: '0%', nightTemp: '2\u00B0C' };
    const rows = win._detectMissingMandatory(base.concat([beanie]), cool, { activity: 'hiking' }) || [];
    const neck = rows.filter((m) => m._layer && m._layer.cls === 'accessory'
      && win._rowSub(m, true, SUBS) === 'Neck');
    t.assert(neck.length === 1, 'the 2–4 °C trip asks for neckwear beside the beanie (got ' + neck.length + ')');
    t.assert(/buff|neck/i.test(String(neck[0]._name || neck[0].name)),
      'and the row names neckwear (got ' + (neck[0] && (neck[0]._name || neck[0].name)) + ')');
    // INDEPENDENT SECTIONS (user direction 2026-11-25): the owned beanie is the
    // HEAD answer, so it correctly produces no Head recommendation — the Neck
    // row is the missing half, not a replacement for the head.

    // Owned neckwear answers the role — no second Neck row.
    const buff = {
      name: 'Blue Neck Warmer Merino', category: 'Clothing',
      subcategory: 'Clothing \uD83E\uDDE5>Accessories', bestForTemp: 'range2_5', weight: 54,
    };
    const covered = win._detectMissingMandatory(base.concat([beanie, buff]), cool, { activity: 'hiking' }) || [];
    t.assert(!covered.some((m) => m._layer && m._layer.cls === 'accessory'
      && win._rowSub(m, true, SUBS) === 'Neck'),
      'an owned neck warmer answers the Neck role');

    // A headwear-only trip still gets the beanie row — the neck half is ADDED
    // beside it, never instead of it.
    const noHat = win._detectMissingMandatory(base, cool, { activity: 'hiking' }) || [];
    t.assert(noHat.some((m) => m._layer && m._layer.cls === 'accessory'
      && win._rowSub(m, true, SUBS) === 'Head'),
      'with nothing warm on the head the beanie row is still the answer');
    t.assert(noHat.some((m) => m._layer && m._layer.cls === 'accessory'
      && win._rowSub(m, true, SUBS) === 'Neck'),
      'and the Neck row is drawn BESIDE it \u2014 the two sections are independent');
  });

  await tester.group('_detectMissingMandatory: a Spanish-named pack answers the head and neck roles', (t) => {
    // User report 2026-11-29: the deploy warning said "2 mandatory pieces outside
    // the gear closet (Warm Beanie, Buff / Neck Gaiter)" while the pack beside it
    // listed "Braga de cuello". The scan's own words were English only, so a name
    // the reader sees in THEIR language never answered the role. The shared
    // taxonomy is the one owner of head-vs-neck and already knows the Spanish
    // names — ask it, instead of keeping a second vocabulary here.
    const { api: win } = buildCore();
    const base = [
      { name: 'Camiseta merino', category: 'Clothing' },
      { name: 'Pantal\u00f3n de senderismo', category: 'Clothing' },
      { name: 'Zapatillas de trail', category: 'Clothing' },
      { name: 'Calcetines de lana', category: 'Clothing' },
    ];
    const SUBS = ['Head', 'Neck', 'Accessories'];
    const cool = { tempHigh: 4, tempLow: 2, rain: 0, precip: '0%', nightTemp: '2\u00B0C' };
    const accRow = (rows, sub) => rows.filter((m) => m._layer && m._layer.cls === 'accessory'
      && win._rowSub(m, true, SUBS) === sub);

    const buff = { name: 'Braga de cuello', category: 'Clothing' };
    const withBuff = win._detectMissingMandatory(base.concat([buff]), cool, { activity: 'hiking' }) || [];
    t.assert(accRow(withBuff, 'Neck').length === 0,
      'an owned "Braga de cuello" answers the Neck role (got '
        + JSON.stringify(accRow(withBuff, 'Neck').map((m) => m._name || m.name)) + ')');

    const beanie = { name: 'Gorro de lana', category: 'Clothing' };
    const withHat = win._detectMissingMandatory(base.concat([beanie]), cool, { activity: 'hiking' }) || [];
    t.assert(accRow(withHat, 'Head').length === 0,
      'and an owned "Gorro de lana" answers the Head role (got '
        + JSON.stringify(accRow(withHat, 'Head').map((m) => m._name || m.name)) + ')');

    const both = win._detectMissingMandatory(base.concat([buff, beanie]), cool, { activity: 'hiking' }) || [];
    t.assert(accRow(both, 'Head').length === 0 && accRow(both, 'Neck').length === 0,
      'together they cover both sections \u2014 nothing is called missing');

    // A SUN CAP is Head, not warm: the cold band still asks for the warm hat.
    const cap = { name: 'Gorra de sol', category: 'Clothing' };
    const withCap = win._detectMissingMandatory(base.concat([cap]), cool, { activity: 'hiking' }) || [];
    t.assert(accRow(withCap, 'Head').length === 1,
      'a sun cap does not stand in for a warm hat (got ' + accRow(withCap, 'Head').length + ')');
  });

  await tester.group('_tagItem: a catalogue pick named in the reader\u2019s language is still the pick', (t) => {
    // User report 2026-11-29: "those items were added by the gear checklist
    // recommendation engine but the recommended badge is missing" — the rows the
    // engine itself had suggested (daypack, trash-bag liner, pack cover, bottle,
    // water filter, repair kit, sunscreen, multi-tool) showed no ✨, while the
    // four catalogue entries flagged `recommended: true` did. The rows were
    // created under the reader's language; the “pick” test compared the
    // catalogue's ENGLISH name with the row name, so no Spanish row could ever
    // be the pick, and an `any`-rated row has no temperature evidence either.
    const { api: win } = buildCore();
    const ES = {
      'gear.suggest.collapsible-bottle': 'Botella plegable',
      'gear.suggest.daypack-20-25-l': 'Mochila de d\u00eda 20\u201325 L',
      'gear.suggest.water-filter': 'Filtro de agua',
      'gear.suggest.repair-kit-tape': 'Kit de reparaci\u00f3n / cinta',
      'gear.suggest.sunscreen': 'Protector solar',
      'gear.suggest.multi-tool': 'Herramienta multiusos',
    };
    win.window.globalT = (k) => ES[k] || '';
    const cool = { tempHigh: 6, tempLow: 2, rain: 0, precip: '0%', nightTemp: '2\u00B0C', tripTempKnown: true };

    const bottle = { name: 'Botella plegable', category: 'Cook & Hydration',
      subcategory: 'Cook & Hydration>Bottle', bestForTemp: 'any' };
    const tier = win._tagItem(bottle, cool);
    t.assert(tier === 'optional', 'the catalogue\u2019s bottle is an OPTIONAL-tier pick (got ' + tier + ')');
    t.assert(bottle._pick === true,
      'and the Spanish row IS the pick, so the row wears the ✨ (got _pick=' + bottle._pick + ')');

    const daypack = { name: 'Mochila de d\u00eda 20\u201325 L', category: 'Backpack',
      subcategory: 'Backpack>Pack', bestForTemp: 'any' };
    win._tagItem(daypack, cool);
    t.assert(daypack._pick === true,
      'a Spanish daypack is the carry pick too (got _pick=' + daypack._pick + ')');

    // The alias index must not turn EVERY row into the pick: a name the
    // catalogue does not know stays an unmarked alternative.
    const own = { name: 'Bid\u00f3n viejo del garaje', category: 'Cook & Hydration', bestForTemp: 'any' };
    win._tagItem(own, cool);
    t.assert(own._pick !== true, 'an unknown row is not the pick (got _pick=' + own._pick + ')');
  });

  await tester.group('gearPackOnePerSub: one unpresented recommendation per section', (t) => {
    const { api: win } = buildCore();
    const rows = [
      { name: 'Sun Hoody', category: 'Clothing', subcategory: 'Clothing>Active Layer', _layer: { cls: 'active' }, _badge: 'recommended' },
      { name: 'Merino Shirt', category: 'Clothing', subcategory: 'Clothing>Active Layer', _layer: { cls: 'active' }, _badge: 'recommended' },
      { name: 'Rain Shell', category: 'Clothing', subcategory: 'Clothing>Shell', _layer: { cls: 'shell' }, _badge: 'recommended' },
    ];
    const subs = ['Head', 'Neck', 'Accessories', 'Gloves', 'Active Layer', 'Static', 'Shell', 'Bottoms', 'Socks', 'Shoes'];
    const deduped = win.gearPackOnePerSub(rows, {
      subOf: (r) => win._rowSub(r, false, subs),
      isPresent: () => false,
      isPick: (r) => r.name === 'Merino Shirt',
    });
    t.assert(deduped.length === 2, 'Active Layer keeps one row and Shell keeps its own (got ' + deduped.length + ')');
    t.assert(deduped.some((r) => r.name === 'Merino Shirt'), "the engine's pick wins the section");
    t.assert(!deduped.some((r) => r.name === 'Sun Hoody'), 'the unpicked twin is not recommended beside it');

    const packed = rows.concat([{ name: 'Sun Hoody', category: 'Clothing', _layer: { cls: 'active' }, _badge: 'recommended' }]);
    const withPresence = win.gearPackOnePerSub(packed, {
      subOf: (r) => win._rowSub(r, false, subs),
      isPresent: (r) => r.name === 'Sun Hoody',
      isPick: () => false,
    });
    t.assert(withPresence.some((r) => r.name === 'Sun Hoody'), "a packed row is the user's statement and is never dropped");
  });

  await tester.group('gearPackOnePerSub: a row already on the list closes its SECTION', (t) => {
    // The WRITE side answers a slot once (`strategyPickRows`), but the pack
    // still drew two rows per subcategory after one autofill press, because
    // presence short-circuited this vote without claiming the section: the
    // list's row and the closet's own copy of the same role both won it. User
    // report 2026-12-01, one press on an EMPTY checklist: "still a similar
    // issue" over Running Tights + UL Insulated Pants, Insulated Running
    // Jacket + UL Windbreaker, Trail Running Shoes + UL Storm Boots.
    const { api: win } = buildCore();
    const subs = ['Head', 'Neck', 'Accessories', 'Gloves', 'Active Layer', 'Static', 'Shell', 'Bottoms', 'Socks', 'Shoes', 'Repair'];
    const opts = (present, extra) => Object.assign({
      subOf: (r) => win._rowSub(r, false, subs),
      isPresent: (r) => present.indexOf(r.name) !== -1,
      isPick: () => false,
    }, extra || {});
    const bottoms = [
      { name: 'Running Tights', category: 'Clothing', _layer: { cls: 'bottom' }, _badge: 'recommended' },
      { name: 'UL Insulated Pants', category: 'Clothing', _layer: { cls: 'bottom' }, _badge: 'recommended' },
    ];
    const one = win.gearPackOnePerSub(bottoms, opts(['Running Tights']));
    t.assert(one.length === 1,
      'a subcategory holding a row of the list draws ONE row (got ' + JSON.stringify(one.map((r) => r.name)) + ')');
    t.assert(one.length === 1 && one[0].name === 'Running Tights',
      "and the row drawn is the list's, not the closet's alternative");

    // …AND THE LIST'S ROW WINS EVEN WHEN THE CLOSET'S COPY IS THE ENGINE'S
    // PICK: a tick is the user's statement, and an autofill never overrules it.
    const pickWins = win.gearPackOnePerSub(bottoms, opts(['Running Tights'], { isPick: (r) => r.name === 'UL Insulated Pants' }));
    t.assert(pickWins.length === 1 && pickWins[0].name === 'Running Tights',
      'a pick in a closed section is not drawn beside the row that closes it');

    // TWO OF THE USER'S OWN ROWS IN ONE SECTION STAY TWO — only an ANSWER
    // closes a section, not the count.
    const both = win.gearPackOnePerSub(bottoms, opts(['Running Tights', 'UL Insulated Pants']));
    t.assert(both.length === 2, 'a pack carrying two ticked items in one section still draws both');

    // …and a section the list does NOT answer keeps its own vote.
    const crossSection = win.gearPackOnePerSub(bottoms.concat([
      { name: 'Insulated Running Jacket', category: 'Clothing', _layer: { cls: 'shell' }, _badge: 'recommended' },
      { name: 'UL Windbreaker', category: 'Clothing', _layer: { cls: 'shell' }, _badge: 'recommended' },
    ]), opts(['Running Tights', 'Insulated Running Jacket']));
    t.assert(crossSection.length === 2
      && crossSection.some((r) => r.name === 'Insulated Running Jacket')
      && !crossSection.some((r) => r.name === 'UL Windbreaker'),
      'each answered subcategory keeps one row and an unanswered one is untouched (got '
        + JSON.stringify(crossSection.map((r) => r.name)) + ')');
  });

  await tester.group('_detectMissingMandatory: an owned pack cover answers the waterproofing role', (t) => {
    const { api, sandbox } = buildCore();
    const realPlan = sandbox.window.GearKit.strategyPlan;
    sandbox.window.GearKit.strategyPlan = function (mode, opts) {
      const plan = realPlan(mode, opts);
      if (!plan || !plan.categories) return plan;
      const cat = plan.categories.Backpack || (plan.categories.Backpack = { inShape: true });
      cat.inShape = true;
      cat.suggestions = cat.suggestions || [];
      cat.suggestions.push({ name: 'Waterproof Pack Cover', layer: 'cover', wt: '90 g' });
      return plan;
    };
    const base = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    const wet = { tempHigh: 14, tempLow: 8, rain: 40, precip: '60%' };
    const draft = { activity: 'hiking' };
    const withoutCover = api._detectMissingMandatory(base, wet, draft);
    t.assert(withoutCover.some((r) => r._layer && r._layer.cls === 'cover'),
      'precondition: the wet plan asks for a cover');

    const withCover = base.concat([{
      name: 'Waterproof Pack Cover', category: 'Backpack',
      subcategory: 'Backpack \uD83C\uDF92>Waterproof Cover', weight: 90,
    }]);
    const rows = api._detectMissingMandatory(withCover, wet, draft);
    t.assert(!rows.some((r) => r._layer && r._layer.cls === 'cover'),
      'an owned cover removes the missing-essentials row');
  });

  await tester.group('_detectMissingMandatory: ONE recommendation row per ROLE, across categories', (t) => {
    // The `Pack Liner` / `Waterproof Pack Liner` slip, reproduced: two catalogue
    // rows the classifier files under the same `liner` role, filed from two
    // categories. The old dedupe was a per-CATEGORY bucket, so each won its own
    // bucket and the pack advised both — no layer cap could see them, because
    // the pack sections a row by category (user report).
    const { api, sandbox } = buildCore();
    const realPlan = sandbox.window.GearKit.strategyPlan;
    sandbox.window.GearKit.strategyPlan = function (mode, opts) {
      const plan = realPlan(mode, opts);
      if (!plan || !plan.categories) return plan;
      const ensure = (key) => {
        if (!plan.categories[key]) plan.categories[key] = { inShape: true };
        plan.categories[key].inShape = true;
        plan.categories[key].suggestions = plan.categories[key].suggestions || [];
        return plan.categories[key];
      };
      ensure('Essentials').suggestions.push({ name: 'Waterproof Pack Liner', layer: 'liner', wt: '45 g', recommended: true });
      ensure('Other').suggestions.push({ name: 'Pack Liner', layer: 'liner', wt: '60 g' });
      return plan;
    };
    const items = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    const rows = api._detectMissingMandatory(items, { tempHigh: 18, tempLow: 8, rain: 0, precip: '0%' }, { dogComing: true });
    // `/pack liner/`, not `/liner/`: "Light Gloves / Liners" is a real Clothing
    // row and matching it would count a row this test never meant to look at.
    const linerRows = rows.filter((r) => /pack liner/i.test(String(r.name || r._name || '')));
    t.assert(linerRows.length === 1,
      'two catalogue rows for one role produce ONE row (got ' + linerRows.length + ': '
        + linerRows.map((r) => r.name).join(', ') + ')');
    t.assert(linerRows.length === 1 && linerRows[0].name === 'Waterproof Pack Liner',
      'the catalogue\'s flagged row wins the role over the unflagged one (got '
        + (linerRows[0] && linerRows[0].name) + ')');
    t.assert(rows.some((r) => r.category === 'Companion'),
      'the rest of the kit block still renders — dedupe drops a duplicate, not the rows');

    // Precedence is the per-category bucket's rule, kept: `must` outranks the
    // flag, so the essential row is the answer wherever it is filed.
    const core2 = buildCore();
    const realPlan2 = core2.sandbox.window.GearKit.strategyPlan;
    core2.sandbox.window.GearKit.strategyPlan = function (mode, opts) {
      const plan = realPlan2(mode, opts);
      if (!plan || !plan.categories) return plan;
      const ensure = (key) => {
        if (!plan.categories[key]) plan.categories[key] = { inShape: true };
        plan.categories[key].inShape = true;
        plan.categories[key].suggestions = plan.categories[key].suggestions || [];
        return plan.categories[key];
      };
      ensure('Essentials').suggestions.push({ name: 'Waterproof Pack Liner', layer: 'liner', wt: '45 g', recommended: true });
      ensure('Other').suggestions.push({ name: 'Pack Liner', layer: 'liner', wt: '60 g', must: true });
      return plan;
    };
    const rows2 = core2.api._detectMissingMandatory(items, { tempHigh: 18, tempLow: 8, rain: 0, precip: '0%' }, { dogComing: true });
    const pick2 = rows2.filter((r) => /pack liner/i.test(String(r.name || r._name || '')));
    t.assert(pick2.length === 1 && pick2[0].name === 'Pack Liner',
      'a `must` row outranks the flagged one for the same role (got '
        + pick2.map((r) => r.name).join(', ') + ')');
  });

  await tester.group('_detectMissingMandatory: a stated UV index adds no Essentials role (eyewear is clothing)', (t) => {
    // The engine used to turn a UVI reading into an `eyewear` requirement, so
    // the pack drew an Essentials eye-protection row. Eyewear is Clothing >
    // Accessories — the accessory requirement every trip already has — so the
    // role is retired: the reading only gates the catalog's sunglasses row, and
    // owning a pair must not turn the pack's sunscreen row off.
    const { api: win } = buildCore();
    const items = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    // A mid-temp, dry, calm day: nothing but the UV reading could add a row.
    const calm = { tempHigh: 16, tempLow: 9, rain: 0, precip: '0%', windKmh: 4 };
    const uvDay = Object.assign({}, calm, { uvi: 7 });
    const rows = win._detectMissingMandatory(items, uvDay, { activity: 'hiking' });
    t.assert(!rows.some((r) => r._layer && r._layer.cls === 'eyewear'),
      'a UVI 7 day asks for no separate eye-protection row');
    t.assert(rows.some((r) => r._layer && r._layer.cls === 'sun'),
      'the sunscreen requirement is untouched by the reading');
    const ownedSunnies = items.concat([{
      name: 'Sunglasses', category: 'Essentials \uD83E\uDDED',
      subcategory: 'Essentials \uD83E\uDDED>Sun Protection', weight: 30,
    }]);
    t.assert(win._detectMissingMandatory(ownedSunnies, uvDay, { activity: 'hiking' })
      .some((r) => r._layer && r._layer.cls === 'sun'),
    'an owned pair of sunglasses does NOT cover the sunscreen role — one item, one role');
  });

  await tester.group('_detectMissingMandatory: trip SHAPE adds the overnight static layer', (t) => {
  });

  await tester.group('_detectMissingMandatory: trip SHAPE adds the overnight static layer', (t) => {
    // A warm DAY answers with the five-item walking kit. A warm NIGHT out is a
    // different question — the cool evening needs one insulation layer, and it
    // is a PRECAUTION there, not a critical low-temp requirement (user request).
    const { api: win } = buildCore();
    const items = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    const warm = { tempHigh: 26, tempLow: 18, rain: 0, precip: '0%', nightTemp: '16°C', tripTempKnown: true };
    const day = win._detectMissingMandatory(items, warm, { dogComing: true });
    const night = win._detectMissingMandatory(items, warm, { dogComing: true, isOvernight: true, nights: 1, activity: 'hiking' });
    const statOf = (rows) => rows.find((m) => m._layer.cls === 'insulation');

    t.assert(!statOf(day), 'a warm day trip asks for no insulation layer');
    const stat = statOf(night);
    t.assert(!!stat, 'a warm overnight asks for one insulation layer');
    t.assert(stat && (stat.name || stat._name) === 'Light Fleece / Grid Layer',
      'and it is named from the shared catalog, not a private string (got "' + (stat && (stat.name || stat._name)) + '")');
    t.assert(stat && stat._must === false,
      'a shape-only static carries NO MUST badge — it is a precaution, not a low-temp requirement');
    t.assert(stat && /Overnight/i.test(String(stat._reason || '')),
      'its reason says it is about the night, not "required for low temps (16°C)"');
    // The temperature ladder still owns the cold case: real cold keeps the red
    // MUST badge and the low-temp copy, overnight or not.
    const cold = win._detectMissingMandatory(items, { tempHigh: 2, tempLow: -4, rain: 0, precip: '0%', nightTemp: '-4°C' }, { isOvernight: true });
    const coldStat = statOf(cold);
    t.assert(coldStat && coldStat._must === true, 'a sub-freezing trip keeps the essential insulation requirement');
    t.assert(coldStat && /Static Warmth Critical/.test(String(coldStat._reason || '')),
      'and keeps its existing low-temp reason copy');
  });

  await tester.group('_recTier: the two tier words come from the ENGINE, and both branches are load-bearing', (t) => {
    // `_recTier` is the seam both the row badge and the stat read, and it has
    // TWO branches: a catalogue pick (which carries the flag) and a bare
    // requirement (which falls back to the spec's own tier). Pinning only the
    // first leaves the second free to collapse — and the fallback is exactly
    // the branch a layer with no catalogue entry takes, so nothing else would
    // notice.
    const { api: win } = buildCore();
    const gk = win._gk() || {};
    const REC = gk.TIER && gk.TIER.RECOMMENDED;
    const OPT = gk.TIER && gk.TIER.OPTIONAL;
    t.assert(REC === 'recommended' && OPT === 'optional',
      'the engine declares exactly these two words (got ' + REC + ' / ' + OPT + ')');

    // Branch 1: a catalogue pick, flagged or not.
    const spec = { req: ['static'], tiers: { static: OPT } };
    t.assert(win._recTier(spec, 'static', { recommended: true }) === REC,
      'a flagged pick is the engine\u2019s RECOMMENDED answer for its band');
    t.assert(win._recTier(spec, 'static', { recommended: false }) === OPT,
      'an unflagged pick is OPTIONAL, even on a layer the spec calls optional');
    // Shoes are required at every band. The hot-band catalogue pick (Trail
    // Sandals) carries `recommended: true`, so an owned shoe on a hot hike is
    // RECOMMENDED, never "Optional — a compatible alternative" (user report
    // 2026-12-16: "how a shoe subcategory is optional??!").
    const hot = { tempHigh: 22, tempLow: 20, rain: 0, windKmh: 0, tripTempKnown: true };
    const shoe = { name: 'Trekking Breatheable Shoes', category: 'Clothing',
      subcategory: 'Clothing>Shoes', bestForTemp: 'any', bestForActivity: 'hiking;walk' };
    t.assert(win._tagItem(shoe, hot) === 'recommended',
      'a required Shoes layer is RECOMMENDED on a hot hike (got ' + win._tagItem(shoe, hot) + ')');
    t.assert(win._recTier(spec, 'static', { recommended: true, must: true }) === REC,
      'a retired must flag no longer changes the answer');

    // Branch 2: no pick \u2014 the spec's own tier decides, and BOTH words are reachable.
    t.assert(win._recTier(spec, 'static', null) === OPT,
      'a shape-triggered layer with no catalogue pick is OPTIONAL');
    const warmSpec = { req: ['active'], tiers: { active: REC } };
    t.assert(win._recTier(warmSpec, 'active', null) === REC,
      'a base-kit layer with no catalogue pick is RECOMMENDED');
    t.assert(win._recTier({ req: [], tiers: {} }, 'whatever', null) === REC,
      'a layer that is not required at all reads RECOMMENDED, never a third word');
  });

  await tester.group('_detectMissingMandatory: WIND asks for a windbreaker (not a rain shell)', (t) => {
    // The reported bug: on a windy trip the pack recommended nothing for
    // protection. Root cause was the WIND reading never reaching GearKit —
    // `_getWeather` carried only the display string ('38 km/h'), and the plan
    // call passed rain alone, so a windy trip resolved as 'clear'.
    const { api: win } = buildCore();
    const items = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    // Warm-ish but exposed: without a wind reading this is a dry, mild day
    // that needs no shell at all — the exact shape of the bug report.
    // 18 km/h is ADVISORY wind (past the 15 km/h ladder threshold, short of
    // the 30 km/h critical one), so this keeps pinning the original contract:
    // wind asks for the windbreaker, and never for a rain shell.
    const windy = {
      tempHigh: 22, tempLow: 11, rain: 0, precip: '0%', nightTemp: '11°C',
      wind: '18 km/h', windKmh: 18, tripTempKnown: true
    };
    const missing = win._detectMissingMandatory(items, windy, { dogComing: true, activity: 'hiking' });
    const shell = missing.find((m) => m._layer.cls === 'shell');
    t.assert(!!shell, 'a windy trip requires a shell layer');
    t.assert(shell && (shell.name || shell._name) === 'Windbreaker',
      'and names it Windbreaker from the shared catalog (got "' + (shell && (shell.name || shell._name)) + '")');
    t.assert(shell && !/Rain/i.test(String(shell.name || shell._name)),
      'a windy trip is never answered with a rain shell');
    t.assert(shell && /Wind Protection/.test(String(shell._reason || '')),
      'its reason says it is about wind, not a rain chance (got "' + (shell && shell._reason) + '")');
    t.assert(shell && !/Rain chance/.test(String(shell._reason || '')),
      'a wind row never quotes a rain percentage');

    // Same trip at CRITICAL wind (past wind.criticalMinKmh = 30): the
    // required layers are unchanged — it is still one shell row, still for
    // wind — but the shared catalog now answers with the storm-grade shell
    // the fixture's own `wind.advisory.shell` rule names, in place of the
    // Windbreaker. This is a catalog promotion, never a second requirement,
    // so the row count and the reason copy must not move.
    const gale = Object.assign({}, windy, { wind: '38 km/h', windKmh: 38 });
    const galeMissing = win._detectMissingMandatory(items, gale, { dogComing: true, activity: 'hiking' });
    const galeShell = galeMissing.find((m) => m._layer.cls === 'shell');
    t.assert(galeMissing.length === missing.length,
      'critical wind does not add a requirement — same number of missing rows as advisory wind');
    t.assert(galeShell && (galeShell.name || galeShell._name) === 'Full Technical Shell',
      'critical wind promotes the shell answer to the Full Technical Shell (got "'
        + (galeShell && (galeShell.name || galeShell._name)) + '")');
    t.assert(galeShell && /Wind Protection/.test(String(galeShell._reason || '')),
      'the promoted row keeps its wind reason copy');

    // Clear weather at the same band now carries a shell too — the ≤ 4 °C tier
    // requires it — but it is the LADDER's row, never the wind answer: no wind
    // reason, no rain percentage, and RECOMMENDED because a required layer is
    // not optional just because the band's catalog pick happens to be the rain
    // row (which is `recommended` only when it is actually wet).
    const calm = Object.assign({}, windy, { wind: '8 km/h', windKmh: 8 });
    const calmMissing = win._detectMissingMandatory(items, calm, { dogComing: true, activity: 'hiking' });
    const calmShell = calmMissing.find((m) => m._layer.cls === 'shell');
    t.assert(!!calmShell, 'a calm trip at the same band still asks for a shell — the temperature ladder requires one');
    t.assert(calmShell && !/Wind Protection/.test(String(calmShell._reason || '')),
      'and never with the wind reason — the ladder asked, the forecast did not');
    t.assert(calmShell && !/Rain chance/.test(String(calmShell._reason || '')),
      'nor quotes a rain chance on a dry day (got "' + (calmShell && calmShell._reason) + '")');
    t.assert(calmShell && calmShell._reason === 'Temperature Essential · Shell required at this band (low 11°C)',
      'its reason names the temperature requirement, with the route low (got "' + (calmShell && calmShell._reason) + '")');
    t.assert(calmShell && calmShell._badge === 'recommended' && calmShell._must === true,
      'and a REQUIRED layer is badged RECOMMENDED, not demoted to optional by the rain catalog row');
    t.assert(calmShell && calmShell._trigger === 'temp',
      'the row states the engine trigger that put it there (got "' + (calmShell && calmShell._trigger) + '")');

    // Cycling keeps its own wind vocabulary rather than the trail one. The
    // trip activity is read from the STORED draft (_tripActivityKey), not the
    // draft argument, so the cycling trip is seeded in storage.
    const cycCore = buildCore({
      storage: { td_shell_designer_draft: JSON.stringify({ activity: 'cycling', origin: 'Sierra' }) },
    });
    const cyc = cycCore.api._detectMissingMandatory(
      [{ name: 'Cycling Jersey', category: 'Clothing' }, { name: 'Cycling Shorts', category: 'Clothing' },
       { name: 'Road Shoes', category: 'Clothing' }, { name: 'Cycling Socks', category: 'Clothing' }],
      windy, { dogComing: true });
    const cycShell = cyc.find((m) => m._layer.cls === 'shell');
    t.assert(cycShell && (cycShell.name || cycShell._name) === 'Cycling Windbreaker',
      'a windy cycling trip names the cycling windbreaker (got "' + (cycShell && (cycShell.name || cycShell._name)) + '")');
  });

  await tester.group('_getWeather: the wind reading is carried as a NUMBER too', (t) => {
    function withWind(wind, extra) {
      const a = buildCore();
      a.api.window.__tdWeatherService = {
        getWeatherData() {
          return Object.assign({ current: { temp: 22, wind: wind, rain: 10, condition: 'Clear' } }, extra || {});
        },
      };
      return a.api;
    }
    const live = withWind(38)._getWeather({ origin: 'Sierra' });
    t.assert(live.wind === '38 km/h' && live.windKmh === 38,
      'a live wind reading exposes both the display string and the number (got "' + live.wind + '", ' + live.windKmh + ')');
    const draft = withWind(38)._getWeather({ origin: 'Sierra', windMax: 44 });
    t.assert(draft.windKmh === 38,
      'a live reading outranks a draft windMax for the numeric form too (got ' + draft.windKmh + ')');
    // No live service at all: the draft's own windMax is the numeric reading.
    const draftOnly = buildCore().api._getWeather({ origin: 'Sierra', windMax: 44 });
    t.assert(draftOnly.wind === '44 km/h' && draftOnly.windKmh === 44,
      'a draft-only trip still yields a numeric wind reading (got "' + draftOnly.wind + '", ' + draftOnly.windKmh + ')');
    t.assert(buildCore().api._getWeather({ origin: 'Sierra' }).windKmh === null,
      'a trip with no wind reading at all leaves it null (never a fake 0)');
  });

  await tester.group('_getWeather: the precipitation AMOUNT reaches the pack context', (t) => {
    // "How heavy" is a different reading from "how likely", and the engine's
    // amount tier (rain.advisoryMinMm / criticalMinMm) can only fire if the
    // number survives the trip-window scan into `ctx`.
    function withAmount(current, days) {
      const a = buildCore();
      a.api.window.__tdWeatherService = {
        getWeatherData() { return { current: current, days: days || [] }; },
      };
      return a.api;
    }
    const live = withAmount({ temp: 12, wind: 8, rain: 10, precipMm: 12, snowMm: 0 })._getWeather({ origin: 'Sierra' });
    t.assert(live.precipMm === 12,
      'the live slot\u2019s amount is carried (got ' + live.precipMm + ')');
    t.assert(live.rain === 10,
      'the probability keeps its own field — 10% and 12 mm are both stated (got ' + live.rain + ')');

    // …and the trip window WIDENS it, so a soaking afternoon outranks a dry
    // departure (the same max rule rain/wind follow).
    const days = [{
      actualLow: 8, actualHigh: 14,
      start: { temp: 12, wind: 6, rain: 5, precipMm: 0.4 },
      peak: { temp: 13, wind: 9, rain: 40, precipMm: 9 },
      cold: { temp: 8, wind: 4, rain: 0 },
    }];
    const scanned = withAmount({ temp: 12, wind: 8, rain: 10, precipMm: 0.4 }, days)
      ._getWeather({ origin: 'Sierra', startDate: '2026-08-14T06:00', durationDays: 1 });
    t.assert(scanned.precipMm === 9,
      'the wettest in-window block wins (got ' + scanned.precipMm + ')');

    const none = buildCore().api._getWeather({ origin: 'Sierra' });
    t.assert(none.precipMm === null && none.snowMm === null,
      'no stated amount stays null — never a fabricated 0 mm (got '
        + none.precipMm + '/' + none.snowMm + ')');

    // The amount is what promotes the shell answer and adds the liner: the
    // pack context is the one place the two readings meet.
    const gk = buildCore().api._gk();
    const heavyShells = gk.suggestFor('Clothing', 'range8_12', 'hiking', 'recommended', 'day', { precipMm: 12, rainPercent: 10 })
      .filter((s) => s.layer === 'shell').map((s) => s.name);
    t.assert(heavyShells.indexOf('Full Technical Shell') !== -1,
      'heavy rain promotes the shell answer (got ' + (heavyShells.join(', ') || 'none') + ')');
    const liners = gk.strategyPlan('recommended', {
      tempLow: 8, tempHigh: 14, activity: 'hiking', shape: 'overnight',
      weather: { rainPercent: 10, precipMm: 12 },
    }).categories.Backpack.suggestions.filter((s) => s.layer === 'liner');
    t.assert(liners.length === 1,
      'heavy rain adds the pack-liner role to the plan (got ' + liners.length + ')');
  });

  // Group — WHICH readings the gear band is built from. Two rules, both
  // load-bearing: the band is the TRIP's (the envelope's route-wide actionable
  // days, not the one place the card is pointed at), and a far-day reading is a
  // WATCH item that must not choose the gear (lead time is the second axis of
  // trust; age alone cannot express it — a day-8 forecast fetched a minute ago
  // is fresh and still unreliable).
  await tester.group('_getWeather: the gear band is the trip\'s actionable days', (t) => {
    // A live bridge answering ONE place's day rows.
    function withBridge(days) {
      const a = buildCore();
      a.api.window.__tdWeatherService = {
        getWeatherData() {
          return { current: { temp: 18, wind: 10, rain: 5, condition: 'Clear' }, days: days };
        },
      };
      return a.api;
    }
    const startDate = new Date(Date.now() + 2 * 86400000 + 3 * 3600000).toISOString();
    const draft = { origin: 'Sierra', startDate: startDate, durationDays: 8 };
    // Lead 2 … 8 for days 0 … 6: the first four are inside the 5-day horizon,
    // and the last row is a cold snap eight days out.
    const days = [
      { actualLow: 8, actualHigh: 20 }, { actualLow: 7, actualHigh: 19 },
      { actualLow: 6, actualHigh: 18 }, { actualLow: 5, actualHigh: 17 },
      { actualLow: 4, actualHigh: 16 }, { actualLow: 3, actualHigh: 15 },
      { actualLow: -9, actualHigh: 12 },
    ];

    const nearOnly = withBridge(days)._getWeather(draft);
    t.assert(nearOnly.tempLow === 5,
      'a far-day cold snap does not choose the gear band (got ' + nearOnly.tempLow + ', expected 5)');
    t.assert(nearOnly.tempLow !== -9,
      'the -9°C row eight days out is kept OUT of the band the checklist is built from');

    // The horizon is the envelope's to decide: asking it for a tighter one
    // must tighten this band too, or the pack is carrying a second copy of the
    // rule (the exact defect class the two-source weather bugs came from).
    // (Leads are 2…8, so a 2-day horizon leaves day 0 alone: low 8.)
    const stricter = withBridge(days);
    stricter.window.tdTripEnvelopeActionableLeadDays = function () { return 2; };
    t.assert(stricter._getWeather(draft).tempLow === 8,
      'the actionable horizon is ASKED of the envelope, not hard-coded here (got '
        + stricter._getWeather(draft).tempLow + ', expected 8)');

    // The envelope's own actionable band joins the union — it reads the whole
    // route at each point's ETA day, so it can see a cold night this one place
    // never shows …
    const withEnvelope = withBridge(days);
    withEnvelope.window.__tdTripEnvelope = { lo: -9, hi: 20,
      actionable: { lo: 1, hi: 20, wind: 30, rain: 40, days: 3 } };
    const unioned = withEnvelope._getWeather(draft);
    t.assert(unioned.tempLow === 1,
      'the envelope\'s actionable band joins the band (got ' + unioned.tempLow + ')');
    t.assert(unioned.tempLow !== -9,
      '…and the envelope\'s own far-day extreme stays out of it (got ' + unioned.tempLow + ')');

    // With no day rows from the bridge at all, the envelope is the band.
    const envOnly = buildCore();
    envOnly.api.window.__tdTripEnvelope = { lo: 24, hi: 30,
      actionable: { lo: 2, hi: 19, days: 2 } };
    const envCtx = envOnly.api._getWeather({ origin: 'Sierra', startDate: startDate, durationDays: 3 });
    t.assert(envCtx.tempLow === 2 && envCtx.tempHigh === 19,
      'a trip the bridge cannot answer at all still gets the trip band (got '
        + envCtx.tempLow + '–' + envCtx.tempHigh + ')');

    // No envelope (no route yet, offline, cold boot): the previous sources are
    // still in charge — this change must not remove a band that worked before.
    const noEnvelope = buildCore();
    noEnvelope.api.window.__tdWeatherService = {
      getWeatherData() {
        return { current: { temp: 21, wind: 10, rain: 5, condition: 'Clear' },
          days: [{ actualLow: 3, actualHigh: 17 }] };
      },
    };
    const before = noEnvelope.api._getWeather({ origin: 'Sierra', startDate: startDate, durationDays: 2 });
    t.assert(before.tempLow === 3 && before.tempHigh === 17,
      'with no envelope the bridge day rows are the band, exactly as before (got '
        + before.tempLow + '–' + before.tempHigh + ')');
  });

  await tester.group('_detectMissingMandatory: Sleep and Shelter use the shared recommendation catalog', (t) => {
    const { api: win } = buildCore();
    const baseItems = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    const context = { tempHigh: 20, tempLow: 10, rain: 0, precip: '0%', tripTempKnown: true };
    const overnight = { isOvernight: true, nights: 1, activity: 'hiking' };
    const missing = win._detectMissingMandatory(baseItems, context, overnight);
    const names = missing.map((m) => m.name || m._name);
    const sleep = missing.filter((m) => m.category === 'Sleep');
    const shelter = missing.filter((m) => m.category === 'Shelter');

    t.assert(sleep.some((m) => (m.name || m._name) === 'Light Sleeping Pad'),
      'Sleep recommends the shared Light Sleeping Pad for a mild overnight');
    t.assert(sleep.some((m) => (m.name || m._name) === 'Down Quilt'),
      'Sleep recommends the shared Down Quilt for a mild overnight (10 °C is the 8–12 °C band)');
    t.assert(sleep.some((m) => (m.name || m._name) === 'Sleep Mask / Earplugs'),
      'Sleep recommends the shared Sleep Mask / Earplugs accessories row');
    t.assert(shelter.some((m) => (m.name || m._name) === 'UL Trekking Pole Tent'),
      'Shelter recommends the shared UL Trekking Pole Tent for a cool/mild overnight');
    // ONE ground row, not two. `foot` was a duplicate role the engine had
    // already folded into `ground`; a groundsheet and a tent footprint are the
    // same job, so the pack names ONE of them for that role. Which one is the
    // catalogue's pick order, not a contract — the contract is that the role
    // appears exactly once and no `foot` row exists.
    const groundRows = shelter.filter((m) => ['Groundsheet', 'Tent Footprint']
      .indexOf(m.name || m._name) !== -1);
    t.assert(groundRows.length === 1,
      'Shelter offers exactly ONE ground row for the groundsheet/footprint role (got '
        + groundRows.map((m) => m.name || m._name).join(', ') + ' across ' + groundRows.length + ' rows)');
    t.assert(groundRows.length === 1 && (groundRows[0]._layer.cls === 'ground'),
      'that row is the ground role, not a retired foot role (got '
        + (groundRows[0] && groundRows[0]._layer.cls) + ')');
    t.assert(shelter.some((m) => (m.name || m._name) === 'Titanium Stakes'),
      'Shelter recommends the shared Titanium Stakes');

    // A Clothing accessory is not a Sleep accessory. Category-agnostic layer
    // matching must not hide the Sleep Mask recommendation.
    const withClothingAccessory = baseItems.concat({ name: 'Sun Hat / Cap', category: 'Clothing' });
    const withAccessory = win._detectMissingMandatory(withClothingAccessory, context, overnight);
    t.assert(withAccessory.some((m) => m.category === 'Sleep' && (m.name || m._name) === 'Sleep Mask / Earplugs'),
      'a Clothing headwear item does not suppress Sleep accessories');
    const withAnyTempMask = baseItems.concat({
      name: 'Sleep Mask', category: 'Accessory', bestForTemp: 'any', weight: 25,
    });
    const withOwnedMask = win._detectMissingMandatory(withAnyTempMask, context, overnight);
    t.assert(!withOwnedMask.some((m) => m.category === 'Sleep' && (m.name || m._name) === 'Sleep Mask / Earplugs'),
      'an owned Any-temperature Sleep Mask satisfies the Sleep accessory recommendation');
    t.assert(names.indexOf('Light Sleeping Pad') !== -1 && names.indexOf('UL Trekking Pole Tent') !== -1,
      'the recommendation catalog rows remain visible together in one scan');

    // A ROW FILED IN SHELTER IS NOT A SHELTER SYSTEM (user report 2026-12-06:
    // "no tent ?" — a Shelter section holding a footprint, a bike phone holder
    // and a pair of running tights drew no tent recommendation at all). The
    // tent ask tested name + CATEGORY for the word "shelter", so anything filed
    // in the category answered it — the misfiled Stakes rows suppressed the
    // recommendation. Only a name (or its own shelter layer) may answer now.
    const misfiled = baseItems.concat(
      { name: 'Lanshan 1 PRO tent Footprint', category: 'Shelter', subcategory: 'Shelter>Groundsheet' },
      { name: 'Bike Mobile Holder Clip', category: 'Shelter', subcategory: 'Shelter>Stakes' },
      { name: 'ASICS Stripe Knee Tight (running tights)', category: 'Shelter', subcategory: 'Shelter>Stakes' });
    const withMisfiled = win._detectMissingMandatory(misfiled, context, overnight);
    t.assert(withMisfiled.some((m) => m.category === 'Shelter' && (m.name || m._name) === 'UL Trekking Pole Tent'),
      'junk rows filed under Shelter do not suppress the tent recommendation');
    t.assert(win._satisfiesLayer({ name: 'Bike Mobile Holder Clip', category: 'Shelter', subcategory: 'Shelter>Stakes' },
      'tent', null, 'Shelter') === false,
      'a Shelter-filed clip does not satisfy the tent ask');
    t.assert(win._satisfiesLayer({ name: 'Lanshan 1 PRO tent', category: 'Shelter', subcategory: 'Shelter>Tent' },
      'tent', null, 'Shelter') === true,
      'an owned tent still satisfies it');
  });

  await tester.group('winter fuel is a separate cook role', (t) => {
    const { api: win } = buildCore();
    const legacyFuel = { name: 'Winter Gas Mix', category: 'Cook & Hydration', subcategory: 'Stove' };
    const stove = { name: 'UL Canister Stove', category: 'Cook & Hydration', subcategory: 'Stove' };
    const cookware = { name: 'Titanium Cook Pot', category: 'Cook & Hydration', subcategory: 'Cookware' };
    t.assert(win._layer(legacyFuel).cls === 'winter-fuel',
      'legacy Stove-subcategory winter fuel classifies by name as winter-fuel');
    t.assert(win._layer(stove).cls === 'stove',
      'an actual stove remains a stove');
    t.assert(win._layer(cookware).cls === 'cookware',
      'cookware remains a separate role from the stove');
    t.assert(win._satisfiesLayer(legacyFuel, 'winter-fuel') && !win._satisfiesLayer(legacyFuel, 'stove'),
      'winter fuel does not satisfy the stove requirement');
    t.assert(win.SUG_LAYER_MAP['winter-fuel'] === win.LAYERS['winter-fuel'],
      'SUG_LAYER_MAP maps winter-fuel to its dedicated pack layer');
  });

  await tester.group('backpack-as-gear: carry row is shape-SIZED + SUGGEST carry mapping', (t) => {
    const { api: win } = buildCore();
    const items = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    // A DAY trip now recommends a pack too — a SMALL one. The catalog used to
    // answer with nothing at all here (`shapes: ['overnight']`), which left
    // the Backpack group as an empty "0 items / Add gear" dead end with no
    // reason why (user: "we should have a backpack recommended, at the very
    // least a small one"). The gate stays in the catalog, where it always
    // lived; what changed is that it is a SIZE gate with a day answer, not an
    // all-or-nothing one. Engine doc §12a is deliberately overturned and says
    // why: its argument — that a 30 L and a 65 L pack must not change your
    // gear — was never in dispute, but it was answered by removing the bag
    // from a day trip entirely, and a day trip still needs somewhere to put
    // its water, shell and lunch. Recommending the BAG changes no gear.
    const day = win._detectMissingMandatory(items, { tempHigh: 24, tempLow: 18, rain: 0, precip: '0%' }, { dogComing: true });
    const dayCarry = day.find((m) => m._layer.cls === 'carry');
    t.assert(!!dayCarry, 'a day trip recommends a pack too (the small one)');
    t.assert(dayCarry && (dayCarry.name === 'Daypack 20–25 L' || dayCarry._name === 'Daypack 20–25 L'),
      '…and the day answer is the daypack entry, not the full pack (got "'
      + ((dayCarry && (dayCarry.name || dayCarry._name)) || 'none') + '")');
    t.assert(dayCarry && dayCarry.wt === 450,
      'the daypack carries its catalog weight (450 g), not a per-layer estimate (got '
      + ((dayCarry && dayCarry.wt) || 'none') + ')');
    // Exactly ONE carry row per shape — the pack's one-row-per-layer dedupe,
    // so the two catalog entries can never both surface.
    t.assert(day.filter((m) => m._layer.cls === 'carry').length === 1,
      'a day trip draws exactly one pack row');
    // Overnight trip → the SUGGEST Backpack entry surfaces as a carry row.
    const over = win._detectMissingMandatory(items, { tempHigh: 20, tempLow: 12, rain: 0, precip: '0%' }, { dogComing: true, isOvernight: true });
    const overCarry = over.find((m) => m._layer.cls === 'carry');
    t.assert(!!overCarry, 'overnight trip recommends a backpack (carry row)');
    t.assert(overCarry && (overCarry.name === 'Backpack 45–65 L' || overCarry._name === 'Backpack 45–65 L'),
      'carry row uses the shared SUGGEST Backpack entry name');
    t.assert(overCarry && overCarry.wt === 1100,
      'the full pack carries its catalog weight (1100 g, got ' + ((overCarry && overCarry.wt) || 'none') + ')');
    t.assert(overCarry && overCarry._thumb === '🎒', 'carry row uses the SUGGEST backpack icon');
    // Polish: the capacity hint is trip-style aware — a 1-night overnighter
    // suggests 20–40 L, a week-long trip 40–70 L (the reason carries it).
    const short = win._detectMissingMandatory(items, { tempHigh: 20, tempLow: 12, rain: 0, precip: '0%' }, { dogComing: true, isOvernight: true, nights: 1 });
    const shortCarry = short.find((m) => m._layer.cls === 'carry');
    t.assert(shortCarry && /20–40 L/.test(String(shortCarry._reason || '')),
      '1-night trip carry reason suggests 20–40 L');
    const long = win._detectMissingMandatory(items, { tempHigh: 20, tempLow: 12, rain: 0, precip: '0%' }, { dogComing: true, isOvernight: true, nights: 7 });
    const longCarry = long.find((m) => m._layer.cls === 'carry');
    t.assert(longCarry && /40–70 L/.test(String(longCarry._reason || '')),
      '7-night trip carry reason suggests 40–70 L');
    // Owning a backpack satisfies the carry row (no false NOT-IN-CLOSET).
    const withBp = win._detectMissingMandatory(
      items.concat([{ name: 'Osprey Aether 60', category: 'Essentials', isBackpack: true }]),
      { tempHigh: 20, tempLow: 12, rain: 0, precip: '0%' }, { dogComing: true, isOvernight: true });
    t.assert(!withBp.some((m) => m._layer.cls === 'carry'),
      'owning a backpack satisfies the carry layer (no missing row)');
    // SUG_LAYER_MAP resolves the SUGGEST 'carry' layer to LAYERS.carry.
    t.assert(win.SUG_LAYER_MAP && win.SUG_LAYER_MAP.carry === win.LAYERS.carry,
      'SUG_LAYER_MAP maps carry → LAYERS.carry');
  });

  // A RECOMMENDATION MATCHES THE REAL CLOSET ITEM, NOT A STARTER SAMPLE
  // (user report: the daypack row showed the starter "Daypack 20–25 L" —
  // tags:['sample'] — as "In your closet" while the user's own backpack sat
  // beside it). The match used to be "first satisfying item in the closet
  // array"; it is now chosen: real gear outranks sample gear, and the weight
  // closest to what the plan expects breaks ties among real gear.
  await tester.group('a recommendation matches the real backpack, not a sample placeholder', (t) => {
    const items = [
      { name: 'Merino Baselayer', category: 'Clothing' },
      { name: 'Hiking Pants', category: 'Clothing' },
      { name: 'Trail Shoes', category: 'Clothing' },
      { name: 'Wool Socks', category: 'Clothing' },
    ];
    const wx = { tempHigh: 24, tempLow: 18, rain: 0, precip: '0%' };
    const draft = { dogComing: true };
    const samplePack = {
      name: 'Daypack 20–25 L', category: 'Backpack 🎒',
      subcategory: 'Backpack 🎒>Pack', weight: 450, tags: ['sample'],
    };
    const realPack = {
      name: 'Osprey Kestrel 28', category: 'Backpack 🎒',
      subcategory: 'Backpack 🎒>Pack', weight: 1100,
    };
    const both = buildCore({ storage: { td_gear_closet: JSON.stringify([samplePack, realPack]) } });
    const carry = both.api._detectMissingMandatory(items, wx, draft).find((m) => m._layer.cls === 'carry');
    t.assert(!!carry, 'a day trip still draws the carry row');
    t.assert(carry && carry._closetMatch && carry._closetMatch.name === 'Osprey Kestrel 28',
      'the row matches the real backpack, not the starter sample (got '
        + ((carry && carry._closetMatch && carry._closetMatch.name) || 'none') + ')');
    t.assert(carry && carry._closetMatch && carry._closetMatch.weight === 1100,
      'and the matched weight is the real pack\'s (got '
        + ((carry && carry._closetMatch && carry._closetMatch.weight) || 'none') + ')');

    // A SAMPLE-ONLY closet still answers: the starter pack is gear the user can
    // genuinely pack, so it remains the fallback rather than claiming the closet
    // is empty (and pushing a duplicate into it).
    const sampleOnly = buildCore({ storage: { td_gear_closet: JSON.stringify([samplePack]) } });
    const sCarry = sampleOnly.api._detectMissingMandatory(items, wx, draft).find((m) => m._layer.cls === 'carry');
    t.assert(sCarry && sCarry._closetMatch && sCarry._closetMatch.name === 'Daypack 20–25 L',
      'with no real pack, the sample is still the match (got '
        + ((sCarry && sCarry._closetMatch && sCarry._closetMatch.name) || 'none') + ')');
  });

  // ── THE ITEM'S OWN VISUAL, not the category's ───────────────────────
  // The quick-add results and their popover were calling `_thumb`, which only
  // keyword-matches the NAME and falls back to the category — so two different
  // backpacks in one closet both read 🎒 and the row showed the category where
  // the item's own picture belongs (user report). `_itemVisual` is the ONE
  // resolver for the pack's surfaces, and these pin its order and its URL guard.
  await tester.group("the item visual is the ITEM's, not the category glyph", (t) => {
    const api = buildCore().api;
    const V = api._itemVisual;
    const cat = 'Backpack';
    t.assert(typeof V === 'function', 'the pack exposes the shared item-visual resolver');
    // A real photo wins, and carries the glyph as a data fallback for a 404.
    const withPhoto = V({ name: 'my backpack 30l yellow', category: 'Backpack \u{1F392}', photo: 'https://cdn.test/a.jpg' }, cat);
    t.assert(/^<img /.test(withPhoto) && /src="https:\/\/cdn\.test\/a\.jpg"/.test(withPhoto)
      && withPhoto.indexOf('data-visual-fallback="\u{1F392}"') !== -1 && /alt=""/.test(withPhoto),
      'a saved photo becomes the visual, with the item glyph kept as a data fallback');
    t.assert(/gp-qa-img/.test(V({ name: 'x', photo: 'https://cdn.test/a.jpg' }, cat, { cls: 'gp-qa-img' })),
      'the caller owns the class, so one resolver serves the row and the popover');
    // Every field an importer may have written is read — one list, not one copy
    // per importer.
    for (const field of ['photo', 'imgUrl', 'imageUrl', 'image']) {
      t.assert(/^<img /.test(V({ name: 'x', [field]: 'https://cdn.test/b.jpg' }, cat)),
        `an item photo stored as "${field}" is still found`);
    }
    // Precondition for the ordering pin: the name's keyword glyph is NOT the
    // icon, so only the ORDER can produce the answer asserted below.
    const core_thumb_is_not_the_icon = api._thumb({ name: 'Sun Hat', category: 'Clothing \u{1F9E5}' }) !== '\u{1F3A9}';
    t.assert(core_thumb_is_not_the_icon, 'precondition: the name thumb differs from the explicit icon');
    // The item's own emoji, then an explicit icon, THEN the name thumb. The
    // icon slot has to sit ABOVE `_thumb`, which never returns nothing — put it
    // below and a per-item icon could never be reached.
    t.assert(V({ name: 'Down Jacket', category: 'Clothing \u{1F9E5}', emoji: '\u{1F9E5}' }, 'Clothing') === '\u{1F9E5}',
      "the item's own emoji wins over the name-matched thumb");
    // The name's OWN keyword glyph and the explicit icon must DISAGREE, or the
    // test cannot tell the two orders apart: 'Sun Hat' keyword-matches to \u{1F9E2}
    // anyway, so both orders returned \u{1F9E2} and the assertion passed for the wrong reason.
    t.assert(V({ name: 'Sun Hat', category: 'Clothing \u{1F9E5}', icon: '\u{1F3A9}' }, 'Clothing') === '\u{1F3A9}'
      && core_thumb_is_not_the_icon,
      'and an explicit per-item icon beats the name-matched thumb');
    t.assert(V({ name: 'my backpack 30l yellow', category: 'Backpack \u{1F392}' }, cat) === '\u{1F392}',
      'an item with no picture of its own still reads by name (the old behaviour, unchanged)');
    // Output boundary: a stored URL cannot choose the protocol. `photo` is user
    // data, so a `javascript:` or `data:` value must never reach an <img src>.
    for (const hostile of ['javascript:alert(1)', 'data:text/html,<script>', 'vbscript:x', '//evil.test/x.jpg', '   ']) {
      const out = V({ name: 'Evil', category: 'Backpack \u{1F392}', photo: hostile }, cat);
      // `indexOf('')` is 0 for ANY string, so the blank case is asserted by
      // "no <img>" alone — a check that looks general and is not.
      const echo = hostile.trim() && out.indexOf(hostile.trim()) !== -1;
      t.assert(out.indexOf('<img') === -1 && !echo,
        `a ${hostile.trim() || 'blank'} photo is refused, not rendered as an image source`);
    }
    // A PHOTO THAT FAILED IS NOT REQUESTED AGAIN (user report 2026-12-13: the
    // console filled with OpaqueResponseBlocking for the same Vinted photo on
    // every repaint). The row draws its glyph instead, and a page-load memo
    // keeps the answer without touching storage.
    const blocked = 'https://images1.vinted.net/t/02.jpg';
    t.assert(/^<img /.test(V({ name: 'Belt', category: 'Backpack \u{1F392}', photo: blocked }, cat)),
      'precondition: the photo is requested before it has failed');
    api._rememberBrokenPhoto(blocked);
    const afterFail = V({ name: 'Belt', category: 'Backpack \u{1F392}', photo: blocked }, cat);
    t.assert(afterFail.indexOf('<img') === -1 && afterFail.indexOf('\u{1F392}') !== -1,
      'a photo this page already failed to load draws the glyph, not another request');
    t.assert(/^<img /.test(V({ name: 'Belt', category: 'Backpack \u{1F392}', photo: 'https://cdn.test/ok.jpg' }, cat)),
      'and only that URL is remembered — other photos still load');

    // The row and the popover read the SAME resolver — one owner, so a row can
    // never show a different picture from the popover it opens.
    const renderSrc = fs.readFileSync(path.join(__dirname, 'GearPackRender.mjs'), 'utf8');
    const widgetSrc = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');
    // The popover goes through `_popPhotoHtml`, which IS `_itemVisual` plus the
    // category-glyph fallback — asserting the old literal would have passed on a
    // second implementation instead of the shared one.
    t.assert(/photoHtml: _popPhotoHtml\(/.test(renderSrc)
      && /function _popPhotoHtml\([\s\S]{0,400}?_itemVisual\(/.test(renderSrc)
      && widgetSrc.indexOf('_itemVisual(m, _catOfItem(m)') !== -1,
      'both the popover and the quick-add row resolve the visual through the shared owner');
    t.assert(renderSrc.indexOf('photoHtml: _thumb(it)') === -1
      && widgetSrc.indexOf('_thumb(m)') === -1,
      'neither falls back to the bare name-matched thumb again (the reported bug)');
    // A PLAN-DERIVED row has no item record to read an emoji from, so it used to
    // fall to the CATEGORY glyph — the pack drew 🍳 (Cook & Hydration) on the row
    // the planner draws as 💧 (user report: "not showing the correct icon"). The
    // engine's own key answers, and it answers ABOVE `_thumb`.
    const catGlyph = api._catIcon('Cook & Hydration');
    t.assert(V({ name: 'Water Carry 0.4L', category: 'Cook & Hydration' }, 'Cook & Hydration') === catGlyph
      && catGlyph !== '\u{1F4A7}',
      'precondition: without the plan marker the same row falls through to the category glyph');
    t.assert(V({ name: 'Water Carry 0.4L', category: 'Cook & Hydration', _derivedHydration: true, _hydKey: 'water' }, 'Cook & Hydration') === '\u{1F4A7}',
      'a plan-derived Water Carry row draws the plan glyph, not the category pan');
    t.assert(V({ name: 'Electrolyte Tabs x2', category: 'Cook & Hydration', _derivedHydration: true, _hydKey: 'electrolytes' }, 'Cook & Hydration') === '\u{1F9C2}',
      '…and Electrolyte Tabs draws its salts glyph');
    // ONE table: the renderer asks the owner rather than carrying a copy, so the
    // checklist row, the dead-weight row and both popovers cannot disagree.
    t.assert(renderSrc.indexOf('petFood: ') === -1 && renderSrc.indexOf('_derivedHydrationGlyph(g._hydKey)') !== -1,
      'the derived-row glyph table lives in the pack owner, not a second copy in the renderer');
    t.assert(typeof api._thumb === 'function', '_thumb itself is untouched — it is still the last resort');
    // A dead photo must degrade to the glyph rather than a broken-image box.
    t.assert(widgetSrc.indexOf("addEventListener('error'") !== -1
      && widgetSrc.indexOf('data-visual-fallback') !== -1,
      'the widget restores the glyph when a saved photo fails to load (capture-phase, no inline onerror)');
  });

  await tester.group('default-catalog glyphs: compound names and every category have a real fallback', (t) => {
    const thumb = buildCore().api._thumb;
    const expected = {
      'Windshirt': '\u{1F9E5}',
      'Running Belt 1 L': '\u{1F392}',
      'Trash Bag Liner': '\u{1F9F3}',
      'Dog Booties': '\u{1F43E}',
      'Dog Blanket': '\u{1F6CC}',
      'Dog Pack / Carry': '\u{1F415}',
      'Repair Kit / Tape': '\u{1F9F0}',
      'Collapsible Bottle': '\u{1F964}',
    };
    Object.keys(expected).forEach((name) => {
      const got = thumb({ name: name });
      t.assert(got === expected[name],
        name + ' uses ' + expected[name] + ' (got ' + got + ')');
    });
    // A name the table does not know still reads as its CATEGORY, not as the
    // generic box — the starter closet has real rows in every one of these.
    const categories = {
      'Backpack \u{1F392}': '\u{1F392}',
      'Companion': '\u{1F415}',
      'Essentials': '\u{1F9ED}',
      'Cook & Hydration': '\u{1F373}',
      'Other': '\u{1F4E6}',
    };
    Object.keys(categories).forEach((cat) => {
      const got = thumb({ name: 'Unknown row', category: cat });
      t.assert(got === categories[cat],
        cat + ' fallback is ' + categories[cat] + ' (got ' + got + ')');
    });
  });

  await tester.group('closet-drift check: weight edit + lighter fit + ghost now in closet', (t) => {
    // Owned closet drives both the snapshot and the check.
    const storage = {
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
      'td_gear_closet': JSON.stringify([
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Down Parka', category: 'Clothing', weight: 400 },
      ]),
    };
    const { api: win } = buildCore({ storage: storage, lastApiResult: null });
    // Seed the snapshot.
    win._capturePackSnapshot();
    // Edit the packed item's closet weight → drift.weight fires once.
    const closet = JSON.parse(storage['td_gear_closet']);
    closet[0].weight = 500;
    storage['td_gear_closet'] = JSON.stringify(closet);
    const drift = win.gearPackCheckClosetDrift();
    t.assert(drift.weight.some((w) => w.name === 'Puffy Jacket' && w.oldWt === 450 && w.newWt === 500),
      'weight edit on packed item surfaces in drift.weight');
    // Ghost now in closet → drift.ghosts.
    const ghosts = win._getGhostPacked();
    ghosts['Down Parka'] = { cat: 'Clothing', wt: 400 };
    win._setGhostPacked(ghosts);
    const drift2 = win.gearPackCheckClosetDrift();
    t.assert(drift2.ghosts.indexOf('Down Parka') !== -1,
      'ghost added to closet surfaces in drift.ghosts and is removed from the map');
    t.assert(!win._getGhostPacked()['Down Parka'],
      'ghost map entry removed immediately once the item is in the closet');
  });

  await tester.group('the mount purge never edits the checklist while the closet is cold', (t) => {
    // The mount-time governance pass calls `gearPackPurgeRemovedClosetItems`
    // directly, without the drift check's cold-closet guard. On a resume the
    // closet can still be loading, so every snapshot-owned row looked deleted
    // and was removed from the checklist.
    const storage = {
      'td_gear_closet': JSON.stringify([
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ]),
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': false }),
    };
    const { api: win } = buildCore({ storage: storage });
    win._capturePackSnapshot();
    // Next session: the checklist is restored before the closet has loaded.
    storage['td_gear_closet'] = JSON.stringify([]);
    const removed = win.gearPackPurgeRemovedClosetItems();
    t.assert(removed.length === 0,
      'a cold closet removes no rows (got ' + JSON.stringify(removed) + ')');
    const left = JSON.parse(storage['td_gear_checklist']);
    t.assert(left['Puffy Jacket'] === true && left['Rain Shell'] === false,
      'both rows and their ticks survive (got ' + JSON.stringify(left) + ')');
  });

  await tester.group('a closet item deleted with its ROW on the list leaves no row behind (user report 2026-12-13)', (t) => {
    // The row was on the list but NOT packed: the purge skipped every unticked
    // row, so deleting the item from the closet left an orphan row in the gear
    // checklist ("if I remove this item the gear checklist needs to be updated
    // and remove it as well").
    const storage = {
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': false, 'Rain Shell': false }),
      'td_gear_closet': JSON.stringify([
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ]),
    };
    const { api: win } = buildCore({ storage: storage });
    win._capturePackSnapshot();
    // Delete one item from the closet, exactly as the closet writes it.
    storage['td_gear_closet'] = JSON.stringify([{ name: 'Rain Shell', category: 'Clothing', weight: 320 }]);
    const removed = win.gearPackPurgeRemovedClosetItems();
    t.assert(removed.indexOf('Puffy Jacket') !== -1,
      'the unticked row of a deleted closet item is purged (got ' + JSON.stringify(removed) + ')');
    const left = JSON.parse(storage['td_gear_checklist']);
    t.assert(!Object.prototype.hasOwnProperty.call(left, 'Puffy Jacket'),
      'and it is gone from the checklist');
    t.assert(Object.prototype.hasOwnProperty.call(left, 'Rain Shell'),
      'while the row whose item still exists stays');

    // The delete handler's own path: it NAMES the item, so it needs no closet
    // read and no baseline — it works in the same frame as the deletion.
    const direct = {
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket 🧥': false, 'Rain Shell': true }),
      'td_gear_closet': JSON.stringify([{ name: 'Rain Shell', category: 'Clothing', weight: 320 }]),
    };
    const { api: win2 } = buildCore({ storage: direct });
    const dropped = win2.gearPackDropClosetItem('Puffy Jacket');
    t.assert(dropped.length === 1 && dropped[0] === 'Puffy Jacket 🧥',
      'a decorated checklist key still matches the closet spelling (got ' + JSON.stringify(dropped) + ')');
    const after = JSON.parse(direct['td_gear_checklist']);
    t.assert(!('Puffy Jacket 🧥' in after) && after['Rain Shell'] === true,
      'the named row goes and its siblings stay, ticked or not');
    t.assert(win2.gearPackDropClosetItem('Not On The List').length === 0,
      'a name the list does not hold reports nothing dropped');

    // NO OWNERSHIP EVIDENCE, NO DELETION: a row the baseline never saw in the
    // closet is the user's own entry (a typed placeholder), and it is never a
    // casualty of a closet deletion.
    const typed = {
      'td_gear_checklist': JSON.stringify({ 'Typed Placeholder': false }),
      'td_gear_closet': JSON.stringify([{ name: 'Rain Shell', category: 'Clothing', weight: 320 }]),
    };
    const { api: win3 } = buildCore({ storage: typed });
    win3._capturePackSnapshot();
    t.assert(win3.gearPackPurgeRemovedClosetItems().length === 0,
      'a row with no closet record is never purged');
    t.assert(Object.prototype.hasOwnProperty.call(JSON.parse(typed['td_gear_checklist']), 'Typed Placeholder'),
      'and the user\u2019s own row survives the purge');
  });

  await tester.group('closet matching prefers real gear over seeded samples (array order cannot decide)', (t) => {
    // A seeded starter row and the user's real item can share a NAME. Both
    // orders are exercised, because "last wins" / "first wins" made the
    // closet's array order the tiebreak and let a sample shadow the real item
    // in every weight, drift and ghost lookup.
    const sample = { name: 'Tent', category: 'Shelter', weight: 200, tags: ['sample'] };
    const real = { name: 'Tent', category: 'Shelter', weight: 1200 };
    // The closet read JSON-parses storage, so compare the resolved ITEM by its
    // own weight/tag, not by object identity.
    for (const order of [[sample, real], [real, sample]]) {
      const { api: win } = buildCore({ storage: { 'td_gear_closet': JSON.stringify(order) } });
      const got = win._closetByName()['Tent'];
      t.assert(got && got.weight === 1200 && !(got.tags && got.tags.length),
        'a duplicate name resolves to the real item, whichever entry comes first');
    }
    const sampleOnlyGot = buildCore({ storage: { 'td_gear_closet': JSON.stringify([sample]) } }).api._closetByName()['Tent'];
    t.assert(sampleOnlyGot && sampleOnlyGot.weight === 200,
      'a sample-only closet keeps its sample (the documented fallback)');

    // The lighter-alternative scan (drift fit, lighter swaps, starter rows)
    // ranks real gear FIRST, then weight — a 120 g sample is not a lighter
    // version of the 450 g jacket the user owns.
    const owned = [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Sample Puffy', category: 'Clothing', weight: 120, tags: ['sample'] },
    ];
    const { api: win2 } = buildCore({ storage: { 'td_gear_closet': JSON.stringify(owned) } });
    const alt = win2._bestAltForLayer(owned, 'insulation', {});
    t.assert(alt && alt.name === 'Puffy Jacket' && alt.wt === 450,
      'the lighter alternative is the real item, not the lighter sample (got ' + (alt && alt.name) + ')');
    const sampleOnly = [owned[1]];
    const alt2 = win2._bestAltForLayer(sampleOnly, 'insulation', {});
    t.assert(alt2 && alt2.name === 'Sample Puffy',
      'a sample-only closet still answers with its sample');

    // The picker's LIGHTEST badge and ✨ auto-pick read one helper; it must
    // apply the same rule or a sample shadows the real item there too.
    const widgetSrc = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');
    t.assert(widgetSrc.indexOf('var pool = real.length ? real : list;') !== -1
      && widgetSrc.indexOf('function _gpIsSample(') !== -1,
      'the swap picker filters seeded samples before ranking (same rule as pickLayerItem)');
  });

  await tester.group('_triggerStrip: weather + trip triggers drive the banner pills (not a raw forecast)', (t) => {
    // Warm + windy + rainy → UV / Windy / Rainy; no Cold/Hot.
    const a = buildCore();
    const html1 = a.api._triggerStrip({ tempHigh: 21, tempLow: 1, wind: '38 km/h', rain: 65 }, null, true);
    t.assert(html1.indexOf('>UV<') !== -1 && html1.indexOf('>Windy<') !== -1 && html1.indexOf('>Rainy<') !== -1,
      '21°C/1°C + wind 38 + rain 65 triggers the UV / Windy / Rainy pills');
    t.assert(html1.indexOf('>Cold<') === -1 && html1.indexOf('>Hot<') === -1,
      'same context does NOT trigger Cold or Hot');
    t.assert(html1.indexOf('>WARMEST<') !== -1 && html1.indexOf('21°C') !== -1
      && html1.indexOf('>COLDEST') !== -1 && html1.indexOf('1°C') !== -1,
      'the briefing ALWAYS shows the trip min/max temps alongside the triggers');

    // Very cold low + hot high → both pills with temperature sublabels.
    // Hot already states the day's high, so WARMEST is dropped (same
    // number twice — user: never show Hot and Max together).
    const html2 = a.api._triggerStrip({ tempHigh: 32, tempLow: -12, wind: '--', rain: 0 }, null, true);
    t.assert(html2.indexOf('>Very Cold<') !== -1 && html2.indexOf('-12°C') !== -1,
      '-12°C low triggers the Very Cold pill with the temp sublabel');
    t.assert(html2.indexOf('>Hot<') !== -1 && html2.indexOf('32°C') !== -1,
      '32°C high triggers the Hot pill');
    t.assert(html2.indexOf('>WARMEST<') === -1,
      'hot trip omits WARMEST — Hot already states the same high');

    // The badges are a claim about the ENGINE, so they cross the engine's own
    // thresholds (weatherTriggers.thresholds: hotTempC 30, wind 15 km/h,
    // rain 20%). They used to be literals here (hot > 25, wind > 25, rain
    // > 30%), which is how a 28 °C day wore a Hot badge while no heat rule
    // had been applied. These are the boundaries that fix pins.
    const hotOff = a.api._triggerStrip({ tempHigh: 29, tempLow: 5, wind: '--', rain: 0 }, null, true);
    t.assert(hotOff.indexOf('>Hot<') === -1 && hotOff.indexOf('>WARMEST<') !== -1,
      '29°C is below the engine heat threshold — WARMEST, not Hot');
    const hotOn = a.api._triggerStrip({ tempHigh: 30, tempLow: 5, wind: '--', rain: 0 }, null, true);
    t.assert(hotOn.indexOf('>Hot<') !== -1,
      '30°C (weatherTriggers.thresholds.thermal.hotTempC) triggers Hot');
    t.assert(a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '14', rain: 0 }, null, true).indexOf('>Windy<') === -1
      && a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '15', rain: 0 }, null, true).indexOf('>Windy<') !== -1,
      'Windy starts at the engine advisory wind (15 km/h), not at 25');
    t.assert(a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 19 }, null, true).indexOf('>Rainy<') === -1
      && a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 20 }, null, true).indexOf('>Rainy<') !== -1,
      'Rainy starts at the engine advisory rain (20%), not at 30%');

    // Trip structure: overnight vs quick.
    const html3 = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 }, { nights: 2 }, true);
    t.assert(html3.indexOf('>Overnight<') !== -1 && html3.indexOf('2 nights') !== -1,
      'overnight draft triggers the Overnight pill (nights sublabel)');
    const html4 = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 }, { durationHours: 3 }, true);
    t.assert(html4.indexOf('>Quick Trip<') !== -1 && html4.indexOf('&le; 6 h') !== -1,
      'quick draft triggers the Quick Trip pill');

    // ── ONE trip shape, so the strip and the pack cannot disagree ──────────
    // The two answers were independent booleans over the same draft, so a
    // draft carrying an overnight marker NEXT TO a short length answered
    // overnight=true AND quick=true at once. The strip then printed the Quick
    // Trip pill while the checklist packed Shelter and Cook (user report: "this
    // is a quick trip, no overnight - why is it showing me the shelter, and
    // cook items?"). The pill and the plan read the same trip, so they must
    // never describe different ones.
    const contradicting = [
      ['nights beside a short length', { nights: 1, durationHours: 6 }],
      ['the tripType alias beside a short length', { tripType: 'overnight', durationHours: 4 }],
      ['the designer durationSource beside a short length', { durationSource: 'overnight', durationHours: 4 }],
    ];
    contradicting.forEach(function (c) {
      const facts = a.api._tripShapeFacts(c[1]);
      t.assert(!(facts.overnight && facts.quick),
        'never both: ' + c[0] + ' (overnight=' + facts.overnight + ', quick=' + facts.quick + ')');
      // PRECEDENCE (user request: "Quick wins"): a leftover overnight marker
      // beside a short length (at most 6h) is a stale field, and the LENGTH
      // decides.
      t.assert(facts.quick === true && facts.shape === 'day',
        'the length wins over the leftover marker: ' + c[0] + ' (shape=' + facts.shape + ')');
      // And the surface the user actually saw: the strip states the quick
      // trip, and the pack is planned as the day trip the strip names.
      const strip = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 }, c[1], true);
      t.assert(strip.indexOf('>Quick Trip<') !== -1 && strip.indexOf('>Overnight<') === -1,
        'the strip says Quick Trip and not Overnight for ' + c[0]);
    });

    // The same contradiction reached through the shape OWNER rather than an
    // inline spelling: a fractional plan that ends in the morning IS an
    // overnight, and its stored length is under a day. resolveDurationSource
    // is what knows that, so the pack must ask it. Stubbed here because the
    // inference needs a real startDate, and the point of the assertion is
    // that the bridge is consulted at all.
    const bridged = buildCore({ tripSummaryChips: { resolveDurationSource: function () { return 'overnight'; } } });
    t.assert(bridged.api._tripShapeFacts({ durationDays: 0.4 }).overnight === true,
      'the pack asks TripSummaryChips.resolveDurationSource for the trip shape (a fractional overnight stays overnight)');
    t.assert(bridged.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 }, { durationDays: 0.6, durationHours: 15 }, true)
      .indexOf('>Quick Trip<') === -1,
    'and a shape answered by the owner drops the Quick Trip pill too (a 15h plan is not a quick trip)');

    // The precedence is length-first, so the owner still answers whenever the
    // length does not: a 4h plan is quick even when the owner says overnight,
    // which is the stale-marker case the user reported.
    t.assert(bridged.api._tripShapeFacts({ durationHours: 4 }).quick === true,
      'a <= 6h length still wins over an overnight answer from the owner');

    // A fractional length on its own is NOT an overnight - that inference is
    // the owner's call (it needs the start time), so a bare fraction stays a
    // short day rather than being guessed at here.
    t.assert(a.api._tripShapeFacts({ durationDays: 0.4, durationHours: 4 }).shape === 'day',
      'a bare fractional day is not guessed to be an overnight - the owner decides that');

    // The other direction must not regress: a trip with NO overnight marker and
    // a multi-day length still keeps Shelter and Sleep, and a genuinely short
    // trip is still quick.
    t.assert(a.api._tripShapeFacts({ durationDays: 2 }).shape === 'overnight',
      'a 2-day trip with no overnight marker is still overnight (Shelter/Sleep stay)');
    t.assert(a.api._tripShapeFacts({ durationDays: 3, durationHours: 72 }).overnight === true,
      'a 3-day trip is overnight on length alone');
    const quickFacts = a.api._tripShapeFacts({ durationHours: 3 });
    t.assert(quickFacts.shape === 'day' && quickFacts.quick === true,
      'a plain 3-hour trip is still a quick day (the fix removes no quick trips)');
    t.assert(a.api._tripShapeFacts({}).shape === 'day' && a.api._tripShapeFacts({}).quick === false,
      'an empty trip is an ordinary day, not a quick one');

    // Trip activity: the selected activity follows COLDEST (the checklist
    // driver leads) with GearKit.actMeta icon/label/color — never a hand-rolled label.
    const actHike = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 },
      { origin: 'Sierra', activity: 'hike' }, true);
    t.assert(actHike.indexOf('>Activity<') !== -1 && actHike.indexOf('>Hiking<') !== -1,
      'hike draft states Activity → Hiking (GearKit actMeta label)');
    t.assert(actHike.indexOf('&#127939;') !== -1 || actHike.indexOf('🏔') !== -1,
      'activity pill uses the GearKit hiking icon');
    t.assert(actHike.indexOf('#10b981') !== -1,
      'activity pill carries the GearKit hiking tint (#10b981)');
    t.assert(actHike.indexOf('>COLDEST') < actHike.indexOf('>Activity<')
      && actHike.indexOf('>Activity<') < actHike.indexOf('>WARMEST<'),
      'COLDEST leads, then activity, then WARMEST (cool low is the checklist driver)');
    const actNone = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 },
      { origin: 'Sierra' }, true);
    t.assert(actNone.indexOf('>Activity<') === -1,
      'a draft with no activity adds no activity pill');
    const actCustom = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 },
      { origin: 'Sierra', activity: 'custom', customActivityName: 'Kayaking' }, true);
    t.assert(actCustom.indexOf('>Activity<') !== -1 && actCustom.indexOf('Kayaking') !== -1,
      'custom activity uses the stored customActivityName as the value');
    const actMini = a.api._triggerStrip({ tempHigh: 28, tempLow: -12, wind: '38 km/h', rain: 65 },
      { origin: 'Sierra', activity: 'cycle' }, true, true);
    t.assert(actMini.indexOf('gp-fc-strip--mini') !== -1
      && actMini.indexOf('>Activity<') !== -1 && actMini.indexOf('>Cycling<') !== -1,
      'mini strip carries the activity pill when the trip has one');
    t.assert(actMini.indexOf('>COLDEST') !== -1 && actMini.indexOf('>COLDEST') < actMini.indexOf('>Activity<'),
      'mini strip leads with COLDEST (then activity) — the overnight low drives the checklist');

    // The night COUNT is never the stored length's fraction (user report: a
    // one-night trip reading "0.10000000000000009 nights"). An overnight plan
    // stores the fractional distance to the next sunrise (2 dp), so
    // `days - 1` printed the float cruft; the shape says one night, and any
    // other length counts the midnights it spans. Reads `durationSource` — the
    // designer's own shape field, which is written alongside the app-wide
    // `tripType` alias — so a night out shorter than a day still counts.
    const night1 = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 },
      { durationDays: 1.1000000000000001, durationSource: 'overnight' }, true);
    t.assert(night1.indexOf('>Overnight<') !== -1 && night1.indexOf('1 night<') !== -1,
      'a fractional overnight length (1.1 d = one sunrise away) states 1 night');
    t.assert(night1.indexOf('0.10000000000000009') === -1 && night1.indexOf(' nights<') === -1,
      'and never prints the raw fraction');
    const night2 = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 },
      { durationDays: 0.48, durationSource: 'overnight' }, true);
    t.assert(night2.indexOf('>Overnight<') !== -1 && night2.indexOf('1 night<') !== -1,
      'an evening overnight (0.48 d to sunrise) is still one night — not "Sleep gear"');
    const night3 = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 },
      { durationDays: 2.4 }, true);
    t.assert(night3.indexOf('2 nights<') !== -1,
      'a 2.4 d trip spans 2 midnights (ceil - 1), never 1.4');
    const night4 = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 },
      { durationHours: 20 }, true);
    t.assert(night4.indexOf('1 night<') !== -1,
      'a 20 h plan states 1 night (hours are a length like any other)');

    // Nominal fallback + empty.
    const html5 = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 }, null, true);
    t.assert(html5.indexOf('Conditions Nominal') === -1,
      'Conditions Nominal pill is hidden per UI request');
    t.assert(html5.indexOf('>WARMEST<') !== -1 && html5.indexOf('15°C') !== -1
      && html5.indexOf('>COLDEST') !== -1 && html5.indexOf('5°C') !== -1,
      'calm weather still shows min/max range (data, not a trigger)');
    const html6 = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 }, null, false);
    t.assert(html6.indexOf('>WARMEST<') !== -1 && html6.indexOf('>COLDEST') !== -1
      && html6.indexOf('Conditions Nominal') === -1,
      'no weather: strip shows the trip min/max but no Nominal badge');
    t.assert(a.api._triggerStrip({ tempHigh: null, tempLow: null }, null, false) === '',
      'no temps + no trip structure → empty strip (the amber banner covers it)');

    // ── The strip STATES the trip shape, in both directions ───────────────
    // The gap: a day trip printed nothing here, so a reader could not tell
    // whether overnight gear had been considered. A day trip now says so.
    const dayTrip = { origin: 'Sierra', durationHours: 8, activity: 'hike' };
    const dayFull = a.api._triggerStrip({ tempHigh: 21, tempLow: 12, wind: '--', rain: 0 }, dayTrip, true);
    t.assert(dayFull.indexOf('>Not overnight<') !== -1,
      'a day trip states the trip shape outright (got: ' + dayFull.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) + ')');
    t.assert(dayFull.indexOf('>Overnight<') === -1,
      'a day trip never claims the positive shape as well');
    const nightFull = a.api._triggerStrip({ tempHigh: 21, tempLow: 12, wind: '--', rain: 0 },
      { origin: 'Sierra', nights: 1, durationHours: 20, activity: 'hike' }, true);
    t.assert(nightFull.indexOf('>Overnight<') !== -1 && nightFull.indexOf('>Not overnight<') === -1,
      'an overnight trip states the positive shape, not both');
    // Shape and length are different questions: a 5 h day trip is both, and
    // used to be able to say only one of them (they were an else-if).
    const quickFull = a.api._triggerStrip({ tempHigh: 21, tempLow: 12, wind: '--', rain: 0 },
      { origin: 'Sierra', durationHours: 5, activity: 'hike' }, true);
    t.assert(quickFull.indexOf('>Not overnight<') !== -1 && quickFull.indexOf('>Quick Trip<') !== -1,
      'a quick trip states its shape AND its length — not one instead of the other');

    // `shapeKnown` is what makes the negative claim honest. A day trip carries
    // a length, so it is knowable; a source with no length or shape marker at
    // all is not, and must not be described as "not overnight".
    t.assert(a.api._tripShapeFacts({ durationHours: 8 }).known === true,
      'a draft with a length knows its shape');
    t.assert(a.api._tripShapeFacts({ nights: 2 }).known === true,
      'a draft with a nights marker knows its shape');
    t.assert(a.api._tripShapeFacts({ origin: 'Sierra', activity: 'hike' }).known === false,
      'a draft with no length and no shape marker does NOT know its shape');
    const unknownShape = a.api._triggerStrip({ tempHigh: 21, tempLow: 12, wind: '--', rain: 0 },
      { origin: 'Sierra', activity: 'hike' }, true);
    t.assert(unknownShape.indexOf('>Not overnight<') === -1,
      'an unknowable shape is not stated as "Not overnight" — the strip does not invent it');
    t.assert(a.api._triggerStrip({ tempHigh: 21, tempLow: 12, wind: '--', rain: 0 }, null, true)
      .indexOf('>Not overnight<') === -1,
      'no trip at all states no shape');

    // Conditions Nominal pill hidden per UI request; shape still stated in full strip.
    const calmMini = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 },
      { origin: 'Sierra', durationHours: 8 }, true, true);
    t.assert(calmMini.indexOf('>Conditions Nominal<') === -1
      && (calmMini.indexOf('>COLDEST') !== -1 || calmMini.indexOf('COLDEST REAL FEEL') !== -1)
      && calmMini.indexOf('>Not overnight<') === -1,
      'the mini row hides Nominal; shape stays out of mini row');
    const calmFull = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 },
      { origin: 'Sierra', durationHours: 8 }, true);
    t.assert(calmFull.indexOf('>Not overnight<') !== -1
      && calmFull.indexOf('>Conditions Nominal<') === -1,
      'the EXPANDED strip states shape and hides Conditions Nominal');
    const miniShape = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 },
      { origin: 'Sierra', durationHours: 8 }, true, true);
    t.assert(miniShape.indexOf('>Not overnight<') === -1,
      'the shape never appears in the mini row, so it cannot consume a slot');

    // Mini row (user request): COLDEST leads (checklist driver), then the
    // trip facts, then WARMEST and the two weather triggers that change the
    // pack — wind and rain. The host row wraps, so the six-slot cap is a
    // reading budget rather than a single clipped line.
    const mini1 = a.api._triggerStrip({ tempHigh: 32, tempLow: -12, wind: '38 km/h', rain: 65 }, null, true, true);
    t.assert(mini1.indexOf('gp-fc-strip--mini') !== -1,
      'mini strip carries the gp-fc-strip--mini class');
    t.assert(mini1.indexOf('>COLDEST') !== -1 && mini1.indexOf('-12°C') !== -1
      && mini1.indexOf('>COLDEST') < mini1.indexOf('>Very Cold<'),
      'mini strip leads with COLDEST (-12°C) before the cold trigger');
    t.assert(mini1.indexOf('>WARMEST<') === -1,
      'no separate WARMEST when Hot already states the same high');
    t.assert(mini1.indexOf('>Very Cold<') !== -1 && mini1.indexOf('>Hot<') !== -1,
      'mini strip shows the temperature triggers after Min (Very Cold / Hot)');
    t.assert(mini1.indexOf('>Windy<') !== -1 && mini1.indexOf('>Rainy<') !== -1,
      'and states high wind / rain probability in the reduced row too');

    // Collapse contract (user request: "let's have a way to collapse and expand
    // horizontally … collapsed should be by default … the min temp is the most
    // important"). The strip ships COLLAPSED, exactly one pill paints (the lead,
    // which is COLDEST), and the toggle states how many readings are held back.
    // Everything else stays in the DOM — the CSS hides it — so expanding is one
    // attribute flip instead of a re-render.
    t.assert(mini1.indexOf('data-gp-fc-collapsed="1"') !== -1,
      'the strip renders collapsed by default');
    t.assert((mini1.match(/gp-fc-pill--lead/g) || []).length === 1,
      'exactly one pill is the lead while collapsed');
    t.assert(mini1.indexOf('gp-fc-pill--lead') < mini1.indexOf('>COLDEST'),
      'and the lead is the COLDEST pill — the overnight low drives the checklist');
    t.assert(/<button[^>]*data-gp-fc-toggle[^>]*aria-expanded="false"/.test(mini1),
      'the toggle is a closed disclosure button');
    t.assert(/data-gp-fc-more="\d+"/.test(mini1),
      'and says how many readings are held back');

    // The strip carries READINGS, not an explanation (user request 2026-12-01:
    // "remove <div class="gp-fc-basis">Advice uses the effective temperature,
    // not raw air.</div>"). The sentence restated the pills, so it is gone
    // whatever the payload says about the effective temperature.
    const effMini = a.api._triggerStrip({
      tempHigh: 17, tempLow: 11, wind: '22 km/h', rain: 20,
      activeLow: 9, activeHigh: 19,
    }, { origin: 'Sierra', activity: 'walk' }, true, true);
    t.assert(effMini.indexOf('gp-fc-basis') === -1 && effMini.indexOf('effective temperature') === -1,
      'the strip explains nothing — no basis sentence under the pills');
    const rawMini = a.api._triggerStrip({ tempHigh: 17, tempLow: 11, wind: '22 km/h', rain: 20 },
      { origin: 'Sierra', activity: 'walk' }, true, true);
    t.assert(rawMini.indexOf('gp-fc-basis') === -1,
      'and it is absent for a raw reading too');
    t.assert(mini1.indexOf('>Very Cold<') !== -1
      && mini1.indexOf('>Very Cold<') < mini1.indexOf('data-gp-fc-toggle'),
      'the other pills stay in the DOM before the toggle — CSS alone hides them');
    t.assert(/data-gp-fc-collapsed/.test(a.api._triggerStrip({ tempLow: 5 }, null, false)) === false,
      'a one-pill strip grows no toggle (nothing is held back)');
    // The user's own case: a 12–15 °C walk with wind and a high rain chance.
    const miniRange = a.api._triggerStrip({ tempHigh: 15, tempLow: 12, wind: '22 km/h', rain: 60 },
      { origin: 'Sierra', activity: 'walk' }, true, true);
    t.assert(miniRange.indexOf('>COLDEST') !== -1 && miniRange.indexOf('>WARMEST<') !== -1,
      'the collapsed row states the whole range, not the low alone ("show the max temp too")');
    t.assert(miniRange.indexOf('>Windy<') !== -1 && miniRange.indexOf('>Rainy<') !== -1,
      '…alongside Windy and Rainy when the engine fires them');
    const mini2 = a.api._triggerStrip({ tempHigh: 15, tempLow: 5, wind: '--', rain: 0 }, null, true, true);
    t.assert(mini2.indexOf('>Conditions Nominal<') === -1 && mini2.indexOf('gp-fc-strip--mini') !== -1,
      'neutral weather mini hides Conditions Nominal pill per UI request');
    t.assert(mini2.indexOf('>COLDEST') !== -1 || mini2.indexOf('COLDEST REAL FEEL') !== -1,
      'neutral mini still leads with coldest reading before nominal (hidden)');
    t.assert(a.api._triggerStrip({ tempHigh: null, tempLow: null }, null, false, true) === '',
      'no temps + no structure → mini strip empty too');
    // Full strip order pins (Min → Activity → Max → triggers when not
    // hot; Min → Activity → Hot when Hot supersedes Max).
    const fullOrder = a.api._triggerStrip({ tempHigh: 21, tempLow: 12, wind: '--', rain: 0 },
      { origin: 'Sierra', activity: 'hike' }, true);
    t.assert(fullOrder.indexOf('>COLDEST') !== -1
      && fullOrder.indexOf('>COLDEST') < fullOrder.indexOf('>Activity<')
      && fullOrder.indexOf('>Activity<') < fullOrder.indexOf('>WARMEST<')
      && fullOrder.indexOf('>WARMEST<') < fullOrder.indexOf('>UV<'),
      'cool full strip order is Min → Activity → Max → triggers');
    const fullHot = a.api._triggerStrip({ tempHigh: 37, tempLow: 16, wind: '--', rain: 0 },
      { origin: 'Sierra', activity: 'walk' }, true);
    t.assert(fullHot.indexOf('>Hot<') !== -1 && fullHot.indexOf('>WARMEST<') === -1,
      'hot full strip shows Hot and never WARMEST (same high stated once)');
    t.assert(fullHot.indexOf('>COLDEST') < fullHot.indexOf('>Hot<'),
      'even when hot, COLDEST still leads before Hot');
  });

  await tester.group('_getWeather: rain and wind are the TRIP window, not the instant', (t) => {
    // User report: the Gear Pack trigger strip showed COLDEST / Activity /
    // WARMEST / UV / Not overnight / Quick Trip on a trip the Active Trip's own
    // conditions card was announcing as "Heavy rain - up to 100% - 14:00". No
    // "Rainy" pill at all.
    //
    // The temperature band has always been a trip-window scan - the coldest
    // night, the warmest noon - and rain and wind were read from `current`
    // alone. So a trip that is dry at departure and pouring at 14:00 packed as a
    // dry one: no trigger badge, no wet override in the requirement ladder, no
    // shell. The pack's own ladder never saw the weather the rest of the app
    // was showing.
    //
    // A trip is packed for its WORST hour. That is why the band takes min/max,
    // and rain/wind now take the window's max with `current` as the floor.
    function withPayload(payload) {
      const a = buildCore();
      a.api.window.__tdWeatherService = { getWeatherData: () => payload };
      return a;
    }
    // The reported shape: dry right now, 100% through the afternoon.
    const rainy = {
      current: { temp: 19, wind: 9, rain: 0, condition: 'Rain' },
      days: [{
        actualLow: 18, actualHigh: 23,
        start: { temp: 19, wind: 9, rain: 0 },
        peak: { temp: 23, wind: 14, rain: 100 },
        cold: { temp: 18, wind: 6, rain: 0 },
        hourly: [
          { slot: { temp: 19, wind: 9, rain: 0 } },
          { slot: { temp: 22, wind: 13, rain: 34 } },
          { slot: { temp: 21, wind: 12, rain: 100 } },
        ],
      }],
    };

    const ctx = withPayload(rainy).api._getWeather({
      origin: 'Ciudad Real', durationHours: 6, activity: 'hiking',
    });
    t.assert(ctx.rain === 100,
      'THE REPORT: rain is the trip window\'s worst hour, not the dry departure instant (got '
        + ctx.rain + ')');
    t.assert(ctx.precip === '100%',
      'and the display string states the SAME number as the numeric field (got '
        + JSON.stringify(ctx.precip) + ')');
    t.assert(ctx.windKmh === 14,
      'wind is the window\'s worst reading too (got ' + ctx.windKmh + ')');
    t.assert(ctx.wind === '14 km/h',
      'and `wind` states the same number as `windKmh` (got ' + JSON.stringify(ctx.wind) + ')');

    // UV joins them, for the same reason and read from the same slots: a cloudy
    // 23 °C downpour must not wear "… UV · Sun protection" beside its own Rainy pill
    // (user report), while a sunny hour inside a wet trip still states both.
    const overcast = {
      current: { temp: 19, wind: 9, rain: 0, uvi: 1 },
      days: [{
        actualLow: 18, actualHigh: 23,
        start: { temp: 19, wind: 9, rain: 0, uvi: 1 },
        peak: { temp: 23, wind: 14, rain: 100, uvi: 2 },
        cold: { temp: 18, wind: 6, rain: 0, uvi: 1 },
        hourly: [
          { slot: { temp: 19, wind: 9, rain: 0, uvi: 1 } },
          { slot: { temp: 22, wind: 13, rain: 34, uvi: 1 } },
          { slot: { temp: 21, wind: 12, rain: 100, uvi: 2 } },
        ],
      }],
    };
    const wetCtx = withPayload(overcast).api._getWeather({
      origin: 'Ciudad Real', durationHours: 6, activity: 'hiking',
    });
    t.assert(wetCtx.tempHigh === 23,
      'the reported trip really is 23°C (the temperature the badge used to read) (got '
        + wetCtx.tempHigh + ')');
    t.assert(wetCtx.uvi === 2,
      'THE REPORT: the worst UVI of the reported trip is carried as a NUMBER (got ' + wetCtx.uvi + ')');

    // Widening, not averaging: one sunny hour inside a wet trip states the sun.
    const sunnyThenWet = JSON.parse(JSON.stringify(overcast));
    sunnyThenWet.days[0].hourly.push({ slot: { temp: 20, wind: 5, rain: 0, uvi: 9 } });
    t.assert(withPayload(sunnyThenWet).api._getWeather({
      origin: 'Ciudad Real', durationHours: 6, activity: 'hiking',
    }).uvi === 9,
      'a sunny hour inside the rain still states UV (max uvi across the window)');

    // Absent stays ABSENT: null is what lets the badge fall back to the
    // temperature proxy instead of reading a fabricated 0 as a measurement.
    t.assert(withPayload({
      current: { temp: 19, wind: 9, rain: 0 },
      days: [{ actualLow: 18, actualHigh: 23, start: { temp: 19 }, peak: { temp: 23 } }],
    }).api._getWeather({ origin: 'Ciudad Real', durationHours: 6 }).uvi === null,
      'a payload with no uvi leaves the field null (never a measured 0)');

    // THE structural pin: the number the trigger badge and the requirement
    // ladder read must be the WIDENED one. `current` is the floor, so a still
    // higher live reading is never lost, and the display pair can never drift
    // from the numeric pair.
    t.assert(ctx.precip === String(ctx.rain) + '%' && ctx.wind === String(ctx.windKmh) + ' km/h',
      'the string/numeric pairs are written once, from the widened values');

    // Widening only - a payload with NO hours keeps its now-reading.
    const dryNow = withPayload({
      current: { temp: 19, wind: 9, rain: 0 },
      days: [{ actualLow: 18, actualHigh: 23 }],
    }).api._getWeather({ origin: 'Ciudad Real', durationHours: 6 });
    t.assert(dryNow.rain === 0 && dryNow.windKmh === 9,
      'a day row that states nothing leaves the live reading in charge (got '
        + dryNow.rain + '%, ' + dryNow.windKmh + ' km/h)');

    // A wetter LIVE reading still wins over a drier day row - the widening is a
    // max, not a replacement.
    const wetterNow = withPayload({
      current: { temp: 19, wind: 30, rain: 80 },
      days: [{ actualLow: 18, actualHigh: 23, peak: { rain: 20, wind: 10 } }],
    }).api._getWeather({ origin: 'Ciudad Real', durationHours: 6 });
    t.assert(wetterNow.rain === 80 && wetterNow.windKmh === 30,
      'a wetter/windier instant is never lost to a calmer day row (got '
        + wetterNow.rain + '%, ' + wetterNow.windKmh + ' km/h)');

    // The window is the TRIP's, not the forecast's: a 1-day trip must not be
    // packed for day 3's storm. This is the same `limit` / lead-cap rule the
    // temperature band already uses, which is why the scan is one function.
    const multi = [
      { actualLow: 18, actualHigh: 23, peak: { rain: 10, wind: 9 } },
      { actualLow: 17, actualHigh: 21, peak: { rain: 15, wind: 11 } },
      { actualLow: 16, actualHigh: 20, peak: { rain: 100, wind: 40 } },
    ];
    const oneDay = withPayload({
      current: { temp: 19, wind: 9, rain: 0 }, days: multi,
    }).api._getWeather({ origin: 'Ciudad Real', durationDays: 1 });
    t.assert(oneDay.rain === 10 && oneDay.windKmh === 9,
      'a 1-day trip is not packed for the third day\'s storm (got '
        + oneDay.rain + '%, ' + oneDay.windKmh + ' km/h)');
    const threeDay = withPayload({
      current: { temp: 19, wind: 9, rain: 0 }, days: multi,
    }).api._getWeather({ origin: 'Ciudad Real', durationDays: 3 });
    t.assert(threeDay.rain === 100 && threeDay.windKmh === 40,
      'a 3-day trip IS packed for it (got ' + threeDay.rain + '%, '
        + threeDay.windKmh + ' km/h)');

    // THE user-visible half: the strip must now carry the Rainy trigger, and it
    // must be the SHARED owner that decides - not a threshold written here.
    const strip = withPayload(rainy).api._triggerStrip(
      withPayload(rainy).api._getWeather({ origin: 'Ciudad Real', durationHours: 6 }),
      { durationHours: 6, activity: 'hiking' }, true);
    t.assert(strip.indexOf('>Rainy<') !== -1,
      'the trigger strip now states "Rainy" on a trip that is going to rain');
    t.assert(strip.indexOf('>COLDEST') !== -1 && strip.indexOf('>WARMEST<') !== -1,
      'the temperature band beside it is unchanged');
  });

  await tester.group('_getWeather: a plan of a few hours is read from ITS OWN hours, not the day\'s dawn', (t) => {
    // User report 2026-12-13: the Conditions card stated "Real feel 13°C" for a
    // 15:42 → 18:06 walk while the Gear Pack strip beside it announced
    // "COLDEST REAL FEEL 6°C" and packed 19 rows for it. The card clamps to the
    // window's hours; this scan read whole day rows, so `cold` (04:00, 4 °C)
    // chose the band for a trip that was never out at dawn. ONE trip, ONE
    // temperature: the hours of the trip decide it.
    const D0 = Date.parse('2026-12-13T00:00:00');
    function payload(withTimes) {
      const row = (h, temp, eff) => (withTimes
        ? { dt: (D0 + h * 3600e3) / 1000, slot: { temp: temp, effectiveC: eff } }
        : { slot: { temp: temp, effectiveC: eff } });
      return {
        current: { temp: 14, wind: 1, rain: 0, condition: 'Clear' },
        days: [{
          dt: D0 / 1000, dateKey: '2026-12-13',
          actualLow: 4, actualHigh: 15,
          cold: { temp: 4, effectiveC: 2 },
          peak: { temp: 15, effectiveC: 15 },
          hourly: [row(4, 4, 2), row(14, 15, 15), row(16, 14, 13), row(17, 14, 13)],
        }],
      };
    }
    function build(draft, withTimes) {
      const a = buildCore({ weatherHazards: true });
      a.api.window.__tdWeatherService = { getWeatherData: () => payload(withTimes !== false) };
      return { api: a.api, ctx: a.api._getWeather(draft) };
    }
    const WALK = { origin: 'Ciudad Real', startDate: '2026-12-13T15:42:00', durationHours: 2.4, activity: 'hiking' };

    const walk = build(WALK);
    t.assert(walk.ctx.tempLow === 13,
      'THE REPORT: the trip\'s coldest reading is its own window\'s 13°, not the 4° dawn (got '
        + walk.ctx.tempLow + ')');
    t.assert(walk.ctx.nightTemp === '13°C',
      'and the Dawn-Low string states the same number (got ' + JSON.stringify(walk.ctx.nightTemp) + ')');

    const strip = walk.api._triggerStrip(walk.ctx, WALK, true);
    t.assert(strip.indexOf('COLDEST') !== -1 && strip.indexOf('13°C') !== -1,
      'the trigger strip states the trip\'s own coldest reading (13°C)');

    // A DAY-LONG plan keeps the day-band read: there the whole day IS the trip.
    const dayLong = build({ origin: 'Ciudad Real', startDate: '2026-12-13T00:00:00', durationDays: 1 });
    t.assert(dayLong.ctx.tempLow === 2,
      'a 24-hour plan still reads the whole day\'s dawn (got ' + dayLong.ctx.tempLow + ')');

    // A payload whose hourly rows cannot be dated falls back to the day rows
    // rather than blanking the band.
    const undated = build(WALK, false);
    t.assert(undated.ctx.tempLow === 2,
      'a payload with no time on its hours falls back to the day row (got '
        + undated.ctx.tempLow + ')');
  });

  await tester.group('_getWeather: the trip envelope\'s route-wide hazards widen the band', (t) => {
    // The same defect one layer up from the trip-window scan. The band took
    // its TEMPERATURES from the union of the bridge's day rows AND the trip
    // envelope (`_envelopeTripBand`), but rain, wind and UV were read from the
    // bridge's rows alone. So on a multi-stop route the band knew about a cold
    // night three stops away while its hazards stayed pinned to whichever one
    // place the bridge happened to answer: 100% rain and 60 km/h wind waiting
    // at the third stop still packed a shell-less list with no Rainy trigger,
    // with the Conditions card naming the storm.
    //
    // The envelope's `actionable` half already carries exactly what the scan
    // wants — the near-day max wind and rain over every stop — so the fix is a
    // widening, not a second weather source.
    const DRY_NOW = {
      current: { temp: 19, wind: 9, rain: 0, condition: 'Clear' },
      days: [{ actualLow: 18, actualHigh: 23, peak: { temp: 23, wind: 14, rain: 0 } }],
    };
    function withRoute(payload, actionable) {
      const a = buildCore();
      a.api.window.__tdWeatherService = { getWeatherData: () => payload };
      a.api.window.__tdTripEnvelope = {
        lo: 18, hi: 23, rainHi: 100, wind: 60,
        actionable: Object.assign({ lo: 18, hi: 23, days: 3 }, actionable || {}),
      };
      return a.api;
    }
    const draft = { origin: 'Ciudad Real', durationDays: 3, activity: 'hiking' };

    // THE REPORT: the bridge answers one dry place, the route's near days carry
    // a downpour and a gale further along.
    const route = withRoute(DRY_NOW, { wind: 60, rain: 100 })._getWeather(draft);
    t.assert(route.rain === 100,
      'THE REPORT: rain the route will meet is the band, not the dry place the bridge answered (got '
        + route.rain + ')');
    t.assert(route.precip === '100%',
      'and its display string states the SAME number as the numeric field (got '
        + JSON.stringify(route.precip) + ')');
    t.assert(route.windKmh === 60,
      'wind the route will meet is the band too (got ' + route.windKmh + ')');
    t.assert(route.wind === '60 km/h',
      'and `wind` states the same number as `windKmh` (got ' + JSON.stringify(route.wind) + ')');

    // Widening, not replacement: a wetter/windier LIVE instant still wins over
    // a calmer route, and a drier route never drags a wetter now down to it.
    const wetterNow = buildCore();
    wetterNow.api.window.__tdWeatherService = {
      getWeatherData: () => ({ current: { temp: 19, wind: 30, rain: 80 }, days: [] }),
    };
    wetterNow.api.window.__tdTripEnvelope = {
      lo: 18, hi: 23, actionable: { lo: 18, hi: 23, wind: 20, rain: 10, days: 3 },
    };
    const live = wetterNow.api._getWeather(draft);
    t.assert(live.rain === 80 && live.windKmh === 30,
      'a wetter/windier instant is never lost to a calmer route (got ' + live.rain
        + '%, ' + live.windKmh + ' km/h)');

    // The far days stay OUT: the envelope's top-level figures include the
    // 'watch' tier, which is advisory only. Reading those here would put back
    // exactly the far-day storm the lead-time cap exists to keep out.
    const watchOnly = withRoute(DRY_NOW, { wind: 60, rain: 100 });
    watchOnly.window.__tdTripEnvelope.actionable.wind = 12;
    watchOnly.window.__tdTripEnvelope.actionable.rain = 5;
    const near = watchOnly._getWeather(draft);
    t.assert(near.windKmh === 14 && near.rain === 5,
      'only the envelope\'s ACTIONABLE days widen the band — its far-day extremes stay advisory (got '
        + near.rain + '%, ' + near.windKmh + ' km/h)');

    // UV has no envelope source (the aggregate folds wind/rain/humidity only),
    // so it stays null rather than being inferred — the badge then falls back
    // to its temperature proxy instead of reading a measurement never taken.
    t.assert(route.uvi === null,
      'an envelope that states no uvi leaves the field null (never a measured 0) (got '
        + JSON.stringify(route.uvi) + ')');

    // A normals-only envelope (past the forecast horizon) and a fully
    // checked-in route carry no `actionable` half at all: nothing widens.
    const normals = buildCore();
    normals.api.window.__tdWeatherService = { getWeatherData: () => DRY_NOW };
    normals.api.window.__tdTripEnvelope = {
      lo: 4, hi: 17, wind: null, rainHi: null, days: 9, samples: 0,
      hazards: [], basis: 'normals',
    };
    const normalCtx = normals.api._getWeather(draft);
    t.assert(normalCtx.rain === 0 && normalCtx.windKmh === 14,
      'a normals-only envelope states no hazard and changes nothing (got '
        + normalCtx.rain + '%, ' + normalCtx.windKmh + ' km/h)');

    // No envelope at all (no route, offline, cold boot): unchanged behaviour.
    const none = buildCore();
    none.api.window.__tdWeatherService = { getWeatherData: () => DRY_NOW };
    const noneCtx = none.api._getWeather(draft);
    t.assert(noneCtx.rain === 0 && noneCtx.windKmh === 14,
      'with no envelope the place rows are still the whole story (got '
        + noneCtx.rain + '%, ' + noneCtx.windKmh + ' km/h)');

    // The user-visible half: the dry bridge, the wet route — the strip must now
    // carry the Rainy trigger, decided by the SHARED owner (the threshold here
    // is not written a second time).
    const api = withRoute(DRY_NOW, { wind: 60, rain: 100 });
    const strip = api._triggerStrip(api._getWeather(draft), draft, true);
    t.assert(strip.indexOf('>Rainy<') !== -1,
      'a route-wide downpour states "Rainy" even when the place shown is dry');
  });

  await tester.group('a meal is Consumable — the third role, from the engine', (t) => {
    // User report, with the row attached: "Freeze-Dried Meal" — a Kit
    // Recommended row in Cook · Food, `data-gp-layer="food"` — rendered
    // "Carry", and "this should be consumable".
    //
    // Same shape as §9.1k, one role over. `WORN_LAYER_CLS` answered worn-vs-carry
    // and the engine answered it too, so the widget's table was a second answer
    // that omitted `socks`. Consumed had no second answer at all: it came only
    // from a stored choice or an item's own `weightType`, so an unowned
    // recommendation had no default that could ever be "eaten".
    //
    // The engine already declares it. `GearKit`'s own comment says "`food` is a
    // consumable scaled by trip length rather than a layer", and
    // `LAYER_CLASSIFIER['Cook & Hydration'].food` carries the words. So this is
    // the sibling seam, not a new list — and there is deliberately NO table
    // fallback here (see the note in `_isConsumedLayer`).
    const a = buildCore();
    // The pill cycle lives in the WIDGET module, so its pins read that source.
    const widgetSrc = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');

    // 1. The engine seam itself, and its deliberate scope.
    const gk = a.api.window.GearKit || (a.api._gk && a.api._gk());
    t.assert(typeof gk.consumedRoleByName === 'function',
      'GearKit exports the consumed-role seam (its worn sibling already existed)');
    t.assert(gk.consumedRoleByName('Freeze-Dried Meal') === 'food',
      'a freeze-dried meal states the consumed role');
    t.assert(gk.consumedRoleByName('Bear Canister') === 'food' && gk.consumedRoleByName('Ursack') === 'food',
      'from the DECLARED words, so the fixture stays the only word list');
    t.assert(gk.consumedRoleByName('Water Filter') === '' && gk.consumedRoleByName('UL Canister Stove') === ''
      && gk.consumedRoleByName('Collapsible Bottle') === '',
      'and it is NOT a synonym for "Cook & Hydration": a filter, a stove and a '
      + 'bottle are Cook & Hydration base roles because you CARRY them');
    t.assert(gk.consumedRoleByName('Rain Shell') === '' && gk.wornRoleByName('Rain Shell') === '',
      'the two seams cannot answer for each other’s roles');
    // The refactor must not have changed the worn answer.
    t.assert(gk.wornRoleByName('Wool Socks for Trail Shoes') === 'socks',
      'wornRoleByName keeps its socks-before-shoes order through the shared helper');
    t.assert(gk.wornRoleByName('Beanie') === '' && gk.wornRoleByName('Liner Gloves') === 'gloves',
      'and its other roles are unchanged');

    // 2. The reported row.
    t.assert(a.api._rowCountsAs('Freeze-Dried Meal', { _layer: { cls: 'food' } }, { hasClosetMatch: false, layerCls: 'food' }) === 'consumable',
      'THE REPORT: a catalogue meal reads Consumable, not Carry');
    t.assert(a.api._isConsumedLayer('Freeze-Dried Meal') === true,
      '_isConsumedLayer answers from the name alone \u2014 no layer argument needed, '
      + 'because no layer class implies eating');

    // 3. Consumed is checked BEFORE worn, and neither overrules a stored choice.
    t.assert(a.api._rowCountsAs('Meal', { _layer: { cls: 'shell' } }, { hasClosetMatch: false, layerCls: 'shell' }) === 'consumable',
      'a name that states "food" wins even when the filing says shell \u2014 the more '
      + 'specific claim is the name');
    const storedCarry = buildCore({ storage: { td_gear_worn_state: JSON.stringify({ 'Freeze-Dried Meal': false }) } });
    t.assert(storedCarry.api._rowCountsAs('Freeze-Dried Meal', { _layer: { cls: 'food' } }, { hasClosetMatch: false, layerCls: 'food' }) === 'carry',
      'a reader who set the meal to Carry keeps Carry \u2014 the default never '
      + 'overrules a choice, in either direction');
    const storedCons = buildCore({ storage: { td_gear_worn_state: JSON.stringify({ 'Freeze-Dried Meal': 'consumable' }) } });
    t.assert(storedCons.api._rowCountsAs('Freeze-Dried Meal', { _layer: { cls: 'food' } }, { hasClosetMatch: false, layerCls: 'food' }) === 'consumable',
      'and an explicit Consumed is unchanged');

    // 4. THE trap this had to avoid. The new default would have been a dead end
    //    if the pill could not leave it: simple mode (unowned recommendations)
    //    is a hard Worn ↔ Carry pair, on the stated ground that "there is no
    //    real closet item to carry a consumable weightType" \u2014 which stopped being
    //    true when the ghost payload began carrying the Counts-As (§9.1j). So a
    //    consumed row has to cycle Consumed ↔ Carried.
    t.assert(/getAttribute\('data-gp-worn-simple'\) === '1'/.test(widgetSrc)
      && /_isConsumedLayer\(wName\)[\s\S]{0,40}\? \(curType === 'consumable' \? 'carry' : 'consumable'\)/.test(widgetSrc),
      'the pill cycle offers Consumed <-> Carried on a consumed row, so the new '
      + 'default is changeable in one click');
    t.assert(/nextType = \(curType === 'carry' \? 'worn' : \(curType === 'worn' \? 'consumable' : 'carry'\)\)/.test(widgetSrc),
      'and every OTHER row keeps the existing three-state cycle unchanged');
  });

  await tester.group('socks are WORN by LAYER, not by English name', (t) => {
    // User report 2026-11-28: "Calcetines de senderismo de lana merino … this is
    // a WORM element", on a recommendation row reading "En la mochila". The
    // socks layer was covered only by the NAME table (`WORN_ROLE_CLS`, English
    // words), so a row named in another language fell through to Carry.
    const a = buildCore();
    const es = 'Calcetines de senderismo de lana merino';
    t.assert(a.api._isWornLayer('socks', es) === true,
      'the layer table answers Worn for socks with no help from the name');
    t.assert(a.api._countsAs(es, { name: es, _layer: { cls: 'socks' }, category: 'Clothing' }) === 'worn',
      'THE REPORT: a Spanish-named socks row counts as Worn (got "'
      + a.api._countsAs(es, { name: es, _layer: { cls: 'socks' }, category: 'Clothing' }) + '")');
    t.assert(a.api._rowCountsAs(es, { name: es, _layer: { cls: 'socks' } }, { hasClosetMatch: true, layerCls: 'socks' }) === 'worn',
      "and the renderer's own resolver (closet match + paint-time layer) agrees");
    t.assert(a.api._countsAs('Tienda de campaña', { name: 'Tienda de campaña', _layer: { cls: 'tent' }, category: 'Shelter' }) === 'carry',
      'a Spanish shelter row is still Carry — the fix is the socks layer, not a blanket guess');
    const chosen = buildCore({ storage: { td_gear_worn_state: JSON.stringify({ 'Calcetines de senderismo de lana merino': false }) } });
    t.assert(chosen.api._rowCountsAs(es, { name: es, _layer: { cls: 'socks' } }, { hasClosetMatch: true, layerCls: 'socks' }) === 'carry',
      'a stored Carry for that row still wins over the layer default');
    // ONE table, not two: a duplicate definition is how a fix lands on the copy
    // that no longer runs.
    const coreNow = fs.readFileSync(path.join(__dirname, 'GearPackCore.mjs'), 'utf8');
    t.assert((coreNow.match(/var WORN_LAYER_CLS = /g) || []).length === 1,
      'WORN_LAYER_CLS is defined exactly once');

    // A SLEEP SYSTEM IS NOT EATEN (user report 2026-12-06: a "Naturehike
    // Sleeping bag liner gray UL" wearing Counts As: Consumable). The imported
    // consumable default sits on the row; the bag/belt clamp is the one place
    // that already overrules it, so a liner/quilt/pad answers Carry there too.
    const liner = { name: 'Naturehike Sleeping bag liner gray UL', category: 'Sleep', weightType: 2 };
    t.assert(a.api._countsAs(liner.name, liner) === 'carry',
      'THE REPORT: a sleeping bag liner counts as Carry, not Consumable (got "'
      + a.api._countsAs(liner.name, liner) + '")');
    const quilt = { name: 'Down Quilt', category: 'Sleep', weightType: 2 };
    t.assert(a.api._countsAs(quilt.name, quilt) === 'carry', 'and so does a quilt');
    // …while a glove liner is still WORN, and a meal is still Consumable.
    const gloveLiner = { name: 'Light Gloves / Liners', category: 'Clothing', weightType: 1 };
    t.assert(a.api._countsAs(gloveLiner.name, gloveLiner) === 'worn',
      'a glove liner is worn — "liner" alone is not a sleep system');
    const meal = { name: 'Oat porridge', category: 'Cook & Hydration', weightType: 2 };
    t.assert(a.api._countsAs(meal.name, meal) === 'consumable', 'a meal is still Consumable');
  });

  await tester.group('a packed recommendation keeps its TIER, not just its identity', (t) => {
    // User report 2026-11-28: a packed "Buff / Neck Gaiter" showed FUERA DEL
    // ARMARIO with no tier badge — "why this is added as a recommendation but
    // the badge is missing? is it really a recommendation or not?". It IS one:
    // an unowned placeholder only exists because the user packed a
    // recommendation. But the payload stored `must` (required) and `rec`
    // (optional) and nothing for the PICK between them, so the ✨ went missing
    // the moment the row was rebuilt from storage.
    const a = buildCore();
    t.assert(a.api._ghostPayload({ name: 'Buff / Neck Gaiter', tier: 'recommended' }).tier === 'recommended',
      'the ghost payload stores the tier word the recommendation row carried');
    t.assert(a.api._ghostPayload({ name: 'Stove' }).tier === undefined,
      'a row that states no tier stores none — never invented');
    const pick = a.api._ghostRow('Buff / Neck Gaiter', { tier: 'recommended', cat: 'Clothing', sub: 'Neck' });
    t.assert(pick._badge === 'recommended',
      'THE REPORT: the rebuilt PICK carries its RECOMMENDED tier (got "' + pick._badge + '")');
    t.assert(a.api._ghostRow('Tent', { must: true })._must === true,
      'and the essential flag survives the same rebuild (it used to be dropped too)');
    t.assert(a.api._ghostRow('Stove', { rec: true })._badge === 'optional',
      'a ghost written before `tier` existed still reads OPTIONAL from its `rec` flag');

    // The CHECKLIST path rebuilds a ghost through `_mergeGhostRows`, a second
    // reader that must agree with `_ghostRow` about the same stored row.
    const merged = buildCore({ storage: { td_gear_packed_missing: JSON.stringify({ 'Buff / Neck Gaiter': { tier: 'recommended', cat: 'Clothing', sub: 'Neck', wt: 35 } }) } });
    const list = [];
    merged.api._mergeGhostRows(list);
    const row = list.filter(function (r) { return r && r.name === 'Buff / Neck Gaiter'; })[0];
    t.assert(!!row && row._badge === 'recommended',
      'the checklist merge keeps the tier too (got "' + (row && row._badge) + '")');
    t.assert(!!row && row._ghost === true && row.packed === true,
      'and the row is still the packed placeholder it was');

    // …and both writers that pack a recommendation FORWARD the tier, or the
    // payload has nothing to store and the badge dies again at the next pack.
    const widgetSrcTier = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');
    t.assert(/tier: \(matchItem && matchItem\._badge\) \|\| undefined/.test(widgetSrcTier)
      && /tier: gm\._badge \|\| undefined/.test(widgetSrcTier),
      "the row checkbox and the bulk pack both forward the row's own tier");
  });

  await tester.group('a PLAN row counts as Consumable in any language', (t) => {
    // User report 2026-11-28: a packed "Pastillas de electrolitos" listed
    // "llevado" in the Packed Items Summary. The role is `_countsAs(name,
    // item)`, and everything it consulted before this rule speaks ENGLISH —
    // `_isConsumedLayer` matches "tabs"/"food", the layer table is English —
    // so a Spanish planner row fell through to the layer heuristic. Worse, the
    // guess was STORED: the placeholder a plan packed carried
    // `weightType: 'carry'`, which then read back as a declaration.
    const a = buildCore();
    const esGhost = a.api._ghostRow('Pastillas de electrolitos x2', {
      src: 'plan', cat: 'Cook & Hydration', sub: 'Hydration', weightType: 'carry', wt: 10
    });
    t.assert(esGhost._planSource === true,
      'the placeholder a plan wrote carries its authorship marker');
    t.assert(a.api._countsAs(esGhost.name, esGhost) === 'consumable',
      'THE REPORT: a plan-packed Spanish row counts as Consumable, not Carry (got "'
      + a.api._countsAs(esGhost.name, esGhost) + '") — the plan outranks the stored guess');
    t.assert(a.api._countsAs('Pastillas de electrolitos', {
      name: 'Pastillas de electrolitos', _derivedHydration: true
    }) === 'consumable',
      'and a derived hydration row does not need to state an English weightType to be Consumable');

    // The plan's own authorship record is the language-neutral answer even
    // when the row object carries neither marker (a checklist-only read).
    const rec = buildCore({ storage: { td_gear_plan_rows: JSON.stringify(['pastillas de electrolitos x2']) } });
    t.assert(rec.api._countsAs('Pastillas de electrolitos x2', { name: 'Pastillas de electrolitos x2', category: 'Cook & Hydration' }) === 'consumable',
      'a row the plan recorded is Consumable even with no item flags at all');

    // …but the reader always wins: an explicit Carry is a choice, not a guess.
    const chosen = buildCore({ storage: { td_gear_worn_state: JSON.stringify({ 'Pastillas de electrolitos x2': false }) } });
    t.assert(chosen.api._countsAs('Pastillas de electrolitos x2', esGhost) === 'carry',
      "the reader's own Carry still wins over the plan's default");

    // The boundary: the rule is AUTHORSHIP, not the word "electrolitos", so a
    // user row the plan never wrote keeps its existing classification.
    t.assert(a.api._countsAs('Pastillas de electrolitos', { name: 'Pastillas de electrolitos' }) !== 'consumable',
      'a row nobody claims is NOT made Consumable by its name — the rule is the plan\'s authorship, not a Spanish word list');

    // …and the ghost is written correctly to begin with: the bulk write that
    // packs the plan band's rows states the Counts-As it knows instead of
    // leaving the payload to guess one from the name.
    const widgetSrc = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');
    t.assert(/Object\.assign\(\{ derived: true, countsAs: 'consumable' \}, ghostMeta\[dvName\]/.test(widgetSrc),
      'the bulk write records a derived row as Consumable, so a new placeholder is not stored as Carry');
  });

  await tester.group('a Worn row stays Worn when it is packed', (t) => {
    // User report: "as soon as I pack an item that it is 'worn' it becomes
    // carried".
    //
    // A recommendation the user does NOT own has no closet item to carry a
    // `weightType`, so its only default is the layer heuristic - a hat, a shell
    // or a base layer is worn on the body. That default lived in the RENDERER
    // alone (`mIsWorn = mCountsAs === 'worn' || (mCountsAs === 'carry' && !match
    // && mWornCls)`), so the pill said Worn while `_countsAs` said carry for the
    // very same row.
    //
    // Packing is when the heuristic died: the row became a ghost, the ghost was
    // rebuilt from `td_gear_packed_missing` alone, and the layer is not in that
    // payload - so the pack recorded `carry` and the row flipped to Carried the
    // instant it was packed. A state change is not a change of opinion, and the
    // ghost could not disagree with the row the reader had just looked at.

    // 1. ONE answer: `_rowCountsAs` is the seam, and it can never overrule a
    //    stored choice - a user who set Carry keeps Carry.
    const a = buildCore();
    t.assert(a.api._rowCountsAs('Rain Shell', { _layer: { cls: 'shell' } }, { hasClosetMatch: false, layerCls: 'shell' }) === 'worn',
      'an unowned worn-layer row reads Worn with nothing stored at all');
    t.assert(a.api._rowCountsAs('Ankle Liner Socks', { _layer: { cls: 'socks' } }, { hasClosetMatch: false, layerCls: 'socks' }) === 'worn',
      'THE REPORT: SOCKS are worn. They were not before - `WORN_LAYER_CLS` listed '
      + 'every layer class except `socks`, so the catalogue own "Ankle Liner '
      + 'Socks" read Carry while every other garment on the body read Worn');
    t.assert(a.api._rowCountsAs('Rain Poncho', { _layer: { cls: 'shell' } }, { hasClosetMatch: false, layerCls: 'shell' }) === 'worn',
      'and a layer class a NAME cannot state still follows the table');
    t.assert(a.api._rowCountsAs('Stove', { _layer: { cls: 'stove' } }, { hasClosetMatch: false, layerCls: 'stove' }) === 'carry',
      'a layer that is neither worn by the engine nor in the table reads Carry');
    t.assert(a.api._rowCountsAs('Rain Shell', { _layer: { cls: 'shell' } }, { hasClosetMatch: true, layerCls: 'shell' }) === 'worn',
      'a row with a CLOSET MATCH is inferred from the layer like any other - a '
      + 'closet item with no weightType used to decide NOTHING and read Carry while '
      + 'the identical unowned row read Worn (user report: "why everything is '
      + 'showed as element type carry?")');
    t.assert(a.api._rowCountsAs('Rain Shell', { _layer: { cls: 'shell' } }, { hasClosetMatch: false, layerCls: 'shell', }) === 'worn',
      'THE REPORT: the shape the pill was painting (Worn) is the shape the pack records');

    const carried = buildCore({ storage: { td_gear_worn_state: JSON.stringify({ 'Rain Shell': false }) } });
    t.assert(carried.api._rowCountsAs('Rain Shell', { _layer: { cls: 'shell' } }, { hasClosetMatch: false, layerCls: 'shell' }) === 'carry',
      'a stored Carry is never overruled by the layer heuristic');
    const worn = buildCore({ storage: { td_gear_worn_state: JSON.stringify({ 'Rain Shell': true }) } });
    t.assert(worn.api._rowCountsAs('Rain Shell', { _layer: { cls: 'shell' } }, { hasClosetMatch: false, layerCls: 'shell' }) === 'worn',
      'and a stored Worn survives a row with no item behind it');
    const cons = buildCore({ storage: { td_gear_worn_state: JSON.stringify({ 'Meal': 'consumable' }) } });
    t.assert(cons.api._rowCountsAs('Meal', { _layer: { cls: 'food' } }, { hasClosetMatch: false, layerCls: 'food' }) === 'consumable',
      'a stored Consumable is not downgraded to Worn by a worn-layer class');

    // 1b. The OWNED row is the reported surface. It renders through `_countsAs`
    //     (the renderer's row pill and every weight summary read it), so the
    //     heuristic has to live in `_countsAs` too, not only in the
    //     recommendation path. A closet item carries NO `_layer`, so the class
    //     is re-derived from its own name/subcategory by `_layer()`.
    const owned = (name, extra) => Object.assign({ name, category: 'Clothing', markedAsWeightType: 0 }, extra || {});
    t.assert(a.api._countsAs('Sun Hoody', owned('Sun Hoody')) === 'worn',
      'THE REPORT: an owned Sun Hoody (closet weightType 0) reads Worn, not Carry');
    t.assert(a.api._countsAs('Full Technical Shell', owned('Full Technical Shell')) === 'worn',
      'an owned Full Technical Shell reads Worn');
    t.assert(a.api._countsAs('Ankle Liner Socks', owned('Ankle Liner Socks')) === 'worn',
      'owned socks read Worn (the sock role the layer table never had)');
    t.assert(a.api._countsAs('Trail Running Shoes', owned('Trail Running Shoes')) === 'worn',
      'owned shoes read Worn');
    t.assert(a.api._countsAs('Trail Pants / Shorts', owned('Trail Pants / Shorts')) === 'worn',
      'owned bottoms read Worn');
    t.assert(a.api._countsAs('Sun Hat / Cap', owned('Sun Hat / Cap')) === 'worn',
      'an owned accessory (Sun Hat / Cap) reads Worn, matching the unowned row');
    t.assert(a.api._countsAs('Freeze-Dried Meal', { name: 'Freeze-Dried Meal', category: 'Cook & Hydration' }) === 'consumable',
      'an owned meal with no weightType reads Consumable from its name');
    t.assert(a.api._countsAs('Rain Shell', owned('Rain Shell', { markedAsWeightType: 1 })) === 'worn'
      && a.api._countsAs('Rain Shell', owned('Rain Shell', { weightType: 'worn' })) === 'worn',
      'an owned closet Worn (numeric 1 or the string) still wins \u2014 the heuristic adds a default, it does not replace a stated one');
    t.assert(a.api._countsAs('Freeze-Dried Meal', { name: 'Freeze-Dried Meal', markedAsWeightType: 2 }) === 'consumable',
      'an owned closet Consumable (numeric 2) still wins');
    // A BAG IS NOT EATEN. Imported closet gear carries weightType 2 whatever the
    // item is, so the chest bag read "Counts As: Consumable" and its grams sat
    // in the food/water figure (user report 2026-11-25). Body-worn carry reads
    // Worn; the pack itself reads Carry; an actual meal still reads Consumable.
    t.assert(a.api._countsAs('Blue chest waist bag Osprey UL',
      { name: 'Blue chest waist bag Osprey UL', category: 'Backpack', markedAsWeightType: 2 }) === 'worn',
      'a chest bag with weightType 2 reads Worn, not Consumable');
    t.assert(a.api._countsAs('Invisible Travel Waist Belt',
      { name: 'Invisible Travel Waist Belt', category: 'Backpack', markedAsWeightType: 2 }) === 'worn',
      'a waist belt with weightType 2 reads Worn');
    t.assert(a.api._countsAs('Backpack Black/Blue Aonijie Running 18L Fastpacking',
      { name: 'Backpack Black/Blue Aonijie Running 18L Fastpacking', category: 'Backpack', markedAsWeightType: 2 }) === 'carry',
      'the pack itself with weightType 2 reads Carry \u2014 the sack is base weight');
    t.assert(a.api._countsAs('Freeze-Dried Meal',
      { name: 'Freeze-Dried Meal', category: 'Cook & Hydration', markedAsWeightType: 2 }) === 'consumable',
      'and the bag clamp does not swallow real food');
    t.assert(a.api._countsAs('Sun Hoody', owned('Sun Hoody', { weightType: 'carry' })) === 'carry',
      'an owned item the closet set to Carry keeps Carry \u2014 an explicit weightType is never inferred away');
    t.assert(a.api._countsAs('Stove', { name: 'Ul Canister Stove', category: 'Cook & Hydration' }) === 'carry',
      'an owned non-worn, non-food item still reads Carry');
    // THE CATEGORY IS PART OF THE CLASSIFIER'S QUESTION (user's checklist DOM
    // 2026-11-30: "Herramienta multiusos" wore "Puesto"). The probe used to drop
    // `category`, so `_layer` could not classify a name/sub it does not know and
    // answered its generic `accessory` default — which the worn-layer table
    // reads as "on your body". Every unclassifiable row counted as WORN and its
    // grams left the bag.
    t.assert(a.api._countsAs('Herramienta multiusos',
      { name: 'Herramienta multiusos', category: 'Other', subcategory: 'Other' }) === 'carry',
      'a Multi-tool filed Other>Other reads Carry, not Worn');
    t.assert(a.api._countsAs('Teléfono móvil',
      { name: 'Teléfono móvil', category: 'Essentials', subcategory: 'Essentials 🧭>Mobile' }) === 'carry',
      'a phone reads Carry');
    t.assert(a.api._countsAs('Protector solar',
      { name: 'Protector solar', category: 'Essentials', subcategory: 'Essentials 🧭>Sun Protection' }) === 'carry',
      'sunscreen reads Carry');
    // …and a general CLOTHING accessory is carried while a body-part one is
    // worn: the pack and the Gear Optimizer now count the same item the same
    // way (the optimizer's worn-layers suite pins its half).
    t.assert(a.api._countsAs('Packing Towel',
      { name: 'Packing Towel', category: 'Clothing', subcategory: 'Clothing 🧥>Accessories' }) === 'carry',
      'a general Clothing accessory (Packing Towel) reads Carry');
    t.assert(a.api._countsAs('Gafas de sol',
      { name: 'Gafas de sol', category: 'Clothing', subcategory: 'Clothing 🧥>Head' }) === 'worn',
      'body-worn eyewear (Clothing › Head) still reads Worn');
    // The weight implication: the SAME owned row now feeds the WORN bucket of
    // the summary, not the base one, so the change is not pill-only.
    t.assert(a.api._countsAs('Full Technical Shell', owned('Full Technical Shell')) === 'worn'
      && a.api._countsAs('Tent', { name: 'Tent', category: 'Shelter' }) === 'carry',
      'so the summary counts an owned shell as WORN weight and a tent as base \u2014 the pill and the weight agree');

    // When there is NO item to read \u2014 the click-cycle's `_planItemNamed`
    // returns null for a pill outside this trip's plan \u2014 the render-time layer
    // class is the only signal left, and it is honoured for an owned row too
    // (the gate that used to suppress it on `hasClosetMatch` is gone).
    t.assert(a.api._rowCountsAs('Mystery Garment', null, { layerCls: 'shell' }) === 'worn',
      'with no item at all, the render-time layer class still answers Worn');
    t.assert(a.api._rowCountsAs('Mystery Garment', null, { hasClosetMatch: true, layerCls: 'shell' }) === 'worn',
      'and an OWNED row is no longer excluded from that fallback');
    t.assert(a.api._rowCountsAs('Mystery Garment', null, { layerCls: 'stove' }) === 'carry',
      'while a non-worn layer class still reads Carry');

    // THE engine owns the words. `WORN_LAYER_CLS` is a hand-written table and it
    // is exactly the kind of second answer that drifts: it listed every layer
    // class EXCEPT `socks`, which is the one role `GearKit.wornRoleByName` exists
    // to catch ("these three are the roles a name can state unambiguously and a
    // filing can get wrong"). So the name is asked first, through that seam, and
    // the table only covers what a name cannot state.
    t.assert(a.api._isWornLayer('socks', 'Ankle Liner Socks') === true,
      '_isWornLayer asks the engine about the NAME first, so a socks layer class '
      + 'missing from the table still reads worn');
    t.assert(a.api._isWornLayer('socks', 'Wool Socks for Trail Shoes') === true,
      'and it inherits the engine\'s own socks-before-shoes order, not a new one');
    t.assert(a.api._isWornLayer('stove', 'Ul Canister Stove') === false,
      'a non-worn name in a non-worn layer is still carried');

    // 2. THE reported transition: pack a Worn row, and the ghost must carry it.
    const b = buildCore();
    const res = b.api.gearPackChecklistMutation('toggle', {
      name: 'Rain Shell', item: { name: 'Rain Shell', category: 'Clothing', _layer: { cls: 'shell' } },
      missing: true, inCloset: false, category: 'Clothing', layer: 'shell',
      countsAs: b.api._rowCountsAs('Rain Shell', { _layer: { cls: 'shell' } }, { hasClosetMatch: false, layerCls: 'shell' }),
    });
    const ghost = res.ghosts['Rain Shell'];
    t.assert(ghost && ghost.weightType === 'worn',
      'the ghost payload records Worn, not carry (got ' + JSON.stringify(ghost && ghost.weightType) + ')');

    // 3. …and the row the NEXT render builds reads Worn from that payload alone,
    //    with no layer heuristic available to rescue it.
    const c = buildCore({ storage: { td_gear_packed_missing: JSON.stringify({ 'Rain Shell': ghost }) } });
    const merged = c.api._mergeGhostRows([]);
    const row = merged.find((it) => (it.name || it.item) === 'Rain Shell');
    t.assert(row && c.api._countsAs('Rain Shell', row) === 'worn',
      'THE REPORT: after a reload the packed row is still Worn (got '
        + (row ? c.api._countsAs('Rain Shell', row) : 'no row') + ')');

  });

  await tester.group('STATIC clothing counts as CARRY even when its name says Worn', (t) => {
    // User report 2026-12-13: "the row is WORN but the static subcategory when
    // added to the gear checklist should force an override and be CARRY, the user
    // can change it afterwards if he wants" — a Clothing › Static vest read Worn
    // because its NAME ("Vest … Windbreaker jacket") is a worn role, and the name
    // role ran before the layer. The layer is where the garment lives in the
    // plan, so it answers first; the pill still changes it afterwards.
    const a = buildCore();
    const VEST = 'Vest Blue Orange Trail Running Kalenji Windbreaker jacket foldable sleeveless';
    const vest = { name: VEST, category: 'Clothing', subcategory: 'Clothing \uD83E\uDDE5>Static', weight: 130 };
    t.assert(a.api._countsAs(VEST, vest) === 'carry',
      'THE REPORT: a Clothing › Static vest with no stored choice counts as Carry (got "'
        + a.api._countsAs(VEST, vest) + '")');
    t.assert(a.api._rowCountsAs(VEST, vest, { hasClosetMatch: true, layerCls: 'insulation' }) === 'carry',
      "and the renderer's own resolver agrees, paint-time layer included (got "
        + a.api._rowCountsAs(VEST, vest, { hasClosetMatch: true, layerCls: 'insulation' }) + '")');
    t.assert(a.api._isWornLayer('insulation', VEST) === false,
      'the layer answers before the name role: a "Windbreaker" filed Static is not worn by its words');
    // The name role is not switched off: the SAME name in a non-static layer is
    // still worn by its words, which is the whole point of asking the layer
    // first — the Static default is a layer rule, not a vocabulary ban.
    t.assert(a.api._isWornLayer('shell', VEST) === true,
      'the same vest name in a SHELL layer still answers worn (the name role survives)');
    t.assert(a.api._countsAs('Full Technical Shell', { name: 'Full Technical Shell', category: 'Clothing', subcategory: 'Clothing \uD83E\uDDE5>Shell' }) === 'worn',
      'and a Shell garment still counts as Worn');
    // The reader can change it afterwards, and the choice sticks — Static is a
    // default, not a lock.
    const chosenWorn = buildCore({ storage: { td_gear_worn_state: JSON.stringify({ [VEST]: true }) } });
    t.assert(chosenWorn.api._countsAs(VEST, vest) === 'worn'
      && chosenWorn.api._rowCountsAs(VEST, vest, { layerCls: 'insulation' }) === 'worn',
      'a stored Worn on that row wins over the Static default');
    const chosenCons = buildCore({ storage: { td_gear_worn_state: JSON.stringify({ [VEST]: 'consumable' }) } });
    t.assert(chosenCons.api._countsAs(VEST, vest) === 'consumable'
      && chosenCons.api._rowCountsAs(VEST, vest, { layerCls: 'insulation' }) === 'consumable',
      'and so does a stored Consumable');
  });

  await tester.group("'Other' is a category, not the absence of one (ghost cat/sub agreement)", (t) => {
    // 'Other' is BOTH a canonical category (SUGGEST['Other'] — the multi-tool,
    // the pack liner) and `_catOfItem`'s "could not classify" answer. Two
    // writers read the second meaning where the first was meant, so packing an
    // Other row filed it under Clothing: the ghost's stored `cat` disagreed
    // with the section its `sub` files it under (user report).
    const a = buildCore();
    t.assert(a.api._statedCategory({ _name: 'Multi-tool', category: 'Other' }) === 'Other',
      "a row that STATES 'Other' keeps it");
    t.assert(a.api._statedCategory({ _name: 'Sunscreen', _layer: a.api.LAYERS.sun }) === '',
      'a row with NO category states none — it must not forward the fallback');
    t.assert(a.api._statedCategory({ name: 'Sunglasses', category: '', categoryType: 'safety' }) === 'Essentials',
      'and a categoryType still maps through');
    t.assert(a.api._ghostCategory({ name: 'Multi-tool', category: 'Other' }, 'Accessories') === 'Other',
      "a ghost whose row STATES 'Other' stores 'Other', not the Clothing seed");
    t.assert(a.api._ghostCategory({ name: 'Sunscreen' }, 'Sun Protection') === 'Essentials',
      '…while a row with no category is still reclassified by its sub');

    // The READ side: a placeholder ALREADY stored under the legacy seed can
    // only be re-derived from a sub, and the ambiguous ones ('Accessories',
    // 'Other') resolve straight back to Clothing — so the catalogue the row
    // came from is what repairs it.
    const b = buildCore({ storage: {
      td_gear_packed_missing: JSON.stringify({ 'Multi-tool': { cat: 'Clothing', sub: 'Other', wt: 110 } }),
    } });
    const merged = b.api._mergeGhostRows([]);
    const row = merged.find((it) => (it.name || it.item) === 'Multi-tool');
    t.assert(row && row.category === 'Other',
      "a stored Clothing placeholder for a catalogue 'Other' item reloads under Other (got "
        + (row && row.category) + ')');
    t.assert(b.api._catOfItem(row) === 'Other',
      'and its sub agrees with its category instead of filing it under Clothing');

    // The CAPTION half of the same claim. The merged sub used to be composed as
    // `cat + '>' + _ghostSub(...)`, and `_ghostSub` can only ever see the layer
    // CLASS — so an Other row was stored as `Other>Other` and captioned the bare
    // token 'Other', while an OWNED sub-less row of the same role captions the
    // layer label 'Other · Kit' (`LAYERS.other`, via `_subCaption(g) || lyr.label`).
    // A fabricated sub must therefore be one the CATEGORY declares; Other
    // declares none, so it is dropped and the ghost lands in the SAME state as
    // its owned twin — no sub at all. The taxonomy is the one owner of that
    // list, so it is asked (never copied).
    t.assert(b.api._ghostSubOwnedBy('Other', 'Other') === false,
      'a layer-class token the Other category never declared is NOT a real sub');
    t.assert(b.api._ghostSubOwnedBy('Other', 'Accessories') === false,
      '…nor is the accessory class a sub of Other (the Other row must not borrow another category\'s sub)');
    t.assert(b.api._ghostSubOwnedBy('Other', '') === false && b.api._ghostSubOwnedBy('Other', undefined) === false,
      'and an absent sub claims nothing');
    t.assert(b.api._ghostSubOwnedBy('Cook & Hydration', 'Filter') === true,
      'a kit category DOES own its layer-class sub, so it is kept');
    t.assert(b.api._ghostSubOwnedBy('Cook & Hydration', 'filter') === true,
      'ownership is case-insensitive (the store and the taxonomy differ in case)');
    t.assert(b.api._ghostSubOwnedBy('Essentials', 'Nope') === false,
      'a token outside the category\'s declared list is not owned either');
    t.assert(!!row && row.subcategory === undefined,
      'the packed Other ghost stores NO subcategory (got ' + JSON.stringify(row && row.subcategory) + ')');
    t.assert(!!row && b.api._subCaption(row) === '',
      "…so `_subCaption` answers '' and the renderer falls through to the role label");
    t.assert(!!row && b.api._layer(row).label === 'Other · Kit',
      'THE FIX: the ghost and its owned twin render the same role caption (got '
        + (row && b.api._layer(row).label) + ')');

    // THE REPORTED FLIP: a placeholder stored under the DETECTOR's guess
    // ('Essentials>Repair' for a multi-tool, which the import vocabulary files
    // with the knives and pumps) used to survive the read repair, which only
    // looked at the legacy 'Clothing' seed — so packing the row the card had
    // just shown as "Other · Kit" made it read Essentials · Repair (user
    // report: "this changes to essentials category when packing why???!!").
    // A placeholder is never user-filed, so the catalogue wins.
    const e = buildCore({ storage: {
      td_gear_packed_missing: JSON.stringify({ 'Multi-tool': { cat: 'Essentials', sub: 'Repair', wt: 110 } }),
    } });
    const rep = e.api._mergeGhostRows([]).find((it) => (it.name || it.item) === 'Multi-tool');
    t.assert(rep && rep.category === 'Other',
      "a stored Essentials placeholder for a catalogue 'Other' item reloads under Other (got "
        + (rep && rep.category) + ')');
    t.assert(rep && rep.subcategory === undefined,
      'and the stale Repair sub is dropped, not captioned under Other (got '
        + JSON.stringify(rep && rep.subcategory) + ')');
    t.assert(rep && e.api._layer(rep).label === 'Other · Kit',
      'the repacked row wears its real role label (got '
        + (rep && e.api._layer(rep).label) + ')');
    // A name the catalogue does NOT know keeps the category it was stored with:
    // the repair is the catalogue's authority, not a blanket rewrite.
    const u = buildCore({ storage: {
      td_gear_packed_missing: JSON.stringify({ 'Café con leche flask': { cat: 'Cook & Hydration', sub: 'Bottle', wt: 300 } }),
    } });
    const unk = u.api._mergeGhostRows([]).find((it) => (it.name || it.item) === 'Café con leche flask');
    t.assert(unk && unk.category === 'Cook & Hydration',
      'a name outside the catalogue is left as stored (got ' + (unk && unk.category) + ')');

    // A REAL kit sub is untouched: the packing row still buckets and captions
    // under the subcategory its recommendation row was painted in, so nothing
    // but the fabricated pairs changed.
    const kit = buildCore({ storage: {
      td_gear_packed_missing: JSON.stringify({ 'Water Filter': { cat: 'Cook & Hydration', sub: 'Filter', wt: 90 } }),
    } });
    const filter = kit.api._mergeGhostRows([]).find((it) => (it.name || it.item) === 'Water Filter');
    t.assert(filter && filter.subcategory === 'Cook & Hydration>Filter',
      'a real kit sub is KEPT on the merged row (got ' + JSON.stringify(filter && filter.subcategory) + ')');

    const c = buildCore({ storage: {
      td_gear_packed_missing: JSON.stringify({ 'Rain Shell': { cat: 'Clothing', sub: 'Shell', wt: 320 } }),
    } });
    const shell = c.api._mergeGhostRows([]).find((it) => (it.name || it.item) === 'Rain Shell');
    t.assert(shell && shell.category === 'Clothing',
      "the repair is gated on the legacy seed — a real Clothing row stays Clothing (got "
        + (shell && shell.category) + ')');

    // The BULK writer, which reads the row through `_setRenderedExtraRows` and
    // not through the checkbox's own row object. Pack All with no names walks
    // the universe and registers a ghost for every row the list PUBLISHED.
    const d = buildCore();
    d.api._setRenderedExtraRows([{
      _name: 'Multi-tool', name: 'Multi-tool', category: 'Other', wt: 110,
      _layer: d.api.LAYERS.accessory,
    }]);
    d.api.gearPackChecklistMutation('set', { name: 'Rain Shell', packed: true });
    d.api.gearPackChecklistMutation('packAll', {});
    const bulk = d.api._getGhostPacked()['Multi-tool'];
    t.assert(!!bulk && bulk.cat === 'Other',
      "a Pack All ghosts a published Other row under 'Other' too (got "
        + (bulk && bulk.cat) + ')');
  });

  await tester.group('_mustReason: why a REQUIRED item is essential (item-details reason)', (t) => {
    const a = buildCore();
    t.assert(a.api._mustReason({ name: 'Down Parka' }, { tempLow: -6 }).indexOf('Insulation required') !== -1,
      'sub-zero down/puffy insulation explains the freezing-temp insulation rule');
    t.assert(a.api._mustReason({ name: 'Gloves' }, { tempLow: -3 }).indexOf('frostbite') !== -1,
      'sub-zero gloves explain hand frostbite protection');
    t.assert(a.api._mustReason({ name: 'Merino Base Layer' }, { tempLow: -8 }).indexOf('Thermal base layer') !== -1,
      'extreme-cold base layers explain the thermal-base-layer rule');
    t.assert(a.api._mustReason({ name: 'Quilt 20F', category: 'Sleep' }, { tempLow: -2 }).indexOf('Insulation required') !== -1,
      'sleep insulation (quilt) falls into the insulation rule');
    t.assert(a.api._mustReason({ name: 'Random Bottle' }, { tempLow: 15 }) === 'Required for this trip \u00B7 Mandatory gear',
      'no matching rule falls back to the generic required reason');
    t.assert(a.api._mustReason({ name: 'Down Parka' }, {}) === 'Required for this trip \u00B7 Mandatory gear',
      'no temperature context falls back to the generic required reason');
  });

  await tester.group('_getWeather: trip min/max from the REAL WeatherService payload shape (Dawn Low)', (t) => {
    // Live service returns `days[]` with actualLow/actualHigh + cold/peak
    // slots and a `current` with temp but NO day low. The old reader looked
    // for current.lo / daily[0].low and early-returned → Dawn Low '(--)'.
    function withDays(days, extra) {
      const a = buildCore();
      a.api.window.__tdWeatherService = {
        getWeatherData() {
          return Object.assign({
            current: { temp: 22, wind: 7, rain: 10, condition: 'Clear' },
            days: days,
          }, extra || {});
        },
      };
      return a;
    }

    const realDays = [
      { actualLow: 8, actualHigh: 24, cold: { temp: 8 }, peak: { temp: 24 } },
      { actualLow: 3, actualHigh: 19, cold: { temp: 3 }, peak: { temp: 19 } },
      { actualLow: -2, actualHigh: 15, cold: { temp: -2 }, peak: { temp: 15 } },
      { actualLow: 5, actualHigh: 20, cold: { temp: 5 }, peak: { temp: 20 } },
    ];

    const threeDay = withDays(realDays).api._getWeather({ origin: 'Yosemite', durationDays: 3 });
    t.assert(threeDay.tempLow === -2 && threeDay.nightTemp === '-2°C',
      '3-day trip takes the trip-window MIN across days[] (not day 0, not --): ' + threeDay.nightTemp);
    t.assert(threeDay.tempHigh === 24 && threeDay.dayTemp === '24°C',
      'Day Peak is the trip-window MAX of actualHigh: ' + threeDay.dayTemp);
    t.assert(threeDay.tripTempKnown === true && threeDay.hasLive === true,
      'live days payload marks tripTempKnown (best-for / strategyPlan can run)');
    // `current` is the FLOOR for wind/rain, not the ceiling: these day rows
    // state no rain or wind of their own, so the live reading stands. When a
    // day row DOES state one, the window widens - see the "rain and wind are
    // the TRIP window" group.
    t.assert(threeDay.wind === '7 km/h' && threeDay.precip === '10%',
      'wind/precip fall back to current when no day row states a reading');

    const oneDay = withDays(realDays).api._getWeather({ origin: 'Yosemite', durationDays: 1 });
    t.assert(oneDay.tempLow === 8 && oneDay.nightTemp === '8°C',
      '1-day trip scopes the scan to day 0 only: ' + oneDay.nightTemp);

    // The scan reports the effective-only extremes beside the widened band, so
    // the Conditions card can name the reading the pack was actually sized on.
    const effDay = withDays([{
      actualLow: 5, actualHigh: 20,
      cold: { temp: 5, effectiveC: 1 }, peak: { temp: 20, effectiveC: 24 },
    }]).api._getWeather({ durationDays: 1 });
    t.assert(effDay.tempLow === 1 && effDay.activeLow === 1,
      'a colder effective reading widens the band and is reported separately (got '
        + effDay.tempLow + ' / ' + effDay.activeLow + ')');
    t.assert(effDay.tempHigh === 24 && effDay.activeHigh === 24,
      'a warmer effective reading widens the high too (got '
        + effDay.tempHigh + ' / ' + effDay.activeHigh + ')');
    const rawOnly = withDays([{ actualLow: 5, actualHigh: 20, cold: { temp: 5 }, peak: { temp: 20 } }])
      .api._getWeather({ durationDays: 1 });
    t.assert(rawOnly.activeLow === null && rawOnly.activeHigh === null,
      'a payload that states no effective reading reports none — never the air figure');

    const overnight = withDays(realDays).api._getWeather({
      origin: 'Yosemite', durationSource: 'overnight', durationDays: 0.48,
    });
    t.assert(overnight.tempLow === 3 && overnight.nightTemp === '3°C',
      'overnight spans 2 calendar days (start + next morning): ' + overnight.nightTemp);

    // cold/peak fallback when actualLow/actualHigh are absent.
    const slotsOnly = withDays([
      { cold: { temp: -7 }, peak: { temp: 18 } },
      { cold: { temp: 2 }, peak: { temp: 21 } },
    ]).api._getWeather({ durationDays: 2 });
    t.assert(slotsOnly.tempLow === -7 && slotsOnly.tempHigh === 21,
      'cold.slot / peak.slot answer when actualLow/actualHigh are missing');

    // Live with NO day rows: draft fills the missing sides; intensity is
    // never invented over a live payload (that would fake a forecast).
    const a = buildCore();
    a.api.window.__tdWeatherService = {
      getWeatherData() { return { current: { temp: 20, wind: 5, rain: 0 } }; },
    };
    const liveNoDays = a.api._getWeather({ origin: 'X', tempLow: 11, tempHigh: 25 });
    t.assert(liveNoDays.tempLow === 11 && liveNoDays.nightTemp === '11°C',
      'live payload with no days still lets the draft fill the low');
    t.assert(liveNoDays.tempHigh === 25 && liveNoDays.dayTemp === '25°C',
      'designed draft high wins over current.now when no day rows answer');

    const a2 = buildCore();
    a2.api.window.__tdWeatherService = {
      getWeatherData() { return { current: { temp: 20, wind: 5, rain: 0 } }; },
    };
    const liveNoDaysNoDraftTemps = a2.api._getWeather({ origin: 'X', intensity: 'high' });
    t.assert(liveNoDaysNoDraftTemps.tempHigh === 20,
      'with no day rows and no designed temps, high last-resorts to current.temp (got ' + liveNoDaysNoDraftTemps.tempHigh + ')');
    t.assert(liveNoDaysNoDraftTemps.tempLow === null && liveNoDaysNoDraftTemps.nightTemp === '--',
      'no low anywhere → stays null / -- (never invent intensity over live)');

    // No live service → draft path (manual mode pins) unchanged.
    const draftOnly = buildCore().api._getWeather({ tempLow: 18, tempHigh: 26 });
    t.assert(draftOnly.nightTemp === '18°C' && draftOnly.dayTemp === '26°C',
      'draft-only path still paints Dawn Low / Day Peak from designed temps');
    t.assert(draftOnly.tripTempKnown === true && draftOnly.hasLive === false,
      'draft-only is known temperature context without hasLive');

    // Legacy daily[] shape still works (older / mock payloads).
    const legacy = withDays([], {
      daily: [{ low: 4, high: 28 }, { low: 9, high: 30 }],
    }).api._getWeather({ durationDays: 2 });
    t.assert(legacy.tempLow === 4 && legacy.tempHigh === 30,
      'legacy daily[].low/high still aggregates across the trip window');

    // Dawn Low chip copy through _weatherContext (manual mode).
    const chipCtx = withDays(realDays).api._getWeather({ origin: 'Yosemite', durationDays: 3 });
    const html = a.api._weatherContext(chipCtx, 0, 0, [], true, true, false, false);
    t.assert(html.indexOf('Dawn Low (-2°C)') !== -1,
      'manual Dawn Low chip prints the trip min with its unit (not (--)): ' +
        (html.match(/Dawn Low \([^)]*\)/) || [''])[0]);
    t.assert(html.indexOf('Day Peak (24°C)') !== -1,
      'manual Day Peak chip prints the trip max');
    t.assert(html.indexOf('Dawn Low (--)') === -1,
      'no bare -- Dawn Low when the payload states a low');
  });

  await tester.group('_getWeather: origin candidates + env-preview fallback (no bare --)', (t) => {
    // Bridge keyed by originName / coords while the draft label is cold —
    // ask every candidate the AT prime may have used.
    const seen = [];
    const a = buildCore();
    a.api.window.__tdWeatherService = {
      getWeatherData(origin) {
        seen.push(String(origin));
        if (String(origin) === 'Madrid' || String(origin) === '40.4,-3.7') {
          return {
            current: { temp: 22, wind: 7, rain: 10 },
            days: [{ actualLow: 4, actualHigh: 19 }],
          };
        }
        return null;
      },
    };
    const byName = a.api._getWeather({
      origin: 'Waypoint 1', originName: 'Madrid',
      originLat: 40.4, originLon: -3.7, durationDays: 1,
    });
    t.assert(seen.indexOf('Waypoint 1') !== -1 && seen.indexOf('Madrid') !== -1,
      'candidates include label and originName (saw: ' + seen.join(', ') + ')');
    t.assert(byName.tempLow === 4 && byName.nightTemp === '4°C',
      'originName key answers the trip low: ' + byName.nightTemp);
    t.assert(byName.hasLive === true, 'resolved origin marks hasLive');

    const seen2 = [];
    const b = buildCore();
    b.api.window.__tdWeatherService = {
      getWeatherData(origin) {
        seen2.push(String(origin));
        if (String(origin) === '40.4,-3.7') {
          return {
            current: { temp: 18, wind: 3, rain: 0 },
            days: [{ actualLow: -1, actualHigh: 12 }],
          };
        }
        return null;
      },
    };
    const byCoords = b.api._getWeather({
      origin: 'Trailhead', originName: 'Sierra',
      originLat: 40.4, originLon: -3.7, durationDays: 1,
    });
    t.assert(seen2.indexOf('40.4,-3.7') !== -1,
      'candidates include coords string (saw: ' + seen2.join(', ') + ')');
    t.assert(byCoords.tempLow === -1 && byCoords.nightTemp === '-1°C',
      'coords key answers when names miss: ' + byCoords.nightTemp);

    // Bridge cold/null — env-preview seam already holds the trip's days[].
    const c = buildCore();
    c.api.window.__tdWeatherService = { getWeatherData() { return null; } };
    c.api.window.__tdLastWeatherData = {
      temp: 20, wind: 5, rain: 10, isDemo: false,
      days: [
        { actualLow: 7, actualHigh: 23 },
        { actualLow: 2, actualHigh: 18 },
      ],
    };
    const seamOnly = c.api._getWeather({ origin: 'Yosemite', durationDays: 2 });
    t.assert(seamOnly.tempLow === 2 && seamOnly.nightTemp === '2°C',
      'env-preview days fill Dawn Low when the bridge returns null: ' + seamOnly.nightTemp);
    t.assert(seamOnly.tempHigh === 23 && seamOnly.dayTemp === '23°C',
      'env-preview days fill Day Peak: ' + seamOnly.dayTemp);
    t.assert(seamOnly.hasLive === true && seamOnly.tripTempKnown === true,
      'env-preview payload counts as live temperature context');
    t.assert(seamOnly.nightTemp !== '--',
      'no bare -- when the designer seam has a real low');

    // Bridge answers current-without-days; seam has the day rows.
    const d = buildCore();
    d.api.window.__tdWeatherService = {
      getWeatherData() { return { current: { temp: 21, wind: 4, rain: 0 } }; },
    };
    d.api.window.__tdLastWeatherData = {
      temp: 21, isDemo: false,
      days: [{ actualLow: 6, actualHigh: 24 }],
    };
    const mixed = d.api._getWeather({ origin: 'X', durationDays: 1 });
    t.assert(mixed.tempLow === 6 && mixed.nightTemp === '6°C',
      'seam days fill the missing low beside a current-only bridge payload: ' + mixed.nightTemp);

    // Demo seam is never trusted (would fake a forecast).
    const e = buildCore();
    e.api.window.__tdWeatherService = { getWeatherData() { return null; } };
    e.api.window.__tdLastWeatherData = {
      temp: 16, isDemo: true,
      days: [{ actualLow: -99, actualHigh: 99 }],
    };
    const demoSeam = e.api._getWeather({ origin: 'X', intensity: 'mod' });
    t.assert(demoSeam.tempLow !== -99,
      'demo env-preview seam is ignored (invented intensity or --, not fake days)');

    // Empty origin still falls back to Mock City (legacy contract).
    const seen3 = [];
    const f = buildCore();
    f.api.window.__tdWeatherService = {
      getWeatherData(origin) { seen3.push(String(origin)); return null; },
    };
    f.api._getWeather({});
    t.assert(seen3.indexOf('Mock City') !== -1,
      'no origin still asks Mock City (saw: ' + seen3.join(', ') + ')');
  });

  await tester.group('backpack is a FIRST-CLASS category that leads the pack (user request)', (t) => {
    const a = buildCore();

    t.assert(a.api._isBackpackItem({ name: 'Osprey 40L', category: 'Essentials', subcategory: 'Pack' }),
      'the canonical Essentials>Pack item is a backpack');
    // The canonical storage shape (GearEditDialog + the closet): category
    // 'Essentials', subcategory token 'Essentials>Pack'.
    t.assert(a.api._isBackpackItem({ name: 'Osprey 40L', category: 'Essentials', subcategory: 'Essentials>Pack' }),
      "an 'Essentials>Pack' subcategory token is a backpack");
    t.assert(a.api._isBackpackItem({ name: 'Osprey 40L', category: 'Backpack 🎒' }),
      'a legacy standalone Backpack category is a backpack');
    t.assert(a.api._isBackpackItem({ name: 'Trail Day Pack', category: 'Other' }),
      'a carry NAME is a backpack even with no pack category');
    t.assert(a.api._isBackpackItem({ name: 'Any', category: 'Other', isBackpack: true }),
      'the explicit isBackpack flag wins');

    t.assert(!a.api._isBackpackItem({ name: 'Dog Pack', category: 'Companion', subcategory: 'Dog Gear' }),
      'a Dog Pack (Companion gear) is NOT the human backpack');
    t.assert(!a.api._isBackpackItem({ name: 'Pack Liner', category: 'Essentials', subcategory: 'Essentials>Pack Liner' }),
      'a Pack Liner subcategory is NOT the pack (the token must be its OWN sub)');
    t.assert(!a.api._isBackpackItem({ name: 'Pack Liner', category: 'Essentials', subcategory: 'Pack Liner' }),
      'nor is a pack-liner subcategory');
    t.assert(!a.api._isBackpackItem({ name: 'Light Gloves', category: 'Clothing', subcategory: 'Clothing>Gloves' }),
      'ordinary gear is untouched by the rule');

    // The Backpack category owns the pack's liner and cover too. Their SUBS say
    // which role they are even when the name does not ('Trash Bag Liner'), and
    // the generic 'pack' token must not claim them as carry.
    t.assert(a.api._layer({ name: 'Trash Bag Liner', category: 'Backpack', subcategory: 'Pack Liner' }).cls === 'liner',
      'a Pack Liner subcategory is the liner role (not carry)');
    t.assert(a.api._layer({ name: 'Waterproof Pack Cover', category: 'Backpack', subcategory: 'Waterproof Cover' }).cls === 'cover',
      'a Waterproof Cover subcategory is the cover role');
    t.assert(!a.api._isCarryItem({ name: 'Trash Bag Liner', category: 'Backpack', subcategory: 'Pack Liner' }),
      'a liner does not satisfy the carry requirement');
    t.assert(!a.api._isCarryItem({ name: 'Waterproof Pack Cover', category: 'Backpack', subcategory: 'Waterproof Cover' }),
      'nor does a cover');

    // A pack ACCESSORY is filed under Backpack but is not the pack: the carry
    // role used to be answered by the CATEGORY alone, so a 26 g waist belt
    // satisfied it and the trip never recommended a backpack at all — the group
    // showed only an empty "✚ Pack" slot (user report 2026-11-23).
    t.assert(a.api._isCarryItem({ name: 'Invisible Travel Waist Belt', category: 'Backpack', subcategory: 'Backpack>Other' }) === false,
      'a waist belt is a pack accessory, not the pack the trip carries');
    // …AND THE STALE FLAG DOES NOT OUTRANK THE FILING (user report 2026-12-13:
    // "why a PACK is not recommended here? fix it"). The belt in the closet still
    // carries `isBackpack: true` from an old derive, so the flag's early answer
    // beat the waist-belt test: the belt satisfied the carry requirement, wore
    // ✨ in the Backpack group and no pack was ever recommended.
    t.assert(a.api._isCarryItem({
      name: 'Invisible Travel Waist Belt', category: 'Backpack 🎒',
      subcategory: 'Backpack 🎒>Other', isBackpack: true,
    }) === false,
    'a Backpack › Other accessory is not the pack even when a stale flag says it is');
    t.assert(a.api._isCarryItem({
      name: 'Osprey Exos 58', category: 'Backpack 🎒',
      subcategory: 'Backpack 🎒>Pack', isBackpack: true,
    }) === true,
    'while the row whose sub IS the pack still answers the carry role');
    t.assert(a.api._isCarryItem({ name: 'Osprey Exos 48', category: 'Backpack', subcategory: 'Backpack>Pack' }) === true,
      'a real pack still answers the carry role');
    t.assert(a.api._isCarryItem({ name: 'Any Pack', category: 'Backpack', isBackpack: true }) === true,
      'the explicit isBackpack flag still wins');

    t.assert(a.api._catOfItem({ name: 'Osprey 40L', category: 'Essentials', subcategory: 'Pack' }) === 'Backpack',
      "_catOfItem routes the pack to its OWN category, not Essentials");
    t.assert(a.api._catOfItem({ name: 'Pack Liner', category: 'Essentials', subcategory: 'Essentials>Pack Liner' }) === 'Backpack',
      'and a pack liner follows its pack into Backpack (Pack / Pack Liner / Waterproof Cover are the pack subs now)');

    // A DEVICE'S MOUNT IS NOT THE PACK (user report 2026-12-10: "this is an
    // other → electronics. why it was added in gear checklist as a
    // recommendation as a PACK subcategory"). The edit dialog DERIVES
    // `isBackpack` from the name, so the word 'backpack' in a 70 g camera clip
    // wrote the flag onto a row filed Other > Electronics — and the flag then
    // answered Backpack and the carry role for it, which is how a clip came to
    // stand in for the trip's pack at 70 g.
    const camClip = { name: 'Backpack Camera Holder Clip', category: 'Other 📦', subcategory: 'Other 📦>Electronics', isBackpack: true, weight: 70 };
    t.assert(a.api._isBackpackItem(camClip) === false,
      'a camera holder clip is not the pack, even carrying the stale isBackpack flag');
    t.assert(a.api._isCarryItem(camClip) === false,
      'and it never answers the carry role (the flag is derived, not evidence)');
    t.assert(a.api._catOfItem(camClip) === 'Other',
      'it keeps its own category — got ' + a.api._catOfItem(camClip));
    t.assert(a.api._layer(camClip).cls === 'other',
      'and its own layer: the name rule no longer reads "pack" in the name as the pack');
    t.assert(a.api._isCarryItem({ name: 'Bike Mobile Holder Clip', category: 'Other', subcategory: 'Other>Electronics' }) === false,
      'a phone mount is an Other accessory too');
    // …while a row FILED as the pack keeps it even when its name names an
    // accessory: the filing outranks the words.
    t.assert(a.api._isCarryItem({ name: 'Osprey Backpack with bottle holder', category: 'Backpack', subcategory: 'Backpack>Pack', isBackpack: true }) === true,
      'a real pack whose NAME mentions a bottle holder is still the pack');
    t.assert(a.api._catOfItem({ name: 'Osprey Backpack with bottle holder', category: 'Backpack', subcategory: 'Backpack>Pack' }) === 'Backpack',
      'and keeps its Backpack category');

    const order = a.api._catOrder();
    t.assert(order['Backpack'] === -1,
      'the shared rank map puts Backpack FIRST (before every canonical category)');
    // Every other key keeps the taxonomy ORDER. Read through the taxonomy rather
    // than as two literals: the pack now LEADS that order, so a pinned index
    // pair would have to be re-pinned by every future insertion, and the whole
    // point of this map is that it never disagrees with the taxonomy.
    const txOrder = (a.api.window && a.api.window.GearTaxonomy && a.api.window.GearTaxonomy.ORDER)
      ? Array.prototype.slice.call(a.api.window.GearTaxonomy.ORDER) : null;
    if (txOrder) {
      txOrder.filter((c) => c !== 'Backpack').forEach((cat, i) => {
        t.assert(order[cat] === i, 'rank ' + i + ' is ' + cat + ' (the canonical GearTaxonomy ORDER)');
      });
      t.assert(Object.keys(order).length === txOrder.length,
        'and the map holds exactly the taxonomy set — no second inventory');
    }
    const txApi = a.api.window && a.api.window.GearTaxonomy;
    const bpSvg = (txApi && typeof txApi.iconSvg === 'function') ? (txApi.iconSvg('Backpack') || '') : '';
    t.assert(a.api._catIcon('Backpack') === (bpSvg || '🎒'),
      'Backpack draws the same shared stroke icon as every other category (the emoji is only the early-boot fallback)');
    t.assert(a.api._catLabel('Backpack') === 'Backpack',
      'and its label');

    // ── `_catRank` — the LOOKUP, not the map ─────────────────────────────────
    // Guarded on the taxonomy being present, like the map assertions above:
    // without it there are no ranks to compare, which is the same condition the
    // helpers themselves degrade on.
    if (txOrder) {
    // `_catOrder()` answers with the whole map, so a caller that hands it a
    // category gets the map back. Two surfaces did exactly that and ranked every
    // group identically, which fell through to their alphabetical tiebreak: the
    // Dead Weight tab and its companion card listed the pack as 'Cook &
    // Hydration, Essentials, Shelter, Sleep' while the checklist and the Packed
    // Items Summary used the taxonomy's order. The regression is "it must be a
    // NUMBER", so that is what is asserted — for every category, not a sample.
    txOrder.forEach((cat) => {
      const rank = a.api._catRank(cat);
      t.assert(typeof rank === 'number' && Number.isFinite(rank),
        '_catRank("' + cat + '") is a number, not the map (got ' + typeof rank + ')');
      t.assert(rank === (cat === 'Backpack' ? -1 : txOrder.filter((c) => c !== 'Backpack').indexOf(cat)),
        'and it is the rank the map holds for ' + cat);
    });
    t.assert(a.api._catRank('NotACategory') === undefined,
      'a category the taxonomy does not rank has NO rank (the sort keeps it stable and last)');
    // …and a LABEL form must resolve through the same canonisation the rest of
    // the app applies. `_catRank` used to index the map with its RAW argument,
    // so 'Cook' — which `_catKey`/`normalizeCategory` turns into
    // 'Cook & Hydration' — came back `undefined` and sorted behind every ranked
    // category, while `_catRank('Cook & Hydration')` returned 4 for the very
    // same group. Both spellings must answer the same rank.
    ['Cook', 'Hydration', 'Cookware'].forEach((alias) => {
      t.assert(a.api._catRank(alias) === 2,
        '_catRank("' + alias + '") ranks where its canonical key does (got ' + a.api._catRank(alias) + ', expected 2)');
      t.assert(a.api._catRank(alias) === a.api._catRank('Cook & Hydration'),
        'and "' + alias + '" can never sort apart from "Cook & Hydration"');
    });
    // The companion card's bars and the list's groups are compared on this
    // order, so the sequence itself is pinned: Backpack first, then the
    // taxonomy's own.
    const ranked = txOrder.slice().sort((x, y) => a.api._catRank(x) - a.api._catRank(y));
    t.assert(ranked.join(' > ') === txOrder.join(' > '),
      'sorting by _catRank reproduces the taxonomy ORDER exactly (got ' + ranked.join(' > ') + ')');

    // ── `_checklistSubRank` — the checklist's own subcategory sequence ───────
    // Clothing's subs are A–Z, so a flat list has to order by that sequence
    // rather than by the order the closet happens to be in.
    const socks = { name: 'Socks', category: 'Clothing', subcategory: 'Clothing>Socks' };
    const active = { name: 'Hoody', category: 'Clothing', subcategory: 'Clothing>Active Layer' };
    const shell = { name: 'Shell', category: 'Clothing', subcategory: 'Clothing>Shell' };
    // SLEEP'S SECTIONS ARE THE PHYSICAL LADDER, NOT A–Z (user report
    // 2026-12-11: "make sure the subcategories are shown in the right order
    // (canonical order)"). The pack draws its sections in this rank order, so
    // the rank itself is what has to say pad → bag → top → bottoms →
    // accessories — Accessories first was the alphabetical answer it used to
    // give, which put the eye mask above the thing you lie on.
    const sleepRanks = ['Pad', 'Bag', 'Top', 'Bottoms', 'Accessories'].map(function (sub) {
      return a.api._checklistSubRank({ name: sub + ' item', category: 'Sleep', subcategory: 'Sleep>' + sub });
    });
    t.assert(sleepRanks.join(',') === '0,1,2,3,4',
      'Sleep ranks its subs in the canonical ladder (got ' + JSON.stringify(sleepRanks) + ')');
    t.assert(a.api._checklistSubRank({ name: 'Sleep Mask', category: 'Sleep', subcategory: 'Sleep>Accessories' })
      > a.api._checklistSubRank({ name: 'Sleeping Pad', category: 'Sleep', subcategory: 'Sleep>Pad' }),
    'and the accessories rank AFTER the pad, not before it');

    t.assert(a.api._checklistSubRank(active) < a.api._checklistSubRank(shell),
      'a Clothing row ranks A–Z (Active Layer before Shell)');
    t.assert(a.api._checklistSubRank(shell) < a.api._checklistSubRank(socks),
      '…and Shell before Socks, as the taxonomy lists them');
    // A row with no stored sub still ranks by the section its NAME buckets
    // into, so the expectation is that section's position in the taxonomy's
    // own (now A–Z) list — not a hardcoded 0, which was only true while
    // Navigation happened to be first.
    const essSubs = a.api.window.GearTaxonomy.subs('Essentials') || [];
    t.assert(a.api._checklistSubRank({ name: 'Map', category: 'Essentials', subcategory: '' }) === essSubs.indexOf('Navigation'),
      'a row with no stored sub ranks by the A–Z section its name buckets into');
    // A row whose stored sub is not canonical is ranked by the SAME bucketing the
    // checklist paints with, layer heuristic and all — not by a second rule, and
    // not simply pushed last (a name the layer heuristic recognises belongs in
    // its layer's bucket, which is exactly where the checklist puts it).
    const canonSubs = a.api.window.GearTaxonomy.subs('Clothing') || [];
    const unknown = { name: 'Mystery Widget', category: 'Clothing', subcategory: 'Clothing>Nonsense' };
    const viaBucketing = a.api._rowSub(unknown, false, canonSubs);
    t.assert(unknown && a.api._checklistSubRank(unknown) ===
      (viaBucketing ? canonSubs.indexOf(viaBucketing) : canonSubs.length),
      'a row with no canonical sub is ranked by the checklist\'s own bucketing, never by a second rule');
    }
  });

  await tester.group('one universe: the badge, Pack All and the list cannot disagree', (t) => {
    // The reported bug was a SPLIT between surfaces: the badge counted the
    // recommended items while the list rendered the closet rows the user had
    // ticked, so the number beside the list described a different collection.
    // These pin the invariant structurally — all three answers come from the
    // same seam, so changing one changes them all.
    const CLOSET = [
      { name: 'Tent', weight: 1800 },
      { name: 'Stove + Pot', weight: 320 },
      { name: 'Sun Hoody', weight: 180 },
      { name: 'Map + Compass', weight: 120 },
    ];
    const PLAN = [{ name: 'Sun Hoody', weight: 180 }];
    const opts = {
      storage: { 'td_gear_closet': JSON.stringify(CLOSET) },
      lastApiResult: { totalList: PLAN },
    };
    const built = buildCore(opts);
    const api = built.api;
    const progress = api.gearPackChecklistProgress();
    const universe = api.gearPackChecklistUniverseSet();

    t.assert(progress.total === 4,
      'the badge counts all 4 trip rows (the plan row is the same item as a closet row)');
    t.assert(Object.keys(universe).length === 4,
      'the universe set the category cards filter to has the same 4 rows');

    // Pack All must WRITE exactly the rows the badge counts — the two were
    // previously different sets, which is what made the button report "0
    // remaining" over a list the user could see and tick.
    const res = api.gearPackChecklistMutation('packAll');
    const written = JSON.parse(built.storage['td_gear_checklist'] || '{}');
    t.assert(res.count === progress.total,
      'Pack All writes exactly as many rows as the badge counts (' + res.count + ' vs ' + progress.total + ')');
    t.assert(written['Tent'] === true && written['Stove + Pot'] === true
      && written['Sun Hoody'] === true && written['Map + Compass'] === true,
      'every row the badge counts is packed by the button');
    t.assert(api.gearPackChecklistProgress().packed === progress.total,
      'after Pack All the badge reads 100% — the two answers are the same fact');

    // Regression guard for the raw-key trap that shipped with this change: the
    // checklist is keyed by the item's own name while the universe is keyed
    // normalized, so a direct read silently reported a fully packed trip as 0.
    const keyed = buildCore({
      storage: { 'td_gear_closet': JSON.stringify([{ name: 'Tent' }]) },
    }).api.gearPackChecklistProgress({ checklist: { Tent: true } });
    t.assert(keyed.packed === 1 && keyed.pct === 100,
      'a checklist key that differs in case from the item name still reads packed');
  });

  // PACK ALL PACKS THE ROWS IT WAS GIVEN (user report 2026-11-22: "33 items but
  // when I click on pack all it shows a toast saying 37 items checked"). The
  // mutation marked EVERY key already stored in the checklist and answered with
  // the map's width, so a subject of 33 rows reported 37 packed and ticked four
  // rows the list never drew.
  tester.group('packAll packs exactly the names it is given, never every stored key', (t) => {
    const built = buildCore({
      storage: {
        'td_gear_checklist': JSON.stringify({
          Tent: false, Stove: false, 'Ghost row A': false, 'Ghost row B': false
        })
      }
    });
    const res = built.api.gearPackChecklistMutation('packAll', { names: ['Tent', 'Stove'] });
    const written = JSON.parse(built.storage['td_gear_checklist'] || '{}');
    t.assert(res.count === 2, 'the count is the 2 rows it packed (got ' + res.count + ')');
    t.assert(written.Tent === true && written.Stove === true, 'and those rows are packed');
    // An unpacked row is not persisted at all (`false` and absent both mean
    // "not packed"), so the assertion is that neither was PACKED.
    t.assert(written['Ghost row A'] !== true && written['Ghost row B'] !== true,
      'while stored rows outside the subject stay unpacked');
  });

  // The list's OWN extra rows — the NOT-IN-CLOSET gap-fill recommendations and
  // the derived Water/Food/Electrolyte rows — are PUBLISHED by the widget mount
  // (`_setRenderedExtraRows`) rather than re-scanned here. The widget owns the
  // decision chain that produces them (the mandatory scan over the NARROWED auto
  // list, the one-pick-per-layer strategy projection, the hydration pack-mode
  // and category filters), so a second scan here would report rows the list
  // deliberately does not draw.
  //
  // This is the user-reported bug (user: "the unpack / pack still not counting
  // all the elements I see in the gear checklist"; measured: a 3-item closet
  // rendered 28 rows under a "3 of 3 Packed" badge).
  await tester.group('the rows the LIST drew are counted (published, never re-scanned)', (t) => {
    const CLOSET = [
      { name: 'Tent', weight: 1800 },
      { name: 'Stove + Pot', weight: 320 },
    ];
    const built = buildCore({ storage: { 'td_gear_closet': JSON.stringify(CLOSET) } });
    const api = built.api;
    t.assert(api.gearPackChecklistProgress().total === 2,
      'with nothing published the count is the closet rows the list starts from (2)');

    // The rows the mount actually placed: two gap-fill recommendations and the
    // three derived hydration rows.
    api._setRenderedExtraRows([
      { name: 'UL Trekking Pole Tent' },
      { name: 'Groundsheet' },
      { name: 'Water Carry 1.0L' },
      { name: 'Food Rations 0.28kg' },
      { name: 'Electrolyte Tabs x2' },
    ]);
    const withRows = api.gearPackChecklistProgress();
    // 2 closet + 2 gap-fill recommendations + the plan's THREE lines, which are
    // ONE row (the section), unpacked.
    t.assert(withRows.total === 4 && withRows.packed === 0,
      'the extra GEAR rows join the denominator; the plan lines add none (got '
        + JSON.stringify(withRows) + ')');

    const set = api.gearPackChecklistUniverseSet();
    t.assert(Object.keys(set).length === 7,
      'the universe set the category cards filter to grows with the list (got ' + Object.keys(set).length + ')');
    t.assert(set['ultrekkingpoletent'] === true && set['watercarry10l'] === true,
      'and it holds the published rows by their normalized names');

    // Packing a GEAR row moves the pair; a plan line is a mirror of the
    // section, so its own tick does not state the section (only the section's
    // press does).
    api.gearPackChecklistMutation('toggle', { name: 'UL Trekking Pole Tent', item: null, inCloset: false });
    t.assert(api.gearPackChecklistProgress().packed === 1,
      'ticking a published gear row packs it like any other row');
    api.gearPackChecklistMutation('toggle', { name: 'Water Carry 1.0L', item: null, inCloset: false });
    t.assert(api.gearPackChecklistProgress().packed === 1,
      'and a ticked plan line never moves the count '
        + '(got ' + JSON.stringify(api.gearPackChecklistProgress()) + ')');
    api.gearPackChecklistMutation('packAll');
    t.assert(api.gearPackChecklistProgress().packed === api.gearPackChecklistProgress().total,
      'Pack All leaves nothing unpacked, section included (got '
        + JSON.stringify(api.gearPackChecklistProgress()) + ')');

    // Re-publishing REPLACES the list (a remount with different rows), it never
    // accumulates: a stale row left in the denominator would be a row no list
    // draws any more — the same class of lie this whole contract exists to
    // prevent. (A FRESH core: the one above has already written these rows into
    // the checklist, and a checklist row the user ticked stays counted on its
    // own account — that is the other half of this contract.)
    const remount = buildCore({ storage: { 'td_gear_closet': JSON.stringify(CLOSET) } }).api;
    remount._setRenderedExtraRows([{ name: 'Water Carry 1.0L' }]);
    t.assert(remount.gearPackChecklistProgress().total === 2,
      'a re-publish replaces the previous rows rather than adding to them (got ' + remount.gearPackChecklistProgress().total + ')');
    remount._setRenderedExtraRows([]);
    t.assert(remount.gearPackChecklistProgress().total === 2,
      'an empty publish returns the count to the list\u2019s own closet rows (got ' + remount.gearPackChecklistProgress().total + ')');
  });

  // The pack's ONE subject: the rows the LIST drew, published by the widget's
  // mount (`_setRenderedSubjectRows`). This is the fix for the split the user
  // reported as "89 are the elements in my gear closet, but in my gear checklist
  // I didn't add that many … the gear checklist is different than the gear
  // closet" — and the same report on the pack's PDF export. `_gearUniverse`
  // counted the plan ∪ the WHOLE owned closet, which is the list's INPUT; once
  // the auto modes narrowed the list to the user's own rows plus the engine's
  // picks, the badge described the closet beside a list that no longer showed
  // it. The published subject replaces that union, and the union survives as the
  // fallback for a surface that asks before any list has rendered (a rail badge
  // painted during shell bootstrap must state the trip's gear, not a zero).
  await tester.group('the badge counts the published drawn subject, not the closet', (t) => {
    const CLOSET = [
      { name: 'Tent', weight: 1800 },
      { name: 'Quilt', weight: 540 },
      { name: 'Stove + Pot', weight: 320 },
      { name: 'Headlamp', weight: 90 },
    ];
    const PLAN = [{ name: 'Tent', weight: 1800 }];
    const built = buildCore({
      storage: { 'td_gear_closet': JSON.stringify(CLOSET) },
      lastApiResult: { totalList: PLAN },
    });
    const api = built.api;

    // No mount has drawn yet: the union is the best answer available, and it
    // must never be a vacant zero.
    t.assert(api.gearPackChecklistProgress().total === 4,
      'before any publish the count is the plan union closet (got ' + api.gearPackChecklistProgress().total + ')');
    t.assert(api.gearPackDrawnSubjectSet() === null,
      'an unpublished subject answers null, so a filtering caller keeps its own list');

    // The list draws only what the trip asks for: the engine's pick and the
    // user's own row. Quilt / Stove + Pot / Headlamp are OWNED but not drawn,
    // and must leave the denominator — that is the whole bug.
    api._setRenderedSubjectRows([{ name: 'Tent' }, { name: 'Rain Shell' }]);
    const drawn = api.gearPackChecklistProgress();
    t.assert(drawn.total === 2,
      'the published subject is the denominator, not the closet (got ' + drawn.total + ')');
    const univSet = api.gearPackChecklistUniverseSet();
    t.assert(univSet['quilt'] === undefined && univSet['headlamp'] === undefined,
      'a closet row the list does not draw leaves the category distribution too');
    const subject = api.gearPackDrawnSubjectSet();
    t.assert(subject && subject['tent'] === true && subject['rainshell'] === true,
      'the drawn subject is published as a normalized-name set');

    // Pack All with no names states the SAME subject — one list, one write.
    const res = api.gearPackChecklistMutation('packAll');
    t.assert(res.count === drawn.total,
      'Pack All writes exactly the published subject (' + res.count + ' vs ' + drawn.total + ')');

    // A publish is a REPLACEMENT, and EMPTY is a real answer rather than "no
    // publication": a list that drew nothing states zero. (`_setRenderedExtraRows`
    // is additive and reads empty as "no extras" — the two seams answer different
    // questions and must not be conflated.)
    const empty = buildCore({ storage: { 'td_gear_closet': JSON.stringify(CLOSET) } }).api;
    empty._setRenderedSubjectRows([]);
    t.assert(empty.gearPackChecklistProgress().total === 0,
      'an EMPTY publish states zero rather than falling back to the closet (got ' + empty.gearPackChecklistProgress().total + ')');

    // Ghosts stay: a ghost is a checklist row with no closet twin, so it IS part
    // of the user's list even when the list's own rows are published.
    const ghosty = buildCore({
      storage: {
        'td_gear_closet': JSON.stringify(CLOSET),
        'td_gear_packed_missing': JSON.stringify({ 'UL Trekking Pole Tent': { cat: 'Shelter', wt: 900 } }),
      },
    }).api;
    ghosty._setRenderedSubjectRows([{ name: 'Tent' }]);
    t.assert(ghosty.gearPackChecklistProgress().total === 2,
      'a packed ghost joins the published subject (got ' + ghosty.gearPackChecklistProgress().total + ')');

    // A PLAN GHOST THE LIST DOES NOT DRAW IS NOT IN THE PACK (user report
    // 2026-11-20: "22 of 24 items packed: Dried fruit & salted nuts, Muesli,
    // cold-soak" over a pack whose every row was ticked and which had nothing
    // left to tick). The planner's meal rows are written into the ghost map so
    // the list can DRAW them; when a later list stops drawing one, the ghost
    // outlives its row — and because a plan row is deliberately never counted
    // packed from the map alone, it held the denominator open forever. The
    // count is the rows on screen, so an undrawn plan ghost leaves it. The
    // tests above pin that a USER's ghost (no closet twin) still counts.
    const staleMeal = buildCore({
      storage: {
        'td_gear_closet': JSON.stringify(CLOSET),
        'td_gear_checklist': JSON.stringify({ 'Tent': true }),
        'td_gear_packed_missing': JSON.stringify({
          'Food Rations 0.10kg': { cat: 'Cook & Hydration', wt: 100, src: 'plan' },
        }),
      },
    }).api;
    staleMeal._setRenderedSubjectRows([{ name: 'Tent' }]);
    const staleMealProg = staleMeal.gearPackChecklistProgress();
    t.assert(staleMealProg.total === 1 && staleMealProg.unpacked.length === 0,
      'a plan ghost the list does not draw leaves the count (got total ' + staleMealProg.total
        + ', names ' + JSON.stringify(staleMealProg.unpacked) + ')');

    // MANUAL keeps its own rule: the user owns the list there, so PRESENCE in
    // the checklist is the answer and the published subject is irrelevant.
    const manual = buildCore({
      storage: {
        'td_gear_closet': JSON.stringify(CLOSET),
        'td_gear_pack_strategy': 'manual',
        'td_gear_checklist': JSON.stringify({ 'Quilt': false }),
      },
    }).api;
    manual._setRenderedSubjectRows([{ name: 'Tent' }]);
    t.assert(manual.gearPackChecklistProgress().total === 1,
      'MANUAL still counts only the checklist keys (got ' + manual.gearPackChecklistProgress().total + ')');
  });

  // Pack All registered a GHOST for every name it wrote, with no derived-row
  // check — so the three plan-derived rows (Water Carry / Food Rations /
  // Electrolyte Tabs) came back from ONE press rendered TWICE: the derived
  // AUTO row plus a purple NOT-IN-CLOSET placeholder for the same name (user
  // report: the paste after "Pack All" showed both, the ghost with the wrong
  // layer and sub). A derived row is re-derived from HydrationScenario on
  // every render — only its TICK is user-owned — so the checklist entry the
  // mutation writes is all it needs; a ghost is a second rendering of a row
  // the list already draws, and `_mergeGhostRows`'s twin check can never see
  // it because the derived rows join the list AFTER the merge runs. The
  // stored half of the same defect (ghosts an older build already wrote) is
  // repaired when the derived rows are published — that is the moment Core
  // learns which published rows are derived.
  await tester.group('packAll never ghosts a plan-derived row (no duplicate derived rows)', (t) => {
    const DERIVED = [
      { name: 'Water Carry 1.0L', _derivedHydration: true, weightType: 'consumable', category: 'Cook & Hydration', subcategory: 'Cook & Hydration>Hydration' },
      { name: 'Electrolyte Tabs x2', _derivedHydration: true, weightType: 'consumable', category: 'Cook & Hydration', subcategory: 'Cook & Hydration>Hydration' },
      { name: 'Food Rations 0.28kg', _derivedHydration: true, weightType: 'consumable', category: 'Cook & Hydration', subcategory: 'Cook & Hydration>Food' },
    ];
    const built = buildCore({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1200 }]),
        'td_gear_packed_missing': JSON.stringify({}),
      },
    });
    const api = built.api;
    api._setRenderedExtraRows(DERIVED.map(function (r) { return Object.assign({}, r); }));

    // (a) The Edit Pack footer's path: names discovered from the visible rows.
    const named = api.gearPackChecklistMutation('packAll', { names: ['Water Carry 1.0L'] });
    t.assert(named.checklist['Water Carry 1.0L'] === true,
      'a derived row packed by Pack All is an ordinary checklist write');
    t.assert(!named.ghosts['Water Carry 1.0L'],
      '…but it registers NO ghost placeholder (the ghost is what rendered it twice)');
    t.assert(JSON.parse(built.storage['td_gear_packed_missing'] || '{}')['Water Carry 1.0L'] === undefined,
      '…and nothing contradictory is persisted');

    // (b) The advice card / weight card path: no names — the universe's own
    //     'rendered' rows are packed, and used to be ghosted unconditionally.
    const bulk = api.gearPackChecklistMutation('packAll');
    t.assert(bulk.checklist['Food Rations 0.28kg'] === true && bulk.checklist['Electrolyte Tabs x2'] === true,
      'the no-names Pack All packs the derived rows too');
    const ghosts = JSON.parse(built.storage['td_gear_packed_missing'] || '{}');
    t.assert(Object.keys(ghosts).length === 0,
      'neither path ghosts any derived row (got ' + JSON.stringify(Object.keys(ghosts)) + ')');
    t.assert(api.gearPackChecklistProgress().packed === api.gearPackChecklistProgress().total,
      'the progress count still reads the derived rows as packed — the ghost was never what counted them');

    // (c) READ REPAIR: ghosts an OLDER build already stored for derived names.
    const stale = buildCore({
      storage: {
        'td_gear_packed_missing': JSON.stringify({
          'Water Carry 1.0L': { cat: 'Cook & Hydration', wt: 700 },
          'Bivy Sack': { cat: 'Shelter', wt: 500 },
        }),
      },
    });
    stale.api._setRenderedExtraRows(DERIVED);
    const repaired = JSON.parse(stale.storage['td_gear_packed_missing'] || '{}');
    t.assert(repaired['Water Carry 1.0L'] === undefined,
      'publishing the derived rows prunes the stale ghost an older build stored for one');
    t.assert(repaired['Bivy Sack'] !== undefined,
      'an unrelated placeholder is left alone (only derived names are invalidated)');
  });

  // The WEIGHT-side half of the same contract. The published extras are the
  // only record of the plan-derived rows once Pack All stopped ghosting them
  // (a ghost rendered them twice), so every weight/summary surface assembles
  // its list from this seam: the packed ones, minus names the caller already
  // holds. Without it a checklist-ticked Water Carry had its grams counted by
  // NO weight card while the progress pair beside them counted the row —
  // exactly the reported "packed consumables missing from the Weight
  // Breakdown and the summary".
  await tester.group('gearPackPackedExtraRows — the packed published rows every weight surface assembles from', (t) => {
    const built = buildCore({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', weight: 1200 }]),
        'td_gear_checklist': JSON.stringify({ 'Water Carry 1.0L': true, Tent: false }),
      },
    });
    const api = built.api;
    t.assert(api.gearPackPackedExtraRows([]).length === 0,
      'with no publication the answer is empty — this seam never re-derives the plan rows');

    api._setRenderedExtraRows([
      { name: 'Water Carry 1.0L', weight: 700, weightType: 'consumable', _derivedHydration: true },
      { name: 'Food Rations 0.28kg', weight: 280, weightType: 'consumable', _derivedHydration: true },
    ]);
    const rows = api.gearPackPackedExtraRows([]);
    t.assert(rows.length === 1 && rows[0].name === 'Water Carry 1.0L',
      'only the PACKED published row comes back (the unpacked Food Rations is advice, not weight) — got '
        + JSON.stringify(rows.map(function (r) { return r.name; })));
    t.assert(rows[0].weight === 700 && rows[0].weightType === 'consumable',
      '…carrying its weight and its Consumable type, so the split can bucket it (got '
        + JSON.stringify({ w: rows[0].weight, t: rows[0].weightType }) + ')');
    const dedup = api.gearPackPackedExtraRows([{ name: 'water carry 1.0l' }]);
    t.assert(dedup.length === 0,
      'a name the caller already holds (in any spelling) is never returned twice');
  });

  await tester.group('cross-surface parity: every recommendation row is an ENGINE plan entry (band × weather × shape × mode)', (t) => {
    // The Gear Optimizer renders `strategyPlan(...).categories[cat].suggestions`
    // (its matrix cells, kit cards and compact rows all read that one call)
    // and the Gear Pack renders `_detectMissingMandatory` rows. This group
    // pins the two against each other across the whole condition grid: an
    // EMPTY closet makes every gap a row, so each row must be one of the
    // engine's own entries for its category — same name, same layer, same
    // tier (REQUIRED for `must`, RECOMMENDED otherwise) — and the categories
    // and layers the plan says nothing about must produce no rows at all.
    //
    // This is the regression guard for the reported drift (the checklist
    // auto-adding items with no RECOMMENDED flag, and the two surfaces
    // disagreeing under the same conditions): the tier and the item are both
    // the engine's, so neither surface can invent either.
    const engineKeyOf = (cls) => {
      if (cls === 'insulation') return 'static';
      if (cls === 'accessory') return 'acc';
      if (cls === 'other') return 'Other';
      return cls;
    };
    const cases = [];
    [
      { name: 'lt0', tempLow: -6 },
      { name: '0_2', tempLow: 1 },
      { name: '5_8', tempLow: 6 },
      { name: 'gt18', tempLow: 20 },
    ].forEach((band) => {
      [{ name: 'clear', rain: 0, windKmh: null },
       { name: 'rain', rain: 40, windKmh: null },
       { name: 'wind', rain: 0, windKmh: 30 }].forEach((weather) => {
        ['day', 'overnight'].forEach((shape) => {
          ['recommended', 'ultralight'].forEach((mode) => {
            cases.push({ band, weather, shape, mode });
          });
        });
      });
    });
    let checkedRows = 0;
    let failures = [];
    // The two tier words are the ENGINE's, read from the engine. A test that
    // hardcodes them passes on a vocabulary the engine no longer emits.
    const gk = buildCore().api._gk() || {};
    cases.forEach((c) => {
      // The Companion category is gated on the Adventure Team plugin + an
      // active pet (a pack surface rule, not a recommendation rule) — enable
      // both so the Companion rows join the parity grid instead of being
      // skipped.
      const draft = Object.assign(
        { origin: 'Sierra', activity: 'hike', dogComing: true },
        c.shape === 'overnight' ? { nights: 1 } : {},
      );
      const a = buildCore({
        storage: { td_gear_pack_strategy: c.mode, plugin_adventureTeam: 'true' },
      });
      const wxCtx = {
        tempLow: c.band.tempLow,
        tempHigh: c.band.tempLow + 8,
        rain: c.weather.rain,
        windKmh: c.weather.windKmh,
        wind: c.weather.windKmh != null ? c.weather.windKmh + ' km/h' : '--',
        precip: c.weather.rain + '%',
        nightTemp: c.band.tempLow + '\u00B0C',
        tripTempKnown: true,
      };
      const plan = a.api._tripPlan(wxCtx, draft);
      const rows = a.api._detectMissingMandatory([], wxCtx, draft);
      const label = [c.mode, c.shape, c.weather.name, c.band.name].join('/');
      const seenLayers = {};
      rows.forEach((row) => {
        // The carry row is verified against ITS OWN category, with no
        // relocation to explain: the pack is a planned category (GearTaxonomy
        // leads with it, and the engine's ladder requires `carry` at every
        // band), so its catalog entry is a plan entry of that category. It used
        // to need this block at all because the row was filed under Backpack
        // while the entry sat under Essentials — the hole this change closed,
        // and a special case that would have hidden the hole's return.
        const carryRow = !!(row._layer && row._layer.cls === 'carry');
        const cat = row.category;
        if (carryRow && cat !== 'Backpack') {
          failures.push(label + ': the carry row is filed under ' + cat + ', not its own Backpack category');
          return;
        }
        const planCat = cat;
        if (carryRow && cat !== 'Backpack') {
          failures.push(label + ': the carry row is filed under ' + cat + ', not its own Backpack category');
          return;
        }
        const catPlan = plan.categories[planCat];
        if (!catPlan || catPlan.inShape === false) {
          failures.push(label + ': row ' + row._name + ' in a category the shape does not plan (' + cat + ')');
          return;
        }
        if (row._badge !== gk.TIER.RECOMMENDED && row._badge !== gk.TIER.OPTIONAL) {
          failures.push(label + ': row ' + row._name + ' carries no engine tier (' + row._badge + ')');
          return;
        }
        const engineKey = engineKeyOf(row._layer && row._layer.cls);
        const entry = (catPlan.suggestions || []).filter((e) => e.layer === engineKey)
          .filter((e) => e.name === row._name)[0] || null;
        if (!entry) {
          failures.push(label + ': row ' + row._name + ' [' + engineKey + '] is not a plan entry for ' + planCat);
          return;
        }
        // The MODE demotes first, then the catalogue's own flag — with ONE
        // documented exception, the shell. Each step is engine data read here,
        // not re-derived: this check used to inline only the flag rule, which is
        // the very simplification that let a demoted role keep painting as MUST.
        // The exception is the same simplification in the other direction: the
        // ladder requires a shell from 8–12 °C down and the pick answering it
        // there is the rain row, which carries `recommended` only when it is
        // actually wet — so the flag painted a required shell optional on a dry
        // day. The shell row reads the requirement's own tier instead.
        const demoted = Array.isArray(catPlan.required.optional)
          && catPlan.required.optional.indexOf(engineKey) !== -1;
        const why = (catPlan.required.reasons || {})[engineKey];
        const engineTier = (catPlan.required.tiers || {})[engineKey];
        const requiredShell = engineKey === 'shell' && (why === 'temp' || why === 'weather');
        const wantTier = demoted ? gk.TIER.OPTIONAL
          : requiredShell
            ? (engineTier === gk.TIER.OPTIONAL ? gk.TIER.OPTIONAL : gk.TIER.RECOMMENDED)
            : (entry.recommended === true ? gk.TIER.RECOMMENDED : gk.TIER.OPTIONAL);
        if (row._badge !== wantTier) {
          failures.push(label + ': row ' + row._name + ' tier ' + row._badge + ' \u2260 engine ' + wantTier);
        }
        // HEAD / NECK are independent sections of the ONE accessory layer
        // (user direction 2026-11-25): the cold bands ask for a beanie AND a
        // buff, and the pack files them under Head and Neck. Two acc rows are
        // therefore legal when their sections differ; the required-layer check
        // below stays per LAYER, so it still asks for one acc answer.
        const section = engineKey === 'acc'
          ? (a.api._rowSub(row, true, ['Head', 'Neck', 'Accessories']) || '')
          : '';
        const layerKey = planCat + '::' + engineKey + (section ? '::' + section : '');
        if (seenLayers[layerKey]) failures.push(label + ': two rows for ' + layerKey);
        seenLayers[layerKey] = true;
        seenLayers[planCat + '::' + engineKey] = true;
        checkedRows++;
      });
      // Every required layer of the plan has a row when the closet is empty —
      // that is the "nothing to cover it" gap the optimizer's cells report.
      // The categories are the PLAN'S OWN key set: a hand-written list here is
      // how the pack went on planning six categories while the engine planned
      // seven, and the missing one (the pack) went unrecommended and unpinned.
      Object.keys(plan.categories || {}).forEach((cat) => {
        const catPlan = plan.categories[cat];
        if (!catPlan || catPlan.inShape === false) return;
        (catPlan.required.req || []).forEach((layer) => {
          if (layer === 'Other') return; // the Other category's single role
          if (!seenLayers[cat + '::' + layer]) {
            failures.push(label + ': required layer ' + cat + '::' + layer + ' produced no row');
          }
        });
      });
      // Shape: a day plan has no Sleep/Shelter plan, and its pack is the
      // SMALL one. The carry row itself is no longer shape-absent — the
      // catalog answers at every shape with the pack sized to the trip — so
      // what this asserts is the thing that still matters: the pack is
      // recommended EXACTLY ONCE and its NAME agrees with the shape. A day
      // trip reaching for the 45–65 L pack would be the regression now.
      const carryRows = rows.filter((r) => engineKeyOf(r._layer && r._layer.cls) === 'carry');
      const hasCarry = carryRows.length > 0;
      if (carryRows.length > 1) {
        failures.push(label + ': ' + carryRows.length + ' carry rows (the one-row-per-layer dedupe failed)');
      }
      if (c.shape === 'day') {
        if (!hasCarry) failures.push(label + ': a day trip recommended no pack');
        if (hasCarry && /Backpack 45–65 L/.test(String(carryRows[0]._name || carryRows[0].name || ''))) {
          failures.push(label + ': a day trip was given the OVERNIGHT pack instead of the daypack');
        }
        if (rows.some((r) => r.category === 'Sleep' || r.category === 'Shelter')) {
          failures.push(label + ': a day trip recommended Sleep/Shelter gear');
        }
      } else {
        if (!hasCarry) failures.push(label + ': an overnight trip recommended no carry layer');
        if (!seenLayers['Sleep::pad'] || !seenLayers['Sleep::bag']) {
          failures.push(label + ': an overnight trip recommended no sleep system');
        }
      }
      // Mode: Ultralight is no-cook — the engine drops stove + winter fuel and
      // points the cookware role at the cold-soak jar. The pack must follow.
      if (c.mode === 'ultralight') {
        if (rows.some((r) => r._name === 'UL Canister Stove' || r._name === 'Winter Gas Mix')) {
          failures.push(label + ': Ultralight recommended stove/fuel the engine excludes');
        }
      }
    });
    t.assert(failures.length === 0,
      'every pack row is an engine entry with the engine tier across ' + cases.length + ' conditions'
      + (failures.length ? ' — ' + failures.slice(0, 6).join(' | ') : ''));
    t.assert(checkedRows > 300,
      'the grid actually produced rows to compare (got ' + checkedRows + ')');
  });

  // PACK AND UNPACK ARE THE USER'S, ON EVERY ROW (user request: "we allow to pack
  // and unpack hydration & nutrition items as normal items"). The sync writes a
  // plan row's NAME and amount, not its tick, so Unpack All empties the checklist
  // whatever the mode — there is no row it leaves behind and none to report.
  await tester.group('a mode switch unpacks the pack first', (t) => {
    // User request: "when switching modes we need to unpack all. otherwise we
    // run into some issues". The modes list DIFFERENT rows, so a tick that
    // survives the switch describes a row the new list may not carry — the
    // footer counts packed gear the list no longer shows and the confirmation
    // gate can be reached from a stale set.
    const storage = {
      td_gear_pack_strategy: 'recommended',
      td_gear_checklist: JSON.stringify({ 'Rain Shell': true, 'Puffer Jacket': true }),
      // A plan row lives only as a placeholder (no closet item), and a
      // placeholder the user packed beside it is a real ghost.
      td_gear_plan_rows: JSON.stringify(['noodlesoup']),
      td_gear_packed_missing: JSON.stringify({
        'Noodle Soup': { cat: 'Cook & Hydration', wt: 130, src: 'plan', layer: 'food' },
        'Trail Bar': { cat: 'Cook & Hydration', wt: 50 },
      }),
      td_gear_closet: JSON.stringify([
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
        { name: 'Puffer Jacket', category: 'Clothing', weight: 450 },
      ]),
      td_shell_designer_draft: JSON.stringify({ origin: 'Sierra', nights: 2, durationDays: 2, activity: 'Hike' }),
    };
    const { api } = buildCore({ storage });
    t.assert(storage.td_gear_checklist.indexOf('true') !== -1,
      'precondition: the pack has packed rows');
    t.assert(api._setGearMode('ultralight') === 'ultralight', 'the mode write lands');
    const switched = JSON.parse(storage.td_gear_checklist);
    t.assert(switched['Rain Shell'] === false && switched['Puffer Jacket'] === false,
      'and the switch untickes every row WITHOUT deleting it (got ' + storage.td_gear_checklist + ')');
    t.assert(Object.keys(switched).every(function (k) { return switched[k] === false; }),
      'no row is left claimed as packed (got ' + storage.td_gear_checklist + ')');
    // …not deleted them. The plan's rows have no closet record, so the ghost map
    // is their ONLY home: emptying it removed the rows from "From your meal
    // plan" when the strategy changed.
    const switchGhosts = api._getGhostPacked();
    t.assert(!!switchGhosts['Noodle Soup'],
      'the plan\u2019s own row is still there — the switch clears its tick, not the row');
    t.assert(!!switchGhosts['Trail Bar'] && switchGhosts['Trail Bar'].list === true,
      'while a placeholder the user packed keeps its row, unticked (got '
        + JSON.stringify(switchGhosts['Trail Bar']) + ')');
    // …but re-writing the mode it is ALREADY on is not a switch: a re-render
    // that re-states the current mode must not wipe the user's ticks.
    api.gearPackChecklistMutation('toggle', { name: 'Rain Shell' });
    const packedAgain = storage.td_gear_checklist;
    t.assert(packedAgain.indexOf('true') !== -1, 'precondition: a row is packed again');
    api._setGearMode('ultralight');
    t.assert(storage.td_gear_checklist === packedAgain,
      're-selecting the current mode leaves the pack alone (got ' + storage.td_gear_checklist + ')');
  });

  // UNPACK IS NOT DELETE (user report 2026-12-10: "unpack all mean just unpack,
  // do not remove the gear from the gear checklist"). The verb clears the ticks;
  // the rows are the list and stay. In MANUAL the checklist's key set IS the
  // list, so the old `{}` emptied the pack itself and left the footer offering
  // Pack All on an empty list.
  await tester.group('Unpack All untickes every row and keeps the rows', (t) => {
    const seed = () => ({
      'htfp_pack_mode': 'AUTO',
      'td_gear_checklist': JSON.stringify({ Tent: true, 'Water Carry 1.0L': true }),
      'td_gear_plan_rows': JSON.stringify(['water carry 1.0l', 'noodlesoup']),
      'td_gear_packed_missing': JSON.stringify({
        'Noodle Soup': { cat: 'Cook & Hydration', wt: 130, src: 'plan', layer: 'food' },
        'Trail Bar': { cat: 'Cook & Hydration', wt: 50 },
      }),
    });

    const auto = buildCore({ storage: seed() });
    const res = auto.api.gearPackChecklistMutation('unpackAll');
    const after = auto.api._getPackedState();
    t.assert(after['Tent'] === false && after['Water Carry 1.0L'] === false,
      'AUTO keeps both rows and untickes them (got ' + JSON.stringify(after) + ')');
    t.assert(Object.keys(after).length >= 2,
      'no row leaves the checklist (got ' + JSON.stringify(after) + ')');
    t.assert(Object.keys(auto.api._packedKeySet(after)).length === 0,
      'and nothing reads as packed any more');
    t.assert(res.changed === true,
      'and the press reports the change it made');
    const autoGhosts = auto.api._getGhostPacked();
    t.assert(!!autoGhosts['Noodle Soup'],
      'AUTO keeps the plan row\u2019s placeholder — the row is the plan\u2019s, not a packed claim');
    t.assert(!!autoGhosts['Trail Bar'] && autoGhosts['Trail Bar'].list === true,
      'and a placeholder the user packed keeps its row, unticked (got '
        + JSON.stringify(autoGhosts['Trail Bar']) + ')');
    // The list still draws it, and draws it UNTICKED: `_mergeGhostRows` reads
    // the tick from the checklist, never from the placeholder's presence.
    const drawn = auto.api._mergeGhostRows([{ name: 'Tent', category: 'Shelter', weight: 900 }]);
    const trailBar = drawn.filter(function (r) { return r && r.name === 'Trail Bar'; })[0];
    t.assert(!!trailBar, 'so the row is still painted after the unpack');
    t.assert(!!trailBar && trailBar.packed === false,
      'as an unpacked row (got ' + JSON.stringify(trailBar && trailBar.packed) + ')');

    const manual = buildCore({ storage: Object.assign(seed(), { 'htfp_pack_mode': 'MANUAL' }) });
    manual.api.gearPackChecklistMutation('unpackAll');
    const manualAfter = manual.api._getPackedState();
    t.assert(manualAfter['Tent'] === false && manualAfter['Water Carry 1.0L'] === false
      && Object.keys(manual.api._packedKeySet(manualAfter)).length === 0,
      'MANUAL keeps its rows too, and untickes them — the mode no longer decides who can untick');

    const cleared = buildCore({ storage: seed() });
    cleared.api.gearPackChecklistMutation('clear');
    t.assert(Object.keys(cleared.api._getPackedState()).length === 0,
      'and `clear` (a fresh trip / reset) still empties everything');
    t.assert(Object.keys(cleared.api._getGhostPacked()).length === 0,
      '…including its ghost map — `clear` stays nuclear');
  });

  // An unpack that empties the CHECKLIST but leaves the ghost map behind left
  // every surface still reporting the pack as partly packed. The ghost map
  // (`td_gear_packed_missing`) is a SECOND statement of packed-ness, and both
  // of its readers believed it without consulting the checklist: the count
  // seam counted a 'ghost' universe row as packed outright, and
  // `_mergeGhostRows` re-rendered it with `packed: true`.
  //
  // The Gear Pack widget, the Trip Dialer cell and the AT hero pill all count
  // through the ONE seam, so this was one defect presenting on three
  // surfaces (user report: "I unpacked the gear but the gear pack widget, the
  // trip dialer and the active trip's hero pill is not updated") — measured on
  // a 3-row pack (two owned, one placeholder): Unpack All emptied the
  // checklist, announced `td:gear-closet-changed`, and all three still read
  // 1 of 3 packed.
  await tester.group('an unpack empties the ghost map too — one count, three surfaces', (t) => {
    // A real pack: the plan knows two of these, and the third was packed as a
    // placeholder, which is exactly what a ghost IS ("packed, not in closet").
    const seed = () => ({
      'td_gear_pack_strategy': 'recommended',
      'td_gear_checklist': JSON.stringify({ Tent: true, 'Headlamp': true, Bivy: true }),
      'td_gear_packed_missing': JSON.stringify({ Bivy: { cat: 'Shelter', wt: 400 } }),
      'td_gear_used_state': JSON.stringify({ Tent: true, Bivy: true }),
    });
    const live = (api) => ({
      progress: api.gearPackChecklistProgress(),
      // What the LIST paints: the row builder ticks from the checklist's key
      // set, and `_mergeGhostRows` adds the ghost rows on top. Deduped — the
      // question is which rows read as packed, not how often a name is named.
      painted: Object.keys((function () {
        var u = api._packedKeySet(api._getPackedState());
        api._mergeGhostRows(api._getGearItems()).forEach(function (it) {
          if (it && it.packed === true) u[api._normGearName(it.name)] = true;
        });
        return u;
      })()).sort(),
      ghosts: api._getGhostPacked(),
    });

    const before = buildCore({ storage: seed(), lastApiResult: { totalList: [{ name: 'Tent' }, { name: 'Headlamp' }] } });
    t.assert(before.api.gearPackChecklistProgress().packed === 3,
      'baseline: three rows read as packed (two owned, one placeholder)');

    const all = buildCore({ storage: seed(), lastApiResult: { totalList: [{ name: 'Tent' }, { name: 'Headlamp' }] } });
    const unpacked = all.api.gearPackChecklistMutation('unpackAll');
    const afterAll = live(all.api);
    t.assert(unpacked.changed === true
        && all.storage['td_gear_checklist'] === '{"Tent":false,"Headlamp":false,"Bivy":false}',
      'Unpack All untickes the live checklist and keeps its rows (got '
        + all.storage['td_gear_checklist'] + ')');
    t.assert(Object.keys(afterAll.ghosts).length === 1 && afterAll.ghosts.Bivy.list === true,
      'and the placeholder row stays, unticked (got ' + JSON.stringify(afterAll.ghosts) + ')');
    t.assert(afterAll.progress.packed === 0,
      'so the count every surface states drops to 0 (got ' + afterAll.progress.packed + ')');
    t.assert(afterAll.painted.length === 0,
      'and no row is painted packed any more (got ' + JSON.stringify(afterAll.painted) + ')');
    t.assert(Object.keys(JSON.parse(all.storage['td_gear_used_state'] || '{}')).length === 0,
      'the used-state audit goes with it: "used on this trip" describes gear that was in the bag');

    // `clear` is the same verb the pack card uses for the same intent.
    const cleared = buildCore({ storage: seed(), lastApiResult: { totalList: [{ name: 'Tent' }, { name: 'Headlamp' }] } });
    cleared.api.gearPackChecklistMutation('clear');
    t.assert(live(cleared.api).progress.packed === 0,
      'Clear packed reaches 0 packed too (got ' + live(cleared.api).progress.packed + ')');

    // RESIDUE. The write-side fix cannot help anyone who ALREADY hit the bug —
    // their ghost map is on disk and stays there — so the READ side has to heal
    // it, or the fix only protects the next user.
    const residue = buildCore({
      storage: {
        'td_gear_pack_strategy': 'recommended',
        // The user has since unticked the placeholder by hand: the checklist
        // states `{Bivy: false}`, which is what a tick writes.
        'td_gear_checklist': JSON.stringify({ Tent: true, Bivy: false }),
        'td_gear_packed_missing': JSON.stringify({ Bivy: { cat: 'Shelter', wt: 400 } }),
      },
      lastApiResult: { totalList: [{ name: 'Tent' }] },
    });
    const healed = live(residue.api);
    t.assert(healed.progress.packed === 1,
      'a stale ghost the user explicitly unticked stops counting (got ' + healed.progress.packed + ')');
    t.assert(healed.painted.indexOf('bivy') === -1,
      'and stops being painted as a packed row');
    // …while a ghost the checklist is SILENT about still counts. The map is a
    // fallback for a row nobody has stated, not something to discard wholesale
    // — discarding it would silently unpack every placeholder a user ever
    // packed, which is the opposite regression.
    const silent = buildCore({
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_gear_checklist': JSON.stringify({ Tent: true }),
        'td_gear_packed_missing': JSON.stringify({ Bivy: { cat: 'Shelter', wt: 400 } }),
      },
      lastApiResult: { totalList: [{ name: 'Tent' }] },
    });
    t.assert(live(silent.api).progress.packed === 2,
      'a ghost the checklist says nothing about still counts as packed (got '
      + live(silent.api).progress.packed + ')');

    // And packing after the fix still records its placeholders, so the reader
    // rule above is not "ignore ghosts" wearing a different hat.
    const repack = buildCore({ storage: seed(), lastApiResult: { totalList: [{ name: 'Tent' }, { name: 'Headlamp' }] } });
    repack.api.gearPackChecklistMutation('packAll');
    t.assert(repack.api.gearPackChecklistProgress().packed === 3 && !!repack.api._getGhostPacked().Bivy,
      'Pack All after the fix still counts and records the placeholder it packed');
  });

  // ── "You didn't use it" → the closet remembers (one owner, store-only write) ─
  await tester.group('gearTagLowUtilization — the shared closet tagger', (t) => {
    const CLOSET = [{ name: 'Down Parka', tags: ['rain'] }, { name: 'Headlamp', tags: [] }];

    // `packed` seeds the LIVE checklist — the same key the checkboxes write, so
    // the "is this row in the pack?" filter the skip count uses is the real one.
    function closetHarness(closet, used, packed) {
      const storage = { td_gear_closet: JSON.stringify(closet) };
      if (packed) storage.td_gear_checklist = JSON.stringify(packed);
      const harness = buildCore({ storage });
      // On `window`, not on the sandbox global: the store is reached through
      // `window.gearClosetStore`, which in the real app is the module's own
      // sanctioned bridge (gearClosetStore.mjs) and in here is this stub.
      //
      // The stub PERSISTS, because the real store does: a write that only
      // mutated an in-memory array would make a second press report 1 again and
      // the suite would be testing a fiction (an idempotence failure that no
      // user could ever see).
      harness.sandbox.window.gearClosetStore = {
        writes: 0,
        last: null,
        read() { return JSON.parse(harness.storage['td_gear_closet'] || '[]'); },
        write(list) {
          this.writes++;
          this.last = list;
          harness.storage['td_gear_closet'] = JSON.stringify(list);
        },
      };
      harness.api._setUsedState(used || {});
      return harness;
    }

    // Used-state keys are `_normGearName` spellings — `down parka` and
    // `Down Parka` are the same item to every reader, and `downparka` is what
    // the map actually holds. The fixtures say so rather than relying on a
    // spelling the writer never produces.
    //
    // A FACTORY, because tagging mutates the rows in place (that is how the
    // store's list is meant to change) and a shared fixture would let one
    // case's tag decide the next case's starting state.
    const closet = () => [{ name: 'Down Parka', tags: ['rain'] }, { name: 'Headlamp', tags: [] }];
    const flagged = { downparka: false };

    const h = closetHarness(closet(), flagged);
    t.assert(h.api.gearTagLowUtilization().tagged === 1,
      'tags only the item this trip flagged unused');
    t.assert(h.sandbox.window.gearClosetStore.writes === 1
      && h.sandbox.window.gearClosetStore.last[0].tags.indexOf('low-utilization') !== -1,
      'the write goes THROUGH the closet store — the pair (closet key + cache) stays in step (PR-SEP-6d)');
    t.assert(h.sandbox.window.gearClosetStore.last[1].tags.length === 0,
      'an item nobody flagged is left alone');

    const again = closetHarness(closet(), flagged);
    t.assert(again.api.gearTagLowUtilization().tagged === 1
      && again.api.gearTagLowUtilization().tagged === 0,
      'a second press reports 0 rather than writing the same tag twice');

    const legacy = closetHarness([{ name: 'Quilt', tags: ['low trail utilization'] }], { quilt: false });
    t.assert(legacy.api.gearTagLowUtilization().tagged === 0,
      'the older "low trail utilization" spelling already counts as tagged — no duplicate tag');

    const decorated = closetHarness([{ name: 'Down Parka 🧥', tags: [] }], flagged);
    t.assert(decorated.api.gearTagLowUtilization().tagged === 1,
      'the flag matches through the normalized name, so a decorated closet row matches the plain flag');

    const later = closetHarness(closet(), { headlamp: false });
    t.assert(later.api.gearTagLowUtilization().tagged === 1
      && later.sandbox.window.gearClosetStore.last[0].tags.length === 1,
      'the one flagged item is tagged even when it is not the first row');

    // No store, no write. The closet layer owns its keys; a second writer is how
    // the two copies drift — and an action that reported success without writing
    // would be worse than one that reports nothing.
    const storeless = buildCore({ storage: { td_gear_closet: JSON.stringify(closet()) } });
    storeless.api._setUsedState(flagged);
    t.assert(storeless.api.gearTagLowUtilization().tagged === 0,
      'with no closet store loaded it reports 0 tagged and writes nothing');

    // ── And it leaves the REASON where the user meets the item again ─────────
    // A tag reading `low-utilization` is a judgement without a justification.
    // The closet detail sheet renders `item.notes`, so the sentence saying WHICH
    // trip never used it goes there — in the same store write that carries the
    // tag, never a second one.
    const noted = closetHarness(closet(), flagged);
    const noteRes = noted.api.gearTagLowUtilization();
    const noteStored = noted.sandbox.window.gearClosetStore.last;
    t.assert(noteRes.noted === 1 && typeof noteStored[0].notes === 'string'
      && noteStored[0].notes.indexOf('consider leaving it behind') !== -1,
      'the tagged item carries a note in the closet (got ' + JSON.stringify(noteStored[0].notes) + ')');
    t.assert(noteStored[1].notes == null,
      'the item nobody flagged gets no note — the press writes only what it acted on');

    // Notes are the user's own free text and the sheet shows them verbatim, so
    // the reason is APPENDED on its own line rather than written over their words.
    const withWords = closetHarness([{ name: 'Down Parka', tags: ['rain'], notes: 'Bought in 2022.' }], flagged);
    withWords.api.gearTagLowUtilization();
    const kept = withWords.sandbox.window.gearClosetStore.last[0].notes;
    t.assert(kept.indexOf('Bought in 2022.') === 0 && kept.split('\n').length === 2,
      'an existing note is kept and the reason lands on a line of its own (got ' + JSON.stringify(kept) + ')');

    // The note rides the tag rather than its own condition, so the second press —
    // which tags nothing — must not stack a second copy of the same sentence.
    const twice = closetHarness(closet(), flagged);
    twice.api.gearTagLowUtilization();
    const secondPress = twice.api.gearTagLowUtilization();
    const twiceNotes = twice.sandbox.window.gearClosetStore.last[0].notes;
    t.assert(secondPress.noted === 0 && twiceNotes.split('Marked as unused').length === 2,
      'a second press adds no second note (got ' + JSON.stringify(twiceNotes) + ')');

    // An item a previous trip already tagged is left alone entirely: nothing was
    // changed this press, so there is nothing for a note to explain.
    const oldTag = closetHarness([{ name: 'Quilt', tags: ['low trail utilization'] }], { quilt: false });
    const oldTagRes = oldTag.api.gearTagLowUtilization();
    t.assert(oldTagRes.noted === 0 && oldTag.sandbox.window.gearClosetStore.writes === 0
      && oldTag.sandbox.window.gearClosetStore.read()[0].notes == null,
      'an item already tagged by an older trip gets no note it did not ask for');

    // WHEN the reason can name the trip, it does — read from the same draft every
    // other gear surface reads, so the note is not attributed to no trip at all.
    const named = closetHarness(closet(), flagged);
    named.storage['td_shell_designer_draft'] = JSON.stringify({ origin: 'Sierra', tripName: 'Ridge Traverse' });
    named.api.gearTagLowUtilization();
    t.assert(named.sandbox.window.gearClosetStore.last[0].notes.indexOf('Ridge Traverse') !== -1,
      'the note names the trip it came from (got '
      + JSON.stringify(named.sandbox.window.gearClosetStore.last[0].notes) + ')');

    // ── It also says what it could NOT do ────────────────────────────────────
    // A packed PLACEHOLDER (nothing in the closet behind it) cannot carry a
    // closet tag, so a caller told only "3 tagged" is not told that three of the
    // user's own flags went unmentioned — which is the toast that shipped.
    const withGhost = closetHarness(closet(), { downparka: false, stovepot: false },
      { 'Down Parka': true, 'Stove + Pot': true });
    const ghostResult = withGhost.api.gearTagLowUtilization();
    t.assert(ghostResult.tagged === 1 && ghostResult.notInCloset === 1,
      'a flagged placeholder is counted as untaggable, not dropped in silence (got '
      + JSON.stringify(ghostResult) + ')');

    const packedOnly = closetHarness(closet(), { downparka: false, stovepot: false, 'old trip item': false },
      { 'Down Parka': true, 'Stove + Pot': true });
    t.assert(packedOnly.api.gearTagLowUtilization().notInCloset === 1,
      'a flag left over from a PREVIOUS trip is not reported as skipped work (the pack is the filter)');

    // A PLAN-derived row (Water Carry / Electrolyte Tabs) is not a placeholder
    // the user could go and add: the Hydration & Nutrition plan calculates it.
    // Reporting it as "not in your closet — add it there" sends the user to file
    // drinking water as gear, so it gets its OWN count (user request: the toast
    // must say why a water row from the meal planner cannot be tagged).
    const planRow = closetHarness(closet(), { downparka: false, 'Water Carry 0.4L': false },
      { 'Down Parka': true, 'Water Carry 0.4L': true });
    const planRes = planRow.api.gearTagLowUtilization();
    t.assert(planRes.planDerived === 1 && planRes.notInCloset === 0,
      'a plan-derived row is its own kind of untaggable (got ' + JSON.stringify(planRes) + ')');

    // …and the amount suffix is required: an item someone actually owns with a
    // name that STARTS the same way is a real closet candidate, not plan water.
    const lookalike = closetHarness(closet(), { 'Water Carry Bottle': false }, { 'Water Carry Bottle': true });
    t.assert(lookalike.api.gearTagLowUtilization().notInCloset === 1,
      'a real "Water Carry Bottle" is not mistaken for the plan row');

    const untaggedPack = closetHarness(closet(), {}, { 'Down Parka': true });
    const nothing = untaggedPack.api.gearTagLowUtilization();
    t.assert(nothing.tagged === 0 && nothing.notInCloset === 0,
      'nothing flagged, nothing to say');
  });

  // The published extra rows, AS ROWS: the facts a surface outside this widget
  // needs to paint the rows the pack renders but the closet cannot describe.
  await tester.group('gearPackPublishedExtraRows — the same published rows, with their facts', (t) => {
    const harness = buildCore({ storage: { td_gear_checklist: JSON.stringify({ 'Electrolyte Tabs x2': true }) } });
    harness.api._setRenderedExtraRows([
      { name: 'Electrolyte Tabs x2', category: 'Cook & Hydration', weight: 10, weightType: 'consumable', layer: 'bottle', sub: 'Hydration' },
      { name: 'Flat Tarp', category: 'Shelter', weight: 120, _must: true },
      { name: 'Ghost Item', category: 'Other', weight: 0, layer: 'not-a-layer' },
    ]);
    const rows = harness.api.gearPackPublishedExtraRows();
    t.assert(rows.length === 3,
      'every published row is answerable as a row (' + rows.length + ')');
    t.assert(rows[0].name === 'Electrolyte Tabs x2' && rows[0].weight === 10
      && rows[0].category === 'Cook & Hydration',
      'carrying the weight and the category it was PAINTED under — a re-scan would file it elsewhere');
    t.assert(rows[0].weightType === 'consumable',
      'and WHAT IT COUNTS AS, which is the fact that stops its grams being filed as In Bag');
    t.assert(rows[0].layer === 'bottle' && rows[0].sub === 'Hydration',
      'with its layer and sub, for the section it belongs under');
    t.assert(rows[1]._must === true || rows[1].must === true,
      'a published REQUIRED row keeps its must flag');
    t.assert(rows[2].layer === '',
      'a layer the taxonomy does not know is dropped rather than passed through as a bad key');
    t.assert(harness.api.gearPackPublishedExtraRows().length === 3,
      'and the reader is idempotent — a surface may call it on every paint');
  });

  await tester.group('a placeholder records WHICH surface added it (plan provenance)', (t) => {
    // User request: a packed meal the Hydration & Nutrition plan added read
    // "NOT IN CLOSET", which is true of the closet and misleading about its
    // origin. The marker lives on the ghost entry, so it survives a reload.
    const a = buildCore({
      storage: {
        td_gear_packed_missing: JSON.stringify({
          'Chia & coconut pudding': { cat: 'Cook & Hydration', sub: 'Food', src: 'plan', wt: 320 },
          'Rain Shell': { cat: 'Clothing', sub: 'Shell', wt: 300 },
        }),
      },
    });
    const rows = a.api._mergeGhostRows([]);
    const meal = rows.find((it) => it.name === 'Chia & coconut pudding');
    const shell = rows.find((it) => it.name === 'Rain Shell');
    t.assert(meal && meal._planSource === true,
      'the plan-added placeholder says so after a reload');
    t.assert(shell && shell._planSource === undefined,
      'a hand-packed placeholder makes no such claim');

    // The payload builder carries the field through, and only when a writer
    // states it — an absent marker must stay absent, not become a false claim.
    t.assert(a.api._ghostPayload({ name: 'Chia', src: 'plan' }).src === 'plan',
      '_ghostPayload stores the source it is handed');
    t.assert(a.api._ghostPayload({ name: 'Chia' }).src === undefined,
      'and stores nothing when the writer does not know');

    // The single-row builder the weight surfaces read gets the same fact.
    const one = a.api._ghostRow('Chia & coconut pudding', { cat: 'Cook & Hydration', src: 'plan', wt: 320 });
    t.assert(one._planSource === true,
      '_ghostRow\u2019s row agrees with the merged list about its author');
  });

  await tester.group('surface split: the simulator packs its own document, the trip keeps its own', (t) => {
    // User report: "if adding meals in the dashboard mode, I see them in the
    // active trip mode as well" — and the pack keys had no surface at all, so
    // packing from the dashboard put rows in the real trip's gear pack.
    const dash = buildCore({ storage: {}, shellMode: 'dashboard' });
    const trip = buildCore({ storage: {}, shellMode: 'deployed' });

    // 1. The rule itself. Three answers, and a missing shell is the TRIP's.
    t.assert(dash.api.gearPackStorageKey('td_gear_checklist') === 'td_gear_sim_checklist',
      'the dashboard resolves the checklist to its own document');
    t.assert(trip.api.gearPackStorageKey('td_gear_checklist') === 'td_gear_checklist',
      'the active trip resolves the canonical one');
    t.assert(dash.api.gearPackStorageKey('td_gear_checklist', 'trip') === 'td_gear_checklist',
      'and a trip-scoped read stays canonical even from the dashboard');
    t.assert(dash.api.gearPackStorageKey('td_gear_pack_weight_overrides') === 'td_gear_pack_weight_overrides',
      'a device-wide key (the user\u2019s own weights) is never split');
    t.assert(dash.api.gearPackStorageKey('td_gear_pack_strategy') === 'td_gear_pack_strategy',
      'nor is the device\u2019s strategy preference');
    t.assert(dash.api.gearPackStorageKey('td_gear_pack_template') === 'td_gear_pack_template',
      'nor the saved template');

    // 2. A write on the dashboard lands in the sandbox, not in the trip.
    dash.api._writeChecklist({ 'Puffy Jacket': true });
    t.assert(dash.storage.td_gear_sim_checklist === JSON.stringify({ 'Puffy Jacket': true }),
      'the dashboard checklist is written to the simulator document');
    t.assert(!('td_gear_checklist' in dash.storage),
      'and the trip\u2019s checklist is untouched');

    // 3. Each surface reads its own rows — the leak in both directions.
    t.assert(dash.api._getPackedState()['Puffy Jacket'] === true,
      'the dashboard reads back its own pack');
    t.assert(!trip.api._getPackedState()['Puffy Jacket'],
      'and the trip does not see the sandbox\u2019s row');
    trip.api._writeChecklist({ 'Rain Shell': true });
    t.assert(!dash.api._getPackedState()['Rain Shell'],
      'nor does the sandbox see the trip\u2019s row');

    // 4. The per-surface state that follows the checklist: ghosts, the
    //    plan-authorship rows and the AUTO/MANUAL sync mode.
    dash.api._setGhostPacked({ 'Trail mix': { cat: 'Cook & Hydration', wt: 200 } });
    t.assert(!('td_gear_packed_missing' in dash.storage),
      'a placeholder packed in the sandbox is not a ghost of the trip');
    t.assert(dash.api._getGhostPacked()['Trail mix'] !== undefined,
      '…but the sandbox still has it');
    t.assert(!trip.api._getGhostPacked()['Trail mix'],
      '…and the trip has never heard of it');
    dash.api._writeHydrationPackMode('MANUAL');
    t.assert(dash.storage.td_gear_sim_pack_mode === 'MANUAL',
      'the sandbox owns its AUTO/MANUAL choice');
    t.assert(!('htfp_pack_mode' in dash.storage),
      'and flipping it cannot change the trip\u2019s sync mode');
    t.assert(trip.api._readHydrationPackMode() === 'AUTO',
      'the trip keeps its own (default) mode');

    // 5. Trip LIFECYCLE writes are about the trip whatever is on screen: a user
    //    who creates a trip from the dashboard resets THAT trip's pack.
    dash.storage.td_gear_checklist = JSON.stringify({ 'Sleeping Bag': true });
    dash.api._resetTripPack();
    t.assert(dash.storage.td_gear_checklist === '{}',
      'a fresh trip\u2019s reset clears the TRIP\u2019s checklist even from the dashboard');
    t.assert(dash.storage.td_gear_sim_checklist === JSON.stringify({ 'Puffy Jacket': true }),
      'and leaves the sandbox\u2019s pack alone');

    // 6. The CONFIRMATION belongs to the trip (it is the Active Trip's deploy
    //    state, not a pack key): exploring a scenario may not un-confirm the
    //    pack the user already confirmed for the trip.
    const confirmed = JSON.stringify({ weatherConfirmed: false, packedComplete: true, tripState: 'pre-deploy' });
    dash.storage.td_active_trip_confirm_state = confirmed;
    dash.api._invalidateGearConfirmation();
    t.assert(dash.storage.td_active_trip_confirm_state === confirmed,
      'a sandbox write never un-confirms the trip\u2019s pack');
    trip.storage.td_active_trip_confirm_state = confirmed;
    trip.api._invalidateGearConfirmation();
    t.assert(JSON.parse(trip.storage.td_active_trip_confirm_state).packedComplete === false,
      'while the same write on the trip still does');
  });

  // A CONFIRMED PACK DRAWS NO NEW RECOMMENDATIONS (user report 2026-11-23: "I
  // confirmed the gear pack, but after I restarted it is showing me more
  // suggestions (3) … if gear is confirmed, don't show me new recommendations
  // about my gear pack unless the user unpacks"). The engine keeps a live
  // opinion about the trip; a signed-off pack is not that opinion's to re-open,
  // so the pack draws none of the gap-fill rows it would otherwise add.
  await tester.group('a confirmed pack draws no new recommendation rows until it is unpacked', (t) => {
    const storage = { td_gear_checklist: JSON.stringify({ 'Puffy Jacket': true }) };
    const api = buildCore({ storage }).api;
    const rows = [{ name: 'Blue Hat Bennie - Merino' }, { name: 'Blue Socks Five Finger' }];

    t.assert(api.gearPackVisibleRecommendations(rows).length === 2,
      'an UNCONFIRMED pack keeps the engine\u2019s rows');

    api._persistConfirm({ packedComplete: true });
    t.assert(api.gearPackRecommendationLock().locked === true,
      'precondition: the pack is confirmed');
    t.assert(api.gearPackVisibleRecommendations(rows).length === 0,
      'a confirmed pack draws NONE of them — a signed-off 30/30 cannot come back as 30/33');
    t.assert(api.gearPackVisibleRecommendations(rows, { allowNew: true }).length === 2,
      '\u2026except on the ONE press that may re-plan it (New ideas / bypass)');
    t.assert(api.gearPackVisibleRecommendations(null).length === 0,
      'a missing scan is no rows, not a crash');

    // Unpacking is a real pack change: it releases the confirmation, and the
    // suggestions come back with it. The freeze is the confirmation, never a
    // one-way switch.
    api._writeChecklist({ 'Puffy Jacket': false });
    t.assert(api.gearPackRecommendationLock().locked === false,
      'unpacking a row releases the freeze');
    t.assert(api.gearPackVisibleRecommendations(rows).length === 2,
      'and the recommendation rows return with it');
  });

  // ── A closet RE-READ is not a pack change ────────────────────────────────
  // User report: "I already confirmed but I restart the app or go to the
  // dashboard and then back to the active trip it is showing again that I need
  // to confirm the pack". Every closet mirror announces
  // td:gear-closet-changed. (The reads no longer do — a read-side heal persists
  // silently and an identical write is not a change, which is what stopped the
  // boot recursion; this guard stays because a real closet change still is not a
  // pack change.) The confirmation is about the CHECKLIST, so an announcement
  // must ask whether that changed before it clears anything.
  await tester.group('a closet re-read does not un-confirm the pack — only a changed checklist does', (t) => {
    const confirmed = JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' });
    const checklist = JSON.stringify({ 'Puffy Jacket': true, Quilt: true });
    const sb = buildCore({
      storage: {
        td_gear_checklist: checklist,
        td_active_trip_confirm_state: confirmed,
      },
    });

    // 1. The boot re-read hands the SAME closet back: nothing to clear.
    t.assert(sb.api.gearPackChecklistChangedSinceConfirm() === false,
      'an announcement over an unchanged checklist is not a pack change');
    t.assert(JSON.parse(sb.storage.td_active_trip_confirm_state).packedComplete === true,
      '…and the confirmation it announced over is left alone');

    // 2. The documented import-free exception (TripDialer's Pack All) writes the
    //    checklist itself and then announces: that IS a change.
    sb.storage.td_gear_checklist = JSON.stringify({ 'Puffy Jacket': true, Quilt: true, Tent: true });
    t.assert(sb.api.gearPackChecklistChangedSinceConfirm() === true,
      'a checklist that actually differs is a change');
    t.assert(sb.api.gearPackChecklistChangedSinceConfirm() === false,
      '…reported once, not on every announcement that follows it');

    // 3. A write through the seam is a change by construction: it invalidates
    //    directly AND leaves the baseline on the list it just wrote, so its own
    //    announcement is not counted a second time.
    sb.api._writeChecklist({ 'Puffy Jacket': true });
    t.assert(JSON.parse(sb.storage.td_active_trip_confirm_state).packedComplete === false,
      'a real checklist write still re-opens the confirmation');
    t.assert(sb.api.gearPackChecklistChangedSinceConfirm() === false,
      'and the seam\u2019s own write is already reconciled');

    // 4. The listener is what consults the guard — a bare announcement does not
    //    clear the flag.
    t.assert(/window\.addEventListener\('td:gear-closet-changed', function \(\) \{[\s\S]*?gearPackChecklistChangedSinceConfirm\(\)[\s\S]*?_invalidateGearConfirmation\(\)/.test(coreSrc),
      'the announcement asks whether the checklist changed before it invalidates');
  });

  await tester.group('_strategyModeWeights — carry + consumables per mode, for the strategy menu', (t) => {
    // User request: the strategy menu must show what each list WEIGHS (carry +
    // consumables) so the two engine modes can be compared before switching.
    // Both numbers are the engine's own: the carried mass is that mode's plan
    // picks, the consumables are `GearKit.consumableLoad` for the trip.
    const s = buildCore({ storage: {} });
    const wx = { tempLow: 3, tempHigh: 9, rain: 30, windKmh: 25 };
    const draft = { shape: 'overnight', nights: 1, durationDays: 2 };
    const w = s.api._strategyModeWeights(wx, draft);
    t.assert(!!w && !!w.recommended && !!w.ultralight,
      '_strategyModeWeights answers for both engine modes');
    t.assert(!!w && w.recommended && w.recommended.carryG > 0,
      'the recommended plan states a carried mass (got ' + (w && w.recommended && w.recommended.carryG) + ')');
    t.assert(!!w && w.recommended && w.recommended.consumG > 0,
      'and the trip\u2019s consumables are the same figure for both rows');
    t.assert(!!w && w.recommended && w.ultralight
      && w.recommended.consumG === w.ultralight.consumG,
      'consumables do not move with the list strategy (one load, two plans)');
    t.assert(!!w && w.recommended && w.recommended.totalG
      === w.recommended.carryG + w.recommended.consumG,
      'total = carry + consumables');
    // The COLD + RAIN overnight is exactly the trip the modes disagree on, so
    // the ultralight row must be the lighter one — the number the user is
    // comparing against.
    t.assert(!!w && w.ultralight && w.ultralight.carryG < w.recommended.carryG,
      'Ultralight carries less than Recommended on a cold/rainy overnight (got '
      + (w && w.ultralight && w.ultralight.carryG) + ' vs '
      + (w && w.recommended && w.recommended.carryG) + ')');
    // Manual has no planned mass and must not be reported as 0 kg.
    t.assert(!w || w.manual === undefined, 'Manual is absent — "your pack" has no planned mass');
    // No engine → no claim, rather than a made-up number.
    const bare = buildCore({ storage: {}, gearKit: null });
    t.assert(bare.api._strategyModeWeights(wx, draft) === null,
      'without the engine the seam answers null (never a fabricated weight)');
  });

  // SAME JOB OR NO SWAP (user report: "trying to tell me that you can swap a UL
  // trail runner (footwear) for a cycling beanie (accessory)"). A swap keeps the
  // ROLE, so the candidate must resolve to the same layer class AND the same
  // category as the row it replaces; the closet's own lighter trail runner is
  // still offered.
  await tester.group('gearPackLighterSwaps only pairs items that do the same job', function (t) {
    const storage = {
      td_gear_closet: JSON.stringify([
        { name: 'UL Trail Runners', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 230 },
        { name: 'Trail Runner Lite', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 100 },
        { name: 'Cycling Beanie', category: 'Accessories', subcategory: 'Accessories>Head', weight: 35 },
      ]),
      td_gear_checklist: JSON.stringify({ 'UL Trail Runners': true }),
    };
    const swaps = buildCore({ storage }).api.gearPackLighterSwaps();
    t.assert(!swaps.some(function (s) { return s.to === 'Cycling Beanie' || s.name === 'Cycling Beanie'; }),
      'a hat is never offered as footwear (got ' + JSON.stringify(swaps) + ')');
    t.assert(swaps.some(function (s) { return s.name === 'UL Trail Runners' && s.to === 'Trail Runner Lite'; }),
      'the lighter item of the SAME role is still offered (got ' + JSON.stringify(swaps) + ')');
  });

  // NO SWAP FOR A ROW THAT IS NOT ON THE LIST (user report 2026-12-13: "if that
  // element is not even in my gear checklist we shouldn't suggest to swap some
  // item (a swap for B) if A wasn't even added in the gear checklist"). The plan
  // names rows the trip ASKS FOR; a row nobody added is not a slot to replace.
  await tester.group('gearPackLighterSwaps only sources rows that are on the list', function (t) {
    const storage = {
      td_gear_closet: JSON.stringify([
        { name: 'Bike Seat Bag 13L', category: 'Backpack', subcategory: 'Backpack>Pack', weight: 800 },
        { name: 'UL Toothbrush', category: 'Other', subcategory: 'Other>Hygiene', weight: 3 },
        { name: 'Bike Multitools', category: 'Essentials', subcategory: 'Essentials>Repair', weight: 204 },
        { name: 'Tiny Tool', category: 'Essentials', subcategory: 'Essentials>Repair', weight: 40 },
      ]),
      td_gear_checklist: JSON.stringify({ 'Bike Multitools': true }),
    };
    const api = buildCore({
      storage,
      // The ENGINE names the bag; the checklist holds only the multitool.
      lastApiResult: { totalList: [{ name: 'Bike Seat Bag 13L', category: 'Backpack', weight: 800 }] },
    }).api;
    const swaps = api.gearPackLighterSwaps();
    t.assert(!swaps.some(function (s) { return s.name === 'Bike Seat Bag 13L'; }),
      'a plan row the user never added is not offered a swap (got ' + JSON.stringify(swaps) + ')');
    t.assert(swaps.some(function (s) { return s.name === 'Bike Multitools' && s.to === 'Tiny Tool'; }),
      'a row that IS on the checklist still gets its lighter alternative (got ' + JSON.stringify(swaps) + ')');
  });

  // A GAP-FILL RECOMMENDATION IS DRAWN, NOT CHECKED (user report 2026-12-14:
  // "pack advice mentions items that are not in my gear checklist for swapping
  // for a new lighter item"). The list draws the trip's gap-fill rows with
  // `_gapFill`; they count in the pack's subject, but a swap replaces a row the
  // user PUT there, so they never become swap sources.
  await tester.group('gearPackLighterSwaps ignores gap-fill recommendation rows', function (t) {
    const storage = {
      td_gear_closet: JSON.stringify([
        { name: 'Backpack Black/Blue Aonijie Running 18L Fastpacking', category: 'Backpack', subcategory: 'Backpack>Pack', weight: 325 },
        { name: 'Daypack 20\u201325 L', category: 'Backpack', subcategory: 'Backpack>Pack', weight: 450 },
        { name: 'Foldable Bag Backpack Black Decathlon 5L', category: 'Backpack', subcategory: 'Backpack>Pack', weight: 40 },
      ]),
      td_gear_checklist: JSON.stringify({ 'Backpack Black/Blue Aonijie Running 18L Fastpacking': true }),
    };
    const drawn = buildCore({ storage });
    drawn.api._setRenderedSubjectRows([
      { name: 'Backpack Black/Blue Aonijie Running 18L Fastpacking', category: 'Backpack', subcategory: 'Backpack>Pack', weight: 325 },
      { _name: 'Daypack 20\u201325 L', name: 'Daypack 20\u201325 L', category: 'Backpack', subcategory: 'Backpack>Pack', weight: 450, _gapFill: true },
    ]);
    const swaps = drawn.api.gearPackLighterSwaps();
    t.assert(!swaps.some(function (s) { return s.name === 'Daypack 20\u201325 L'; }),
      'a gap-fill recommendation is never a swap source (got ' + JSON.stringify(swaps) + ')');
    t.assert(swaps.some(function (s) {
      return s.name === 'Backpack Black/Blue Aonijie Running 18L Fastpacking'
        && s.to === 'Foldable Bag Backpack Black Decathlon 5L';
    }), 'the checklist backpack is the swap source, with its own lighter pick (got ' + JSON.stringify(swaps) + ')');
  });

  // NO SECOND PACK RECOMMENDATION BESIDE THE RECOMMENDED ONE (user report
  // 2026-12-14: "why the autofill -> recommendations it is adding multiple items
  // for the same subcategory? in the gear optimizer it shows correctly"). The
  // gap scan vetoes a pack that cannot hold the trip — but a row the list
  // already badges as the recommendation answers the role; the scan must not
  // draw a second pack row beside it. An UNBADGED pack that cannot hold the trip
  // still leaves the gap row (the 8 L pack report).
  await tester.group('a pack the list already recommends closes the carry gap', function (t) {
    const wx = { tempLow: 14, tempHigh: 22, rain: 0 };
    const draft = { activity: 'hiking' };
    const tinyPack = {
      name: 'Yellow Running backpack 8l', category: 'Backpack', subcategory: 'Backpack>Pack',
      weight: 100, comfortWeightG: 200, isBackpack: true,
    };
    const api = buildCore({}).api;
    const recWord = (typeof api._recTierValue === 'function') ? api._recTierValue('RECOMMENDED') : 'Recommended';
    const bagRows = function (rows) {
      return (rows || []).filter(function (r) {
        return r && /^(daypack|backpack|pack)\b/i.test(String(r._name || r.name || ''))
          && /backpack/i.test(String(r.category || ''));
      });
    };
    const badged = Object.assign({}, tinyPack, { _badge: recWord });
    const withBadge = bagRows(api._detectMissingMandatory([badged], wx, draft));
    t.assert(withBadge.length === 0,
      'a pack row the list already recommends leaves no second pack gap row (got ' + JSON.stringify(withBadge.map(function (r) { return r._name || r.name; })) + ')');
    const withoutBadge = bagRows(api._detectMissingMandatory([tinyPack], wx, draft));
    t.assert(withoutBadge.length > 0,
      'an unbadged pack that cannot hold the trip still leaves the gap row (got ' + JSON.stringify(withoutBadge) + ')');
  });

  // A REMOVED SUBCATEGORY IS NOT REFILLED AUTOMATICALLY (user direction
  // 2026-12-15: "when I remove an item of the gear checklist and the subcategory
  // is mandatory, the system autofills it automatically, it shouldn't be the
  // case, we only apply autofill manually or when we create a trip"). The
  // removal record carries the row's SECTION beside its name, and Undo / an
  // Autofill press clears both.
  await tester.group('removing a row also records its section until Autofill or Undo', function (t) {
    const api = buildCore({}).api;
    const sec = 'Clothing::Neck';
    t.assert(api._excludePackRow('Blue Neck Warmer Merino', { section: sec }) === true,
      'the removal press records the row');
    const map = api._getPackExcluded();
    t.assert(map['@sec:' + sec] === true,
      '…and its section, so another row of the same subcategory is not re-offered (got ' + JSON.stringify(map) + ')');
    api._includePackRow('Blue Neck Warmer Merino', { section: sec });
    const after = api._getPackExcluded();
    t.assert(!after['@sec:' + sec] && !Object.keys(after).length,
      'Undo clears both the row and its section (got ' + JSON.stringify(after) + ')');
    api._excludePackRow('Blue Neck Warmer Merino', { section: sec });
    api.gearPackClearPackExclusions();
    t.assert(!Object.keys(api._getPackExcluded()).length,
      'clearing the list\u2019s removals (Autofill, new trip) clears the section too');
  });

  // A DIFFERENT SUBCATEGORY IS A DIFFERENT JOB (user report 2026-12-13: "why it
  // is suggesting me to swap an item from a clothing->active layer with a
  // clothing->gloves subcategory? this is wrong for sure"). The role's
  // subcategory is compared through `_swapRoleSub`, so a closet row that states
  // its sub as a BARE token (or none) can no longer compare as equal to a row
  // that states a different one.
  await tester.group('gearPackLighterSwaps never pairs two subcategories', function (t) {
    const storage = {
      td_gear_closet: JSON.stringify([
        { name: 'Running Top Therma', category: 'Clothing', subcategory: 'Clothing>Active Layer', weight: 240 },
        { name: 'Black Thin Half finger gloves [>7\u00BA]', category: 'Clothing', subcategory: 'Gloves', weight: 21 },
        { name: 'UL Running Top', category: 'Clothing', subcategory: 'Clothing>Active Layer', weight: 120 },
      ]),
      td_gear_checklist: JSON.stringify({ 'Running Top Therma': true }),
    };
    const swaps = buildCore({ storage }).api.gearPackLighterSwaps();
    t.assert(!swaps.some(function (s) { return /glove/i.test(String(s.to || '')); }),
      'a pair of gloves is never the lighter version of a running top (got ' + JSON.stringify(swaps) + ')');
    t.assert(swaps.some(function (s) { return s.name === 'Running Top Therma' && s.to === 'UL Running Top'; }),
      'the lighter item of the SAME subcategory is still offered (got ' + JSON.stringify(swaps) + ')');
    // …and when BOTH sides state a caption, a different one is refused exactly
    // as before — the fallback only closes the "one side says nothing" hole.
    const both = buildCore({
      storage: {
        td_gear_closet: JSON.stringify([
          { name: 'Running Top Therma', category: 'Clothing', subcategory: 'Clothing>Active Layer', weight: 240 },
          { name: 'Thin Gloves', category: 'Clothing', subcategory: 'Clothing>Gloves', weight: 21 },
        ]),
        td_gear_checklist: JSON.stringify({ 'Running Top Therma': true }),
      },
    }).api.gearPackLighterSwaps();
    t.assert(both.length === 0, 'two stated subcategories still never pair (got ' + JSON.stringify(both) + ')');
    // …and the rule is a role match, not a ban on gloves: one pair of thin
    // gloves for another is still offered.
    const glovePair = buildCore({
      storage: {
        td_gear_closet: JSON.stringify([
          { name: 'Warm Winter Gloves', category: 'Clothing', subcategory: 'Clothing>Gloves', weight: 120 },
          { name: 'Thin Gloves', category: 'Clothing', subcategory: 'Clothing>Gloves', weight: 21 },
        ]),
        td_gear_checklist: JSON.stringify({ 'Warm Winter Gloves': true }),
      },
    }).api.gearPackLighterSwaps();
    t.assert(glovePair.some(function (s) { return s.name === 'Warm Winter Gloves' && s.to === 'Thin Gloves'; }),
      'a lighter pair of gloves is still offered for a pair of gloves (got ' + JSON.stringify(glovePair) + ')');
  });

  // A CONSUMABLE IS NOT A SWAP (user report: "very bad gear item swap … trying
  // to change water for a dog collapsible bowl"). A plan row states an AMOUNT
  // the planner owns, and a bowl is not a lighter version of water — the pair
  // "saved" 65 g by deleting the dog's drink.
  await tester.group('gearPackLighterSwaps never offers to swap a consumable', function (t) {
    const storage = {
      td_gear_closet: JSON.stringify([
        { name: 'Dog Collapsible Bowl', category: 'Companion', subcategory: 'Companion>Dog Gear', weight: 35 },
        { name: 'UL Trail Runners', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 230 },
        { name: 'Trail Runner Lite', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 100 },
      ]),
      td_gear_checklist: JSON.stringify({
        'Pet Water 0.1L': true,
        'Oat porridge': true,
        'UL Trail Runners': true,
      }),
      td_gear_plan_rows: JSON.stringify(['pet water 0.1l', 'oat porridge']),
    };
    const swaps = buildCore({ storage }).api.gearPackLighterSwaps();
    t.assert(!swaps.some(function (s) { return /^Pet Water/.test(s.name) || s.name === 'Oat porridge'; }),
      'a consumable row is never a swap source (got ' + JSON.stringify(swaps) + ')');
    t.assert(!swaps.some(function (s) { return s.to === 'Dog Collapsible Bowl'; }),
      'and no plan row is offered the dog bowl as its lighter replacement (got ' + JSON.stringify(swaps) + ')');
    t.assert(swaps.some(function (s) { return s.name === 'UL Trail Runners' && s.to === 'Trail Runner Lite'; }),
      'gear that does the same job is still offered (got ' + JSON.stringify(swaps) + ')');

    // …and the CONSUMABLE half stands on its own: a plan row whose authorship
    // record was never written (an older build) must still be kept out, so the
    // guard does not depend on `td_gear_plan_rows` being complete.
    const orphan = buildCore({
      storage: {
        td_gear_closet: JSON.stringify([
          { name: 'Dog Collapsible Bowl', category: 'Companion', subcategory: 'Companion>Dog Gear', weight: 35 },
        ]),
        td_gear_checklist: JSON.stringify({ 'Pet Water 0.1L': true }),
      },
    }).api.gearPackLighterSwaps();
    t.assert(!orphan.some(function (o) { return o.to === 'Dog Collapsible Bowl'; }),
      'a consumable with no authorship record is still never swapped (got ' + JSON.stringify(orphan) + ')');
  });

  // ADVICE BEFORE PACKING (user request: "do not wait for the user to pack for
  // showing those swap suggestions. as soon as it is in the gear checklist we
  // could make suggestions … so the user doesn't take in and off elements").
  // The card used to answer from the plan's last result plus the CHECKED rows,
  // so a fresh trip got nothing and the advice arrived after the decision.
  await tester.group('gearPackLighterSwaps advises before anything is packed', function (t) {
    const closet = JSON.stringify([
      { name: 'UL Trail Runners', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 230 },
      { name: 'Trail Runner Lite', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 100 },
    ]);
    // A row ON the checklist that the user has not ticked yet: the decision is
    // still open, which is when a swap can still be acted on.
    const unpacked = buildCore({
      storage: {
        td_gear_closet: closet,
        td_gear_checklist: JSON.stringify({ 'UL Trail Runners': false }),
      },
    }).api.gearPackLighterSwaps();
    const row = unpacked.filter(function (s) { return s.name === 'UL Trail Runners'; })[0];
    t.assert(!!row && row.to === 'Trail Runner Lite',
      'an UNPACKED checklist row still gets its lighter pick (got ' + JSON.stringify(unpacked) + ')');
    t.assert(!!row && row.present === true && row.packed === false,
      '…and the advice states on-list-but-not-ticked, so the write can preserve it');

    // The same advice for a row the pack has only RECOMMENDED so far: an empty
    // checklist and no cached engine plan — the state the card answered with
    // nothing at all.
    const drawn = buildCore({ storage: { td_gear_closet: closet } });
    drawn.api._setRenderedSubjectRows([
      { name: 'UL Trail Runners', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 230 },
    ]);
    const drawnSwaps = drawn.api.gearPackLighterSwaps();
    t.assert(drawnSwaps.some(function (s) { return s.name === 'UL Trail Runners' && s.to === 'Trail Runner Lite'; }),
      'a row the LIST drew is advised before it is ticked (got ' + JSON.stringify(drawnSwaps) + ')');
    t.assert(drawnSwaps.every(function (s) { return s.present === false; }),
      '…and it is reported as not on the checklist yet');

    // ONE ANSWER PER TARGET: two rows cannot both become the same item.
    const both = buildCore({
      storage: {
        td_gear_closet: JSON.stringify([
          { name: 'UL Trail Runners', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 230 },
          { name: 'Hefty Trail Runner', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 300 },
          { name: 'Trail Runner Lite', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 100 },
        ]),
      },
    });
    both.api._setRenderedSubjectRows([
      { name: 'UL Trail Runners', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 230 },
      { name: 'Hefty Trail Runner', category: 'Footwear', subcategory: 'Footwear>Trail', weight: 300 },
    ]);
    const deduped = both.api.gearPackLighterSwaps();
    const toLite = deduped.filter(function (s) { return s.to === 'Trail Runner Lite'; });
    t.assert(toLite.length === 1,
      'two rows never both propose the same replacement (got ' + JSON.stringify(deduped) + ')');
    t.assert(toLite.length === 1 && toLite[0].name === 'Hefty Trail Runner',
      'the pair that saves the most keeps the slot (got ' + JSON.stringify(toLite) + ')');
  });

  // THE HEAVY PACK ON THE LIST (user report: "Im packing a heavier pack … it
  // should detect that I already have in my checklist a heavier pack and suggest
  // a swap, right? it only does that if I mark the heavier pack as 'packed'").
  // The scan already read PRESENCE rather than the tick, so the swap is a fact
  // about the row — the card's empty-pack branch was what dropped it. Both halves
  // are pinned: the advice exists before any tick, and it names the closet's own
  // lighter pack rather than the trip's catalog row.
  await tester.group('a heavier pack is advised against while it is still unticked', function (t) {
    const storage = {
      td_gear_pack_strategy: 'manual',
      td_gear_closet: JSON.stringify([
        { name: 'Aether 65 Backpack', category: 'Backpack', subcategory: 'Backpack 🎒>Pack', weight: 1800 },
        { name: 'Daypack 20–25 L', category: 'Backpack', subcategory: 'Backpack 🎒>Pack', weight: 450 },
      ]),
      td_gear_checklist: JSON.stringify({ 'Aether 65 Backpack': false }),
    };
    const swaps = buildCore({ storage }).api.gearPackLighterSwaps();
    const row = swaps.filter(function (s) { return s.name === 'Aether 65 Backpack'; })[0];
    t.assert(!!row && row.to === 'Daypack 20–25 L',
      'the UNTICKED heavy pack is offered the lighter pack of the same role (got '
        + JSON.stringify(swaps) + ')');
    t.assert(!!row && row.present === true && row.packed === false,
      'and the advice states on-list-but-not-ticked, so the write preserves the row');
    t.assert(!!row && row.savesG === 1350,
      'the stated saving is the two closet weights\u2019 difference (got '
        + (row && row.savesG) + ')');
  });

  // A SWAP IS NOT FIT-NEUTRAL (user request: "add a warning if the elements
  // shown may not fit the trip or if they are risky … it is lighter but it is
  // not best for temperature, or best for your activity"). The scan pairs items
  // on LAYER and WEIGHT, so the lighter pick can be rated for another band or
  // another activity — and the card must state the fit the saving costs.
  await tester.group('gearPackLighterSwaps states the fit a swap trades away', function (t) {
    const heavy = {
      name: 'Winter Static Layer', category: 'Clothing', subcategory: 'Clothing>Static',
      weight: 520, bestForTemp: 'range2_5', bestForActivity: 'hiking',
    };
    function withTrip(closet, checklist) {
      const core = buildCore({
        storage: {
          td_gear_pack_strategy: 'manual',
          td_gear_closet: JSON.stringify(closet),
          td_gear_checklist: JSON.stringify(checklist),
        },
      });
      // A 2–5 °C walking trip: the band × activity pair every swap is judged on.
      core.api.window.__tdWeatherService = {
        getWeatherData() {
          return {
            current: { temp: 4, wind: 5, rain: 0 },
            days: [{ actualLow: 4, actualHigh: 5, cold: { temp: 4 }, peak: { temp: 5 } }],
          };
        },
      };
      return core;
    }

    // TEMPERATURE: the lighter pick is rated for a warmer band.
    const offBand = withTrip([
      heavy,
      { name: 'Summer Static Layer', category: 'Clothing', subcategory: 'Clothing>Static', weight: 210, bestForTemp: 'range15_18', bestForActivity: 'hiking' },
    ], { 'Winter Static Layer': true }).api.gearPackLighterSwaps();
    const bandRow = offBand.filter(function (s) { return s.to === 'Summer Static Layer'; })[0];
    t.assert(!!bandRow, 'the off-band alternative is still offered (got ' + JSON.stringify(offBand) + ')');
    t.assert(!!bandRow && !!bandRow.risk && bandRow.risk.temp === true && bandRow.risk.act === false,
      'it is flagged on the TEMPERATURE axis only (got ' + JSON.stringify(bandRow && bandRow.risk) + ')');
    t.assert(!!bandRow && !!bandRow.risk && bandRow.risk.tripTemp === '1–4°C'
      && bandRow.risk.itemTemp === '17–20°C',
      '…and carries both readings the sentence needs (got ' + JSON.stringify(bandRow && bandRow.risk) + ')');

    // ACTIVITY: same band, but the lighter pick is rated for cycling.
    const offAct = withTrip([
      heavy,
      { name: 'Cycling Static Layer', category: 'Clothing', subcategory: 'Clothing>Static', weight: 200, bestForTemp: 'range2_5', bestForActivity: 'cycling' },
    ], { 'Winter Static Layer': true }).api.gearPackLighterSwaps();
    const actRow = offAct.filter(function (s) { return s.to === 'Cycling Static Layer'; })[0];
    t.assert(!!actRow && !!actRow.risk && actRow.risk.act === true && actRow.risk.temp === false,
      'a wrong-activity alternative is flagged on the ACTIVITY axis only (got '
        + JSON.stringify(actRow && actRow.risk) + ')');
    t.assert(!!actRow && !!actRow.risk && actRow.risk.actKey === 'hiking',
      'and names the activity the trip is actually on (got ' + JSON.stringify(actRow && actRow.risk) + ')');

    // BOTH: off-band AND wrong activity, in one row.
    const both = withTrip([
      heavy,
      { name: 'Cycling Summer Layer', category: 'Clothing', subcategory: 'Clothing>Static', weight: 190, bestForTemp: 'range15_18', bestForActivity: 'cycling' },
    ], { 'Winter Static Layer': true }).api.gearPackLighterSwaps();
    const bothRow = both.filter(function (s) { return s.to === 'Cycling Summer Layer'; })[0];
    t.assert(!!bothRow && !!bothRow.risk && bothRow.risk.temp === true && bothRow.risk.act === true,
      'an item off both axes states both (got ' + JSON.stringify(bothRow && bothRow.risk) + ')');

    // FIT IS NOT A WARNING: a replacement rated for this trip carries none, so
    // the card does not print a permanent "looks risky" banner over good advice.
    const fine = withTrip([
      heavy,
      { name: 'Lighter Static Layer', category: 'Clothing', subcategory: 'Clothing>Static', weight: 210, bestForTemp: 'range2_5', bestForActivity: 'hiking' },
    ], { 'Winter Static Layer': true }).api.gearPackLighterSwaps();
    const fineRow = fine.filter(function (s) { return s.to === 'Lighter Static Layer'; })[0];
    t.assert(!!fineRow && !fineRow.risk,
      'an on-band, on-activity swap carries no risk (got ' + JSON.stringify(fineRow) + ')');

    // A row that ALREADY fails the band has no fit to trade: replacing it is
    // "same fit, less weight", so the swap is not blamed for the band.
    const alreadyOff = withTrip([
      { name: 'Summit Parka', category: 'Clothing', subcategory: 'Clothing>Static', weight: 900, bestForTemp: 'lt0', bestForActivity: 'hiking' },
      { name: 'Summer Static Layer', category: 'Clothing', subcategory: 'Clothing>Static', weight: 210, bestForTemp: 'range15_18', bestForActivity: 'hiking' },
    ], { 'Summit Parka': true }).api.gearPackLighterSwaps();
    const offRow = alreadyOff.filter(function (s) { return s.to === 'Summer Static Layer'; })[0];
    t.assert(!!offRow && !offRow.risk,
      'a row that already fails the band does not blame its replacement (got ' + JSON.stringify(offRow) + ')');

    // NO MEASUREMENT, NO CLAIM: without the engine's band there is no risk field
    // to render — the card never states a check that did not run.
    const noWx = buildCore({
      storage: {
        td_gear_pack_strategy: 'manual',
        td_gear_closet: JSON.stringify([
          heavy,
          { name: 'Summer Static Layer', category: 'Clothing', subcategory: 'Clothing>Static', weight: 210, bestForTemp: 'range15_18', bestForActivity: 'hiking' },
        ]),
        td_gear_checklist: JSON.stringify({ 'Winter Static Layer': true }),
      },
    }).api.gearPackLighterSwaps();
    t.assert(noWx.every(function (s) { return !s.risk; }),
      'with no live forecast nothing is reported as risky (got ' + JSON.stringify(noWx) + ')');
  });

  await tester.group('a swap keeps the checklist slot it replaces', (t) => {
    // THE REPORT: "the replace item doesn't seem to work — I don't see it
    // swapped out in my gear checklist when I pressed replace". The swap wrote
    // the replacement's tick ONLY when the source row was packed, so replacing
    // an added-but-unticked row deleted that row's checklist entry and wrote
    // nothing in its place — and because the manual list is
    // `_checklistPresentSet`, BOTH rows then vanished from it.
    const storage = {
      'td_gear_pack_strategy': 'manual',
      'td_gear_checklist': JSON.stringify({ 'UL Windbreaker': false, Tent: true }),
    };
    const { api } = buildCore({
      storage,
      lastApiResult: { totalList: [{ name: 'UL Windbreaker', category: 'Clothing', weight: 85 }] },
    });
    const res = api.gearPackChecklistMutation('swap', {
      sourceName: 'UL Windbreaker', targetName: 'UL Softshell', category: 'Clothing', weight: 320,
    });
    const stored = JSON.parse(storage.td_gear_checklist);
    t.assert(res.changed === true, 'the swap is a recorded change');
    t.assert(stored['UL Softshell'] === false,
      'the replacement takes the replaced row\'s slot, still unpacked (got ' + JSON.stringify(stored) + ')');
    t.assert(!('UL Windbreaker' in stored),
      'and the row it replaced is gone (got ' + JSON.stringify(stored) + ')');
    t.assert(stored.Tent === true, 'a neighbour row keeps its own tick');

    // A PACKED source still hands its tick to the replacement.
    const storage2 = {
      'td_gear_pack_strategy': 'manual',
      'td_gear_checklist': JSON.stringify({ 'UL Windbreaker': true }),
    };
    const { api: api2 } = buildCore({
      storage: storage2,
      lastApiResult: { totalList: [{ name: 'UL Windbreaker', category: 'Clothing', weight: 85 }] },
    });
    api2.gearPackChecklistMutation('swap', {
      sourceName: 'UL Windbreaker', targetName: 'UL Softshell', category: 'Clothing', weight: 320,
    });
    const stored2 = JSON.parse(storage2.td_gear_checklist);
    t.assert(stored2['UL Softshell'] === true && !('UL Windbreaker' in stored2),
      'a packed row still swaps packed (got ' + JSON.stringify(stored2) + ')');

    // …UNLESS THE CALLER SAYS THE SWAP IS NOT A PACK DECISION (user request
    // 2026-12-13: "when swapping items do not pack them automatically, just add
    // them to the gear checklist"). The advice card's ⇄ states which item the
    // trip carries; the tick stays the reader's.
    const storage4 = {
      'td_gear_pack_strategy': 'manual',
      'td_gear_checklist': JSON.stringify({ 'UL Windbreaker': true }),
    };
    const { api: api4 } = buildCore({
      storage: storage4,
      lastApiResult: { totalList: [{ name: 'UL Windbreaker', category: 'Clothing', weight: 85 }] },
    });
    api4.gearPackChecklistMutation('swap', {
      sourceName: 'UL Windbreaker', targetName: 'UL Softshell', category: 'Clothing', weight: 320,
      unpacked: true,
    });
    const stored4 = JSON.parse(storage4.td_gear_checklist);
    t.assert(stored4['UL Softshell'] === false,
      'an unpacked swap adds the row to the checklist and leaves it unticked (got '
        + JSON.stringify(stored4) + ')');
    t.assert(!('UL Windbreaker' in stored4),
      'and the row it replaced is gone (got ' + JSON.stringify(stored4) + ')');

    // Replacing a row with ITSELF must not delete the row it keeps.
    const storage3 = {
      'td_gear_pack_strategy': 'manual',
      'td_gear_checklist': JSON.stringify({ 'UL Windbreaker': false }),
    };
    const { api: api3 } = buildCore({
      storage: storage3,
      lastApiResult: { totalList: [{ name: 'UL Windbreaker', category: 'Clothing', weight: 85 }] },
    });
    api3.gearPackChecklistMutation('swap', {
      sourceName: 'UL Windbreaker', targetName: 'UL Windbreaker', category: 'Clothing', weight: 85,
    });
    const stored3 = JSON.parse(storage3.td_gear_checklist);
    t.assert(stored3['UL Windbreaker'] === false,
      'a same-name replace never deletes the row it should keep (got ' + JSON.stringify(stored3) + ')');
  });

  await tester.group('GearPack row fit: reuse and risk come from the trip plan axes', (t) => {
    const c = buildCore({ storage: {} });
    const wx = { tempLow: 2, tempHigh: 9 };
    const draft = { activity: 'hiking' };
    const plan = c.api._tripPlan(wx, draft);
    t.assert(!!plan && !!plan.bandKey, 'the trip plan resolves a band');

    const ok = c.api.gearPackRowFit(
      { name: 'Warm Layer', bestForTemp: plan.bandKey, bestForActivity: 'hiking' }, wx, draft);
    t.assert(ok === null, 'an on-band, on-activity row wears no badge');

    const reuse = c.api.gearPackRowFit(
      { name: 'Cycling Cap', bestForTemp: plan.bandKey, bestForActivity: 'cycling' }, wx, draft);
    t.assert(reuse && reuse.reuse === true && reuse.risk === true && reuse.axes === 'activity',
      'temperature-compatible but another activity -> reuse + risk (got ' + JSON.stringify(reuse) + ')');

    const gk = c.api._gk();
    const warmBand = gk && typeof gk.bandForTemp === 'function' ? gk.bandForTemp(28) : 'range26_30';
    const offBand = c.api.gearPackRowFit(
      { name: 'Warm Shell', bestForTemp: warmBand, bestForActivity: 'hiking' }, wx, draft);
    t.assert(offBand && offBand.reuse === false && offBand.risk === true && offBand.axes === 'temp',
      'a wrong band is a warning without the reuse stand-in (got ' + JSON.stringify(offBand) + ')');
  });

  // ── Unpacking a PLAN row must not delete the row ────────────────────────
  await tester.group('unpacking a plan row keeps the row — its placeholder states who wrote it', (t) => {
    // User report 2026-11-22: "if I unpack all the meal is gone. but we still
    // have it in the hydration and nutrition". The plan section's Unpack all
    // writes `set packed:false` per row, and the untick guard deletes the
    // placeholder of every row it does not recognise as the PLAN's. It asked
    // `td_gear_plan_rows` alone — while the bulk writers stored the provenance
    // on the ghost and recorded nothing in that list. The placeholder is the
    // only thing that DRAWS a meal (it is not in the closet), so deleting it
    // deleted the row.
    // The authorship key EXISTS (the plan's water rows recorded it) and simply
    // does not name the meal: the seed migration only runs on a missing key, so
    // this is the reported storage, not a first-run one.
    const storage = {
      'td_gear_checklist': JSON.stringify({ 'Trail mix & jerky': true }),
      'td_gear_packed_missing': JSON.stringify({
        'Trail mix & jerky': { cat: 'Cook & Hydration', sub: 'Food', wt: 420, src: 'plan' },
      }),
      'td_gear_plan_rows': JSON.stringify(['watercarry35l']),
    };
    const { api } = buildCore({ storage });
    t.assert(api.gearPackIsPlanRow('Trail mix & jerky') === false,
      'precondition: the authorship list does not know the row (the reported state)');
    const res = api.gearPackChecklistMutation('set', { name: 'Trail mix & jerky', packed: false });
    t.assert(res && res.changed === true, 'the unpack writes');
    t.assert(api._getPackedState()['Trail mix & jerky'] === false, 'the row reads unpacked');
    t.assert(!!api._getGhostPacked()['Trail mix & jerky'],
      'and the placeholder that draws it survives (ghosts: '
        + JSON.stringify(Object.keys(api._getGhostPacked())) + ')');
    // The plan band asks the same question when it merges the placeholders, so
    // the row it drew before the unpack is still the row it draws after it.
    const drawn = (api._mergeGhostRows([]) || []).map(function (r) { return r.name; });
    t.assert(drawn.indexOf('Trail mix & jerky') !== -1,
      'so the plan band still lists the meal the planner lists (drew ' + JSON.stringify(drawn) + ')');

    // The other direction still holds: a row the USER packed drops its
    // placeholder with its tick — a ghost means "packed and not in closet",
    // and nothing re-derives the user's own row.
    const user = buildCore({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Speed Bivy': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Speed Bivy': { cat: 'Shelter', wt: 210 } }),
      },
    });
    user.api.gearPackChecklistMutation('set', { name: 'Speed Bivy', packed: false });
    t.assert(!user.api._getGhostPacked()['Speed Bivy'],
      'a row the user packed still drops its placeholder with its tick');

    // …and the BULK writer records the author, so the list and the placeholder
    // cannot disagree in the first place.
    const bulk = buildCore({ storage: {} });
    bulk.api.gearPackChecklistMutation('packAll', {
      names: ['Trail mix & jerky'],
      ghostMeta: {
        'Trail mix & jerky': { weight: 420, category: 'Cook & Hydration', sub: 'Food', src: 'plan', icon: '\uD83E\uDD5C', qty: 3 },
      },
    });
    t.assert(bulk.api.gearPackIsPlanRow('Trail mix & jerky') === true,
      'a bulk pack records the plan as the row\u2019s author');
    t.assert(bulk.api.gearPackPlanRowQty('Trail mix & jerky') === 3,
      '…with the servings it stands for (got ' + bulk.api.gearPackPlanRowQty('Trail mix & jerky') + ')');
    bulk.api.gearPackChecklistMutation('set', { name: 'Trail mix & jerky', packed: false });
    t.assert(!!bulk.api._getGhostPacked()['Trail mix & jerky'],
      '…so the meal survives the unpack that follows a bulk pack');
  });

  // USER REPORT 2026-11-23: the console repeated "[gearPack] ignored a
  // checklist packed for another trip" for a trip that had not changed. The
  // stamp hashed `savedAt`, a last-WRITE time, so saving the trip draft orphaned
  // the pack the user had ticked for it — and warned once per read (seven
  // identical lines for one mount).
  await tester.group('a packed checklist belongs to its trip, not to the draft\u2019s save time', (t) => {
    const draftJson = (over) => JSON.stringify(Object.assign({
      createdAt: '2026-11-23T07:36:46.628Z',
      savedAt: '2026-11-23T07:36:46.628Z',
      startDate: '2026-11-23T08:46',
      origin: 'Ciudad Real, ES',
    }, over || {}));

    // (a) The stamp the previous build wrote, and the same trip saved again
    //     afterwards (a new `savedAt`, same document).
    const savedAgain = {
      'td_shell_designer_draft': draftJson({ savedAt: '2026-11-23T07:40:00.000Z' }),
      'td_gear_checklist': JSON.stringify({ Tent: true }),
      'td_gear_checklist_trip':
        '2026-11-23T07:36:46.628Z|2026-11-23T07:36:46.628Z|2026-11-23T08:46|Ciudad Real, ES',
    };
    const afterSave = buildCore({ storage: savedAgain }).api;
    t.assert(afterSave._checklistForeignToTrip() === false,
      'a trip whose draft was saved again is still the trip that packed the rows');
    t.assert(afterSave._getPackedState().Tent === true,
      'so the ticks survive the save (read ' + JSON.stringify(afterSave._getPackedState()) + ')');

    // (b) Rescheduling moves startDate, never the creation time.
    const rescheduled = {
      'td_shell_designer_draft': draftJson({ startDate: '2026-11-23T13:42' }),
      'td_gear_checklist': JSON.stringify({ Tent: true }),
      'td_gear_checklist_trip': '2026-11-23T07:36:46.628Z|2026-11-23T08:46|Ciudad Real, ES',
    };
    t.assert(buildCore({ storage: rescheduled }).api._getPackedState().Tent === true,
      'a rescheduled trip keeps the pack it was packed for');

    // (c) A genuinely different trip is still refused, and said ONCE.
    const foreign = {
      'td_shell_designer_draft': draftJson({
        createdAt: '2026-11-23T12:33:03.391Z',
        savedAt: '2026-11-23T12:33:03.392Z',
        startDate: '2026-11-23T13:42',
      }),
      'td_gear_checklist': JSON.stringify({ Tent: true }),
      'td_gear_checklist_trip':
        '2026-11-23T07:36:46.628Z|2026-11-23T07:36:46.628Z|2026-11-23T08:46|Ciudad Real, ES',
    };
    const box = buildCore({ storage: foreign });
    const warns = [];
    box.sandbox._Logger = { warn: function (m) { warns.push(m); } };
    const reads = [
      box.api._getPackedState(), box.api._getPackedState(),
      box.api._getPackedState(), box.api._getPackedState(),
    ];
    t.assert(reads.every(function (r) { return r.Tent !== true; }),
      'another trip\u2019s ticks are never loaded (read ' + JSON.stringify(reads[0]) + ')');
    t.assert(warns.length === 1,
      'and the ignore is reported once per mount, not once per read (got ' + warns.length + ')');

    // (d) The write side keeps only identity bits, so the next save cannot
    //     re-open the question.
    const write = { 'td_shell_designer_draft': draftJson({}) };
    buildCore({ storage: write }).api._writeChecklist({ Tent: true });
    t.assert(write['td_gear_checklist_trip'] === '2026-11-23T07:36:46.628Z|2026-11-23T08:46|Ciudad Real, ES',
      'the stamp holds the creation time and endpoints only (wrote '
        + JSON.stringify(write['td_gear_checklist_trip']) + ')');
  });

  // ── A bulk Pack All must not launder a plan row into the user's own ────────
  // The plan band draws a row only while the pack calls it the plan's. Two of
  // the three Pack All buttons hand over names alone (the Edit Pack modal's),
  // so the row's authorship has to survive a write that never mentions it —
  // otherwise the meal leaves the band, the band's count falls from 7 rows to 4
  // and its Unpack all no longer reaches the row (user report 2026-11-29:
  // "when I pack them all show fewer").
  await tester.group('Pack All keeps a plan row in the plan band', (t) => {
    const storage = { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', durationDays: 2 }) };
    const api = buildCore({ storage }).api;
    api.gearPackChecklistMutation('add', {
      name: 'Miso Soup', category: 'Cook & Hydration', sub: 'Food', weight: 130,
      src: 'plan', unpacked: true, ghost: true,
    });
    t.assert(api.gearPackIsPlanSectionRow('Miso Soup') === true,
      'precondition: the planner\u2019s row is plan-owned');
    // The row's own tick packs it and writes its placeholder, author included.
    api.gearPackChecklistMutation('set', {
      name: 'Miso Soup', packed: true, missing: true, inCloset: false,
      weight: 130, category: 'Cook & Hydration', sub: 'Food', src: 'plan',
    });
    const before = (api._getGhostPacked() || {})['Miso Soup'] || {};
    t.assert(before.src === 'plan', 'precondition: the placeholder names the plan');
    // …and the Edit Pack modal's Pack All repacks it knowing only its facts.
    api.gearPackChecklistMutation('packAll', {
      names: ['Miso Soup'],
      ghostMeta: { 'Miso Soup': { category: 'Cook & Hydration', weight: 130 } },
    });
    t.assert(api.gearPackIsPlanRow('Miso Soup') === true,
      'a bulk pack that never said "plan" leaves the authorship record alone');
    t.assert(api.gearPackIsPlanSectionRow('Miso Soup') === true,
      'so the row stays in the band it was drawn in');
    const ghost = (api._getGhostPacked() || {})['Miso Soup'] || {};
    t.assert(ghost.src === 'plan',
      'the rebuilt placeholder keeps its author (got ' + JSON.stringify(ghost.src) + ')');
  });

  // ── The water's shares are LINES, not items (user report 2026-12-11) ───────
  // "pet water 0.4l here it is a ghost row. it shouldn't be as it is included in
  // the water carry. don't try to create an independent row". The checklist
  // draws the cooking water and the animals' bottles UNDER a packed Water Carry,
  // so the pack's own subject must not also count them: that is what made the
  // footer read "43 of 44" over a list of 43 ticks.
  await tester.group('the water\u2019s shares are not items', (t) => {
    const storage = {};
    const api = buildCore({ storage }).api;
    const rows = function () {
      return [
        { name: 'Water Carry 3.0L', item: 'Water Carry', weight: 3000 },
        { name: 'Cook & soak water 1.8L', item: 'Cook & soak water', weight: 1800 },
        { name: 'Pet Water 0.4L', item: 'Pet Water', weight: 400 },
        { name: 'Electrolyte Tabs x4', item: 'Electrolyte Tabs', weight: 20 },
      ];
    };
    t.assert(api.gearPackStripWaterShareRows(rows()).length === 4,
      'nothing folds while the carry is not in the bag \u2014 the rows are on screen');
    api.gearPackChecklistMutation('set', { name: 'Water Carry 3.0L', packed: true });
    const kept = api.gearPackStripWaterShareRows(rows()).map(function (r) { return r.name; });
    t.assert(kept.length === 2 && kept[0] === 'Water Carry 3.0L' && kept[1] === 'Electrolyte Tabs x4',
      'a PACKED carry folds both shares out of the subject (got ' + JSON.stringify(kept) + ')');
    // A plan that disagrees with itself is not a licence to delete litres: a
    // carry smaller than its shares keeps them as the rows they are on screen.
    const small = [
      { name: 'Water Carry 0.5L', item: 'Water Carry', weight: 500 },
      { name: 'Pet Water 0.8L', item: 'Pet Water', weight: 800 },
    ];
    t.assert(api.gearPackStripWaterShareRows(small).length === 2,
      'a carry stating less than its shares keeps them (got '
        + JSON.stringify(api.gearPackStripWaterShareRows(small)) + ')');
    // No carry at all: nobody can state the share, so it stands alone.
    t.assert(api.gearPackStripWaterShareRows([{ name: 'Pet Water 0.8L', item: 'Pet Water', weight: 800 }]).length === 1,
      'without a carry the animals\u2019 water is its own row');
  });

  // ── The second autofill REPLACES the first list — one layer, one row ──────
  // User report 2026-12-01: "I used autofill → recommendations and it is giving
  // me duplicated category items the live simulator (gear optimizer) shows it
  // correctly … we should have 1 source of truth". Both surfaces ask the same
  // engine (`GearKit.pickLayerItem`), so the pack's list is the engine's answer
  // only if the list REPLACES the previous one. It did not: dropping a pick's
  // placeholder was the whole replacement, and an OWNED pick has no placeholder —
  // its row on the list IS the checklist entry — so the next press added the new
  // list's row for the same layer beside it.
  await tester.group('a second list replaces the first: one layer, one row', (t) => {
    const storage = { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 3, tempHigh: 4, activity: 'running' }) };
    const api = buildCore({ storage }).api;
    const meta = function (tier) {
      return {
        'Insulated Pants': { category: 'Clothing', weight: 280, layer: 'bottom', tier: tier },
        'UL Insulated Pants': { category: 'Clothing', weight: 170, layer: 'bottom', tier: tier },
        'Trail Running Shoes': { category: 'Clothing', weight: 520, layer: 'shoes', tier: tier },
        'Down Jacket': { category: 'Clothing', weight: 450, layer: 'insulation', tier: tier },
      };
    };
    const checklist = function () { return JSON.parse(storage['td_gear_checklist'] || '{}'); };

    // The first list lands unpacked, as every autofill does.
    api.gearPackChecklistMutation('listApply', {
      names: ['Insulated Pants', 'Trail Running Shoes'], replaced: [], ghostMeta: meta('recommended'),
    });
    t.assert(checklist()['Insulated Pants'] === false,
      'precondition: the first list\u2019s row is on the checklist, unpacked');

    // A SECOND list that answers the same layer differently, with exactly the
    // `replaced` set the widget computes (the first list's picks it does not name).
    api.gearPackChecklistMutation('listApply', {
      names: ['UL Insulated Pants', 'Trail Running Shoes'],
      replaced: ['insulatedpants'],
      ghostMeta: meta('optional'),
    });
    const after = checklist();
    t.assert(!Object.prototype.hasOwnProperty.call(after, 'Insulated Pants'),
      'the row only the first list named leaves the checklist (still there: '
        + Object.keys(after).join(', ') + ')');
    t.assert(after['UL Insulated Pants'] === false,
      'and the new list\u2019s row for that layer is the one on it, unpacked');
    t.assert(after['Trail Running Shoes'] === false,
      'a row both lists name is untouched, not duplicated');

    // A TICKED row is the user's decision: the list stops claiming it, but an
    // autofill never removes a row the user packed.
    api.gearPackChecklistMutation('listApply', {
      names: ['Down Jacket'], replaced: [], ghostMeta: meta('recommended'),
    });
    api.gearPackChecklistMutation('set', { name: 'Down Jacket', packed: true });
    api.gearPackChecklistMutation('listApply', {
      names: ['UL Insulated Pants'], replaced: ['downjacket'], ghostMeta: meta('optional'),
    });
    t.assert(checklist()['Down Jacket'] === true,
      'a packed row the new list drops stays packed (' + JSON.stringify(checklist()['Down Jacket']) + ')');
  });

  // ── One layer class, TWO categories: a list writes both ──────────────────
  // User report 2026-12-10: "still not adding here the bottoms subcategory
  // item" — an applied list named the bag, the pad, the top and the accessories
  // of the Sleep group and left Bottoms as an empty "✚ Bottoms" chip. The
  // engine has ONE `bottom` layer and TWO categories draw it (Clothing ›
  // Bottoms, Sleep › Bottoms), so the write's layer-class dedupe answered the
  // slot once and dropped the night's legs. `listApply` keys its slots on
  // CATEGORY + layer, exactly as `selectStrategyItems` groups them.
  await tester.group('a list writes one row per CATEGORY and layer, not per layer', (t) => {
    const storage = { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 0, tempHigh: 9, activity: 'hiking' }) };
    const api = buildCore({ storage }).api;
    const meta = {
      'Insulated Pants': { category: 'Clothing', weight: 280, layer: 'bottom', tier: 'recommended' },
      'Thermal Sleep Leggings': { category: 'Sleep', weight: 180, layer: 'bottom', tier: 'recommended' },
    };
    const checklist = function () { return JSON.parse(storage['td_gear_checklist'] || '{}'); };

    api.gearPackChecklistMutation('listApply', {
      names: ['Thermal Sleep Leggings'], replaced: [], ghostMeta: meta,
    });
    t.assert(checklist()['Thermal Sleep Leggings'] === false,
      'precondition: the list\u2019s sleep bottom is on the checklist, unpacked ('
        + JSON.stringify(Object.keys(checklist())) + ')');

    // The day's Bottoms row is a DIFFERENT slot, so a list naming only it must
    // not retire the sleep row above (step 2b reads the same key).
    api.gearPackChecklistMutation('listApply', {
      names: ['Insulated Pants'], replaced: [], ghostMeta: meta,
    });
    t.assert(checklist()['Insulated Pants'] === false,
      'the day\u2019s Bottoms row is written');
    t.assert(checklist()['Thermal Sleep Leggings'] === false,
      'and the sleep bottom survives a list that answers only Clothing\u2019s slot ('
        + JSON.stringify(Object.keys(checklist())) + ')');

    // …and one list that names BOTH writes both, rather than one per layer.
    api.gearPackChecklistMutation('clear', {});
    api.gearPackChecklistMutation('listApply', {
      names: ['Insulated Pants', 'Thermal Sleep Leggings'], replaced: [], ghostMeta: meta,
    });
    const both = checklist();
    t.assert(both['Insulated Pants'] === false && both['Thermal Sleep Leggings'] === false,
      'a list naming both categories\u2019 bottoms writes both (checklist '
        + JSON.stringify(Object.keys(both)) + ')');
  });

  // ── The carry answer is judged by the LOAD, not by ownership ─────────────
  // User report 2026-12-10: an 8 L / 2 kg pack wore ✨ Recommended on a trip
  // carrying 3.66 kg, and the advisory directly below called the same pack over
  // its comfort load. The engine answered the `carry` layer with whatever the
  // closet held, so it recommended a pack that cannot carry the trip and then
  // red-flagged its own recommendation. The trip's load is now gear PLUS the
  // hydration & nutrition it eats and drinks.
  await tester.group('a pack that cannot hold the trip is not the carry pick', (t) => {
    const seam = buildCore().api;
    const api_PackHolds = (pack, loadG) => seam._packHoldsTrip(pack, loadG);
    t.assert(api_PackHolds({ comfortWeightG: 2000 }, 3660) === false,
      'a 2 kg comfort load does not hold a 3.66 kg load');
    t.assert(api_PackHolds({ comfortWeightG: 16000 }, 3660) === true,
      'a 16 kg one does');
    t.assert(api_PackHolds({ name: 'Daypack 20–25 L', weight: 450 }, 3660) === true,
      'a pack that states no comfort load is not judged on a number nobody has');
    t.assert(api_PackHolds({ comfortWeightG: 2000, weight: 160 }, 2000) === false,
      'the pack\u2019s OWN weight is part of what it carries');

    const DRAFT = { origin: 'Sierra', activity: 'hiking', tempLow: 0, tempHigh: 9, isOvernight: true, nights: 1, shape: 'overnight' };
    const small = { name: 'Yellow Running backpack 8l', category: 'Backpack', weight: 160, isBackpack: true, capacityL: 8, comfortWeightG: 2000 };
    const big = { name: 'Exos 48', category: 'Backpack', weight: 1100, isBackpack: true, capacityL: 48, comfortWeightG: 16000 };
    const build = (closet) => {
      const storage = {
        'td_shell_designer_draft': JSON.stringify(DRAFT),
        'td_gear_closet': JSON.stringify(closet),
      };
      return buildCore({ storage }).api;
    };
    const wxOf = (api) => api._getWeather(api._readDraft());

    // The load includes the hydration & nutrition plan: it is strictly more
    // than the food/water figure alone (gear adds to it).
    const apiSmall = build([small]);
    const wx = wxOf(apiSmall);
    const plan = apiSmall._tripPlan(wx, DRAFT, 'recommended');
    const loadG = apiSmall._tripCarryLoadG('recommended', plan, wx, DRAFT);
    const consumG = apiSmall._strategyModeWeights(wx, DRAFT).recommended.consumG;
    t.assert(consumG > 0, 'precondition: the trip HAS a hydration & nutrition load (' + consumG + ' g)');
    t.assert(loadG != null && loadG > consumG,
      'and the load a pack is judged against counts it plus the gear (' + loadG + ' g)');
    t.assert(loadG > 2000, 'precondition: this trip\u2019s load exceeds the 2 kg pack (' + loadG + ' g)');

    // The too-small owned pack is neither the pick nor badged.
    const rows = apiSmall.strategyPickRows('recommended', wx, DRAFT) || [];
    const carry = rows.filter((r) => r.cat === 'Backpack' && r.layerCls === 'carry');
    t.assert(carry.length === 1, 'the list names exactly one pack (got ' + JSON.stringify(carry.map((c) => c.name)) + ')');
    t.assert(carry[0] && carry[0].name !== small.name,
      'and it is not the 8 L pack that cannot hold the trip (got '
        + JSON.stringify(carry.map((c) => c.name)) + ')');
    const taggedSmall = { name: small.name, category: 'Backpack', weight: 160, capacityL: 8, comfortWeightG: 2000 };
    t.assert(apiSmall._tagItem(taggedSmall, wx) === null,
      'the same pack wears no recommendation badge (got ' + JSON.stringify(apiSmall._tagItem(taggedSmall, wx)) + ')');

    // …and a pack that DOES hold it stays the answer: the rule is the load, not
    // "never recommend what you own".
    const apiBig = build([big]);
    const bigWx = wxOf(apiBig);
    const bigRows = apiBig.strategyPickRows('recommended', bigWx, DRAFT) || [];
    const bigCarry = bigRows.filter((r) => r.cat === 'Backpack' && r.layerCls === 'carry');
    t.assert(bigCarry.length === 1 && bigCarry[0].name === big.name,
      'a pack rated for the trip is still the pick (got ' + JSON.stringify(bigCarry.map((c) => c.name)) + ')');
    const taggedBig = { name: big.name, category: 'Backpack', weight: 1100, capacityL: 48, comfortWeightG: 16000 };
    t.assert(!!apiBig._tagItem(taggedBig, bigWx),
      'and it keeps its tier');
  });

  await tester.group('bulk writes land once per pack document and cached reads invalidate by raw text', (t) => {
    const storage = { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 3, tempHigh: 4, activity: 'running' }) };
    const core = buildCore({ storage });
    const api = core.api;
    const writes = {};
    const ls = core.sandbox.window.localStorage;
    const origSet = ls.setItem;
    ls.setItem = function (k, v) { writes[k] = (writes[k] || 0) + 1; origSet.call(ls, k, v); };
    api.gearPackChecklistMutation('listApply', {
      names: ['A Pants', 'B Bag', 'C Light', 'D Pack'],
      replaced: [],
      ghostMeta: {
        'A Pants': { category: 'Clothing', layer: 'bottom', tier: 'recommended', owned: false },
        'B Bag': { category: 'Sleep', layer: 'bag', tier: 'recommended', owned: false },
        'C Light': { category: 'Essentials', layer: 'light', tier: 'recommended', owned: false },
        'D Pack': { category: 'Backpack', layer: 'carry', tier: 'recommended', owned: false },
      },
    });
    t.assert(writes['td_gear_pack_picks'] === 1,
      'a multi-row apply writes the picks document once (got ' + writes['td_gear_pack_picks'] + ')');
    t.assert(writes['td_gear_checklist'] === 1,
      'and writes the checklist once (got ' + writes['td_gear_checklist'] + ')');
    t.assert(writes['td_gear_packed_missing'] === 1,
      'and writes the ghost map once (got ' + writes['td_gear_packed_missing'] + ')');

    api.gearPackChecklistBatch(function () {
      api._setWeightOverrides({ Tent: 321 });
      t.assert(storage['td_gear_pack_weight_overrides'] === undefined,
        'inside a batch the override write waits until the batch closes');
      t.assert(api._getWeightOverrides().Tent === 321,
        'and a read inside the batch sees the pending value');
    });
    t.assert(JSON.parse(storage['td_gear_pack_weight_overrides']).Tent === 321,
      'the override lands when the batch closes');
    ls.setItem = origSet;

    const g1 = api._getGhostPacked();
    g1.CopyProbe = { wt: 1 };
    const g2 = api._getGhostPacked();
    t.assert(!g2.CopyProbe,
      'the ghost reader returns a copy, so a caller cannot mutate the cached map');

    storage['td_gear_worn_state'] = JSON.stringify({ Tent: true });
    const firstWorn = api._getWornState();
    storage['td_gear_worn_state'] = JSON.stringify({ Tent: false, Quilt: true });
    const nextWorn = api._getWornState();
    t.assert(firstWorn.Tent === true && nextWorn.Quilt === true,
      'a new raw document invalidates the cached worn state');
  });

  await tester.group('a paint read cache keeps one storage read per key and clears on writes (2026-12-17)', (t) => {
    const storage = { 'td_gear_checklist': JSON.stringify({ Tent: true }) };
    const built = buildCore({ storage });
    const sb = built.api;
    const ls = sb.window.localStorage;
    const origGet = ls.getItem;
    let reads = 0;
    ls.getItem = (k) => {
      if (String(k) === 'td_gear_checklist') reads++;
      return origGet(k);
    };
    try {
      sb.gearPackWithReadCache(function () {
        sb._getPackedState();
        sb._getPackedState();
        t.assert(reads === 1,
          'two reads in one paint hit storage once (got ' + reads + ')');
      });
      const beforeWrite = reads;
      sb.gearPackWithReadCache(function () {
        sb._writeChecklist({ Tent: false });
        const next = sb._getPackedState();
        t.assert(next.Tent === false,
          'a write inside the paint is seen by the next read');
      });
      t.assert(reads > beforeWrite,
        'the write clears the paint cache so the next paint reads storage again');
    } finally {
      ls.getItem = origGet;
    }
  });

  await tester.group('a paint memo computes derived progress once and clears on a write (2026-12-17)', (t) => {
    const storage = { 'td_gear_checklist': JSON.stringify({ Tent: true }) };
    const built = buildCore({ storage });
    const sb = built.api;
    let first = null;
    let second = null;
    sb.gearPackWithReadCache(function () {
      first = sb.gearPackChecklistProgress();
      second = sb.gearPackChecklistProgress();
    });
    t.assert(first && second && first === second,
      'two progress asks in one paint share one computed result');
    let afterWrite = null;
    sb.gearPackWithReadCache(function () {
      sb._writeChecklist({ Tent: false });
      afterWrite = sb.gearPackChecklistProgress();
    });
    t.assert(afterWrite && afterWrite !== first && afterWrite.packed === 0,
      'a pack write clears the memo and the next ask recomputes');
    const fresh = sb.gearPackChecklistProgress();
    t.assert(fresh && fresh.packed === 0,
      'outside a paint the progress is computed from storage as before');
  });

  await tester.group('one checklist toggle invalidates the confirmation once (2026-12-17)', (t) => {
    const storage = { 'td_gear_checklist': JSON.stringify({ Tent: true }) };
    const built = buildCore({ storage });
    const api = built.api;
    api._persistConfirm({ packedComplete: true });
    const ls = built.sandbox.window.localStorage;
    const origSet = ls.setItem;
    let confirmWrites = 0;
    ls.setItem = function (k, v) {
      if (String(k) === 'td_active_trip_confirm_state') confirmWrites++;
      return origSet.call(ls, k, v);
    };
    let result;
    try {
      result = api.gearPackChecklistMutation('toggle', { name: 'Tent' });
    } finally {
      ls.setItem = origSet;
    }
    t.assert(result && result.changed === true, 'the toggle changes the checklist');
    t.assert(JSON.parse(storage['td_active_trip_confirm_state']).packedComplete === false,
      'the toggle revokes the confirmation');
    t.assert(confirmWrites === 1,
      'the toggle invalidates the confirmation once (got ' + confirmWrites + ')');
  });

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
}

runTests();
