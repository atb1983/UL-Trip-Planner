/**
 * HydrationOnTrailDialog.mjs — the On-trail surface of the Hydration &
 * Nutrition card: ONE dialog to log what today eats and drinks.
 *
 * WHY A SECOND SURFACE
 * --------------------
 * The dashboard card is a plan reading: how much water and fuel to carry, how
 * far the meal plan has got. On the trail the question is the opposite one —
 * what has gone into the body today — and the card's only statement about that
 * is a read-only count. This dialog is that count made operable: the plan's
 * water carries and the picked meals, each one press to log, with a meal's
 * press also offering its step-by-step guide.
 *
 * A WATER CARRY IS NOT ALL OR NOTHING
 * -----------------------------------
 * A bottle is finished over hours, so pressing a water row used to be a lie in
 * one direction or the other: it logged the whole carry, or (unticked) nothing.
 * The row now states its progress (`0.2 / 0.4 L`) and offers a part — a quarter
 * or a half of what it holds — while a press on the row itself either finishes
 * what is left or takes the whole row back. The AMOUNTS live in the one intake
 * log (attributed to the row by its `label`), so the timeline sees each drink;
 * the boolean in the consumption store marks the row COMPLETE, which is what
 * the planner's coverage counts.
 *
 * WHAT IT IS NOT
 * --------------
 * It keeps no second opinion about what today contains: the rows are the
 * planner's own (`HydrationAndNutritionTrackerPanel.itemsFor`), the consumed
 * flags are the consumption store's (`td_hnp_consumption_state`), and the
 * step-by-step is the panel's own guide (`openMealGuide`).
 *
 * Mount: none — `openOnTrailDialog()` is a call, not a slot.
 */

  'use strict';

  var CSS_ID = 'htot-css';
  var INTAKE_SOURCE = 'onTrail';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _t(key, fallback) {
    try {
      var dict = typeof window !== 'undefined' && window.i18nDict;
      var entry = dict && dict[key];
      if (entry && typeof entry === 'object') {
        var locale = (typeof window !== 'undefined' && window.localStorage
          && window.localStorage.getItem('td_locale')) || 'en';
        return entry[locale] || entry.en || fallback || key;
      }
    } catch (_) {}
    return fallback || key;
  }

  /** Today's date, ISO, in the reader's own timezone. */
  function todayISO(d) {
    var now = d instanceof Date ? d : new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0')
      + '-' + String(now.getDate()).padStart(2, '0');
  }

  /**
   * The litres a row's own name states ("Water Carry 0.4L" -> 0.4,
   * "500ml" -> 0.5). 0 when it states none — nothing is invented.
   *
   * Same rule the Nearby Trails plan row uses: a row is logged as the amount it
   * names, never as a share of a budget that the reader has to work out.
   */
  function onTrailLitres(name) {
    var m = /(\d+(?:[.,]\d+)?)\s*(ml|l)\b/i.exec(String(name || ''));
    if (!m) return 0;
    var n = Number(String(m[1]).replace(',', '.'));
    if (!(isFinite(n) && n > 0)) return 0;
    return /^ml$/i.test(m[2]) ? n / 1000 : n;
  }

  /**
   * THE MASS A ROW'S NAME STATES, in grams ("Pet Food 0.04kg" → 40).
   *
   * A pet's meal is a WEIGHED portion: not water, not a count, so neither the
   * millilitre chooser nor the ×1/×4 chips could say "half the pouch" (user
   * request 2026-12-04: a pet-food row could only be logged whole). The intake
   * log already keeps `grams` on a `food` entry (`JournalService.appendIntake`),
   * so the row's parts door takes grams. Zero for every row that states no mass.
   */
  function onTrailGrams(name) {
    var m = /(\d+(?:[.,]\d+)?)\s*(kg|g)\b/i.exec(String(name || ''));
    if (!m) return 0;
    var n = Number(String(m[1]).replace(',', '.'));
    if (!(isFinite(n) && n > 0)) return 0;
    return Math.round(/^kg$/i.test(m[2]) ? n * 1000 : n);
  }

  /**
   * THE JOURNAL DAY A TRIP DAY LOGS INTO (`D0`, `D1`, ...).
   *
   * The intake log is keyed by the trip's day INDEX, not by a date (the journal
   * derives that key from the draft's start date). That is why this dialog could
   * only log parts on Today: the amount went into "the" day's bucket with no way
   * to name another. The same arithmetic, asked for the day being looked at,
   * makes every day of the trip loggable (user request 2026-12-03: "it should
   * support multidays too"). D0 without a start date, D13 past two weeks -- the
   * log's own bounds.
   */
  function onTrailDayKeyFor(dayISO, startISO) {
    var iso = String(dayISO || '');
    var start = String(startISO || '');
    if (!iso || !start) return 'D0';
    var startMs = Date.parse(start);
    if (!isFinite(startMs)) return 'D0';
    var d = new Date(iso + 'T00:00:00');
    if (isNaN(d.getTime())) return 'D0';
    var s0 = new Date(startMs);
    var base = new Date(s0.getFullYear(), s0.getMonth(), s0.getDate()).getTime();
    var dayMs = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    var idx = Math.floor((dayMs - base) / 86400000);
    if (!isFinite(idx) || idx < 0) return 'D0';
    if (idx > 13) idx = 13;
    return 'D' + idx;
  }

  /** The trip start the journal counts its day keys from (read-only). */
  function _tripStartISO() {
    try {
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      var raw = ls ? ls.getItem('td_shell_designer_draft') : null;
      var draft = raw ? JSON.parse(raw) : null;
      return String((draft && draft.startDate) || '');
    } catch (_) { return ''; }
  }

  /** The journal day key for a trip day (Today when no day is named). */
  function _dayKey(dayISO) {
    return onTrailDayKeyFor(dayISO || todayISO(), _tripStartISO());
  }

  var _GROUP_ORDER = ['water', 'meals', 'food', 'electrolytes'];

  /**
   * Is this row the ANIMALS' food?
   *
   * The pet's meals are filed in the planner's `food` group and named
   * "Pet Food …", while the walker's own meals are `meals`. The on-trail card
   * counted both together, so a "Feed your pet" row stated the WALKER's 3 meals
   * and 2,090 kcal as the pet's supply (user report 2026-12-13: "it should show
   * the info about the pet food, not the generic food").
   */
  function onTrailIsPetRow(item) {
    if (!item) return false;
    if (String(item.pet || item.forPet || '') === 'true') return true;
    var cat = String(item.category || '').toLowerCase();
    var name = String(item.name || '').toLowerCase();
    if (/(^|\W)pet(s)?(\W|$)|\bdog\b|\bcat\b|\bperr?o\b|\bgato\b/.test(name)) return true;
    // A row the planner filed in the animals' own group, whatever its name.
    return cat === 'pet' || cat === 'petfood' || cat === 'pet food';
  }

  /** The category the planner filed a row under, with a name fallback. */
  function onTrailCategory(item) {
    var cat = String((item && item.category) || '').toLowerCase();
    if (_GROUP_ORDER.indexOf(cat) !== -1) return cat;
    if (item && item.isMeal) return 'meals';
    var lower = String((item && item.name) || '').toLowerCase();
    if (lower.indexOf('electrolyte') !== -1 || lower.indexOf('tab') !== -1) return 'electrolytes';
    if (lower.indexOf('water') !== -1) return 'water';
    if (lower.indexOf('food') !== -1) return 'food';
    return 'meals';
  }

  /** The rows, bucketed the way the planner groups them. */
  function onTrailGroups(items) {
    var out = { water: [], meals: [], food: [], electrolytes: [] };
    var list = Array.isArray(items) ? items : [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || !it.name) continue;
      var cat = onTrailCategory(it);
      if (!out[cat]) out[cat] = [];
      out[cat].push(it);
    }
    return out;
  }

  /**
   * What the two limit bars state: the plan's water and meals against what has
   * been logged today. A water row counts the litres it names; a PART of it
   * counts as the part that was drunk, and the row's completed flag still wins
   * when a surface logged the whole carry without an amount.
   */
  function onTrailTotals(items, state, progress) {
    var list = Array.isArray(items) ? items : [];
    var day = state && typeof state === 'object' ? state : {};
    var part = progress && typeof progress === 'object' ? progress : {};
    var totals = {
      waterLoggedL: 0, waterTotalL: 0,
      mealsLogged: 0, mealsTotal: 0,
      // Energy, carried beside the row counts: the on-trail card states the kcal
      // still in the pack, not only how many rows are unticked (user request
      // 2026-12-02). Only meals carry a figure (a pack row does not).
      kcalLogged: 0, kcalTotal: 0,
      // THE ANIMALS' OWN SUPPLY, counted apart from the walker's (user report
      // 2026-12-13). Pet rows are still part of `logged`/`total` — the day's
      // progress is one figure — but their meals and energy are never folded
      // into the human pair the food card states.
      petMealsLogged: 0, petMealsTotal: 0,
      petKcalLogged: 0, petKcalTotal: 0,
      logged: 0, total: list.length
    };
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || !it.name) continue;
      var done = _flagOn(day, it.name);
      var cat = onTrailCategory(it);
      var litres = cat === 'water' ? onTrailLitres(it.name) : 0;
      var partly = cat === 'water' ? Number(part[it.name]) || 0 : 0;
      if (done || (litres > 0 && partly >= litres - 1e-9)) totals.logged++;
      if (cat === 'water') {
        totals.waterTotalL += litres;
        totals.waterLoggedL += done ? litres : Math.min(partly, litres);
      } else if (onTrailIsPetRow(it)) {
        var petQty = Number(it.qty) > 0 ? Number(it.qty) : 1;
        var petKcal = Math.round(Number(it.kcal) || 0);
        totals.petMealsTotal += petQty;
        if (petKcal > 0) {
          totals.petKcalTotal += petKcal * petQty;
          if (done) totals.petKcalLogged += petKcal * petQty;
        }
        if (done) totals.petMealsLogged += petQty;
      } else if (cat === 'meals') {
        totals.mealsTotal++;
        var qty = Number(it.qty) > 0 ? Number(it.qty) : 1;
        var perKcal = Math.round(Number(it.kcal) || 0);
        if (perKcal > 0) {
          totals.kcalTotal += perKcal * qty;
          if (done) totals.kcalLogged += perKcal * qty;
        }
        if (done) totals.mealsLogged++;
      }
    }
    totals.waterLoggedL = Math.round(totals.waterLoggedL * 100) / 100;
    totals.waterTotalL = Math.round(totals.waterTotalL * 100) / 100;
    return totals;
  }

  /**
   * Litres logged today against ONE row, from the intake log's own entries. An
   * entry belongs to the row it names (`label`), so a drink is never attributed
   * to a bottle the reader never touched.
   */
  function sumRowLitres(entries, name) {
    var list = Array.isArray(entries) ? entries : [];
    var want = String(name || '');
    var ml = 0;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || e.kind !== 'water') continue;
      if (String(e.source || '') !== INTAKE_SOURCE) continue;
      if (String(e.label || '') !== want) continue;
      var n = Number(e.amountMl);
      if (isFinite(n) && n > 0) ml += n;
    }
    return Math.round(ml / 10) / 100;
  }

  /**
   * The day's water LEDGER. A refill ADDS water to the pack; a "used" entry
   * takes water out that no planned bottle accounts for. Both are water events
   * in the day's intake log under the ledger's own label, so a refill never
   * marks a planned bottle drunk and a sip never credits one (user request
   * 2026-11-21: "you found a fountain and you filled in your water supply").
   */
  var REFILL_LABEL = 'Water refill';
  var USE_LABEL = 'Water used';

  function sumLedgerMl(entries, label) {
    var list = Array.isArray(entries) ? entries : [];
    var want = String(label || '');
    var ml = 0;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || e.kind !== 'water') continue;
      if (String(e.source || '') !== INTAKE_SOURCE) continue;
      if (String(e.label || '') !== want) continue;
      var n = Number(e.amountMl);
      if (isFinite(n) && n > 0) ml += n;
    }
    return ml;
  }

  /**
   * What is in the pack right now: the plan's carry, plus every refill logged
   * today, minus what has been drunk. `leftL` never goes below zero — a deficit
   * is the plan's problem, not a negative bottle.
   */
  function onTrailSupply(items, state, progress, entries, planCarryL) {
    var totals = onTrailTotals(items, state, progress);
    var refillMl = sumLedgerMl(entries, REFILL_LABEL);
    var usedMl = sumLedgerMl(entries, USE_LABEL);
    var round = function (v) { return Math.round(v * 100) / 100; };
    // A day whose rows carry no water still knows how much the PLAN carries.
    // Without this the block printed "0 L left" beside a pack holding 1,2 L
    // (user report 2026-12-04: "why does it say 0L left? when we have 1.2L
    // packed?") — a zero nobody measured. The rows win whenever they state
    // water: they are the surface that can also mark a bottle drunk.
    var totalL = totals.waterTotalL;
    var carry = Number(planCarryL);
    // THE PLAN STATES THE BAG, and the rows are shares of it (user report
    // 2026-12-12: the pack read "2,7 L of 2,7 L" over a plan that carries 0.7 L,
    // because the cook-water and pet-water shares were added to the bottle
    // again). A share is included in the carry, so summing the rows double
    // counted the same litres. The plan wins whenever it states a figure; the
    // rows only decide on a day with no plan.
    if (isFinite(carry) && carry > 0) totalL = round(carry);
    return {
      totalL: totalL,
      loggedL: totals.waterLoggedL,
      refillL: round(refillMl / 1000),
      usedL: round(usedMl / 1000),
      leftL: round(Math.max(0, totalL + refillMl / 1000 - totals.waterLoggedL - usedMl / 1000)),
      refillMl: refillMl
    };
  }

  /**
   * The water the trip's PLAN carries, in litres — the figure the pack and this
   * plan's own rows were built from. Null when the planner is not here.
   */
  /**
   * The water the DAY needs, in litres — what the walk and the meals ask for,
   * as opposed to what the bag holds (user request 2026-12-12: "it should say 3
   * available / 4.26 L planned"). Null when the planner is not here.
   */
  function _plannedWaterNeedL() {
    try {
      var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
      if (panel && typeof panel.planWaterNeedL === 'function') {
        var n = Number(panel.planWaterNeedL());
        if (isFinite(n) && n > 0) return n;
      }
    } catch (_) { /* no plan → the card states the carry alone */ }
    return 0;
  }

  function _plannedWaterL() {
    try {
      var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
      if (panel && typeof panel.planWaterCarryL === 'function') {
        var n = Number(panel.planWaterCarryL());
        if (isFinite(n) && n > 0) return n;
      }
    } catch (_) { /* no plan → the rows decide */ }
    return 0;
  }

  /**
   * The water the picked meals need to cook or soak, in litres — or null when
   * the meal picks cannot be read, so the card states nothing instead of "none".
   * Asked through the panel's own door (`planCookWaterL`), because the picks are
   * the planner's: a private sum here would be the second cook-water figure.
   */
  function _plannedCookWaterL() {
    try {
      var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
      if (!panel || typeof panel.planCookWaterL !== 'function') return null;
      var n = Number(panel.planCookWaterL());
      if (!isFinite(n) || n < 0) return null;
      return n;
    } catch (_) { return null; }
  }

  /** Found water: add it to that day's supply. Returns the millilitres added. */
  function logOnTrailRefill(ml, day) {
    return _logLedger(REFILL_LABEL, ml, day);
  }

  /** Drank water that no planned bottle accounts for: take it out of supply. */
  function logOnTrailUse(ml, day) {
    return _logLedger(USE_LABEL, ml, day);
  }

  function _logLedger(label, ml, day) {
    var amount = Math.round(Number(ml));
    if (!(amount > 0)) return 0;
    var J = _journal();
    if (!J || typeof J.appendIntake !== 'function') return 0;
    try {
      J.appendIntake({ kind: 'water', amountMl: amount, source: INTAKE_SOURCE, label: label,
        dayKey: _dayKey(day) });
    } catch (_) { return 0; }
    _announceConsumption();
    return amount;
  }

  /**
   * TAKE A PRESS BACK, one half of the ledger at a time: removes the NEWEST
   * entry carrying that label only, so pressing twice walks back two presses
   * rather than wiping the day.
   */
  function _undoLedger(label, day) {
    var J = _journal();
    if (!J || typeof J.removeIntake !== 'function') return 0;
    var key = _dayKey(day);
    var entries = _readIntake(key);
    var list = Array.isArray(entries) ? entries : [];
    var target = null;
    for (var i = list.length - 1; i >= 0; i--) {
      var e = list[i];
      if (!e || e.kind !== 'water') continue;
      if (String(e.source || '') !== INTAKE_SOURCE) continue;
      if (String(e.label || '') !== label) continue;
      target = e;
      break;
    }
    if (!target) return 0;
    var ml = Number(target.amountMl);
    try {
      // By ID where the store has one, so the NEWEST entry goes even when the
      // day holds several; the criteria fallback still removes exactly one.
      J.removeIntake(target.id
        ? { id: target.id, dayKey: key }
        : { kind: 'water', source: INTAKE_SOURCE, label: label, limit: 1, dayKey: key });
    } catch (_) { return 0; }
    _announceConsumption();
    return (isFinite(ml) && ml > 0) ? ml : 0;
  }

  /** Take back the last refill, and the last drink: two halves, one rule. */
  function undoOnTrailRefill(day) { return _undoLedger(REFILL_LABEL, day); }
  function undoOnTrailUse(day) { return _undoLedger(USE_LABEL, day); }

  /** The supply block for ONE trip day, from that day's rows and its own log. */
  function _supplyFor(dayISO) {
    var day = dayISO || todayISO();
    var items = _itemsFor(day);
    var key = _dayKey(day);
    return onTrailSupply(items, _dayState(day), _progress(items, key), _readIntake(key),
      _plannedWaterL());
  }

  function _supplyForToday() {
    return _supplyFor(todayISO());
  }

  /**
   * The compact card's on-trail summary: what is LEFT in the pack and on the
   * plan, from the same rows, store and intake log this dialog's bars read. The
   * card used to answer that question with the briefing's carry totals, which
   * say what was packed, not what remains (user request 2026-11-25: "see how
   * much we have left"). One owner, two surfaces, no second arithmetic.
   */
  function onTrailCardSummary() {
    var items = _items();
    var state = _dayState(todayISO());
    var progress = _progress(items, _dayKey(todayISO()));
    var totals = onTrailTotals(items, state, progress);
    var entries = _readIntake(_dayKey(todayISO()));
    var supply = onTrailSupply(items, state, progress, entries, _plannedWaterL());
    // THE TABS THE PACK HOLDS AND THE ONES THE DAY TOOK (user request 2026-12-14:
    // the card's pips "should be full … until we start logging items"). A pip is
    // a tablet in the pack, so it is lit until the LOG takes it — the plan's own
    // countdown ("4/5 left") states what the row is asking about, not what was
    // measured, and a bar drawn from it lit a tablet nobody had taken.
    var tabsTotal = 0;
    var tabsLogged = 0;
    var tabsRowName = '';
    for (var ti = 0; ti < items.length; ti++) {
      var itT = items[ti];
      if (!itT || !itT.name) continue;
      if (onTrailCategory(itT) !== 'electrolytes') continue;
      tabsTotal += Math.max(1, Math.round(Number(onTrailUnits(itT.name)) || 0));
      tabsLogged += Math.max(0, Math.round(Number(sumRowUnits(entries, itT.name)) || 0));
      if (!tabsRowName) tabsRowName = String(itT.name);
    }
    var petWaterTotalL = 0;
    var petWaterLoggedL = 0;
    var petWaterRowName = '';
    for (var pi2 = 0; pi2 < items.length; pi2++) {
      var itP = items[pi2];
      if (!itP || !itP.name) continue;
      // THE ANIMALS' BOTTLE, whatever the plan called it: the engine tags it
      // `_hydKey: 'petWater'`, the pack names it "Pet Water 0.4L", and a row
      // read by category alone was missed when the file said "Companion".
      if (!onTrailIsPetRow(itP)) continue;
      var _petIsWater = String(itP._hydKey || '') === 'petWater'
        || onTrailCategory(itP) === 'water'
        || /\bwater\b/i.test(String(itP.name || ''))
        || /\bwater\b/i.test(String(itP.item || ''));
      if (!_petIsWater) continue;
      var petL = Math.max(0, onTrailLitres(itP.name));
      if (!(petL > 0)) {
        // A ROW WHOSE LITRES LIVE IN ITS WEIGHT states none in its name: the
        // planner files the animals' bottle as "Pet Water" with 400 g beside it,
        // so a name-only read found no water and drew no tank (user report
        // 2026-12-14: "we need the progress bar … for the electrolytes" — the
        // card showed none).
        var petW = Number(itP.weight) || 0;
        if (petW > 0) petL = petW / 1000;
      }
      petL = Math.round(petL * 100) / 100;
      if (!(petL > 0)) continue;
      petWaterTotalL += petL;
      if (!petWaterRowName) petWaterRowName = String(itP.name);
    }
    if (petWaterRowName) {
      petWaterLoggedL = Math.max(0, Math.round(Number(sumRowLitres(entries, petWaterRowName)) * 100) / 100);
    }
    return {
      hasPlan: items.length > 0,
      waterLeftL: supply.leftL,
      waterCarryL: supply.totalL,
      waterLoggedL: supply.loggedL,
      mealsLeft: Math.max(0, totals.mealsTotal - totals.mealsLogged),
      mealsTotal: totals.mealsTotal,
      mealsLogged: totals.mealsLogged,
      // What has been EATEN, in energy: the card subtracts it from the plan's
      // total, so a logged meal moves the figure it states.
      kcalLogged: totals.kcalLogged,
      kcalTotal: totals.kcalTotal,
      // The animals' own supply, so a "Feed your pet" card states the pet's
      // meals and energy instead of the walker's (user report 2026-12-13).
      petMealsLeft: Math.max(0, totals.petMealsTotal - totals.petMealsLogged),
      petMealsTotal: totals.petMealsTotal,
      petKcalLogged: totals.petKcalLogged,
      petKcalTotal: totals.petKcalTotal,
      // The electrolyte row's own count, its logged units and the row the card
      // presses when the walker takes a tab.
      tabsTotal: tabsTotal,
      tabsLogged: tabsLogged,
      tabsRowName: tabsRowName,
      // THE ANIMALS' BOTTLE, the same way (user request 2026-12-14: the pet
      // water card needed "a progress bar like the electrolytes"). Its litres
      // are its own row, so the card can draw the tank it is asking from.
      petWaterTotalL: petWaterTotalL,
      petWaterLoggedL: petWaterLoggedL,
      petWaterRowName: petWaterRowName,
      logged: totals.logged,
      total: totals.total
    };
  }

  /**
   * The resupply block: what the pack holds, and the one-press actions that
   * change it — refill from a found source, or log water drunk. The undo press
   * appears only when there is a refill to take back.
   */
  /**
   * The millilitre row a bottle's parts door opens.
   *
   * ONE builder, because the water card folds its single bottle in: the row that
   * used to sit in the list below the card opens the same chooser, and a second
   * copy of these inputs would drift from this one.
   */
  function _mlPartsRowHtml(name, owedL) {
    var nm = String(name || '');
    // NO TYPED AMOUNT, ONE PRESS PER SUGGESTION (user request 2026-12-12: "add a
    // few negative amounts but also positive ones (so we can restock) … don't
    // need manual entering amounts … fill the available width with suggested
    // amounts, add a separation in the middle, use different tint for 'using
    // water' and another tint for 'restocking water'"). The row is one question
    // — did this drink come OUT of the bag or INTO it — so the negative amounts
    // sit on the left in the "use" tint, the positive on the right in the
    // "refill" tint, and the divider between them is the question.
    // THE WHOLE BOTTLE IS AN AMOUNT TOO (user request 2026-12-12: "allow me to
    // go over the limit as well"). The quarters are the usual drink; a walker
    // who finishes the bottle — or later drinks more than it held — has one
    // press for it, and the ledger never caps at the carry.
    // THREE PRESSES, NOT SIX (user request 2026-12-12: "condense it"). The
    // quarters crowded the row and wrapped on a phone. One usual drink, the
    // whole bottle for the walker who finished it, and one refill: the tint says
    // out or in, and the aria label says it in words.
    var halfMl = 500;
    var uses = [halfMl];
    var wholeMl = Math.round(Math.max(0, Number(owedL) || 0) * 1000);
    if (wholeMl > 0 && uses.indexOf(wholeMl) === -1 && wholeMl !== halfMl) uses.push(wholeMl);
    var useChips = '';
    for (var u = 0; u < uses.length; u++) {
      var outMl = uses[u];
      useChips += '<button type="button" class="htot-ml-chip htot-ml-chip--out"'
        + ' data-htot-use="' + outMl + '"'
        + ' aria-label="' + _esc(_t('widget.hydration.onTrailMlUseAria', 'Log {n} L of {name} used')
          .replace('{n}', _fmt(outMl / 1000)).replace('{name}', nm)) + '">'
        + _esc('\u2212' + _fmt(outMl / 1000) + ' L') + '</button>';
    }
    if (!useChips) {
      useChips = '<button type="button" class="htot-ml-chip htot-ml-chip--out"'
        + ' data-htot-use="250"'
        + ' aria-label="' + _esc(_t('widget.hydration.onTrailMlUseAria', 'Log {n} L of {name} used')
          .replace('{n}', _fmt(0.25)).replace('{name}', nm)) + '">'
        + _esc('\u2212' + _fmt(0.25) + ' L') + '</button>';
    }
    // HALF A LITRE: the usual fountain bottle. A second press refills again.
    var refills = [500];
    var refillChips = '';
    for (var r = 0; r < refills.length; r++) {
      var inMl = refills[r];
      refillChips += '<button type="button" class="htot-ml-chip htot-ml-chip--in"'
        + ' data-htot-refill="' + inMl + '"'
        + ' aria-label="' + _esc(_t('widget.hydration.onTrailMlRefillAria', 'Restock {n} L into {name}')
          .replace('{n}', _fmt(inMl / 1000)).replace('{name}', nm)) + '">'
        + _esc('+' + _fmt(inMl / 1000) + ' L') + '</button>';
    }
    return '<div class="htot-partrow" data-htot-ml-row="' + _esc(nm) + '"'
      + ' role="group" aria-label="' + _esc(_t('widget.hydration.onTrailMlGroupAria', 'Use or restock {name}')
        .replace('{name}', nm)) + '">'
      + useChips
      + '<span class="htot-partrow-sep" aria-hidden="true"></span>'
      + refillChips
      + '</div>';
  }

  /**
   * THE DAY'S WATER, IN ONE CARD (user request 2026-12-03: "redo completely
   * the layout … duplicated info … as simple as possible while being very
   * visual"). It used to be three surfaces: a plan bar over the list, a four
   * fact sentence, and four small presses (refill 0.5 / 1 L, used 0.25 / 0.5 L)
   * — every number stated twice and the one useful action spread thin.
   *
   * Now: how much is LEFT (the number a walker needs), one bar, one line of
   * what changed, and TWO big presses — found half a litre, drank half a
   * litre. Water is drunk in millilitres from here, so the water carry rows
   * no longer repeat the bottle in the list.
   */
  /**
   * The change the day made to the pack, as pills: what came OUT (drunk, or
   * used for cooking) in the use tint, what went IN (a found source) in the
   * refill tint. Nothing changed, nothing stated.
   */
  function _deltaBadgesHtml(supply, drunkL) {
    var s = supply || {};
    var out = '';
    var useMl = Math.round((Math.max(0, Number(s.usedL) || 0) + Math.max(0, Number(drunkL) || 0)) * 1000);
    var inMl = Math.round(Math.max(0, Number(s.refillL) || 0) * 1000);
    var mlTxt = function (ml) {
      return ml >= 1000 ? _fmt(ml / 1000) + ' L' : String(ml) + ' ml';
    };
    // ONE PILL, ONE FIGURE (user request 2026-12-12: "−10.84 L" and "+13.5 L"
    // had no start point and read as two separate days). The pill states the
    // day's NET: what the refills and the drinks left behind.
    if (useMl <= 0 && inMl <= 0) return '';
    var netMl = inMl - useMl;
    var tone = netMl < 0 ? 'out' : 'in';
    var sign = netMl < 0 ? '\u2212' : '+';
    var txt = _t('widget.hydration.onTrailNetToday', '{n} today')
      .replace('{n}', sign + mlTxt(Math.abs(netMl)));
    return '<span class="htot-delta htot-delta--' + tone + '" data-htot-delta="net"'
      + ' title="' + _esc(_t('widget.hydration.onTrailNetTodayTitle',
        'Drunk minus refilled today')) + '">'
      + _esc(txt) + '</span>';
  }

  function onTrailSupplyHtml(supply, waterRows, waterTotalL, waterLoggedL, rowCtx) {
    var rowList = Array.isArray(waterRows) ? waterRows : [];
    if (!supply && !rowList.length) return '';
    if (!supply) supply = {};
    // "Water supply" under a dialog already called "On trail" was a second
    // heading on every session (user request 2026-12-12). The drop and "Water"
    // say it in one read.
    var head = _t('widget.hydration.onTrailSupplyHead', 'Water');
    var totalL = Math.max(0, Number(supply.totalL) || 0);
    // Nothing carried and no row to state it: there is no water to report, so
    // there is no block. "0 L left" here was a zero nobody measured (user report
    // 2026-12-04: "why does it say 0L left? when we have 1.2L packed?").
    if (!(totalL > 0) && !rowList.length) return '';
    var leftL = Math.max(0, Number(supply.leftL) || 0);
    var refillL = Math.max(0, Number(supply.refillL) || 0);
    var usedL = Math.max(0, Number(supply.usedL) || 0);
    // The BAR and the value are the plan's own rows (what is carried against
    // what has been drunk); the pack's left figure rides the line below, with
    // what was found and what was used. One figure per row of copy.
    // ONLY the rows' own water: when they state none, the supply's total came
    // from the plan's carry and there is no "logged of carried" to show — the
    // headline then states what is left (user report 2026-12-04).
    var rowsTotalL = Math.max(0, Number(waterTotalL) || 0);
    // THE SHARES ARE INSIDE THE CARRY, so the card states the carry (user report
    // 2026-12-12: "0 / 4.6 L" over a 3.0 L bottle, because the cook and pet rows
    // were added to it again). When the rows name a carry and a share, the carry
    // is the bag.
    // Only when a SHARE is present: two plain bottles are two bottles, and their
    // litres add up.
    var carryRow = _carryRowOf(rowList);
    var hasShare = rowList.some(function (r) {
      return /\b(cook|soak|pet)\b/i.test(String((r && r.name) || ''));
    });
    if (carryRow && hasShare) {
      var carryL = Math.max(0, onTrailLitres(String(carryRow.name || '')));
      if (carryL > 0) rowsTotalL = carryL;
    }
    var rowsLoggedL = Math.max(0, Number(waterLoggedL) || 0);
    // THE BAR ALWAYS MOVES (user report 2026-12-04: "the progress bar doesn't
    // work" — a day whose water rides the PLAN's carry instead of a row left it
    // at 0% beside "0.7 L left"). With rows it states how much of the carry is
    // drunk; without them there is no row to drink from, so it states how much
    // of the carry is still in the pack. Either way it prints a real fraction.
    var clampPct = function (n) { return Math.min(100, Math.max(0, Math.round(n * 100))); };
    var barIsLeft = !(rowsTotalL > 0);
    // ONE AUTHORITY FOR THE BAG (user report 2026-12-12: the card read
    // "4.16 / 3 L" beside a bar at 0% and a net pill of +1.16 L — three figures
    // for one bottle). The bag holds what is left in it, never more than it
    // states; the bar is what has gone; the pill is the day's net. Each states
    // one fact and no two of them repeat each other.
    // The row the card controls is the CARRY: a share (cooking, pets) is not a
    // second bottle, so the amounts always act on the carry row.
    var single = (rowList.length === 1) ? rowList[0] : _carryRowOf(rowList);
    var ctx = (rowCtx && typeof rowCtx === 'object') ? rowCtx : {};
    var singleName = single ? String(single.name || '') : '';
    var singleDone = singleName
      ? _rowDone(single, ctx.day || {}, ctx.progress || {}, ctx.unitsMap || {}, ctx.gramsMap || {})
      : false;
    var singleOwedL = singleName ? onTrailLitres(singleName) : 0;
    var partOpen = !!(singleName && ctx.partsOn && !singleDone
      && ctx.openPart && String(ctx.openPart) === singleName);
    var checkAria = singleName
      ? ((singleDone
        ? _t('widget.hydration.onTrailUndoAria', 'Take back {name}')
        : _t('widget.hydration.onTrailLogAria', 'Log {name} as consumed today')).replace('{name}', singleName))
      : '';
    // No tick on the card: the bottle holds water, and the amounts take it out
    // or put it back in.
    var checkBtn = '';
    // NO SUPPLY LINE UNDER THE BAR: the figure above states the bag, the pill
    // states what moved it, and a third sentence said all of it again.
    var line = '';
    var bagL = rowsTotalL > 0 ? rowsTotalL : totalL;
    var availL = Number(supply.leftL);
    if (!(isFinite(availL) && availL >= 0)) availL = bagL;
    // EVERY TICKED BOTTLE IS SPENT, also when the card states several. A row
    // ticked without a recorded drink still empties its own litres.
    var tickedL = 0;
    for (var tk = 0; tk < rowList.length; tk++) {
      var tkName = String((rowList[tk] && rowList[tk].name) || '');
      if (!tkName) continue;
      var tkProg = Math.max(0, Number((ctx.progress || {})[tkName]) || 0);
      if (tkProg > 0) continue;
      if (_rowDone(rowList[tk], ctx.day || {}, ctx.progress || {}, ctx.unitsMap || {}, ctx.gramsMap || {})) {
        tickedL += Math.max(0, onTrailLitres(tkName));
      }
    }
    // A recorded drink leaves the bag: when nothing else states what is left,
    // the single bottle's own drunk figure is what came out of it.
    if (singleName && !(isFinite(Number(supply.leftL)) && Number(supply.leftL) >= 0)) {
      var drunkL = Math.max(0, Number((ctx.progress || {})[singleName]) || 0);
      if (drunkL > 0) availL = Math.max(0, bagL - drunkL);
    }
    if (tickedL > 0) availL = Math.max(0, availL - tickedL);
    if (availL > bagL) availL = bagL;
    var rowsLoggedL = Math.max(0, bagL - availL);
    var pct = bagL > 0 ? clampPct(rowsLoggedL / bagL) : 0;
    // AVAILABLE / PLANNED when the plan states a need: the bag holds less than
    // the day asks for exactly when the plan expects water on the way, and that
    // gap is the figure a walker needs. With no plan figure, available against
    // the bag.
    var plannedNeedL = _plannedWaterNeedL();
    var availTxt = _fmt(Math.round(availL * 100) / 100);
    // With no water row to state the bag, the figure is what is left in the
    // pack the plan carries ("1.2 L left"), not a fraction of itself.
    var leftTxt = rowsTotalL > 0
      ? (plannedNeedL > 0
        ? _t('widget.hydration.onTrailAvailOfPlanned', '{left} available / {total} L planned')
          .replace('{left}', availTxt)
          .replace('{total}', _fmt(Math.round(plannedNeedL * 100) / 100))
        : availTxt + ' / ' + _fmt(bagL) + ' L')
      : _t('widget.hydration.onTrailLeft', '{left} L left').replace('{left}', _fmt(leftL));
    // The bar says the same figure in words, for a reader who cannot see it.
    // "{left} of {total} L … ({pct}%)" read as a contradiction: `{left}` is
    // what REMAINS and `{pct}` is what has GONE, so "1.5 of 3 L … (50%)" named
    // the same bottle twice with opposite meanings (user report 2026-12-14).
    // The sentence now says which direction the percentage went.
    var barTxt = _t('widget.hydration.onTrailBarAria',
      '{left} of {total} L left in the water you carry \u2014 {pct}% drunk')
      .replace('{left}', availTxt)
      .replace('{total}', _fmt(bagL))
      .replace('{pct}', String(Math.round(pct)));
    // WHAT THE TRIP ASKS FOR BEYOND THE BAG (user report 2026-12-14: this card
    // said "3 / 3 L" while the planner said "3.0 / 4.9 L" for the same trip).
    // The line above states what is carried against what the day needs; this one
    // states the gap the walker must pick up, in the same words the plan uses.
    var gatherL = (plannedNeedL > 0 && bagL > 0 && plannedNeedL > bagL)
      ? Math.round((plannedNeedL - bagL) * 100) / 100 : 0;
    var gatherHtml = gatherL > 0
      ? '<div class="htot-supply-gather" data-htot-supply-gather="' + _esc(_fmt(gatherL)) + '">'
        + '<span aria-hidden="true">\ud83d\udeb0</span> '
        + '<span>' + _esc(_t('widget.hydration.onTrailGatherLine', 'Gather {n} L on the way')
          .replace('{n}', _fmt(gatherL))) + '</span></div>'
      : '';
    // WHICH TOTAL THE SHARES ARE INSIDE (user report 2026-12-14: "doesn't really
    // match"). The value line states the bag AND the day's need, so "inside the
    // total above" was ambiguous — the cook water is inside the PLANNED total,
    // not in the bottles. The line names its parent figure.
    var sharesParentTxt = plannedNeedL > 0
      ? _t('widget.hydration.onTrailSharesParentPlanned', '{n} L planned').replace('{n}', _fmt(Math.round(plannedNeedL * 100) / 100))
      : '';
    var partBtn = (singleName && ctx.partsOn && !singleDone)
      ? '<button type="button" class="htot-supply-btn htot-supply-btn--part"'
        + ' data-htot-part="' + _esc(singleName) + '"'
        + ' aria-expanded="' + (partOpen ? 'true' : 'false') + '"'
        + ' aria-label="' + _esc(_t('widget.hydration.onTrailPartAria', 'Log part of {name}')
          .replace('{name}', singleName)) + '"'
        + ' title="' + _esc(_t('widget.hydration.onTrailPartAria', 'Log part of {name}')
          .replace('{name}', singleName)) + '">'
        + '<span class="htot-part-ico" aria-hidden="true">' + _partIconHtml() + '</span>'
        + '</button>'
      : '';
    var h = '<div class="htot-supply" data-htot-supply="1">'
      + '<div class="htot-supply-top">'
        + '<span class="htot-supply-head"><span aria-hidden="true">💧</span> ' + _esc(head) + '</span>'
        // Past the plan is a FACT, not an error — the figure is never capped
        // back, and it wears the same over accent the row used to (user request
        // 2026-12-03).
        + '<span class="htot-supply-val' + (rowsTotalL > 0 && rowsLoggedL > rowsTotalL ? ' htot-supply-val--over' : '') + '">'
          + _esc(leftTxt) + '</span>'
        // WHAT MOVED IT (user request 2026-12-12: "show some badges if we added
        // or consume water"). The badges state the change, the figure beside
        // them states what is available — never the same number twice.
        + _deltaBadgesHtml(supply, rowsLoggedL)
        + checkBtn
      + '</div>'
      // The bar says the same figure in words: a bare "0.4 / 1.2 L" is not a
      // sentence a screen reader can finish.
      + '<div class="htot-track" role="img" aria-label="' + _esc(
          bagL > 0
            ? barTxt
            : (totalL > 0
              ? _t('widget.hydration.onTrailBarLeftAria', '{left} of {total} L still in the pack ({pct}%)')
                .replace('{left}', _fmt(leftL))
                .replace('{total}', _fmt(totalL))
                .replace('{pct}', String(pct))
              : leftTxt)) + '">'
        + '<span class="htot-fill" style="--htot-pct:' + pct + '%"></span>'
      + '</div>'
      + (line ? '<div class="htot-supply-sub" data-htot-supply-line="1">' + _esc(line) + '</div>' : '')
      // HOW MUCH OF THE CARRY IS SPOKEN FOR BY THE STOVE (user request
      // 2026-12-08: "we don't mention if we need water for cooking and how much
      // we would need"). A supply card that states only the total cannot answer
      // whether the bottles are drinking water or dinner; `null` (no meal picks
      // readable) states nothing rather than a zero nobody measured.
      // THE ORDER IS THE CARD'S OWN ARITHMETIC (user request 2026-12-14: "we
      // need to respect the order"): what the value states, then the bar that
      // draws it, then what is INSIDE that figure (the shares), and only then
      // what lies BEYOND the bag (the gather). The gap never sits between the
      // bar and the shares it does not belong to.
      + _sharesLineHtml(ctx && ctx.cookWaterL, _petShareL(rowList), sharesParentTxt)
      + gatherHtml
      // ONE ACTION ROW: the amounts to drink (use tint) on the left, the amounts
      // to restock (refill tint) on the right, a divider between them (user
      // request 2026-12-12: "fill the available width with suggested amounts to
      // use or refill, add a separation in the middle, use different tint").
      // The two fixed 0.5 L presses are gone: they were one size each, and the
      // parts door now lives in this row as its negative amounts.
      + (((totalL > 0) || singleName)
        ? _mlPartsRowHtml(singleName || head, singleOwedL)
        : '')
    h += '</div>';
    // NO UNDO ROW UNDER THE WATER CARD (user request 2026-12-04: "remove [the
    // two undo buttons]"). `undoOnTrailRefill` / `undoOnTrailUse` still own the
    // arithmetic for any surface that offers to take a press back; this card
    // states the water and no longer carries a second pair of controls.
    // NO SECOND LIST OF WATER ROWS (user request 2026-12-12: "combine them
    // because we only change the water supply itself, the cook and pet water
    // rows are just informative"). The card states the bag, its shares and every
    // amount a walker can press; a row beside it repeated the same litres with a
    // tick that changed nothing.
    return h + '</div>';
  }

  /**
   * WHAT THE BAG HOLDS BESIDES DRINKING (user request 2026-12-12: "the cook and
   * pet water rows are just informative"). One quiet line under the bar states
   * the shares the walker cannot press — the stove's water and the animals' —
   * so the card answers "how much of this is not for me" without a second list
   * of rows that looked changeable and were not.
   */
  function _sharesLineHtml(cookWaterL, petL, parentTxt) {
    var cook = (cookWaterL === null || cookWaterL === undefined) ? null : Number(cookWaterL);
    if (cook !== null && (!isFinite(cook) || cook < 0)) cook = null;
    var pet = Number(petL);
    if (!isFinite(pet) || pet < 0) pet = 0;
    var bits = [];
    if (cook !== null && cook > 0) {
      bits.push(_t('widget.hydration.onTrailIncludesCook', '{n} L for cooking').replace('{n}', _fmt(cook)));
    }
    if (pet > 0) {
      bits.push(_t('widget.hydration.onTrailIncludesPet', '{n} L for the animals').replace('{n}', _fmt(pet)));
    }
    if (!bits.length) {
      // A bag of no-cook food and no animals needs no line: "no cook water" was a
      // sentence about nothing (user request 2026-12-04: "remove duplicated data").
      return '';
    }
    // WHICH TOTAL: "the total above" now sits under a line that states two
    // figures (what is carried and what the day needs), so the sentence names
    // the one the shares are inside of (user report 2026-12-14).
    var parent = String(parentTxt || '');
    var txt = parent
      ? _t('widget.hydration.onTrailIncludesLineOf', 'Includes {list} \u2014 inside {of} above')
        .replace('{list}', bits.join(' \u00b7 ')).replace('{of}', parent)
      : _t('widget.hydration.onTrailIncludesLine', 'Includes {list} \u2014 inside the total above')
        .replace('{list}', bits.join(' \u00b7 '));
    return '<div class="htot-supply-cook" data-htot-supply-shares="1">'
      + '<span aria-hidden="true">\ud83c\udf72</span> '
      + '<span>' + _esc(txt) + '</span></div>';
  }

  /**
   * The row the card controls: the carry, never a share. A pack whose rows are
   * "Water Carry 3.0L", "Cook & soak water 1.2L" and "Pet Water 0.4L" has ONE
   * bottle; the other two are amounts inside it.
   */
  function _carryRowOf(rows) {
    var list = Array.isArray(rows) ? rows : [];
    var share = /^(cook|soak|pet)\b|\b(cook|soak|pet)\b/i;
    for (var i = 0; i < list.length; i++) {
      var nm = String((list[i] && list[i].name) || '');
      if (nm && !share.test(nm)) return list[i];
    }
    return list.length ? list[0] : null;
  }

  /** How much of the pack is the animals' water, in litres (0 when there is none). */
  function _petShareL(rows) {
    var list = Array.isArray(rows) ? rows : [];
    var total = 0;
    for (var i = 0; i < list.length; i++) {
      var nm = String((list[i] && list[i].name) || '');
      if (!/\bpet\b/i.test(nm)) continue;
      total += Math.max(0, onTrailLitres(nm));
    }
    if (total > 0) return Math.round(total * 100) / 100;
    // THE CARD NO LONGER LISTS THE PET ROW (user request 2026-12-12: "we need to
    // mention the pet water"). The pack publishes the bag and the bag with the
    // animals' bottle, so their share is the difference — the same figures the
    // planner and the gear list use.
    try {
      var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
      if (bridge && typeof bridge.carriedWaterWithPetL === 'function'
          && typeof bridge.carriedWaterL === 'function') {
        var withPet = Number(bridge.carriedWaterWithPetL());
        var human = Number(bridge.carriedWaterL());
        if (isFinite(withPet) && isFinite(human) && withPet > human) {
          return Math.round((withPet - human) * 100) / 100;
        }
      }
    } catch (_) { /* no pack → no pet figure */ }
    return 0;
  }

  /**
   * The quick press a widget offers for a drink: the recommended millilitres
   * first (the row's own advice), then the sizes a day really drinks. The
   * recommendation stays first so the fast press is the advised one; a size
   * within 25 ml of it is dropped, because it is the same drink twice.
   */
  function onTrailQuickAmounts(recMl) {
    var rec = Math.round(Number(recMl) || 0);
    if (!(rec > 0)) return [];
    var out = [rec];
    var usual = [250, 500, 750];
    for (var i = 0; i < usual.length; i++) {
      var ml = usual[i];
      if (Math.abs(ml - rec) <= 25) continue;
      out.push(ml);
    }
    return out.slice(0, 4);
  }

  /** What a supply press DID, in words, against the supply it left behind. */
  function onTrailSupplyReplyText(kind, ml, supply) {
    var left = _fmt(supply && isFinite(Number(supply.leftL)) ? supply.leftL : 0);
    if (kind === 'refill') {
      return _t('widget.hydration.onTrailRefillReply', 'Refilled {n} L at a fountain — {left} L left')
        .replace('{n}', _fmt(ml / 1000)).replace('{left}', left);
    }
    if (kind === 'use') {
      return _t('widget.hydration.onTrailUseReply', 'Logged {n} L of water used — {left} L left')
        .replace('{n}', _fmt(ml / 1000)).replace('{left}', left);
    }
    if (kind === 'useUndo') {
      return _t('widget.hydration.onTrailUseUndoReply', 'Removed the last drink — {left} L in pack')
        .replace('{left}', left);
    }
    return _t('widget.hydration.onTrailRefillUndoReply', 'Removed the last refill — {left} L left')
      .replace('{left}', left);
  }

  /**
   * The parts a row offers: a quarter and a half of what it carries, in whole
   * millilitres rounded to 10. A part that would be the whole row is dropped —
   * finishing the bottle is what the row press is for.
   */
  function onTrailPartAmounts(litres) {
    var total = Number(litres);
    if (!(isFinite(total) && total > 0)) return [];
    var totalMl = Math.round(total * 1000);
    var quarter = Math.max(50, Math.round((totalMl / 4) / 10) * 10);
    var out = [];
    if (quarter < totalMl) out.push(quarter);
    if (quarter * 2 < totalMl) out.push(quarter * 2);
    return out;
  }

  /**
   * A typed partial amount, in whole millilitres — ANY amount the row holds,
   * not only its quarter and its half (user request 2026-12-03: "in water it
   * should allow to log partially water portions. in this case it would be
   * 400 ml for instance"). A litre bottle's chips offer 250 and 500; a long
   * drink on a hot climb is 400, which is neither. Clamped to what the row
   * holds — a part is never more than the whole bottle. 0 when either figure
   * is not a positive number, so nothing is logged by an empty field.
   */
  function onTrailCustomMl(typedMl, totalMl) {
    var total = Math.round(Number(totalMl));
    var n = Math.round(Number(String(typedMl == null ? '' : typedMl).replace(',', '.')));
    if (!(isFinite(total) && total > 0)) return 0;
    if (!(isFinite(n) && n > 0)) return 0;
    return Math.max(1, Math.min(total, n));
  }

  /** The same field, in grams: any weight up to what the portion still holds. */
  function onTrailCustomGrams(typedGrams, totalGrams) {
    var total = Math.round(Number(totalGrams));
    var n = Math.round(Number(String(typedGrams == null ? '' : typedGrams).replace(',', '.')));
    if (!(isFinite(total) && total > 0)) return 0;
    if (!(isFinite(n) && n > 0)) return 0;
    return Math.max(1, Math.min(total, n));
  }

  /**
   * A row that states a COUNT ("Electrolyte Tabs x4") — the units one press of
   * the whole row would swallow (user report 2026-11-18: a six-day trip carries
   * four tabs, and the dialog offered one press for all of them). Zero for a row
   * that states no count, so nothing else is treated as multi-unit by accident.
   */
  function onTrailUnits(name) {
    var m = /\s*(?:x|×)\s*(\d+)\s*$/i.exec(String(name || ''));
    if (!m) return 0;
    var n = parseInt(m[1], 10);
    return (isFinite(n) && n > 1) ? n : 0;
  }

  /**
   * The unit count of a ROW: the servings a picked meal carries, else a count
   * its name states (user request 2026-11-22: "some meals and water could have
   * multiple units").
   *
   * The meal store has always known how many servings were picked; the row only
   * carried its NAME, so two servings of one meal were either one press or two
   * rows with the same name. Carrying `qty` on the item lets the log take them
   * one serving at a time, with the row stating `1 / 2` as it goes. Zero = the
   * row is not counted (water is measured in litres, and a single-serving meal
   * has nothing to divide).
   */
  function onTrailRowUnits(item) {
    // A bottle is measured in litres, never in units — and it says so whatever
    // count the pick happens to carry.
    if (onTrailCategory(item) === 'water') return 0;
    // A COUNT THE NAME STATES IS THE ROW'S COUNT (user report 2026-12-05: the
    // parts door on "Electrolyte Tabs x7" did nothing). `qty` says how many
    // times the plan PICKED the row (one pick of the tab pack), while the name
    // says how many units the row holds — seven tabs. Reading `qty` first made
    // the row one unit while it printed ×7, so its progress pill could never
    // appear and its parts door opened onto a single "×1" that is the whole row.
    var named = onTrailUnits(item && item.name);
    if (named > 0) return named;
    var qty = Number(item && item.qty);
    // A picked SINGLE serving is still one unit (user request 2026-12-03: "it
    // should support multiple units of meals"): a second serving of that same
    // meal is a second press, not a row that cannot be divided at all.
    if (isFinite(qty) && qty >= 1) return Math.round(qty);
    return 0;
  }

  /** The same count, resolved by the row's NAME (what the log writes against). */
  function _unitsFor(name) {
    var list = _items();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && String(list[i].name) === String(name)) return onTrailRowUnits(list[i]);
    }
    return onTrailUnits(name);
  }

  /** The mass a weighed row carries, resolved by the name the log writes against. */
  function _gramsFor(name) {
    var list = _items();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && String(list[i].name) === String(name)) {
        if (onTrailCategory(list[i]) === 'water' || onTrailRowUnits(list[i]) > 0) return 0;
        return onTrailGrams(list[i].name);
      }
    }
    return onTrailGrams(name);
  }

  /** The parts a WEIGHED row offers: half the portion (and, for a big one, a quarter). */
  function onTrailGramAmounts(total) {
    var n = Math.round(Number(total));
    if (!(isFinite(n) && n >= 2)) return [];
    var out = [];
    var half = Math.round(n / 2);
    if (half >= 1 && half < n) out.push(half);
    var quarter = Math.round(n / 4);
    if (quarter >= 1 && quarter < half && n >= 20) out.unshift(quarter);
    return out;
  }

  /** The parts a counted row offers: one, and half the count. */
  function onTrailUnitAmounts(total) {
    var n = Number(total);
    if (!(isFinite(n) && n >= 1)) return [];
    var out = [1];
    var half = Math.max(2, Math.ceil(n / 2));
    if (half < n) out.push(half);
    return out;
  }

  /**
   * Units of ONE counted row logged today, from the intake log.
   *
   * Matched by the ROW it names (`source` + `label`) and by the `units` it
   * states — never by `kind`. The log only stores a kind for `water`/`food`
   * entries (see `JournalService.appendIntake`), so a counted row's entries
   * carry no kind at all: filtering on one meant every count read back as 0 and
   * a row could never reach `2 / 4` (user report 2026-11-22: "some meals and
   * water could have multiple units" — the units path stated progress it never
   * actually kept).
   */
  function sumRowUnits(entries, name) {
    var list = Array.isArray(entries) ? entries : [];
    var want = String(name || '');
    var sum = 0;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || e.source !== INTAKE_SOURCE) continue;
      if (String(e.label || '') !== want) continue;
      var n = Number(e.units);
      if (isFinite(n) && n > 0) sum += n;
    }
    return sum;
  }

  /**
   * The mass a weighed row has logged that day: the `grams` its own entries
   * state, matched by the row they name — never by `kind`, the same rule the
   * units follow.
   */
  function sumRowGrams(entries, name) {
    var list = Array.isArray(entries) ? entries : [];
    var want = String(name || '');
    var sum = 0;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || String(e.source || '') !== INTAKE_SOURCE) continue;
      if (String(e.label || '') !== want) continue;
      var n = Number(e.grams);
      if (isFinite(n) && n > 0) sum += n;
    }
    return Math.round(sum);
  }

  /**
   * The whole trip in one line: days, water and meals, counted from each day's
   * own plan and its own log. Null for a single-day trip — a "trip total" that
   * repeats today would be noise.
   */
  function onTrailTripTotals(dayPlans) {
    var list = Array.isArray(dayPlans) ? dayPlans : [];
    if (list.length < 2) return null;
    var out = {
      days: list.length, waterLoggedL: 0, waterTotalL: 0,
      mealsLogged: 0, mealsTotal: 0, logged: 0, total: 0
    };
    for (var d = 0; d < list.length; d++) {
      var items = (list[d] && Array.isArray(list[d].items)) ? list[d].items : [];
      var state = (list[d] && list[d].state && typeof list[d].state === 'object') ? list[d].state : {};
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it || !it.name) continue;
        var on = _flagOn(state, it.name);
        out.total++;
        if (on) out.logged++;
        if (onTrailCategory(it) === 'water') {
          var l = onTrailLitres(it.name);
          out.waterTotalL += l;
          if (on) out.waterLoggedL += l;
        } else if (onTrailCategory(it) === 'meals') {
          out.mealsTotal++;
          if (on) out.mealsLogged++;
        }
      }
    }
    return out;
  }

  /** The trip line, under the day's own bars. Empty for a single-day trip. */
  function onTrailTripHtml(totals) {
    if (!totals || !(Number(totals.days) > 1)) return '';
    var parts = [];
    if (totals.waterTotalL > 0) {
      parts.push(_fmt(totals.waterLoggedL) + ' / ' + _fmt(totals.waterTotalL) + ' L');
    }
    if (totals.mealsTotal > 0) {
      parts.push(String(totals.mealsLogged) + ' / ' + String(totals.mealsTotal) + ' '
        + _t(GROUP_LABEL.meals[0], GROUP_LABEL.meals[1]).toLowerCase());
    }
    var value = parts.join(' · ');
    var label = _t('widget.hydration.onTrailTrip', 'Whole trip · {n} days')
      .replace('{n}', String(totals.days));
    var pct = totals.total > 0 ? Math.round((totals.logged / totals.total) * 100) : 0;
    // Escaped once at the attribute boundary, so the composed sentence never
    // reaches the renderer as unescaped text.
    var tripAriaRaw = _t('widget.hydration.onTrailTripAria', 'Whole trip: {what}')
      .replace('{what}', (label + ' — ' + value));
    return '<div class="htot-trip" data-htot-trip="1">'
      + '<span class="htot-trip-lbl">' + _esc(label) + '</span>'
      + '<span class="htot-trip-val">' + _esc(value) + '</span>'
      + '<div class="htot-track" role="img" aria-label="'
        + _esc(tripAriaRaw) + '">'
        + '<span class="htot-fill htot-fill--trip" style="--htot-pct:' + pct + '%"></span>'
      + '</div>'
    + '</div>';
  }

  var GROUP_ICON = { water: '💧', meals: '🍱', food: '🥫', electrolytes: '⚡' };
  var GROUP_LABEL = {
    water: ['widget.hydration.onTrailWater', 'Water carry'],
    meals: ['widget.hydration.onTrailMeals', 'Meals'],
    food: ['widget.hydration.onTrailFood', 'Food'],
    electrolytes: ['widget.hydration.onTrailElectrolytes', 'Electrolytes']
  };

  /**
   * The mark a row opens with.
   *
   * The list stated names only, so a bottle, a pouch and a tab all read as the
   * same grey sentence — while every other surface (the timeline, the pack, the
   * planner card) opens its rows on the item's own emoji (user report
   * 2026-11-22: "we are missing the emojis of the meals and water elements").
   *
   * Three sources, in order of authority: the row's OWN icon (the panel states
   * the meal's emoji with the pick), the meal library the pick came from (a row
   * written before the icon travelled still names an item the library knows),
   * and finally the group's mark (a water carry is a drop, food is a tin).
   * Decoration only — the button's accessible name already states the item, and
   * the mark is `aria-hidden` like every other row icon in the app.
   */
  /**
   * The step-by-step mark: the shell's STROKE footprints, so the sheet does not
   * mix one emoji into a row of SVG glyphs (user report 2026-12-04). The inline
   * drawing is the same path as `UL_ICONS.svgFootprints`, for a page where the
   * registry has not loaded yet.
   */
  function _cookIconHtml() {
    try {
      var U = (typeof window !== 'undefined') ? window.UL_ICONS : null;
      if (U && U.svgFootprints) return String(U.svgFootprints);
    } catch (_) { /* inline fallback */ }
    return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M6.2 3.6h2.4a1.8 1.8 0 0 1 1.8 1.8v4.2a1.8 1.8 0 0 1-1.8 1.8H6.2a1.8 1.8 0 0 1-1.8-1.8V5.4a1.8 1.8 0 0 1 1.8-1.8z"></path>'
      + '<path d="M6.4 13.2h1.8c.9 0 1.6.7 1.6 1.6v3.2c0 1.2-1 2.2-2.2 2.2s-2.2-1-2.2-2.2v-4c0-.5.4-.8 1-.8z"></path>'
      + '<path d="M16.2 6.6h2.4a1.8 1.8 0 0 1 1.8 1.8v4.2a1.8 1.8 0 0 1-1.8 1.8h-2.4a1.8 1.8 0 0 1-1.8-1.8V8.4a1.8 1.8 0 0 1 1.8-1.8z"></path>'
      + '<path d="M16.4 16.2h1.8c.9 0 1.6.7 1.6 1.6v1.2c0 1.2-1 2.2-2.2 2.2s-2.2-1-2.2-2.2v-2c0-.5.4-.8 1-.8z"></path></svg>';
  }

  /** The parts door's mark: a glass with its own level line — the door logs a
   *  PART of a bottle, not an addition to it (user report 2026-12-04: the `+`
   *  "looks like we are adding something but we are consuming it"). Meals have
   *  no such door any more (their row press logs the serving), so this is the
   *  only mark the control wears. */
  function _partIconHtml() {
    return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M6.6 3.5h10.8l-1.4 15.6a2 2 0 0 1-2 1.9H10a2 2 0 0 1-2-1.9L6.6 3.5z"></path>'
      + '<path d="M7.2 11.6h9.6"></path></svg>';
  }

  /** The consume mark: the shell's STROKE tick, not the ✓ character (user
   *  report 2026-12-04: the tick was text inside a row of stroke glyphs). */
  function _checkIconHtml() {
    try {
      var U = (typeof window !== 'undefined') ? window.UL_ICONS : null;
      if (U && U.svgCheck) return String(U.svgCheck);
    } catch (_) { /* inline fallback */ }
    return '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m5 12 4 4L19 6"></path></svg>';
  }

  function _rowIcon(it) {
    var own = String((it && (it.icon || it.emoji)) || '').trim();
    if (own) return own;
    try {
      var M = (typeof window !== 'undefined') ? window.MealLibrary : null;
      if (M && typeof M.listLibrary === 'function') {
        var lib = M.listLibrary() || [];
        var want = String((it && it.name) || '').trim().toLowerCase();
        if (want) {
          for (var i = 0; i < lib.length; i++) {
            var m = lib[i];
            if (!m) continue;
            var nm = String(m.name || (m.en && m.en.name) || '').trim().toLowerCase();
            if (!nm || nm !== want) continue;
            var ico = String(m.icon || (m.en && m.en.icon) || '').trim();
            if (ico) return ico;
          }
        }
      }
    } catch (_) { /* no library → the group mark below */ }
    return GROUP_ICON[onTrailCategory(it)] || '';
  }

  /** A number the card can print: at most two decimals, never NaN. */
  function _fmt(n) {
    var v = Number(n);
    if (!isFinite(v)) return '0';
    return String(Math.round(v * 100) / 100);
  }

  /**
   * ONE ROW, ONE TAP. The row's markup lives HERE, not in the list loop, so a
   * bottle rendered inside the water card and a meal rendered under its group
   * are the same row — same tick, same progress pill, same part door.
   *
   * ctx: { day, progress, unitsMap, partsOn, openPart }
   */
  function _rowsHtml(rows, ctx) {
    var c = ctx && typeof ctx === 'object' ? ctx : {};
    var day = c.day && typeof c.day === 'object' ? c.day : {};
    var progress = c.progress && typeof c.progress === 'object' ? c.progress : {};
    var unitsMap = c.unitsMap && typeof c.unitsMap === 'object' ? c.unitsMap : {};
    var gramsMap = c.gramsMap && typeof c.gramsMap === 'object' ? c.gramsMap : {};
    var partsOn = c.partsOn !== false;
    var openPart = String(c.openPart || '');
    var h = '';
    for (var i = 0; i < rows.length; i++) {
      var it = rows[i];
      var isWater = onTrailCategory(it) === 'water';
      var unitsTotal = isWater ? 0 : onTrailRowUnits(it);
      var unitsDone = unitsTotal > 0 ? Math.max(0, Math.round(Number(unitsMap[it.name]) || 0)) : 0;
      var countable = unitsTotal > 0;
      // A WEIGHED ROW ("Pet Food 0.04kg"): its part is grams, the third kind of
      // amount this dialog knows (user request 2026-12-04).
      var gramsTotal = (isWater || countable) ? 0 : onTrailGrams(it.name);
      var gramsDone = gramsTotal > 0 ? Math.max(0, Math.round(Number(gramsMap[it.name]) || 0)) : 0;
      var complete = _rowDone(it, day, progress, unitsMap, gramsMap);
      var owedL = isWater ? onTrailLitres(it.name) : 0;
      var drunkL = owedL > 0 ? Math.max(0, Number(progress[it.name]) || 0) : 0;
      var hasAmount = countable || owedL > 0 || gramsTotal > 0;
      // A PARTS DOOR BELONGS TO A BOTTLE AND A TAB COUNT, not to a meal (user
      // request 2026-12-04: "remove [the meal's parts button]"). A meal's own
      // row press logs its serving, so a second door beside it was the same act
      // said twice; a bottle's millilitres and a tab count still need their own.
      var partsRow = hasAmount && !complete
        && (isWater || gramsTotal > 0 || onTrailCategory(it) === 'electrolytes');
      var partOpen = partsOn && partsRow && !!openPart && openPart === it.name;
      // A CONSUMED ROW SAYS IT TAKES BACK, because that is all its press can do
      // now (user report 2026-12-04: "this item is consumed, but it should be
      // disabled if I don't have more"). Its parts door goes with it: there is no
      // more of the plan to log, so the only control left is the row's own undo.
      var aria = (complete
        ? _t('widget.hydration.onTrailUndoAria', 'Take back {name}')
        : _t('widget.hydration.onTrailLogAria', 'Log {name} as consumed today'))
        .replace('{name}', it.name);
      var ariaFull = (complete ? '\u2713 ' : '') + aria;
      // Past the plan is a FACT, not an error — neither figure is capped.
      var overPlan = countable ? unitsDone > unitsTotal : drunkL > owedL;
      var progClass = 'htot-prog' + (overPlan ? ' htot-prog--over' : '');
      var progTitle = overPlan
        ? ' title="' + _esc(_t('widget.hydration.onTrailOverPlan', 'Past the plan')) + '"'
        : '';
      // The row states the figure ONCE: units for a counted row (tabs,
      // servings), litres for a bottle — the figure it really drank, never
      // capped back to the plan.
      // WHAT IS LEFT, NOT WHAT IS DONE (user request 2026-12-04: "it should say
      // 1/2 remaining — we don't eat both at the same time"). One press takes a
      // serving, so the row states how many of the pick are still to eat; a
      // plain `1 / 2` left the reader guessing which way round it was. Past the
      // plan the pair stays, because "-1 left" states nothing.
      var leftUnits = countable ? unitsTotal - unitsDone : 0;
      var progTxt = countable && unitsDone > 0
        ? (overPlan
            ? String(unitsDone) + ' / ' + String(unitsTotal)
            : (leftUnits > 0
                ? _t('widget.hydration.onTrailUnitsLeft', '{n} left').replace('{n}', String(leftUnits))
                : ''))
        : (isWater && drunkL > 0
            ? _fmt(drunkL) + ' / ' + _fmt(owedL) + ' L'
            : (gramsTotal > 0 && gramsDone > 0
                ? String(gramsDone) + ' / ' + String(gramsTotal) + ' g'
                : ''));
      var progressTxt = progTxt
        ? '<span class="' + progClass + '" data-htot-prog="' + _esc(it.name) + '"' + progTitle + '>'
            + _esc(progTxt) + '</span>'
        : '';
      // A SPENT ROW'S WHOLE FACE IS DIMMED (user request 2026-12-04: "dim a
      // spent row's whole face so it reads as finished, not just closed to
      // more"). The press stays live — it is the take-back — but the row no
      // longer looks like something to eat.
      var spent = complete && hasAmount;
      h += '<div class="htot-row' + (spent ? ' is-spent' : '') + '">'
        + '<button type="button" class="htot-log" data-htot-log="' + _esc(it.name) + '"'
          + ' aria-pressed="' + (complete ? 'true' : 'false') + '"'
          + ' aria-label="' + _esc(ariaFull) + '">'
          + '<span class="htot-tick" aria-hidden="true">' + (complete ? _checkIconHtml() : '') + '</span>'
          + '<span class="htot-row-ico" aria-hidden="true">' + _esc(_rowIcon(it)) + '</span>'
          + '<span class="htot-name">' + _esc(it.name) + '</span>'
          // HOW MANY THE PLAN PICKED (user request 2026-12-04: "do we support
          // multi units? perhaps we packed 2 chocolate milk & dried banana, it
          // doesn't say how many"). Two servings are a ×2 chip; once one is
          // logged the progress pill states 1 / 2 instead, so the row never
          // prints the count twice.
          // …and never beside a name that already states the count: an
          // "Electrolyte Tabs x7" row would have read "x7 … ×7" (user report
          // 2026-12-05).
          // THE BADGE RIDES EVERY COUNTED ROW (user request 2026-12-12: "here we
          // have a ×2 badge in yellow; we need the same for Electrolyte Tabs
          // x5"). The name stating "×5" is the row's name, not a second print of
          // the badge: the badge is the plan's count, in the same yellow.
          + (countable && unitsTotal > 1 && !(unitsDone > 0)
            ? '<span class="htot-qty" title="' + _esc(_t('widget.hydration.onTrailQtyAria', 'Picked {n} times')
              .replace('{n}', String(unitsTotal))) + '">'
              + _esc('\u00d7' + unitsTotal) + '</span>'
            : '')
          + progressTxt
        + '</button>'
        + (it.isMeal
          ? '<button type="button" class="htot-cook" data-htot-cook="' + _esc(it.name) + '"'
            + ' aria-label="' + _esc(_t('widget.hydration.onTrailCookAria', 'Show the step-by-step for {name}')
              .replace('{name}', it.name)) + '"'
            + ' title="' + _esc(_t('widget.hydration.onTrailCook', 'Step by step')) + '">'
            + '<span class="htot-cook-ico" aria-hidden="true">' + _cookIconHtml() + '</span></button>'
          : '')
        // NO PARTS DOOR ON A ROW (user request 2026-12-12: "we don't need [the
        // part button]"). It sat on the tabs row and opened the MILLILITRE
        // chooser — a tab has no litres. The row press is the serving, and the
        // water card keeps its own amount row.
      + '</div>';
      // A BOTTLE IS TAKEN IN MILLILITRES, not in halves (user request
      // 2026-12-03: 400 ml out of a litre is neither its quarter nor half).
      if (partOpen && isWater) h += _mlPartsRowHtml(it.name, owedL);
      if (partOpen && gramsTotal > 0) {
        // A WEIGHED PORTION IS TAKEN IN GRAMS: half the pouch, or the grams
        // actually eaten, in the same row shape the bottle's millilitres use.
        h += '<div class="htot-partrow" data-htot-gramrow="' + _esc(it.name) + '">'
          + '<input type="number" inputmode="decimal" min="0" step="5"'
          + ' class="htot-ml-input" data-htot-g-input="' + _esc(it.name) + '"'
          + ' aria-label="' + _esc(_t('widget.hydration.onTrailGramsAria', 'How many grams of {name} you used')
            .replace('{name}', it.name)) + '"'
          + ' placeholder="g">';
        var gramAmounts = onTrailGramAmounts(gramsTotal);
        for (var gq = 0; gq < gramAmounts.length; gq++) {
          h += '<button type="button" class="htot-ml-chip"'
            + ' data-htot-gram-chip="' + _esc(it.name) + '"'
            + ' data-htot-grams="' + gramAmounts[gq] + '"'
            + ' aria-label="' + _esc(_t('widget.hydration.onTrailGramsChipAria', 'Log {n} g of {name}')
              .replace('{n}', String(gramAmounts[gq])).replace('{name}', it.name)) + '">'
            + _esc(String(gramAmounts[gq]) + ' g') + '</button>';
        }
        h += '<button type="button" class="htot-ml-go"'
          + ' data-htot-g-go="' + _esc(it.name) + '">'
          + _esc(_t('widget.hydration.onTrailMlGo', 'Log')) + '</button></div>';
      }
      if (partOpen && countable) {
        var unitAmounts = onTrailUnitAmounts(unitsTotal);
        if (unitAmounts.length) {
          h += '<div class="htot-partrow" data-htot-partrow="' + _esc(it.name) + '">';
          for (var up = 0; up < unitAmounts.length; up++) {
            var un = unitAmounts[up];
            h += '<button type="button" class="htot-part-chip" data-htot-part-log="' + _esc(it.name) + '"'
              + ' data-htot-units="' + un + '"'
              + ' aria-label="' + _esc(_t('widget.hydration.onTrailUnitsAria', 'Log {n} of {name}')
                .replace('{n}', String(un)).replace('{name}', it.name)) + '">'
              + _esc('\u00d7' + un) + '</button>';
          }
          h += '</div>';
        }
    }
    }

    return h;
  }

  /**
   * IS THIS ROW LOGGED? One rule for the row, its progress pill and its
   * group's count — the same three used to answer it separately.
   */
  function _rowDone(it, day, progress, unitsMap, gramsMap) {
    var isWater = onTrailCategory(it) === 'water';
    var unitsTotal = isWater ? 0 : onTrailRowUnits(it);
    var unitsDone = unitsTotal > 0 ? Math.max(0, Math.round(Number(unitsMap[it.name]) || 0)) : 0;
    var totalL = isWater ? onTrailLitres(it.name) : 0;
    var drunkL = isWater ? Math.max(0, Number(progress[it.name]) || 0) : 0;
    var gramsTotal = (isWater || unitsTotal > 0) ? 0 : onTrailGrams(it.name);
    var gramsDone = gramsTotal > 0
      ? Math.max(0, Math.round(Number((gramsMap || {})[it.name]) || 0)) : 0;
    return _flagOn(day, it.name)
      || (totalL > 0 && drunkL >= totalL - 1e-9)
      || (unitsTotal > 0 && unitsDone >= unitsTotal)
      || (gramsTotal > 0 && gramsDone >= gramsTotal);
  }

  /**
   * THE LEG A CALLER OPENED THIS LEDGER FOR.
   *
   * The water card's resupply row states a leg's shortfall and, pressed, opens
   * this ledger on that leg (user request 2026-12-06, build step 1). The ledger
   * logs the DAY, not the leg, so the leg is stated as the reason the walker is
   * here — the same figures the row carried, escaped as one plain sentence —
   * above the water supply, which is the block the press focuses.
   *
   * No shortfall → no banner: a leg note with nothing in it would be a warning
   * about nothing.
   */
  function onTrailLegNoteHtml(leg) {
    if (!leg || typeof leg !== 'object') return '';
    var water = Math.max(0, Number(leg.waterShortfallL) || 0);
    var food = Math.max(0, Number(leg.foodShortfallKg) || 0);
    if (!(water > 0) && !(food > 0)) return '';
    var items = [];
    if (water > 0) items.push(_t('widget.hydration.resupplyLegWater', '{n}L water').replace('{n}', water.toFixed(1)));
    if (food > 0) items.push(_t('widget.hydration.resupplyLegFood', '{n}kg food').replace('{n}', food.toFixed(2)));
    var n = Number(leg.leg) || 0;
    var days = Number(leg.days) || 0;
    var stop = String(leg.stop || '').trim();
    var txt = stop
      ? _t('widget.hydration.onTrailLegNote', 'Leg {n} · {days} d to {stop} — gather {items} before you get there')
        .replace('{n}', String(n)).replace('{days}', String(days))
        .replace('{stop}', stop).replace('{items}', items.join(' · '))
      : _t('widget.hydration.onTrailLegNoteNoStop', 'Leg {n} · {days} d — gather {items} before you get there')
        .replace('{n}', String(n)).replace('{days}', String(days))
        .replace('{items}', items.join(' · '));
    return '<div class="htot-legnote" data-htot-legnote="1" role="note">'
      + '<span aria-hidden="true">\u26A0\uFE0F</span>'
      + '<span>' + _esc(txt) + '</span>'
      + '</div>';
  }

  /**
   * The dialog's body — ONE card per thing you can log, ONE tap each.
   *
   * It used to state the same facts three or four times: a pair of plan bars
   * repeated what the water card and the meal rows said, the supply sentence
   * recounted the carry, and the water rows repeated the water card. A two
   * hour trip therefore read as a wall of numbers with its real actions
   * buried in it (user request 2026-12-03: "redo completely the layout … it
   * shows duplicated info … as simple as possible while being very visual").
   *
   * Now the day's water is ONE card, and every other item is ONE big row:
   * tap it to log it, tap it again to take it back. The only numbers left
   * are the ones the press changes.
   *
   * opts.progress: { [row name]: litres logged today } (from the intake log)
   * opts.openPart: the row whose part chips are open, if any
   */
  function onTrailBodyHtml(items, state, opts) {
    var options = opts && typeof opts === 'object' ? opts : {};
    var progress = options.progress && typeof options.progress === 'object' ? options.progress : {};
    var unitsMap = options.units && typeof options.units === 'object' ? options.units : {};
    var gramsMap = options.grams && typeof options.grams === 'object' ? options.grams : {};
    var trip = options.trip && typeof options.trip === 'object' ? options.trip : null;
    var days = Array.isArray(options.days) ? options.days : [];
    var dayLabel = String(options.dayLabel || '') || _t('widget.hydration.onTrailToday', 'Today');
    // Parts (millilitres, units) belong to the day the intake log can attribute:
    // TODAY. Another day of the trip can be marked done or not done.
    var partsOn = options.parts !== false;
    var openPart = String(options.openPart || '');
    var groups = onTrailGroups(items);
    var day = state && typeof state === 'object' ? state : {};
    var totals = onTrailTotals(items, state, progress);

    // The list is the MEALS, FOOD and ELECTROLYTES: water is its own card, so
    // a bottle is not a row beside the card that already states it.
    var listed = [];
    var renderedTotal = 0;
    var waterRows = groups.water || [];
    // The water card's rows are the plan's water rows — the SAME rows the list
    // would render, so a bottle keeps its tick, its millilitre field and its
    // parts, in the card that owns the water.
    for (var g0 = 0; g0 < _GROUP_ORDER.length; g0++) {
      var k0 = _GROUP_ORDER[g0];
      if (k0 === 'water') continue;
      var r0 = groups[k0] || [];
      if (!r0.length) continue;
      var d0 = 0;
      for (var j0 = 0; j0 < r0.length; j0++) {
        if (_rowDone(r0[j0], day, progress, unitsMap, gramsMap)) d0++;
      }
      listed.push({ key: k0, rows: r0, done: d0 });
      renderedTotal += r0.length;
    }
    renderedTotal += waterRows.length;

    var h = '<div class="htot" data-htot-body="1">';
    // THE DAY, AND NOTHING ELSE (user request 2026-12-04: "remove [the] '0 of 4
    // logged'"). The running total beside the day restated what every group's
    // own count, every row's tick and the supply card already say.
    h += '<div class="htot-head">'
      + '<span class="htot-day">' + _esc(dayLabel) + '</span>'
      + '</div>';

    // WHY THIS LEDGER OPENED: a resupply row named a leg and its shortfall, and
    // the same sentence is stated here (above the water card the press focuses).
    h += onTrailLegNoteHtml(options.leg);

    // A multi-day trip switches the day it logs here (user request 2026-11-18):
    // one press per day, the chosen one stated, today marked as today.
    if (days.length > 1) {
      h += '<div class="htot-days" role="group" data-htot-days="1" aria-label="'
        + _esc(_t('widget.hydration.onTrailDaysAria', 'Trip days')) + '">';
      for (var di = 0; di < days.length; di++) {
        var dd = days[di] || {};
        var dLabel = String(dd.label || dd.iso || '');
        h += '<button type="button" class="htot-day-btn' + (dd.selected ? ' is-on' : '') + '"'
          + ' data-htot-day="' + _esc(dd.iso) + '"'
          + (dd.selected ? ' aria-current="true"' : '')
          + ' aria-label="' + _esc(_t('widget.hydration.onTrailDayAria', 'Log for {day}')
            .replace('{day}', dLabel)) + '">'
          + _esc(dLabel)
          + (dd.today ? '<span class="htot-day-now" aria-hidden="true">\u2022</span>' : '')
        + '</button>';
      }
      h += '</div>';
    }

    // THE DAY'S WATER: one card, first, because it is what runs out first.
    // It carries the water ROWS too, so the plan states one water surface.
    if (waterRows.length || (options.supply && typeof options.supply === 'object')) {
      // The ROWS travel, not pre-rendered HTML: with one bottle the card folds
      // its tick and its millilitres door in (see `onTrailSupplyHtml`), and only
      // a second row needs a list of its own.
      h += onTrailSupplyHtml(options.supply, waterRows,
        totals.waterTotalL, totals.waterLoggedL,
        { day: day, progress: progress, unitsMap: unitsMap, gramsMap: gramsMap,
          partsOn: partsOn, openPart: openPart, cookWaterL: options.cookWaterL });
    }

    // The whole trip, under the day being logged: a multi-day plan states its
    // total here instead of hiding it behind one day at a time. A day trip has
    // nothing to add — its day IS the trip, and that row was a repeat.
    if (days.length > 1) h += onTrailTripHtml(trip);

    if (!items || !items.length || (!renderedTotal && !options.supply)) {
      h += '<div class="htot-empty" role="status">'
        + _esc(_t('widget.hydration.onTrailEmpty', 'Nothing to log yet — pick meals in the planner and your water carries will appear here.'))
        + '</div>';
      return h + '</div>';
    }

    for (var g = 0; g < listed.length; g++) {
      var grp = listed[g];
      var key = grp.key;
      var rows = grp.rows;
      h += '<div class="htot-group" data-htot-group="' + _esc(key) + '">'
        + '<div class="htot-group-head"><span aria-hidden="true">' + GROUP_ICON[key] + '</span> '
          + _esc(_t(GROUP_LABEL[key][0], GROUP_LABEL[key][1]))
          + '<span class="htot-group-count">'
          + _esc(_t('widget.hydration.onTrailGroupEaten', '{done} of {total} eaten')
            .replace('{done}', String(grp.done)).replace('{total}', String(rows.length)))
          + '</span></div>';
      // WHAT IS LEFT COMES FIRST (user request 2026-12-12: finished rows sat
      // between the open ones). A walker scans for what is still to eat, so a
      // spent row sinks — and keeps its order inside each half.
      rows = _openRowsFirst(rows, day, {
        progress: progress, unitsMap: unitsMap, gramsMap: gramsMap
      });
      h += _rowsHtml(rows, {
        day: day, progress: progress, unitsMap: unitsMap, gramsMap: gramsMap,
        partsOn: partsOn, openPart: openPart
      });
      h += '</div>';
    }

    return h + '</div>';
  }

  /**
   * The shell the dialog swaps its list for when a meal's 👣 is pressed (user
   * request 2026-11-18: "when the user taps … let us embed it here … and the user
   * can cancel or go back then I will see the normal dialog again"). The steps
   * themselves are the PANEL's (`mountCookGuide`), rendered into the host, so the
   * dialog never carries a second copy of the recipe reading.
   */
  function onTrailGuideHtml(name) {
    var nm = String(name || '');
    var back = _t('widget.hydration.onTrailBack', 'Back to the list');
    return '<div class="htot-guide" data-htot-guide="1">'
      + '<div class="htot-guide-head">'
        + '<button type="button" class="htot-guide-back" data-htot-guide-back="1"'
          + ' aria-label="' + _esc(back) + '">'
          + '<span aria-hidden="true">‹</span> ' + _esc(back)
        + '</button>'
        + '<span class="htot-guide-name" title="' + _esc(nm) + '">' + _esc(nm) + '</span>'
      + '</div>'
      + '<div class="htot-guide-host" data-htot-guide-host="1"></div>'
    + '</div>';
  }

  /**
   * Special state when the trip has not started yet: nothing can be logged until
   * the trip actually begins (deployment alone is not a start).
   */
  function onTrailNotStartedHtml() {
    var title = _t('widget.hydration.onTrailNotStartedTitle', 'Trip not started yet');
    var body = _t(
      'widget.hydration.onTrailNotStartedBody',
      'Start your trip to log what you eat and drink on trail. Logging isn\'t available before your trip begins.'
    );
    return '<div class="htot htot--not-started" data-htot-body="1" data-htot-not-started="1">'
      + '<div class="htot-not-started" role="status">'
        + '<span class="htot-not-started-ico" aria-hidden="true">⏳</span>'
        + '<p class="htot-not-started-title">' + _esc(title) + '</p>'
        + '<p class="htot-not-started-body">' + _esc(body) + '</p>'
      + '</div>'
    + '</div>';
  }

  /**
   * The dialog's styles. ONE card per thing you log: the water card first
   * (the amount that runs out), then a card per group. Rows are big enough to
   * hit on a trail with one hand (56px), the tick is the state, and the only
   * numbers on screen are the ones a press changes (user request 2026-12-03:
   * "as simple as possible while being very visual").
   */
  function onTrailCss() {
    return ''
      + '.gconfirm-message .htot{text-align:left}'
      // ONE SCROLL VIEW FOR THE WHOLE CARD (user request 2026-12-04: "we need
      // some scroll view"). The compact confirm card has no viewport cap: the
      // list's own 64vh window plus the icon, title and Done button is taller
      // than a phone screen, so the bottom of the log — and the button that
      // closes it — fell off the edge with nothing to scroll. The card that
      // carries this log is now capped to the viewport and scrolls its body,
      // and the list inside it stops scrolling on its own so there is exactly
      // one scrollbar instead of a nested pair.
      + '.gconfirm-card:has(.htot){max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}'
      + '.gconfirm-card:has(.htot) .htot{max-height:none;overflow:visible}'
      // A card at the top or the bottom of the scroller used to sit flush against
      // the cut edge (user request 2026-12-04: "add top and bottom gap"), so the
      // list now carries breathing room above its first card and below its last.
      + '.htot{display:flex;flex-direction:column;gap:10px;max-height:min(64vh,560px);overflow:auto;padding:8px 2px 10px;text-align:left}'
      + '.htot-head{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--text-secondary,#94a3b8);font:800 11px/1.3 Inter,system-ui,sans-serif;letter-spacing:.3px;text-transform:uppercase}'
      // THE WATER CARD: one value, one bar, two presses.
      + '.htot-supply{display:grid;gap:9px;padding:12px;border-radius:14px;border:1px solid rgba(56,189,248,.32);background:linear-gradient(180deg,rgba(56,189,248,.14),rgba(56,189,248,.04))}'
      // THE LEG THE CLOCK OPENED FOR: the same amber the resupply block wears,
      // so the two surfaces state one shortfall in one colour.
      + '.htot-legnote{display:flex;align-items:flex-start;gap:6px;padding:7px 9px;border-radius:9px;border:1px solid rgba(251,191,36,.22);background:rgba(251,191,36,.1);color:#fde68a;font:600 10.5px/1.4 Inter,system-ui,sans-serif}'
      + '.htot-legnote span:last-child{min-width:0}'
      + '.htot-group.is-focus,.htot-supply.is-focus{box-shadow:inset 0 0 0 2px rgba(56,189,248,.6)}'
      + '.htot-supply-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px}'
      + '.htot-supply-head{display:flex;align-items:center;gap:6px;color:#7dd3fc;font:850 11.5px/1.2 Inter,system-ui,sans-serif;letter-spacing:.5px;text-transform:uppercase}'
      + '.htot-supply-val{color:#e0f2fe;font:900 17px/1.1 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}'
      + '.htot-supply-val--over{color:#fbbf24}'
      + '.htot-supply-sub{color:rgba(224,242,254,.72);font:700 10.5px/1.35 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}'
      // The stove's share of the carry: same weight as the sub-line, on its own
      // row, so "2 L left" and "0.3 L is for dinner" are not read as one figure.
      // THE GAP THE WALKER MUST PICK UP, in the resupply block's amber: what the
      // trip needs beyond the bag is an act, not a share.
      + '.htot-supply-gather{display:flex;gap:6px;align-items:baseline;padding:6px 9px;border-radius:9px;border:1px solid rgba(251,191,36,.24);background:rgba(251,191,36,.08);color:#fde68a;font:700 10.5px/1.35 Inter,system-ui,sans-serif}'
      + '.htot-supply-cook{display:flex;gap:6px;align-items:baseline;margin-top:4px;color:rgba(253,224,71,.92);font:700 10.5px/1.35 Inter,system-ui,sans-serif}'
      + '.htot-track{height:9px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden}'
      + '.htot-fill{display:block;height:100%;width:var(--htot-pct,0%);border-radius:inherit;background:linear-gradient(90deg,#38bdf8,#60a5fa);transition:width .25s ease}'
      + '.htot-fill--trip{background:linear-gradient(90deg,#fbbf24,#f97316)}'
      + '.htot-supply-acts{display:grid;grid-template-columns:1fr 1fr;gap:8px}'
      // ONE BOTTLE, ONE COMPONENT (user request 2026-12-04): the row's tick rides
      // the card's head and its parts door sits beside the found/drunk presses,
      // so a single bottle is not stated twice on one screen.
      + '.htot-supply-check{display:inline-flex;align-items:center;justify-content:center;align-self:center;width:40px;height:40px;min-height:40px;margin:-6px -4px -6px 0;padding:0;border-radius:12px;border:1px solid rgba(125,211,252,.32);background:rgba(255,255,255,.05);color:#bae6fd;cursor:pointer;transition:background .15s ease,border-color .15s ease}'
      + '.htot-supply-check.is-on{border-color:rgba(52,211,153,.6);background:rgba(52,211,153,.2);color:#a7f3d0}'
      + '.htot-supply-check:focus-visible{outline:2px solid #38bdf8;outline-offset:2px}'
      + '.htot-supply-acts--part{grid-template-columns:1fr 1fr auto}'
      + '.htot-supply-btn--part{width:52px;padding:0;border-color:rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#e2e8f0}'
      + '.htot-supply-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:52px;padding:0 10px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#e2e8f0;font:850 12.5px/1.1 Inter,system-ui,sans-serif;cursor:pointer;transition:background .15s ease,border-color .15s ease}'
      + '.htot-supply-btn--in{border-color:rgba(52,211,153,.5);background:rgba(52,211,153,.16);color:#a7f3d0}'
      + '.htot-supply-btn--in:hover{background:rgba(52,211,153,.26);border-color:rgba(52,211,153,.75)}'
      + '.htot-supply-btn--out{border-color:rgba(251,191,36,.45);background:rgba(251,191,36,.14);color:#fde68a}'
      + '.htot-supply-btn--out:hover{background:rgba(251,191,36,.24);border-color:rgba(251,191,36,.7)}'
      + '.htot-supply-btn:focus-visible,.htot-supply-undo:focus-visible{outline:2px solid #38bdf8;outline-offset:2px}'
      + '.htot-reply{margin:2px 0 0;color:#6ee7b7;font:800 10.5px/1.35 Inter,system-ui,sans-serif;text-align:left}'
      + '.htot-reply:empty{display:none}'
      // ONE GROUP CARD: its own header states how many of its rows are done.
      + '.htot-group{display:grid;gap:9px;padding:13px 12px;border-radius:14px;border:1px solid rgba(255,255,255,.08);background:linear-gradient(180deg,rgba(255,255,255,.045),rgba(255,255,255,.015))}'
      + '.htot-group-head{display:flex;align-items:center;gap:6px;color:var(--text-secondary,#94a3b8);font:850 10.5px/1.2 Inter,system-ui,sans-serif;letter-spacing:.7px;text-transform:uppercase}'
      // The footer's Undo: a quiet press beside Done, on the same 44 px row.
      + '.htot-undo{margin-right:auto;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid rgba(148,163,184,.35);background:transparent;color:#cbd5e1;font:800 12.5px/1 Inter,system-ui,sans-serif;cursor:pointer}'
      + '.htot-undo:hover,.htot-undo:focus-visible{background:rgba(148,163,184,.14);color:#f1f5f9}'
      + '.htot-group-count{margin-left:auto;color:#cbd5e1;font:800 10.5px/1.2 Inter,system-ui,sans-serif;letter-spacing:0;text-transform:none;font-variant-numeric:tabular-nums;white-space:nowrap}'
      + '.htot-row{display:flex;align-items:stretch;gap:8px}'
      + '.htot-row.is-focus{background:rgba(56,189,248,0.1);border-radius:12px;box-shadow:inset 0 0 0 1px rgba(56,189,248,0.55)}'
      + '.htot-log{flex:1;display:flex;align-items:center;gap:10px;min-height:56px;min-width:0;padding:8px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:#cbd5e1;font:750 12.5px/1.3 Inter,system-ui,sans-serif;text-align:left;cursor:pointer;transition:background .15s ease,border-color .15s ease,color .15s ease}'
      + '.htot-log:hover{background:rgba(255,255,255,.08)}'
      + '.htot-log:focus-visible,.htot-cook:focus-visible,.htot-part:focus-visible,.htot-part-chip:focus-visible,.htot-ml-chip:focus-visible,.htot-ml-go:focus-visible,.htot-ml-input:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
      + '.htot-log[aria-pressed="true"]{background:rgba(16,185,129,.16);border-color:rgba(16,185,129,.5);color:#d1fae5}'
      + '.htot-row.is-spent .htot-log{opacity:.66}'
      + '.htot-row.is-spent .htot-log:hover{opacity:.85}'
      + '.htot-row.is-spent .htot-log:focus-visible{opacity:1}'
      + '.htot-row.is-spent .htot-cook{opacity:.55}'
      + '.htot-tick{flex:0 0 26px;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;border:2px solid rgba(255,255,255,.28);font-size:14px;font-weight:900;line-height:1}'
      + '.htot-log[aria-pressed="true"] .htot-tick{background:#10b981;border-color:#10b981;color:#04231b}'
      // A CONSUMED ROW IS STRUCK, not only ticked (user request 2026-12-04:
      // "tapping here should remove or at least strike out this — strike out is
      // a better option"). The tick says done, the strike says the serving is
      // gone; the row stays in place so it can be taken back.
      + '.htot-log[aria-pressed="true"] .htot-name{text-decoration:line-through;text-decoration-thickness:1.5px;text-decoration-color:rgba(16,185,129,.9);color:#a7f3d0}'
      + '.htot-row-ico{flex:0 0 auto;font-size:20px;line-height:1}'
      + '.htot-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800}'
      + '.htot-qty{flex:0 0 auto;display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:999px;border:1px solid rgba(251,191,36,.45);background:rgba(251,191,36,.14);color:#fde68a;font:850 11px/1 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}'
      + '.htot-tick .ul-ico-svg{width:15px;height:15px}'
      + '.htot-prog{flex:0 0 auto;padding:3px 8px;border-radius:999px;border:1px solid rgba(125,211,252,.3);background:rgba(56,189,248,.12);color:#7dd3fc;font:800 11px/1.2 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}'
      // Past the plan is stated, not corrected: amber says the figure ran over
      // the carry or the serving count, and it stays a real datum either way.
      + '.htot-prog--over{color:#fbbf24;border-color:rgba(251,191,36,.4);background:rgba(251,191,36,.12)}'
      + '.htot-cook,.htot-part{flex:0 0 auto;width:48px;min-height:56px;display:inline-flex;align-items:center;justify-content:center;border-radius:12px;font-size:17px;line-height:1;cursor:pointer}'
      + '.htot-cook{width:48px;min-height:56px;border:1px solid rgba(251,146,60,.32);background:rgba(251,146,60,.09);color:#fdba74}'
      + '.htot-cook-ico{display:inline-flex;align-items:center}'
      + '.htot-cook .ul-ico-svg{width:18px;height:18px}'
      + '.htot-cook:hover{background:rgba(251,146,60,.18);border-color:rgba(251,146,60,.55)}'
      + '.htot-part{border:1px solid rgba(56,189,248,.32);background:rgba(56,189,248,.08);color:#7dd3fc}'
      + '.htot-part-ico{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;font-size:18px}'
      + '.htot-part:hover,.htot-part[aria-expanded="true"]{background:rgba(56,189,248,.2);border-color:rgba(56,189,248,.6);color:#bae6fd}'
      + '.htot-partrow{display:flex;gap:6px;flex-wrap:wrap;margin:-2px 0 2px 10px}'
      + '.htot-part-chip{flex:1 1 auto;min-height:44px;padding:6px 10px;border-radius:10px;border:1px solid rgba(56,189,248,.28);background:rgba(56,189,248,.07);color:#bae6fd;font:800 11px/1.2 Inter,system-ui,sans-serif;cursor:pointer}'
      + '.htot-part-chip:hover{background:rgba(56,189,248,.18);border-color:rgba(56,189,248,.5)}'
      + '.htot-part-custom{display:flex;gap:6px;flex:1 1 auto;min-width:0}'
      + '.htot-ml-input{flex:1 1 64px;min-width:0;min-height:44px;padding:6px 8px;border-radius:10px;border:1px solid rgba(56,189,248,.28);background:rgba(2,6,23,.55);color:#e0f2fe;font:800 11px/1.2 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}'
      + '.htot-ml-input::placeholder{color:rgba(148,163,184,.75);font-weight:700}'
      + '.htot-ml-go{flex:0 0 auto;padding:6px 10px;min-height:44px}'
      + '.htot-ml-chip{flex:1 1 0;min-height:44px;min-width:0;padding:4px 6px;border-radius:10px;text-align:center;font:800 11px/1.2 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;cursor:pointer}'
      + '.htot-ml-chip--out{border:1px solid rgba(251,191,36,.35);background:rgba(251,191,36,.1);color:#fde68a}'
      + '.htot-ml-chip--out:hover{background:rgba(251,191,36,.18);border-color:rgba(251,191,36,.55)}'
      + '.htot-ml-chip--in{border:1px solid rgba(16,185,129,.38);background:rgba(16,185,129,.12);color:#6ee7b7}'
      + '.htot-ml-chip--in:hover{background:rgba(16,185,129,.2);border-color:rgba(16,185,129,.6)}'
      + '.htot-partrow-lbl{flex:0 0 auto;font:800 8.5px/1 Inter,system-ui,sans-serif;letter-spacing:.6px;text-transform:uppercase;color:var(--text-tertiary,#64748b)}'
      + '.htot-partrow-sep{flex:0 0 1px;align-self:stretch;margin:2px 1px;background:rgba(255,255,255,.14)}'
      + '.htot-delta{display:inline-flex;align-items:center;margin-left:6px;padding:2px 7px;border-radius:999px;font:800 10px/1.3 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}'
      + '.htot-delta--out{background:rgba(251,191,36,.14);border:1px solid rgba(251,191,36,.35);color:#fde68a}'
      + '.htot-delta--in{background:rgba(16,185,129,.15);border:1px solid rgba(16,185,129,.4);color:#6ee7b7}'
      + '.htot-ml-chip:hover{background:rgba(56,189,248,.2)}'
      + '.htot-water-rows{display:flex;flex-direction:column;gap:8px;margin-top:12px;padding-top:12px;border-top:1px solid rgba(148,163,184,.16)}'
      + '.htot-empty{padding:14px;border:1px dashed rgba(255,255,255,.14);border-radius:12px;color:var(--text-secondary,#94a3b8);font:600 11.5px/1.5 Inter,system-ui,sans-serif}'
      + '.htot-guide{display:flex;flex-direction:column;gap:10px;max-height:min(60vh,520px);overflow-y:auto;overflow-x:hidden;text-align:left;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}'
      // NO SIBLING HIDING (user report 2026-12-12: "disappears after we go back
      // when we were showing the step by step"). The guide replaced the list and
      // a leftover guide node kept these `~` rules matching, so Back returned to
      // a card with the groups hidden. The guide owns its own scroll; the list is
      // replaced, never hidden by a selector. */
      + '.htot-guide-head{display:flex;align-items:center;gap:8px}'
      + '.htot-guide-back{flex:0 0 auto;min-height:44px;min-width:44px;padding:8px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:var(--text-secondary,#94a3b8);font:800 11px/1.2 Inter,system-ui,sans-serif;cursor:pointer}'
      + '.htot-guide-back:hover{background:rgba(255,255,255,.09);color:#e2e8f0}'
      + '.htot-guide-back:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
      + '.htot-guide-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#e2e8f0;font:800 11.5px/1.3 Inter,system-ui,sans-serif}'
      + '.htot-guide .hnp-cook{text-align:left}'
      + '.htot-trip{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:3px 8px;margin-top:2px;padding:8px 12px;border-radius:12px;border:1px solid rgba(251,191,36,.24);background:rgba(251,191,36,.07)}'
      + '.htot-trip-lbl{color:#fcd34d;font:850 10px/1.2 Inter,system-ui,sans-serif;letter-spacing:.6px;text-transform:uppercase}'
      + '.htot-trip-val{color:#fde68a;font:800 11px/1.2 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}'
      + '.htot-trip .htot-track{grid-column:1/-1}'
      + '.htot-days{display:flex;gap:6px;overflow-x:auto;padding:2px 0;scrollbar-width:thin}'
      + '.htot-day-btn{flex:0 0 auto;display:inline-flex;align-items:center;gap:4px;min-height:44px;padding:8px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03);color:var(--text-secondary,#94a3b8);font:800 10.5px/1.2 Inter,system-ui,sans-serif;white-space:nowrap;cursor:pointer}'
      + '.htot-day-btn:hover{background:rgba(255,255,255,.08);color:#e2e8f0}'
      + '.htot-day-btn[aria-current="true"]{background:rgba(6,182,212,.16);border-color:rgba(6,182,212,.5);color:#a5f3fc}'
      + '.htot-day-btn:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
      + '.htot-day-now{width:5px;height:5px;border-radius:50%;background:#6ee7b7}'
      + '.htot--not-started{align-items:center;justify-content:center;min-height:120px}'
      + '.htot-not-started{display:flex;flex-direction:column;align-items:center;gap:8px;padding:14px 8px;text-align:center}'
      + '.htot-not-started-ico{font-size:28px;line-height:1}'
      + '.htot-not-started-title{margin:0;font:800 13px/1.35 Inter,system-ui,sans-serif;color:var(--text-primary,#f8fafc)}'
      + '.htot-not-started-body{margin:0;max-width:30ch;font:600 12px/1.5 Inter,system-ui,sans-serif;color:var(--text-secondary,#94a3b8)}'
      + '@media (prefers-reduced-motion:reduce){.htot-fill{transition:none}}';
  }

  function _ensureCss() {
    try {
      var doc = typeof document !== 'undefined' ? document : null;
      if (!doc || !doc.head) return;
      if (doc.getElementById(CSS_ID)) return;
      var style = doc.createElement('style');
      style.id = CSS_ID;
      style.textContent = onTrailCss();
      doc.head.appendChild(style);
    } catch (_) { /* a host without head styling still renders the list */ }
  }

  // ── The data seams ────────────────────────────────────────────────────────
  // Rows: the planner's own list (the consumption card groups them the same
  // way). A page without the panel has no plan to log, so the dialog says so
  // rather than inventing a list.
  function _itemsFor(day) {
    try {
      var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
      if (panel && typeof panel.itemsFor === 'function') return panel.itemsFor(day || todayISO()) || [];
    } catch (_) {}
    return [];
  }

  /** Today's plan rows — the day the log can attribute an amount to. */
  function _items() {
    return _itemsFor(todayISO());
  }

  /** The trip's plan days, through the planner seam (today alone without one). */
  function _tripDays() {
    try {
      var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
      if (panel && typeof panel.planDays === 'function') {
        var days = panel.planDays();
        if (Array.isArray(days) && days.length) return days;
      }
    } catch (_) { /* no trip → today alone */ }
    return [todayISO()];
  }

  /** A day of the strip, the way the user reads a date (short weekday + date). */
  function _dayLabel(iso) {
    try {
      var d = new Date(String(iso) + 'T00:00:00');
      if (!isNaN(d.getTime()) && typeof d.toLocaleDateString === 'function') {
        return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      }
    } catch (_) { /* fall through to the ISO */ }
    return String(iso || '');
  }

  /** The trip's days as the strip draws them, with `selected` on one. */
  function _dayStrip(selected) {
    var days = _tripDays();
    var today = todayISO();
    var out = [];
    for (var i = 0; i < days.length; i++) {
      var iso = String(days[i] || '');
      if (!iso) continue;
      out.push({ iso: iso, label: _dayLabel(iso), today: iso === today, selected: iso === selected });
    }
    return out;
  }

  /**
   * Whole-trip totals for a multi-day trip: the same rows, day by day, with a
   * row counted only when that day marks it done — so a part-logged carry is
   * never added to a day it was not drunk on (user request 2026-11-18: the
   * limits state the day, and the dialog should also state the total).
   */
  function _tripTotals() {
    var days = _tripDays();
    if (!(days.length > 1)) return null;
    var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
    if (!panel || typeof panel.itemsFor !== 'function') return null;
    var plans = [];
    for (var i = 0; i < days.length; i++) {
      var list = [];
      try { list = panel.itemsFor(days[i]) || []; } catch (_) { list = []; }
      plans.push({ items: list, state: _dayState(days[i]) });
    }
    return onTrailTripTotals(plans);
  }

  function _journal() {
    try {
      return (typeof window !== 'undefined' && window.JournalService) || null;
    } catch (_) { return null; }
  }

  function _publishedStore() {
    try {
      return (typeof window !== 'undefined' && window.hnpConsumptionStore) || null;
    } catch (_) { return null; }
  }

  /** The plain consumed document, read directly — the store's own storage. */
  function _plainState(day) {
    try {
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      var doc = ls ? JSON.parse(String(ls.getItem('td_hnp_consumption_state') || '') || '{}') : {};
      return (doc && doc[day] && typeof doc[day] === 'object') ? doc[day] : {};
    } catch (_) { return {}; }
  }

  /** ONE flag, tolerant of how it was keyed (a trimmed or re-cased name). */
  function _flagOn(state, name, fallback) {
    var map = (state && typeof state === 'object') ? state : {};
    var raw = String(name || '');
    if (Object.prototype.hasOwnProperty.call(map, raw)) return map[raw] === true;
    var want = raw.trim().toLowerCase();
    for (var k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      if (String(k).trim().toLowerCase() === want) return map[k] === true;
    }
    // No opinion on this row: a caller that just decided it passes its answer, so
    // a store whose read lags its write cannot undo the press it accepted.
    return fallback === true;
  }

  /**
   * The day's flags — the store's map MERGED OVER the plain document.
   *
   * The store is the owner (`hnpConsumptionStore`), but its write can be refused
   * (quota, read-only storage, a host whose storage object rejects the key) and
   * this dialog then falls back to the document itself. Reading only the store
   * meant a refused write left the row unticked while the toast said the press
   * had landed (user report 2026-12-04: "I click here, I see a toast, but
   * nothing happens"). The store still wins wherever it has an opinion.
   */
  // WHAT THIS SURFACE JUST WROTE (user report 2026-12-14: a pressed row "is not
  // updated … only after I reopen the dialog"). The consumption store announces
  // a write before its own read reflects it, and the merged state below lets the
  // store win — so the repaint after a press drew the value from BEFORE it. The
  // press's own answer stands until the store agrees with it, then it is
  // dropped (each entry also expires, so a store that never agrees cannot hide
  // another surface's later write for long).
  var _flagOverride = {}
  var FLAG_OVERRIDE_MS = 8000

  function _dayState(day) {
    try {
      var plain = _plainState(day);
      var store = _publishedStore();
      var merged = plain;
      if (store && typeof store.getConsumption === 'function') {
        var fromStore = store.getConsumption(day) || {};
        merged = {};
        var k;
        for (k in plain) { if (Object.prototype.hasOwnProperty.call(plain, k)) merged[k] = plain[k]; }
        for (k in fromStore) { if (Object.prototype.hasOwnProperty.call(fromStore, k)) merged[k] = fromStore[k]; }
      }
      var dayKey = String(day || '');
      var overrides = _flagOverride[dayKey];
      if (overrides) {
        var nowMs = Date.now();
        for (var ok in overrides) {
          if (!Object.prototype.hasOwnProperty.call(overrides, ok)) continue;
          var rec = overrides[ok];
          if (!rec || rec.until < nowMs) { delete overrides[ok]; continue; }
          // The store caught up: its answer is the truth from here on.
          if (merged[ok] === rec.on) { delete overrides[ok]; continue; }
          merged[ok] = rec.on;
        }
      }
      return merged;
    } catch (_) { return {}; }
  }

  function _announceConsumption() {
    try {
      if (typeof window === 'undefined' || typeof window.CustomEvent !== 'function') return;
      var detail = { source: INTAKE_SOURCE };
      if (typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('td:hnp-consumption-changed', { detail: detail }));
      }
      if (typeof document !== 'undefined' && typeof document.dispatchEvent === 'function') {
        document.dispatchEvent(new window.CustomEvent('td:hnp-consumption-changed', { detail: detail }));
      }
    } catch (_) { /* the dialog repaints from its own read anyway */ }
  }

  /** Flip ONE row's completed flag (the planner's coverage truth). */
  function _toggleFlag(name, day) {
    var key = day || todayISO();
    var wasOn = _flagOn(_dayState(key), name);
    var store = _publishedStore();
    var stored = null;
    if (store && typeof store.toggleConsumption === 'function') {
      try { stored = store.toggleConsumption(key, name); } catch (_) { stored = undefined; }
    }
    // THE STATE THE PRESS MEANT: the store's own answer when it gave one (its
    // read can lag its write), else the opposite of what the row showed.
    var target = (stored === true || stored === false) ? stored : !wasOn;
    // The value this press MEANT, for the repaint that follows it (see
    // `_flagOverride`): the store may still read the value from before the write.
    try {
      var _ovKey = String(key || '');
      if (!_flagOverride[_ovKey]) _flagOverride[_ovKey] = {};
      _flagOverride[_ovKey][name] = { on: target, until: Date.now() + FLAG_OVERRIDE_MS };
    } catch (_) { /* the plain document still carries it */ }
    // …and it goes into the plain document too, the one every reader merges in.
    // A refused store write therefore cannot answer with a toast and change
    // nothing (user report 2026-12-04: "I click here, I see a toast, but nothing
    // happens"), and a store whose read lags its write cannot untick the row the
    // press just ticked.
    try {
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      if (ls) {
        var doc = JSON.parse(String(ls.getItem('td_hnp_consumption_state') || '') || '{}');
        if (!doc || typeof doc !== 'object') doc = {};
        if (!doc[key] || typeof doc[key] !== 'object') doc[key] = {};
        doc[key][name] = target;
        ls.setItem('td_hnp_consumption_state', JSON.stringify(doc));
      }
    } catch (_) { /* the store's own write still stands */ }
    _announceConsumption();
    return _flagOn(_dayState(key), name, target);
  }

  /** ONE day's intake log, through the journal seam (empty without one). */
  function _readIntake(dayKey) {
    var J = _journal();
    if (!J || typeof J.readIntake !== 'function') return [];
    try { return J.readIntake(String(dayKey || '') || undefined) || []; } catch (_) { return []; }
  }

  /** The row's litres logged on `dayKey`, from that day's log. */
  function _rowProgress(name, dayKey) {
    return sumRowLitres(_readIntake(dayKey), name);
  }

  /** Every counted row's units logged that day, for the dialog's paint. */
  function _unitsProgress(items, dayKey) {
    var out = {};
    var list = Array.isArray(items) ? items : [];
    var entries = _readIntake(dayKey);
    if (!entries.length) return out;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || !it.name || !(onTrailRowUnits(it) > 0)) continue;
      out[it.name] = sumRowUnits(entries, it.name);
    }
    return out;
  }

  /** Every weighed row's grams logged that day, for the parts door and the pill. */
  function _gramsProgress(items, dayKey) {
    var out = {};
    var list = Array.isArray(items) ? items : [];
    var entries = _readIntake(dayKey);
    if (!entries.length) return out;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || !it.name) continue;
      if (onTrailCategory(it) === 'water' || onTrailRowUnits(it) > 0) continue;
      if (!(onTrailGrams(it.name) > 0)) continue;
      out[it.name] = sumRowGrams(entries, it.name);
    }
    return out;
  }

  /** Every water row's litres logged that day, for the dialog's paint. */
  /**
   * The rows still to eat, then the spent ones. Stable inside each half so a
   * press only moves the row it states.
   */
  function _openRowsFirst(rows, day, ctx) {
    var list = Array.isArray(rows) ? rows.slice() : [];
    var c = ctx || {};
    var done = function (it) {
      var nm = String((it && it.name) || '');
      if (!nm) return true;
      var units = onTrailUnits(nm);
      if (units > 1) return (Number(c.unitsMap && c.unitsMap[nm]) || 0) >= units;
      var grams = _gramsFor(nm);
      if (grams > 0) return (Number(c.gramsMap && c.gramsMap[nm]) || 0) > 0;
      var p = c.progress && c.progress[nm];
      if (p && typeof p === 'object' && Number(p.totalL) > 0) return Number(p.leftL) <= 0;
      return _flagOn(day, nm);
    };
    return list.sort(function (a, b) { return (done(a) ? 1 : 0) - (done(b) ? 1 : 0); });
  }

  function _progress(items, dayKey) {
    var out = {};
    var list = Array.isArray(items) ? items : [];
    if (!_journal()) return out;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it || !it.name || onTrailCategory(it) !== 'water' || !(onTrailLitres(it.name) > 0)) continue;
      out[it.name] = _rowProgress(it.name, dayKey);
    }
    return out;
  }

  /** Water in, water out — scoped to this row's amount, never the day's drinks. */
  function _mirrorWater(name, on, day) {
    var litres = onTrailLitres(name);
    if (!(litres > 0)) return;
    var J = _journal();
    if (!J) return;
    var key = _dayKey(day);
    try {
      var ml = Math.round(litres * 1000);
      if (on && typeof J.appendIntake === 'function') {
        J.appendIntake({ kind: 'water', amountMl: ml, source: INTAKE_SOURCE, label: name, dayKey: key });
      } else if (!on && typeof J.removeIntake === 'function') {
        J.removeIntake({ kind: 'water', amountMl: ml, source: INTAKE_SOURCE, label: name, limit: 1, dayKey: key });
      }
    } catch (_) { /* the tick still stands */ }
  }

  /**
   * Toggle one row for today. A water row that states its volume goes through
   * the amount path instead (see `toggleOnTrailWaterRow`); everything else is
   * the planner's boolean, which is what its coverage counts.
   */
  function toggleOnTrailItem(name, day) {
    if (!name) return false;
    var key = day || todayISO();
    // EVERY DAY LOGS IN PARTS now (user request 2026-12-03: "it should support
    // multidays too"). A bottle's millilitres and a counted row's units go into
    // the journal bucket of the day being looked at (`_dayKey`), so a drink on
    // Day 2 lands on Day 2 instead of the dialog refusing the press.
    if (_unitsFor(name) > 0) return toggleOnTrailUnitsRow(name, key);
    if (_gramsFor(name) > 0) return toggleOnTrailGramsRow(name, key);
    if (onTrailCategory({ name: name }) === 'water' && onTrailLitres(name) > 0) {
      return toggleOnTrailWaterRow(name, key);
    }
    var wasOn = _flagOn(_dayState(key), name);
    var nowOn = _toggleFlag(name, key);
    if (nowOn !== wasOn && onTrailCategory({ name: name }) === 'water') {
      _mirrorWater(name, nowOn, key);
    }
    return nowOn;
  }

  /**
   * A water row's press: finish what is left, or take the whole row back.
   *
   * It never logs a second full bottle over a partial one — the row is
   * `0.2 / 0.4 L`, so the press adds the remaining 0.2 L and completes the row.
   * Unticking removes THIS row's entries from the intake log and clears the
   * flag, leaving every other drink of the day alone.
   */
  function toggleOnTrailWaterRow(name, day) {
    var key = day || todayISO();
    var total = onTrailLitres(name);
    if (!(total > 0)) return toggleOnTrailItem(name, key);
    var J = _journal();
    var dayKey = _dayKey(key);
    var pressed = _flagOn(_dayState(key), name) || _rowProgress(name, dayKey) >= total - 1e-9;
    if (pressed) {
      try {
        if (J && typeof J.removeIntake === 'function') {
          J.removeIntake({ kind: 'water', source: INTAKE_SOURCE, label: name, dayKey: dayKey });
        }
      } catch (_) { /* the flag still clears */ }
      if (_flagOn(_dayState(key), name)) _toggleFlag(name, key);
      _announceConsumption();
      return false;
    }
    var restMl = Math.round((total - _rowProgress(name, dayKey)) * 1000);
    if (restMl > 0) {
      try {
        if (J && typeof J.appendIntake === 'function') {
          J.appendIntake({ kind: 'water', amountMl: restMl, source: INTAKE_SOURCE, label: name, dayKey: dayKey });
        }
      } catch (_) { /* the flag below still states the completion */ }
    }
    if (_dayState(key)[name] !== true) _toggleFlag(name, key);
    return true;
  }

  /**
   * Log a PART of a water row. The amount goes to the intake log attributed to
   * the row; the row's flag is set only when the parts add up to what it holds.
   * Returns the millilitres logged (0 when the row is already full or the log
   * is unavailable).
   */
  /**
   * A weighed row's press: log what the portion still holds, or take it back.
   * The pet's 0.04 kg pouch is eaten in grams, so one press finishes the portion
   * and the door beside it takes half (see `toggleOnTrailGramsRow`'s sibling
   * `toggleOnTrailUnitsRow` for the counted version of the same rule).
   */
  function toggleOnTrailGramsRow(name, day) {
    var key = day || todayISO();
    var total = _gramsFor(name);
    if (!(total > 0)) return toggleOnTrailItem(name, key);
    var J = _journal();
    var dayKey = _dayKey(key);
    var got = sumRowGrams(_readIntake(dayKey), name);
    var pressed = _flagOn(_dayState(key), name) || got >= total;
    if (pressed) {
      try {
        if (J && typeof J.removeIntake === 'function') {
          J.removeIntake({ kind: 'food', source: INTAKE_SOURCE, label: name, dayKey: dayKey });
        }
      } catch (_) { /* the flag still clears */ }
      if (_flagOn(_dayState(key), name)) _toggleFlag(name, key);
      _announceConsumption();
      return false;
    }
    logOnTrailGrams(name, total - got, key);
    return true;
  }

  /**
   * Log PART of a weighed row, in grams. The entry is `food` because that is the
   * kind that carries `grams` in the intake log — the row, the label and the
   * source are what attribute it, exactly as a counted row's units are.
   * Returns the grams logged (0 when the log is unavailable).
   */
  function logOnTrailGrams(name, grams, day) {
    var key = day || todayISO();
    var total = _gramsFor(name);
    if (!(total > 0)) return 0;
    var amount = Math.round(Number(grams));
    if (!(amount > 0)) return 0;
    var J = _journal();
    if (!J || typeof J.appendIntake !== 'function') return 0;
    var dayKey = _dayKey(key);
    try {
      J.appendIntake({ kind: 'food', grams: amount, source: INTAKE_SOURCE, label: name, dayKey: dayKey });
    } catch (_) { return 0; }
    var after = sumRowGrams(_readIntake(dayKey), name);
    if (after >= total - 1e-9 && _dayState(key)[name] !== true) _toggleFlag(name, key);
    return amount;
  }

  function logOnTrailPart(name, ml, day) {
    // A ROW WHOSE LITRES LIVE IN ITS WEIGHT IS STILL A BOTTLE. The planner files
    // the animals' water as "Pet Water" with 400 g beside it, and `onTrailLitres`
    // reads a NAME — so this refused the press, returned 0, and the card opened
    // the sheet instead of giving the drink (user report 2026-12-14: "tapping
    // here should consume the item directly without opening any dialog"). The
    // total is only used to tick the row; a row that states none still logs.
    var key = day || todayISO();
    var total = onTrailLitres(name);
    var amount = Math.round(Number(ml));
    if (!(amount > 0)) return 0;
    // No ceiling: another quarter past the plan's carry is still water drunk
    // (user request 2026-12-03: "allow me to add or log water"), and the row
    // states it past its own figure instead of refusing the press.
    var J = _journal();
    if (!J || typeof J.appendIntake !== 'function') return 0;
    var dayKey = _dayKey(key);
    var logged = amount;
    try {
      J.appendIntake({ kind: 'water', amountMl: logged, source: INTAKE_SOURCE, label: name, dayKey: dayKey });
    } catch (_) { return 0; }
    // …and the row ticks only when a total says it is finished.
    if (total > 0) {
      var after = _rowProgress(name, dayKey);
      if (after >= total - 1e-9 && _dayState(key)[name] !== true) _toggleFlag(name, key);
    }
    return logged;
  }

  /**
   * A counted row's press: log what is LEFT of the count, or take the whole row
   * back. A second press never logs the count twice — the row reads `2 / 4`, so
   * the press adds the remaining two, the same rule the water rows follow.
   */
  function toggleOnTrailUnitsRow(name, day) {
    var key = day || todayISO();
    var total = _unitsFor(name);
    if (!(total > 0)) return toggleOnTrailItem(name, key);
    var J = _journal();
    var dayKey = _dayKey(key);
    var pressed = _flagOn(_dayState(key), name) || sumRowUnits(_readIntake(dayKey), name) >= total;
    if (pressed) {
      try {
        if (J && typeof J.removeIntake === 'function') {
          // Scoped by the ROW, not by a kind: a counted row's entries carry no
          // kind (the log only stores water/food), so naming one removed
          // nothing and the units stayed on the day.
          J.removeIntake({ source: INTAKE_SOURCE, label: name, dayKey: dayKey });
        }
      } catch (_) { /* the flag still clears */ }
      if (_flagOn(_dayState(key), name)) _toggleFlag(name, key);
      _announceConsumption();
      return false;
    }
    // ONE SERVING PER PRESS (user request 2026-12-04: "we don't eat both at the
    // same time"). The press used to write every unit the row carries, so a
    // pick of two was swallowed whole and the row could only say 2 / 2. It now
    // logs one, and the row states what is left — 1 / 2 — until the last one
    // makes it a done row.
    logOnTrailUnits(name, 1, key);
    return true;
  }

  /**
   * Log PART of a counted row (one tab of four, one serving of two). The units
   * go to the intake log attributed to the row; the row's flag is set only when
   * they add up to the count it states, so the plan's coverage still counts a
   * whole row.
   * Returns the units logged (0 when the row is full or the log is unavailable).
   */
  function logOnTrailUnits(name, n, day) {
    var key = day || todayISO();
    var total = _unitsFor(name);
    if (!(total > 0)) return 0;
    // More than the plan is allowed (user request 2026-12-03): a second serving
    // or a tab past the count is what a day really does, so the log takes it and
    // the row states `2 / 1` rather than swallowing the press.
    var amount = Math.max(1, Math.round(Number(n)));
    if (!(amount > 0)) return 0;
    var J = _journal();
    if (!J || typeof J.appendIntake !== 'function') return 0;
    var dayKey = _dayKey(key);
    try {
      // `food` is the kind a consumed item has in the log (the store keeps only
      // water/food) — the row, the units and the source are what attribute it.
      J.appendIntake({ kind: 'food', units: amount, source: INTAKE_SOURCE, label: name, dayKey: dayKey });
    } catch (_) { return 0; }
    if (sumRowUnits(_readIntake(dayKey), name) >= total && _dayState(key)[name] !== true) _toggleFlag(name, key);
    return amount;
  }

  /**
   * What the last press DID, in words — the dialog's reply to an action.
   *
   * The list repaints silently otherwise: the tick moves and nothing says so,
   * and on a counted row or a bottle the reader cannot tell whether the press
   * logged one, four, or took it back (user request 2026-11-18: "we should
   * support reply"). The text is derived from the same state the paint reads, so
   * the sentence and the row can never disagree.
   */
  function onTrailReplyText(name, day) {
    if (!name) return '';
    var key = day || todayISO();
    var dayKey = _dayKey(key);
    var total = _unitsFor(name);
    if (total > 1) {
      var got = sumRowUnits(_readIntake(dayKey), name);
      if (!(got > 0)) return _t('widget.hydration.onTrailReplyRemoved', 'Removed {name}').replace('{name}', name);
      if (got >= total) return _t('widget.hydration.onTrailReplyLogged', 'Logged {name}').replace('{name}', name);
      return _t('widget.hydration.onTrailReplyPart', 'Logged {n} of {name} — {left} left')
        .replace('{n}', String(got)).replace('{name}', name).replace('{left}', String(total - got));
    }
    var portionG = onTrailGrams(name);
    if (portionG > 0 && onTrailCategory({ name: name }) !== 'water') {
      var gotG = sumRowGrams(_readIntake(dayKey), name);
      if (!(gotG > 0)) return _t('widget.hydration.onTrailReplyRemoved', 'Removed {name}').replace('{name}', name);
      if (gotG >= portionG) return _t('widget.hydration.onTrailReplyLogged', 'Logged {name}').replace('{name}', name);
      return _t('widget.hydration.onTrailReplyGrams', 'Logged {n} g of {name} — {left} g left')
        .replace('{n}', String(gotG)).replace('{name}', name).replace('{left}', String(portionG - gotG));
    }
    var litres = onTrailLitres(name);
    if (onTrailCategory({ name: name }) === 'water' && litres > 0) {
      var drunk = _rowProgress(name, dayKey);
      if (!(drunk > 0)) return _t('widget.hydration.onTrailReplyRemoved', 'Removed {name}').replace('{name}', name);
      return _t('widget.hydration.onTrailReplyMl', 'Logged {n} ml of {name}')
        .replace('{n}', String(Math.round(drunk * 1000))).replace('{name}', name);
    }
    return _flagOn(_dayState(key), name)
      ? _t('widget.hydration.onTrailReplyLogged', 'Logged {name}').replace('{name}', name)
      : _t('widget.hydration.onTrailReplyRemoved', 'Removed {name}').replace('{name}', name);
  }

  // Has the trip actually STARTED? Deployment alone is not a start — logging is
  // unavailable until the trip is active/started (same semantics as the widget).
  function _tripHasStarted() {
    try {
      if (typeof window === 'undefined') return false;
      if (typeof window.atDeriveTripState === 'function') {
        if (window.atDeriveTripState() === 'active') return true;
      }
      if (window.localStorage) {
        var raw = window.localStorage.getItem('td_active_trip_confirm_state');
        if (raw) {
          var st = JSON.parse(raw);
          if (st && st.tripState === 'active') return true;
          if (st && st.startedAt) return true;
        }
      }
    } catch (_) {}
    return false;
  }

  /**
   * Open a meal's step-by-step guide. The guide belongs to the HNP panel: its
   * mount publishes `openMealGuide`, so this door lands on the same pane, steps
   * and timers the panel's own 👣 does. The panel is opened first for a reader
   * who is logging from the dashboard; a second try covers its mount.
   */
  function _openCook(name) {
    try {
      if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('hydration-and-nutrition');
      }
    } catch (_) { /* the panel may already be open */ }
    var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
    var opened = false;
    try {
      if (panel && typeof panel.openMealGuide === 'function') opened = !!panel.openMealGuide(name);
    } catch (_) { opened = false; }
    if (!opened && typeof setTimeout === 'function') {
      setTimeout(function () {
        try {
          if (panel && typeof panel.openMealGuide === 'function') panel.openMealGuide(name);
        } catch (_) {}
      }, 150);
    }
    return opened;
  }

  // ONE live subscription per page load. Each open used to add three listeners
  // (confirm state, intake, consumption) and nothing removed them, so every
  // reopen stacked another set and one press repainted the dialog N times.
  // The live listener calls whichever open dialog's repaint is current; a
  // detached dialog clears it and stops painting.
  var _onTrailRepaint = null;
  var _onTrailLiveWired = false;
  function _wireOnTrailLive() {
    if (_onTrailLiveWired) return;
    _onTrailLiveWired = true;
    var fire = function () {
      if (typeof _onTrailRepaint !== 'function') return;
      try { _onTrailRepaint(); } catch (_) { /* a bad host skips one repaint */ }
    };
    try {
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('at:confirm-state-changed', fire);
      }
    } catch (_) { /* no seam → the next open states it */ }
    try {
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('td:intake-changed', fire);
        document.addEventListener('td:hnp-consumption-changed', fire);
      }
    } catch (_) { /* no seam → the press still repaints */ }
  }

  /**
   * Show the On-trail dialog. Returns the dialog's control object (or null when
   * the shared dialog is not on the page, so a caller can fall back).
   *
   * Before the trip has actually started, logging is unavailable: show a special
   * not-started state with no log rows or actions.
   */
  function openOnTrailDialog(opts) {
    try {
      var show = (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function')
        ? window.globalShowConfirmDialogV2 : null;
      if (!show) return null;
      _ensureCss();
      if (!_tripHasStarted()) {
        var notStartedApi = show({
          // A SHEET, NOT AN ALERT: no icon, no gradient frame, `dialog` not
          // `alertdialog` (user request 2026-12-12).
          sheet: true,
          title: _t('widget.hydration.onTrailTitle', 'On trail'),
          messageHtml: onTrailNotStartedHtml(),
          closeOnly: true,
          confirmLabel: _t('widget.hydration.onTrailDone', 'Done'),
          confirmTone: 'positive',
          type: 'info'
        });
        // THE START CAN ARRIVE WHILE THIS NOTE IS OPEN (user report
        // 2026-12-03: "the trip started, but this doesn't seem to be
        // notified"). The start is announced on `at:confirm-state-changed`
        // (`atSaveConfirmState`), so the note is dismissed and the log opens
        // in its place instead of leaving the reader with a door that still
        // says the trip has not begun.
        try {
          if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            var onStart = function () {
              if (!_tripHasStarted()) return;
              try {
                if (typeof window.removeEventListener === 'function') {
                  window.removeEventListener('at:confirm-state-changed', onStart);
                }
              } catch (_) { /* the listener may already be gone */ }
              try { if (notStartedApi && typeof notStartedApi.close === 'function') notStartedApi.close(); } catch (_) {}
              openOnTrailDialog(opts);
            };
            window.addEventListener('at:confirm-state-changed', onStart);
          }
        } catch (_) { /* no seam → the next open states it */ }
        return notStartedApi || null;
      }
      var openPart = '';
      var items = _items();
      var day = todayISO();
      // WHICH ROW ASKED (user request 2026-11-22: a timeline CTA opens this log
      // "highlighting the selected element"). The opener names the item; this
      // dialog only marks it — it never changes what the list contains, so the
      // rows stay the planner's own.
      var focusName = String((opts && opts.focus) || '').trim();
      // …or the BLOCK that answers it, for a row that names no single item
      // ("water carry" for a drink, "supply" for a resupply). A group is the
      // honest answer there: there is no one row the door could claim.
      var focusGroup = String((opts && opts.group) || '').trim();
      // …and the LEG a resupply row named: a statement of why this ledger
      // opened, over the same figures the row carried (see onTrailLegNoteHtml).
      var legFocus = (opts && opts.leg && typeof opts.leg === 'object') ? opts.leg : null;
      // …and an optional RECIPE: the compact card's meal recommendation shows
      // the same step-by-step the row's 👣 opens, without making the reader
      // find the row first (user request 2026-11-25).
      var guideName = String((opts && opts.guide) || '').trim();
      var api = show({
        sheet: true,
        title: _t('widget.hydration.onTrailTitle', 'On trail'),
        messageHtml: onTrailBodyHtml(items, _dayState(day), {
          progress: _progress(items, _dayKey(day)), units: _unitsProgress(items, _dayKey(day)),
          grams: _gramsProgress(items, _dayKey(day)),
          trip: _tripTotals(),
          days: _dayStrip(day),
          dayLabel: day === todayISO() ? _t('widget.hydration.onTrailToday', 'Today') : _dayLabel(day),
          // EVERY day logs in parts (user request 2026-12-03: multiday): the
          // millilitres and the units go into that day's journal bucket.
          parts: true,
          supply: _supplyFor(day),
          openPart: openPart,
          cookWaterL: _plannedCookWaterL(),
          leg: legFocus
        }),
        closeOnly: true,
        confirmLabel: _t('widget.hydration.onTrailDone', 'Done'),
        confirmTone: 'positive',
        type: 'primary',
        onOpen: function (overlay) {
          if (!overlay || typeof overlay.addEventListener !== 'function') return;
          var repaintNow = function () {
            if (!overlay.parentNode && overlay.isConnected === false) return;
            var body = null;
            try { body = overlay.querySelector('[data-htot-body]'); } catch (_) { body = null; }
            if (!body || !body.parentNode || typeof document === 'undefined') return;
            // The strip switches the DAY, so it switches that day's plan too:
            // rebuilding from today's rows showed Day 2 wearing Day 1's list
            // (user request 2026-12-03: "it should support multiday").
            var list = _itemsFor(day);
            var holder = body.parentNode;
            var tmp = document.createElement('div');
            tmp.innerHTML = onTrailBodyHtml(list, _dayState(day), {
              progress: _progress(list, _dayKey(day)),
              units: _unitsProgress(list, _dayKey(day)),
              grams: _gramsProgress(list, _dayKey(day)),
              trip: _tripTotals(),
              days: _dayStrip(day),
              dayLabel: day === todayISO() ? _t('widget.hydration.onTrailToday', 'Today') : _dayLabel(day),
              parts: true,
              supply: _supplyFor(day),
              openPart: openPart,
              cookWaterL: _plannedCookWaterL(),
              leg: legFocus
            });
            if (tmp.firstChild && typeof holder.replaceChild === 'function') {
              holder.replaceChild(tmp.firstChild, body);
            }
            // A repaint rebuilds every row, so the mark has to be re-applied
            // after it — quietly: no second scroll, no focus steal.
            markFocus(false);
          };
          // ONE PAINT PER FRAME. One log press announces on the intake and
          // consumption signals and repaints once itself; coalescing collapses
          // that burst into a single body rebuild. A host without rAF (Node
          // suites) runs at once so synchronous callers still see the paint.
          var repaintQueued = false;
          var repaint = function () {
            if (repaintQueued) return;
            var isDetached = false;
            try { isDetached = (overlay.isConnected === false); } catch (_) { isDetached = false; }
            if (isDetached) { _onTrailRepaint = null; return; }
            repaintQueued = true;
            var run = function () {
              repaintQueued = false;
              repaintNow();
            };
            try {
              if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
                window.requestAnimationFrame(run);
                return;
              }
            } catch (_) { /* no frame clock — paint now */ }
            run();
          };
          // The trip STARTING and any log this dialog did not make are heard
          // through ONE page-level subscription (see `_wireOnTrailLive`): a
          // per-open listener leaked one set per reopen.
          _wireOnTrailLive();
          _onTrailRepaint = repaint;
          /** Ring the row the opener named. `scroll` only on the first pass: a
           *  repaint must not drag the reader back to a row they scrolled away
           *  from. */
          var markFocus = function (scroll) {
            if (!focusName && !focusGroup) return;
            if (!focusName && focusGroup) {
              var block = null;
              try {
                var groupAttr = String(focusGroup).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
                block = (focusGroup === 'supply')
                  ? overlay.querySelector('[data-htot-supply]')
                  : overlay.querySelector('[data-htot-group="' + groupAttr + '"]');
              } catch (_) { block = null; }
              if (!block) return;
              try { block.classList.add('is-focus'); } catch (_) { /* old renderer */ }
              if (!scroll) return;
              try { if (block.scrollIntoView) block.scrollIntoView({ block: 'center' }); } catch (_) {}
              try {
                var firstBtn = block.querySelector('button');
                if (firstBtn && firstBtn.focus) firstBtn.focus({ preventScroll: true });
              } catch (_) { /* nothing focusable in the block */ }
              return;
            }
            var row = null;
            try {
              var attr = String(focusName).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
              row = overlay.querySelector('[data-htot-log="' + attr + '"]')
                || overlay.querySelector('[data-htot-cook="' + attr + '"]');
            } catch (_) { row = null; }
            if (!row) return;
            var rowHost = row.parentNode;
            if (rowHost && rowHost.classList) {
              try { rowHost.classList.add('is-focus'); } catch (_) { /* old renderer */ }
            }
            if (!scroll) return;
            try { if (row.scrollIntoView) row.scrollIntoView({ block: 'center' }); } catch (_) {}
            try { if (row.focus) row.focus({ preventScroll: true }); } catch (_) {}
          };
          markFocus(true);
          // The embedded guide: the list is replaced IN PLACE (the dialog stays
          // open), and Back rebuilds the list it came from.
          // The reply is its own live region, OUTSIDE the repainted list: a
          // status region that is re-inserted with the body is not announced.
          var replyEl = null;
          var ensureReply = function () {
            try {
              var body = overlay.querySelector('[data-htot-body]');
              if (!body || !body.parentNode || typeof document === 'undefined') return null;
              var found = overlay.querySelector('[data-htot-reply]');
              if (found) return found;
              var p = document.createElement('p');
              p.className = 'htot-reply';
              p.setAttribute('data-htot-reply', '1');
              p.setAttribute('role', 'status');
              p.setAttribute('aria-live', 'polite');
              body.parentNode.insertBefore(p, body.nextSibling);
              return p;
            } catch (_) { return null; }
          };
          // A TOAST, NOT A LINE UNDER THE LIST (user request 2026-12-04: "show a
          // toast instead of 'Removed Granola bar & dried fruit'"). The sentence
          // under the list moved the layout every time a press was made, and it
          // was easy to miss under the row list. The toast carries the same
          // words from `onTrailReplyText`; the live region stays only as the
          // fallback for a host with no toast owner beside it.
          var reply = function (txt, kind) {
            var msg = String(txt || '');
            if (!msg) return;
            try {
              if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
                window.globalShowToast(msg, kind || 'success');
                return;
              }
            } catch (_) { /* no toast host — the live region still states it */ }
            var el = replyEl || ensureReply();
            replyEl = el;
            if (!el) return;
            try { el.textContent = msg; } catch (_) { /* detached */ }
          };
          /** A DISTINCT SOUND FOR EATING (user request 2026-12-04): the pack and
           *  the rest of the app share one sound vocabulary, and a logged meal
           *  is its own moment — two short low notes, unlike any other recipe.
           *  Best-effort: the master sound toggle lives in NotificationCenter. */
          var eatSound = function () {
            try {
              var NC = (typeof window !== 'undefined') ? window.NotificationCenter : null;
              if (NC && typeof NC.playSound === 'function') return NC.playSound('eat');
            } catch (_) { /* sound never blocks a log */ }
            return false;
          };
          var guide = null;
          var lastCook = null;
          var removeGuideEl = function () {
            var el = null;
            try { el = overlay.querySelector('[data-htot-guide]'); } catch (_) { el = null; }
            if (el && el.parentNode && typeof el.parentNode.removeChild === 'function') el.parentNode.removeChild(el);
          };
          var closeGuide = function (refocus) {
            if (guide && typeof guide.destroy === 'function') { try { guide.destroy(); } catch (_) {} }
            guide = null;
            removeGuideEl();
            var list = null;
            try { list = overlay.querySelector('[data-htot-body]'); } catch (_) { list = null; }
            if (!list) repaint();
            if (refocus && lastCook && typeof lastCook.focus === 'function') { try { lastCook.focus(); } catch (_) {} }
          };
          var openGuide = function (name, opener) {
            var panel = (typeof window !== 'undefined') ? window.HydrationAndNutritionTrackerPanel : null;
            if (!panel || typeof panel.mountCookGuide !== 'function') { _openCook(name); return; }
            var body = null;
            try { body = overlay.querySelector('[data-htot-body]'); } catch (_) { body = null; }
            if (!body || !body.parentNode || typeof document === 'undefined') { _openCook(name); return; }
            lastCook = opener || null;
            reply('');
            var tmp = document.createElement('div');
            tmp.innerHTML = onTrailGuideHtml(name);
            var node = tmp.firstChild;
            body.parentNode.replaceChild(node, body);
            var host = null;
            try { host = node.querySelector('[data-htot-guide-host]'); } catch (_) { host = null; }
            guide = host ? panel.mountCookGuide(host, name) : null;
            if (!guide) {
              // No steps to walk: the panel's own pane is still the door.
              if (node.parentNode && typeof node.parentNode.removeChild === 'function') node.parentNode.removeChild(node);
              repaint();
              _openCook(name);
            }
          };
          // A meal recommendation's "Steps" door lands straight on the guide.
          // `openGuide` falls back to the panel when the meal has no method, so
          // a shared name can never open an empty pane.
          if (guideName) openGuide(guideName, null);
          // The footer's Undo acts on this press only.
          var lastUndo = null;
          overlay.addEventListener('click', function (event) {
            var target = event && event.target;
            if (!target || typeof target.closest !== 'function') return;
            var dayBtn = target.closest('[data-htot-day]');
            if (dayBtn) {
              var pickedDay = dayBtn.getAttribute('data-htot-day');
              if (pickedDay) {
                day = pickedDay;
                openPart = '';
                if (event.preventDefault) event.preventDefault();
                if (event.stopPropagation) event.stopPropagation();
                reply(_t('widget.hydration.onTrailDayReply', 'Logging {day}')
                  .replace('{day}', day === todayISO()
                    ? _t('widget.hydration.onTrailToday', 'Today')
                    : _dayLabel(day)));
                repaint();
              }
              return;
            }
            if (target.closest('[data-htot-guide-back]')) {
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              closeGuide(true);
              return;
            }
            var cook = target.closest('[data-htot-cook]');
            if (cook) {
              var cookName = cook.getAttribute('data-htot-cook');
              if (cookName) {
                if (event.preventDefault) event.preventDefault();
                if (event.stopPropagation) event.stopPropagation();
                openGuide(cookName, cook);
              }
              return;
            }
            var partBtn = target.closest('[data-htot-part]');
            if (partBtn) {
              var partName = partBtn.getAttribute('data-htot-part');
              openPart = (partName && openPart !== partName) ? partName : '';
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              repaint();
              return;
            }
            var unitChip = target.closest('[data-htot-units]');
            if (unitChip) {
              var unitName = unitChip.getAttribute('data-htot-part-log');
              var unitN = Number(unitChip.getAttribute('data-htot-units'));
              if (unitName && unitN > 0) logOnTrailUnits(unitName, unitN, day);
              reply(onTrailReplyText(unitName, day));
              openPart = '';
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              repaint();
              return;
            }
            var mlGo = target.closest('[data-htot-ml-go]');
            if (mlGo) {
              var goName = mlGo.getAttribute('data-htot-ml-go');
              var goRow = mlGo.closest('[data-htot-partrow]');
              var goInput = (goRow && goRow.querySelector) ? goRow.querySelector('[data-htot-ml-input]') : null;
              var goMl = onTrailCustomMl(goInput ? goInput.value : '', Math.round(Number(onTrailLitres(goName)) * 1000));
              if (goName && goMl > 0) logOnTrailPart(goName, goMl, day);
              reply(goName && goMl > 0 ? onTrailReplyText(goName, day) : '');
              openPart = '';
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              repaint();
              return;
            }
            var gramChip = target.closest('[data-htot-gram-chip]');
            if (gramChip) {
              var gcName = gramChip.getAttribute('data-htot-gram-chip');
              var gcGrams = Number(gramChip.getAttribute('data-htot-grams'));
              if (gcName && gcGrams > 0) logOnTrailGrams(gcName, gcGrams, day);
              reply(gcName ? onTrailReplyText(gcName, day) : '');
              openPart = '';
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              repaint();
              return;
            }
            var gGo = target.closest('[data-htot-g-go]');
            if (gGo) {
              var gGoName = gGo.getAttribute('data-htot-g-go');
              var gRowEl = gGo.closest('[data-htot-gramrow]');
              var gInput = (gRowEl && gRowEl.querySelector) ? gRowEl.querySelector('[data-htot-g-input]') : null;
              var gLeft = gGoName
                ? Math.max(1, onTrailGrams(gGoName) - sumRowGrams(_readIntake(_dayKey(day)), gGoName)) : 0;
              var gTyped = onTrailCustomGrams(gInput ? gInput.value : '', gLeft);
              if (gGoName && gTyped > 0) logOnTrailGrams(gGoName, gTyped, day);
              reply(gGoName && gTyped > 0 ? onTrailReplyText(gGoName, day) : '');
              openPart = '';
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              repaint();
              return;
            }
            var partChip = target.closest('[data-htot-part-log]');
            if (partChip) {
              var chipName = partChip.getAttribute('data-htot-part-log');
              var chipMl = Number(partChip.getAttribute('data-htot-ml'));
              if (chipName && chipMl > 0) logOnTrailPart(chipName, chipMl, day);
              reply(chipName ? onTrailReplyText(chipName, day) : '');
              openPart = '';
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              repaint();
              return;
            }
            var refillBtn = target.closest('[data-htot-refill]');
            if (refillBtn) {
              var refillMl = Number(refillBtn.getAttribute('data-htot-refill'));
              var added = logOnTrailRefill(refillMl, day);
              reply(added > 0
                ? onTrailSupplyReplyText('refill', added, _supplyFor(day))
                : _t('widget.hydration.onTrailSupplyFailed', 'That could not be logged — the intake log is unavailable.'));
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              repaint();
              return;
            }
            var useBtn = target.closest('[data-htot-use]');
            if (useBtn) {
              var useMl = Number(useBtn.getAttribute('data-htot-use'));
              var used = logOnTrailUse(useMl, day);
              reply(used > 0
                ? onTrailSupplyReplyText('use', used, _supplyFor(day))
                : _t('widget.hydration.onTrailSupplyFailed', 'That could not be logged — the intake log is unavailable.'));
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              repaint();
              return;
            }
            var useUndo = target.closest('[data-htot-use-undo]');
            if (useUndo) {
              var tookBackMl = undoOnTrailUse(day);
              reply(tookBackMl > 0
                ? onTrailSupplyReplyText('useUndo', tookBackMl, _supplyFor(day))
                : _t('widget.hydration.onTrailSupplyFailed', 'That could not be logged — the intake log is unavailable.'));
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              repaint();
              return;
            }
            var refillUndo = target.closest('[data-htot-refill-undo]');
            if (refillUndo) {
              var removedMl = undoOnTrailRefill(day);
              reply(removedMl > 0
                ? onTrailSupplyReplyText('undo', removedMl, _supplyFor(day))
                : _t('widget.hydration.onTrailSupplyFailed', 'That could not be logged — the intake log is unavailable.'));
              if (event.preventDefault) event.preventDefault();
              if (event.stopPropagation) event.stopPropagation();
              repaint();
              return;
            }
            // UNDO THE LAST SERVING (user request 2026-12-12: "a toast should
            // show … and it should allow me to undo"). One press logs one
            // serving; Undo takes exactly that one back, and only for a plain
            // row — a counted row's press eats one unit and a bottle's is a
            // millilitre figure, so toggling those again would not be a mirror
            // of the press.
            var undoOne = function () {
              if (!lastUndo) return;
              var u = lastUndo;
              lastUndo = null;
              try {
                var dead = overlay.querySelector('#htot-undo-btn');
                if (dead && dead.parentNode) dead.parentNode.removeChild(dead);
              } catch (_) {}
              try { toggleOnTrailItem(u.name, u.day); } catch (_) {}
              repaint();
            };
            var offerUndo = function (name2, day2) {
              lastUndo = { name: name2, day: day2 };
              try {
                var acts = overlay.querySelector('.gconfirm-actions');
                if (!acts || overlay.querySelector('#htot-undo-btn')) return;
                var btn = document.createElement('button');
                btn.type = 'button';
                btn.id = 'htot-undo-btn';
                btn.className = 'htot-undo';
                btn.textContent = _t('widget.hydration.onTrailUndo', 'Undo');
                btn.addEventListener('click', undoOne);
                acts.insertBefore(btn, acts.firstChild);
              } catch (_) {}
            };
            var logBtn = target.closest('[data-htot-log]');
            if (!logBtn) return;
            var name = logBtn.getAttribute('data-htot-log');
            if (!name) return;
            if (event.preventDefault) event.preventDefault();
            if (event.stopPropagation) event.stopPropagation();
            openPart = '';
            // The row's state BEFORE the press says which way it went: logged
            // rows strike out and toast as success, taking it back is a removal.
            var wasLogged = String(logBtn.getAttribute('aria-pressed')) === 'true'
              || String(logBtn.getAttribute('aria-pressed')) === 'mixed';
            var applied = toggleOnTrailItem(name, day);
            var isWaterRow = onTrailCategory({ name: name }) === 'water';
            if (!wasLogged && !isWaterRow) eatSound();
            reply(onTrailReplyText(name, day), wasLogged ? 'info' : 'success');
            // REPAINT TWICE (user report 2026-12-12: "it is not updated when I
            // tap on it until we reload the dialog"). The press answers at once,
            // but a serving lands in the journal a moment later, so the first
            // repaint drew the state before the write. The second paints what
            // the write left behind.
            repaint();
            if (applied && typeof applied.then === 'function') {
              try { applied.then(repaint, repaint); } catch (_) { /* sync write */ }
            }
            var plainRow = !wasLogged && !isWaterRow
              && !(onTrailUnits(name) > 1) && !(_gramsFor(name) > 0);
            if (plainRow) offerUndo(name, day);
          });
        }
      });
      return api || null;
    } catch (_) { return null; }
  }

// THE ONE DOOR FROM A CLASSIC-PAGE MODULE (user request 2026-11-21: the Trip
// Dialer's Water cell should open the SAME surface as this widget's consumption
// row — the On-trail log — not a read-only plan panel). The dialog owns the
// logging, so a surface that only wants "open the log" dispatches this event
// instead of importing this module, which the include pipeline cannot do, and
// instead of a new window global the namespace gate would have to allowlist.
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function'
    && !document.__hnpOnTrailDoorWired) {
  document.__hnpOnTrailDoorWired = true;
  document.addEventListener('td:hnp-open-ontrail', function (ev) {
    try {
      var focus = (ev && ev.detail && ev.detail.focus) ? String(ev.detail.focus) : '';
      var group = (ev && ev.detail && ev.detail.group) ? String(ev.detail.group) : '';
      openOnTrailDialog({ focus: focus, group: group });
    } catch (_) { /* no confirm seam — nothing to open */ }
  });
}

export {
  openOnTrailDialog, onTrailBodyHtml, onTrailLegNoteHtml, onTrailGuideHtml, onTrailNotStartedHtml, onTrailGroups, onTrailTotals, onTrailLitres,
  onTrailDayKeyFor,
  onTrailCategory, onTrailCss, todayISO, toggleOnTrailItem, toggleOnTrailWaterRow,
  logOnTrailPart, onTrailPartAmounts, onTrailCustomMl, sumRowLitres,
  onTrailUnits, onTrailUnitAmounts, onTrailRowUnits, sumRowUnits, logOnTrailUnits, toggleOnTrailUnitsRow,
  onTrailGrams, onTrailGramAmounts, sumRowGrams, logOnTrailGrams, toggleOnTrailGramsRow, onTrailCustomGrams,
  onTrailTripTotals, onTrailTripHtml, onTrailReplyText,
  onTrailSupply, onTrailSupplyHtml, onTrailSupplyReplyText, sumLedgerMl,
  logOnTrailRefill, logOnTrailUse, undoOnTrailRefill, undoOnTrailUse,
  onTrailCardSummary, onTrailQuickAmounts
};
