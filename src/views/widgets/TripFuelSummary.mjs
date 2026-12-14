/**
 * TripFuelSummary.mjs — the trip's fuelling summary block.
 * ===========================================================
 * Four tiles: meals, electrolytes, water to carry, resupply. It states what the
 * TRIP carries, read from the plan the trip holds (`tripPlanResult` through
 * `HydrationScenarioCalculator`), and on the trail it states what is LEFT
 * against that plan from the intake log.
 *
 * OWNER NOTE (user instruction 2026-12-12: "move here: class=widget
 * hydration-tracker-widget"). The block used to be built inside the Nearby
 * Trails widget, so the figures about water, food and tabs lived in the card
 * about places. It is moved whole — markup, figures, wording and CSS — and this
 * module is its one home; the hydration tracker card hosts it. Nearby Trails
 * keeps its POIs and its next-intake cards, and no longer draws this block.
 *
 * Every figure is READ, never re-derived here: `HydrationScenarioCalculator`
 * states the plan, `JournalService.readIntake` states what was logged. A figure
 * the plan cannot state is an honest dash, never a plausible zero.
 */

'use strict';

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Localize via the shared globalT seam, else the fallback (mirrors the sibling
// widgets' pattern).
function _t(key, fallback) {
  try {
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
      var v = window.globalT(key);
      if (v && v !== key) return v;
    }
  } catch (_) { /* pre-boot / tests — keep fallback */ }
  return fallback || key;
}

// ── Trip clock ───────────────────────────────────────────────────────────────
function _tripElapsedHours() {
  try {
    var raw = (typeof window !== 'undefined' && window.mission_deployed_at) ||
      (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('mission_deployed_at'));
    if (!raw) return null;
    // DAY-FIRST for the legacy "DD/MM/YYYY HH:MM" stamp: `new Date('05/11/2026')`
    // reads it MONTH-first, so a trip started on 5 November looked 178 days old.
    var t = null;
    try {
      if (typeof window !== 'undefined' && typeof window.atParseDeployStamp === 'function') {
        t = window.atParseDeployStamp(raw);
      }
    } catch (_) { t = null; }
    if (t == null) {
      var s = String(raw).trim();
      var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
      if (m) {
        t = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]),
          Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)).getTime();
      } else {
        t = new Date(isNaN(Number(s)) ? s : Number(s)).getTime();
      }
    }
    if (!isFinite(t)) return null;
    var h = (Date.now() - t) / 3600000;
    return h >= 0 ? h : null;
  } catch (_) { return null; }
}

function _tripStarted() {
  return _tripElapsedHours() != null;
}

function _tripPreStart() {
  try {
    if (typeof window !== 'undefined' && typeof window.atDeriveTripState === 'function') {
      var st = String(window.atDeriveTripState() || '');
      if (st === 'complete' || st === 'completed') return false;
      // 'pre-deploy' IS the canonical before-departing state (ActiveTripView's
      // own state machine), so it answers directly.
      if (st === 'pre-deploy' || st === 'predeploy') return true;
      if (st === 'active') return !_tripStarted();
    }
  } catch (_) {}
  return !_tripStarted();
}

// ── The plan's own figures ───────────────────────────────────────────────────
function _preStartIntakeSummary() {
  var out = {
    hasPlan: false, waterStops: 0, foodStops: 0, waterL: 0, meals: 0,
    // Intake BREAKS the timeline plans (its own advice rows), per kind.
    waterBreaks: 0, foodBreaks: 0,
    // Electrolyte DOSES the timeline plans.
    electrolyteBreaks: 0,
    electrolytes: 0, foodKg: 0,
    // The food tile states KCAL: what the day costs to walk is the number a
    // walker plans against; kilos are the packing consequence.
    foodKcal: 0,
    resupplyNeeded: false, resupplyText: ''
  };
  try {
    var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    if (hsc) {
      var res = null;
      if (typeof hsc.tripPlanResult === 'function') res = hsc.tripPlanResult() || {};
      else if (typeof hsc.calculate === 'function' && typeof hsc.readTripDraftScenario === 'function') res = hsc.calculate(hsc.readTripDraftScenario()) || {};
      if (res) {
        out.hasPlan = true;
        out.waterL = Math.round((Number(res.totalWater) || 0) * 10) / 10;
        try {
          var _padj = (typeof hsc.readPlanAdjust === 'function') ? hsc.readPlanAdjust() : null;
          if (_padj && _padj.water != null && isFinite(Number(_padj.water)) && Number(_padj.water) > 0) {
            out.waterL = Math.round(Number(_padj.water) * 10) / 10;
          }
        } catch (_) {}
        var el = Number(res.electrolytes);
        if (isFinite(el) && el > 0) out.electrolytes = Math.round(el);
        var fkg = Number(res.foodKg);
        if (isFinite(fkg) && fkg > 0) out.foodKg = Math.round(fkg * 100) / 100;
        var fcal = Number(res.totalCalories);
        if (isFinite(fcal) && fcal > 0) out.foodKcal = Math.round(fcal);
        var meals = 0;
        if (Array.isArray(res.people)) {
          for (var pi = 0; pi < res.people.length; pi++) {
            var pr = res.people[pi];
            if (pr && Array.isArray(pr.meals)) meals += pr.meals.length;
          }
        }
        out.meals = meals;
        var rs = res.resupply;
        if (rs && rs.totalResupplyPoints > 0 && Array.isArray(rs.legsNeedingResupply)) {
          /* ONE RULE, AND IT DOES NOT NEED A TAGGED STOP. A tile that only
             counted a leg whose `nextStopLabel` was filled in stayed silent
             until the user had already tagged the restock — the exact moment the
             warning is for. The shortfalls are the fact; the stop is only where
             it happens. */
          var legs = rs.legsNeedingResupply;
          var waterShort = 0, foodShort = 0, nextStop = '';
          for (var li = 0; li < legs.length; li++) {
            var leg = legs[li];
            if (!leg) continue;
            waterShort += Number(leg.waterShortfallL) || 0;
            foodShort += Number(leg.foodShortfallKg) || 0;
            if (!nextStop && leg.nextStopLabel) nextStop = String(leg.nextStopLabel);
          }
          /* THE SHORTFALL IS THE WHOLE BAG'S, IN THE ENGINE'S OWN WORDS (user
             question 2026-12-14: the tile said "Resupply · 4.1 L water" while
             the water orb beside it said "3,0 / 11,9 L" — so 8.9 L is what the
             trip must gather). This block used to take `planAdjust.water` — the
             DRINKING litres the planner stepped to — and subtract the carry cap,
             which leaves out the cooking water and the animals' bottles, and it
             overrode the split that follows. `waterStatement` is the ONE answer
             the orb and the planner already read: the whole load, the litres in
             the bag (the planner's stepped carry when it states one), and what
             is left to gather. `waterCarrySplit` stays as the fallback for a
             host without the newer seam. */
          try {
            var _steppedPack = null;
            try {
              var _hnpPanel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
              if (_hnpPanel && typeof _hnpPanel.planWaterCarryL === 'function') {
                var _stepL = Number(_hnpPanel.planWaterCarryL());
                if (isFinite(_stepL) && _stepL > 0) _steppedPack = _stepL;
              }
            } catch (_) { _steppedPack = null; }
            var _stated = null;
            if (typeof hsc.waterStatement === 'function') {
              _stated = hsc.waterStatement(res, _steppedPack != null ? { packL: _steppedPack } : {});
              if (_stated && Number(_stated.totalL) > 0) {
                waterShort = _stated.capped ? Math.max(0, Number(_stated.gatherL) || 0) : 0;
              }
            }
            if (!_stated || !(Number(_stated.totalL) > 0)) {
              if (typeof hsc.waterCarrySplit === 'function') {
                var _wsplit = hsc.waterCarrySplit(res);
                if (_wsplit && Number(_wsplit.needL) > 0) {
                  var _packL = Number(_wsplit.packL) || 0;
                  if (_steppedPack != null) _packL = Math.min(_steppedPack, Number(_wsplit.needL) || 0);
                  waterShort = Math.max(0, Math.round(((Number(_wsplit.needL) || 0) - _packL) * 10) / 10);
                }
              }
            }
            // THE ENGINE'S RE-STOCK IS THE ONE ANSWER (user report 2026-12-14:
            // the resupply block said "gather 1.9 L" while this tile said
            // 0.1 L for one trip). `resupplySummary` is what the block prints
            // and what the pack's plan band prints, so the tile reads it too
            // instead of pricing the bag a third way.
            if (typeof hsc.resupplySummary === 'function') {
              var _rsSum = hsc.resupplySummary(res);
              if (_rsSum && Number(_rsSum.waterToGatherL) > 0 && _steppedPack == null) {
                waterShort = Number(_rsSum.waterToGatherL);
              }
            }
          } catch (_) { /* keep the legs' sum */ }
          if (waterShort > 0 || foodShort > 0) {
            out.resupplyNeeded = true;
            out.resupplyText = nextStop;
            var items = [];
            if (waterShort > 0) items.push(_t('widget.hydration.resupplyWater', '{n} L water').replace('{n}', waterShort.toFixed(1)));
            if (foodShort > 0) items.push(_t('widget.hydration.resupplyFood', '{n} kg food').replace('{n}', foodShort.toFixed(2)));
            out.resupplyShortfall = items.join(' · ');
          }
        }
      }
    }
  } catch (_) {}
  // THE TIMELINE'S OWN BREAKS: the summary must state the same number of stops
  // for drinking and eating that the briefing timeline lists.
  try {
    if (typeof window !== 'undefined' && typeof window.atTimelineIntakeCounts === 'function') {
      var counts = window.atTimelineIntakeCounts() || null;
      if (counts) {
        out.waterBreaks = Number(counts.water) || 0;
        out.foodBreaks = Number(counts.food) || 0;
        out.electrolyteBreaks = Number(counts.electrolyte) || 0;
      }
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && typeof window.atTimelineNextIntake === 'function') {
      var rows = window.atTimelineNextIntake(0, 500) || [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var k = String((r && r.kind) || '');
        if (k === 'water') out.waterStops++;
        else if (k === 'food') out.foodStops++;
      }
    }
  } catch (_) {}
  return out;
}

function _fmtLitres(l) {
  return String(Math.round(Number(l) * 10) / 10) + ' L';
}

/** A tile figure: one decimal at most, and no trailing ".0" on a whole number. */
function _fmtTrace(n) {
  var v = Number(n);
  if (!isFinite(v)) return '0';
  var r = Math.round(v * 10) / 10;
  return (Math.abs(r - Math.round(r)) < 1e-9) ? String(Math.round(r)) : String(r);
}

/**
 * The people's picks' dry weight, from the meal library the planner owns.
 * 0 when that library is not on the page.
 */
function pickedFoodKg() {
  try {
    var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
    var P = (typeof window !== 'undefined') ? window.MealPlanner : null;
    if (!M || !P || typeof M.listLibrary !== 'function' || typeof P.pickedFoodKg !== 'function') return 0;
    var key = null;
    try {
      key = (typeof M.surfaceTripKey === 'function') ? M.surfaceTripKey()
        : (typeof M.mealTripKey === 'function' ? M.mealTripKey() : null);
    } catch (_) { key = null; }
    var chosen = (typeof M.getSelection === 'function') ? (M.getSelection(key) || {}) : {};
    return Math.max(0, Number(P.pickedFoodKg(M.listLibrary() || [], chosen)) || 0);
  } catch (_) { return 0; }
}

/**
 * The mass the bag carries in food — ONE seam for both surfaces
 * (`foodCarrySplit`), so the picks and the animals' share are added in one
 * place, never in two.
 */
function foodKgInPlan() {
  try {
    var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    var res = (hsc && typeof hsc.tripPlanResult === 'function') ? (hsc.tripPlanResult() || {}) : {};
    if (hsc && typeof hsc.foodCarrySplit === 'function') return hsc.foodCarrySplit(res, pickedFoodKg()).packedKg;
    var kg = Number(res.foodKg);
    return (isFinite(kg) && kg > 0) ? kg : 0;
  } catch (_) { return 0; }
}

/** "0.8 L drunk · 1.2 L in plan" — the pair that sits UNDER a remainder
 *  headline, so the total is stated as context instead of as the answer. */
function _againstPlan(taken, plan, unit, keyTaken, wordTaken) {
  var done = Math.max(0, Number(taken) || 0);
  var total = Math.max(0, Number(plan) || 0);
  if (!(total > 0)) return '';
  var u = String(unit || '');
  var withUnit = function (n) { return _fmtTrace(n) + (u ? ' ' + u : ''); };
  return withUnit(done) + ' ' + _t(keyTaken, wordTaken || 'taken')
    + ' \u00b7 ' + withUnit(total) + ' ' + _t('widget.nearbyTrails.fuelInPlan', 'in plan');
}

// The fuelling tiles draw STROKE icons, not emoji: an emoji renders in the
// platform's own colour and width, so the four tiles never lined up.
var _FUEL_ICO = {
  water: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3.5s6 6.4 6 10.3A6 6 0 0 1 6 13.8C6 9.9 12 3.5 12 3.5z"></path></svg>',
  salt: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="8" y="3" width="8" height="18" rx="4" transform="rotate(-35 12 12)"></rect><path d="M9.4 9.4l5.2 5.2"></path></svg>',
  food: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M7 3v6a2 2 0 0 0 4 0V3"></path><path d="M9 11v10"></path><path d="M17 3c-1.4 2-2 4-2 6s.6 3 2 3v9"></path></svg>',
  resupply: '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3z"></path><path d="M4 7.5 12 12l8-4.5"></path><path d="M12 12v9"></path></svg>'
};

// TWO LINES per tile: glyph + figure on the first, the caption on the second.
// `opts.press` makes the tile a BUTTON that opens its own door — the resupply
// tile states a shortfall and opens the resupply plan dialog.
function _fuelTile(cls, value, label, prog, opts) {
  var glyph = _FUEL_ICO[cls] || '';
  var progTxt = String(prog || '');
  var press = (opts && opts.press) === true;
  var tag = press ? 'button' : 'div';
  var attrs = ' class="wr-fuel-tile wr-fuel-tile--' + cls + (press ? ' wr-fuel-tile--press"' : '"');
  if (press) {
    // The accessible name is stated ONCE, then escaped as one value.
    var ariaTxt = String((opts && opts.aria) || '');
    if (!ariaTxt) ariaTxt = String(value) + ' \u00b7 ' + String(label);
    attrs = ' type="button" class="wr-fuel-tile wr-fuel-tile--' + cls + ' wr-fuel-tile--press"'
      + ' data-wr-resupply-dialog="1" aria-label="' + _esc(ariaTxt) + '"';
  }
  var badge = (opts && opts.badge && opts.badge.text) ? opts.badge : null;
  return '<' + tag + attrs + '>'
    + (badge
      ? '<span class="wr-fuel-badge wr-fuel-badge--' + (badge.dir === 'out' ? 'out' : 'in') + '"'
        + ' aria-label="' + _esc(String(badge.aria || badge.text)) + '">'
        + _esc(String(badge.text)) + '</span>'
      : '')
    + '<span class="wr-fuel-top">'
    + '<span class="wr-fuel-ico" aria-hidden="true">' + glyph + '</span>'
    + '<span class="wr-fuel-val">' + _esc(value) + '</span>'
    + '</span>'
    + '<span class="wr-fuel-lbl">' + _esc(label) + '</span>'
    + (progTxt ? '<span class="wr-fuel-prog">' + _esc(progTxt) + '</span>' : '')
    + '</' + tag + '>';
}

/**
 * What the day's log has actually taken, in the units the summary tiles state.
 *
 * Three seams, one each, so this never invents a figure: the intake log totals
 * the water and the food mass (`JournalService`), and a counted row's `units`
 * are the tabs the on-trail dialog logged. Null when the log cannot be read:
 * "we could not look" is not "nothing eaten".
 */
function _trailIntakeLogged() {
  try {
    var J = (typeof window !== 'undefined') ? window.JournalService : null;
    if (!J || typeof J.readIntake !== 'function') return null;
    var entries = J.readIntake() || [];
    var out = { waterL: 0, waterAddedL: 0, foodG: 0, tabs: 0 };
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i] || {};
      if (e.kind === 'water') {
        var ml = Number(e.amountMl);
        if (isFinite(ml) && ml > 0) {
          // A REFILL IS NOT A DRINK: a fountain is `Water refill`, and summing
          // both made found water read as drunk water.
          if (/^water refill$/i.test(String(e.label || '').trim())) out.waterAddedL += ml / 1000;
          else out.waterL += ml / 1000;
        }
      }
      var units = Number(e.units);
      if (isFinite(units) && units > 0 && /electrolyt/i.test(String(e.label || ''))) {
        out.tabs += units;
      }
    }
    if (typeof J.readIntakeFoodGrams === 'function') {
      out.foodG = Math.max(0, Number(J.readIntakeFoodGrams()) || 0);
    }
    return out;
  } catch (_) { return null; }
}

/**
 * THE TRIP'S FUELLING SUMMARY. Four tiles: how much water to carry and how many
 * times to drink, how many times to take a tab, meal breaks and the plan's kcal,
 * and whether any leg needs a resupply.
 *
 * `opts.waterStops` / `opts.foodStops` are the places ON THE ROUTE, which only
 * the caller knows (they come from the route's own tagged and saved points).
 * The plan's figures always win; the places are the fallback for a trip whose
 * timeline is not built yet.
 */
export function renderTripFuelSummary(opts) {
  var options = opts || {};
  var s = _preStartIntakeSummary();
  var waterStops = Math.max(0, Number(options.waterStops) || 0);
  var foodStops = Math.max(s.foodStops || 0, Number(options.foodStops) || 0);
  if (!waterStops) waterStops = Math.max(0, Number(s.waterStops) || 0);
  var dash = '\u2014';
  var title = _t('widget.nearbyTrails.tripSummary', 'Trip summary');
  if (!s.hasPlan && !waterStops && !foodStops) {
    return '<div class="wr-fuel" role="group" aria-label="' + _esc(title) + '">'
      + '<div class="wr-fuel-head"><span class="wr-fuel-title">' + _esc(title) + '</span></div>'
      + '<div class="wr-empty-cat" role="status">' + _esc(_t('widget.nearbyTrails.fuelNoPlan', 'No water or food plan yet')) + '</div></div>';
  }
  // WHICH SUMMARY THIS IS: on a started trip the block must not read "Before you
  // leave". It asks the same pre-departure seam the card's next-intake CTAs use.
  var preStart = _tripPreStart();
  // WHAT THE BAG HOLDS vs WHAT THE STOPS SUPPLY (user report 2026-12-12: the
  // tile said "4.2 L · Water to carry" while the hydration card beneath it said
  // "3,0 / 4,2 L" and its resupply pill "1.2 L to restock"). The plan's total is
  // what the TRIP needs; the bag can only hold the carry cap. The tile states
  // the cap and names the rest as gathered on the way — the same split the
  // planner card and the water orb already state.
  // THE ENGINE'S OWN SPLIT, NOT A SECOND SUBTRACTION (user report 2026-12-12:
  // this tile said "3 L · 1.3 L to gather" while the planner said "3 L · 3.1 L
  // to gather" for the same trip — "we should have 1 source of truth for this",
  // and the figure here was the DRINKING need, so the water the meals need for
  // cooking (and the animals' bottles) was missing). `waterCarrySplit` states
  // the whole load and what the carry cap allows; both surfaces read it.
  var needL = Math.max(0, Number(s.waterL) || 0);
  var packL = needL;
  var gatherL = 0;
  try {
    var _hscSplit = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    var _plan = (_hscSplit && typeof _hscSplit.tripPlanResult === 'function')
      ? (_hscSplit.tripPlanResult() || {}) : {};
    if (_hscSplit && typeof _hscSplit.waterCarrySplit === 'function') {
      var _split = _hscSplit.waterCarrySplit(_plan);
      if (_split && Number(_split.needL) > 0) {
        needL = Number(_split.needL);
        packL = Number(_split.packL);
        gatherL = _split.capped ? Number(_split.gatherL) : 0;
      }
    }
    // THE TILE STATES THE PLAN THE PLANNER STEPPED (user report 2026-12-13: this
    // tile said "1.1 L · Water left" while the on-trail dialog beside it said
    // "5.2 / 5.2 L" for one trip). `waterCarrySplit(_plan)` prices the plan the
    // DRAFT holds; the litres the person stepped to live in the plan adjust, and
    // the planner's own seam reads them. It is the same owner, not a second
    // model — the tile asks it, so both surfaces state one bottle.
    var _hnpPanel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
    if (_hnpPanel && typeof _hnpPanel.planWaterCarryL === 'function') {
      var _steppedPack = Number(_hnpPanel.planWaterCarryL());
      if (isFinite(_steppedPack) && _steppedPack > 0) {
        // THE STEPPED FIGURE IS THE BAG, NOT THE PLAN (user report 2026-12-14:
        // the tile read "0 L drunk · 3 L in plan" on a trip whose plan needs
        // 4.9 L). Raising `needL` to the carry made the bag quote itself as the
        // plan. It only stands in for a plan that states no total at all.
        packL = _steppedPack;
        if (!(needL > 0)) needL = _steppedPack;
        gatherL = Math.max(0, Math.round((needL - packL) * 10) / 10);
      }
    }
  } catch (_) { /* no plan: state what the rows state */ }
  // CONSUMED AND LEFT, on trail only. AND THE LEFT FIGURE LEADS. The remainder
  // is the headline in the tile's own unit, the caption says "left" in words,
  // and the small line states what has been taken against the plan — the total
  // moves down there, because on the trail it is the context, not the answer.
  var logged = preStart ? null : _trailIntakeLogged();
  var waterLeft = null;
  var foodLeft = null;
  var saltLeft = null;
  var waterProg = '';
  var foodProg = '';
  var saltProg = '';
  if (logged) {
    // The remainder is measured against what the BAG holds, not the trip's whole
    // need: the rest is picked up on the way and was never in the pack.
    if (packL > 0) {
      waterLeft = Math.max(0, packL - (Number(logged.waterL) || 0));
      // …BUT THE LINE UNDER IT SAYS "in plan", so it states the PLAN (user
      // report 2026-12-14: "3L in plan is incorrect, here it would be 4.9").
      // Drunk against what the trip needs — cook water and the animals' bottles
      // included — is the pair the food and tab tiles already state.
      waterProg = _againstPlan(logged.waterL, needL > 0 ? needL : packL, 'L',
        'widget.nearbyTrails.fuelDrunk', 'drunk');
    }
    if (s.foodKg > 0) {
      foodLeft = Math.max(0, s.foodKg * 1000 - (Number(logged.foodG) || 0));
      foodProg = _againstPlan(logged.foodG, s.foodKg * 1000, 'g', 'widget.nearbyTrails.fuelEaten', 'eaten');
    }
    if (s.electrolytes > 0) {
      saltLeft = Math.max(0, s.electrolytes - (Number(logged.tabs) || 0));
      saltProg = _againstPlan(logged.tabs, s.electrolytes, '', 'widget.nearbyTrails.fuelTaken', 'taken');
    }
  }
  // THE DAY'S MOVEMENT IN THE CORNER: found water is positive (green), a sip out
  // of the pack is negative (red), and a day that neither found nor drank
  // anything gets no badge. The figure is NET: a day can do both.
  var waterBadge = null;
  if (logged) {
    var addedL = Math.max(0, Number(logged.waterAddedL) || 0);
    var drunkL = Math.max(0, Number(logged.waterL) || 0);
    var netL = addedL - drunkL;
    if (Math.abs(netL) >= 0.01) {
      var netAbs = _fmtTrace(Math.abs(netL));
      var netSign = netL > 0 ? '+' : '\u2212';
      waterBadge = {
        text: netSign + netAbs + ' L',
        dir: netL > 0 ? 'in' : 'out',
        aria: _t('widget.nearbyTrails.fuelWaterNet', 'Water in the pack {sign}{n} L since the trip began')
          .replace('{sign}', netSign).replace('{n}', netAbs)
      };
    }
  }
  var waterVal = (waterLeft != null)
    ? (_fmtTrace(waterLeft) + ' L')
    : (packL > 0 ? _fmtLitres(packL) : dash);
  // Water: the drinks the timeline plans, else the sources on the route (a trip
  // with no timeline yet still knows where the water is).
  var waterLabel = _t(waterLeft != null ? 'widget.nearbyTrails.fuelWaterLeft' : 'widget.nearbyTrails.fuelWater',
    waterLeft != null ? 'Water left' : 'Water to carry')
    + (s.waterBreaks > 0
      ? ' \u00b7 ' + _t('widget.nearbyTrails.waterBreaksCount', '{n} drink breaks').replace('{n}', String(s.waterBreaks))
      : (waterStops > 0
        ? ' \u00b7 ' + _t('widget.nearbyTrails.waterStopsCount', '{n} water stops').replace('{n}', String(waterStops))
        : ''));
  // …and the litres the stops supply go UNDER the figure, where the on-trail
  // pair sits: the tile then reads exactly like the planner's own sentence
  // ("3 L water · 3.8 L to gather on the way").
  if (!waterProg && gatherL > 0) {
    waterProg = _t('panel.hydrationNutrition.carrySumGather', '{n} L to gather on the way')
      .replace('{n}', _fmtTrace(gatherL));
  }
  var saltVal = (saltLeft != null)
    ? _fmtTrace(saltLeft)
    : (s.electrolytes > 0
      ? _t('widget.nearbyTrails.electrolyteTabs', '{n} tabs').replace('{n}', String(s.electrolytes))
      : dash);
  // Food: the MEAL BREAKS the timeline plans (the same rows the briefing lists),
  // then the plan's per-person meals, then the food places on the route.
  var foodBreaks = s.foodBreaks > 0;
  var foodCount = foodBreaks ? s.foodBreaks : (s.meals > 0 ? s.meals : foodStops);
  if (s.foodKcal > 0 && foodProg && foodProg.indexOf('kcal') === -1) foodProg += ' \u00b7 ' + String(s.foodKcal) + ' kcal';
  if (!foodProg && s.foodKcal > 0) foodProg = String(s.foodKcal) + ' kcal' + (s.foodKg > 0 ? ' \u00b7 ' + String(Math.round(foodKgInPlan() * 1000)) + ' g in plan' : '');
  // ONE MASS ON BOTH SURFACES (user report 2026-12-12: the planner's line said
  // "1.06 kg food" while this tile said "1130 g in plan"). `foodToCarryKg` IS
  // the picked meals' dry weight — the figure the carry cap applies to — so the
  // tile states that mass when the engine was told it.
  // ONLY BEFORE THE TRIP: on the trail the line states what was EATEN against
  // the plan, and rewriting it kcal-first replaced that with a figure the meal
  // library may not be able to state at all (0 g).
  if (!logged && foodProg && s.foodKcal > 0 && foodProg.indexOf(' g in plan') !== -1) {
    foodProg = String(s.foodKcal) + ' kcal \u00b7 ' + String(Math.round(foodKgInPlan() * 1000)) + ' g in plan';
  }
  // ON THE TRAIL THE REMAINDER IS THE FIGURE (user request 2026-12-08: "make
  // easier to read what it is left"), and the caption carries what was eaten.
  var mealVal = (foodLeft != null)
    ? (_fmtTrace(Math.round(foodLeft)) + ' g')
    : (foodCount > 0 ? String(foodCount) : dash);
  // A GRAM REMAINDER IS "Food left", not "Meals left": the caption counts the
  // meal breaks, and a tile whose figure is grams cannot be labelled with them.
  var mealLabel = _t(foodLeft != null ? 'widget.nearbyTrails.fuelFoodLeft' : 'widget.nearbyTrails.fuelMeals',
    foodLeft != null ? 'Food left' : 'Meals');
  /* BEFORE THE TRIP THE HERO ALREADY STATES THE LITRES, THE KCAL AND THE MASS.
     The water orb says "3,0 / 4,3 L" and the fuel stat "4.725 kcal ≈ 1.18 kg";
     these tiles said the same litres, kcal and grams a second time (user report
     2026-12-12: "we are showing duplicated info"). Before the trip each tile
     states the SCHEDULE the hero cannot: how many meal breaks, how many drink
     breaks. On the trail it keeps its remainder, which the hero does not state. */
  if (!logged) {
    // The count, or an honest dash: the litres are the hero's statement, so this
    // tile never repeats them.
    mealVal = (foodCount > 0 ? String(foodCount) : dash);
    mealLabel = _t('widget.nearbyTrails.fuelMeals', 'Meal breaks');
    foodProg = '';
    waterVal = ((s.waterBreaks > 0 || waterStops > 0)
      ? String(s.waterBreaks > 0 ? s.waterBreaks : waterStops) : dash);
    waterLabel = _t('widget.nearbyTrails.fuelWaterBreaks', 'Drink breaks');
    waterProg = '';
  }
  var resupplyVal = s.resupplyNeeded
    ? (s.resupplyText || _t('widget.nearbyTrails.resupplyNeeded', 'Resupply needed'))
    : (s.hasPlan ? _t('widget.nearbyTrails.fuelNone', 'Not needed') : dash);
  var resupplyLabel = _t('widget.nearbyTrails.fuelResupply', 'Resupply')
    + (s.resupplyShortfall ? ' \u00b7 ' + s.resupplyShortfall : '');
  var fuelSub = preStart
    ? _t('widget.nearbyTrails.fuelBeforeLeave', 'Before you leave')
    : _t('widget.nearbyTrails.fuelOnTrail', 'On the trail');
  return '<div class="wr-fuel" role="group" aria-label="' + _esc(title) + '">'
    + '<div class="wr-fuel-head"><span class="wr-fuel-title">' + _esc(title) + '</span>'
    + '<span class="wr-fuel-sub">' + _esc(fuelSub) + '</span></div>'
    + '<div class="wr-fuel-grid">'
    // FOOD FIRST, WATER LAST (user request 2026-11-26: "swap the meal cell for
    // the water cell and viceversa") — food, electrolytes, water, resupply.
    + _fuelTile('food', mealVal, mealLabel, foodProg)
    + _fuelTile('salt', saltVal, _t(saltLeft != null ? 'widget.nearbyTrails.fuelSaltLeft'
      : 'widget.nearbyTrails.fuelElectrolytes', saltLeft != null ? 'Electrolytes left' : 'Electrolytes')
      + (s.electrolyteBreaks > 0
        ? ' \u00b7 ' + _t('widget.nearbyTrails.electrolyteBreaks', '{n} doses').replace('{n}', String(s.electrolyteBreaks))
        : ''), saltProg)
    + _fuelTile('water', waterVal, waterLabel, waterProg, waterBadge ? { badge: waterBadge } : null)
    // The resupply tile is the PRESS when it states a shortfall: it opens the
    // resupply plan dialog. With no shortfall it states "Not needed" and stays a
    // plain tile — there is nothing behind it to explain.
    + _fuelTile('resupply', resupplyVal, resupplyLabel, '', s.resupplyNeeded ? {
      press: true,
      aria: _t('widget.nearbyTrails.openResupply', 'Resupply plan: {detail}').replace('{detail}',
        String(resupplyVal) + ' \u00b7 ' + String(resupplyLabel))
    } : null)
    + '</div></div>';
}

