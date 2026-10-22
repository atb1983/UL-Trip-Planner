/**
 * HydrationScenarioBlocks.mjs — the two blocks that describe a scenario's
 * PRACTICAL consequences, rendered once for every surface that shows them.
 * ============================================================================
 *
 * Both blocks used to live inside `HydrationTrackerFullWidget.mjs`, which meant
 * only one surface could ever show them. The plan requires the Hydration &
 * Nutrition panel to show the same two blocks — and "the same" has to mean the
 * same RENDERER over the same data, not a second copy that drifts the first time
 * a rate or a sentence changes.
 *
 * TWO CONSUMERS, counted after Part E:
 *   · the resupply plan — the full widget's Active Trip body AND the panel;
 *   · the Adventure Crew editor — the panel only (the widget's dashboard crew
 *     editor was deleted with the second scenario surface).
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
 * controls that own it.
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
  // Nothing to gather is still "no block": the section exists to state a
  // shortfall, and the cap alone is already on the sliders that own it.
  if (waterShort <= 0 && foodShort <= 0) return '';
  // The LIMIT first (user request): a plan that says "gather 2 L" while
  // silently shrinking the load is only honest if it states the cap the leg
  // exceeded — the controls in the hosting card own that number, so the block
  // reports what they are set to rather than describing a limit of its own.
  var lines = [tr('widget.hydration.resupplyLimit', 'carry limit {water}L \u00b7 {food}kg')
    .replace('{water}', String(rs.waterCarryCapacityL))
    .replace('{food}', String(rs.foodCarryCapacityKg))];
  if (waterShort > 0) lines.push(tr('widget.hydration.resupplyWaterPlan', 'You\u2019ll need to gather {n} L of water between resupply stops').replace('{n}', waterShort.toFixed(1)));
  if (foodShort > 0) lines.push(tr('widget.hydration.resupplyFoodPlan', 'You\u2019ll need to gather {n} kg of food between resupply stops').replace('{n}', foodShort.toFixed(2)));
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
    lines.push(tr('widget.hydration.resupplyLegLine', 'Leg {n} ({days}d) \u2014 gather {items} before {stop}')
      .replace('{n}', String(leg.leg))
      .replace('{days}', String(leg.days))
      .replace('{items}', items.join(' \u00b7 '))
      .replace('{stop}', leg.nextStopLabel));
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
  return '<div class="htfp-resupply" role="region" aria-label="' + escFn(tr('widget.hydration.resupplyAria', 'Resupply plan')) + '">' +
    '<div class="htfp-section-label"><span>\u26A0\uFE0F ' + escFn(tr('widget.hydration.resupplyTitle', 'Resupply plan')) + '</span></div>' +
    '<div class="htfp-resupply-lines">' + lines.map(function (l) { return '<div class="htfp-resupply-line">' + escFn(l) + '</div>'; }).join('') + '</div>' +
    '<div class="htfp-resupply-note">' + escFn(note) + '</div>' +
  '</div>';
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
  adventureCrewHtml,
  crewSelectionFrom,
};
