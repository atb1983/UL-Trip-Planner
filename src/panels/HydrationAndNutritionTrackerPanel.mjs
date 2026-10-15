/**
 * HydrationAndNutritionTrackerPanel.mjs — the Hydration & Nutrition inspector
 * panel (water + food, one surface).
 * ============================================================================
 *
 * WHAT IT IS
 * ----------
 * The panel the Hydration & Nutrition widget opens (its 🍽️ button) and the one
 * the sidebar's Hydration button mounts. It answers the food half of the trip's
 * consumables question — what the plan needs, what the user is bringing, what
 * they still have to buy, and what they already own — while stating the water
 * half from the SAME scenario numbers the planner uses.
 *
 * THREE OWNERSHIP RULES, and this panel is a READER in all three
 * -------------------------------------------------------------
 *   1. THE NUMBERS. `js/services/HydrationScenario.mjs` owns the water/kcal/
 *      electrolyte estimate and `js/services/MealPlanner.mjs` allocates the
 *      kcal across the day. This panel calls both and re-derives neither: a
 *      panel that recomputed a requirement would be the second number in the
 *      app arguing with the first (MealPlanner's own header says why).
 *      The bridge is `window.HydrationScenarioCalculator`, published by
 *      HydrationTrackerFullWidget — the panel degrades to "no targets yet"
 *      rather than inventing numbers when it is absent.
 *
 *   2. THE LIBRARY, THE PICKS, THE SHELF AND THE LIST. All four are one
 *      document owned by `js/stores/mealLibraryStore.mjs`
 *      (`td_meal_library`): the user's meals, their favourites, and — per trip,
 *      keyed by `mealTripKey` — the picks, the pantry ("I own this") and the
 *      bought flags. This panel writes ONLY through that store's functions.
 *
 *   3. THE PACK. "Add to pack" is a gear mutation, so it goes through the
 *      canonical checklist seam the widget already uses
 *      (`gearPackChecklistMutation` + the ghost-row builder in GearPackCore).
 *      The row lands UNPACKED: a meal that has not been bought must not count
 *      towards "n of m packed". This panel does not touch `td_gear_checklist`
 *      directly — `npm run audit:gear-storage-ownership` is the gate that says so.
 *
 * THE SHOPPING LIST IS DERIVED, NEVER STORED
 * ------------------------------------------
 * The list is the ingredient lines of the meals THIS trip carries, deduped by
 * `normalizeItemKey`. Only the two user decisions are persisted (owned / bought);
 * storing the list itself would create a second copy of "what this trip needs"
 * that goes stale the moment a meal is added or removed.
 *
 * NO `import` statements — GAS include-pipeline gotcha (classic <script>).
 */

(function () {
  'use strict';

  var MEALS = (typeof window !== 'undefined' && window.MealLibrary) ? window.MealLibrary : null;
  var PLAN = (typeof window !== 'undefined' && window.MealPlanner) ? window.MealPlanner : null;
  var _S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };

  function _t(key, fallback) {
    try { return _S.t(key, fallback); } catch (_) { return fallback || key; }
  }

  function _esc(value) {
    return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function _locale() {
    try {
      if (typeof window.globalT === 'function') {
        var probe = window.globalT('panel.hydrationNutrition.title');
        if (probe && probe !== 'panel.hydrationNutrition.title') return 'es';
      }
    } catch (_) { /* not a Spanish session */ }
    return (typeof navigator !== 'undefined' && String(navigator.language || '').toLowerCase().indexOf('es') === 0) ? 'es' : 'en';
  }

  // ── The trip, through the ONE draft-key seam (never a hardcoded key) ──────
  function _draft() {
    try {
      if (typeof window !== 'undefined' && window.draftTripData) return window.draftTripData;
      if (typeof window !== 'undefined' && typeof window.tdDraftKey === 'function' && window.localStorage) {
        var raw = window.localStorage.getItem(window.tdDraftKey());
        if (raw) return JSON.parse(raw);
      }
    } catch (_) { /* unreadable draft → the trip key falls back to the default */ }
    return {};
  }

  function _tripKey() {
    try { return MEALS ? MEALS.mealTripKey(_draft()) : 'draft:current'; } catch (_) { return 'draft:current'; }
  }

  /**
   * The scenario's own result, via the widget's published bridge. Null when the
   * bridge is not loaded yet — the panel then states that it has no targets
   * rather than showing zeros as if they were measurements.
   */
  function _scenario() {
    try {
      var calc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      if (!calc || typeof calc.calculate !== 'function') return null;
      var scenario = (typeof calc.readTripDraftScenario === 'function')
        ? calc.readTripDraftScenario()
        : calc.normalizeScenario({});
      return calc.calculate(scenario);
    } catch (_) { return null; }
  }

  /** A hot meal needs a stove, which a day trip's pack does not carry. */
  function _hotAvailable() {
    try {
      if (typeof window !== 'undefined' && window.globalShellMode && window.globalShellMode.currentMode === 'deployed') {
        var d = _draft();
        if (d && (d.durationSource === 'overnight' || d.tripType === 'overnight')) return true;
        return false;
      }
    } catch (_) { /* unknown → treat as available */ }
    return true;
  }

  function _plan() {
    if (!PLAN || typeof PLAN.deriveMealPlan !== 'function' || !MEALS) return null;
    var scen = _scenario();
    try {
      return PLAN.deriveMealPlan({
        totalCalories: scen && scen.totalCalories,
        protein: scen && scen.protein,
        tripDays: (scen && scen.tripDays) || 1,
        library: MEALS.listLibrary(),
        chosen: MEALS.getSelection(_tripKey()),
        hotAvailable: _hotAvailable(),
        limit: 5
      });
    } catch (_) { return null; }
  }

  function _mealById(id) {
    var library = MEALS ? MEALS.listLibrary() : [];
    for (var i = 0; i < library.length; i++) { if (library[i] && library[i].id === id) return library[i]; }
    return null;
  }

  function _mealName(meal) {
    if (!meal) return '';
    try { return PLAN.mealText(meal, _locale(), 'name'); } catch (_) { return ''; }
  }

  /**
   * Every ingredient line this trip's picks imply, deduped by normalised key.
   * Order is first-seen, which follows the slot order of the plan — so the list
   * reads breakfast → trail → dinner rather than in library order.
   */
  function _shopItems(chosen) {
    var out = [];
    var seen = {};
    var ids = Object.keys(chosen || {});
    for (var i = 0; i < ids.length; i++) {
      var meal = _mealById(ids[i]);
      if (!meal) continue;
      var lines = [];
      try { lines = PLAN.mealText(meal, _locale(), 'ingredients') || []; } catch (_) { lines = []; }
      for (var j = 0; j < lines.length; j++) {
        var label = String(lines[j] || '').trim();
        if (!label) continue;
        var key = '';
        try { key = MEALS.normalizeItemKey(label); } catch (_) { key = label.toLowerCase(); }
        if (!key || seen[key]) continue;
        seen[key] = true;
        out.push({ key: key, label: label, meal: _mealName(meal) });
      }
    }
    return out;
  }

  // ═══ Markup ═══════════════════════════════════════════════════════════════

  function _fitClass(fit) {
    return 'hnp-fit--' + (fit === 'spot' ? 'spot' : (fit === 'close' ? 'close' : 'stretch'));
  }

  function _needsHtml(scen) {
    var water = scen ? Number(scen.totalWater || 0).toFixed(1) + ' L' : '—';
    var kcal = scen ? Math.round(Number(scen.totalCalories || 0)).toLocaleString() : '—';
    var tabs = scen ? String(scen.electrolytes || 0) : '—';
    var food = scen ? Number(scen.foodKg || 0).toFixed(2) + ' kg' : '—';
    return '<div class="hnp-card"><div class="hnp-card-label"><span>' +
      _esc(_t('panel.hydrationNutrition.needsTitle', 'What this trip needs')) + '</span></div>' +
      '<div class="hnp-needs">' +
        _needCell(water, _t('panel.hydrationNutrition.needsWater', 'Total fluids')) +
        _needCell(kcal, _t('panel.hydrationNutrition.needsKcal', 'Total kcal')) +
        _needCell(tabs, _t('panel.hydrationNutrition.needsTabs', 'Electrolyte tabs')) +
        _needCell(food, _t('panel.hydrationNutrition.needsFood', 'Food to pack')) +
      '</div></div>';
  }

  function _needCell(value, label) {
    return '<div class="hnp-need"><div class="hnp-need-val">' + _esc(value) + '</div>' +
      '<div class="hnp-need-lbl">' + _esc(label) + '</div></div>';
  }

  function _slotsHtml(plan) {
    var slotNames = {
      breakfast: _t('panel.hydrationNutrition.slotBreakfast', 'Breakfast'),
      trail: _t('panel.hydrationNutrition.slotTrail', 'On the trail'),
      dinner: _t('panel.hydrationNutrition.slotDinner', 'Dinner')
    };
    var fitNames = {
      spot: _t('panel.hydrationNutrition.fitSpot', 'on target'),
      close: _t('panel.hydrationNutrition.fitClose', 'close'),
      stretch: _t('panel.hydrationNutrition.fitStretch', 'off target')
    };
    var h = '';
    var hotIdea = false;
    for (var i = 0; i < plan.slots.length; i++) {
      var slot = plan.slots[i];
      h += '<div class="hnp-slot"><div class="hnp-slot-head">' +
        '<span class="hnp-slot-name">' + _esc(slotNames[slot.key] || slot.key) + '</span>' +
        '<span class="hnp-slot-target">' + _esc(_t('panel.hydrationNutrition.slotTarget', '≈{kcal} kcal').replace('{kcal}', String(slot.kcalTarget))) + '</span></div>';
      var ideas = slot.ideas || [];
      if (!ideas.length) {
        h += '<div class="hnp-empty">' + _esc(_t('panel.hydrationNutrition.slotNoIdeas', 'Nothing in your library for this slot yet.')) + '</div>';
      } else {
        h += '<div class="hnp-ideas">';
        for (var j = 0; j < ideas.length; j++) {
          var idea = ideas[j];
          var meal = idea.meal;
          var name = _mealName(meal);
          if (idea.needsFuel) hotIdea = true;
          var servingsTxt = idea.servings > 1
            ? idea.servings + '× ' + _t('panel.hydrationNutrition.servings', 'servings')
            : _t('panel.hydrationNutrition.oneServing', '1 serving');
          h += '<button type="button" class="hnp-idea" data-hnp-add="' + _esc(meal.id) + '"' +
            ' aria-label="' + _esc(_t('panel.hydrationNutrition.addAria', 'Add {name} to this trip').replace('{name}', name)) + '">' +
            '<span class="hnp-idea-ico" aria-hidden="true">' + _esc(meal.icon || '🍽️') + '</span>' +
            '<span class="hnp-idea-name">' + _esc(name) + '</span>' +
            '<span class="hnp-idea-meta">' + _esc(servingsTxt) + ' · ' + idea.kcalTotal + ' kcal</span>' +
            '<span class="hnp-fit ' + _fitClass(idea.fit) + '">' + _esc(fitNames[idea.fit] || '') + '</span>' +
            '</button>';
        }
        h += '</div>';
      }
      h += '</div>';
    }
    if (hotIdea) {
      h += '<div class="hnp-note">' + _esc(_t('panel.hydrationNutrition.fuelNote', 'Hot meals need a stove and fuel. A day trip’s pack leaves both out, so treat these as a shopping list, not a suggestion.')) + '</div>';
    }
    return h;
  }

  function _chosenHtml(plan, chosen) {
    var ids = Object.keys(chosen || {}).filter(function (id) { return Number(chosen[id]) > 0; });
    var h = '<div class="hnp-card"><div class="hnp-card-label"><span>' +
      _esc(_t('panel.hydrationNutrition.chosenTitle', 'On this trip')) + '</span>' +
      '<strong>' + _esc(_t('panel.hydrationNutrition.chosenKcal', '{chosen} / {target} kcal · day')
        .replace('{chosen}', String(plan.chosen.kcalPerDay)).replace('{target}', String(plan.kcalPerDay))) + '</strong></div>';
    if (!ids.length) {
      return h + '<div class="hnp-empty">' + _esc(_t('panel.hydrationNutrition.chosenEmpty', 'No meals picked yet — tap one of the ideas above to start this trip’s list.')) + '</div></div>';
    }
    var packAvailable = true;
    try { packAvailable = (typeof window.globalIsPluginEnabled === 'function') ? !!window.globalIsPluginEnabled('gearManager') : true; } catch (_) { packAvailable = true; }
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var meal = _mealById(id);
      if (!meal) continue;
      var label = _mealName(meal);
      var inPack = _packHasMeal(label);
      h += '<div class="hnp-row">' +
        '<span class="hnp-row-ico" aria-hidden="true">' + _esc(meal.icon || '🍽️') + '</span>' +
        '<span class="hnp-row-name">' + _esc(label) + '</span>' +
        '<span class="hnp-row-acts">' +
          (packAvailable
            ? '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-pack="' + _esc(id) + '"' + (inPack ? ' disabled' : '') + '>' +
                _esc(inPack ? _t('panel.hydrationNutrition.inPack', 'In pack') : _t('panel.hydrationNutrition.toPack', 'Add to pack')) + '</button>'
            : '') +
          '<button type="button" class="hnp-step" data-hnp-dec="' + _esc(id) + '" aria-label="' +
            _esc(_t('panel.hydrationNutrition.less', 'One serving less of {name}').replace('{name}', label)) + '">−</button>' +
          '<span class="hnp-count">' + Number(chosen[id]) + '</span>' +
          '<button type="button" class="hnp-step" data-hnp-inc="' + _esc(id) + '" aria-label="' +
            _esc(_t('panel.hydrationNutrition.more', 'One more serving of {name}').replace('{name}', label)) + '">+</button>' +
        '</span></div>';
      // The recipe: a native <details>, so it is keyboard-operable and needs no
      // JS listener or inline handler (AGENTS.md §3.6).
      var ingredients = [];
      var steps = [];
      try { ingredients = PLAN.mealText(meal, _locale(), 'ingredients') || []; } catch (_) { ingredients = []; }
      try { steps = PLAN.mealText(meal, _locale(), 'steps') || []; } catch (_) { steps = []; }
      if (ingredients.length || steps.length) {
        h += '<details class="hnp-recipe"><summary>📋 ' + _esc(_t('panel.hydrationNutrition.recipe', 'Recipe')) + '</summary><div class="hnp-recipe-body">';
        if (ingredients.length) {
          h += '<strong>' + _esc(_t('panel.hydrationNutrition.ingredients', 'What goes in')) + '</strong><ul>' +
            ingredients.map(function (line) { return '<li>' + _esc(line) + '</li>'; }).join('') + '</ul>';
        }
        if (steps.length) {
          h += '<strong>' + _esc(_t('panel.hydrationNutrition.steps', 'How')) + '</strong><ol>' +
            steps.map(function (line) { return '<li>' + _esc(line) + '</li>'; }).join('') + '</ol>';
        }
        h += '</div></details>';
      }
    }
    h += '<div class="hnp-note">' + _esc(plan.chosen.coversDay
      ? _t('panel.hydrationNutrition.coversNote', 'These meals cover the day, so the pack does not add its single “Food Rations” row on top — pack these instead.')
      : _t('panel.hydrationNutrition.gapNote', 'Still short of the day, so the pack keeps its “Food Rations” row for the rest.')) + '</div>';
    return h + '</div>';
  }

  /**
   * The list: what to buy, what is bought, and what the user already has.
   * Three groups in the order a shopper needs them — an item you own is not a
   * row in the middle of the ones you have to go and get.
   */
  function _shopHtml(items, pantry, shopping) {
    var tripKey = _tripKey();
    var need = [];
    var got = [];
    var owned = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (pantry[it.key]) owned.push(it);
      else if (shopping[it.key] === 'got') got.push(it);
      else need.push(it);
    }
    var total = items.length - owned.length;
    var h = '<div class="hnp-card"><div class="hnp-card-label"><span>' +
      _esc(_t('panel.hydrationNutrition.shopTitle', 'Shopping list')) + '</span>' +
      (total ? '<strong>' + _esc(_t('panel.hydrationNutrition.shopProgress', '{got} of {total} bought')
        .replace('{got}', String(got.length)).replace('{total}', String(total))) + '</strong>' : '') + '</div>';
    if (!items.length) {
      return h + '<div class="hnp-empty">' + _esc(_t('panel.hydrationNutrition.shopEmpty', 'Pick a few meals above and their ingredients show up here.')) + '</div></div>';
    }
    var self = this;
    function row(it, state) {
      var ownedRow = state === 'owned';
      var gotRow = state === 'got';
      return '<div class="hnp-row' + (ownedRow ? ' hnp-row--owned' : (gotRow ? ' hnp-row--got' : '')) + '">' +
        '<span class="hnp-row-ico" aria-hidden="true">' + (ownedRow ? '🏠' : (gotRow ? '✅' : '🛒')) + '</span>' +
        '<span class="hnp-row-name">' + _esc(it.label) +
          '<span class="hnp-row-sub">' + _esc(ownedRow
            ? _t('panel.hydrationNutrition.ownedSub', 'In your cupboard — not on the list')
            : _t('panel.hydrationNutrition.itemFrom', 'for {meal}').replace('{meal}', it.meal)) + '</span></span>' +
        '<span class="hnp-row-acts">' +
          (ownedRow ? '' : '<button type="button" class="hnp-btn' + (gotRow ? '' : ' hnp-btn--quiet') + '" data-hnp-got="' + _esc(it.key) + '"' +
            ' aria-pressed="' + (gotRow ? 'true' : 'false') + '" aria-label="' +
            _esc(_t('panel.hydrationNutrition.gotAria', 'Mark {name} as bought').replace('{name}', it.label)) + '">' +
            _esc(gotRow ? _t('panel.hydrationNutrition.got', 'Got it') : _t('panel.hydrationNutrition.need', 'To buy')) + '</button>') +
          '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-own="' + _esc(it.key) + '"' +
            ' aria-pressed="' + (ownedRow ? 'true' : 'false') + '" aria-label="' +
            _esc(_t('panel.hydrationNutrition.ownAria', 'I already own {name}').replace('{name}', it.label)) + '">' +
            _esc(_t('panel.hydrationNutrition.own', 'I own this')) + '</button>' +
        '</span></div>';
    }
    if (need.length) h += need.map(function (it) { return row(it, 'need'); }).join('');
    if (got.length) h += got.map(function (it) { return row(it, 'got'); }).join('');
    if (owned.length) h += owned.map(function (it) { return row(it, 'owned'); }).join('');
    h += '<div class="hnp-footnote" style="margin-top:8px">' + _esc(_t('panel.hydrationNutrition.ownNote', '“I own this” keeps an item off the list for this trip only — put it back any time.')) + '</div>';
    return h + '</div>';
  }

  function _bodyHtml(slot) {
    var scen = _scenario();
    var plan = _plan();
    var tripKey = _tripKey();
    var chosen = MEALS ? MEALS.getSelection(tripKey) : {};
    var pantry = MEALS ? MEALS.getPantry(tripKey) : {};
    var shopping = MEALS ? MEALS.getShopping(tripKey) : {};
    var h = '<div class="hnp-head"><div class="hnp-head-ico" aria-hidden="true">🥤</div><div class="hnp-head-copy">' +
      '<div class="hnp-title">' + _esc(_t('panel.hydrationNutrition.title', 'Hydration & Nutrition')) + '</div>' +
      '<div class="hnp-sub">' + _esc(plan && plan.kcalPerDay > 0
        ? _t('panel.hydrationNutrition.basis', 'A guide built on this trip’s {kcal} kcal a day. Nothing here changes your estimate.').replace('{kcal}', String(plan.kcalPerDay))
        : _t('panel.hydrationNutrition.basisNoTrip', 'No trip plan yet — set a destination and dates in the Trip Designer and these targets fill in.')) + '</div>' +
      '</div></div>';
    h += _needsHtml(scen);
    if (!plan) {
      h += '<div class="hnp-empty">' + _esc(_t('panel.hydrationNutrition.engineMissing', 'The meal planner engine has not loaded yet. Reload the page and try again.')) + '</div>';
    } else {
      h += '<div class="hnp-card"><div class="hnp-card-label"><span>' + _esc(_t('panel.hydrationNutrition.planTitle', 'Meal plan')) + '</span></div>' +
        _slotsHtml(plan) + '</div>';
      h += _chosenHtml(plan, chosen);
    }
    h += _shopHtml(_shopItems(chosen), pantry, shopping);
    if (Object.keys(chosen || {}).length) {
      h += '<div class="hnp-foot"><button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-clear="1">' +
        _esc(_t('panel.hydrationNutrition.clearTrip', 'Clear this trip’s meals')) + '</button></div>';
    }
    if (slot) {
      h += '<div class="hnp-foot"><button type="button" class="panel-open-full-btn" id="hnp-open-full">' +
        '<span aria-hidden="true">⛶</span> ' + _esc(_t('panel.hydration.openFull', 'Open full planner')) + '</button>' +
        '<div class="hnp-footnote">' + _esc(_t('panel.hydrationNutrition.estimateNote', 'Estimate for planning, not a medical prescription. Drink to thirst, adjust for conditions, and carry an emergency reserve.')) + '</div></div>';
    }
    return h;
  }

  // ═══ Pack writes (canonical seams only) ══════════════════════════════════

  function _readChecklist() {
    try {
      var core = (typeof window !== 'undefined') ? window.GearPackCore : null;
      if (core && typeof core._getPackedState === 'function') return core._getPackedState() || {};
    } catch (_) { /* no pack bridge → "not in pack" */ }
    return {};
  }

  function _packHasMeal(label) {
    var map = _readChecklist();
    return !!Object.prototype.hasOwnProperty.call(map || {}, label);
  }

  /**
   * Put one meal in the Gear Pack through the pack's own seams: a GHOST row (a
   * placeholder that exists only in this pack, which is how a meal with a real
   * weight and no closet entry renders at all) plus the checklist entry itself.
   * The row lands UNPACKED — a meal not yet bought must not count as packed.
   */
  function _addToPack(meal, servings) {
    var label = _mealName(meal);
    var n = Math.max(1, Math.round(Number(servings) || 1));
    var grams = Math.round(Number(meal && meal.grams) * n);
    try {
      var core = window.GearPackCore;
      if (!core) return false;
      if (typeof core._getGhostPacked === 'function' && typeof core._setGhostPacked === 'function') {
        var ghosts = core._getGhostPacked() || {};
        ghosts[label] = { cat: 'Cook & Hydration', sub: 'Food', layer: 'food', wt: grams, weightType: 'consumable' };
        core._setGhostPacked(ghosts);
      }
      if (typeof core.gearPackChecklistMutation !== 'function') return false;
      core.gearPackChecklistMutation('add', { name: label, unpacked: true });
      return true;
    } catch (_) { return false; }
  }

  // ═══ Mount / unmount ═════════════════════════════════════════════════════

  function mount(slotEl, props) {
    if (!slotEl) return false;
    slotEl.innerHTML = '<div class="hnp" data-hnp="1" role="region" aria-label="' +
      _esc(_t('panel.hydrationNutrition.title', 'Hydration & Nutrition')) + '">' + _bodyHtml(slotEl) + '</div>';

    var writing = false;
    var refresh = function () {
      var root = slotEl.querySelector('[data-hnp]');
      if (!root) return;
      var focused = document.activeElement;
      var focusKey = null;
      if (focused && slotEl.contains(focused) && focused.getAttribute) {
        var attrs = ['data-hnp-add', 'data-hnp-inc', 'data-hnp-dec', 'data-hnp-pack', 'data-hnp-got', 'data-hnp-own'];
        for (var i = 0; i < attrs.length; i++) {
          var v = focused.getAttribute(attrs[i]);
          if (v) { focusKey = '[' + attrs[i] + '="' + v.replace(/"/g, '\\"') + '"]'; break; }
        }
      }
      root.innerHTML = _bodyHtml(slotEl);
      if (focusKey) {
        var next = slotEl.querySelector(focusKey);
        if (next && typeof next.focus === 'function') next.focus();
      }
    };

    var withStore = function (fn) {
      writing = true;
      try { return fn(); } finally { writing = false; }
    };

    var onClick = function (event) {
      var target = event.target;
      if (!target || typeof target.closest !== 'function') return;
      var tripKey = _tripKey();

      var addBtn = target.closest('[data-hnp-add]');
      if (addBtn) {
        var addId = addBtn.getAttribute('data-hnp-add');
        var cur = MEALS ? Number(MEALS.getSelection(tripKey)[addId] || 0) : 0;
        withStore(function () { MEALS.setSelectionCount(tripKey, addId, cur + 1); });
        refresh();
        return;
      }
      var incBtn = target.closest('[data-hnp-inc]');
      if (incBtn) {
        var incId = incBtn.getAttribute('data-hnp-inc');
        withStore(function () { MEALS.setSelectionCount(tripKey, incId, Number(MEALS.getSelection(tripKey)[incId] || 0) + 1); });
        refresh();
        return;
      }
      var decBtn = target.closest('[data-hnp-dec]');
      if (decBtn) {
        var decId = decBtn.getAttribute('data-hnp-dec');
        withStore(function () { MEALS.setSelectionCount(tripKey, decId, Math.max(0, Number(MEALS.getSelection(tripKey)[decId] || 0) - 1)); });
        refresh();
        return;
      }
      var packBtn = target.closest('[data-hnp-pack]');
      if (packBtn) {
        var packId = packBtn.getAttribute('data-hnp-pack');
        var meal = _mealById(packId);
        var count = MEALS ? Number(MEALS.getSelection(tripKey)[packId] || 1) : 1;
        if (meal && _addToPack(meal, count)) {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('✓ ' + _t('panel.hydrationNutrition.packToast', 'Added to your gear checklist'), 'success');
          }
        }
        refresh();
        return;
      }
      var gotBtn = target.closest('[data-hnp-got]');
      if (gotBtn) {
        var gotKey = gotBtn.getAttribute('data-hnp-got');
        var isGot = gotBtn.getAttribute('aria-pressed') === 'true';
        withStore(function () { MEALS.setShoppingItem(tripKey, gotKey, isGot ? 'need' : 'got'); });
        refresh();
        return;
      }
      var ownBtn = target.closest('[data-hnp-own]');
      if (ownBtn) {
        var ownKey = ownBtn.getAttribute('data-hnp-own');
        var isOwned = ownBtn.getAttribute('aria-pressed') === 'true';
        withStore(function () { MEALS.setPantryItem(tripKey, ownKey, !isOwned); });
        refresh();
        return;
      }
      var clearBtn = target.closest('[data-hnp-clear]');
      if (clearBtn) {
        withStore(function () { MEALS.clearTrip(tripKey); });
        refresh();
        return;
      }
    };

    // Another surface (the widget, the full planner) changed the library or the
    // picks. Our OWN writes announce too, so `writing` suppresses the echo.
    var onMealsChanged = function () { if (!writing) refresh(); };
    var onGearChanged = function () { refresh(); };

    slotEl.addEventListener('click', onClick);
    // The bottom CTA is the SHARED full-sheet control (AGENTS.md §4.4 — the
    // shell owns fullscreen chrome). `_sharedPanel.wireOpenFullBtn` is what the
    // Gear Closet's "Open Full Gear Closet" uses: the inspector sheet widens
    // and this panel re-lays-out into it, rather than a second panel being
    // mounted on top of the first.
    if (_S && typeof _S.wireOpenFullBtn === 'function') {
      try { _S.wireOpenFullBtn(slotEl, 'hnp-open-full'); } catch (_) { /* best-effort */ }
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('td:meals-changed', onMealsChanged);
      window.addEventListener('td:gear-closet-changed', onGearChanged);
    }

    slotEl.__hnpCleanup = function () {
      slotEl.removeEventListener('click', onClick);
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('td:meals-changed', onMealsChanged);
        window.removeEventListener('td:gear-closet-changed', onGearChanged);
      }
      slotEl.__hnpCleanup = null;
    };
    return true;
  }

  function unmount(slotEl) {
    if (!slotEl) return;
    if (typeof slotEl.__hnpCleanup === 'function') slotEl.__hnpCleanup();
    slotEl.innerHTML = '';
  }

  var HydrationAndNutritionTrackerPanel = {
    id: 'hydration-and-nutrition',
    mount: mount,
    unmount: unmount,
    refresh: function (slotEl, props) {
      return mount(slotEl, props);
    },
    getContent: function () {
      return '<div class="hnp">' + _bodyHtml(null) + '</div>';
    }
  };

  if (typeof window !== 'undefined') {
    window.HydrationAndNutritionTrackerPanel = HydrationAndNutritionTrackerPanel;
  }
})();
