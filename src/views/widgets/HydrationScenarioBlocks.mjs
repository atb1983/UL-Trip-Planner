/**
 * HydrationScenarioBlocks.mjs — the blocks that describe a scenario's PRACTICAL
 * consequences, rendered once for every surface that shows them.
 * ============================================================================
 *
 * The blocks used to live inside `HydrationTrackerFullWidget.mjs`, which meant
 * only one surface could ever show them. The plan requires the Hydration &
 * Nutrition panel to show the same blocks — and "the same" has to mean the same
 * RENDERER over the same data, not a second copy that drifts the first time a
 * rate or a sentence changes.
 *
 * TWO CONSUMERS, counted after Part E:
 *   · the carry bars and the resupply plan — the full widget's Active Trip body
 *     AND the panel;
 *   · the Adventure Crew editor — the panel only (the widget's dashboard crew
 *     editor was deleted with the second scenario surface).
 *
 * The limits and the shortfall are deliberately TWO renderers: `carryLimitsHtml`
 * states the cap as a proportion and is always drawn, while `resupplyPlanHtml`
 * exists only when a leg actually exceeds it (user request: "only show this when
 * we go over the limit").
 *
 * Everything here is a pure function of its arguments. `t` and `esc` are
 * injected, exactly like `MealPlanDoorway.mjs`: the two surfaces own their i18n
 * and escaping helpers, and a third copy of either is the drift this module
 * exists to stop. The i18n keys are the `widget.hydration.*` ones the widget
 * already used; the catalog is app-wide, so the panel resolves them through its
 * own `_t` without a second dictionary.
 *
 * The crew row's BOUNDS live here too (`CREW_WEIGHT_*`): they are the contract
 * for the row this module renders, so a surface does not get to pick its own
 * numbers for the same input.
 */

// The crew weight input's contract: the scenario service already owns these
// numbers (its stored `crew` patch is bounded by them), so this module IMPORTS
// them rather than declaring a second set that could drift by a decimal.
import { CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, CREW_WEIGHT_STEP } from '/js/services/HydrationScenario.mjs';

function _num(value, min, max, fallback) {
  var n = Number(value);
  if (!isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * The resupply plan: where the trip's need exceeds what can be carried, and how
 * much has to be gathered between stops.
 *
 * Renders NOTHING when the engine found no resupply point or no shortfall — the
 * block exists to state a shortfall, and the carry limit alone is already on the
 * controls that own it. Those controls are the CARRY BARS (`carryLimitsHtml`),
 * so the block no longer repeats the cap as a line of text: a limit is a
 * proportion of a load, and a bar states it better than a translated sentence.
 *
 * @param {?Object} result — `calculateScenario` output (reads `result.resupply`)
 * @param {function(string, string=): string} t
 * @param {function(*): string} esc
 * @param {Object=} opts — `{ simulator: true }` when the scenario has no trip
 *   behind it. The SHORTFALL is the same computation either way (the simulator
 *   states its own trip length, which is what splits it into legs); only the
 *   closing sentence differs, because "tag your resupply stops on the trip route
 *   card" points at a trip that does not exist.
 * @returns {string} markup, or '' when there is nothing to say
 */
function resupplyPlanHtml(result, t, esc, opts) {
  var optsIn = (opts && typeof opts === 'object') ? opts : {};
  var tr = typeof t === 'function' ? t : function (key, fallback) { return fallback; };
  var escFn = typeof esc === 'function' ? esc : function (v) { return String(v == null ? '' : v); };
  if (!result || !result.resupply || result.resupply.totalResupplyPoints === 0) return '';
  var rs = result.resupply;
  var legs = Array.isArray(rs.legsNeedingResupply) ? rs.legsNeedingResupply : [];
  var waterShort = 0, foodShort = 0;
  for (var i = 0; i < legs.length; i++) {
    waterShort += legs[i].waterShortfallL || 0;
    foodShort += legs[i].foodShortfallKg || 0;
  }
  // ONLY WHEN THE LOAD ITSELF IS OVER THE CAP (user instruction 2026-12-07:
  // "only show [the pack and gather line] … if we go over the limit"). A leg
  // can be long enough to overflow its cap while the trip's own figure still
  // fits inside it; the plan then has nothing to gather that the reader is not
  // already carrying, so it states nothing. Same rule as the coverage line and
  // the row chip: the cap is news only once what is CARRIED passes it.
  var capWater = Number(rs.waterCarryCapacityL);
  var capFood = Number(rs.foodCarryCapacityKg);
  var carriedWater = Number(rs.waterToCarryL);
  // A host that KNOWS what the bag actually carries states it (`foodCarriedKg`):
  // the panel's meal list can be empty while the engine still prices a food
  // requirement, and a resupply claim about food nobody picked is noise (user
  // report 2026-12-07: "if food is 0 why are we showing the resupply marker").
  var carriedFood = (optsIn.foodCarriedKg != null) ? Number(optsIn.foodCarriedKg) : Number(result.foodKg);
  // A payload written before the plan stated its loads still names the trip's
  // own totals: `waterToCarryL` is what the legs were measured against, and the
  // scenario total is the same figure on every surface that carries the plan.
  if (!isFinite(carriedWater)) carriedWater = Number(result.totalWater);
  if (!isFinite(carriedFood)) {
    var perLegFood = Number(rs.foodPerLegKg);
    carriedFood = isFinite(perLegFood)
      ? perLegFood * Math.max(1, Math.round(Number(rs.numLegs) || 0) || 1)
      : NaN;
  }
  var waterOver = waterShort > 0 && capWater > 0 && isFinite(carriedWater) && carriedWater > capWater;
  var foodOver = foodShort > 0 && capFood > 0 && isFinite(carriedFood) && carriedFood > capFood;
  if (!waterOver && !foodOver) return '';
  // WHAT IS PACKED vs WHAT IS GATHERED, per resource (user request 2026-12-07:
  // "align resupply card"). The card used to state only the gather, so its
  // litres and kilograms could not be checked against the carry lines on the
  // coverage bars. `packed` is the same rule the panel's gather line uses: the
  // heaviest leg carries its need minus the part it gathers, which is the cap
  // when a leg overflows. Older payloads without `legs` fall back to the cap.
  var allLegs = Array.isArray(rs.legs) ? rs.legs : [];
  function packed(kind) {
    var needField = kind === 'water' ? 'waterNeededL' : 'foodNeededKg';
    var shortField = kind === 'water' ? 'waterShortfallL' : 'foodShortfallKg';
    var cap = Number(kind === 'water' ? rs.waterCarryCapacityL : rs.foodCarryCapacityKg);
    var pack = 0;
    for (var ai = 0; ai < allLegs.length; ai++) {
      var need = Math.max(0, Number(allLegs[ai] && allLegs[ai][needField]) || 0);
      var cut = 0;
      for (var bi = 0; bi < legs.length; bi++) {
        if (legs[bi].leg === allLegs[ai].leg) cut = Math.max(0, Number(legs[bi][shortField]) || 0);
      }
      pack = Math.max(pack, need - cut);
    }
    if (!(pack > 0) && cap > 0) pack = cap;
    // Never report packing more than the carry cap.
    if (cap > 0 && pack > cap) pack = cap;
    return pack;
  }
  var trim = function (n) { return String(Math.round(n * 100) / 100); };
  // A line is TEXT plus, for a leg, the leg it states. The dialog turns the leg
  // lines into presses (see `legAction`); every other surface renders all of
  // them as the plain sentences they have always been.
  var lines = [];
  if (waterOver) {
    var waterPack = packed('water');
    lines.push({ text: waterPack > 0
      ? tr('widget.hydration.resupplyWaterPlan', 'Pack up to {pack} L of water \u00b7 gather {gather} L between resupply stops')
        .split('{pack}').join(trim(waterPack)).split('{gather}').join(trim(waterShort))
      : tr('widget.hydration.resupplyWaterNeed', 'You\u2019ll need to gather {n} L of water between resupply stops').replace('{n}', trim(waterShort)) });
  }
  if (foodOver) {
    var foodPack = packed('food');
    lines.push({ text: foodPack > 0
      ? tr('widget.hydration.resupplyFoodPlan', 'Pack up to {pack} kg of food \u00b7 gather {gather} kg between resupply stops')
        .split('{pack}').join(trim(foodPack)).split('{gather}').join(trim(foodShort))
      : tr('widget.hydration.resupplyFoodNeed', 'You\u2019ll need to gather {n} kg of food between resupply stops').replace('{n}', trim(foodShort)) });
  }
  // WHERE, leg by leg: a leg that ends at a TAGGED stop names it, so the
  // shortfall has an address. Legs running to the trip's own end have no stop to
  // name and add nothing here — the totals above already state them.
  for (var li = 0; li < legs.length; li++) {
    var leg = legs[li];
    if (!leg || !leg.nextStopLabel) continue;
    var items = [];
    if (leg.waterShortfallL > 0) items.push(tr('widget.hydration.resupplyLegWater', '{n}L water').replace('{n}', leg.waterShortfallL.toFixed(1)));
    if (leg.foodShortfallKg > 0) items.push(tr('widget.hydration.resupplyLegFood', '{n}kg food').replace('{n}', leg.foodShortfallKg.toFixed(2)));
    if (!items.length) continue;
    lines.push({
      leg: leg,
      text: tr('widget.hydration.resupplyLegLine', 'Leg {n} ({days}d) \u2014 gather {items} before {stop}')
        .replace('{n}', String(leg.leg))
        .replace('{days}', String(leg.days))
        .replace('{items}', items.join(' \u00b7 '))
        .replace('{stop}', leg.nextStopLabel)
    });
  }
  // Which plan is on screen, by name when the user's own stops made it: their
  // plan is not a request for tags they already saved.
  var stops = Array.isArray(rs.stops) ? rs.stops : [];
  var stopNames = [];
  for (var si = 0; si < stops.length; si++) {
    if (stops[si] && stops[si].label) stopNames.push(stops[si].label);
  }
  var note = stopNames.length
    ? tr('widget.hydration.resupplyStopsNamed', 'restock at {stops}').replace('{stops}', stopNames.join(' \u00b7 '))
    : (optsIn.simulator === true
      ? tr('widget.hydration.resupplyNoteSim', 'Pick the trip length above \u2014 each restock splits the scenario into legs, and the plan above keys off them.')
      : tr('widget.hydration.resupplyNote', 'Tag your resupply stops on the trip route card \u2014 each tagged stop ends a leg, and the plan above then keys off it.'));
  // SHORTCUT to where the caps ARE (user request 2026-11-22: "we need a short
  // cut to the preferences->hydratation->configuration"). The resupply plan is
  // a consequence of the carry limits, so the block that states it links to the
  // card that sets them instead of making the user hunt Preferences.
  // `hideConfig` drops it where the block is rendered OUTSIDE that panel — in
  // the shared resupply dialog, whose own action row carries the door, and where
  // `data-htfp-hnp-config` would have no handler to answer it.
  var configCta = optsIn.hideConfig === true ? ''
    : '<button type="button" class="htfp-resupply-cta" data-htfp-hnp-config="1">' +
      escFn(tr('widget.hydration.resupplyConfig', 'Carry limits & resupply settings')) + '</button>';
  return '<div class="htfp-resupply" role="region" aria-label="' + escFn(tr('widget.hydration.resupplyAria', 'Resupply plan')) + '">' +
    '<div class="htfp-section-label"><span>\u26A0\uFE0F ' + escFn(tr('widget.hydration.resupplyTitle', 'Resupply plan')) + '</span></div>' +
    '<div class="htfp-resupply-lines">' + lines.map(function (line) {
      var text = escFn(line.text);
      // THE ROW IS THE DOOR when the host asks for it (`legAction`): a leg row
      // opens the on-trail ledger focused on that leg, with the figures the row
      // itself states (user request 2026-12-06, build step 1). The panel does
      // not ask, so its rows stay plain sentences — a press with no handler on
      // its host would be a dead control.
      if (optsIn.legAction !== true || !line.leg) {
        return '<div class="htfp-resupply-line">' + text + '</div>';
      }
      var l = line.leg;
      var aria = tr('widget.hydration.resupplyLegOpenAria', 'Open the on-trail water ledger for leg {n}: {detail}')
        .replace('{n}', String(l.leg)).replace('{detail}', line.text);
      return '<button type="button" class="htfp-resupply-line htfp-resupply-leg"'
        + ' data-htfp-resupply-leg="' + escFn(String(l.leg)) + '"'
        + ' data-resupply-leg="' + escFn(String(l.leg)) + '"'
        + ' data-resupply-days="' + escFn(String(l.days)) + '"'
        + ' data-resupply-water="' + escFn(String(Number(l.waterShortfallL) || 0)) + '"'
        + ' data-resupply-food="' + escFn(String(Number(l.foodShortfallKg) || 0)) + '"'
        + ' data-resupply-stop="' + escFn(String(l.nextStopLabel || '')) + '"'
        + ' aria-label="' + escFn(aria) + '"'
        // The tooltip is the SAME sentence, escaped for the attribute context —
        // `text` is already escaped for the body, and entity-encoded markup in a
        // text attribute would render literally (audit:attr-escaping).
        + ' title="' + escFn(line.text) + '">' + text + '</button>';
    }).join('') + '</div>' +
    '<div class="htfp-resupply-note">' + escFn(note) + '</div>' +
    configCta +
  '</div>';
}

/**
 * The CARRY LIMITS as progress bars: how close the heaviest leg comes to the cap
 * the resupply plan measures against.
 *
 * The two caps used to be a sentence ("carry limit 3L · 1.5kg") printed beside
 * every plan — including plans that fit, where it said nothing about the user's
 * situation and read as a warning that never fired (user request: "only show
 * this when we go over the limit. use the progress bars to indicate the limits
 * as well"). A limit is a proportion of a load, so it is drawn as one: the bars
 * are always there, and only an actual overflow earns the warning beside them.
 *
 * The measurement is the HEAVIEST leg, because the cap is a per-leg limit: a
 * seven-day trip whose days are light is not "over the limit" merely because the
 * trip total is large. `resupply.legs` is the engine's own split (never re-derived
 * here); older payloads without it fall back to the overflowing legs, which are
 * the only legs whose need they state.
 *
 * @param {?Object} result — `calculateScenario` output (reads `result.resupply`)
 * @param {function(string, string=): string} t
 * @param {function(*): string} esc
 * @returns {string} markup, or '' when the scenario states no cap
 */
/**
 * The heaviest leg's need on each axis, beside the cap it is measured against.
 *
 * ONE scan, read by both the bars and the overflow verdict below, so a bar can
 * never be painted "over" while the warning beside it stays silent (or the
 * reverse). Returns null when the scenario states no cap at all — "we cannot
 * measure this" is not "it fits".
 *
 * @param {?Object} result — `calculateScenario` output (reads `result.resupply`)
 * @returns {?{capWater:number, capFood:number, maxWater:number, maxFood:number}}
 */
function _carryLimitMaxes(result) {
  var rs = result && result.resupply;
  if (!rs) return null;
  var capWater = Number(rs.waterCarryCapacityL);
  var capFood = Number(rs.foodCarryCapacityKg);
  if (!(capWater > 0) && !(capFood > 0)) return null;
  var legs = Array.isArray(rs.legs)
    ? rs.legs
    : (Array.isArray(rs.legsNeedingResupply) ? rs.legsNeedingResupply : []);
  if (!legs.length) return null;
  var maxWater = 0, maxFood = 0;
  for (var i = 0; i < legs.length; i++) {
    var w = Number(legs[i] && legs[i].waterNeededL);
    var f = Number(legs[i] && legs[i].foodNeededKg);
    // A payload from before `legs` existed only carries the OVERFLOWING legs,
    // whose need is the cap plus what they fall short by. That is exactly what
    // the bar would have measured, so the fallback is the same number, not a
    // guess.
    if (!isFinite(w)) w = capWater > 0 ? capWater + (Number(legs[i] && legs[i].waterShortfallL) || 0) : 0;
    if (!isFinite(f)) f = capFood > 0 ? capFood + (Number(legs[i] && legs[i].foodShortfallKg) || 0) : 0;
    if (isFinite(w) && w > maxWater) maxWater = w;
    if (isFinite(f) && f > maxFood) maxFood = f;
  }
  return { capWater: capWater, capFood: capFood, maxWater: maxWater, maxFood: maxFood };
}

/**
 * Is any leg actually OVER its carry cap?
 *
 * The caller that prints "over the carry limit" must ask this, not "is there a
 * resupply plan" — a long trip needs a restock between legs while every leg
 * fits the bag, and that plan is not an overflow (user report: "we always show
 * the reply even when I am not adding over the limit water").
 *
 * @param {?Object} result — `calculateScenario` output
 * @returns {{water:boolean, food:boolean, any:boolean}}
 */
function carryLimitOverflow(result) {
  var maxes = _carryLimitMaxes(result);
  var out = { water: false, food: false, any: false };
  if (!maxes) return out;
  out.water = maxes.capWater > 0 && maxes.maxWater > maxes.capWater;
  out.food = maxes.capFood > 0 && maxes.maxFood > maxes.capFood;
  out.any = out.water || out.food;
  return out;
}

function carryLimitsHtml(result, t, esc) {
  var tr = typeof t === 'function' ? t : function (key, fallback) { return fallback; };
  var escFn = typeof esc === 'function' ? esc : function (v) { return String(v == null ? '' : v); };
  var rs = result && result.resupply;
  if (!rs) return '';
  var maxes = _carryLimitMaxes(result);
  if (!maxes) return '';
  var capWater = maxes.capWater;
  var capFood = maxes.capFood;
  var maxWater = maxes.maxWater;
  var maxFood = maxes.maxFood;
  var over = carryLimitOverflow(result);
  function bar(kind, icon, name, used, cap, unit, decimals) {
    var pct = cap > 0 ? Math.round((used / cap) * 100) : 0;
    var fill = Math.max(0, Math.min(100, pct));
    // Over the cap is a WARNING; approaching it is a caution. The fill colour
    // carries it, and the aria label states it in words so colour is never the
    // only signal. The verdict is the shared predicate's, so the bar and the
    // "over the carry limit" row above it cannot disagree.
    var tone = over[kind] ? ' is-over' : (pct >= 85 ? ' is-near' : '');
    var usedTxt = used > 0 ? used.toFixed(decimals) : '0';
    var capTxt = String(cap);
    var ariaKey = kind === 'water'
      ? 'widget.hydration.carryWaterAria'
      : 'widget.hydration.carryFoodAria';
    var ariaFallback = kind === 'water'
      ? '{used} of {cap} L of the water carry limit ({pct}%)'
      : '{used} of {cap} kg of the food carry limit ({pct}%)';
    var aria = tr(ariaKey, ariaFallback)
      .replace('{used}', usedTxt)
      .replace('{cap}', capTxt)
      .replace('{pct}', String(pct));
    return '<div class="htfp-limit' + tone + '" data-htfp-limit="' + kind + '">'
      + '<span class="htfp-limit-name"><span class="htfp-limit-ico" aria-hidden="true">' + icon + '</span>' + escFn(name) + '</span>'
      + '<span class="htfp-limit-val">' + escFn(usedTxt + ' / ' + capTxt + ' ' + unit) + '</span>'
      + '<div class="htfp-limit-track" role="img" aria-label="' + escFn(aria) + '">'
        + '<span class="htfp-limit-fill" style="--htfp-limit-pct:' + fill + '%"></span>'
      + '</div>'
    + '</div>';
  }
  var rows = [];
  if (capFood > 0) rows.push(bar('food', '\u{1F374}', tr('widget.hydration.carryFood', 'Food carry'), maxFood, capFood, 'kg', 2));
  if (capWater > 0) rows.push(bar('water', '\u{1F4A7}', tr('widget.hydration.carryWater', 'Water carry'), maxWater, capWater, 'L', 1));
  if (!rows.length) return '';
  return '<div class="htfp-limits" role="group" aria-label="' + escFn(tr('widget.hydration.carryLimitsAria', 'Carry limits \u00b7 heaviest leg')) + '">'
    + rows.join('')
  + '</div>';
}

/**
 * The Adventure Crew editor: the real people and pets the estimate can include,
 * each with a checkbox and a weight.
 *
 * `selection` is the shared scenario's `crew` patch — `{ [id]: { selected,
 * weight } }` — so the editor states what the builder will plan with, and a
 * member the user has never touched falls back to the crew store's own weight.
 * The EMPTY state is part of the block: "Adventure Crew is enabled" is a fact
 * the caller gates on, and this renderer is only called when it is true.
 *
 * @param {Array<Object>} members — `readCrewMembers()` entries
 * @param {Object=} selection — the stored crew patch
 * @param {function(string, string=): string} t
 * @param {function(*): string} esc
 * @returns {string} markup
 */
function adventureCrewHtml(members, selection, t, esc) {
  var tr = typeof t === 'function' ? t : function (key, fallback) { return fallback; };
  var escFn = typeof esc === 'function' ? esc : function (v) { return String(v == null ? '' : v); };
  var list = Array.isArray(members) ? members : [];
  var sel = (selection && typeof selection === 'object') ? selection : {};
  if (!list.length) {
    return '<div class="htfp-crew"><div class="htfp-section-label"><span>\u{1F465} ' + escFn(tr('widget.hydration.adventureCrew', 'Adventure Crew')) + '</span></div>' +
      '<div class="htfp-empty">' + escFn(tr('widget.hydration.noCrew', 'Adventure Crew is enabled, but no additional active people or pets are configured. Add them in the Crew panel to include their weights.')) + '</div></div>';
  }
  var rows = list.map(function (member) {
    var rec = sel[member.id] && typeof sel[member.id] === 'object' ? sel[member.id] : {};
    var on = !!rec.selected;
    var weight = _num(rec.weight != null ? rec.weight : member.weight, CREW_WEIGHT_MIN, CREW_WEIGHT_MAX, 68);
    var isPet = member.type === 'pet';
    return '<label class="htfp-member' + (on ? '' : ' is-off') + '">' +
      '<input type="checkbox" data-crew-id="' + escFn(member.id) + '"' + (on ? ' checked' : '') + ' aria-label="' + escFn(tr('widget.hydration.includeMember', 'Include')) + ' ' + escFn(member.name) + '">' +
      '<span class="htfp-member-avatar" aria-hidden="true">' + escFn(member.icon || '') + '</span>' +
      '<span class="htfp-member-name">' + escFn(member.name) + '<span class="htfp-member-type">' + escFn(tr(isPet ? 'widget.hydration.pet' : 'widget.hydration.person', isPet ? 'Pet' : 'Person')) + '</span></span>' +
      '<input class="htfp-member-weight" type="number" min="' + CREW_WEIGHT_MIN + '" max="' + CREW_WEIGHT_MAX + '" step="' + CREW_WEIGHT_STEP + '" value="' + weight + '" data-crew-weight="' + escFn(member.id) + '" aria-label="' + escFn(member.name) + ' ' + escFn(tr('widget.hydration.weightKg', 'weight in kilograms')) + '">' +
      '<span class="htfp-member-unit">kg</span>' +
    '</label>';
  }).join('');
  return '<div class="htfp-crew"><div class="htfp-section-label"><span>\u{1F465} ' + escFn(tr('widget.hydration.adventureCrew', 'Adventure Crew')) + '</span><strong>' + escFn(tr('widget.hydration.includeCrew', 'Include in estimate')) + '</strong></div>' +
    '<div class="htfp-members">' + rows + '</div>' +
    '<div class="htfp-crew-note">\u{1F4A1} ' + escFn(tr('widget.hydration.crewNote', 'People use human rates; pets use a separate companion rate. The solo path stays unchanged.')) + '</div></div>';
}

/**
 * The stored crew patch for a set of resolved participants.
 *
 * The panel renders members from the crew store and needs a selection to draw;
 * the widget used to carry a `selected` flag on the scenario's participants.
 * This is the ONE conversion, so a surface cannot invent a default (all-off vs
 * all-on) that the builder then disagrees with.
 *
 * @param {Array<Object>=} participants — scenario participants (`{id, selected, weight}`)
 * @returns {Object} `{ [id]: { selected, weight } }` (only the weight when stated)
 */
function crewSelectionFrom(participants) {
  var out = {};
  var list = Array.isArray(participants) ? participants : [];
  for (var i = 0; i < list.length; i++) {
    var m = list[i];
    if (!m || !m.id) continue;
    var rec = { selected: !!m.selected };
    if (m.weight != null && isFinite(Number(m.weight))) rec.weight = Number(m.weight);
    out[m.id] = rec;
  }
  return out;
}

export {
  CREW_WEIGHT_MIN,
  CREW_WEIGHT_MAX,
  CREW_WEIGHT_STEP,
  resupplyPlanHtml,
  carryLimitsHtml,
  carryLimitOverflow,
  adventureCrewHtml,
  crewSelectionFrom,
};
