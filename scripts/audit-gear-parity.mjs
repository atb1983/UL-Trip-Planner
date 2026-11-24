#!/usr/bin/env node
/**
 * scripts/audit-gear-parity.mjs
 * ---------------------------------------------------------------------------
 * Blocking gate: NO SURFACE NAMES AN ITEM THE ENGINE DOES NOT RECOMMEND.
 *
 * The gear engine (`src/services/GearKit.mjs`) answers one question per
 * category × band × activity × mode × shape × weather: what does this trip
 * need, and what does the catalog recommend for it. The surfaces then render
 * that answer — the Gear Optimizer's matrix/compact/kit cards (its catalog
 * chips carry `data-chip-sug="<name>"`) and the Gear Pack's missing-mandatory
 * rows (`GearPackCore._detectMissingMandatory`). Each surface is free to
 * OMIT a row (a covered layer needs no advice); neither is free to INVENT one.
 *
 * This was a scratch sweep (`.freebuff/gear-parity-allcats.cjs`) for one
 * afternoon, and it earned a gate the hard way: it is the only check that
 * mounts BOTH surfaces over the same conditions and asks the engine which of
 * them is lying. Every gear bug of the last pass was a surface naming
 * something the plan did not contain for the input the surface itself was
 * given — a day trip advised a sleeping pad, a clear 30 °C day offered a
 * wind-only windbreaker, an optional column refilled itself with a purchase
 * chip, the optimizer's layer captions drifted from the pack's. Unit tests pin
 * each fix; this gate pins the CLASS, because it never knew about any of them
 * in particular.
 *
 * What it measures, per scenario (category × shape × temp × weather × mode):
 *
 *   ▪ the optimizer, MOUNTED for real through the panel test harness, reading
 *     every rendered catalog chip as a `{ name, layer }` pair;
 *   ▪ the pack's mandatory detector, run in a sandbox over the same closet;
 *   ▪ THE TWO HALVES of every catalog chip: its NAME must be in the plan's
 *     category suggestions for that surface's own input, and — in the MATRIX
 *     categories, whose cells the requirement scope governs — its LAYER must
 *     be one the scenario REQUIRES (`req`, or a member of a required any-of
 *     group). The second half is not redundant: the plan's suggestions are a
 *     category-level catalog answer and therefore do contain picks for layers
 *     the trip never asked about — an optional column refilling itself with a
 *     purchase chip stayed inside the plan and was caught by nothing. It is
 *     mutation-proved (`.freebuff/gear-parity-mutation.cjs`): removing the
 *     panel's requirement gate and sweeping the same grid reports the chips,
 *     with the gate in place it reports zero;
 *   ▪ the KIT categories' half of that same question, answered by the
 *     ENGINE'S STRATEGY PROJECTION instead of the ladder (a
 *     footprint/groundsheet/food chip is a system recommendation no spec
 *     requires) — mutation-proved too (`.freebuff/kit-projection-mutation.cjs`:
 *     removing the panel's `selectStrategyItems` filter reports 96 kit
 *     scenarios where the name-half reports zero);
 *   ▪ the engine's `strategyPlan` for EACH surface's own input — the panel gets
 *     its own simulator vocabulary (a bare token for the classic picks, the
 *     structured forecast for the severity picks), the pack gets the forecast
 *     numbers, because a token and a 65% forecast legitimately differ in
 *     MAGNITUDE and comparing them to one plan would report false drift;
 *   ▪ a category the trip's SHAPE leaves out (a day trip plans no Sleep, no
 *     Shelter) must be empty on BOTH surfaces.
 *
 * Two boundaries, stated rather than implied:
 *
 *   ▪ KIT categories (Shelter, Cook & Hydration, Essentials, Other) are
 *     checked against the ENGINE'S OWN STRATEGY PROJECTION
 *     (`kitProjectionFor`: `strategyPlan`'s suggestions re-run through
 *     `selectStrategyItems`), because the ladder cannot answer for them:
 *     `Shelter` requires `stakes`/`ground` + an anyOf shelter system, so
 *     `Tent Footprint [foot]` is NOT a required layer, and `food` is a
 *     CONSUMABLE the plan states through `consumableLoad` — failing those
 *     chips against `layerAdmitted` would fail the engine's own
 *     recommendation. What the ladder cannot say, the projection can: every
 *     kit chip must be a pair `selectStrategyItems` actually picks for this
 *     input (the one-per-role cardinality, the shelter-system condition, the
 *     winter-fuel band rule). The ladder half therefore stays MATRIX-only.
 *     The pack's kit rows keep the name-only half below: its `_layer.cls` is
 *     a presentation mapping, and its kit contract is pinned by
 *     `GearPackCore.tests.js`.
 *   ▪ the pack's rows are name-compared only: its detector emits rows for
 *     mandatory layers by construction, and its `_layer.cls` vocabulary
 *     ('insulation') is a presentation mapping rather than the spec's key
 *     ('static') — a mapping invented inside this audit would be a second
 *     source of truth. Its layer contract is pinned by GearPackCore.tests.js.
 *
 * Deliberately NOT failed: a scenario where the two plans name different items
 * because the MAGNITUDE differs — a bare token is advisory BY CONTRACT
 * (`weatherSeverity` needs a number to compare and a token has none), so the
 * simulator's `rain` and a 65% forecast legitimately answer differently. That
 * is a documented engine decision (`docs/gear-optimizer-engine.md` §5c),
 * reported as a count so it stays visible instead of silently rotting. The
 * simulator's severity picks (`downpour` / `gale` / `storm`) are NOT in that
 * set: they hand the catalog the same structured forecast the pack gets, so
 * the sweep compares them like any other scenario — and its layer half reads
 * the token the ladder keeps. The report is scoped to the classic picks for
 * that reason: a difference between a severity pick and the pack's forecast is
 * a finding, not an informational split.
 *
 * Run: node scripts/audit-gear-parity.mjs   (exit 0 = no drift)
 *      npm run audit:gear-parity            (same; in check:all / check:gates)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// `resolve` so a caller may pass an ABSOLUTE path (the harness test drives a
// synthetic file outside the repo); a relative path stays repo-rooted.
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

const PANEL_BASENAME = 'GearOptimizerPanel.mjs';
const HARNESS_FILE = 'src/panels/panel-content.tests.js';
// The two anchors that frame the mock-DOM harness inside the panel test file.
// Slicing a test harness out of a test file is unusual; it is still the right
// call here because the alternative is a SECOND mock DOM in scripts/ that can
// drift from the one the panel is really tested with — and a harness that
// silently returns no nodes is exactly how a gate becomes a rubber stamp. The
// anchors are asserted, so a rename fails loudly instead of passing empty.
export const HARNESS_START = "const fs = require('fs')";
export const HARNESS_END = '// ─── Test runner';

/** One temperature per BAND (GearKit.TEMPS), not "a few": a band nobody swept
 *  is a band where a surface can leak.
 *  lt0 / range0_2 / range2_5 / range5_8 / range8_12 / range12_15 / range15_18 / gt18 */
export const TEMPS = [-2, 1, 4, 7, 10, 13, 16, 19, 22];
/** Ultralight is swept on the cold / mid / warm band only: same catalog, a
 *  different pick policy, and the full axis for both modes doubles the panel
 *  mounts for very little extra coverage. */
export const ULTRALIGHT_TEMPS = [-2, 10, 22];
export const SHAPES = ['day', 'overnight', 'multi'];

/**
 * The trip draft a shape is handed to the surfaces under test AS.
 *
 * It has to agree with what the shape means, or a scenario checks the right
 * surfaces against the wrong trip: a `multi` scenario that reported
 * `isOvernight: false` would have been compared against day-trip expectations
 * and passed for the wrong reason. Exported so the self-test can pin the
 * mapping rather than trust this file to have got it right.
 */
export function draftForShape(shape) {
  return {
    isOvernight: shape !== 'day',
    durationDays: shape === 'multi' ? 3 : (shape === 'overnight' ? 2 : 1),
  };
}
/** `key` is the optimizer SIMULATOR's own vocabulary; `rainPercent` / `windKmh`
 *  are what a real forecast hands the pack.
 *
 *  `structured: true` marks a SEVERITY pick (`downpour` / `gale` / `storm`):
 *  the simulator hands the CATALOG the forecast those numbers mean
 *  (`_simWeatherInput`) while the requirement LADDER keeps reading the token
 *  `normWeather` resolves from the same input (`_simWeatherToken`), so the
 *  ladder side is DERIVED through the engine below rather than mirrored here —
 *  this file never owns a second precedence table. */
export const WEATHERS = [
  { key: 'clear', rainPercent: 0, windKmh: 0 },
  { key: 'rain', rainPercent: 65, windKmh: 0 },
  { key: 'wind', rainPercent: 0, windKmh: 45 },
  { key: 'downpour', rainPercent: 65, windKmh: 0, structured: true },
  { key: 'gale', rainPercent: 0, windKmh: 45, structured: true },
  { key: 'storm', rainPercent: 65, windKmh: 45, structured: true },
];
/** The activity the PANEL sweep mounts. One, deliberately: the panel's own render
 *  is the expensive half of this gate and one activity already exercises every
 *  category × band × weather × mode path. It is NOT the whole contract, and
 *  pretending otherwise is how a per-sport catalog hole survived: the engine's
 *  `act` axis means the answer differs per sport, so a sweep pinned to `hiking`
 *  cannot see that cycling has no headwear at 0 °C. `activityCoverageHoles`
 *  below covers the rest, engine-side, at no mount cost. */
export const ACTIVITY = 'hiking';
/** The engine-side activity sweep: EVERY activity the engine labels, not one. */
export const ACTIVITY_IDS = ['walk', 'hiking', 'running', 'cycling'];

/** Activity tokens the surfaces can actually be handed — the declared ALIASES
 *  plus values nobody wrote down (a legacy draft, a typo, an empty field).
 *
 *  They are in this sweep for the same reason the aliases are: `act: [...]` is an
 *  equality filter, so a token the engine cannot resolve reduces the catalog to
 *  its `act: ['any']` rows. Measured before the fix: a `fastpacking` trip got ONE
 *  clothing row against a six-layer ladder — the app's own documented alias for
 *  running, and the word the user's own report used. A sweep over canonical ids
 *  only can never see that class, because every canonical id answers.
 */
export const ACTIVITY_TOKENS = [
  ...ACTIVITY_IDS, 'any', '', 'hiking,cycling', 'trail running', 'FASTPACKING',
  'thru-hiking', 'alpine', 'day-hike', 'nature-walk', 'trekking', 'bikepacking',
  'gravel', 'bivouac', 'wild-camping', 'mountaineering', 'scrambling', 'via-ferrata',
  'camping', 'climbing', 'fastpacking', 'bogus-activity', 'zzz9', 'unknown',
];

/** Required layers the CATALOG cannot answer, per activity — the whole grid, no
 *  panel mounts.
 *
 *  This is the absence half's sibling for the axis the panel sweep does not
 *  cover. The panel half asks "did anything answer this required layer?" for the
 *  activity it mounted; this asks the same question of the ENGINE for every
 *  activity, every band, every weather token, every mode and every shape. It is
 *  where the two real holes of this series were found, both of them invisible to
 *  the panel sweep:
 *
 *    · `Clothing :: running :: shoes` at 15–18 °C and >18 °C — taking `running`
 *      off the sandals row (correct: a runner does not wear trail sandals) left
 *      `shoes`, a REQUIRED layer, with no pick at all in the hot bands;
 *    · `Clothing :: cycling :: acc` from 0 °C to 12 °C — the cycling set answered
 *      headwear only in the heat, so a cold ride had nothing for a required role.
 *
 *  Both were introduced or preserved by an edit that was RIGHT in itself, which
 *  is the argument for having it: a per-sport catalog is only as good as the
 *  coverage of its own holes.
 *
 *  @returns {{holes: string[], checked: number}} one entry per unanswerable
 *    `category/activity/layer@band` combination, and how many (activity × band ×
 *    weather × mode × shape) plans were inspected — the number the floor reads.
 */
export function activityCoverageHoles(GK) {
  const holes = [];
  let checked = 0;
  const bands = (GK.TEMPS || []).map((t) => t.key);
  const weathers = ['clear', 'rain', 'wind', 'snow'];
  for (const act of ACTIVITY_TOKENS) {
    for (const band of bands) {
      for (const weather of weathers) {
        for (const mode of ['recommended', 'ultralight']) {
          for (const shape of ['day', 'overnight', 'multi']) {
            const plan = GK.strategyPlan(mode, { tempKey: band, activity: act, shape, weather });
            checked++;
            for (const cat of Object.keys(plan.categories || {})) {
              const entry = plan.categories[cat];
              if (!entry || entry.inShape === false) continue;
              const answerable = new Set((entry.suggestions || []).map((s) => s.layer));
              for (const layer of (entry.required && entry.required.req) || []) {
                if (!answerable.has(layer)) holes.push(cat + '/' + act + '/' + layer + '@' + band);
              }
            }
          }
        }
      }
    }
  }
  return { holes, checked };
}
/** The engine plans these; GearTaxonomy.ORDER is the contract's category list,
 *  and a category the plan does not know is reported as OUT OF CONTRACT rather
 *  than compared (an unplanned category has no right answer to compare to).
 *  Eight since the pack was promoted into the planned set — `Backpack` is one
 *  of them, and it is the count that has to notice if it ever stops being
 *  planned again (a category the plan drops is a category whose recommendation
 *  no surface has a reason to render). */
export const MIN_PLANNED_CATEGORIES = 8;
/** How many OWNED pack rows the sibling half must actually COMPARE before it may
 *  report agreement. A floor larger than zero because "the pack agrees with the
 *  optimizer" is trivially true of no rows: a `_recChecklistName` that came back
 *  empty, a closet the promotion no longer reads, or a fixture that stopped
 *  asking for an owned item would all make the half a rubber stamp. The fixture
 *  yields 108 owned rows today and the sweep COMPARES 72 of them (the rest are
 *  the documented exemptions: the token-vs-forecast split, the pack detector's
 *  lack of a mode), so the floor of 60 has room to fall while still failing a
 *  sweep that stopped comparing. */
export const MIN_OWNED_ROWS = 60;

/** The closet both surfaces are given: owned Clothing layers (so the
 *  owned-vs-suggested interaction is exercised) and nothing else — the other
 *  six categories are then answered by the catalog, which is the path this
 *  gate is about.
 *
 *  The Down Parka is the SIBLING half's own subject: an owned item rated for
 *  the coldest bands, so an overnight trip's Camp layer is answered by the
 *  user's own gear. The pack promotes it into its row while the simulator has
 *  to answer the same layer with it and list it in its Pack Summary — the
 *  reported drift ("the Gear Pack showed the Down Parka, the simulator said
 *  Light Fleece / Grid Layer"), and the reason this fixture is not just the
 *  T-Shirt.
 *
 *  The Parka deliberately stores the PRE-RENAME subcategory value
 *  ('Clothing 🧥>Camp Layer' — renamed to 'Static' in GearTaxonomy
 *  `SUBCATEGORY_ALIASES`). Do not "fix" it to 'Static': this is the gate's
 *  only unmigrated-closet scenario, and it is what proves the pack's promotion,
 *  its row bucketing and the optimizer's answers still line up for an item the
 *  one-pass store migration has not reached yet. */
export const CLOSET = [
  { name: 'T-Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', bestForTemp: 'range_gt18', bestForActivity: 'any', weight: 140 },
  { name: 'Trail Pants / Shorts', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', bestForTemp: 'range12_15;range15_18;gt18', bestForActivity: 'any', weight: 220 },
  { name: 'Down Parka', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', bestForTemp: 'lt0;range0_2', bestForActivity: 'any', weight: 450 },
];

/** What the PACK's trip list holds — the closet MINUS the item the user owns but
 *  has not packed. `_detectMissingMandatory(allItems, …)` reads that as "the
 *  gear in this trip" while scanning `_getOwnedClosetItems()` separately for the
 *  promotion, so passing the whole closet made every owned item "already in the
 *  trip" and the promoted half — the one the reported drift lived in — never
 *  happened. The Parka is exactly that item (owned, deliberately not packed). */
export const TRIP_ITEMS = CLOSET.filter((i) => i.name !== 'Down Parka');

export function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

/** The chip attribute is HTML-escaped in the rendered markup; the plan's names
 *  are raw. Decode the five entities `_esc` can emit before comparing. */
export function decodeAttr(value) {
  return String(value)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Every scenario the gate must walk. Pure and exported so the tests can pin
 *  the grid's shape (a grid that shrank to nothing must fail a test, not pass
 *  a gate). */
export function buildScenarios(categories) {
  const out = [];
  for (const cat of categories) {
    for (const shape of SHAPES) {
      for (const wx of WEATHERS) {
        for (const temp of TEMPS) {
          out.push({ cat, shape, temp, weather: wx, mode: 'recommended' });
        }
        for (const temp of ULTRALIGHT_TEMPS) {
          out.push({ cat, shape, temp, weather: wx, mode: 'ultralight' });
        }
      }
    }
  }
  return out;
}

/**
 * Is this layer part of the requirement scope this scenario establishes?
 *
 * The plan's `suggestions` are a CATEGORY-level catalog answer ("what does the
 * catalog offer for Clothing at this band/activity/weather") and therefore
 * contain picks for layers the trip does not ask about — so "the name is in
 * the plan" is necessary but not sufficient. The requirement spec is the
 * second half: a chip may only sit on a layer the scenario REQUIRES (`req`) or
 * a member of a required any-of group. That is the rule an optional column
 * used to break (it refilled itself with a purchase chip the moment nothing
 * else filled it), and it is the half a name-only comparison cannot see.
 */
export function layerAdmitted(spec, layer) {
  if (!spec || !layer) return false;
  if ((spec.req || []).indexOf(layer) !== -1) return true;
  const anyOf = spec.anyOf || [];
  for (const group of anyOf) if ((group || []).indexOf(layer) !== -1) return true;
  return false;
}

/**
 * The ENGINE'S OWN strategy projection for one KIT category — the kit cards'
 * two calls (`strategyPlan`'s suggestions, then `selectStrategyItems`) re-run
 * here, never re-implemented: this gate calls the engine rather than a copy of
 * the panel's policy.
 *
 * The requirement LADDER cannot answer for a kit category: `Shelter`'s spec
 * requires `stakes`/`ground` plus an anyOf shelter system, so `Tent Footprint
 * [foot]` is not a required layer, and `food` is a consumable the plan states
 * through `consumableLoad` — failing those chips against `layerAdmitted`
 * would fail the engine's own recommendation. The projection can: a chip must
 * be a pair `selectStrategyItems` actually selects for THIS input — the same
 * one-per-layer cardinality, shelter-system condition and winter-fuel band
 * rule the Active Trip list obeys (so a plan entry the projection did NOT
 * pick, e.g. a second item on a `maxPerLayer: 1` layer, is a finding).
 *
 * `matchBand`/`applyShelterStrategy` are `true` because the harness mounts the
 * panel with the simulator ON (`td_gop_sim: '1'` in `panelChipsFor`) — that is
 * when `_kitLayerPicks` applies the condition-aware projection at all. Returns
 * a `name\0layer` pair set; an empty set means the projection selects nothing
 * (a shape-excluded kit category), so any chip there is a leak.
 */
export function kitProjectionFor(GK, plan, cat) {
  const suggs = (((plan.categories || {})[cat] || {}).suggestions) || [];
  const candidates = suggs.map((s) => Object.assign({}, s, { category: cat }));
  const selected = GK.selectStrategyItems({
    mode: plan.mode,
    tempKey: plan.bandKey,
    actKey: plan.actKey,
    matchBand: true,
    applyShelterStrategy: true,
    closetItems: candidates,
  });
  return new Set(selected.map((i) => i.name + '\u0000' + i.layer));
}

/**
 * The ONE verdict per scenario: did either surface name something its own
 * input's plan does not contain, or put a catalog chip on a layer the trip
 * does not require — or did the two surfaces answer the SAME weather with
 * different items?
 *
 * `inShape === false` makes the whole category a leak if either surface names
 * anything at all: a day trip has no Sleep plan, so one sleeping pad on either
 * surface is already wrong.
 *
 * The SIBLING half (`packNotAnswered` / `packNotInSummary`) is the one half
 * that does not read the engine at all: it compares the two surfaces to EACH
 * OTHER. Both can be individually "inside the plan" and still disagree — the
 * Gear Pack listed the user's own Down Parka for a required Camp layer while
 * the simulator answered the same weather with the NOT-IN-CLOSET catalog pick,
 * and no plan-shaped comparison could see it (user report: "we need 1 source
 * of truth").
 */
export function compareScenario(input) {
  const planNames = input.planNames || [];
  const packPlanNames = input.packPlanNames || [];
  // An OUT-OF-SHAPE category (a day trip plans no Shelter/Sleep) is not
  // something the panel can be asked about: the rail does not offer the tab at
  // all ("a category the selected style does not carry is not offered at all"),
  // so the panel answers with whatever category it FELL BACK to, and those names
  // belong to that other category. Comparing them here compared the fallback's
  // view against a plan that does not exist — which is how promoting the pack
  // into the taxonomy order reported 'Shelter · day: the panel named a Daypack
  // outside its own plan', when the panel had in fact been showing the PACK's
  // card. The panel half is therefore SKIPPED here, and `shapeLeak` keeps the
  // half that is still meaningful: the PACK is asked about every category, so a
  // row for a category the trip does not plan is a real finding.
  const inShape = input.inShape !== false;
  const panelNames = inShape ? (input.panelNames || []) : [];
  const panelChipsIn = input.panelChips || [];
  const packNames = input.packNames || [];
  const panelExtra = panelNames.filter((n) => planNames.indexOf(n) === -1);
  const packExtra = packNames.filter((n) => packPlanNames.indexOf(n) === -1);
  // ═══ THE SIBLING HALF ═══
  // The two surfaces, compared to EACH OTHER. The OWNED half fails here:
  // `packOwned` is what the pack's rows would pack because the user's own
  // closet answered the layer (a promoted `_closetMatch`), and THAT item is not
  // a matter of catalog policy — the optimizer must answer the same layer with
  // it (its chips) and list it in its Pack Summary. A catalog-vs-catalog
  // difference (`packPickDiffs`) is classified here and FAILS at the CLI when
  // its SECTION is not recorded: the pack's detector picks one item per layer by
  // its own rule while the simulator projects through `selectStrategyItems`, so
  // the two can name different members of the same layer's catalog answer — a
  // pick-policy question for §13 (user request 2026-11-24: "make the parity
  // audit fail, not just report, when the checklist and optimizer name
  // different items for the same section"). The recorded legacy set lives in
  // `scripts/gear-parity-pick-baseline.json`; anything outside it FAILS.
  //
  // Three exemptions, all documented. `summaryInScope === false` marks a
  // category whose intake rows the simulator's Pack Summary drops BY CONTRACT
  // (§12b/§12c: food and water are a load, not gear). `siblingExempt` marks a
  // scenario where the two surfaces were never given the same question: the
  // pack's detector has NO mode input (its own contract is the recommended
  // plan, see the header), so an Ultralight scenario compares the ultralight
  // panel against the recommended pack; and a bare weather TOKEN on the
  // simulator side vs the forecast NUMBERS the pack gets is the documented
  // magnitude split. A surface cannot be asked to match an answer for an input
  // it never received.
  const packOwned = input.packOwned || [];
  const packPacked = input.packPacked || [];
  const panelAnswerNames = input.panelAnswerNames || [];
  const summaryNames = input.summaryNames || null;
  const exempt = !!input.siblingExempt;
  const packNotAnswered = exempt ? [] : packOwned.filter((n) => panelAnswerNames.indexOf(n) === -1);
  const packNotInSummary = (!exempt && summaryNames && input.summaryInScope !== false)
    ? packOwned.filter((n) => summaryNames.indexOf(n) === -1)
    : [];
  const packPickDiffs = exempt ? [] : packPacked.filter((n) =>
    packOwned.indexOf(n) === -1 && panelAnswerNames.indexOf(n) === -1);
  const shapeLeak = !inShape && packNames.length > 0;
  // ═══ THE ABSENCE HALF ═══
  // Every other half of this gate asks "is what a surface showed correct?",
  // which is why a recommendation the engine published and NO surface painted
  // passed it: the pack carried two `carry` rows on a layer no category
  // declared, `suggestFor` answered with them, and the optimizer's Backpack
  // column read `pack` while the catalog said `carry` — so the user was told a
  // pack is recommended and no surface ever showed one (measured: 0 pack chips
  // across mode × shape). Absence is the one failure mode a name comparison
  // cannot see, so it is asked directly: every REQUIRED layer the plan names
  // must have SOMETHING in the panel's own answer for it.
  //
  // Scoped to required layers only. An OPTIONAL column is honestly allowed to
  // be empty (the panel's own rule: "Optional columns are therefore left
  // honestly empty when the closet has nothing for them"), and an `anyOf`
  // group is satisfied by any ONE of its members, so a group is only invisible
  // when no member answered.
  const invisible = [];
  const unanswered = [];
  if (inShape && input.requiredLayers) {
    const rendered = new Set();
    for (const c of panelChipsIn) rendered.add(c.layer);
    for (const l of (input.renderedLayers || [])) rendered.add(l);
    const planLayers = input.planLayers || null;
    // Documented exemption, with its reason: ULTRALIGHT answers a Sleep cell the
    // documented way — "clothes you sleep in beat a purchase suggestion" — by
    // lending the cell a CLOTHING item, so the chip it draws carries the
    // BORROWED layer (`static`) rather than the sleep role it is answering. The
    // requirement IS met; only its layer attribute is a different name. Judged
    // from the mode and category the panel itself switched on, not from a list
    // of layers that would rot.
    const reuseExempt = input.crossCategoryReuse === true;
    for (const req of input.requiredLayers) {
      // A requirement is EITHER one layer or an alternative GROUP, and a group
      // is satisfied by ONE of its members: the tent answering Shelter's
      // [tent, tarp, bivy] is the requirement met, so demanding a chip for the
      // tarp as well would fail a correct surface on a correct plan.
      const layers = Array.isArray(req) ? req : [req];
      let answeredHere = false;
      for (const l of layers) if (rendered.has(l)) { answeredHere = true; break; }
      if (answeredHere || reuseExempt) continue;
      const label = layers.join(' | ');
      // …and the half that is about RECOMMENDATIONS, not about coverage: only a
      // layer the engine's own plan has a catalog row for can be "a
      // recommendation nothing rendered". A required role the CATALOG cannot
      // answer at this band is a different defect (the engine demanding gear it
      // has no pick for — e.g. a `shell` at 22 °C in rain, where the catalog's
      // technical shell is band-limited) and is REPORTED below rather than
      // failed here, because answering it is a gear-policy decision, not a
      // surface fix.
      if (!planLayers || layers.some((l) => planLayers.has(l))) invisible.push(label);
      else unanswered.push(label);
    }
  }
  // The layer half. Only chips that carry both halves of their identity are
  // looked at, and only when the sweep supplied the spec — an unknown layer is
  // a finding, not a skip. Skipped for an out-of-shape category for the reason
  // above: those chips are the fallback view's, not this category's.
  const panelChips = inShape ? panelChipsIn : [];
  const layerExtra = input.panelSpec
    ? panelChips.filter((c) => !layerAdmitted(input.panelSpec, c.layer))
      .map((c) => c.name + ' [' + c.layer + ']')
    : [];
  // The KIT half: the strategy projection instead of the ladder
  // (`kitProjectionFor`). Supplied only for kit categories — a chip whose
  // NAME is in the plan but whose LAYER the projection did not pick is still
  // a finding, which is the half the name-only comparison could never see.
  const kitPairs = input.kitPairs || null;
  const kitExtra = kitPairs
    ? panelChips.filter((c) => !kitPairs.has(c.name + '\u0000' + c.layer))
      .map((c) => c.name + ' [' + c.layer + ']')
    : [];
  return {
    drift: panelExtra.length > 0 || packExtra.length > 0 || layerExtra.length > 0
      || kitExtra.length > 0 || shapeLeak || invisible.length > 0
      || packNotAnswered.length > 0 || packNotInSummary.length > 0,
    panelExtra,
    packExtra,
    layerExtra,
    kitExtra,
    shapeLeak,
    invisible,
    unanswered,
    packNotAnswered,
    packNotInSummary,
    packPickDiffs,
    // Same named condition, different MAGNITUDE (bare token is advisory by
    // contract, the forecast's number can be critical). Reported, never failed.
    severitySplit: planNames.join('|') !== packPlanNames.join('|'),
  };
}

export function loadPanelHarness(file = HARNESS_FILE) {
  const src = read(file);
  const at = src.indexOf(HARNESS_START);
  const end = src.indexOf(HARNESS_END);
  if (at === -1 || end === -1 || end <= at) {
    throw new Error('[audit:gear-parity] the mock-DOM harness in ' + file
      + ' could not be located (anchors: ' + JSON.stringify(HARNESS_START) + ' … ' + JSON.stringify(HARNESS_END) + ').'
      + ' This audit mounts the REAL panel; without the harness it would compare nothing and report clean forever.');
  }
  const factory = new Function('__dirname', 'require', 'process', 'console',
    src.slice(at, end) + '\n; return { loadPanel: loadPanel, createMockElement: createMockElement };');
  let H;
  try {
    H = factory(join(ROOT, 'src', 'panels'), require, process, console);
  } catch (err) {
    // A slice that evaluates but has no `loadPanel` throws a ReferenceError
    // here; rethrown with the reason, because "loadPanel is not defined" is
    // not a diagnosis a future reader can act on.
    throw new Error('[audit:gear-parity] the mock-DOM harness in ' + file
      + ' could not be evaluated: ' + (err && err.message ? err.message : err)
      + ' — refusing to sweep.');
  }
  if (!H || typeof H.loadPanel !== 'function') {
    throw new Error('[audit:gear-parity] the harness in ' + file + ' loaded but does not expose loadPanel — refusing to sweep.');
  }
  return H;
}

/** One vm sandbox with the three gear modules loaded, exactly as the shell
 *  module block loads them (GearTaxonomy → GearKit → GearPackCore). */
export function loadPackSurface() {
  // A REAL in-memory store, not a null stub: `_getOwnedClosetItems` reads
  // `td_gear_closet`, and the detector's "you already own this" promotion is the
  // half the sibling comparison is about. With a null stub the sandbox claimed
  // the user owned nothing, every row came back un-promoted, and the comparison
  // silently measured zero rows (the anti-no-op floor refuses that).
  const store = {};
  const win = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    console: { log() {}, warn() {}, error() {} },
    addEventListener() {},
  };
  const sb = { console, window: win, localStorage: win.localStorage, __store: store };
  sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(stripEsm(read('src/services/GearTaxonomy.mjs')), sb, { filename: 'GearTaxonomy.mjs' });
  vm.runInContext(stripEsm(read('src/services/GearKit.mjs')), sb, { filename: 'GearKit.mjs' });
  vm.runInContext(stripEsm(read('src/views/widgets/GearPackCore.mjs')), sb, { filename: 'GearPackCore.mjs' });
  const hasDetector = vm.runInContext('typeof _detectMissingMandatory', sb);
  if (hasDetector !== 'function') {
    throw new Error('[audit:gear-parity] GearPackCore._detectMissingMandatory is not callable in the sandbox — refusing to sweep.');
  }
  // The pack's OWN rule for the item a recommendation row packs under (owned
  // item when the row was promoted from the closet, its recommendation name
  // otherwise). The sibling comparison reads it, so a renamed or removed seam
  // must fail loudly instead of comparing rows against nothing.
  if (vm.runInContext('typeof _recChecklistName', sb) !== 'function') {
    throw new Error('[audit:gear-parity] GearPackCore._recChecklistName is not callable in the sandbox — refusing to sweep.');
  }
  return sb;
}

/** Mount the REAL optimizer for one scenario and return its rendered markup.
 *  Every reader below shares ONE mount, so a scenario is rendered once. */
export function mountPanelFor(H, scenario, panelFile = PANEL_BASENAME) {
  const win = H.loadPanel(panelFile, {
    localStorage: {
      getItem: (k) => ({
        td_gop_cat: scenario.cat,
        td_gop_view: 'table',
        td_gop_mode: scenario.mode,
        td_gop_sim: '1',
        td_gop_temp: String(scenario.temp),
        td_gop_weather: scenario.weather.key,
        td_gop_style: scenario.shape,
        td_gop_act: ACTIVITY,
      }[k] || null),
      setItem() {}, removeItem() {},
    },
    cachedGearItems: CLOSET,
    globalShowToast() {}, globalShowConfirmDialogV2() {},
    globalShowAddGearModalWithPrefilledItem() {}, API: null,
  });
  return win.GearOptimizerPanel.getContent({});
}

/** The optimizer's CATALOG chips, as `{ name, layer }` pairs. Only
 *  `data-chip-sug` is read: an OWNED chip (`data-chip-id`) names something in
 *  the closet, which is not an engine recommendation at all.
 *
 *  The pair is read as ONE unit, and a partial read throws: the markup writes
 *  `data-chip-sug="…" data-chip-layer="…"`, so a reordered or renamed pair
 *  would silently shrink this reader to zero chips — the exact failure mode
 *  that makes a gate report green forever. */
export function readCatalogChips(html, label) {
  const chips = [];
  const seen = new Set();
  for (const m of html.matchAll(/data-chip-sug="([^"]*)"\s+data-chip-layer="([^"]*)"/g)) {
    const name = decodeAttr(m[1]);
    const layer = decodeAttr(m[2]);
    const key = name + '\u0000' + layer;
    if (seen.has(key)) continue;
    seen.add(key);
    chips.push({ name: name, layer: layer });
  }
  // A partial read is the failure mode this reader must never have: a chip
  // that stopped carrying its layer would make every comparison pass by
  // omission. Zero chips for ONE scenario is legitimate (a category may have
  // nothing to suggest); zero chips for the WHOLE sweep is what the
  // anti-no-op floor refuses.
  const occurrences = (html.match(/data-chip-sug=/g) || []).length;
  if (chips.length !== occurrences) {
    throw new Error('[audit:gear-parity] read ' + chips.length + ' of ' + occurrences
      + ' suggestion chips for ' + label + ' — the chip markup changed shape'
      + ' (expected data-chip-sug="…" data-chip-layer="…") and a partial read is not a comparison.');
  }
  return chips;
}

export function panelChipsFor(H, scenario, panelFile = PANEL_BASENAME) {
  return readCatalogChips(mountPanelFor(H, scenario, panelFile), scenario.cat);
}

/** The OWNED chips' names — the items the optimizer answers WITH, read from the
 *  chip's own `gop-c-name` (its `data-chip-id` is a closet index, and resolving
 *  that index here would make this reader depend on the fixture's id scheme).
 *
 *  A partial read throws, for the same reason the catalog reader does: these
 *  are an ANSWER, so a reader that quietly returned fewer of them would make
 *  the sibling comparison below pass by omission. */
export function readOwnedChipNames(html) {
  const names = [];
  const seen = new Set();
  for (const m of html.matchAll(/<span class="gop-chip[^"]*"[^>]*data-chip-id="[^"]*"[^>]*>[\s\S]*?<span class="gop-c-name">([^<]*)<\/span>/g)) {
    const name = decodeAttr(m[1]).trim();
    // A chip with no name is a DEFECT, never an answer to skip quietly: the
    // mark here is how a blank cross-category reuse chip (an empty array
    // wrapped into `xReuse`) was found, and skipping it would have hidden both
    // the phantom and its coverage credit.
    if (!name) {
      throw new Error('[audit:gear-parity] an owned chip rendered with NO name — a blank chip is a defect,'
        + ' not an answer (markup: ' + m[0].slice(0, 160) + ')');
    }
    if (seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  const occurrences = (html.match(/<span class="gop-chip[^"]*"[^>]*data-chip-id="/g) || []).length;
  if (names.length !== occurrences) {
    throw new Error('[audit:gear-parity] read ' + names.length + ' of ' + occurrences
      + ' owned chip name(s) — the chip markup changed shape (expected a chip carrying'
      + ' data-chip-id="…" and a nested gop-c-name) and a partial read is not a comparison.');
  }
  return names;
}

/** The Pack Summary's item names, as its dialog renders them. The slice ends at
 *  the footer so a name in another dialog cannot be read as a summary row. */
export function readSummaryNames(html) {
  const at = html.indexOf('summary-modal-items-list');
  if (at === -1) return null;
  const end = html.indexOf('summary-modal-footer', at);
  const seg = html.slice(at, end === -1 ? undefined : end);
  const names = [];
  for (const m of seg.matchAll(/summary-item-name">([^<]*)</g)) {
    const name = decodeAttr(m[1]);
    if (name && names.indexOf(name) === -1) names.push(name);
  }
  return names;
}

/** ONE mount, BOTH of the optimizer's own answers for a scenario: the chips it
 *  drew (catalog + owned) and the pack summary it would pack. */
export function panelAnswersFor(H, scenario, panelFile = PANEL_BASENAME) {
  const html = mountPanelFor(H, scenario, panelFile);
  const chips = readCatalogChips(html, scenario.cat);
  const ownedNames = readOwnedChipNames(html);
  const catalogNames = [];
  for (const c of chips) if (catalogNames.indexOf(c.name) === -1) catalogNames.push(c.name);
  const answerNames = catalogNames.slice();
  for (const n of ownedNames) if (answerNames.indexOf(n) === -1) answerNames.push(n);
  return {
    chips: chips,
    catalogNames: catalogNames,
    ownedNames: ownedNames,
    answerNames: answerNames,
    summaryNames: readSummaryNames(html),
    renderedLayers: readRenderedLayers(html, scenario.cat),
  };
}

/** The catalog NAMES the optimizer's chips carry (one per chip). */
export function panelNamesFor(H, scenario, panelFile = PANEL_BASENAME) {
  const names = [];
  for (const c of panelChipsFor(H, scenario, panelFile)) {
    if (names.indexOf(c.name) === -1) names.push(c.name);
  }
  return names;
}

/** EVERY layer the mount drew a chip on — catalog AND owned. The absence half
 *  asks "did anything answer this required layer?", and an owned chip is as
 *  much an answer as a catalog one: a closet that owns the layer means the panel
 *  has nothing to suggest there, which is the CORRECT render. Read with the
 *  same both-halves discipline as `readCatalogChips`, and it throws rather than
 *  reporting a partial list — an absence check fed a shrinking reader invents
 *  findings, which is the one direction this half must never err in. */
export function readRenderedLayers(html, label) {
  const layers = new Set();
  for (const m of html.matchAll(/data-chip-(?:sug|id)="[^"]*"\s+data-chip-layer="([^"]*)"/g)) {
    layers.add(decodeAttr(m[1]));
  }
  const occurrences = (html.match(/data-chip-layer="/g) || []).length;
  if (layers.size === 0 && occurrences > 0) {
    throw new Error('[audit:gear-parity] read 0 layers of ' + occurrences + ' chips for ' + label
      + ' — the chip markup changed shape and the absence half cannot be trusted.');
  }
  return layers;
}

/** The pack's advisory rows for one scenario, through its own resolver. `packs`
 *  is the item the row would actually CHECK (GearPackCore's own
 *  `_recChecklistName`: the promoted closet match when the user owns one, its
 *  recommendation name otherwise) — the identity the sibling comparison needs,
 *  because the optimizer answers the same slot with the same item. */
export function packRowsFor(sb, scenario) {
  sb.__items = JSON.parse(JSON.stringify(TRIP_ITEMS));
  // The OWNED closet the detector's promotion scans (`_getOwnedClosetItems`:
  // GearRepository + `td_gear_closet`). Seeded from the same fixture the
  // optimizer is mounted with, so both surfaces own one closet — see TRIP_ITEMS
  // for why the trip list is the narrower half.
  sb.__store.td_gear_closet = JSON.stringify(CLOSET);
  // The pack's default mode is `recommended` (an absent key resolves to it), but
  // this sweep is still a RECOMMENDED-mode parity claim stated explicitly - it
  // asks whether the rows the pack names are the ones the engine recommends for
  // that scenario - so it states the mode it audits. Without it the audit
  // compared a weather-independent list against a per-scenario plan and
  // reported 48 phantom findings (every scenario naming the trip's own
  // Insulation row, which no plan for that band contains).
  sb.__store.td_gear_pack_strategy = 'recommended';
  sb.__wx = {
    tempLow: scenario.temp, tempHigh: scenario.temp + 8,
    rain: scenario.weather.rainPercent, windKmh: scenario.weather.windKmh,
    tripTempKnown: true, hasLive: true,
  };
  sb.__draft = Object.assign({ activity: ACTIVITY }, draftForShape(scenario.shape));
  vm.runInContext(
    'window.draftTripData = __draft;'
    + '__out = JSON.stringify(_detectMissingMandatory(__items, __wx, __draft)'
    + '.map(function (r) { return { name: r._name, cat: String(r.category || \'\'),'
    + ' layer: r._layer ? String(r._layer.cls || r._layer) : \'\', packs: _recChecklistName(r),'
    + ' owned: !!r._closetMatch }; }));',
    sb);
  return JSON.parse(sb.__out)
    .filter((r) => r.cat === scenario.cat)
    .map((r) => ({ name: r.name, layer: r.layer, packs: r.packs, owned: !!r.owned }));
}

/** The pack's row names (the layer half is deliberately not compared here —
 *  see the note in the sweep). */
export function packNamesFor(sb, scenario) {
  return packRowsFor(sb, scenario).map((r) => r.name);
}

/** The items the pack's own recommendation rows would PACK for one scenario —
 *  the pack's answer, read through its own seam, deduped. `ownedOnly` keeps
 *  just the rows the user's OWN closet answered (a promoted `_closetMatch`),
 *  which is the half the sibling comparison fails on — see the header. */
export function packPackedNamesFor(sb, scenario, ownedOnly) {
  return packPackedEntriesFor(sb, scenario, ownedOnly).map((e) => e.name);
}

/** The same rows WITH the layer each pack row answers — the SECTION a pick-diff
 *  is reported against. A name alone cannot say whether the two surfaces are
 *  arguing about the same column, and "different items for the same section" is
 *  the agreement this gate owns. */
export function packPackedEntriesFor(sb, scenario, ownedOnly) {
  const out = [];
  const seen = new Set();
  for (const r of packRowsFor(sb, scenario)) {
    if (!r.packs) continue;
    if (ownedOnly && !r.owned) continue;
    if (seen.has(r.packs)) continue;
    seen.add(r.packs);
    out.push({ name: r.packs, layer: r.layer || '?' });
  }
  return out;
}

/** Names in `a` that `b` does not have — the informative half of a severity
 *  split, so the report states what CHANGED instead of two full plans. */
export function diffNames(a, b) {
  return (a || []).filter((n) => (b || []).indexOf(n) === -1);
}

const planNamesOf = (plan, cat) => (((plan.categories || {})[cat] || {}).suggestions || []).map((e) => e.name);

/**
 * Walk the whole grid. Returns the counts the CLI reports and the tests pin —
 * `scenarios` in particular: a sweep that measured nothing is the one failure
 * this gate must never allow itself.
 */
export async function runGearParityAudit() {
  const { GearKit: GK } = await import(pathToFileURL(join(ROOT, 'src', 'services', 'GearKit.mjs')).href);
  const { GearTaxonomy } = await import(pathToFileURL(join(ROOT, 'src', 'services', 'GearTaxonomy.mjs')).href);
  const H = loadPanelHarness();
  const pack = loadPackSurface();

  const allCategories = GearTaxonomy.ORDER.slice();
  // Which categories does the ENGINE plan at all? The taxonomy's order is the
  // contract; a category the plan does not know is reported as OUT OF CONTRACT
  // rather than compared (an unplanned category has no right answer to compare
  // against). `Backpack` used to be exactly that — a category the surfaces
  // displayed and the engine never planned, which is why its carry
  // recommendation had nowhere to go.
  const probePlan = GK.strategyPlan('recommended', {
    tempKey: GK.bandForTemp(16), activity: ACTIVITY, shape: 'overnight', weather: 'clear',
  });
  const categories = allCategories.filter((c) => !!probePlan.categories[c]);
  const unplanned = allCategories.filter((c) => !probePlan.categories[c]);
  if (categories.length !== allCategories.length) {
    throw new Error('[audit:gear-parity] the taxonomy lists ' + allCategories.length
      + ' categories and the engine plans ' + categories.length + ' (unplanned: ' + unplanned.join(', ')
      + ') — every taxonomy category must be a PLANNED one; a category the plan '
      + 'does not answer for is a category whose recommendations no surface can render.');
  }
  if (categories.length < MIN_PLANNED_CATEGORIES) {
    throw new Error('[audit:gear-parity] the engine plans only ' + categories.length
      + ' categor' + (categories.length === 1 ? 'y' : 'ies') + ' (expected ≥ ' + MIN_PLANNED_CATEGORIES
      + ') — the plan vocabulary changed or failed to load; refusing to sweep.');
  }

  // Which categories the requirement-scope half covers (the matrix ones).
  const layerCategories = categories.filter((c) => !(GK.isKit && GK.isKit(c)));
  // …and which the kit-projection half covers instead.
  const kitCategories = categories.filter((c) => GK.isKit && GK.isKit(c));
  // The engine-side activity sweep, run with the panel sweep and reported
  // separately: the panel mounts ONE activity, so this is the only half that
  // asks what the catalog can answer for a RUN or a RIDE.
  const activityCoverage = activityCoverageHoles(GK);
  const scenarios = buildScenarios(categories);
  const notes = [];
  // The absence half's own counters, floored like every other half below: a
  // sweep that checked nothing would report "nothing invisible" forever.
  let invisibleDrift = 0;
  let absenceChecked = 0;
  const invisibleExamples = [];
  const unansweredRoles = new Set();
  const severitySplits = [];
  const answered = {};
  let panelNamed = 0;
  let packNamed = 0;
  let layerDrift = 0;
  let kitDrift = 0;
  let kitChecked = 0;
  let siblingDrift = 0;
  let summaryDrift = 0;
  let packedCompared = 0;
  let pickDiffs = 0;
  const pickDiffExamples = [];
  // The SECTION set the CLI gate judges: one key per (category, shape, band,
  // weather, mode, pack layer) where the two surfaces named different items.
  const pickDiffSections = new Set();
  const pickDiffSectionNames = {};

  for (const scenario of scenarios) {
    const band = GK.bandForTemp(scenario.temp);
    // LIKE FOR LIKE: each surface is compared with the plan for ITS OWN input.
    // The panel's classic picks are bare tokens (advisory BY CONTRACT —
    // `weatherSeverity` has no number to compare); its severity picks hand the
    // catalog the structured forecast a real one supplies, and the ladder
    // reads the token `normWeather` resolves from that same input.
    const panelCatalogInput = scenario.weather.structured
      ? { rainPercent: scenario.weather.rainPercent, windKmh: scenario.weather.windKmh }
      : scenario.weather.key;
    const panelLadderToken = GK.normWeather(panelCatalogInput);
    const planPanel = GK.strategyPlan(scenario.mode, {
      tempKey: band, activity: ACTIVITY, shape: scenario.shape, weather: panelCatalogInput,
    });
    // The pack's mandatory detector has no mode input, so its own contract is
    // the recommended plan.
    const planPack = GK.strategyPlan('recommended', {
      tempKey: band, activity: ACTIVITY, shape: scenario.shape,
      weather: { rainPercent: scenario.weather.rainPercent, windKmh: scenario.weather.windKmh },
    });
    const entry = (planPanel.categories || {})[scenario.cat] || {};
    const planNames = planNamesOf(planPanel, scenario.cat);
    const packPlanNames = planNamesOf(planPack, scenario.cat);
    // ONE mount per scenario, read for BOTH of the optimizer's own answers —
    // the chips (catalog + owned) and the Pack Summary it would pack — plus
    // what the pack's own rows would pack, for the sibling half below.
    const answers = panelAnswersFor(H, scenario);
    const panelChips = answers.chips;
    const panelNames = answers.catalogNames;
    const packNames = packNamesFor(pack, scenario);
    const packPacked = packPackedNamesFor(pack, scenario);
    const packOwned = packPackedNamesFor(pack, scenario, true);
    const packedEntries = packPackedEntriesFor(pack, scenario);
    // Why the sibling half may be skipped for this scenario — both are inputs
    // the two surfaces were never given in common: the pack's detector has no
    // mode (it answers the RECOMMENDED plan while an Ultralight scenario asks
    // the panel the ultralight question), and a bare weather TOKEN on the
    // simulator side vs the forecast NUMBERS the pack gets is the documented
    // magnitude split.
    const siblingExempt = scenario.mode !== 'recommended'
      || (planNames.join('|') !== packPlanNames.join('|') && !scenario.weather.structured);
    // The requirement scope for the PANEL's own input (its ladder reads the
    // token — never the raw numbers — so a severity pick promotes the ANSWER
    // without moving a requirement; the pack passes the forecast numbers). The
    // pack's rows are only name-compared — its detector emits rows for
    // mandatory layers by construction, and its `_layer.cls` vocabulary is a
    // presentation mapping, not the spec's key (see the header). The ladder
    // half applies to the MATRIX categories only; a KIT category is checked
    // against the strategy projection instead (see the header + the helper).
    const isKitCat = !!(GK.isKit && GK.isKit(scenario.cat));
    const panelSpec = isKitCat ? null
      : GK.requiredLayersForMode(scenario.cat, band, panelLadderToken, scenario.mode, scenario.shape);
    const kitPairs = isKitCat ? kitProjectionFor(GK, planPanel, scenario.cat) : null;
    if (kitPairs) kitChecked++;

    // The ABSENCE half's input: the layers this category's plan REQUIRES for
    // this exact input, from the same requirement spec the ladder half uses (and
    // the kit projection's ladder for a kit category, since `panelSpec` is null
    // there). `anyOf` groups are expanded to their members: the group is
    // satisfied by ONE member, so every member being unrendered is the finding,
    // while one member answering is enough.
    const absenceSpec = panelSpec
      || GK.requiredLayersForMode(scenario.cat, band, panelLadderToken, scenario.mode, scenario.shape);
    // One entry per REQUIREMENT: a plain layer, or an `anyOf` group kept whole
    // (the group is satisfied by one member, so it is checked as one).
    const requiredLayers = (absenceSpec.req || []).map((l) => [l].concat());
    for (const group of (absenceSpec.anyOf || [])) requiredLayers.push(group.slice());
    // `Other`'s single role is a presentation bucket, not a layer the panel can
    // draw a chip on (its own `Other` key is the catalog's layer name, and the
    // kit view drops it), and `Companion` is plugin-gated: with the Adventure
    // Team plugin off the panel does not offer the category at all, so demanding
    // a chip there would be demanding a control the user cannot have.
    const absenceLayers = requiredLayers
      .filter((req) => !(req.length === 1 && req[0] === 'Other'))
      .filter(() => scenario.cat !== 'Other' && scenario.cat !== 'Companion');
    if (absenceLayers.length) absenceChecked++;
    // The layers the plan HAS a catalog row for, so the absence half can tell a
    // recommendation nothing rendered from a role the catalog cannot fill.
    const planLayers = new Set(((planPanel.categories || {})[scenario.cat] || {}).suggestions || []
      .map((e) => e.layer));
    // Ultralight's documented Sleep → Clothing reuse: the cell answers with a
    // borrowed garment, so the chip's layer is the borrower's.
    const crossCategoryReuse = scenario.cat === 'Sleep' && scenario.mode === 'ultralight';

    panelNamed += panelNames.length;
    packNamed += packNames.length;
    if (panelNames.length || packNames.length) answered[scenario.cat] = (answered[scenario.cat] || 0) + 1;

    const verdict = compareScenario({
      planNames, packPlanNames, panelNames, packNames,
      panelChips, panelSpec, kitPairs,
      requiredLayers: absenceLayers,
      renderedLayers: answers.renderedLayers,
      planLayers,
      crossCategoryReuse,
      // The sibling half: what the pack would pack, against what the optimizer
      // ANSWERS (chips) and what its Pack Summary LISTS. The summary is a gear
      // list, so it drops intake BY CONTRACT (§12b/§12c) — that exemption is
      // the KIT categories' alone, which is why the summary half is scoped to
      // the matrix ones while the chip half covers every planned category.
      packPacked,
      packOwned,
      siblingExempt,
      panelAnswerNames: answers.answerNames,
      summaryNames: answers.summaryNames,
      summaryInScope: !isKitCat,
      inShape: entry.inShape !== false,
    });
    const label = scenario.cat + ' · ' + scenario.shape + ' · ' + scenario.temp + '°C · '
      + scenario.weather.key + ' · ' + scenario.mode;
    layerDrift += verdict.layerExtra.length;
    kitDrift += verdict.kitExtra.length;
    for (const l of verdict.invisible) {
      invisibleDrift++;
      const line = scenario.cat + '::' + l;
      if (invisibleExamples.indexOf(line) === -1 && invisibleExamples.length < 12) invisibleExamples.push(line);
    }
    for (const l of verdict.unanswered) {
      unansweredRoles.add(scenario.cat + '::' + l);
    }
    siblingDrift += verdict.packNotAnswered.length;
    summaryDrift += verdict.packNotInSummary.length;
    // Count only what was actually COMPARED: an exempt scenario's owned rows
    // went unjudged, and reporting them as "compared" inflated the number the
    // floor and the reader trust.
    packedCompared += siblingExempt ? 0 : packOwned.length;
    pickDiffs += verdict.packPickDiffs.length;
    for (const n of verdict.packPickDiffs) {
      const line = scenario.cat + ': ' + n;
      if (pickDiffExamples.indexOf(line) === -1 && pickDiffExamples.length < 8) pickDiffExamples.push(line);
      const entry = packedEntries.filter((e) => e.name === n)[0] || { layer: '?' };
      const section = scenario.cat + '::' + scenario.shape + '::' + band + '::'
        + scenario.weather.key + '::' + scenario.mode + '::' + entry.layer;
      pickDiffSections.add(section);
      if (!pickDiffSectionNames[section]) pickDiffSectionNames[section] = n;
    }
    if (verdict.drift) {
      notes.push(label
        + (verdict.panelExtra.length ? '\n    panel names an item outside its own input\'s plan: ' + JSON.stringify(verdict.panelExtra) : '')
        + (verdict.layerExtra.length ? '\n    panel puts a catalog chip on a layer this trip does not require: ' + JSON.stringify(verdict.layerExtra) : '')
        + (verdict.kitExtra.length ? '\n    panel names a kit role the strategy projection does not select: ' + JSON.stringify(verdict.kitExtra) : '')
        + (verdict.packExtra.length ? '\n    pack names an item outside its own input\'s plan: ' + JSON.stringify(verdict.packExtra) : '')
        + (verdict.packNotAnswered.length ? '\n    the pack would PACK an item the optimizer never answers this weather with: ' + JSON.stringify(verdict.packNotAnswered) : '')
        + (verdict.packNotInSummary.length ? '\n    ...and the simulated Pack Summary does not list it: ' + JSON.stringify(verdict.packNotInSummary) : '')
        + (verdict.invisible.length ? '\n    NOTHING RENDERS this required layer: ' + JSON.stringify(verdict.invisible) + ' (the plan requires it; no chip answered)' : '')
        + (verdict.shapeLeak ? '\n    OUT-OF-SHAPE LEAK: the pack named ' + packNames.length + ' row(s) for a category the trip does not plan' : ''));
    } else if (verdict.severitySplit && !scenario.weather.structured) {
      // Scoped to the CLASSIC picks on purpose: they are the ones whose input
      // is a bare token (no magnitude to compare), so the report keeps its
      // one meaning. A severity pick hands the catalog the same structured
      // numbers the pack gets, so any difference there is a finding, not an
      // informational split.
      severitySplits.push(label + ': token-only=' + JSON.stringify(diffNames(planNames, packPlanNames))
        + ' forecast-only=' + JSON.stringify(diffNames(packPlanNames, planNames)));
    }
  }

  return {
    categories,
    unplanned,
    scenarios: scenarios.length,
    measured: scenarios.length,
    drift: notes.length,
    notes,
    severitySplits,
    layerCategories,
    kitCategories,
    kitChecked,
    kitDrift,
    answered,
    panelNamed,
    packNamed,
    layerDrift,
    activityCoverage,
    invisibleDrift,
    absenceChecked,
    invisibleExamples,
    unansweredRoles: [...unansweredRoles],
    siblingDrift,
    summaryDrift,
    packedCompared,
    pickDiffs,
    pickDiffExamples,
    pickDiffSections: [...pickDiffSections].sort(),
    pickDiffSectionNames,
  };
}

// The recorded legacy set of pick-difference SECTIONS (§13). A checkout with no
// file has an EMPTY set, so every difference fails — the gate fails closed, and
// "I forgot the baseline" is a red gate rather than a silent exemption.
export const PICK_BASELINE_FILE = join(ROOT, 'scripts', 'gear-parity-pick-baseline.json');

export function loadPickBaseline(file = PICK_BASELINE_FILE) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return new Set(Array.isArray(parsed.sections) ? parsed.sections : []);
  } catch (_) {
    return new Set();
  }
}

/** The sections NOT excused by the baseline — the ones that fail the gate. Pure,
 *  so the CLI branch is tested by value rather than trusted by eye. */
export function pickBaselineGaps(sections, baseline) {
  const have = baseline instanceof Set ? baseline : new Set(baseline || []);
  return (sections || []).filter((s) => !have.has(s));
}

/**
 * The anti-no-op floor, as a pure function so the tests can drive it with a
 * silent surface instead of trusting the CLI branch by eye. A sweep that read
 * nothing passes a drift check trivially — this is what makes that failure
 * mode impossible: every planned category must have produced at least one
 * answer, and neither reader may have come back empty.
 */
export function auditFloorProblems(result) {
  const problems = [];
  if (result.panelNamed === 0) problems.push('the optimizer rendered no catalog names');
  if (result.packNamed === 0) problems.push('the pack detector returned no rows');
  const silent = (result.categories || []).filter((c) => !(result.answered || {})[c]);
  if (silent.length) problems.push('no answer for: ' + silent.join(', '));
  if (!(result.scenarios > 0)) problems.push('the scenario grid measured nothing');
  // The kit-projection half must actually have run: a sweep that silently
  // built no projection (a renamed `isKit`, a dropped helper call) would
  // compare nothing there and report green forever — the same failure mode as
  // a silent reader, one half over.
  if (!(result.kitChecked > 0)) problems.push('the kit projection half never ran');
  // The sibling half must have compared something: a `_recChecklistName` that
  // came back empty (a renamed seam, a row shape change), or a fixture whose
  // closet answers nothing the pack asks about, would make "the pack agrees with
  // the optimizer" true of ZERO rows — the same green-forever failure mode as a
  // silent reader, one half over.
  // …and so must the ABSENCE half. It is the half with no floor of its own in
  // the readers above: a sweep that stopped computing `requiredLayers` (a
  // renamed spec, a filter that emptied the list) would report "nothing
  // invisible" for ever, which is exactly the false green this gate exists to
  // prevent. Every planned category but the two documented exemptions must
  // contribute at least one required layer to check.
  if (!(result.absenceChecked > 0)) {
    problems.push('the absence half never checked a required layer — nothing invisible is not the same as nothing missing');
  }
  // …and the activity sweep, which is the only half that asks about a sport the
  // panel did not mount. A sweep that stopped iterating activities (a renamed
  // `ACTIVITY_IDS`, a filter that emptied the list) would report "no unanswerable
  // required role" for ever — the same green-forever shape as every other floor
  // here, and the one that would have hidden both real holes of this series.
  if (!(result.activityCoverage && result.activityCoverage.checked > 0)) {
    problems.push('the activity coverage sweep checked no plan — a per-sport catalog with no sweep is how cycling lost its headwear');
  }
  if (!(result.packedCompared >= MIN_OWNED_ROWS)) {
    problems.push('the sibling half compared ' + result.packedCompared + ' OWNED pack row item(s) against'
      + ' the optimizer (expected at least ' + MIN_OWNED_ROWS + ') — a sweep that stopped asking for an'
      + ' owned item is not agreement');
  }
  return problems;
}

async function main() {
  const result = await runGearParityAudit();

  console.log('[audit:gear-parity] categories planned by the engine: ' + result.categories.length
    + ' (' + result.categories.join(', ') + ')');
  if (result.unplanned.length) {
    console.log('[audit:gear-parity] out of contract (no engine plan to compare): ' + result.unplanned.join(', '));
  }
  console.log('[audit:gear-parity] scenarios compared: ' + result.scenarios
    + ' (category × shape × temp × weather × mode)');
  console.log('[audit:gear-parity] weather axis: ' + WEATHERS.map((w) => w.key).join(', ')
    + ' (' + WEATHERS.filter((w) => w.structured).length + ' severity picks hand the catalog structured numbers)');
  console.log('[audit:gear-parity] catalog names read: optimizer ' + result.panelNamed
    + ', pack ' + result.packNamed);
  console.log('[audit:gear-parity] surfaces naming an item outside their own input\'s plan: ' + result.drift);
  console.log('[audit:gear-parity] catalog chips on a layer the trip does not require: ' + result.layerDrift
    + ' (requirement-scope half covers ' + result.layerCategories.length + ' matrix categor'
    + (result.layerCategories.length === 1 ? 'y' : 'ies') + ': ' + result.layerCategories.join(', ') + ')');
  console.log('[audit:gear-parity] kit chips outside the engine strategy projection: ' + result.kitDrift
    + ' (kit half covers ' + result.kitChecked + ' scenario(s) across '
    + (result.kitCategories || []).length + ' categor'
    + ((result.kitCategories || []).length === 1 ? 'y' : 'ies') + ': ' + (result.kitCategories || []).join(', ') + ')');
  console.log('[audit:gear-parity] required layers the CATALOG cannot answer, per ACTIVITY: '
    + (result.activityCoverage ? result.activityCoverage.holes.length : '?')
    + ' — ' + (result.activityCoverage ? result.activityCoverage.checked : 0)
    + ' activity × band × weather × mode × shape plan(s) inspected (the panel sweep mounts one activity; this covers the rest)');
  console.log('[audit:gear-parity] required layers NOTHING rendered (the absence half): ' + result.invisibleDrift
    + ' — checked ' + result.absenceChecked + ' scenario(s) with at least one required layer'
    + (result.invisibleExamples.length ? ' · e.g. ' + result.invisibleExamples.slice(0, 6).join(', ') : ''));
  if ((result.unansweredRoles || []).length) {
    console.log('[audit:gear-parity] required roles the CATALOG cannot answer at some bands (reported, never failed — a gear-policy question, not a surface fix): '
      + result.unansweredRoles.length + ' · ' + result.unansweredRoles.slice(0, 8).join(', '));
  }
  console.log('[audit:gear-parity] sibling answers compared: ' + result.packedCompared
    + ' OWNED pack row item(s) against the optimizer for the SAME weather — the pack named '
    + result.siblingDrift + ' it never answers with, and ' + result.summaryDrift
    + ' its simulated Pack Summary does not list (that summary is a GEAR list: intake drops by contract)');
  // BLOCKING — by SECTION, not by count. This is the RAW detector's per-layer
  // pick against the simulator's answer; a difference is "two surfaces name
  // different items for the same section", which is exactly what this gate owns
  // (user request 2026-11-24). The recorded legacy set is a FILE, not a magic
  // number: a NEW section fails, and so does a fresh checkout that ships no
  // baseline. `--write-pick-baseline` records the current set deliberately.
  const pickBaseline = loadPickBaseline();
  if (process.argv.includes('--write-pick-baseline')) {
    writeFileSync(PICK_BASELINE_FILE, JSON.stringify({
      note: 'Recorded legacy pick-policy differences (audit:gear-parity §13). A NEW section FAILS the gate; regenerate deliberately with --write-pick-baseline.',
      sections: result.pickDiffSections,
    }, null, 2) + '\n');
    console.log('[audit:gear-parity] recorded ' + result.pickDiffSections.length + ' pick-diff section(s) in ' + PICK_BASELINE_FILE);
  }
  const baselineNow = process.argv.includes('--write-pick-baseline') ? loadPickBaseline() : pickBaseline;
  const unrecordedPicks = pickBaselineGaps(result.pickDiffSections, baselineNow);
  console.log('[audit:gear-parity] catalog picks the pack\'s DETECTOR would pack and the optimizer answers differently: '
    + result.pickDiffs + ' pick(s) across ' + result.pickDiffSections.length + ' section(s) — '
    + (result.pickDiffSections.length - unrecordedPicks.length) + ' recorded legacy (§13), '
    + unrecordedPicks.length + ' UNRECORDED (the gate fails on these)'
    + (process.argv.includes('--list-picks') ? '' : ' · --list-picks lists every section'));
  if (process.argv.includes('--list-picks')) {
    for (const s of result.pickDiffSections) {
      console.log('  ' + (baselineNow.has(s) ? '·' : '✗') + ' ' + s + ' → pack packs '
        + JSON.stringify(result.pickDiffSectionNames[s]));
    }
  } else {
    for (const ex of result.pickDiffExamples) console.log('  · ' + ex);
  }
  if (unrecordedPicks.length) {
    console.error('');
    console.error('✗ audit:gear-parity: ' + unrecordedPicks.length
      + ' section(s) where the checklist and the optimizer name different items, not in the recorded baseline:');
    for (const s of unrecordedPicks) {
      console.error('  - ' + s + ' → the pack packs ' + JSON.stringify(result.pickDiffSectionNames[s])
        + ', the optimizer answers this section with different item(s)');
    }
    console.error('  One source of truth: make the pack ask the same policy as the optimizer,');
    console.error('  or record the section deliberately with --write-pick-baseline (and say why).');
    process.exit(1);
  }
  console.log('[audit:gear-parity] severity splits reported, not failed (classic bare token vs forecast magnitude): '
    + result.severitySplits.length);

  // Anti-no-op floor: the readers must have actually read something, in every
  // planned category. A surface quietly rendering nothing passes the drift
  // check above with flying colours — this is what makes that impossible.
  const problems = auditFloorProblems(result);
  if (problems.length) {
    console.error('');
    console.error('✗ audit:gear-parity: ' + problems.join('; ')
      + ' — a surface that renders nothing is not a surface that agrees.');
    process.exit(1);
  }

  // The activity sweep FAILS, after the floor and before the name comparison:
  // an unanswerable required role is a gap in the CATALOG, and it is a more
  // fundamental defect than a surface naming the wrong item — the plan asks for
  // gear the engine cannot suggest, so the user is told to buy nothing and left
  // with a hole. Both real instances of it were found by this half.
  if (result.activityCoverage && result.activityCoverage.holes.length) {
    console.error('');
    console.error('✗ audit:gear-parity: the catalog cannot answer ' + result.activityCoverage.holes.length
      + ' required layer(s) for some activity/band/weather combination:');
    for (const hole of result.activityCoverage.holes.slice(0, 20)) {
      console.error('  - ' + hole + ' — add the row for that sport, or stop requiring the role there');
    }
    console.error('  A required role with no pick is a hole, not a suggestion the user can decline.');
    process.exit(1);
  }
  if (result.drift) {
    console.error('');
    console.error('✗ audit:gear-parity: ' + result.drift + ' scenario(s) name an item (or fill a layer) the engine does not recommend '
      + 'for the input that surface was given:');
    for (const n of result.notes) console.error('  - ' + n);
    console.error('  Fix the surface (or teach the engine — but never let a surface answer on its own).');
    process.exit(1);
  }

  console.log('✓ audit:gear-parity: every catalog item either surface names is inside the engine plan for its own input,');
  console.log('  and every pick-difference section is one the baseline records.');

  if (result.severitySplits.length) {
    // Reported, never failed (see the header). Capped: 60-odd full plan dumps
    // pushed the one number that matters off the screen, and the delta is the
    // informative half anyway — --list-severity prints every scenario.
    const showAll = process.argv.includes('--list-severity');
    const shown = showAll ? result.severitySplits : result.severitySplits.slice(0, 12);
    console.log('\n=== severity-promoted picks (same named condition, no magnitude on the token side)');
    for (const s of shown) console.log('  · ' + s);
    if (!showAll && result.severitySplits.length > shown.length) {
      console.log('  … and ' + (result.severitySplits.length - shown.length) + ' more (--list-severity to print all)');
    }
  }
  process.exit(0);
}

const isDirectRun = process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((err) => {
    console.error('✗ audit:gear-parity: ' + (err && err.stack ? err.stack : err));
    process.exit(1);
  });
}
