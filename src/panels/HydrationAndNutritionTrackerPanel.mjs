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
 *      pack's PUBLISHED seam — `window.gearPackChecklistProgress.addMealRow`,
 *      which GearPackWidget attaches to the same `gearPackChecklistMutation`
 *      the pack's own quick-add writes. The row lands UNPACKED: a meal that has
 *      not been bought must not count towards "n of m packed". This panel does
 *      not touch `td_gear_checklist` directly, and it does not reach for
 *      `window.GearPackCore` either — that module is ESM and publishes no
 *      global, so a read of it answers `undefined` forever (the reason this
 *      button did nothing). `npm run audit:gear-storage-ownership` is the gate
 *      that keeps the keys in the owner.
 *
 * THE SHOPPING LIST IS DERIVED, NEVER STORED
 * ------------------------------------------
 * The list is the ingredient lines of the meals THIS trip carries, deduped by
 * `normalizeItemKey`. Only the two user decisions are persisted (owned / bought);
 * storing the list itself would create a second copy of "what this trip needs"
 * that goes stale the moment a meal is added or removed.
 *
 * The DERIVATION is not a panel decision either: it lives in
 * `js/services/MealShoppingList.mjs`, because the full widget's dashboard mode
 * states how many items are still to buy and a second implementation would be a
 * second answer to "how many do I still need". This panel supplies the meals'
 * locale-aware text and renders the rows; it does not decide what the rows are.
 *
 * NO `import` statements — GAS include-pipeline gotcha (classic <script>).
 */

(function () {
  'use strict';

  var _S = (typeof window !== 'undefined' && window._sharedPanel) || { t: function (_, f) { return f || ''; } };

  // The planner's own slot order, copied as a literal because this is a CLASSIC
  // include and `MealCatalog` is not on the page yet at include time (see the
  // bridge note below). It is the order the three sections render in.
  var MEAL_SLOT_KEYS = ['breakfast', 'trail', 'dinner'];

  // ── The two bridges are read AT CALL TIME, never captured at include time ──
  // This panel is a CLASSIC include, so its IIFE runs BEFORE the shell's module
  // block — and `window.MealLibrary` / `window.MealPlanner` are published at the
  // END of that block (src/views/index-shell.html). A `var MEALS =
  // window.MealLibrary` up here therefore froze null for the whole session, and
  // the panel told the user "The meal planner engine has not loaded yet. Reload
  // the page and try again." on every visit — measured in the served app with
  // BOTH modules present and `deriveMealPlan` returning a full 3-slot plan.
  // Reloading could never help: the include order repeats. Read them through
  // these seams instead — each resolves the shell's bridge first and the
  // panel's own import second (`_ensureBridges`, below).
  //
  // The locals are declared before the accessors that read them so no call path
  // can ever see `undefined` here.
  var _loaded = { meals: null, planner: null, scenario: null, shopping: null, blocks: null };
  var _engineLoad = 'idle';   // idle | loading | ready | failed
  // Which meal the details pane is showing. Restored per TRIP from
  // `td_hnp_last_meal` (JSON `{ [tripKey]: mealId }`) so reopening a trip lands
  // on the meal the user was last reading; cleared when the meal is deleted or
  // the pane is closed.
  var _selectedMealId = null;
  var _LAST_MEAL_KEY = 'td_hnp_last_meal';
  // Which pick row's per-day split is open (session only). The row states the
  // trip's TOTAL — the number the pack and the shopping list carry — and the
  // split underneath is detail the reader opens on purpose: a five-day trip
  // must not print five steppers under every meal.
  var _openDaySplit = {};
  // READ-ONLY legacy source: `td_hnp_cook_mode` (JSON `{ [mealId]: boolean }`)
  // was the per-meal "cooking or cold soak" override behind the pane's mode
  // switch. The switch is GONE (user request: the meal already says whether it
  // is a cold soak or a hot meal, so a button restating it was chrome), and the
  // mode now follows the meal's own `kind` (`_cookOn`). Nothing writes this key
  // any more; leaving existing documents in place is harmless because no reader
  // consults them — the key is named here only so its retirement is documented.
  // Which of the two readings of a meal the pane is showing: its recipe, or the
  // guided walkthrough that cooks it. Session only, like the library toolbar —
  // it is how the reader is looking at THIS meal now, not a preference to
  // reopen later.
  var _detailView = 'view'; // view | cook
  // The guide's progress per meal — which step is showing, which steps are done,
  // and which ingredients are already out on the table. Stored in
  // `td_hnp_cook_progress`, JSON
  // `{ [mealId]: { at: <index>, done: { <index>: true }, gather: { <key>: true } } }`,
  // the same one-key-one-map shape and the same owner as `td_hnp_cook_mode`. A
  // step index that no longer exists (the recipe was edited, the locale changed)
  // is clamped on read, so a stale document cannot say "step 5 of 3".
  var _cookProgress = null; // lazy: read once, kept in memory
  var _COOK_PROGRESS_KEY = 'td_hnp_cook_progress';
  // The running countdown. ONE per panel, because a guide with two clocks would
  // be two things to forget; its ticks touch only the clock's own DOM (see
  // `_cookTimerTick`), so a second ticking while the reader reads the recipe
  // cannot repaint the pane under them.
  var _cookTimer = null; // { mealId, at, total, left, high, running, handle }
  // The SHEET's footer strip, when the shell mounted this panel with one
  // (`props.footerEl`, from a registration's `footer: true`). It is a sibling
  // BELOW `.rail-sheet-body`, so its controls never scroll away and never
  // overlay the cards (user request). Null on a host without a sheet — the panel
  // then keeps its foot at the end of its own body, which is what the unit
  // suites and a pre-rendered page see.
  var _sheetFootEl = null;
  // The day's coverage block, built by the card and PAINTED by the foot (the
  // strip is a sibling of the scrollable body, so it is painted after it).
  var _footCoverage = '';
  // Consumption tab VIEW state (the log's own pair, mirroring the shopping
  // list's): how the log is grouped and laid out. Neither writes a trip, a pick
  // or a day — they only decide what the card draws.
  // ── How the Shop and Log lists are ORDERED: persisted like the layout ────
  // Both were session-only, so a reader who orders the shopping list by meal
  // and the log by trip day found the defaults back on the next visit (user
  // request: "persist the Shop and Log grouping choices the same way the view
  // layout is persisted"). Two keys, one per surface, each holding a choice —
  // never a trip, a pick or a shelf — so a stale value cannot resurrect data.
  // ONE table for every closed-set view choice the planner keeps: how the two
  // lists are ordered, how the plan is arranged, which meals it admits, how
  // they are sorted. Each key holds a choice from a fixed list — never a trip,
  // a pick or a shelf — and a value outside that list is ignored, so a stale or
  // hand-edited key cannot leave a card in a state nothing can render.
  var _PREF_KEYS = {
    shopGroup: 'td_hnp_group_shop',
    logGroup: 'td_hnp_group_log',
    planGroup: 'td_hnp_group_plan',
    fuel: 'td_hnp_plan_fuel',
    mode: 'td_hnp_plan_mode',
    sort: 'td_hnp_plan_sort',
    planFold: 'td_hnp_plan_collapsed',
    simFold: 'td_hnp_sim_collapsed',
    simAutohide: 'td_hnp_sim_autohide',
    simClosed: 'td_hnp_sim_closed',
    sweet: 'td_hnp_plan_sweet',
    fitOnly: 'td_hnp_plan_fit_only',
    autoFillOnCreate: 'td_hnp_plan_autofill_on_create',
    multiDay: 'td_hnp_plan_multiday',
    resupplyPlan: 'td_hnp_plan_resupply',
  };
  var _PREF_VALUES = {
    shopGroup: ['aisle', 'meal'],
    logGroup: ['category', 'day'],
    planGroup: ['slot', 'day'],
    fuel: ['any', 'cold', 'hot', 'nocook'],
    mode: ['blend', 'myMealsOnly', 'recommendations'],
    sort: ['fit', 'kcal', 'name', 'lightest'],
    // The Meal plan card's fold state. `open` is the default, so a stale or
    // hand-edited value can never hide the plan on first load.
    planFold: ['open', 'closed'],
    simFold: ['open', 'closed'],
    simAutohide: ['off', 'on'],
    simClosed: ['open', 'closed'],
    // The two plan switches: "always include something sweet" and "only food
    // that fits". Both default OFF, so a stale or hand-edited key cannot
    // narrow every list on first load.
    sweet: ['off', 'on'],
    fitOnly: ['off', 'on'],
    autoFillOnCreate: ['off', 'on'],
    // Whether the picks card may speak in days at all. ON by default: a trip
    // that spans several days is the common case, and the split is only a
    // readout until the reader touches it.
    multiDay: ['off', 'on'],
    // Whether the picks column carries the gather-between-stops plan. ON by
    // default: a trip that can't carry a leg is the case the card exists for.
    resupplyPlan: ['off', 'on'],
  };

  function _readPref(kind, fallback) {
    var allowed = _PREF_VALUES[kind] || [];
    try {
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      var raw = ls ? String(ls.getItem(_PREF_KEYS[kind]) || '') : '';
      return allowed.indexOf(raw) >= 0 ? raw : fallback;
    } catch (_) { return fallback; }
  }

  /** Record one choice. An unknown value is not written — the list is closed,
   *  and storing a third option would be a key that reads back as the default
   *  anyway. */
  function _writePref(kind, value) {
    var allowed = _PREF_VALUES[kind] || [];
    if (allowed.indexOf(value) < 0) return _readPref(kind, allowed[0] || '');
    try {
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      if (ls) ls.setItem(_PREF_KEYS[kind], value);
    } catch (_) { /* the session keeps it */ }
    return value;
  }

  var _logGroupBy = _readPref('logGroup', 'category');
  // ── The List/Grid layout: ONE choice, three tabs, persisted ──────────────
  // Meals, Log and Shop are the same kind of surface — a list of rows — so the
  // layout is one setting rather than three (user request: "make this available
  // for the Meals, Logs, and Shop … it should be persisted and it applies to the
  // 3 tabs"). `td_hnp_view_mode` is this panel's own key: it holds a view
  // choice, never a trip, a pick or a shelf, so reading it back cannot resurrect
  // stale data from an older build.
  var _VIEW_KEY = 'td_hnp_view_mode';
  var _viewMode = _readViewMode();

  function _readViewMode() {
    try {
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      return (ls && ls.getItem(_VIEW_KEY) === 'grid') ? 'grid' : 'list';
    } catch (_) { return 'list'; }
  }

  /** Write the choice for all three tabs at once. Storage may be unavailable
   *  (private mode, a sandboxed frame), so the session keeps the choice even
   *  when the write fails — the press still worked, it just does not survive a
   *  reload. */
  function _writeViewMode(mode) {
    var next = mode === 'grid' ? 'grid' : 'list';
    _viewMode = next;
    try {
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      if (ls) ls.setItem(_VIEW_KEY, next);
    } catch (_) { /* the session keeps it */ }
    return next;
  }
  // Which tab is showing (session only, like the library toolbar): the panel is
  // two jobs — plan and shop — and the last one read is the one to reopen on.
  var _activeTab = 'plan';
  // Was the cooking-help sheet opened? Session only, like the other view
  // choices: it is a reference the reader pulls up while deciding, not a
  // preference the next visit has to reopen.
  // The Meal plan card folds away so the picks and shopping list can be read
  // without scrolling past every meal idea (user request). Only that ONE card
  // folds; the retired per-card chevrons stay retired. The choice is a real
  // preference under its own key — "open" / "closed" — so a reload opens the
  // card the way the reader left it, and `td_hnp_collapsed` (the retired
  // per-card MAP) is never read: its stale entries must not hide a card.
  var _planFolded = _readPref('planFold', 'open') === 'closed';
  var _simFolded = _readPref('simFold', 'open') === 'closed';
  var _simAutoHide = _readPref('simAutohide', 'off') === 'on';
  var _simClosed = _readPref('simClosed', 'open') === 'closed';
  // Which ideas the Plan offers: everything the planner ranked ('blend'), only
  // the user's own meals ('myMealsOnly'), or only the bundled recommendations.
  // Filtering happens in _slotListHtml on EVERY render — see _modeAllows.
  var _mode = _readPref('mode', 'blend');   // blend | myMealsOnly | recommendations
  // How the user intends to COOK (session only): `any` shows both, `cold` is a
  // cold-soak trip (no stove, no fuel), `hot` is a cooked trip. A cold-soak
  // meal is not a lesser hot meal — it is the only kind that works without
  // fuel, so this is a SCOPE like the source mode, not a sort.
  var _fuel = _readPref('fuel', 'any');   // any | cold | hot | nocook
  // Plan switches (both persisted, both OFF by default): keep one sweet idea
  // at the top of every list, and admit only ideas that fit the meal time's
  // target. They are INDEPENDENT — the sweet switch wins over the fit filter,
  // which is what "always include" has to mean when the two disagree.
  var _sweet = _readPref('sweet', 'off') === 'on';
  var _fitOnly = _readPref('fitOnly', 'off') === 'on';
  // Apply autofill automatically when creating a new trip (enabled by default).
  var _autoFillOnCreate = _readPref('autoFillOnCreate', 'on') === 'on';
  // Multi-day support (enabled by default). When it is off the picks card says
  // one trip total and nothing about days, and auto-fill keeps every serving in
  // the whole-trip bucket instead of spreading it.
  var _multiDay = _readPref('multiDay', 'on') === 'on';
  // Resupply planning (enabled by default). Off = the picks column states what
  // the trip carries and nothing about where to gather more.
  var _resupplyPlan = _readPref('resupplyPlan', 'on') === 'on';

  /**
   * The switch's CURRENT answer, read where it is acted on.
   *
   * `_autoFillOnCreate` is this module's load-time snapshot, which is right for
   * painting the toggle and wrong for the trip-create seam: that seam runs in
   * the designer's context, possibly long after the panel loaded, and the user
   * may have switched it off since (the value is a PERSISTED preference, and the
   * key is the one answer for it). Reading the key at call time is what makes
   * "Apply autofill when creating the trip" true instead of advisory (user
   * report 2026-12-05: the switch was off and creating a trip still filled the
   * meals). A storage failure falls back to the value this module already has,
   * so a locked-down browser keeps the panel's own answer.
   */
  function _autoFillOnCreateNow() {
    return _readPref('autoFillOnCreate', _autoFillOnCreate ? 'on' : 'off') === 'on';
  }
  // ── Shopping list layout (session only) ────────────────────────────────
  // The list answers two questions — "what do I still have to get" and "what
  // do I already have" — as TWO columns of the SAME rows split by ownership:
  // ticking an item moves it from one column to the other. Both are always
  // open, so neither half of the fact is hidden behind a tap.
  // How those rows are ordered: by the aisle you walk, or by the meal that
  // asked for the item. A reading choice — it never changes what is stored.
  var _shopGroupBy = _readPref('shopGroup', 'aisle');   // aisle | meal
  // Rows or tiles is `_viewMode` (top of the module): tiles are the same rows
  // laid out as a grid — one markup path, so a tile can never behave
  // differently from its row, and one choice, so the three tabs cannot disagree
  // about it.
  // ── No-trip SIMULATOR: a PROJECTION of the shared scenario ──────────────
  // Without a created trip the panel used to be a dead end: targets dashed out
  // and only the library to manage. The simulator gives it a live plan from
  // five cheap inputs — the same shape the Gear Optimizer's simulator uses —
  // and NOTHING here writes a trip, a selection, a day plan or a pack row.
  //
  // The STATE and the BUILDER are not this panel's any more: the patch,
  // `dashboardScenario()` and the `td:hydration-changed` signal live in
  // `services/HydrationScenario.mjs`, so the compact card, Nearby Trails, the
  // Active Trip and the Gear Pack read the same answer this panel computes.
  // This panel is the only WRITER (the four pills), and the vars below are a
  // PROJECTION refreshed by `_syncSim()` before a paint — never a second
  // stored copy. `duration` and `userWeight` are deliberately absent: their
  // sliders are gone, so the builder holds the active hours as a constant and
  // reads the user's body from the profile, like every other surface.
  var _simDays = 2;        // 1..7 (projected from the shared patch)
  var _simTemp = 'mild';   // cool | mild | warm | hot
  var _simActivity = 'hike';
  var _simPeople = 1;      // 1..4 (people; pets take no slot)
  var _simPets = 0;        // 0..2 synthetic animals beside the party
  var _SIM_DAYS = [1, 2, 3, 4, 5, 6, 7];
  // Plan toolbar state (session only). A filter narrows what the planner
  // OFFERS; it never changes what is stored — the trip's picks stay whole.
  var _planQuery = '';
  var _planSort = _readPref('sort', 'fit');   // fit | kcal | name | lightest
  // ── Consumption tracking state (session only) ─────────────────────────────
  // Which calendar day the consumption card is showing. Starts at today, steps
  // with the prev/next date nav; each day is independent in the store.
  var _consumeDate = null;   // ISO date string, lazily set to today on first read

  function _meals() {
    try { return (typeof window !== 'undefined' && window.MealLibrary) || _loaded.meals; } catch (_) { return _loaded.meals; }
  }
  function _planner() {
    try { return (typeof window !== 'undefined' && window.MealPlanner) || _loaded.planner; } catch (_) { return _loaded.planner; }
  }
  /**
   * THE TRIP'S ACTIVITY, AS THE PLANNER MUST HEAR IT.
   *
   * The trip's activity is written under `activity`, `sport` or `type`
   * depending on the surface, and a record that states it only in one of those
   * spellings read as an UNKNOWN activity to the planner — which is a hike, so
   * a run was served hot pot meals and 4.8 L of cooking water (user report
   * 2026-12-14: "still recommending me the same heavy meals when running or
   * sycling"). `tripDraftScenario()` is the normaliser the hydration engine
   * itself reads, so the planner is asked with THAT answer; the draft's own
   * fields are the fallback for a host without the scenario bridge.
   */
  function _tripActivityInput(draft) {
    try {
      var sb = _scenarioBridge();
      if (sb && typeof sb.tripDraftScenario === 'function') {
        var sc = sb.tripDraftScenario();
        if (sc && sc.activity) return sc.activity;
      }
    } catch (_) { /* no scenario bridge → read the draft */ }
    var d = draft || {};
    try { d = draft || _draft() || {}; } catch (_) { d = draft || {}; }
    return d.activity || d.sport || d.type || '';
  }

  /**
   * Can this TRIP prepare this meal? (`ok:false` with reason 'prep'.)
   *
   * The engine's own verdict, not a guess here: `MealPlanner.suitabilityFor`
   * refuses a cooking meal on a run or a ride that is not overnight. The
   * activity is asked through `_tripActivityInput`, so the verdict and the plan
   * that ranked the meal are asked the same question.
   */
  function _prepBlockedMeal(meal, days) {
    if (!meal) return false;
    try {
      var planner = _planner();
      if (!planner || typeof planner.suitabilityFor !== 'function') return false;
      var verdict = planner.suitabilityFor(meal, {
        activity: _tripActivityInput(_draft()),
        tripDays: Math.max(1, Number(days) || 1),
        hotAvailable: _hotAvailable()
      });
      return !!(verdict && verdict.ok === false && (verdict.reasons || []).indexOf('prep') !== -1);
    } catch (_) { return false; }
  }

  /**
   * Does this trip HOLD food it cannot prepare?
   *
   * A trip does not wait to be asked (user request 2026-12-14, after "still
   * recommending me the same heavy meals when running or sycling": "ok do
   * it"). The picks the plan itself wrote wear its ✨, and a pick the engine
   * refuses cannot stand as this trip's answer — so the panel looks for one on
   * every fresh mount and lets the fill replace it, instead of leaving the
   * correction behind a button the reader has to find.
   */
  function _prepBlockedPicks(plan) {
    try {
      var M = _meals();
      if (!M || typeof M.getSelection !== 'function') return false;
      var sel = M.getSelection(_tripKey()) || {};
      var days = Math.max(1, Number(plan && plan.days) || 1);
      var ids = Object.keys(sel);
      for (var i = 0; i < ids.length; i++) {
        if (!(Number(sel[ids[i]]) > 0)) continue;
        if (_prepBlockedMeal(_mealById(ids[i]), days)) return true;
      }
    } catch (_) { /* no store → nothing to check */ }
    return false;
  }

  function _scenarioBridge() {
    try {
      if (typeof window !== 'undefined' && window.HydrationScenarioCalculator) return window.HydrationScenarioCalculator;
    } catch (_) { /* no bridge → the locally loaded copy */ }
    return _loaded.scenario;
  }
  /**
   * The scenario-consequence RESUPPLY block, which lives in
   * `js/widgets/HydrationScenarioBlocks.mjs`.
   *
   * ONE renderer, two surfaces: the full widget publishes it on the scenario
   * bridge, and this panel draws the SAME markup. A private copy here is the
   * duplication the module exists to remove — the plan's C-1 accepted exactly
   * one home for it. `_ensureBridges` imports the module when the widget's
   * module block never ran, so a partial boot still gets the block one repaint
   * later rather than silently losing it.
   */
  function _blocks() {
    var api = _scenarioBridge();
    if (api && typeof api.resupplyPlanHtml === 'function') return api;
    return _loaded.blocks;
  }

  // The ONE shopping-list derivation (`js/services/MealShoppingList.mjs`): the
  // page publishes it beside MealLibrary/MealPlanner for classic consumers, and
  // `_ensureBridges` imports it when the shell's module block did not run.
  function _shopping() {
    try {
      if (typeof window !== 'undefined' && window.MealShoppingList) return window.MealShoppingList;
    } catch (_) { /* no bridge → the locally loaded copy */ }
    return _loaded.shopping;
  }

  /** The HNP Consumption Store, published by its ESM module for classic
   *  consumers. ONE owner for td_hnp_consumption_state — every read and write
   *  goes through this seam. Falls back to direct localStorage if the ESM
   *  module hasn't published yet (classic include panel can mount before the
   *  deferred module block runs). */
  function _consumeStore() {
    try {
      if (typeof window !== 'undefined' && window.hnpConsumptionStore) {
        return window.hnpConsumptionStore;
      }
      // Fallback: direct localStorage adapter so toggles work even if the
      // ESM store hasn't published yet. Same key, same shape, same event.
      if (typeof window !== 'undefined' && window.localStorage) {
        var LS_KEY = 'td_hnp_consumption_state';
        return {
          getConsumption: function (dateISO) {
            if (!dateISO) return {};
            try {
              var raw = window.localStorage.getItem(LS_KEY);
              var parsed = raw ? JSON.parse(raw) : {};
              var day = parsed && typeof parsed === 'object' ? parsed[String(dateISO)] : undefined;
              return (day && typeof day === 'object' && !Array.isArray(day)) ? day : {};
            } catch (_) { return {}; }
          },
          toggleConsumption: function (dateISO, itemName) {
            if (!dateISO || !itemName) return undefined;
            try {
              var raw = window.localStorage.getItem(LS_KEY);
              var state = raw ? JSON.parse(raw) : {};
              if (!state[String(dateISO)] || typeof state[String(dateISO)] !== 'object') state[String(dateISO)] = {};
              var key = String(itemName).trim();
              state[String(dateISO)][key] = !(state[String(dateISO)][key] === true);
              window.localStorage.setItem(LS_KEY, JSON.stringify(state));
              if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
                window.dispatchEvent(new window.CustomEvent('td:hnp-consumption-changed'));
              }
              return state[String(dateISO)][key];
            } catch (_) { return undefined; }
          },
          setConsumption: function (dateISO, itemName, consumed) {
            if (!dateISO || !itemName) return undefined;
            try {
              var raw = window.localStorage.getItem(LS_KEY);
              var state = raw ? JSON.parse(raw) : {};
              if (!state[String(dateISO)] || typeof state[String(dateISO)] !== 'object') state[String(dateISO)] = {};
              var key = String(itemName).trim();
              state[String(dateISO)][key] = consumed === true;
              window.localStorage.setItem(LS_KEY, JSON.stringify(state));
              if (typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
                window.dispatchEvent(new window.CustomEvent('td:hnp-consumption-changed'));
              }
              return state[String(dateISO)][key];
            } catch (_) { return undefined; }
          },
          getConsumptionCount: function (dateISO) {
            var day = this.getConsumption(dateISO);
            var c = 0, t = 0;
            for (var k in day) { if (Object.prototype.hasOwnProperty.call(day, k)) { t++; if (day[k] === true) c++; } }
            return { consumed: c, total: t };
          }
        };
      }
    } catch (_) { return null; }
    return null;
  }

  // ── The shared dashboard scenario: ONE state, ONE builder, ONE writer ────
  // The stored patch and its builder belong to `services/HydrationScenario.mjs`
  // (`readDashboardScenario` / `writeDashboardScenario` / `dashboardScenario`).
  // This panel WRITES; everything else reads. A private scenario build here
  // would be the second answer this consolidation removed — and it did drift:
  // the compact card used to plan a different trip from this panel's own card.
  /**
   * The bridge, when it carries the shared-scenario API. The widget publishes
   * it and `_ensureBridges` imports the service on a page where the shell's
   * module block never ran, so one of the two always answers in a real boot.
   */
  function _simApi() {
    var calc = _scenarioBridge();
    return (calc && typeof calc.dashboardScenario === 'function') ? calc : null;
  }

  /**
   * Write ONE axis of the shared scenario. The service merges the patch,
   * bounds it, persists it and announces it — this panel never dispatches
   * `td:hydration-changed` (the loop guard in B.4 of the plan).
   */
  function _writeSim(patch) {
    var api = _simApi();
    if (!api || typeof api.writeDashboardScenario !== 'function') return false;
    try { api.writeDashboardScenario(patch); return true; } catch (_) { return false; }
  }

  /**
   * Re-read the shared scenario into the four display vars. The NUMBERS and
   * the pill labels come from the same call, so a pill can never state a day
   * count the totals were not measured with.
   */
  function _syncSim() {
    var api = _simApi();
    if (!api) return false;
    var scen = null;
    try { scen = api.dashboardScenario(_draft()); } catch (_) { scen = null; }
    var patch = null;
    try { patch = (typeof api.readDashboardScenario === 'function') ? api.readDashboardScenario() : null; } catch (_) { patch = null; }
    patch = patch || {};
    var days = (patch.resupplyDays != null) ? patch.resupplyDays : (scen && scen.resupplyDays);
    _simDays = Math.max(1, Math.round(Number(days) || 1));
    _simPeople = Math.max(1, Math.round(Number(patch.partySize) || 1));
    _simPets = Math.max(0, Math.round(Number(patch.petCount) || 0));
    _simTemp = (scen && scen.temperature) || patch.temperature || 'mild';
    _simActivity = (scen && scen.activity) || patch.activity || 'hike';
    return true;
  }

  // ── Self-healing engine load ─────────────────────────────────────────────
  // Reading the bridges at call time fixed the include-ORDER race, but it left
  // one case unfixable and visible: a page where the module block never
  // publishes them (an early throw, a stale service-worker copy of the shell,
  // a browser that skipped a chunk). The panel then told the user to reload —
  // which replays the same failure — and hid meal ideas that the planner, one
  // dynamic import away, could derive. So the panel loads what it needs for
  // ITSELF and keeps the result in these locals: `window.MealLibrary` etc. are
  // baselined single-writer bridges (§8 global ownership) and the panel adds
  // no second writer to them.
  /**
   * Resolve the meal library, planner and scenario bridge, from the shell's
   * globals when they are already there and from a dynamic import otherwise.
   * Idempotent: one attempt per page, re-entrant calls return immediately.
   * NOTE: the `import(...)` calls are expressions, never statements — this file
   * is stripped as classic script (§1.3), where a leading `import` is a syntax
   * error but `import(...)` is not.
   */
  function _ensureBridges() {
    if (_meals() && _planner() && _scenarioBridge() && _shopping() && _blocks()) return;
    if (_engineLoad !== 'idle') return;
    _engineLoad = 'loading';
    var done = function (ok) {
      _engineLoad = ok ? 'ready' : 'failed';
      // The panel repaints through its own store listener; a mounted panel that
      // is not listening for that event would stay on the "loading" line for
      // ever, so announce on a channel the panel already subscribes to.
      try {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof window.Event === 'function') {
          window.dispatchEvent(new window.Event('td:meals-changed'));
        }
      } catch (_) { /* the next mount repaints anyway */ }
    };
    try {
      // ONE BATCH, not five steps. These imports used to be chained — each
      // `then` waited for the previous module to be fetched and evaluated
      // before asking for the next — so the first open of the planner paid five
      // sequential module round-trips before the shop/resupply half could
      // paint (user report: "showing the meal planner takes too long"). Nothing
      // here depends on anything else here, so they are asked for together and
      // the panel repaints once when the batch lands.
      var need = {
        meals: !_meals(),
        planner: !_planner(),
        scenario: !_scenarioBridge(),
        shopping: !_shopping(),
        blocks: !_blocks(),
      };
      Promise.all([
        need.meals ? import('/js/stores/mealLibraryStore.mjs') : null,
        need.planner ? import('/js/services/MealPlanner.mjs') : null,
        need.scenario ? import('/js/services/HydrationScenario.mjs') : null,
        need.shopping ? import('/js/services/MealShoppingList.mjs') : null,
        need.blocks ? import('/js/widgets/HydrationScenarioBlocks.mjs') : null,
      ])
        .then(function (mods) {
          if (mods[0]) _loaded.meals = mods[0];
          if (mods[1]) _loaded.planner = mods[1];
          if (mods[2]) {
            var mod = mods[2];
            _loaded.scenario = {
              calculate: mod.calculateScenario,
              normalizeScenario: mod.normalizeScenario,
              tripDraftScenario: mod.tripDraftScenario,
              readTripDraftScenario: mod.readTripDraftScenario,
              // The simulator plans the USER's body, not a default stranger.
              readProfileBody: mod.readProfileBody,
              // The SHARED dashboard scenario: the stored patch (the panel is its
              // only writer), the ONE builder, and the change signal. Without
              // these the panel would fall back to a private build — the second
              // answer that made the card and the panel disagree.
              dashboardScenario: mod.dashboardScenario,
              readDashboardScenario: mod.readDashboardScenario,
              writeDashboardScenario: mod.writeDashboardScenario,
              subscribeDashboardScenario: mod.subscribeDashboardScenario,
              activities: mod.ACTIVITIES,
              intensities: mod.INTENSITIES,
              temperatures: mod.TEMPERATURES
            };
          }
          // The shopping list's ONE derivation. Without it the list would have
          // to be re-derived here, which is the second answer this service
          // exists to prevent.
          if (mods[3]) _loaded.shopping = mods[3];
          // The resupply plan. The widget publishes it on the scenario bridge;
          // this import is the partial-boot door, the same two-path arrangement
          // the panel uses for its other owners. The overflow verdict the
          // \u26a0\ufe0f row asks before it paints travels with it, so the door
          // exposes the whole block rather than one half of it.
          if (mods[4]) {
            _loaded.blocks = {
              resupplyPlanHtml: mods[4].resupplyPlanHtml,
              carryLimitOverflow: mods[4].carryLimitOverflow,
            };
          }
          done(true);
        })
        .catch(function () { done(false); });
    } catch (_) {
      // No dynamic import in this host (a vm harness, an old embed): report the
      // honest failure line instead of throwing out of mount().
      done(false);
    }
  }

  function _t(key, fallback) {
    try { return _S.t(key, fallback); } catch (_) { return fallback || key; }
  }

  /** An app chrome icon as inline SVG when UL_ICONS has one. A bin emoji is
   *  drawn by whatever font the OS happens to carry and shows as a box when it
   *  has none (audit:emoji-presentation), so icon-only controls use the SVG. */
  // ── Small seams the details/library surfaces read ────────────────────────

  function _recallLastMeal(tripKey) {
    try {
      var raw = (typeof window !== 'undefined' && window.TripDialedStorage)
        ? window.TripDialedStorage.get(_LAST_MEAL_KEY)
        : null;
      var map = raw ? JSON.parse(raw) : null;
      return (map && typeof map === 'object' && map[tripKey]) ? String(map[tripKey]) : null;
    } catch (_) { return null; }
  }

  function _rememberLastMeal(tripKey, id) {
    try {
      var raw = (typeof window !== 'undefined' && window.TripDialedStorage)
        ? window.TripDialedStorage.get(_LAST_MEAL_KEY)
        : null;
      var map = raw ? JSON.parse(raw) : null;
      if (!map || typeof map !== 'object') map = {};
      if (id) map[tripKey] = id;
      else delete map[tripKey];
      if (typeof window !== 'undefined' && window.TripDialedStorage) {
        window.TripDialedStorage.set(_LAST_MEAL_KEY, map, { migrate: true });
      }
    } catch (_) { /* storage unavailable */ }
  }

  /**
   * Is COOK MODE on for this meal — ONE resolver for the pane's guidance.
   *
   * It answers from the MEAL: a hot meal cooks, a cold-soak meal soaks. The
   * pane's switch between the two is gone (user request: "we don't need this
   * button anymore — the item already tells us if it's cold soaking or hot
   * cooking"), and with it the per-meal override map it wrote, so there is no
   * second source that could disagree with the meal's own kind.
   */
  function _cookOn(meal) {
    return !!(meal && meal.kind === 'hot');
  }

  function _isFav(id) {
    try {
      var M = _meals();
      return !!(M && typeof M.isFavorite === 'function' && M.isFavorite(id));
    } catch (_) { return false; }
  }

  function _toggleFav(id) {
    try {
      var M = _meals();
      return !!(M && typeof M.toggleFavorite === 'function' && M.toggleFavorite(id));
    } catch (_) { return false; }
  }

  /**
   * Copy a meal into the user's library (the store owns the write).
   *
   * BOTH locales travel: duplicating a bundled meal whose Spanish side says
   * "Avena con frutos secos" used to produce a copy named "Oats & nuts (copy)"
   * in an otherwise Spanish library — the copy was editable only in English.
   * Tags and temperatures come along for the same reason (they are part of the
   * meal's identity and would silently vanish from a duplicated variant).
   *
   * `opts.asIs` keeps the original name. "Save to My meals" uses it: that is the
   * user adopting a recommendation into their library, not copying one of their
   * own meals, so "Oats & nuts (copy)" would label their first saved meal as a
   * duplicate of something they had never owned.
   */
  function _duplicateMeal(meal, opts) {
    var M = _meals();
    if (!M || typeof M.addMeal !== 'function' || !meal) return null;
    var asIs = !!(opts && opts.asIs);
    var suffix = _t('panel.hydrationNutrition.copySuffix', '{name} (copy)');
    /**
     * One locale side of the copy.
     *
     * `required` is what keeps a translation HONEST: a meal with no Spanish
     * side must not gain `es: { name: 'Untitled meal (copy)' }`, which is a
     * Spanish recipe the user can neither read nor edit (the editor only writes
     * `en`). The English side is required — the store rejects a meal without a
     * name.
     */
    function sideOf(locale, fallback, required) {
      var s = (meal[locale] && typeof meal[locale] === 'object') ? meal[locale] : null;
      var base = (s && s.name) || fallback || '';
      if (!base && !required) return null;
      var baseName = base || _t('panel.hydrationNutrition.untitledMeal', 'Untitled meal');
      return {
        name: asIs ? baseName : suffix.replace('{name}', baseName),
        desc: (s && s.desc) || '',
        ingredients: (s && s.ingredients) || [],
        steps: (s && s.steps) || [],
      };
    }
    var payload = {
      slot: meal.slot, kind: meal.kind, kcal: meal.kcal, grams: meal.grams, icon: meal.icon,
      tags: meal.tags || [], temps: meal.temps || [],
      // Bundled meals carry `en`/`es`; a flat `name` is the fallback for a meal
      // built elsewhere (and for the fixtures the tests use).
      en: sideOf('en', (meal.en && meal.en.name) || meal.name, true),
    };
    var es = sideOf('es', meal.es && meal.es.name, false);
    if (es && es.name) payload.es = es;
    try { return M.addMeal(payload); } catch (_) { return null; }
  }

  /**
   * The user's own copy of a bundled meal, if they already saved it.
   *
   * "Save to My meals" writes a COPY with its own id, so the recommendation it
   * came from cannot tell that it was adopted: every repaint re-offered the same
   * action and a second press made a second copy (user report: "I keep seeing
   * Save to My meals"). Adoption keeps the original name (`asIs`), so the name
   * is the join — normalised, and checked in both locales because a Spanish
   * library names the copy in Spanish.
   *
   * @param {?Object} meal a bundled meal
   * @returns {?Object} the owned copy, or null
   */
  function _ownedCopyOf(meal) {
    if (!meal || meal.userOwned) return null;
    var M = _meals();
    if (!M || typeof M.listUserMeals !== 'function') return null;
    var norm = function (v) { return String(v == null ? '' : v).trim().toLowerCase(); };
    var wanted = [];
    var sides = [meal.en, meal.es];
    for (var s = 0; s < sides.length; s++) {
      var n = sides[s] && sides[s].name;
      if (n) wanted.push(norm(n));
    }
    if (meal.name) wanted.push(norm(meal.name));
    if (!wanted.length) return null;
    var mine = [];
    try { mine = M.listUserMeals() || []; } catch (_) { return null; }
    for (var i = 0; i < mine.length; i++) {
      var other = mine[i];
      if (!other) continue;
      var names = [other.en && other.en.name, other.es && other.es.name, other.name];
      for (var j = 0; j < names.length; j++) {
        if (names[j] && wanted.indexOf(norm(names[j])) !== -1) return other;
      }
    }
    return null;
  }

  /**
   * Parse CSV text into rows of cells. Hand-rolled because the app carries no
   * CSV dependency and the format here is narrow: quoted cells, doubled quotes,
   * CRLF or LF, and a comma separator. A malformed trailing quote simply ends
   * the row — the import path validates every cell again through `addMeal`.
   */
  function _parseCsv(text) {
    var rows = [];
    var row = [];
    var cell = '';
    var quoted = false;
    var src = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    for (var i = 0; i < src.length; i++) {
      var ch = src.charAt(i);
      if (quoted) {
        if (ch === '"') {
          if (src.charAt(i + 1) === '"') { cell += '"'; i++; }
          else quoted = false;
        } else cell += ch;
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === ',') {
        row.push(cell); cell = '';
      } else if (ch === '\n') {
        row.push(cell); cell = '';
        rows.push(row); row = [];
      } else {
        cell += ch;
      }
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }

  /**
   * Meals → CSV, in exactly the columns `_mealsFromCsv` reads.
   *
   * ONE export format (user request: "always export to csv"): a spreadsheet is
   * what a meal list is FOR outside the app — it opens in a sheet, sorts, and
   * can be handed to someone else — and the importer already reads this shape,
   * so the file the panel writes is the file the panel takes back. That round
   * trip is the reason the columns cover the WHOLE record (both languages' name
   * and description, the slot/kind/size, the traits and the recipe): a CSV that
   * quietly dropped half a meal would be a worse export than the JSON document
   * it replaces.
   *
   * Cells are quoted only when they must be (comma, quote or newline) and quotes
   * are doubled — the rules `_parseCsv` reads. Lists ride the ` | ` separator
   * `_csvLines` splits, so an ingredient list stays one cell.
   */
  function _mealsCsv(meals) {
    // `notes` is APPENDED, never inserted: importers read this file by header
    // name, and a column added at the end keeps every existing index stable for
    // anything that does not. It carries the meal's own note plus its prep and
    // clean-up guidance — the "any notes" half of "print and export the recipe,
    // and any notes" (user request). Newlines are folded to the ` | ` list
    // separator the other cells use, so the CSV stays one row per meal.
    var cols = ['name', 'name_es', 'slot', 'kind', 'kcal', 'grams', 'portions', 'icon',
      'desc', 'desc_es', 'temps', 'tags', 'ingredients', 'steps', 'notes'];
    var cell = function (v) {
      var s = String(v == null ? '' : v);
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    var lines = [cols.join(',')];
    var list = Array.isArray(meals) ? meals : [];
    for (var i = 0; i < list.length && i < 500; i++) {
      var m = list[i] || {};
      var en = (m.en && typeof m.en === 'object') ? m.en : {};
      var es = (m.es && typeof m.es === 'object') ? m.es : {};
      var strs = function (v) { return Array.isArray(v) ? v.join(' | ') : ''; };
      lines.push([
        en.name || m.name || '',
        es.name || '',
        m.slot || '',
        m.kind || 'cold',
        m.kcal || '',
        m.grams || '',
        m.portions || 1,
        m.icon || '',
        en.desc || '',
        es.desc || '',
        strs(m.temps),
        strs(m.tags),
        strs(en.ingredients),
        strs(en.steps),
        String(_mealNotes(m) || '').split(/\r?\n/).map(function (s) { return s.trim(); })
          .filter(Boolean).join(' | '),
      ].map(cell).join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  /** Split a CSV list cell ("Rolled oats | Almonds") into lines. */
  function _csvLines(value) {
    if (Array.isArray(value)) return value.slice();
    return String(value == null ? '' : value)
      .split(/\s*[|;]\s*|\s*\n\s*/)
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }

  function _downloadText(filename, text, mime) {
    try {
      var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      if (a.parentNode) a.parentNode.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (_) {} }, 0);
      return true;
    } catch (_) { return false; }
  }

  function _copyText(text) {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
      }
    } catch (_) { /* no clipboard permission */ }
    return Promise.resolve(false);
  }

  /**
   * The printable shopping list.
   *
   * There is no meals/shopping PDF exporter in this repo and this does not
   * invent one: the print path is the print WINDOW (`GearOptimizerPanel` builds
   * its pack report the same way) and the browser's own "Save as PDF" turns the
   * sheet into a file. What is printed is the BUY list — the lines still to
   * gather, grouped by aisle, each with its box to tick — because a printed
   * list is carried around a shop and the shelf is already at home.
   */
  function _printShopList(tripKey, chosen, pantry, opts) {
    var toast = function (msg, kind) {
      if (typeof window.globalShowToast === 'function') window.globalShowToast(msg, kind || 'info');
    };
    var items = _shopItems(chosen);
    var buy = [];
    var owned = 0;
    for (var i = 0; i < items.length; i++) {
      if (pantry && pantry[items[i].key]) owned++;
      else buy.push(items[i]);
    }
    // The TRIP's sheet adds what the list alone cannot say: the meals and the
    // consumables the pack is carrying, each marked packed or not. A shopper
    // wants the buy list; someone packing wants the whole trip on one page.
    var withCarried = !!(opts && opts.packed);
    var carriedHtml = '';
    if (withCarried) {
      var bridge = _packBridge();
      var packedOf = function (label) {
        if (!bridge || typeof bridge.hasRow !== 'function') return false;
        try { return bridge.hasRow(label) === true; } catch (_) { return false; }
      };
      var markOf = function (isPacked) {
        return '<span class="box" aria-hidden="true">' + (isPacked ? '☑' : '☐') + '</span>';
      };
      var wordOf = function (isPacked) {
        return '<span class="meal">' + _esc(isPacked
          ? _t('panel.hydrationNutrition.printPacked', 'packed')
          : _t('panel.hydrationNutrition.printNotPacked', 'not packed')) + '</span>';
      };
      var mealRows = '';
      // The RECIPE sheet: every picked meal's ingredients, method and notes,
      // printed under the packing list (user request: "we need to print and
      // expor the recipe, and any notes or elements of the elements printed").
      // A trip sheet a walker carries has to answer "how do I cook this?" on
      // the same page as "is it in my bag?".
      var recipesHtml = '';
      var pickIds = Object.keys(chosen || {});
      for (var mi = 0; mi < pickIds.length; mi++) {
        var mCount = Number(chosen[pickIds[mi]]) || 0;
        if (mCount <= 0) continue;
        var mM = _mealById(pickIds[mi]);
        if (!mM) continue;
        var mPacked = packedOf(_mealName(mM));
        // The meal's own emoji, so a printed line is recognisable at a glance
        // (user request: "it is missing the emojis for the meals /ingredients").
        mealRows += '<li>' + markOf(mPacked) +
          '<span class="ico" aria-hidden="true">' + _esc(mM.icon || '🍽️') + '</span>' +
          '<span class="item">' + _esc(_mealDisplayName(mM)) + '</span>' +
          '<span class="meal">' + _esc(String(mCount)) + ' × ' +
            _esc(_t('panel.hydrationNutrition.servings', 'servings')) + '</span>' +
          wordOf(mPacked) + '</li>';
        var ings = [];
        var method = [];
        try { ings = _mealIngredients(mM) || []; } catch (_) { ings = []; }
        try { method = _mealMethod(mM) || []; } catch (_) { method = []; }
        var notes = '';
        try { notes = _mealNotes(mM); } catch (_) { notes = ''; }
        var ingHtml = '';
        for (var gi = 0; gi < ings.length; gi++) {
          ingHtml += '<li>' + _esc(String(ings[gi])) + '</li>';
        }
        var stepHtml = '';
        for (var si = 0; si < method.length; si++) {
          var stepTxt = method[si];
          if (stepTxt && typeof stepTxt === 'object') stepTxt = stepTxt.text || stepTxt.label || stepTxt.step || '';
          stepHtml += '<li>' + _esc(String(stepTxt || '')) + '</li>';
        }
        recipesHtml += '<section class="recipe">' +
          '<h3><span class="ico" aria-hidden="true">' + _esc(mM.icon || '🍽️') + '</span>' +
            _esc(_mealDisplayName(mM)) +
            '<span class="meal">' + _esc(String(mCount)) + ' × ' +
              _esc(_t('panel.hydrationNutrition.servings', 'servings')) + '</span></h3>' +
          (ingHtml
            ? '<h4>' + _esc(_t('panel.hydrationNutrition.recipeIngredients', 'Ingredients')) + '</h4>' +
              '<ul class="plain">' + ingHtml + '</ul>'
            : '') +
          (stepHtml
            ? '<h4>' + _esc(_t('panel.hydrationNutrition.recipeSteps', 'Method')) + '</h4>' +
              '<ol class="steps">' + stepHtml + '</ol>'
            : '') +
          (notes
            ? '<p class="notes"><strong>' + _esc(_t('panel.hydrationNutrition.recipeNotes', 'Notes')) +
              '</strong> ' + _esc(notes) + '</p>'
            : '') +
          '</section>';
      }
      var carriedRows = '';
      var hydRows = _bulkSubjectRows() || [];
      for (var hi = 0; hi < hydRows.length; hi++) {
        var hRow = hydRows[hi];
        if (!hRow || !hRow.name) continue;
        var hPacked = packedOf(hRow.name);
        // One glyph per carried row, the same vocabulary the card uses.
        var hIco = hRow._hydKey === 'electrolytes' ? '🧂'
          : hRow._hydKey === 'water' ? '💧'
          : hRow._hydKey === 'petWater' ? '🐕'
          : hRow._hydKey === 'petFood' ? '🦴' : '🎒';
        carriedRows += '<li>' + markOf(hPacked) +
          '<span class="ico" aria-hidden="true">' + hIco + '</span>' +
          '<span class="item">' + _esc(hRow.name) + '</span>' + wordOf(hPacked) + '</li>';
      }
      if (mealRows) {
        carriedHtml += '<h2>' + _esc(_t('panel.hydrationNutrition.printSectionMeals', 'Meals carried')) +
          '</h2><ul>' + mealRows + '</ul>';
      }
      if (carriedRows) {
        carriedHtml += '<h2>' + _esc(_t('panel.hydrationNutrition.printSectionCarried', 'Hydration & essentials')) +
          '</h2><ul>' + carriedRows + '</ul>';
      }
      if (recipesHtml) {
        carriedHtml += '<h2>' + _esc(_t('panel.hydrationNutrition.printSectionRecipes', 'Recipes & notes')) +
          '</h2>' + recipesHtml;
      }
    }
    if (!items.length && !carriedHtml) {
      toast(_t('panel.hydrationNutrition.printEmpty', 'Pick a few meals first — there is nothing to print.'), 'warning');
      return;
    }
    var groups = {};
    for (var b = 0; b < buy.length; b++) {
      var aisle = _aisleOf(buy[b].label);
      if (!groups[aisle]) groups[aisle] = [];
      groups[aisle].push(buy[b]);
    }
    var rows = '';
    var _walk = _aisleOrder();
    for (var a = 0; a < _walk.length; a++) {
      var aisleKey = _walk[a];
      var list = groups[aisleKey];
      if (!list || !list.length) continue;
      rows += '<h2>' + _esc(_aisleName(aisleKey)) + '</h2><ul>';
      for (var j = 0; j < list.length; j++) {
        rows += '<li><span class="box" aria-hidden="true">☐</span>' +
          '<span class="ico" aria-hidden="true">' + _aisleIcon(aisleKey) + '</span>' +
          '<span class="item">' + _esc(list[j].label) + '</span>' +
          (list[j].meal ? '<span class="meal">' + _esc(list[j].meal) + '</span>' : '') + '</li>';
      }
      rows += '</ul>';
    }
    var dd = _draft() || {};
    var tripLabel = String(dd.destination || dd.tripName || dd.name || '').trim();
    var date = '';
    try { date = new Date().toLocaleDateString(_locale()); } catch (_) { date = ''; }
    var meta = [tripLabel, date].filter(Boolean).join(' · ');
    var counts = _t('panel.hydrationNutrition.printToBuy', '{n} to buy').replace('{n}', String(buy.length)) +
      (owned
        ? ' · ' + _t('panel.hydrationNutrition.printOwned', '{n} already in your cupboard').replace('{n}', String(owned))
        : '');
    var title = withCarried
      ? _t('panel.hydrationNutrition.printTitleTrip', 'This trip’s list')
      : _t('panel.hydrationNutrition.shopTitle', 'Shopping list');
    var css = 'body{font:13px/1.45 Inter,system-ui,sans-serif;color:#111;margin:24px auto;max-width:640px}' +
      'h1{font-size:20px;margin:0 0 4px}h2{font-size:12px;letter-spacing:.08em;text-transform:uppercase;' +
      'color:#555;margin:18px 0 6px;border-bottom:1px solid #ddd;padding-bottom:4px}' +
      '.meta{color:#555;margin:2px 0}ul{list-style:none;margin:0;padding:0}' +
      'li{display:flex;gap:10px;align-items:baseline;padding:6px 0;border-bottom:1px solid #eee;break-inside:avoid}' +
      '.box{font-size:14px}.item{flex:1}.ico{margin-right:5px}.meal{color:#777;font-size:11px}' +
      '.recipe{break-inside:avoid;margin:10px 0;padding:10px 12px;border:1px solid #e5e5e5;border-radius:8px}' +
      '.recipe h3{font-size:14px;margin:0 0 6px}h4{font-size:11px;text-transform:uppercase;' +
      'letter-spacing:.06em;color:#666;margin:8px 0 4px}.plain{margin:0;padding-left:16px}' +
      '.steps{margin:0;padding-left:18px}.notes{color:#444;background:#f7f7f7;padding:6px 8px;border-radius:6px;white-space:pre-line}' +
      '@media print{body{margin:0}}';
    var html = '<!doctype html><html lang="' + _esc(_locale() || 'en') + '"><head><meta charset="utf-8" />' +
      '<title>' + _esc(title) + '</title><style>' + css + '</style></head><body>' +
      '<h1>' + _esc(title) + '</h1>' +
      (meta ? '<p class="meta">' + _esc(meta) + '</p>' : '') +
      carriedHtml +
      (items.length ? '<p class="meta">' + _esc(counts) + '</p>' : '') +
      (rows || (items.length
        ? '<p class="meta">' + _esc(_t('panel.hydrationNutrition.shopAllDone', 'You have everything on this list.')) + '</p>'
        : '')) +
      '</body></html>';
    var w = null;
    try { w = (typeof window.open === 'function') ? window.open('', '_blank', 'width=820,height=1100') : null; } catch (_) { w = null; }
    if (!w || !w.document || typeof w.document.write !== 'function') {
      toast(_t('panel.hydrationNutrition.printBlocked', 'Allow pop-ups to open the printable list.'), 'warning');
      return;
    }
    try {
      w.document.open();
      w.document.write(html);
      w.document.close();
      if (typeof w.focus === 'function') w.focus();
      w.print();
    } catch (_) {
      try { if (w.close) w.close(); } catch (__) { /* already gone */ }
      toast(_t('panel.hydrationNutrition.printBlocked', 'Allow pop-ups to open the printable list.'), 'warning');
    }
  }

  // Aisle buckets for the shopping list. Keyword membership, not a category
  // field: ingredient lines are free text, and an unmatched line falls to
  // "Other" rather than disappearing.
  // WHICH aisle an item is in, and its glyph, are the shopping-list service's
  // answers (`aisleOf` / `AISLE_ICON`), not this panel's: the dashboard lists
  // the same items under an icon, and two classifiers would draw two answers
  // for one bottle of oil (user report: the dashboard list "is not using the
  // right emojis"). Only the NAME of an aisle lives here — it is translated.
  var _AISLE_FALLBACK_ORDER = ['produce', 'protein', 'dairy', 'bakery', 'pantry', 'other'];

  function _aisleOrder() {
    var S = _shopping();
    var order = (S && S.AISLE_ORDER) || null;
    return (order && order.length) ? order : _AISLE_FALLBACK_ORDER;
  }

  function _aisleOf(label) {
    var S = _shopping();
    if (S && typeof S.aisleOf === 'function') {
      try { return S.aisleOf(label); } catch (_) { /* fall through */ }
    }
    return 'other';
  }

  // Aisle glyphs: a numbered block of text rows is hard to scan in a shop, and
  // the aisle is what the shopper is walking to. The name stays (a glyph alone
  // is not a label), the emoji is decorative.
  function _aisleIcon(key) {
    var S = _shopping();
    var map = (S && S.AISLE_ICON) || null;
    if (map && map[key]) return map[key];
    return '🛒';
  }

  function _aisleName(key) {
    var names = {
      produce: _t('panel.hydrationNutrition.aisleProduce', 'Produce'),
      protein: _t('panel.hydrationNutrition.aisleProtein', 'Protein'),
      dairy: _t('panel.hydrationNutrition.aisleDairy', 'Dairy'),
      bakery: _t('panel.hydrationNutrition.aisleBakery', 'Bakery & bread'),
      // "Dry goods", not "pantry": the aisle is where rice and oats live, and
      // "pantry" was already the name of the second column this card retired.
      pantry: _t('panel.hydrationNutrition.aislePantry', 'Dry goods'),
      other: _t('panel.hydrationNutrition.aisleOther', 'Other'),
    };
    return names[key] || names.other;
  }

  function _svgIcon(name, fallback) {
    try {
      var icons = (typeof window !== 'undefined') ? window.UL_ICONS : null;
      if (icons && icons[name]) return icons[name];
    } catch (_) { /* no icon set on this surface */ }
    return fallback || '';
  }

  /**
   * Stroke SVGs for planner UI chrome (hero stats, categories, pack rows, etc.).
   * Meal/food content emojis are intentionally left as emoji — this is only for
   * non-meal interface glyphs. Returns trusted inline SVG markup.
   */
  function _hnpUiIcon(name, fallback) {
    var b = 'class="ul-ico-svg hnp-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
    var p = {
      water: '<path d="M12 3.5S6.5 10 6.5 14.5a5.5 5.5 0 1 0 11 0C17.5 10 12 3.5 12 3.5z"></path>',
      flame: '<path d="M12 3c1.5 3 4 4.5 4 8a4 4 0 1 1-8 0c0-2 .8-3.5 2-5 0 2 1 3 2 3 .5-2.5 0-4.5 0-6z"></path>',
      bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"></path>',
      foodPack: '<path d="M7 4h10l2 4v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V8l2-4z"></path><path d="M9 4v4h6V4"></path><path d="M9 13h6"></path>',
      paw: '<circle cx="7.5" cy="9" r="1.6"></circle><circle cx="12" cy="7.5" r="1.6"></circle><circle cx="16.5" cy="9" r="1.6"></circle><path d="M12 20c-2.8 0-5-1.7-5-3.8 0-1.5 1.2-2.5 2.4-3.1 1-.5 1.8-1.1 2.6-1.1s1.6.6 2.6 1.1c1.2.6 2.4 1.6 2.4 3.1 0 2.1-2.2 3.8-5 3.8z"></path>',
      bone: '<path d="M7 8.5a2.5 2.5 0 1 1 2.2-3.6 2.5 2.5 0 0 1 3.6 3.6l-3.3 3.3a2.5 2.5 0 0 1-3.6 3.6 2.5 2.5 0 0 1 1.1-6.9z"></path><path d="M14.5 11.2 11.2 14.5"></path><path d="M17 15.5a2.5 2.5 0 1 1-2.2 3.6 2.5 2.5 0 0 1-3.6-3.6l3.3-3.3a2.5 2.5 0 0 1 3.6 3.6 2.5 2.5 0 0 1-1.1-.3z"></path>',
      cart: '<circle cx="9" cy="20" r="1.5"></circle><circle cx="17" cy="20" r="1.5"></circle><path d="M3 4h2l2.2 10.5a2 2 0 0 0 2 1.5h7.5a2 2 0 0 0 2-1.6L20 8H6.2"></path>',
      checkCircle: '<circle cx="12" cy="12" r="9"></circle><path d="m8.5 12.5 2.3 2.3 4.7-5.3"></path>',
      warning: '<path d="M12 4 3.5 19h17L12 4z"></path><path d="M12 9v4"></path><path d="M12 16.5h.01"></path>',
      note: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"></path><path d="M14 3v5h5"></path><path d="M9 13h6"></path><path d="M9 17h4"></path>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"></rect><path d="M16 3v4"></path><path d="M8 3v4"></path><path d="M3 10h18"></path>',
      backpack: '<path d="M9 6V5a3 3 0 0 1 6 0v1"></path><path d="M7 7h10a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3z"></path><path d="M9 12h6"></path><path d="M10 21v-4a2 2 0 0 1 4 0v4"></path>',
      mealBox: '<path d="M4 7h16v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7z"></path><path d="M4 11h16"></path><path d="M9 7V4"></path><path d="M15 7V4"></path>',
      salt: '<path d="M7 7h10"></path><path d="M8 7l1 12h6l1-12"></path><path d="M10 11h.01"></path><path d="M14 11h.01"></path><path d="M12 14h.01"></path>',
      fruit: '<path d="M12 20a7 7 0 1 1 0-14 7 7 0 0 1 0 14z"></path><path d="M12 6c0-2 1.5-3 3-3"></path><path d="M12 6c.5-1.5 2-2 3-1"></path>',
      can: '<ellipse cx="12" cy="6" rx="6" ry="2.5"></ellipse><path d="M6 6v12c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V6"></path><path d="M6 12c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5"></path>',
      print: '<path d="M7 8V4h10v4"></path><rect x="5" y="8" width="14" height="8" rx="2"></rect><path d="M7 16h10v4H7z"></path>',
      pin: '<path d="M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10z"></path><circle cx="12" cy="11" r="2"></circle>',
      chevronDown: '<path d="m6 9 6 6 6-6"></path>',
      caretRight: '<path d="m9 6 6 6-6 6"></path>',
      book: '<path d="M5 4.5h9a3 3 0 0 1 3 3V20a2.5 2.5 0 0 0-2.5-2.5H5z"></path><path d="M5 4.5v13H14.5A2.5 2.5 0 0 1 17 20V7.5"></path>',
      steps: '<circle cx="7" cy="17" r="2"></circle><circle cx="12" cy="12" r="2"></circle><circle cx="17" cy="7" r="2"></circle><path d="M8.4 15.6 10.6 13.4"></path><path d="M13.4 10.6 15.6 8.4"></path>',
      clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
      notes: '<path d="M7 4h7l3 3v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"></path><path d="M14 4v3h3"></path><path d="M9 13h6"></path><path d="M9 17h4"></path>',
      check: '<path d="M5 12.5 9.5 17 19 7.5"></path>',
      undo: '<path d="M20 11a8 8 0 1 0-2.2 5.5"></path><path d="M20 4v7h-7"></path>',
      plus: '<path d="M12 5v14"></path><path d="M5 12h14"></path>',
      more: '<circle cx="5" cy="12" r="1.5"></circle><circle cx="12" cy="12" r="1.5"></circle><circle cx="19" cy="12" r="1.5"></circle>',
      // Settings/options — not a drawn cog: at 11px a gear reads as a sun, and
      // this row opens a settings card rather than turning anything.
      sliders: '<path d="M4 7h9"></path><path d="M17.5 7H20"></path><path d="M15.5 4.5v5"></path><path d="M4 17h5"></path><path d="M13.5 17H20"></path><path d="M11.5 14.5v5"></path>',
      copy: '<rect x="9" y="9" width="10" height="10" rx="2"></rect><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"></path>',
      edit: '<path d="M4 20h4l10-10-4-4L4 16v4z"></path><path d="m12 6 4 4"></path>',
      trash: '<path d="M4 7h16"></path><path d="M9 7V5h6v2"></path><path d="M8 7l1 12h6l1-12"></path><path d="M10 11v5"></path><path d="M14 11v5"></path>',
      star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z"></path>',
      starOff: '<path d="m5 5 14 14"></path><path d="M10.4 6.6 12 3.5l2.6 5.3 5.9.9-4.2 4.1.4 2.2"></path><path d="M8.2 15.8 6.7 20 12 17.2 17.3 20l-.7-4.2"></path>',
      ban: '<circle cx="12" cy="12" r="9"></circle><path d="m6.5 6.5 11 11"></path>',
      users: '<circle cx="8" cy="8" r="3"></circle><circle cx="16" cy="8" r="3"></circle><path d="M3.5 18a4.5 4.5 0 0 1 9 0"></path><path d="M11.5 18a4.5 4.5 0 0 1 9 0"></path>',
      walk: '<circle cx="13" cy="5" r="2"></circle><path d="M8 21l3-7 2 2 3 5"></path><path d="M11 14l2-5 3 2"></path><path d="M13 9l-3 2-2-1"></path>',
      hike: '<circle cx="12" cy="5" r="2"></circle><path d="M9 21l2-7 2 1 2 6"></path><path d="M11 14l1-4 3-1 2 2"></path><path d="M8 12l2-1"></path>',
      run: '<circle cx="14" cy="5" r="2"></circle><path d="M6 18l4-4 3 1 4 4"></path><path d="M10 14l2-5 4 1"></path><path d="M12 9 8 8"></path>',
      cycle: '<circle cx="6.5" cy="17.5" r="3"></circle><circle cx="17.5" cy="17.5" r="3"></circle><path d="M6.5 17.5 10 12h4l3.5 5.5"></path><path d="M10 12 12 8h3"></path>',
      cool: '<path d="M12 2v20"></path><path d="M4.9 4.9l14.2 14.2"></path><path d="M19.1 4.9 4.9 19.1"></path><path d="M2 12h20"></path>',
      mild: '<path d="M12 3v2"></path><path d="M12 19v2"></path><path d="M4.2 4.2l1.4 1.4"></path><path d="M18.4 18.4l1.4 1.4"></path><path d="M1 12h2"></path><path d="M21 12h2"></path><path d="M4.2 19.8l1.4-1.4"></path><path d="M18.4 5.6l1.4-1.4"></path><path d="M16 12.5a4.5 4.5 0 0 1-4.5 4.5H8a3.5 3.5 0 1 1 .8-6.9A5 5 0 0 1 16 12.5z"></path>',
      warm: '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2.5"></path><path d="M12 19.5V22"></path><path d="M4.9 4.9l1.8 1.8"></path><path d="M17.3 17.3l1.8 1.8"></path><path d="M2 12h2.5"></path><path d="M19.5 12H22"></path><path d="M4.9 19.1l1.8-1.8"></path><path d="M17.3 6.7l1.8-1.8"></path>',
      hot: '<path d="M12 3c1.5 3 4 4.5 4 8a4 4 0 1 1-8 0c0-2 .8-3.5 2-5 0 2 1 3 2 3 .5-2.5 0-4.5 0-6z"></path>',
      leaf: '<path d="M20 4c-7 0-12 4-14 10 6 0 10-3 12-8 0 6-2 11-8 14"></path><path d="M6 14c2 2 4 4 4 6"></path>',
      muscle: '<path d="M7 14.5 4.5 12a2 2 0 0 1 0-2.8l1.2-1.2a2 2 0 0 1 2.8 0l1 1"></path><path d="M17 14.5 19.5 12a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0l-1 1"></path><path d="M9.5 9.5 12 12l2.5-2.5"></path><path d="M9 18l3-3 3 3"></path>',
      intense: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"></path>',
      dog: '<circle cx="8.5" cy="8.5" r="2"></circle><circle cx="15.5" cy="8.5" r="2"></circle><path d="M12 20c-3 0-5.5-2-5.5-4.5 0-1.8 1.4-3 2.8-3.6 1-.5 1.9-1 2.7-1s1.7.5 2.7 1c1.4.6 2.8 1.8 2.8 3.6 0 2.5-2.5 4.5-5.5 4.5z"></path>',
      box: '<path d="M4 7.5 12 4l8 3.5-8 3.5-8-3.5z"></path><path d="M4 7.5v9L12 20l8-3.5v-9"></path><path d="M12 11v9"></path>'
    };
    if (p[name]) return '<svg ' + b + '>' + p[name] + '</svg>';
    return fallback || '';
  }

  function _esc(value) {
    return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /**
   * The interface locale, from the ONE persisted source (`td_locale`), like
   * `js/i18n-bridge.mjs::tdGetLocale` and the camp checklist. The previous
   * probe asked `globalT(title)` and treated ANY resolved value as Spanish —
   * true only while that key was missing from BOTH dictionaries. Once the key
   * landed, every English session rendered the bundled meals in Spanish.
   */
  function _locale() {
    try {
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      var saved = ls && ls.getItem('td_locale');
      if (saved === 'es' || saved === 'en') return saved;
    } catch (_) { /* private mode → fall through to the document language */ }
    try {
      var lang = (typeof document !== 'undefined' && document.documentElement)
        ? document.documentElement.getAttribute('lang') : null;
      if (lang) return String(lang).toLowerCase().indexOf('es') === 0 ? 'es' : 'en';
    } catch (_) { /* no document in a harness */ }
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

  /**
   * The key a trip-less panel writes to. The store's `mealTripKey` already
   * names this bucket, but the panel needs the literal: with no trip it is the
   * ONE bucket, and the created-trip migration moves out of it.
   */
  // The trip-less bucket a REAL surface (the panel with no trip yet) shares,
  // and the ONE bucket a created trip adopts its work out of. The dashboard does
  // NOT live here: it is the simulator and owns `_simKey()` below, so its picks
  // can never be adopted into a trip (user report: "if adding meals in the
  // dashboard mode, I see them in the active trip mode as well").
  var MOCK_TRIP_KEY = 'draft:current';
  var SIM_TRIP_KEY = 'sim:current';

  /**
   * The key for THIS surface's meal state.
   *
   * With no trip it is always the one draft bucket, never the draft's own
   * fingerprint: the fingerprint changes as soon as the user types a
   * destination in the designer, which would orphan the picks this state
   * deliberately allows. A fingerprint only makes sense for a trip that
   * exists — which is exactly what `_hasTrip()` asks.
   */
  /**
   * The SIMULATOR's bucket — read from the store's ONE declaration, so the
   * panel, the compact card, the full widget and the rail badge cannot name
   * different keys for the dashboard's sandbox.
   */
  function _simKey() {
    var M = _meals();
    if (M && typeof M.DASHBOARD_TRIP_KEY === 'string' && M.DASHBOARD_TRIP_KEY) return M.DASHBOARD_TRIP_KEY;
    return SIM_TRIP_KEY;
  }

  // THE CREATE-TIME FILL HAPPENS ONCE. `createdAt` is stamped once by the
  // designer's Create writer, so it identifies the trip across every later
  // edit; the meal store's trip key is the fallback for a draft without it.
  var AUTOFILL_APPLIED_KEY = 'td_hnp_autofill_applied';
  function _autofillAppliedId() {
    try {
      var d = _draft() || {};
      var created = String(d.createdAt || '').trim();
      if (created) return 'created:' + created;
    } catch (_) { /* fall through to the store key */ }
    try { return 'trip:' + String(_tripKey() || ''); } catch (_) { return ''; }
  }
  function _readAutofillApplied() {
    try {
      var raw = (typeof window !== 'undefined' && window.localStorage)
        ? window.localStorage.getItem(AUTOFILL_APPLIED_KEY) : null;
      return raw ? String(raw) : '';
    } catch (_) { return ''; }
  }
  function _markAutofillApplied(id) {
    try {
      if (typeof window !== 'undefined' && window.localStorage && id) {
        window.localStorage.setItem(AUTOFILL_APPLIED_KEY, id);
      }
    } catch (_) { /* storage unavailable — the fill simply runs again */ }
  }

  function _tripKey() {
    var M = _meals();
    // THE SURFACE DECIDES FIRST. `surfaceTripKey` is the store's rule for "which
    // bucket does this surface mean", and it reads the DRAFT — so on the
    // dashboard it answered the created trip and the panel painted the
    // simulator's numbers beside the trip's picks. The dashboard is the
    // simulated surface (`_dashboardSurface`), so its bucket is the simulated
    // one; the store's rule only speaks for surfaces that have a real trip.
    if (_dashboardSurface()) return _simKey();
    // The bucket rule is the STORE's (`surfaceTripKey`): the compact card and
    // its full widget name the same bucket, so a pick made here cannot be
    // invisible there. Older stores (and the panel's test doubles) only have
    // `mealTripKey`; the fallback below is that same rule, kept for them.
    if (M && typeof M.surfaceTripKey === 'function') {
      try { return M.surfaceTripKey(_draft()); } catch (_) { /* fall through */ }
    }
    if (!_hasTrip()) return MOCK_TRIP_KEY;
    try { return M ? M.mealTripKey(_draft()) : MOCK_TRIP_KEY; } catch (_) { return MOCK_TRIP_KEY; }
  }

  /**
   * Move the trip-less picks into the first real trip.
   *
   * The no-trip state lets a user build a whole list — picks, servings per day,
   * a shelf and a shopping list — and then they create the trip it was always
   * about. Leaving that work under the old key would make every one of those
   * actions a rehearsal, so the bucket follows them in, ONCE, and only into an
   * empty trip: a real trip's own choices are never overwritten.
   *
   * Runs from `refresh`, not from the renderer: a paint must not mutate storage.
   */
  function _adoptMockTrip(withStore) {
    var M = _meals();
    if (!M || typeof M.adoptTrip !== 'function') return false;
    var to = _tripKey();
    // Only a REAL trip adopts, and only the pre-trip bucket moves into it. The
    // dashboard's simulator bucket is a scenario, not a rehearsal: a trip must
    // never inherit it (the guard reads the key, not the mode, so a stale mode
    // global cannot turn a sandbox into a trip's list).
    if (to === MOCK_TRIP_KEY || to === _simKey()) return false;
    var moved = false;
    try { moved = withStore(function () { return M.adoptTrip(MOCK_TRIP_KEY, to); }); } catch (_) { moved = false; }
    return !!moved;
  }

  /**
   * Is this pane on the DASHBOARD?
   *
   * The dashboard is the planning sandbox — the place to ask "what would this
   * look like" — not a view of the trip that is already under way. Reading the
   * created draft there made one card answer two questions: its numbers were
   * the trip's, while the user was exploring scenarios (user decision 2026-10:
   * "if we are in the dashboard … treat it as if there were no active trip, so
   * we show the live simulator data only"). The Active Trip surface keeps the
   * trip's own plan, picks and shopping list.
   *
   * Only an EXPLICIT dashboard mode triggers this. A surface that states no
   * mode (a panel mounted outside the shell, a bundled harness) keeps the trip
   * semantics — the answer to "which trip am I planning for" is not something
   * this predicate may invent from a missing global.
   */
  function _dashboardSurface() {
    try {
      return !!(window.globalShellMode && window.globalShellMode.currentMode === 'dashboard');
    } catch (_) { return false; }
  }

  /**
   * Is there a trip to plan for? The designer's own required field is the date,
   * and this panel's copy promises the targets fill in once a trip's destination
   * and DATES are set — so a date is what "a trip" means here. Without one the
   * scenario behind the numbers is the DEFAULTS scenario, and presenting default
   * targets next to "No trip plan yet" is the contradiction this predicate ends.
   */
  function _hasTrip() {
    // The dashboard simulates (see `_dashboardSurface`): its plan, pile and
    // shopping list are the SCENARIO's, never the running trip's.
    if (_dashboardSurface()) return false;
    var d = _draft() || {};
    // THE CREATE-TRIP GATE (`src/stores/tripGate.mjs`) answers for every plugin:
    // one rule for "is this draft a trip the user created?", so the planner, the
    // meal buckets and the gear pack cannot disagree — and a previous trip's
    // stored data (see the consumption store's trip stamp) is refused by the
    // same identity.
    var G = (typeof window !== 'undefined') ? window.TripGate : null;
    if (G && typeof G.hasTrip === 'function') {
      try { return !!G.hasTrip(d); } catch (_) { /* gate threw → the store's rule */ }
    }
    var M = _meals();
    if (M && typeof M.hasSurfaceTrip === 'function') {
      try { return !!M.hasSurfaceTrip(d); } catch (_) { /* fall back to the local test */ }
    }
    // Two questions, and the panel needs BOTH: does this draft describe a trip
    // (a date), and is it a trip the user actually CREATED? A draft is only the
    // latter when the Create Trip writer stamped it (the created-trip marker
    // contract in js/views/trip-designer/draft.mjs) — a prefill hand-off or a
    // form the user merely looked at reads as no trip at all, so this panel
    // never shows targets, a plan or a shopping list for it. Without the seam
    // (partial boot) the date test alone decides, as it did before.
    if (typeof window !== 'undefined' && typeof window.tdDraftIsCreated === 'function') {
      try { if (!window.tdDraftIsCreated(d)) return false; } catch (_) { /* seam failed → date test decides */ }
    }
    return !!(d.startDate || d.endDate);
  }

  /**
   * The scenario's own result, via the widget's published bridge. Null when the
   * bridge is not loaded yet — the panel then states that it has no targets
   * rather than showing zeros as if they were measurements.
   */
  /**
   * The scenario plus the water this plan actually CARRIES.
   *
   * `calculateScenario` derives the trip's water REQUIREMENT from the body, so a
   * user stepping the Water Carry row up was changing a pack row and nothing
   * else — the resupply legs kept measuring the body's need against the 3 L cap
   * and stayed quiet while the bag held 8 L (user report: "if I add too much
   * water, I don't see anything related to resupply"). The stepper value IS the
   * load, so it is handed to the engine, which raises the per-leg need to it and
   * flags the legs that cannot be carried. Read from `_packAdjust` only (the
   * user's own hand): the derived rows are computed FROM a scenario, and asking
   * them here would be the loop this avoids.
   */
  function _withCarriedWater(scenario) {
    try {
      var litres = Number(_packAdjust && _packAdjust.water);
      var cook = _cookWaterL();
      var foodKg = _pickedFoodKg();
      if (!scenario || typeof scenario !== 'object') return scenario;
      if (!(litres > 0) && !(cook > 0) && !(foodKg > 0)) return scenario;
      var out = {};
      for (var k in scenario) {
        if (Object.prototype.hasOwnProperty.call(scenario, k)) out[k] = scenario[k];
      }
      if (litres > 0) out.carriedWaterL = litres;
      if (cook > 0) out.cookWaterL = cook;
      if (foodKg > 0) out.foodKgCarried = foodKg;
      return out;
    } catch (_) { return scenario; }
  }

  /**
   * The water the picked meals need to be cooked or rehydrated, in litres.
   *
   * Read from the picks directly (`cookWaterForSelection` is the planner's own
   * sum), never from `_planResult`: the plan is what this figure is handed TO,
   * so asking it back would be the loop this avoids.
   */
  function _cookWaterKnownL() {
    try {
      var M = _meals();
      var P = _planner();
      if (!M || !P || typeof P.cookWaterForSelection !== 'function') return null;
      var chosen = M.getSelection(_tripKey()) || {};
      var lib = M.listLibrary() || [];
      var n = Number(P.cookWaterForSelection(lib, chosen));
      return isFinite(n) && n >= 0 ? n : null;
    } catch (_) { return null; }
  }

  /** The same figure as a number, 0 when nobody can answer (see above). */
  function _cookWaterL() {
    var known = _cookWaterKnownL();
    return known == null ? 0 : Math.max(0, known);
  }

  /**
   * The picked meals' DRY weight, in kg — what the food carry limit measures.
   *
   * The engine's `foodKg` is the requirement (kcal ÷ density), so a heavy meal
   * never moved it: a 5 kg dinner on a 3,000 kcal day still priced the bag at
   * 0.75 kg and no cap could fire (user report 2026-12-07). The picks' own
   * `gramsTotal` is the figure the rows show, so that is the figure the legs, the
   * cap and the gather line measure.
   */
  function _pickedFoodKg() {
    try {
      var M = _meals();
      var P = _planner();
      if (!M || !P || typeof P.pickedFoodKg !== 'function') return 0;
      var chosen = M.getSelection(_tripKey()) || {};
      var lib = M.listLibrary() || [];
      return Math.max(0, Number(P.pickedFoodKg(lib, chosen)) || 0);
    } catch (_) { return 0; }
  }

  /** One meal's water, through the planner's own reading (override, then kind). */
  function _mealWaterMl(meal) {
    try {
      var P = _planner();
      if (P && typeof P.mealWaterMl === 'function') return P.mealWaterMl(meal);
    } catch (_) { /* no planner → no figure */ }
    return null;
  }

  // ── ONE ENGINE PASS PER PAINT ────────────────────────────────────────────
  // Every figure on this card reads the plan, and each reader used to re-derive
  // it: the hero, the pack rows, the coverage bar, the water line and the plan
  // bar each ran a scenario calculation, of which a trip's resolves the route.
  // MEASURED: 12 scenario passes for one paint (user report 2026-11-22: the full
  // planner takes a while to load). The caches below are scoped to ONE paint
  // (`_paintToken`, bumped by `_bodyHtml` and by `refresh`), so the plan is
  // derived once and every reader shares the answer.
  var _paintToken = 0;
  var _planCache = { scenToken: -1, scen: null, simToken: -1, sim: null, rowsToken: -1, rows: null };
  function _invalidatePlanCache() {
    _planCache = { scenToken: -1, scen: null, simToken: -1, sim: null, rowsToken: -1, rows: null };
  }

  function _scenario() {
    if (_planCache.scenToken === _paintToken) return _planCache.scen;
    var out = _computeScenario();
    _planCache.scenToken = _paintToken;
    _planCache.scen = out;
    return out;
  }

  function _computeScenario() {
    try {
      var calc = _scenarioBridge();
      if (!calc || typeof calc.calculate !== 'function') return null;
      // A STARTED trip's plan is the one it started with (see
      // `HydrationScenario.freezeTripResult`): re-deriving it from a draft that
      // moved mid-trip is how this card and the gear checklist drifted apart.
      // `tripPlanResult` is that precedence as ONE function, shared with the
      // compact card, the pack, the Active Trip and the dialer — so this hero
      // cannot answer a different temperature resolution of the same draft
      // (user report 2026-11-22: 0.4 L here beside the card's 1.1 L).
      // THE DRAFT IS PASSED EXPLICITLY. The designer CREATES trips — there is no
      // "save" afterwards — so the plan that gets frozen at deploy has to be
      // priced from the draft this panel is looking at, not from whatever a
      // no-argument read resolves a moment later (`readTripDraftScenario` reads
      // the stored key, which is a different instant in the deploy sequence).
      // A plan frozen from another draft than the trip was created with is the
      // drift the user reports (2026-12-05).
      if (typeof calc.tripPlanResult === 'function') {
        var plan = calc.tripPlanResult(_draft(), undefined, { cookWaterL: _cookWaterL(), foodKgCarried: _pickedFoodKg() });
        if (plan) return plan;
      }
      var _adj = (typeof calc.readPlanAdjust === 'function') ? calc.readPlanAdjust() : {};
      if (typeof calc.frozenTripResult === 'function') {
        var frozen = calc.frozenTripResult();
        if (frozen) return (typeof calc.applyPlanAdjust === 'function') ? calc.applyPlanAdjust(frozen, _adj) : frozen;
      }
      var scenario = (typeof calc.readTripDraftScenario === 'function')
        ? calc.readTripDraftScenario()
        : calc.normalizeScenario({});
      var _raw = calc.calculate(_withCarriedWater(scenario));
      return (typeof calc.applyPlanAdjust === 'function') ? calc.applyPlanAdjust(_raw, _adj) : _raw;
    } catch (_) { return null; }
  }

  /**
   * The simulator's scenario: the SHARED builder over the shared patch, through
   * the SAME engine a real trip uses.
   *
   * `dashboardScenario()` applies the draft, the user's profile body, the
   * stored patch, `resupplyDays` (which `normalizeScenario` would drop) and the
   * resolved party — the user, the selected crew, then synthetic companions.
   * Nothing about the scenario is rebuilt here, so the compact card, Nearby
   * Trails and the Active Trip compute the identical trip from the identical
   * state. Returns null when the engine is not loaded — the card then stays
   * hidden rather than showing zeros as measurements.
   */
  function _simScenario() {
    if (_planCache.simToken === _paintToken) return _planCache.sim;
    var out = _computeSimScenario();
    _planCache.simToken = _paintToken;
    _planCache.sim = out;
    return out;
  }

  function _computeSimScenario() {
    try {
      var api = _simApi();
      if (!api) return null;
      return api.calculate(_withCarriedWater(api.dashboardScenario(_draft())));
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

  /**
   * The plan, or null together with WHY it is null. The two reasons are
   * different problems for the user and must never be told the same way:
   *   'engine-missing' — the planner/library never arrived on this page;
   *   'derive-failed'  — the planner is here but threw on this trip's inputs.
   * Both used to be reported as "the engine has not loaded yet, reload", which
   * was wrong for the second case and unfixable by reloading in either.
   */
  var _renderPlanResult = undefined;
  var _renderPlanActive = false;

  function _planResult() {
    if (_renderPlanActive && _renderPlanResult !== undefined) return _renderPlanResult;
    var M = _meals();
    var P = _planner();
    if (!P || typeof P.deriveMealPlan !== 'function' || !M) {
      var _no = { plan: null, reason: 'engine-missing' };
      if (_renderPlanActive) _renderPlanResult = _no;
      return _no;
    }
    // No trip yet -> the simulator's own scenario. The plan is derived from the
    // SAME engine on the SAME inputs a real trip would give it, so what the user
    // sees before planning is what they will see after creating the trip.
    var sim = !_hasTrip();
    var scen = sim ? _simScenario() : _scenario();
    var days = sim ? _simDays : ((scen && scen.tripDays) || 1);
    // The simulator's totals are for the WHOLE party; a meal plan is per person
    // (nobody packs 9,400 kcal a day for themselves). The divisor is the party
    // the builder RESOLVED (the user + the selected crew + companions), not the
    // pill's number — a ticked crew member that grows the party must divide it
    // too, or the plan would feed five people from four portions.
    // A MEAL PLAN FEEDS PEOPLE. `totalCalories` is the human + pet aggregate, so
    // planning the human menu against it fed the trip the dog's kibble a SECOND
    // time as meals: a 2-day walk with one dog planned 6,113 kcal a day when the
    // walker needs 4,075, and the picks read 155% of the day (user report
    // 2026-12-07). `humanCalories` is the people's share, which is what a menu
    // covers; the animals keep their own Pet Food row.
    var calories = (scen && Number(scen.humanCalories) > 0)
      ? Number(scen.humanCalories)
      : (scen && scen.totalCalories);
    if (sim && scen) {
      var party = (Array.isArray(scen.people) && scen.people.length) ? scen.people.length : _simPeople;
      if (party > 1 && calories) calories = calories / party;
    }
    try {
      var lib = M.listLibrary();
      var draft = _draft();
      var plan = P.deriveMealPlan({
        totalCalories: calories,
        humanCalories: scen && scen.humanCalories,
        protein: scen && scen.protein,
        tripDays: days,
        library: lib,
        // The picks are the picks in BOTH states. With no trip `_tripKey()` is
        // the draft's stable "no trip yet" key, so a scenario's picks are a real
        // list (one the user can add to, measure and shop from), not a preview.
        chosen: M.getSelection(_tripKey()),
        hotAvailable: sim ? (_simDays > 1) : _hotAvailable(),
        tempKey: sim ? _simTemp : undefined,
        activity: sim ? _simActivity : _tripActivityInput(draft),
        // The scenario's own ACTIVE hours when it has them: a trip with a route
        // is priced from its moving time, and handing the planner the raw 8h
        // window would call a 2h run a "long trip" again (see
        // HydrationScenario.tripDraftScenario).
        //
        // THIS MUST HOLD FOR THE SIMULATOR TOO. It used to pass `undefined` on
        // the dashboard, which silently switched OFF every duration rule
        // (the quick-trip prep filter and the servings bound): a running day
        // trip under 6 h was fed four servings of boiled-at-home potatoes, and
        // no gate could see it because the rules only fire on a number
        // (user report 2026-12-04). `_simScenario()` is built by the same engine
        // as a real trip, so it knows the same hours.
        durationHours: (((scen && Number(scen.activeHours)) || 0)
          || (draft && (Number(draft.durationHours) || Number(draft.hours) || Number(draft.totalHours)))),
        // The panel IS the library now, so every meal in a slot has to be
        // present: the old cap of five was exactly what forced "My meals" to be
        // a second, longer list of the same meals. Ranking is unchanged — the
        // cap only ever hid the tail.
        limit: Math.max(1, lib.length),
        // The switch's own promise ("one sweet option at the top of each meal
        // time") is kept by the PLANNER, the one place that ranks ideas — the
        // panel only says whether it is on.
        sweet: _sweet
      });
      if (!plan) { var _fail = { plan: null, reason: 'derive-failed' }; if (_renderPlanActive) _renderPlanResult = _fail; return _fail; }
      var _ok = { plan: _withOwnMeals(plan, lib), reason: null };
      if (_renderPlanActive) _renderPlanResult = _ok;
      return _ok;
    } catch (_) { var _err = { plan: null, reason: 'derive-failed' }; if (_renderPlanActive) _renderPlanResult = _err; return _err; }
  }

  var _renderMealMap = null;

  function _mealById(id) {
    var M = _meals();
    if (_renderPlanActive) {
      if (!_renderMealMap) {
        _renderMealMap = Object.create(null);
        var library = M ? M.listLibrary() : [];
        for (var i = 0; i < library.length; i++) {
          var m = library[i];
          if (m && m.id) _renderMealMap[String(m.id)] = m;
        }
      }
      return _renderMealMap[String(id)] || null;
    }
    var library = M ? M.listLibrary() : [];
    for (var i = 0; i < library.length; i++) { if (library[i] && library[i].id === id) return library[i]; }
    return null;
  }

  function _mealName(meal) {
    if (!meal) return '';
    var P = _planner();
    try { return P ? P.mealText(meal, _locale(), 'name') : ''; } catch (_) { return ''; }
  }

  /** The name shown on any surface (a row, the sub-panel head): the planner's
   * locale-aware text, the document's own English name, then the generic label.
   * One helper, so the head and the row can never disagree about a meal. */
  function _mealDisplayName(meal) {
    if (!meal) return '';
    return _mealName(meal) || (meal.en && meal.en.name) ||
      _t('panel.hydrationNutrition.untitledMeal', 'Untitled meal');
  }

  // The ingredient-line reader, the quantity formatter and the list derivation
  // that used to live here are `js/services/MealShoppingList.mjs` now: the full
  // widget states the same "how many to buy" number, and a second copy of the
  // arithmetic is the disagreement the derived list exists to prevent. The panel
  // reaches it through `_shopping()` (below) and supplies only what it owns —
  // the locale-aware meal names and ingredient lines — so nothing about the
  // rows' arithmetic is a panel decision any more.

  /**
   * One meal's ingredient lines, as written (and translated) for the reader.
   *
   * ONE extractor, used by the shopping list and by the row's pantry chip, so
   * "what this meal needs" cannot mean two different things on one screen.
   */
  function _mealIngredients(meal) {
    var P = _planner();
    try { return (P ? P.mealText(meal, _locale(), 'ingredients') : null) || []; } catch (_) { return []; }
  }

  /**
   * One meal's method steps, in the active locale.
   *
   * ONE reader for the method, the way `_mealIngredients` is for the list: the
   * recipe view prints it as a numbered list and the cook-along guide walks
   * through it one step at a time, and two extractors would eventually let the
   * guide count steps the recipe does not show.
   */
  function _mealMethod(meal) {
    var P = _planner();
    try { return (P ? P.mealText(meal, _locale(), 'steps') : null) || []; } catch (_) { return []; }
  }

  /**
   * A meal's clean-up guidance — '' for an eat-as-is meal.
   *
   * ONE rule, two readers: the details pane's notes view and `_mealNotes` (which
   * the log row and the printed sheets quote). The clean-up text the planner
   * ships is cold-soak advice — a jar, four hours, a rinse — so a `nocook` meal
   * has nothing for it to explain and it travels nowhere (user request: "if no
   * cook item do not show the cold soak clean up section").
   */
  function _cleanupTextFor(meal) {
    if (!meal || meal.kind === 'nocook') return '';
    var text = '';
    try {
      var P = _planner();
      if (P && typeof P.mealText === 'function') {
        var c = P.mealText(meal, _locale(), 'cleanup') || P.mealText(meal, _locale(), 'clean');
        if (Array.isArray(c)) text = c.filter(Boolean).join('\n');
        else if (typeof c === 'string') text = c;
      }
    } catch (_) { text = ''; }
    if (!text && meal.cleanupNotes) text = String(meal.cleanupNotes || '');
    if (!text && meal.cleanNotes) text = String(meal.cleanNotes || '');
    return text;
  }

  /**
   * A meal's own words: its free-text note plus the prep and clean-up guidance
   * the planner publishes.
   *
   * ONE reader, so the details pane's Notes view, the log row's 📝 door and both
   * printed sheets quote the same sentences. Meals have no simple `notes` field
   * in the planner, so a reader that looked for one would silently print nothing.
   */
  function _mealNotes(meal) {
    if (!meal) return '';
    var parts = [];
    var own = String((meal.notes || meal.note || '') || '').trim();
    if (own) parts.push(own);
    try {
      var P = _planner();
      if (P && typeof P.mealText === 'function') {
        var cook = P.mealText(meal, _locale(), 'prep');
        // The SAME rule as the pane (`_cleanupTextFor`): a no-cook meal has no
        // clean-up for a soak to explain, and this string is what the log row
        // and the printed sheets quote.
        var clean = _cleanupTextFor(meal);
        if (Array.isArray(cook)) cook = cook.filter(Boolean).join(' ');
        if (Array.isArray(clean)) clean = clean.filter(Boolean).join(' ');
        if (typeof cook === 'string' && cook.trim()) parts.push(cook.trim());
        if (typeof clean === 'string' && clean.trim()) parts.push(clean.trim());
      }
    } catch (_) { /* no planner on this surface */ }
    return parts.join('\n');
  }

  /** The guide's steps for the meal whose pane is open, and where it is at. */
  function _cookGuideState(meal) {
    var steps = _cookStepsFor(_mealIngredients(meal), _mealMethod(meal));
    if (!steps.length) return null;
    var state = _cookProgressFor(meal.id, steps.length);
    return { steps: steps, state: state, current: steps[state.at] };
  }

  function _cookCurrentStep() {
    var meal = _selectedMealId ? _mealById(_selectedMealId) : null;
    if (!meal) return null;
    var guide = _cookGuideState(meal);
    return guide ? guide.current : null;
  }

  function _cookCurrentIndex(meal) {
    var guide = meal ? _cookGuideState(meal) : null;
    return guide ? guide.state.at : 0;
  }

  /**
   * How much of this meal the user already has: `{ total, missing }`.
   *
   * `missing` counts the meal's ingredient LINES that are not on the trip's
   * shelf, using the same normalised keys the shopping list ticks off — so the
   * chip on a row and the list in the Shopping tab are the same arithmetic, and
   * putting an item back changes both.
   *
   * A meal with no ingredient lines reports `total: 0` and the caller renders no
   * chip: "all in your cupboard" about a recipe we know nothing about would be
   * a claim, not a fact.
   */
  function _mealPantry(meal, pantry) {
    var M = _meals();
    var lines = _mealIngredients(meal);
    var shelf = pantry || {};
    var total = 0;
    var missing = 0;
    for (var i = 0; i < lines.length; i++) {
      var raw = String(lines[i] || '').trim();
      if (!raw) continue;
      var key = '';
      try { key = M ? M.normalizeItemKey(raw) : raw.toLowerCase(); } catch (_) { key = raw.toLowerCase(); }
      if (!key) continue;
      total++;
      if (!shelf[key]) missing++;
    }
    return { total: total, missing: missing };
  }

  /**
   * The trip's shopping list: every ingredient line its picks imply, scaled by
   * the servings it carries, plus the lines the user added by hand.
   *
   * The derivation is `js/services/MealShoppingList.mjs` — ONE owner, because
   * the full widget states the same "how many to buy" number and a second copy
   * would be a second answer. The panel supplies what only it knows: the meals
   * by id, their locale-aware names and ingredient lines, and the store's own
   * key normaliser. Nothing here decides what the rows contain.
   *
   * An empty array when the service has not arrived yet: the panel is a classic
   * include and the shell publishes it before any panel mounts, so this is the
   * partial-boot case only — and a list derived by a second implementation would
   * be worse than a list that appears one repaint later.
   */
  function _shopItems(chosen) {
    var S = _shopping();
    if (!S || typeof S.deriveShoppingItems !== 'function') return [];
    var M = _meals();
    var extraMap = {};
    try {
      if (M && typeof M.getExtras === 'function') extraMap = M.getExtras(_tripKey()) || {};
    } catch (_) { extraMap = {}; }
    var list = [];
    try {
      list = (S.deriveShoppingItems({
        chosen: chosen || {},
        extras: extraMap,
        mealById: _mealById,
        ingredientLines: _mealIngredients,
        mealName: _mealName,
        normalizeItemKey: (M && typeof M.normalizeItemKey === 'function') ? M.normalizeItemKey : null,
      }) || []).slice();
    } catch (_) { return []; }
    // ELECTROLYTES are added to the trip by the plan, so they are bought with
    // it (user request: "electrolytes should be part of the shopping list if
    // added"). One extra line, only while the plan carries tabs — the same
    // derived row the pack is asked to carry.
    try {
      var tabsAmount = 0;
      var hydRows = _derivedPackRows() || [];
      for (var hi = 0; hi < hydRows.length; hi++) {
        var row = hydRows[hi];
        if (!row || String(row._hydKey || '') !== 'electrolytes') continue;
        tabsAmount += Math.max(0, Math.round(Number(row.weight) / 5) || 0);
      }
      if (tabsAmount > 0) {
        var tabsLabel = _t('panel.hydrationNutrition.electrolytesItem', 'Electrolyte tabs');
        var tabsKey = tabsLabel;
        try { tabsKey = M ? M.normalizeItemKey(tabsLabel) : tabsLabel.toLowerCase(); } catch (_) { tabsKey = tabsLabel.toLowerCase(); }
        var already = false;
        for (var li = 0; li < list.length; li++) {
          if (list[li] && list[li].key === tabsKey) { already = true; break; }
        }
        if (!already) {
          list.push({
            key: tabsKey,
            label: tabsLabel,
            meal: _t('panel.hydrationNutrition.fromPlan', 'the plan'),
          });
        }
      }
    } catch (_) { /* no plan rows → no electrolyte line */ }
    return list;
  }

  /**
   * How the list splits — `{ total, toBuy, owned }` — from the SAME service the
   * widget's dashboard mode counts with. Ownership is the shelf and nothing
   * else, so "to buy" is literally "the items the pantry does not name".
   */
  function _countToBuy(items, pantry) {
    var S = _shopping();
    if (S && typeof S.countToBuy === 'function') {
      try {
        var c = S.countToBuy(items, pantry);
        if (c && typeof c.total === 'number') return c;
      } catch (_) { /* fall through to the plain count */ }
    }
    // No service (partial boot): count what is here rather than claiming zero.
    var list = items || [];
    var owned = 0;
    for (var i = 0; i < list.length; i++) if (pantry && pantry[list[i].key]) owned++;
    return { total: list.length, toBuy: list.length - owned, owned: owned };
  }

  /**
   * Read the pantry jar the CURRENT render uses. The hero's basket measure, the
   * consumption hero's done count and the column heads all read the SAME jar, so
   * they cannot drift as the pantry changes. The built-in jar — `_pantryNow()` —
   // is what the widget's dashboard mode counts with, so the two surfaces agree.
   */
  function _pantryNow() {
    var S = _shopping();
    if (S && typeof S.pantryNow === 'function') return S.pantryNow();
    var store = _pantryStore();
    return store || {};
  }

  /**
   * Read the shop items the CURRENT render uses. The hero's basket measure counts
   * from the SAME list the card below it renders, so "to buy" cannot disagree
   * with the column you are looking at. Re-deriving the list here (from the
   * meal store directly) is the bug: the meal store is the SOURCE of the
   // list, not the list the rendered card already shows — which is why a fresh
   // basket computed from `_shopItems` ignores the meal store and the column
   // heads keep that stale number while the hero refreshes from the meal store
   // alone.
   */
  function _shopItemsCurrent() {
    var S = _shopping();
    if (S && typeof S.shopItemsCurrent === 'function') return S.shopItemsCurrent();
    var chosen = _chosenNow();
    return _shopItems(chosen);
  }

  // ═══ Markup ═══════════════════════════════════════════════════════════════

  /**
   * One card: a label head (title + optional meta), the body it introduces, and
   * — for the Meal plan only — the VERTICAL RAIL on the card's trailing edge
   * that folds it. The rail is what the card collapses onto: the body and head
   * leave the flow and the card becomes a slim spine carrying the rotated title
   * and the expand chevron, so the component folds LATERALLY (user request:
   * "a vertical sidebar toggle that collapse and expand laterally the
   * component") instead of only hiding its rows under the head.
   *
   * The head itself is not the control: when the whole label row was the button
   * it read as card chrome that happened to also hide things, and a click on
   * the title (to select text, or just to aim at nothing) collapsed a card. The
   * rail is a separate button, so the title stays a label. There is no
   * "Collapse all": one fold control, one decision.
   *
   * The state is read at render time from `td_hnp_plan_collapsed`, so a reload
   * — not just a repaint — opens the card the way the reader left it.
   *
   * `headExtraHtml` is the card-wide CONTROL that is not a label — the
   * AUTO/MANUAL chip, which governs both sections of "On this trip" — so it
   * sits on the head line, before the fold button, rather than inside either
   * section it applies to.
   */
  function _sideDrawerApi() {
    return (typeof window !== 'undefined' && window.SideDrawer) ? window.SideDrawer : null;
  }

  function _planLayoutClass(folded) {
    var sd = _sideDrawerApi();
    if (sd && typeof sd.layoutClass === 'function') {
      return sd.layoutClass({ open: true, collapsed: !!folded });
    }
    return 'td-side-drawer-layout ' + (folded
      ? 'td-side-drawer-layout--collapsed'
      : 'td-side-drawer-layout--open');
  }

  function _planDrawerClass(folded) {
    var sd = _sideDrawerApi();
    if (sd && typeof sd.drawerClass === 'function') {
      return sd.drawerClass({ collapsed: !!folded });
    }
    return 'td-side-drawer' + (folded ? ' td-side-drawer--collapsed' : '');
  }

  function _simLayoutClass(folded) {
    var sd = _sideDrawerApi();
    var cls = '';
    if (sd && typeof sd.layoutClass === 'function') {
      cls = sd.layoutClass({ right: true, open: true, collapsed: !!folded, autoHide: !!_simAutoHide });
    } else {
      cls = 'td-side-drawer-layout td-side-drawer-layout--right ' + (folded
        ? 'td-side-drawer-layout--collapsed'
        : 'td-side-drawer-layout--open');
    }
    if (_simAutoHide && !folded && cls.indexOf('td-side-drawer-layout--autohide') === -1) {
      cls += ' td-side-drawer-layout--autohide';
    }
    return cls;
  }

  function _simDrawerClass(folded) {
    var sd = _sideDrawerApi();
    if (sd && typeof sd.drawerClass === 'function') {
      return sd.drawerClass({ collapsed: !!folded });
    }
    return 'td-side-drawer' + (folded ? ' td-side-drawer--collapsed' : '');
  }

  function _drawerCardHtml(kind, title, metaHtml, bodyHtml, packSyncHtml, headExtraHtml) {
    var folded = kind === 'sim' ? _simFolded : _planFolded;
    var drawerId = kind === 'sim' ? 'hnp-sim-drawer' : 'hnp-plan-drawer';
    var bodyId = kind === 'sim' ? 'hnp-card-sim' : 'hnp-card-plan';
    var drawerClass = kind === 'sim' ? _simDrawerClass(folded) : _planDrawerClass(folded);
    var toggleLabel = _t('panel.hydrationNutrition.cardToggle', 'Show or hide {card}').replace('{card}', title);
    var actionsHtml;
    if (kind === 'sim') {
      var simCollapseLabel = folded
        ? _t('panel.hydrationNutrition.expandSim', 'Expand scenario')
        : _t('panel.hydrationNutrition.collapseSim', 'Collapse scenario');
      var simAutoHideLabel = _t('panel.hydrationNutrition.autoHideSim', 'Auto-hide drawer');
      var simCloseLabel = _t('panel.hydrationNutrition.closeSim', 'Close scenario');
      actionsHtml =
        '<div class="td-side-drawer__actions sim-cockpit-top-actions hnp-sim-top-actions">' +
          '<button type="button" class="hnp-drawer-action td-side-drawer__action td-side-drawer__action--collapse" id="btn-collapse-hnp-sim-drawer" data-td-side-drawer="collapse" aria-expanded="' + (folded ? 'false' : 'true') + '" aria-controls="' + bodyId + '" title="' + _esc(simCollapseLabel) + '" aria-label="' + _esc(simCollapseLabel) + '">' +
            '<span aria-hidden="true"><svg class="ul-ico-svg hnp-ui-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m9 18 6-6-6-6"></path></svg></span>' +
          '</button>' +
          '<button type="button" class="hnp-drawer-action td-side-drawer__action td-side-drawer__action--autohide hnp-sim-autohide-btn' + (_simAutoHide ? ' is-on' : '') + '" id="btn-autohide-hnp-sim-drawer" data-td-side-drawer="autohide" aria-pressed="' + (_simAutoHide ? 'true' : 'false') + '" title="' + _esc(simAutoHideLabel) + '" aria-label="' + _esc(simAutoHideLabel) + '">' +
            '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11z"></path><circle cx="12" cy="10" r="2.5"></circle></svg>' +
          '</button>' +
        '</div>';
    } else {
      actionsHtml =
        '<div class="td-side-drawer__actions">' +
          '<button type="button" class="hnp-drawer-toggle td-side-drawer__toggle" data-td-side-drawer="collapse"' +
            ' aria-expanded="' + (folded ? 'false' : 'true') + '"' +
            ' aria-controls="' + bodyId + '"' +
            ' aria-label="' + _esc(toggleLabel) + '" title="' + _esc(toggleLabel) + '">' +
            '<span class="hnp-drawer-chevron" aria-hidden="true">' +
              '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">' +
                '<path d="m9 6 6 6-6 6"></path>' +
              '</svg>' +
            '</span>' +
          '</button>' +
        '</div>';
    }
    return '<aside class="' + drawerClass + ' hnp-card hnp-card--' + kind + '" id="' + drawerId + '" aria-label="' + _esc(title) + '">' +
      '<div class="td-side-drawer__top hnp-card-head">' +
        '<div class="td-side-drawer__title-wrap">' +
          '<span class="td-side-drawer__title hnp-card-title">' + _esc(title) + '</span>' +
          (metaHtml || '') +
          (headExtraHtml || '') +
        '</div>' +
        actionsHtml +
      '</div>' +
      '<div class="td-side-drawer__body hnp-card-body" id="' + bodyId + '"' + (folded ? ' hidden' : '') + '>' + bodyHtml + (packSyncHtml || '') + '</div>' +
      '</aside>';
  }

  function _cardHtml(kind, title, metaHtml, bodyHtml, packSyncHtml, headExtraHtml) {
    if (kind === 'sim') {
      // The no-trip scenario is a canonical SideDrawer: the scenario dials sit
      // in a right drawer beside the plan/picks layout. Collapsing parks its
      // body and lets its header row become the narrow rail. The choice keeps
      // its own persisted key.
      return _drawerCardHtml(kind, title, metaHtml, bodyHtml, packSyncHtml, headExtraHtml);
    }
    return '<div class="hnp-card hnp-card--' + kind + '">' +
      '<div class="hnp-card-head">' +
        '<span class="hnp-card-title">' + _esc(title) + '</span>' +
        (metaHtml || '') +
(headExtraHtml || '') +
      '</div>' +
      '<div class="hnp-card-body" id="hnp-card-' + kind + '">' + bodyHtml + (packSyncHtml || '') + '</div>' +
      '</div>';
  }

  function _fitClass(fit) {
    return 'hnp-fit--' + (fit === 'spot' ? 'spot' : (fit === 'close' ? 'close' : 'stretch'));
  }

  /**
   * A row's verdict against what this meal time STILL needs.
   *
   * ONE function, because the switch that offers to show "only food that fits"
   * and the chip that says whether a row fits must reach the same answer. The
   * planner's `idea.fit` compares a meal with the WHOLE slot target, so on a
   * half-fed meal time it calls an overfilling row "close" while the row itself
   * prints "+250 over" — and the switch, reading the planner, kept showing rows
   * it had just labelled off target (user question 2026-12-07: "is this really
   * working?").
   *
   * @returns {'spot'|'close'|'stretch'|'extra'} `spot` fits the open gap, `close`
   *   exceeds it by at most a quarter, `stretch` beyond that, `extra` a meal time
   *   already full. A slot that states no target answers the planner's band.
   */
  function _rowFitBand(idea, slotTarget, slotPicked) {
    var kcal = Number(idea && idea.kcalTotal) || 0;
    if (!(slotTarget > 0)) return String((idea && idea.fit) || 'stretch');
    var gap = slotTarget - (Number(slotPicked) || 0);
    if (gap <= 0) return 'extra';
    if (kcal <= gap) return 'spot';
    return (kcal <= gap * 1.25) ? 'close' : 'stretch';
  }

  // ── Traits and the derived weight band ────────────────────────────────
  // The catalog documents a CLOSED tag vocabulary and derives the weight band
  // from `grams`; this panel is a classic include, so the band comes from the
  // store (which re-exports MealCatalog's `weightBand`) and both are rendered
  // as TEXT. `ultra` / `one-pot` are slugs — a reader gets "Ultra light",
  // "One pot" in their own language.
  var _TAG_KEYS = {
    'cold-soak': ['tagColdSoak', 'Cold soak'],
    'one-pot': ['tagOnePot', 'One pot'],
    'high-carb': ['tagHighCarb', 'High carb'],
    'quick-energy': ['tagQuickEnergy', 'Quick energy'],
    'one-hand': ['tagOneHand', 'One hand'],
    'freeze-dried': ['tagFreezeDried', 'Freeze-dried'],
    // What the meal CARRIES (the catalog's vocabulary): the planner ranks on
    // kcal/grams/temps, so salt and caffeine are stated here instead.
    'electrolyte': ['tagElectrolyte', 'Electrolyte'],
    'caffeine': ['tagCaffeine', 'Caffeine'],
    // A dessert / treat: the plan's "always include something sweet" switch
    // reads this tag (and the reader's own labels in `bestFor`), so the catalog
    // owns which meals count as sweet.
    'sweet': ['tagSweet', 'Sweet'],
    // Activity tags: what the trip is, not what the meal is made of.
    'run': ['tagRun', 'Running'],
    'bike': ['tagBike', 'Cycling'],
  };
  var _BAND_KEYS = {
    ultra: ['bandUltra', 'Ultra light'],
    light: ['bandLight', 'Light'],
    standard: ['bandStandard', 'Standard'],
    heavy: ['bandHeavy', 'Heavy'],
  };

  function _tagLabel(tag) {
    var def = _TAG_KEYS[String(tag || '')];
    return def ? _t('panel.hydrationNutrition.' + def[0], def[1]) : '';
  }

  function _bandLabel(band) {
    var def = _BAND_KEYS[String(band || '')];
    return def ? _t('panel.hydrationNutrition.' + def[0], def[1]) : '';
  }

  /** The band for this meal, from the store's one derivation. */
  function _mealBand(meal) {
    var M = _meals();
    try {
      if (M && typeof M.weightBand === 'function') return String(M.weightBand(meal && meal.grams) || '');
    } catch (_) { /* no store → no band, never a guessed one */ }
    return '';
  }

  /**
   * The DETAILS pane's chips: the derived weight band, then every trait.
   *
   * The pane is the one surface that lists them (user request: the LIST row's
   * "Standard" / "High carb" pills could go). They are plain text — a chip is
   * never the only way to read a fact — and none of them reuses
   * `data-hnp-plan-tag`, the attribute of the toolbar filter the e2e asserts is
   * GONE.
   */
  function _mealTraitChips(meal) {
    var band = _mealBand(meal);
    var bandName = _bandLabel(band);
    var h = bandName
      ? '<span class="hnp-idea-trait hnp-idea-band" data-hnp-meal-band="' + _esc(band) + '">' + _esc(bandName) + '</span>'
      : '';
    var tags = (meal && meal.tags) || [];
    for (var i = 0; i < tags.length; i++) {
      var label = _tagLabel(tags[i]);
      if (label) {
        h += '<span class="hnp-idea-trait" data-hnp-meal-trait="' + _esc(tags[i]) + '">' + _esc(label) + '</span>';
      }
    }
    return h;
  }

  /**
   * Does this meal answer the search box? The name, the TAGS (slug and label)
   * and the derived weight band — one field, no new toolbar chrome. Typing
   * "one-pot", "one pot" or "ultra" narrows the list to what that means.
   */
  function _mealMatchesQuery(meal, query) {
    if (!query) return true;
    if (_mealDisplayName(meal).toLowerCase().indexOf(query) !== -1) return true;
    var tags = (meal && meal.tags) || [];
    for (var i = 0; i < tags.length; i++) {
      if (String(tags[i]).toLowerCase().indexOf(query) !== -1) return true;
      if (_tagLabel(tags[i]).toLowerCase().indexOf(query) !== -1) return true;
    }
    var bandName = _bandLabel(_mealBand(meal));
    return !!bandName && bandName.toLowerCase().indexOf(query) !== -1;
  }

  function _slotName(slot) {
    if (slot === 'trail') return _t('panel.hydrationNutrition.slotTrail', 'On the trail');
    if (slot === 'dinner') return _t('panel.hydrationNutrition.slotDinner', 'Dinner');
    return _t('panel.hydrationNutrition.slotBreakfast', 'Breakfast');
  }

  /** How close a suggestion is to its slot's target, for picking the best. */
  function _fitRank(fit) {
    return fit === 'spot' ? 0 : (fit === 'close' ? 1 : 2);
  }

  /**
   * The one hint the merged list needs: a brand-new account sees recommendations
   * and nothing says it can write its own meal.
   *
   * Deliberately NOT `.hnp-empty` — this is an invitation under a full list, not
   * an empty state, and it must never be mistaken for one (the plan's mode-empty
   * box is the real empty state, and two of them in one card read as two
   * different problems).
   */
  function _libraryEmptyHtml() {
    return '<div class="hnp-own-hint">' +
      '<span>' + _esc(_t('panel.hydrationNutrition.libraryEmpty', 'No meals of your own yet — Add meal creates one you can plan with.')) + '</span>' +
      // Blue, not grey (user request: "make this blue"): the empty library is
      // the one place the first meal comes from, so it wears the button's own
      // accent weight instead of the quiet one.
      '<button type="button" class="hnp-btn hnp-btn--primary" data-hnp-add-meal="1">' +
        _esc(_t('panel.hydrationNutrition.addFirstMeal', 'Add your first meal')) + '</button>' +
    '</div>';
  }

  /**
   * Guarantee the user's OWN meals are in the list.
   *
   * The planner ranks the whole library, so in production every meal comes back.
   * But this list is now the only place a user can see their own recipes, and a
   * planner that caps, filters or skips one must not be able to hide it — that is
   * exactly the failure the old capped list had. Anything missing is appended to
   * its slot at one serving with no ranking, which is what is true: nothing
   * scored it. It lands after the ranked rows so a non-scored row never pushes a
   * scored one down.
   */
  function _withOwnMeals(plan, lib) {
    if (!plan || !Array.isArray(plan.slots)) return plan;
    var seen = {};
    for (var s = 0; s < plan.slots.length; s++) {
      var ideas = (plan.slots[s] && plan.slots[s].ideas) || [];
      for (var k = 0; k < ideas.length; k++) {
        if (ideas[k] && ideas[k].meal && ideas[k].meal.id) seen[ideas[k].meal.id] = true;
      }
    }
    for (var i = 0; i < lib.length; i++) {
      var meal = lib[i];
      if (!meal || !meal.userOwned || !meal.id || seen[meal.id]) continue;
      var target = null;
      for (var t = 0; t < plan.slots.length; t++) {
        if (plan.slots[t] && plan.slots[t].key === meal.slot) { target = plan.slots[t]; break; }
      }
      if (!target) continue;
      if (!target.ideas) target.ideas = [];
      target.ideas.push({
        meal: meal, fit: 'stretch', kcalTarget: target.kcalTarget || 0, servings: 1,
        kcalTotal: Math.round(Number(meal.kcal) || 0), needsFuel: false, tempFit: true,
      });
    }
    return plan;
  }

  /**
   * The library as a plan-shaped list, for the case where the planner itself is
   * missing or threw.
   *
   * The panel is the library now, so a broken engine must not take the user's
   * own recipes off the screen — that is the one thing here they cannot get
   * back anywhere else. Every meal is listed at one serving with no target and
   * a neutral fit, which is exactly what is true: nothing ranked it.
   */
  function _fallbackPlan() {
    var M = _meals();
    var lib = [];
    try { lib = (M && typeof M.listLibrary === 'function') ? (M.listLibrary() || []) : []; } catch (_) { lib = []; }
    var slots = [];
    for (var i = 0; i < MEAL_SLOT_KEYS.length; i++) {
      var key = MEAL_SLOT_KEYS[i];
      var ideas = [];
      for (var j = 0; j < lib.length; j++) {
        var meal = lib[j];
        if (!meal || meal.slot !== key) continue;
        ideas.push({
          meal: meal, fit: 'stretch', kcalTarget: 0, servings: 1,
          kcalTotal: Math.round(Number(meal.kcal) || 0), needsFuel: false, tempFit: true,
        });
      }
      // Empty slots are omitted: with no target and no ranking, "Dinner —
      // nothing here" is three more boxes saying the error box's sentence.
      if (ideas.length) slots.push({ key: key, kcalTarget: 0, ideas: ideas });
    }
    return { days: 1, kcalPerDay: 0, slots: slots };
  }

  /**
   * Are there meals of the user's own? Used for the one hint the merged list
   * still needs: a brand-new account sees only recommendations, and nothing on
   * screen says they can write their own.
   */
  function _ownMealsCount() {
    var M = _meals();
    try { return (M && typeof M.listUserMeals === 'function') ? (M.listUserMeals() || []).length : 0; } catch (_) { return 0; }
  }

  /**
   * The ids the user has asked not to be offered, read ONCE per render.
   *
   * `isDismissed` re-parses the whole library document, so calling it per row
   * would parse localStorage once per meal; the panel reads the map once and
   * passes it down instead.
   */
  function _dismissedIds() {
    var M = _meals();
    try { return (M && typeof M.dismissed === 'function') ? (M.dismissed() || {}) : {}; } catch (_) { return {}; }
  }

  /** This key's shelf and picks, read the same way the body reads them.
   *  `_applyPlanFilter` repaints only the list, so it has to fetch them itself. */
  function _pantryNow() {
    var M = _meals();
    try { return (M && typeof M.getPantry === 'function') ? (M.getPantry(_tripKey()) || {}) : {}; } catch (_) { return {}; }
  }

  function _chosenNow() {
    var M = _meals();
    try { return (M && typeof M.getSelection === 'function') ? (M.getSelection(_tripKey()) || {}) : {}; } catch (_) { return {}; }
  }

  /**
   * Is the gear pack part of THIS surface?
   *
   * Two questions in one place: the plugin has to be on, and the surface must not
   * be the dashboard. The dashboard is the planning sandbox — meals, picks, the
   * shopping list — while the pack is what a real TRIP carries: its section, its
   * AUTO/MANUAL chip, its row toggles, its "Add to pack" and its gear foot are
   * the Gear Manager's business (user request: "hide anything to do with the
   * gear manager if we are in the dashboard mode. the packing, including the auto
   * and manual mode etc."). Every pack control is gated on this predicate, so
   * the rule has one home rather than eight guards that can drift.
   */
  function _packAvailable() {
    if (_dashboardSurface()) return false;
    try {
      return (typeof window.globalIsPluginEnabled === 'function')
        ? !!window.globalIsPluginEnabled('gearManager')
        : true;
    } catch (_) { return true; }
  }

  /**
   * The COOK chip — one owner for the list row and the details pane, so the two
   * surfaces cannot word or tint "hot" differently. A meal with no stated kind
   * is cold-soak by the library's own default, which is what the list shows.
   */
  function _cookChipHtml(kind) {
    // THREE answers, not two (user request: "it would be nice to know the
    // difference between meals that I do need to cold soak … hot and no cooking
    // meals"): a cold SOAK needs water and time, a hot meal needs a stove, and a
    // no-cook meal needs neither. The old chip called all three "Cold".
    var k = kind === 'hot' ? 'hot' : (kind === 'nocook' ? 'nocook' : 'cold');
    var label = k === 'hot'
      ? _t('panel.hydrationNutrition.kindShortHot', 'Hot')
      : (k === 'nocook'
        ? _t('panel.hydrationNutrition.kindShortNocook', 'No cook')
        : _t('panel.hydrationNutrition.kindShortCold', 'Cold soak'));
    var ico = k === 'hot' ? '🔥' : (k === 'nocook' ? '🥜' : '❄️');
    return '<span class="hnp-idea-cook ' + (k === 'hot' ? 'is-hot' : (k === 'nocook' ? 'is-nocook' : 'is-cold')) + '">' +
      '<span aria-hidden="true">' + ico + '</span> ' + _esc(label) + '</span>';
  }

  /** One details-pane number: value over label, like the hero pills. */
  function _detailStat(value, label) {
    return '<div class="hnp-details-stat"><strong>' + _esc(value) + '</strong>' +
      '<span>' + _esc(label) + '</span></div>';
  }

  /**
   * One meal's details — rendered into the RIGHT INSPECTOR as a sub-panel
   * (`InspectorSlot.openSubPanel`, the Gear Closet's `gear-detail` contract),
   * NOT as a card in this panel's own body.
   *
   * The panel is the LIST; reading a meal's recipe belongs on the detail
   * surface the shell already owns: the overlay sits over the sheet, traps
   * focus, closes on ✕ / backdrop / Escape, and leaves the plan its width.
   * A meal now opens exactly where a gear item does.
   *
   * Returns the sub-panel BODY only — the shell supplies the head (icon + meal
   * name + ✕), the scroll container and the dialog role.
   */
  /**
   * The details pane's forward button, in words: what the press will do, and
   * the two facts about the meal it acts on (already in this trip, already
   * carried in the pack). Text only — it rides on `title`, never on the label
   * the eye scans, because the action is one thing and the state is context.
   */
  function _addButtonHint(picked, inPack) {
    var hint = picked > 0
      ? _t('panel.hydrationNutrition.addAnotherHint', '{n} in this trip — add one more serving')
        .replace('{n}', String(picked))
      : (_hasTrip()
        ? _t('panel.hydrationNutrition.addToTrip', 'Add to this trip')
        : _t('panel.hydrationNutrition.addToPlan', 'Add to the plan'));
    if (inPack) hint += ' · ' + _t('panel.hydrationNutrition.packFact', 'already in your gear pack');
    return hint;
  }

  // ── The cook-along guide ────────────────────────────────────────────────

  /** One of this panel's own JSON maps from browser storage (never throws). */
  function _ownMap(key) {
    try {
      var raw = (typeof window !== 'undefined' && window.TripDialedStorage)
        ? window.TripDialedStorage.get(key) : null;
      var map = raw ? JSON.parse(raw) : null;
      return (map && typeof map === 'object' && !Array.isArray(map)) ? map : {};
    } catch (_) { return {}; }
  }

  function _ownMapWrite(key, map) {
    try {
      if (typeof window !== 'undefined' && window.TripDialedStorage) {
        window.TripDialedStorage.set(key, map || {}, { migrate: true });
      }
    } catch (_) { /* storage unavailable → the guide still works this visit */ }
  }

  /**
   * The guide's progress for one meal, CLAMPED to the steps that exist now.
   *
   * The recipe can change under a stored index (edited ingredients, a different
   * locale with different step counts), so `at` is narrowed to the list in front
   * of the reader instead of trusting the document.
   */
  function _cookProgressFor(mealId, count) {
    if (!_cookProgress) _cookProgress = _ownMap(_COOK_PROGRESS_KEY);
    var raw = (mealId && _cookProgress[mealId]) || null;
    var at = raw ? Math.round(Number(raw.at) || 0) : 0;
    var done = {};
    var gather = {};
    if (raw && raw.done && typeof raw.done === 'object') {
      Object.keys(raw.done).forEach(function (k) {
        var i = Math.round(Number(k));
        if (raw.done[k] === true && i >= 0 && i < count) done[i] = true;
      });
    }
    if (raw && raw.gather && typeof raw.gather === 'object') {
      Object.keys(raw.gather).forEach(function (k) {
        if (raw.gather[k] === true) gather[String(k)] = true;
      });
    }
    return { at: Math.max(0, Math.min(count - 1, at)), done: done, gather: gather };
  }

  function _cookProgressSave(mealId, state) {
    if (!mealId) return;
    if (!_cookProgress) _cookProgress = _ownMap(_COOK_PROGRESS_KEY);
    _cookProgress[mealId] = { at: state.at, done: state.done, gather: state.gather };
    _ownMapWrite(_COOK_PROGRESS_KEY, _cookProgress);
  }

  /** Units a recipe writes a duration in, in both locales. */
  var _STEP_MINUTES = { min: 1, mins: 1, minute: 1, minutes: 1, minuto: 1, minutos: 1 };
  var _STEP_HOURS = { h: 60, hr: 60, hrs: 60, hour: 60, hours: 60, hora: 60, horas: 60 };

  function _stepNumber(v) {
    var n = parseFloat(String(v).replace(',', '.'));
    return isFinite(n) && n > 0 ? n : 0;
  }

  /**
   * The duration a method step asks for, read out of its own sentence.
   *
   * "Simmer 8-10 minutes, stirring" is the one number a cook actually needs a
   * clock for, and the recipe states it in prose. Both locales are matched
   * (the method text is per-locale), a range keeps BOTH ends — the countdown
   * runs to the lower bound so the reader checks early, and the upper bound is
   * what the "time is up" line promises — and a step with no duration returns
   * null rather than a guessed timer.
   */
  function _stepTimer(text) {
    var s = String(text || '');
    if (!s) return null;
    var unit = '(min|mins|minute|minutes|minuto|minutos|h|hr|hrs|hour|hours|hora|horas)';
    var range = new RegExp('(\\d+(?:[.,]\\d+)?)\\s*(?:-|–|—|to|a)\\s*(\\d+(?:[.,]\\d+)?)\\s*' + unit, 'i');
    var single = new RegExp('(\\d+(?:[.,]\\d+)?)\\s*' + unit, 'i');
    var m = range.exec(s);
    var low;
    var high;
    if (m) {
      var mult = (_STEP_MINUTES[m[3].toLowerCase()] || _STEP_HOURS[m[3].toLowerCase()] || 1) * 60;
      low = Math.round(_stepNumber(m[1]) * mult);
      high = Math.round(_stepNumber(m[2]) * mult);
    } else {
      m = single.exec(s);
      if (!m) return null;
      var mult2 = (_STEP_MINUTES[m[2].toLowerCase()] || _STEP_HOURS[m[2].toLowerCase()] || 1) * 60;
      low = high = Math.round(_stepNumber(m[1]) * mult2);
    }
    if (!(low > 0)) return null;
    if (high < low) high = low;
    return { low: low, high: high, text: String(m[0]).trim() };
  }

  /** A step that asks for a WAIT rather than a timed watch ("the night before"). */
  function _stepWait(text) {
    return /overnight|night before|all night|toda la noche|noche anterior/i.test(String(text || ''));
  }

  /** Seconds as a clock: `8:00`, or `4:30:00` once a step runs past an hour. */
  function _fmtClock(sec) {
    var total = Math.max(0, Math.round(Number(sec) || 0));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return h > 0 ? (h + ':' + pad(m) + ':' + pad(s)) : (m + ':' + pad(s));
  }

  /**
   * The guide's steps: getting the ingredients out, then the method.
   *
   * The method IS the preparation — the meal document has no separate prep field
   * (user request: "we do have the preps … see the How section") — so the
   * walkthrough is built from it, with the ingredients as its FIRST step:
   * "what do I need on the table" is the question a recipe never answers and the
   * one a cook standing up asks first.
   */
  function _cookStepsFor(ingredients, method) {
    var list = [];
    if (ingredients.length) list.push({ kind: 'gather', key: 'gather', lines: ingredients });
    for (var i = 0; i < method.length; i++) {
      var text = String(method[i] || '').trim();
      if (!text) continue;
      list.push({ kind: 'step', key: 'step:' + i, text: text, timer: _stepTimer(text), wait: _stepWait(text) });
    }
    return list;
  }

  /** One ingredient line's identity — the store's OWN normaliser, as everywhere. */
  function _gatherKey(line) {
    var M = _meals();
    try {
      return (M && typeof M.normalizeItemKey === 'function')
        ? M.normalizeItemKey(line) : String(line || '').toLowerCase();
    } catch (_) { return String(line || '').toLowerCase(); }
  }

  /** What a step's dot announces: its number, then what it is. */
  function _cookStepLabel(step, index, total) {
    var what = step && step.kind === 'gather'
      ? _t('panel.hydrationNutrition.cookGatherShort', 'gather the ingredients')
      : String((step && step.text) || '').slice(0, 70);
    return _t('panel.hydrationNutrition.cookGoStep', 'Step {n} of {m}: {what}')
      .replace('{n}', String(index + 1)).replace('{m}', String(total)).replace('{what}', what);
  }

  /** Is this consumable logged for the day the consumption card is showing? */
  function _consumeItemLogged(name) {
    try {
      var store = _consumeStore();
      if (!store || !name) return false;
      return (store.getConsumption(_consumeDateIso()) || {})[String(name)] === true;
    } catch (_) { return false; }
  }

  /**
   * Log one consumable for the day, through the store that owns the boolean.
   *
   * ONE writer: the consumption card's row toggle and the guide's "finished"
   * button both come through here, so "eaten today" cannot mean two different
   * things depending on where the reader tapped. The value is read back because
   * a blocked storage backend makes the write a no-op, and a control that
   * silently ignores the tap is exactly what "the checkboxes don't work" looks
   * like.
   */
  function _consumeToggleItem(name) {
    var store = _consumeStore();
    if (!store || !name) return null;
    var dateISO = _consumeDateIso();
    var wasOn = (store.getConsumption(dateISO) || {})[name] === true;
    store.toggleConsumption(dateISO, name);
    var nowOn = (store.getConsumption(dateISO) || {})[name] === true;
    if (nowOn === wasOn && typeof window.globalShowToast === 'function') {
      try {
        window.globalShowToast(_t('panel.hydrationNutrition.consumeSaveFailed', 'Could not save the log — storage is unavailable in this browser.'), 'warning');
      } catch (_) { /* no toast on this surface */ }
    }
    return nowOn;
  }

  /**
   * The pane's own two readings of a meal, as one segmented control.
   *
   * The recipe is what the meal IS; the walkthrough is how it gets made. Both
   * live in the same pane because they answer the same question at two moments
   * ("what is this?" while planning, "what do I do now?" standing up). The guide
   * is only offered for a meal that has something to guide: a walkthrough of an
   * empty recipe would be worse than the recipe's own "add ingredients" hint.
   */
  function _detailViewSegHtml(view, hasGuide, hasNotes) {
    var btn = function (value, label, icon) {
      var on = view === value;
      return '<button type="button" class="hnp-seg-btn' + (on ? ' is-active' : '') + '"' +
        ' data-hnp-detail-view="' + value + '" aria-pressed="' + (on ? 'true' : 'false') + '">' +
        '<span aria-hidden="true">' + icon + '</span> ' + _esc(label) + '</button>';
    };
    return '<div class="hnp-seg hnp-cook-seg" role="group" aria-label="' +
        _esc(_t('panel.hydrationNutrition.detailViewAria', 'How to read this meal')) + '">' +
      btn('view', _t('panel.hydrationNutrition.detailViewRecipe', 'Recipe'), _hnpUiIcon('book','📖')) +
      (hasGuide ? btn('cook', _t('panel.hydrationNutrition.detailViewCook', 'Step by step'), _hnpUiIcon('steps','👣')) : '') +
      // A third reading: the meal's own notes and BOTH guidance texts at once
      // (the guide shows only the active mode's). Only for a meal that has
      // something to read (user request: "the log's tab also needs … the
      // recipe/notes").
      (hasNotes ? btn('notes', _t('panel.hydrationNutrition.detailViewNotes', 'Notes'), _hnpUiIcon('notes','📝')) : '') +
      '</div>';
  }

  /**
   * The countdown for the step on screen — a new step is a new clock.
   *
   * The clock belongs to the step the reader is LOOKING at: leaving the step
   * discards it (the tick's own identity check makes the old one inert, so no
   * timer keeps running off-screen) and coming back starts at the recipe's lower
   * bound again rather than resuming a countdown nobody watched.
   */
  function _cookTimerFor(mealId, at, spec) {
    var t = _cookTimer;
    if (!t || t.mealId !== mealId || t.at !== at) {
      t = _cookTimer = {
        mealId: mealId, at: at, total: spec.low, left: spec.low, high: spec.high,
        running: false, handle: null,
      };
    }
    return t;
  }

  /** The step's clock: a ring, the digits, and start/pause, +2 min, reset. */
  function _cookTimerHtml(meal, at, step) {
    var t = _cookTimerFor(meal.id, at, step.timer);
    var pct = t.total > 0 ? Math.round((t.left / t.total) * 100) : 0;
    var up = t.left === 0;
    var startLabel = t.running
      ? _t('panel.hydrationNutrition.cookPause', 'Pause')
      : (up ? _t('panel.hydrationNutrition.cookAgain', 'Start again') : _t('panel.hydrationNutrition.cookStart', 'Start'));
    var moreAria = _t('panel.hydrationNutrition.cookMoreAria', 'Add two minutes to this step');
    var resetAria = _t('panel.hydrationNutrition.cookTimerResetAria', 'Reset this step’s timer');
    return '<div class="hnp-cook-timer' + (up ? ' is-up' : '') + (t.running ? ' is-running' : '') + '"' +
        ' data-hnp-cook-t-fg="1" style="--hnp-cook-t:' + pct + '">' +
      '<svg class="hnp-cook-t-ring" viewBox="0 0 64 64" aria-hidden="true">' +
        '<circle class="hnp-cook-t-bg" cx="32" cy="32" r="26"></circle>' +
        '<circle class="hnp-cook-t-fill" cx="32" cy="32" r="26"></circle>' +
      '</svg>' +
      '<div class="hnp-cook-t-copy">' +
        '<strong class="hnp-cook-clock" data-hnp-cook-clock>' + _esc(_fmtClock(t.left)) + '</strong>' +
        '<span class="hnp-cook-t-note">' +
          _esc(_t('panel.hydrationNutrition.cookTimerNote', 'Recipe says {t}.').replace('{t}', step.timer.text)) +
        '</span>' +
      '</div>' +
      '<div class="hnp-cook-t-acts">' +
        '<button type="button" class="hnp-btn hnp-btn--quiet hnp-cook-t-btn" data-hnp-cook-timer="toggle"' +
          ' aria-pressed="' + (t.running ? 'true' : 'false') + '">' +
          '<span aria-hidden="true">' + (t.running ? '⏸' : '▶') + '</span> ' + _esc(startLabel) + '</button>' +
        '<button type="button" class="hnp-btn hnp-btn--quiet hnp-cook-t-btn" data-hnp-cook-timer="more"' +
          ' aria-label="' + _esc(moreAria) + '" title="' + _esc(moreAria) + '">+2 min</button>' +
        '<button type="button" class="hnp-btn hnp-btn--quiet hnp-cook-t-btn" data-hnp-cook-timer="reset"' +
          ' aria-label="' + _esc(resetAria) + '" title="' + _esc(resetAria) + '">' +
          '<span aria-hidden="true">↺</span></button>' +
      '</div>' +
    '</div>';
  }

  /** Every step done: the tick, and whether the day already has it. */
  function _cookDoneHtml(logged) {
    return '<div class="hnp-cook-done' + (logged ? ' is-logged' : '') + '">' +
      '<svg class="hnp-cook-tick" viewBox="0 0 48 48" aria-hidden="true">' +
        '<circle class="hnp-cook-tick-ring" cx="24" cy="24" r="21"></circle>' +
        '<path class="hnp-cook-tick-mark" d="M15 25 l6 6 l12 -13"></path>' +
      '</svg>' +
      '<div class="hnp-cook-done-copy">' +
        '<strong>' + _esc(logged
          ? _t('panel.hydrationNutrition.cookLogged', 'Logged as eaten today')
          : _t('panel.hydrationNutrition.cookAllSteps', 'Every step done')) + '</strong>' +
        '<span>' + _esc(logged
          ? _t('panel.hydrationNutrition.cookLoggedNote', 'It is ticked on the day’s consumption list.')
          : _t('panel.hydrationNutrition.cookDoneNote', 'Log it eaten to add it to today’s consumption.')) + '</span>' +
      '</div></div>';
  }

  /**
   * The guided walkthrough: one step on screen, its clock, and the finish.
   *
   * "Next" is what marks a step done — a guide is used by DOING, so the reader
   * should not also have to tick a box — and the last step's forward action is
   * the one that logs the meal for today, which is what closes the loop between
   * cooking it and the consumption list counting it.
   */
  function _cookGuideHtml(meal, ingredients, method, cookOn, brief) {
    var steps = _cookStepsFor(ingredients, method);
    if (!steps.length) return '';
    var state = _cookProgressFor(meal.id, steps.length);
    var at = state.at;
    var total = steps.length;
    var current = steps[at];
    var done = 0;
    for (var i = 0; i < total; i++) if (state.done[i]) done++;
    var name = _mealDisplayName(meal);
    var logged = _consumeItemLogged(name);
    var ringPct = Math.round((done / total) * 100);
    // The guide wears the MEAL's mode, not a two-way "hot or not": an eat-as-is
    // meal is neither cooked nor soaked, so it takes its own quiet class rather
    // than the cold-soak tint (see the brief guard below).
    var h = '<div class="hnp-cook' + (cookOn
      ? ' is-cook'
      : (meal && meal.kind === 'nocook' ? ' is-nocook' : ' is-soak')) + '" data-hnp-cook="1">';
    h += '<div class="hnp-cook-head">' +
      '<svg class="hnp-cook-ring" viewBox="0 0 48 48" role="img" aria-label="' +
        _esc(_t('panel.hydrationNutrition.cookRingAria', '{done} of {n} steps done')
          .replace('{done}', String(done)).replace('{n}', String(total))) + '">' +
        '<circle class="hnp-cook-ring-bg" cx="24" cy="24" r="20"></circle>' +
        '<circle class="hnp-cook-ring-fill" cx="24" cy="24" r="20"' +
          ' style="--hnp-cook-pct:' + ringPct + '"></circle>' +
        '<text class="hnp-cook-ring-txt" x="24" y="28" text-anchor="middle">' + _esc(String(done)) + '</text>' +
      '</svg>' +
      '<div class="hnp-cook-head-copy">' +
        '<strong class="hnp-cook-head-title">' +
          _esc(_t('panel.hydrationNutrition.cookStepOf', 'Step {n} of {m}')
            .replace('{n}', String(at + 1)).replace('{m}', String(total))) + '</strong>' +
        // A no-cook meal is not a cold soak: it asks for nothing at all, and the
        // guide says so instead of telling the reader to wait for water to be
        // absorbed (user report: "we are treating that meal as cold soaked, when
        // we don't really need to cook some of them").
        '<span class="hnp-cook-head-note">' + _esc(meal.kind === 'nocook'
          ? _t('panel.hydrationNutrition.cookNone', 'No cooking — eat as is')
          : (cookOn
            ? _t('panel.hydrationNutrition.cookOn', 'Cooking')
            : _t('panel.hydrationNutrition.cookOff', 'Cold soak'))) + '</span>' +
      '</div>' +
      '<button type="button" class="hnp-cook-reset" data-hnp-cook-reset="1"' +
        ' aria-label="' + _esc(_t('panel.hydrationNutrition.cookResetAria', 'Start this guide again from the first step')) + '"' +
        ' title="' + _esc(_t('panel.hydrationNutrition.cookResetAria', 'Start this guide again from the first step')) + '">' +
        '<span aria-hidden="true">↺</span></button>' +
    '</div>';
    // The MODE's brief, inside the guide: what this way of making the meal asks
    // for. Its heading names the mode and its tint follows it, so the reader can
    // tell a cold soak from a cooked meal without a second control stating it.
    //
    // AN EAT-AS-IS MEAL GETS NO BRIEF (user request: "if no cook item do not show
    // the cold soak clean up section"). `kind: 'nocook'` is not a cold soak — the
    // brief's own words are a jar, four hours and a rinse, and this meal has
    // nothing soaking to rinse; the guide's note already says it is eaten as it
    // is. Suppressed here, at the block's only writer, so no caller can put the
    // soak copy under a meal that never touches water.
    if (brief && !(meal && meal.kind === 'nocook')) {
      h += '<div class="hnp-details-block ' + (cookOn ? 'hnp-details-prep is-cook' : 'hnp-details-clean is-cold') + '">' +
        '<div class="hnp-details-label">' + _esc(brief.label) + '</div>' +
        '<div class="' + (cookOn ? 'hnp-details-prep-text' : 'hnp-details-clean-text') + '">' +
          _esc(brief.text).replace(/\n/g, '<br>') + '</div>' +
      '</div>';
    }
    h += '<ol class="hnp-cook-dots">';
    for (var d = 0; d < total; d++) {
      var isAt = d === at;
      var isDone = !!state.done[d];
      h += '<li class="hnp-cook-dot' + (isAt ? ' is-at' : '') + (isDone ? ' is-done' : '') + '">' +
        '<button type="button" class="hnp-cook-dot-btn" data-hnp-cook-step="' + d + '"' +
          (isAt ? ' aria-current="step"' : '') +
          ' aria-label="' + _esc(_cookStepLabel(steps[d], d, total)) + '">' +
          '<span aria-hidden="true">' + (isDone && !isAt ? '✓' : String(d + 1)) + '</span>' +
        '</button></li>';
    }
    h += '</ol>';
    if (current.kind === 'gather') {
      var shelf = _pantryNow();
      var rows = '';
      var got = 0;
      for (var gi = 0; gi < current.lines.length; gi++) {
        var line = current.lines[gi];
        var key = _gatherKey(line);
        var on = !!state.gather[key];
        if (on) got++;
        rows += '<li class="hnp-cook-grow' + (on ? ' is-on' : '') + '">' +
          '<button type="button" class="hnp-cook-gk" data-hnp-cook-gather="' + _esc(key) + '"' +
            ' aria-pressed="' + (on ? 'true' : 'false') + '">' +
            '<span class="hnp-cook-ck" aria-hidden="true"></span>' +
            '<span class="hnp-cook-line">' + _esc(line) + '</span>' +
            (shelf[key]
              ? '<span class="hnp-cook-have">' + _esc(_t('panel.hydrationNutrition.haveIt', 'in your cupboard')) + '</span>'
              : '') +
          '</button></li>';
      }
      h += '<div class="hnp-cook-body">' +
        '<div class="hnp-cook-body-label">' + _esc(_t('panel.hydrationNutrition.cookGather', 'Get these out')) + '</div>' +
        '<ul class="hnp-cook-gather">' + rows + '</ul>' +
        '<div class="hnp-cook-count">' + _esc(_t('panel.hydrationNutrition.cookGathered', '{done} of {n} on the table')
          .replace('{done}', String(got)).replace('{n}', String(current.lines.length))) + '</div>' +
      '</div>';
    } else {
      h += '<div class="hnp-cook-body">' +
        '<div class="hnp-cook-body-label">' + _esc(_t('panel.hydrationNutrition.cookDoNow', 'Now')) + '</div>' +
        '<p class="hnp-cook-text">' + _esc(current.text) + '</p>' +
        (current.timer ? _cookTimerHtml(meal, at, current) : '') +
        ((!current.timer && current.wait)
          ? '<div class="hnp-cook-wait">' +
              '<span aria-hidden="true">🌙</span> ' +
              _esc(_t('panel.hydrationNutrition.cookWait', 'No clock for this one — it is a wait, not a watch.')) +
            '</div>'
          : '') +
      '</div>';
    }
    if (done === total) h += _cookDoneHtml(logged);
    h += '<div class="hnp-cook-nav">' +
      '<button type="button" class="hnp-btn hnp-btn--quiet hnp-cook-back" data-hnp-cook-nav="prev"' +
        (at === 0 ? ' disabled' : '') + '>' +
        '<span aria-hidden="true">‹</span> ' + _esc(_t('panel.hydrationNutrition.cookBack', 'Back')) + '</button>' +
      ((at === total - 1)
        ? '<button type="button" class="hnp-btn hnp-btn--primary hnp-cook-finish" data-hnp-cook-finish="' + _esc(meal.id) + '">' +
            '<span aria-hidden="true">✓</span> ' + _esc(logged
              ? _t('panel.hydrationNutrition.cookUndoLog', 'Logged — undo')
              : _t('panel.hydrationNutrition.cookFinish', 'Done & log as eaten')) + '</button>'
        : '<button type="button" class="hnp-btn hnp-btn--primary hnp-cook-next" data-hnp-cook-nav="next">' +
            _esc(_t('panel.hydrationNutrition.cookNext', 'Next step')) + ' <span aria-hidden="true">›</span></button>') +
    '</div>';
    h += '<p class="hnp-cook-status" data-hnp-cook-status role="status" aria-live="polite"></p>';
    return h + '</div>';
  }

  // ── The guide on ANOTHER surface (the On-trail dialog's 👣) ───────────────
  // The compact card's guide door used to leave the dialog: close it, switch to
  // this panel, then open the inspector's cook pane, so the reader lost the list
  // they were logging from (user request 2026-11-18: "when the user taps … let us
  // embed it here … and the user can cancel or go back then I will see the normal
  // dialog again").
  //
  // `mountCookGuide` renders the SAME `_cookGuideHtml` into a host it is given and
  // wires the same actions against the same progress map and the same consumption
  // log, so the two doors cannot disagree about a step or about what "eaten
  // today" means. It owns no state of its own: the host belongs to the surface,
  // and `destroy()` hands it back empty.
  function cookGuideMeal(name) {
    try {
      var M = _meals();
      if (M && typeof M.listLibrary === 'function') {
        var lib = M.listLibrary() || [];
        for (var i = 0; i < lib.length; i++) {
          if (lib[i] && String(_mealDisplayName(lib[i])) === String(name)) return lib[i];
        }
      }
      var byId = _mealById(String(name || ''));
      if (byId) return byId;
    } catch (_) { /* no library → no guide */ }
    return null;
  }

  /** The mode's brief, the same words the pane hands its own guide. */
  function _cookBriefFor(meal) {
    if (!meal || meal.kind === 'nocook') return null;
    var cookOn = _cookOn(meal);
    // The meal's OWN notes first, through the same planner seam and cleanup
    // helper the pane reads, so the embedded guide cannot print generic copy
    // under a meal that has written its own.
    var prepText = '';
    try {
      var P = _planner();
      if (P && typeof P.mealText === 'function') {
        var p = P.mealText(meal, _locale(), 'prep');
        if (Array.isArray(p)) prepText = p.filter(Boolean).join('\n');
        else if (typeof p === 'string') prepText = p.trim();
      }
    } catch (_) { prepText = ''; }
    var cleanupText = '';
    try { cleanupText = _cleanupTextFor(meal) || ''; } catch (_) { cleanupText = ''; }
    return {
      label: cookOn
        ? _t('panel.hydrationNutrition.prepCook', 'Cooking · prep')
        : _t('panel.hydrationNutrition.cleanCold', 'Cold soak · clean-up'),
      text: cookOn
        ? (prepText || _t('panel.hydrationNutrition.prepFallbackCook', 'Stove, fuel for every boil, and a sheltered spot out of the wind. Let the pot cool before it goes back in the pack.'))
        : (cleanupText || _t('panel.hydrationNutrition.prepFallbackCold', 'No stove, no fuel: soak it in a leak-proof jar with drinking water 4–6 hours ahead, keep it upright in the pack, and rinse the jar before it goes back in.'))
    };
  }

  function mountCookGuide(host, name) {
    if (!host || typeof host !== 'object') return null;
    var meal = cookGuideMeal(name);
    if (!meal) return null;
    var ingredients = _mealIngredients(meal);
    var method = _mealMethod(meal);
    var steps = _cookStepsFor(ingredients, method);
    if (!steps.length) return null;
    var count = steps.length;
    var cookOn = _cookOn(meal);
    var brief = _cookBriefFor(meal);
    var alive = true;
    var ticker = null;

    var timerNow = function () {
      var s = _cookProgressFor(meal.id, count);
      var st = steps[s.at] || null;
      return (st && st.timer) ? _cookTimerFor(meal.id, s.at, st.timer) : null;
    };
    var stopTicker = function () {
      if (ticker) { try { clearInterval(ticker); } catch (_) {} ticker = null; }
    };
    var paintClock = function () {
      if (!alive || typeof host.querySelector !== 'function') return;
      var t = timerNow();
      if (!t) return;
      var txt = host.querySelector('[data-hnp-cook-clock]');
      if (txt) txt.textContent = _fmtClock(t.left);
      var fg = host.querySelector('[data-hnp-cook-t-fg]');
      if (fg && fg.style && typeof fg.style.setProperty === 'function' && t.total > 0) {
        fg.style.setProperty('--hnp-cook-t', String(Math.round((t.left / t.total) * 100)));
      }
    };
    var draw = function () {
      if (!alive) return;
      host.innerHTML = _cookGuideHtml(meal, ingredients, method, cookOn, brief);
      var t = timerNow();
      if (t && t.running && !ticker && typeof setInterval === 'function') {
        ticker = setInterval(function () {
          if (!alive) { stopTicker(); return; }
          var cur = timerNow();
          if (!cur || !cur.running) { stopTicker(); draw(); return; }
          paintClock();
        }, 1000);
      } else if ((!t || !t.running) && ticker) {
        stopTicker();
      }
    };
    var apply = function (fn) {
      var state = _cookProgressFor(meal.id, count);
      if (fn(state) === false) return false;
      _cookProgressSave(meal.id, state);
      _cookTimerStop();
      draw();
      return true;
    };

    var onClick = function (event) {
      var target = event && event.target;
      if (!target || typeof target.closest !== 'function') return;
      var btn;
      if ((btn = target.closest('[data-hnp-cook-step]'))) {
        return apply(function (s) {
          s.at = Math.max(0, Math.min(count - 1, Math.round(Number(btn.getAttribute('data-hnp-cook-step')) || 0)));
        });
      }
      if ((btn = target.closest('[data-hnp-cook-nav]'))) {
        var dir = btn.getAttribute('data-hnp-cook-nav');
        return apply(function (s) {
          if (dir === 'next') { s.done[s.at] = true; s.at = Math.min(count - 1, s.at + 1); }
          else s.at = Math.max(0, s.at - 1);
        });
      }
      if ((btn = target.closest('[data-hnp-cook-gather]'))) {
        var key = btn.getAttribute('data-hnp-cook-gather');
        if (!key) return;
        return apply(function (s) { if (s.gather[key]) delete s.gather[key]; else s.gather[key] = true; });
      }
      if (target.closest('[data-hnp-cook-reset]')) {
        return apply(function (s) { s.at = 0; s.done = {}; s.gather = {}; });
      }
      if ((btn = target.closest('[data-hnp-cook-timer]'))) {
        var act = btn.getAttribute('data-hnp-cook-timer');
        return apply(function () {
          var clock = timerNow();
          if (!clock) return false;
          if (act === 'toggle') {
            clock.running = !clock.running;
            if (clock.running) {
              if (clock.left === 0) clock.left = clock.total;
              _cookTimerSchedule(clock);
            }
          } else if (act === 'more') {
            clock.total += 120;
            clock.left += 120;
          } else {
            var st = steps[_cookProgressFor(meal.id, count).at] || null;
            clock.total = Math.max(1, Math.round(Number(st && st.timer && st.timer.low) || clock.total));
            clock.left = clock.total;
            clock.running = false;
          }
        });
      }
      if (target.closest('[data-hnp-cook-finish]')) {
        apply(function (s) { s.done[s.at] = true; });
        var nm = _mealDisplayName(meal);
        var nowEaten = _consumeToggleItem(nm);
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          try {
            window.globalShowToast(nowEaten
              ? '✓ ' + _t('panel.hydrationNutrition.cookLoggedToast', '{name} logged as eaten today.').replace('{name}', nm)
              : _t('panel.hydrationNutrition.cookUnloggedToast', '{name} removed from today’s log.').replace('{name}', nm), 'success');
          } catch (_) { /* no toast on this surface */ }
        }
        draw();
        return;
      }
    };

    draw();
    if (typeof host.addEventListener === 'function') host.addEventListener('click', onClick);
    return {
      name: _mealDisplayName(meal),
      destroy: function () {
        alive = false;
        stopTicker();
        try { if (typeof host.removeEventListener === 'function') host.removeEventListener('click', onClick); } catch (_) { /* detached */ }
        try { host.innerHTML = ''; } catch (_) { /* detached */ }
      }
    };
  }

  // The open pane's own repaint, published by `mount` — the countdown's ticks
  // touch only the clock, but the moment it RUNS OUT the pane has to be repainted
  // (the button becomes "start again", the ring reports zero), and a countdown
  // must not be the one thing in this panel that reaches into the shell.
  var _repaintDetail = null;

  /** The open detail pane's body element, when the shell has one. */
  function _detailBodyEl() {
    try {
      var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
      var host = (insp && insp.container) ? insp.container : null;
      if (!host || typeof host.querySelector !== 'function') return null;
      var overlay = host.querySelector('[data-subpanel="hnp-detail"]');
      if (!overlay || typeof overlay.querySelector !== 'function') return null;
      return overlay.querySelector('.insp-subpanel-body') || null;
    } catch (_) { return null; }
  }

  function _cookClockEl() {
    var body = _detailBodyEl();
    if (!body || typeof body.querySelector !== 'function') return null;
    try { return body.querySelector('[data-hnp-cook-clock]'); } catch (_) { return null; }
  }

  /** Paint the clock IN PLACE — a tick must not repaint the pane under the reader. */
  function _paintCookClock(timer) {
    if (!timer) return;
    var digits = _cookClockEl();
    if (digits && typeof digits.textContent !== 'undefined') digits.textContent = _fmtClock(timer.left);
    var wrap = null;
    var body = _detailBodyEl();
    try { wrap = (body && typeof body.querySelector === 'function') ? body.querySelector('[data-hnp-cook-t-fg]') : null; } catch (_) { wrap = null; }
    if (wrap && wrap.style && typeof wrap.style.setProperty === 'function') {
      wrap.style.setProperty('--hnp-cook-t', String(timer.total > 0 ? Math.round((timer.left / timer.total) * 100) : 0));
    }
    if (wrap && wrap.classList && typeof wrap.classList.toggle === 'function') {
      wrap.classList.toggle('is-up', timer.left === 0);
    }
  }

  /** Say one thing in the pane's own status line (never once per second). */
  function _announceCook(msg) {
    var body = _detailBodyEl();
    var line = null;
    try { line = (body && typeof body.querySelector === 'function') ? body.querySelector('[data-hnp-cook-status]') : null; } catch (_) { line = null; }
    if (line && typeof line.textContent !== 'undefined') line.textContent = String(msg == null ? '' : msg);
  }

  function _cookTimerStop() {
    if (_cookTimer) { _cookTimer.running = false; _cookTimer.handle = null; }
  }

  function _cookTimerSchedule(timer) {
    if (!timer || !timer.running || typeof setTimeout !== 'function') return;
    timer.handle = setTimeout(function () { _cookTimerTick(timer); }, 1000);
  }

  /**
   * One second of the countdown.
   *
   * The tick identifies its OWN timer object rather than trusting a flag: moving
   * to another step REPLACES that object, so a tick scheduled by the old one
   * finds itself superseded and ends without rescheduling. The countdown is
   * therefore self-terminating — nothing has to remember to cancel it, which is
   * what keeps a closed pane from leaving a clock running for the session.
   */
  function _cookTimerTick(timer) {
    if (!timer || _cookTimer !== timer || !timer.running) return;
    if (!_cookClockEl()) { _cookTimerStop(); return; }
    timer.left = Math.max(0, timer.left - 1);
    timer.running = timer.left > 0;
    if (timer.running) { _paintCookClock(timer); _cookTimerSchedule(timer); return; }
    _paintCookClock(timer);
    if (typeof _repaintDetail === 'function') { try { _repaintDetail(); } catch (_) { /* nothing to repaint */ } }
    _announceCook(timer.high > timer.total
      ? _t('panel.hydrationNutrition.cookTimerUpRange', 'Time is up — the recipe allows up to {t}.').replace('{t}', _fmtClock(timer.high))
      : _t('panel.hydrationNutrition.cookTimerUp', 'Time is up for this step.'));
  }

  function _detailHtml() {
    var meal = _selectedMealId ? _mealById(_selectedMealId) : null;
    if (!meal) {
      return '<div class="hnp-hint">' + _esc(_t('panel.hydrationNutrition.detailsEmpty', 'Pick a meal to see its ingredients, method and actions.')) + '</div>';
    }
    var name = _mealDisplayName(meal);
    // ONE reader per list: the recipe prints them and the cook-along guide walks
    // them, so both surfaces can never disagree about how many steps there are.
    var ingredients = _mealIngredients(meal);
    var steps = _mealMethod(meal);
    var perKcal = Math.round(Number(meal.kcal) || 0);
    var perGrams = Math.round(Number(meal.grams) || 0);
    var picked = 0;
    try {
      var detStore = _meals();
      picked = detStore ? Number(detStore.getSelection(_tripKey())[meal.id] || 0) : 0;
    } catch (_) { picked = 0; }
    var inPack = false;
    try { inPack = _packAvailable() && _packHasMeal(name); } catch (_) { inPack = false; }
    var packAvailable = _packAvailable();
    // NOT an `aria-live` region: the pane is a document, and the panel repaints
    // it after every store write (a stepper elsewhere, a pin, a pack toggle), so
    // a live region here re-announced the whole recipe — taxonomy, every
    // ingredient, every step — each time. Focus already lands in the pane when
    // it opens, which is what tells a screen reader there is something new.
    // The pane opens with the SAME meta line the list row carries, in the same
    // chips: what it is (slot), how it is made (cook), its band and traits, what
    // it costs per serving and whether the shelf can make it (user request: the
    // details "need to have the meta … we currently have the elements but are a
    // bit dull", where the lead line was one grey sentence). One vocabulary, so
    // a chip means the same thing on the row and in the pane.
    var prepText = '';
    try {
      var P2 = _planner();
      if (P2 && typeof P2.mealText === 'function') {
        var p = P2.mealText(meal, _locale(), 'prep');
        if (Array.isArray(p)) prepText = p.filter(Boolean).join('\n');
        else if (typeof p === 'string') prepText = p;
      }
    } catch (_) { prepText = ''; }
    if (!prepText && meal.prepNotes) prepText = String(meal.prepNotes || '');
    if (!prepText && meal.prep) prepText = String(meal.prep || '');
    // Empty for an eat-as-is meal, so the notes view neither offers nor prints a
    // cold-soak section for it (see `_cleanupTextFor`).
    var cleanupText = _cleanupTextFor(meal);
    // Cook mode defaults to ON for hot meals, OFF for cold-soak meals; the
    // switch lets the reader override it per meal. Prep shows in cook mode,
    // cleanup in cold-soak mode — one set of guidance at a time.
    var cookOn = _cookOn(meal);
    // ── The mode's own brief and its switch ────────────────────────────────
    // Cook mode: prep guidance when cooking, clean-up guidance when cold-soaking.
    // One set of guidance at a time, so the reader isn't handed two sets of
    // instructions for a meal they only make one way.
    //
    // The brief is ALWAYS rendered for the ACTIVE mode — its heading names the
    // mode and its tint follows the switch below it. It used to render only when
    // the mode happened to have notes, so on a meal with neither (most bundled
    // ones) the switch looked like it did nothing at all: the reader pressed it,
    // the pane came back identical, and the feature read as broken whatever the
    // state actually was. A mode with no notes now SAYS so, which is information
    // — and it is what makes the press visible.
    var guidanceLabel = cookOn
      ? _t('panel.hydrationNutrition.prepCook', 'Cooking · prep')
      : _t('panel.hydrationNutrition.cleanCold', 'Cold soak · clean-up');
    // What the mode asks of ANY meal is the part a recipe never states — a stove
    // and fuel for cooking, a jar and four hours for a soak — so a meal with no
    // notes of its own gets the mode's own guidance rather than an apology. The
    // block used to say "No prep notes for this meal yet. Add them in Edit meal",
    // which was wrong twice over: the meal's method IS the preparation (it is the
    // "How" block above, user request: "we do have the preps"), and the meal form
    // has no such field to add them in.
    var guidance = cookOn
      ? (prepText || _t('panel.hydrationNutrition.prepFallbackCook', 'Stove, fuel for every boil, and a sheltered spot out of the wind. Let the pot cool before it goes back in the pack.'))
      : (cleanupText || _t('panel.hydrationNutrition.prepFallbackCold', 'No stove, no fuel: soak it in a leak-proof jar with drinking water 4–6 hours ahead, keep it upright in the pack, and rinse the jar before it goes back in.'));
    // The mode's brief travels INTO the guide (see `_cookGuideHtml`): one
    // section states how this meal is made and then walks through it, instead of
    // a block above the steps plus a section of its own (user request: "we only
    // [need] 1 section where it tells us all the steps").
    // No brief to hand over for an eat-as-is meal: the labels and the fallback
    // above describe a jar and four hours, and this meal uses neither (user
    // request: "if no cook item do not show the cold soak clean up section").
    var modeBrief = (meal.kind === 'nocook') ? null : { label: guidanceLabel, text: guidance };
    var detailStock = _mealPantry(meal, _pantryNow());
    var detailPantry = detailStock.total > 0
      ? '<span class="hnp-idea-pantry ' + (detailStock.missing === 0 ? 'is-ready' : 'is-short') + '">' +
          _esc(detailStock.missing === 0
            ? _t('panel.hydrationNutrition.allInPantry', 'All in your cupboard')
            : _t('panel.hydrationNutrition.toBuy', '{n} to buy').replace('{n}', String(detailStock.missing))) +
        '</span>'
      : '';
    // TWO readings of one meal, switched above everything else: the recipe (what
    // it is) and the walkthrough (how it gets made). The walkthrough is only a
    // destination for a meal that has one — with no ingredients AND no method the
    // control is not rendered at all, so the recipe's own "add them" hint stays
    // the only thing to do.
    var hasGuide = (ingredients.length > 0 || steps.length > 0);
    // The pane's THIRD reading: the meal's own note plus the prep and clean-up
    // guidance, side by side. The guide shows one mode's brief at a time, so
    // there was no surface that stated both together — and a note the user
    // wrote had nowhere to appear at all.
    var ownNotes = String((meal.notes || meal.note || '') || '').trim();
    var hasNotes = !!(ownNotes || prepText || cleanupText);
    var view = (_detailView === 'cook' && hasGuide) ? 'cook'
      : ((_detailView === 'notes' && hasNotes) ? 'notes' : 'view');
    // ONE MEAL AGAINST THE BAG (user request 2026-12-07: "per-meal hint"). A
    // 5 kg dinner is over a 1.5 kg carry limit all by itself, and the reader
    // standing in this pane is the one who can split it into servings or plan a
    // resupply. Measured on what THIS meal puts in the plan (servings × serving
    // weight), never on the trip's total — the total is the bar's job below.
    var mealBagHtml = '';
    if (picked > 0 && perGrams > 0) {
      var mealKg = (picked * perGrams) / 1000;
      var foodCapKg = _foodCapKg();
      if (foodCapKg > 0 && mealKg > foodCapKg) {
        var mealKgText = String(Math.round(mealKg * 100) / 100);
        var capKgText = String(Math.round(foodCapKg * 100) / 100);
        mealBagHtml = '<div class="hnp-details-block hnp-details-block--limit">' +
          '<div class="hnp-hint hnp-hint--limit" role="note">' +
          _esc(_t('panel.hydrationNutrition.mealOverFoodCap',
            '⚠ This meal alone is {kg} kg — over the {cap} kg food carry limit. Pack less of it or plan a resupply.')
            .split('{kg}').join(mealKgText).split('{cap}').join(capKgText)) +
          '</div></div>';
      }
    }
    var body = '<div class="hnp-details">' +
      // The sub-panel head already names the meal and carries its icon; this
      // line is the taxonomy the head has no room for.
      '<div class="hnp-details-meta hnp-details-meta--lead hnp-details-chips">' +
        '<span class="hnp-details-slot">' + _esc(_slotName(meal.slot)) + '</span>' +
        _cookChipHtml(meal.kind) +
        // Every trait plus the derived weight band, as chips: the row can only
        // show two, and this is the pane with room for the whole answer.
        _mealTraitChips(meal) +
        // The energy pair is stated ONCE: in the RECIPE view the "per serving"
        // tiles right below are those two numbers, and the chip repeated them on
        // the line above (user request: "improve the whole layout … it is more
        // polished"). The guide has no tiles, so there the chip is the only
        // place the meal's size is stated at all.
        (view === 'cook'
          ? '<span class="hnp-idea-amt hnp-details-kcal" title="' +
              _esc(_t('panel.hydrationNutrition.metaKcalHint', 'Energy and weight of one serving')) + '">' +
              _esc(perKcal + ' kcal · ' + perGrams + ' g') + '</span>'
          : '') +
        detailPantry +
      '</div>' +
      _detailViewSegHtml(view, hasGuide, hasNotes) +
      // ONE section for the walkthrough, and it carries the mode's own brief at
      // its head — what this way of making the meal asks for (a stove and fuel,
      // or a jar and four hours), then the steps it turns into. The brief used to
      // be a separate block above it with the mode switch beside it; the switch
      // is gone (the meal's own kind states the mode) and the brief is where the
      // steps are, so the guide reads as one document.
      (view === 'cook'
        ? _cookGuideHtml(meal, ingredients, steps, cookOn, modeBrief)
        : '') +
      (view === 'notes'
        ? '<div class="hnp-details-block hnp-details-notes">' +
            (ownNotes
              ? '<div class="hnp-details-label">' + _esc(_t('panel.hydrationNutrition.detailNotesOwn', 'Notes')) + '</div>' +
                '<p class="hnp-details-note">' + _esc(ownNotes) + '</p>'
              : '') +
            (prepText
              ? '<div class="hnp-details-label">' + _esc(_t('panel.hydrationNutrition.detailNotesCook', 'Cooking')) + '</div>' +
                '<p class="hnp-details-note">' + _esc(prepText) + '</p>'
              : '') +
            // The SAME rule as the guide's brief: an eat-as-is meal has nothing
            // to soak, so its clean-up notes wear a cold-soak heading nowhere
            // (user request: "if no cook item do not show the cold soak clean
            // up section"). Stated once, in the pane's own three readings.
            (cleanupText
              ? '<div class="hnp-details-label">' + _esc(_t('panel.hydrationNutrition.detailNotesClean', 'Cold soak & clean-up')) + '</div>' +
                '<p class="hnp-details-note">' + _esc(cleanupText) + '</p>'
              : '') +
          '</div>'
        : '') +
      // One basis per group, stated ONCE. The old grid had two tiles labelled
      // "per serving" and two labelled "this trip" in the same row, so a
      // 620 kcal row read "per serving" beside a number that was not — the
      // same mixed-basis defect the list rows had.
      (view === 'view' ? '<div class="hnp-details-block">' +
        '<div class="hnp-details-label">' +
          _esc(_t('panel.hydrationNutrition.perServing', 'per serving')) + '</div>' +
        '<div class="hnp-details-stats">' +
          _detailStat(perKcal + ' kcal', _t('panel.hydrationNutrition.energy', 'energy')) +
          _detailStat(perGrams + ' g', _t('panel.hydrationNutrition.weight', 'weight')) +
        '</div>' +
      '</div>' +
      (picked > 0
        ? '<div class="hnp-details-block">' +
            '<div class="hnp-details-label">' +
              _esc(_hasTrip()
                ? _t('panel.hydrationNutrition.chosenTitle', 'On this trip')
                : _t('panel.hydrationNutrition.inYourPlan', 'In your plan')) + '</div>' +
            '<div class="hnp-details-stats">' +
              _detailStat(String(picked), _t('panel.hydrationNutrition.servingsWord', 'servings')) +
              _detailStat((picked * perKcal).toLocaleString() + ' kcal', _t('panel.hydrationNutrition.total', 'total')) +
            '</div>' +
          '</div>'
        : '') : '') + (view === 'view' ? mealBagHtml : '');
    if (view === 'view' && ingredients.length) {
      // Each line says whether the trip's shelf already covers it. This is the
      // pane where the decision is made, so "can I cook this tonight?" belongs
      // beside the recipe and not only as a count on the row behind it.
      var shelf = _pantryNow();
      var keyOf = function (line) {
        var M = _meals();
        try { return M ? M.normalizeItemKey(line) : String(line || '').toLowerCase(); } catch (_) { return String(line || '').toLowerCase(); }
      };
      // The block's ONE bulk press (user request): the column-wide ✓/↺ the
      // shopping list's heads and the Log tab's groups wear, here over this
      // meal's own lines — ✓ stocks the meal, ↺ puts all of it back on the list.
      // The title keeps its count-free head; the button carries the state.
      var ingOwned = 0;
      for (var ic = 0; ic < ingredients.length; ic++) {
        var icKey = keyOf(ingredients[ic]);
        if (icKey && shelf[icKey]) ingOwned++;
      }
      var ingAllDone = ingOwned === ingredients.length;
      var ingAllAria = ingAllDone
        ? _t('panel.hydrationNutrition.ingAllBuyAria', 'Put every ingredient back on the shopping list')
        : _t('panel.hydrationNutrition.ingAllOwnAria', 'Mark every ingredient as in your cupboard');
      body += '<div class="hnp-details-block"><div class="hnp-details-label">' +
        _esc(_t('panel.hydrationNutrition.ingredients', 'What goes in')) +
        '<button type="button" class="hnp-col-all' + (ingAllDone ? ' is-all' : '') + '"' +
          ' data-hnp-ing-all="' + _esc(meal.id) + '"' +
          ' aria-label="' + _esc(ingAllAria) + '" title="' + _esc(ingAllAria) + '">' +
          '<span aria-hidden="true">' + _hnpUiIcon(ingAllDone ? 'undo' : 'check', ingAllDone ? '↺' : '✓') + '</span></button>' +
        '</div><ul>' +
        ingredients.map(function (line) {
          var key = keyOf(line);
          var have = !!key && !!shelf[key];
          // The line TOGGLES "I have this" — the same fact the Shopping tab
          // already writes. It stated the stock and could not change it, in the
          // one pane where the decision is made. The whole row is the button;
          // the visible word stays the STATE and the aria-label names the
          // ACTION (the pattern the shopping row uses).
          var ingLabel = (have
            ? _t('panel.hydrationNutrition.ingBuyAria', 'Mark {line} as still to buy')
            : _t('panel.hydrationNutrition.ingHaveAria', 'Mark {line} as in your cupboard')).replace('{line}', line || '');
          return '<li class="hnp-ing' + (have ? ' is-have' : ' is-buy') + '">' +
            '<button type="button" class="hnp-ing-toggle" data-hnp-ing-key="' + _esc(key) + '"' +
              ' aria-pressed="' + (have ? 'true' : 'false') + '"' +
              ' aria-label="' + _esc(ingLabel) + '" title="' + _esc(ingLabel) + '">' +
              '<span class="hnp-ing-line">' + _esc(line) + '</span>' +
              '<span class="hnp-ing-state">' + _esc(have
                ? _t('panel.hydrationNutrition.haveIt', 'in your cupboard')
                : _t('panel.hydrationNutrition.buyIt', 'to buy')) + '</span>' +
            '</button></li>';
        }).join('') + '</ul></div>';
    }
    if (view === 'view' && steps.length) {
      body += '<div class="hnp-details-block"><div class="hnp-details-label">' +
        _esc(_t('panel.hydrationNutrition.steps', 'How')) + '</div><ol>' +
        steps.map(function (line) { return '<li>' + _esc(line) + '</li>'; }).join('') + '</ol></div>';
    }
    if (view === 'view' && !ingredients.length && !steps.length) {
      // A dead end reads as a fact. The way OUT differs by who owns the meal:
      // your own can be edited in place, a bundled suggestion has to be saved
      // before it can be — and it is the ingredients that make the pantry chip
      // on the list row (and the shopping list) say anything at all.
      var canEditMeal = !!meal.userOwned;
      body += '<div class="hnp-details-block hnp-details-block--empty">' +
        '<div class="hnp-hint">' + _esc(canEditMeal
          ? _t('panel.hydrationNutrition.detailsNoRecipe', 'No ingredients or method yet. Add them and this meal starts stocking your shopping list.')
          : _t('panel.hydrationNutrition.detailsNoRecipeSuggested', 'This suggestion has no recipe. Save it to My meals to add your own.')) + '</div>' +
        (canEditMeal
          ? '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-edit="' + _esc(meal.id) + '">' +
              _hnpUiIcon('edit','✏️') + ' ' + _esc(_t('panel.hydrationNutrition.addRecipe', 'Add ingredients & method')) + '</button>'
          : (_ownedCopyOf(meal)
            ? '<button type="button" class="hnp-btn hnp-btn--quiet" disabled>' +
              _hnpUiIcon('check','✓') + ' ' + _esc(_t('panel.hydrationNutrition.inMyMeals', 'In My meals')) + '</button>'
            : '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-save-copy="' + _esc(meal.id) + '">' +
              _hnpUiIcon('plus','＋') + ' ' + _esc(_t('panel.hydrationNutrition.saveToMyMeals', 'Save to My meals')) + '</button>')) +
        '</div>';
    }
    // Step-by-step is the GUIDE and nothing under it (user request: "if step by
    // step mode, hide the cook status and any other component below"). The
    // reader is standing up with a pot in their hand; a usage note and a row of
    // library actions under the current step are things to scroll past to reach
    // the Next button. The recipe view keeps them — that is where the decision
    // about the meal is made, and this is where it is cooked.
    if (view === 'cook') return body + '</div>';
    var uses = 0;
    try {
      var useStore = _meals();
      uses = (useStore && typeof useStore.tripsUsingMeal === 'function') ? useStore.tripsUsingMeal(meal.id).length : 0;
    } catch (_) { uses = 0; }
    if (uses > 0) {
      // "Used in 1 trips" was the pane's most visible English defect: the
      // singular is its own sentence, not a number glued to a plural.
      body += '<div class="hnp-details-note">' + _esc(uses === 1
        ? _t('panel.hydrationNutrition.usedInOneTrip', 'Used in 1 trip')
        : _t('panel.hydrationNutrition.usedInTrips', 'Used in {n} trips').replace('{n}', String(uses))) + '</div>';
    }
    // THREE controls at most, one of them the ⋯ menu: six equal-weight buttons
    // in a 420px pane made the sheet a wall of chrome, and Pin next to Delete
    // read as peers. The forward actions (add to trip, pin) stay visible; the
    // rest live behind ⋯ with their own labels.
    var menuItems = '';
    // ONE library action per ownership, exactly as the row's ⋯ menu reads:
    // Duplicate is for a meal you own (it makes "X (copy)"); a bundled one is
    // ADOPTED with Save to My meals, which keeps its own (possibly translated)
    // name. Both used to sit in every pane, so a recommendation offered two
    // near-identical buttons whose only difference was the word "(copy)".
    if (meal.userOwned) {
      menuItems += '<button type="button" class="hnp-menu-item" role="menuitem" data-hnp-dup="' + _esc(meal.id) + '">' +
        _hnpUiIcon('copy','⧉') + ' ' + _esc(_t('panel.hydrationNutrition.duplicate', 'Duplicate')) + '</button>';
    } else {
      // Already adopted: the action becomes the fact, disabled, so the reader
      // can see that it was done instead of saving the same meal twice.
      menuItems += _ownedCopyOf(meal)
        ? '<button type="button" class="hnp-menu-item" role="menuitem" disabled>' +
          _hnpUiIcon('check','✓') + ' ' + _esc(_t('panel.hydrationNutrition.inMyMeals', 'In My meals')) + '</button>'
        : '<button type="button" class="hnp-menu-item" role="menuitem" data-hnp-save-copy="' + _esc(meal.id) + '">' +
          _hnpUiIcon('plus','＋') + ' ' + _esc(_t('panel.hydrationNutrition.saveToMyMeals', 'Save to My meals')) + '</button>';
    }
    // NO pack item here any more (user request: the planner keeps the checklist
    // in step by itself, and packing is done in the gear checklist). What stays
    // is the one fact the reader still needs when the plugin is off: why the
    // pack's rows are not moving.
    if (!packAvailable && !_dashboardSurface()) {
      // Not available is a FACT the reader needs: the pack action was here a
      // moment ago and the plugin is off. A silently missing item reads as a
      // bug; a disabled one that says why is an instruction.
      menuItems += '<button type="button" class="hnp-menu-item" role="menuitem" disabled>' +
        _hnpUiIcon('backpack','🎒') + ' ' + _esc(_t('panel.hydrationNutrition.packOff', 'Gear pack is off — enable Gear Manager to pack meals')) + '</button>';
    }
    if (meal.userOwned) {
      menuItems += '<button type="button" class="hnp-menu-item" role="menuitem" data-hnp-edit="' + _esc(meal.id) + '">' +
        _hnpUiIcon('edit','✏️') + ' ' + _esc(_t('panel.hydrationNutrition.edit', 'Edit')) + '</button>' +
        '<button type="button" class="hnp-menu-item hnp-menu-item--danger" role="menuitem" data-hnp-del="' + _esc(meal.id) + '">' +
        _hnpUiIcon('trash','🗑️') + ' ' + _esc(_t('panel.hydrationNutrition.del', 'Delete')) + '</button>';
    }
    // TWO ROWS (user request: "perhaps 2 lines"): the meal's own switches — pin
    // and how it is made — sit on a quiet line of their own, and the ONE forward
    // action shares the last line with the pane's ⋯. In one row the four
    // controls competed for the same edge and the primary action read as the
    // third of four equal pills.
    // TWO controls left in the footer, one of them the ⋯ menu (user request:
    // "in the recipe mode we don't need the cold soak button"): pin, the forward
    // action, then the disclosure. The pin used to share a row of its own with
    // the mode switch — a row with one button in it once the switch moved into
    // the guide it belongs to.
    body += '<div class="hnp-details-acts">' +
      '<div class="hnp-details-acts-row hnp-details-acts-row--main">' +
      '<button type="button" class="hnp-btn hnp-btn--quiet hnp-details-switch" data-hnp-fav="' + _esc(meal.id) + '"' +
        ' aria-pressed="' + (_isFav(meal.id) ? 'true' : 'false') + '">' +
        (_isFav(meal.id) ? _hnpUiIcon('star','★') + ' ' + _esc(_t('panel.hydrationNutrition.unpin', 'Unpin')) : _hnpUiIcon('starOff','☆') + ' ' + _esc(_t('panel.hydrationNutrition.pin', 'Pin'))) + '</button>' +
      // The forward action exists in BOTH states. Without a trip the pick goes
      // to the draft bucket, which `adoptTrip` carries into the first real trip
      // — so telling the reader to "plan a trip first" was not a limitation,
      // it was a leftover from before that bucket was real.
      // The button states the meal's OWN presence (user: "if added already to
      // the pack, we need to update this button as well"): with servings
      // already in the trip, "Add to this trip" promised a first add that had
      // happened, so it offers the next serving instead and puts the count and
      // the pack fact in the title (the pack is a second surface; its control
      // lives in ⋯ and must not become a second meaning for this one).
      '<button type="button" class="hnp-btn hnp-btn--primary" data-hnp-add="' + _esc(meal.id) + '"' +
        ' title="' + _esc(_addButtonHint(picked, inPack)) + '">' +
        _esc(picked > 0
          ? _t('panel.hydrationNutrition.addAnotherServing', 'Add another serving')
          : (_hasTrip()
            ? _t('panel.hydrationNutrition.addToTrip', 'Add to this trip')
            : _t('panel.hydrationNutrition.addToPlan', 'Add to the plan'))) + '</button>' +
      // The ⋯ menu is LAST, at the right edge: the row reads left-to-right in
      // the order of what the buttons DO — the forward action, then the rest
      // behind one disclosure — and a menu in the middle of the row read as a
      // gap between two unrelated controls. Its list opens UP and to the LEFT
      // of the button, so the last item is the last thing on the line.
      '<span class="hnp-more">' +
        '<button type="button" class="hnp-btn hnp-btn--quiet hnp-more-toggle" data-hnp-more-toggle="1"' +
          ' aria-haspopup="true" aria-expanded="false" aria-label="' +
          _esc(_t('panel.hydrationNutrition.moreActions', 'More actions')) + '"' +
          ' title="' + _esc(_t('panel.hydrationNutrition.moreActions', 'More actions')) + '">' + _hnpUiIcon('more','⋯') + '</button>' +
        '<div class="hnp-more-list" data-hnp-more-list="1" role="menu" hidden>' + menuItems + '</div>' +
      '</span>' +
      // No ✕ here: the sub-panel head owns Close (plus the backdrop and Escape),
      // so a second close control inside the actions would duplicate the shell's.
      '</div>' +
      '</div></div>';
    return body;
  }

  /**
   * The List / Grid pair — ONE builder for the three menus (Meals in the plan
   * hero's ⋯, Log in the log's ⋯, Shop in the list's ⋯).
   *
   * The three read and write the same `_viewMode`, so choosing tiles on one tab
   * lays the other two out as tiles too (user request: "it applies to the 3
   * tabs"). One builder is what keeps the three copies of the pair from
   * disagreeing about which choice is checked.
   */
  function _viewRadiosHtml() {
    var grid = _viewMode === 'grid';
    var radio = function (value, ico, label, checked) {
      return '<button type="button" class="hnp-menu-item" role="menuitemradio"' +
        ' aria-checked="' + (checked ? 'true' : 'false') + '" data-hnp-view="' + value + '">' +
        '<span class="hnp-menu-ico" aria-hidden="true">' + ico + '</span>' + _esc(label) +
      '</button>';
    };
    return radio('list', '\u2630', _t('panel.hydrationNutrition.shopViewList', 'List'), !grid)
      + radio('grid', '\u25A6', _t('panel.hydrationNutrition.shopViewGrid', 'Grid'), grid);
  }

  /**
   * The hero banner — the SAME shape as the Gear Closet's `.gc-hero`
   * (icon tile + Sora title + stat pills on the shared
   * `.panel-hero-tinted` tint contract), so the two panels open alike.
   * The four targets live in the hero as pills instead of in their own
   * "What this trip needs" card: they were the first thing on the surface
   * and the card cost a whole block of vertical space between the title and
   * the meal plan. One banner now states the scenario's numbers — the trip's
   * when there is one, the simulator's otherwise.
   */
  /** The hero's plugin tile — ONE builder, so the three tab heroes open with
   *  the same picture at the same size. */
  function _heroIcoHtml() {
    return '<div class="hnp-hero-ico" aria-hidden="true">' +
      '<img class="hnp-hero-ico-img" src="assets/svg/plugins/hidratation.svg" alt="" />' +
    '</div>';
  }

  /**
   * The hero's progress ring — the same conic ring the consumption CARD's group
   * headers and the shop card's bar state, at hero size. `--hnp-done` is the
   * only input (no SVG, no image), and the ring is `aria-hidden`: the sentence
   * beside it states the same number in words, so a second announcement would
   * be a duplicate.
   */
  function _heroDonutHtml(pct) {
    return '<div class="hnp-hero-donut" style="--hnp-done:' + pct + '" aria-hidden="true">' +
      '<span class="hnp-hero-donut-val">' + pct + '<i>%</i></span>' +
    '</div>';
  }

  /**
   * The hero's bar — one track/fill pair used by the tab heroes, the shopping
   * card and the gear foot, so a bar means the same thing wherever it appears.
   */
  function _heroTrackHtml(pct, ariaLabel) {
    return '<div class="hnp-hero-track" role="progressbar" aria-valuemin="0" aria-valuemax="100"' +
      ' aria-valuenow="' + pct + '" aria-label="' + _esc(ariaLabel) + '">' +
      '<div class="hnp-hero-fill" style="width:' + pct + '%"></div>' +
    '</div>';
  }

  /** Hero banner — context-aware to the active tab.
   *
   *  plan:   recommendation stats (water / kcal / tabs / food / pets) + add meal
   *  shop:   shopping list summary (to buy / owned) + print list + mark all bought
   *  consume: today's consumption ring + count + mark all / clear all + export PDF
   *
   *  All three are rendered; the inactive ones carry `hidden`, exactly like the
   *  tab panels below. `applyTab` flips which one shows. Each one is the SAME
   *  frame — plugin tile, body (title · sub · a visual measure), then the actions
   *  as a SIBLING of the body, so the buttons keep their place on the right at
   *  every width and every tab (the consumption hero used to nest them inside
   *  the body, where they stacked under the copy and the tab read as a
   *  different component).
   */
  function _heroHtml(tab, sub, scen, chosen, consumeSub) {
    return (
      _heroWithVisibility(_planHeroHtml(sub, scen, chosen), 'plan', tab) +
      _heroWithVisibility(_shopHeroHtml(chosen), 'shop', tab) +
      _heroWithVisibility(_consumeHeroHtml(consumeSub), 'consume', tab)
    );
  }

  function _heroWithVisibility(html, heroTab, activeTab) {
    var hidden = heroTab !== activeTab ? ' hidden' : '';
    return html.replace('panel-hero-tint--cyan"', 'panel-hero-tint--cyan"' + hidden + ' data-hnp-hero-tab="' + heroTab + '"');
  }

  /**
   * THE PLAN'S WHOLE WATER LOAD, WHEN IT STATES ONE (user report 2026-12-14:
   * the hero read "3.7 L Total fluids" over a bar reading "3.1 L · carry up
   * to 3 L · gather 0.1 L" — "the last one is the correct one").
   *
   * A leg that overflows its carry cap states the load as a PAIR: what the bag
   * takes and what the next stop supplies. That pair is the whole water —
   * `waterCarrySplit` prices `waterToCarryL` as drinking + cooking + the
   * animals' bottles, and the card labels the cook and pet rows "included" in
   * it — so a surface that adds those shares on top counts them twice
   * (3 + 0.6 + 0.1 = 3.7 beside the plan's own 3.1).
   *
   * Null when the plan gathers nothing: then the rows are the answer, and a
   * step is the person's own figure.
   */
  function _waterPlanBagTotal(scen) {
    try {
      var fig = _resupplyFigures(scen, 'water');
      if (!fig) return null;
      var pack = Number(fig.pack) || 0;
      var gather = Number(fig.gather) || 0;
      var cap = 0;
      try { cap = Number(scen && scen.resupply && scen.resupply.waterCarryCapacityL) || 0; } catch (_) { cap = 0; }
      if (!(cap > 0) || !(gather > 0) || !(pack > 0)) return null;
      return Math.round((pack + gather) * 10) / 10;
    } catch (_) { return null; }
  }

  /**
   * The hero's water figures, read through the SAME rows the pack section draws.
   *
   * The rows state a stepped / carried amount when one exists — the pack's own
   * stored spelling is the newer figure (see `_carriedFromPack`), which is also
   * why the Hydration Tracker card, Nearby Trails and the Trip Dialer's live
   * cell read it — while the scenario keeps answering with the requirement. Two
   * answers to one question in one card is what the reader sees as a bug (user
   * report 2026-11-20: "this is the autofill … some items differ i.e water").
   * So the tiles add up the rows they sit above, and fall back to the scenario
   * only for a figure no row states (food is the meals' own subject).
   */
  function _heroFigures(scen) {
    // ONE kcal reading for every surface: `totalCalories` is the aggregate, but
    // a stored/frozen scenario can carry the human figure and no aggregate (the
    // journal and the Active Trip both read `humanCalories` first). The hero
    // printed the aggregate alone, so such a trip stated "0" kcal beside a
    // non-zero "Food to pack" — food with no energy in it (user report
    // 2026-11-22: "0 total kcal ??").
    var kcalAggregate = scen ? Number(scen.totalCalories) || 0 : 0;
    if (scen && !(kcalAggregate > 0)) kcalAggregate = Number(scen.humanCalories) || 0;
    var out = {
      water: scen ? Number(scen.totalWater || 0) : 0,
      kcal: Math.round(kcalAggregate),
      tabs: scen ? Number(scen.electrolytes || 0) : 0,
      foodKg: scen ? Number(scen.foodKg || 0) : 0,
      petWater: scen ? Number(scen.petWater || 0) : 0,
      petKcal: scen ? Math.round(Number(scen.petCalories || 0)) : 0,
      // THE ANIMALS' FOOD WEIGHS SOMETHING TOO (user request 2026-12-14:
      // "include the pet food's weight too"). The hero stated the pet's kcal
      // alone, so the bag's own mass had a line with no weight in it beside
      // lines that all carry one. Derived from the same density the plan prices
      // food with, so the two can never disagree.
      petFoodKg: scen
        ? (Number(scen.petFoodKg) > 0
          ? Number(scen.petFoodKg)
          : (Math.max(0, Number(scen.petCalories) || 0) / _kcalPerKg()))
        : 0
    };
    try {
      var rows = _derivedPackRows();
      if (!rows || !rows.length) return out;
      var carried = function (key) {
        for (var i = 0; i < rows.length; i++) {
          // Rows without a stepper still state a figure: the cook water is a
          // derived row, so it has no `_packAdjust` key and its own amount is
          // the answer. Without this fallback it read as no water at all.
          var rowKey = _adjustKeyForRow(rows[i]) || (rows[i] && rows[i]._hydKey);
          if (rowKey !== key) continue;
          // The user's OWN step, else the PLAN's own row amount. The checklist's
          // spelling is not restated here: a stale pack row (0.3 L) became the
          // hero's "0.4 L Total fluids" beside the card's 1.1 L, and the tile
          // is labelled as the recommendation, not as what the bag holds (user
          // report 2026-11-22). `_planDriftedFromPack` moves the bag onto the
          // plan; the plan does not move onto the bag.
          var stepped = _packAdjust[key];
          var own = _rowAmount(rows[i]);
          if (own == null) own = Number(rows[i] && rows[i].weight) / 1000 || 0;
          var v = (stepped != null) ? Number(stepped) : own;
          return (isFinite(v) && v > 0) ? v : null;
        }
        return null;
      };
      var w = carried('water');
      var pw = carried('petWater');
      var cw = carried('cookWater');
      var tabs = carried('tabs');
      // AN OVER-CAP LEG PACKS THE CAP, NOT THE REQUIREMENT: the Water Carry row
      // states the packed litres, so the tile that adds that row up must too
      // (3 L + 3.6 + 0.9, not 4.3 + 3.6 + 0.9 beside a row saying 3 L — audited
      // 2026-12-07). The gather chip states the rest of the need.
      // …AND ONLY WHEN THE PLAN GATHERS (user report 2026-12-14: "this is not
      // updated when we change"). The pack figure replaced the person's own
      // step on every trip, so a stepped 2.5 L read 1.2 L here and the tile
      // added the plan's bottle to the shares (2.5 L) while the row said 3.8 L.
      // A CAPPED PLAN ALREADY STATES THE WHOLE LOAD, so it is the answer by
      // itself (user report 2026-12-14: "3.7 L" here over "3.1 L" on the bar,
      // "the last one is the correct one"). The pair covers drinking, cooking
      // and the animals, and adding those shares to it counted them twice.
      var planBag = _waterPlanBagTotal(scen);
      if (planBag > 0) {
        out.water = planBag;
        if (pw != null) out.petWater = pw;
      } else if (w != null) {
        // ONE CARRIED TOTAL: the person's Water Carry, the animal's bottle and
        // the water the meals need all ride the same bag, so the tile adds the
        // three rows beneath it rather than restating the scenario's own split
        // (the rows stay separate below, because each is packed and stepped on
        // its own).
        out.water = Math.round((w + (pw != null ? pw : out.petWater) + (cw || 0)) * 10) / 10;
        if (pw != null) out.petWater = pw;
      }
      if (tabs != null) out.tabs = Math.round(tabs);
    } catch (_) { /* the scenario's own figures stand */ }
    return out;
  }

  /** Plan tab hero: recommendation targets and pack actions. */
  function _planHeroHtml(sub, scen, chosen) {
    var fig = _heroFigures(scen);
    // PER DAY IS THE TILE; THE TRIP TOTAL RIDES BENEATH IT.
    //
    // The pills are a trip's TOTAL demand, so a 2-day trip for a walker and a
    // dog read "12,225 kcal" — a number a reader takes for a day's food (user
    // report 2026-12-07: "feels very high"). A multi-day trip now states the
    // day first and keeps the trip total under it, so neither reading is lost
    // (user instruction: "we need per day hero … and we need to show the totals
    // for the trip"). A one-day trip IS its own total, so it keeps the single
    // line it always had, and the no-scenario state keeps its dashes.
    var days = Math.max(1, Math.round(Number(scen && scen.tripDays) || 1));
    var multi = !!scen && days > 1;
    var perDay = function (value) {
      var n = Number(value) || 0;
      return multi ? n / days : n;
    };
    var tripLine = function (text) {
      if (!multi || !text) return '';
      return _t('panel.hydrationNutrition.heroTripTotal', '{value} for the trip').replace('{value}', text);
    };
    // A daily tab count is a real fraction (11 tabs over 2 days is 5.5 a day),
    // so it keeps one decimal rather than rounding the day away.
    var perDayNum = function (value) {
      return String(Math.round(perDay(value) * 10) / 10);
    };
    var water = scen ? Number(perDay(fig.water)).toFixed(1) + ' L' : '—';
    // ZERO KILOCALORIES IS NOT A RECOMMENDATION. A trip with nothing to eat is
    // an uncomputed scenario, not a plan for 0 kcal, so the tile says so the
    // way it already does when there is no scenario at all — a bare "0" read
    // as an answer (user report 2026-11-22: "0 total kcal ??").
    var kcalNum = Math.round(Number(fig.kcal) || 0);
    var kcal = (scen && kcalNum > 0) ? Math.round(perDay(kcalNum)).toLocaleString() : '—';
    var tabs = scen ? perDayNum(fig.tabs) : '—';
    var food = scen ? Number(perDay(fig.foodKg)).toFixed(2) + ' kg' : '—';
    var petWater = scen && fig.petWater ? Number(perDay(fig.petWater)).toFixed(1) + ' L' : null;
    var petFood = scen && fig.petKcal ? Math.round(perDay(fig.petKcal)).toLocaleString() + ' kcal' : null;
    // …AND ITS WEIGHT (user request 2026-12-14: "include the pet food's weight
    // too"). The pet's line is the only hero figure that carried no mass; the
    // grams ride beside the energy, at the day's share like the kcal above it.
    if (petFood && fig.petFoodKg > 0) {
      var petFoodKgDay = perDay(fig.petFoodKg);
      if (petFoodKgDay > 0) petFood += ' \u00b7 ' + Number(petFoodKgDay).toFixed(2) + ' kg';
    }
    var hasPets = scen && Array.isArray(scen.pets) && scen.pets.length > 0;
    // The TRIP totals, under each pill — the same figures the pills used to
    // carry alone, stated once the day's share leads.
    var kcalTotal = (scen && kcalNum > 0) ? tripLine(kcalNum.toLocaleString()) : '';
    var tabsTotal = scen ? tripLine(String(fig.tabs)) : '';
    var foodTotal = scen ? tripLine(Number(fig.foodKg).toFixed(2) + ' kg') : '';
    var waterTotal = scen ? tripLine(Number(fig.water).toFixed(1) + ' L') : '';
    var petWaterTotal = (scen && fig.petWater) ? tripLine(Number(fig.petWater).toFixed(1) + ' L') : '';
    var petFoodTotal = (scen && fig.petKcal)
      ? tripLine(Math.round(Number(fig.petKcal)).toLocaleString() + ' kcal'
        + (Number(fig.petFoodKg) > 0 ? ' \u00b7 ' + Number(fig.petFoodKg).toFixed(2) + ' kg' : '')) : '';
    var label = function (dayKey, dayText, totalKey, totalText) {
      return multi ? _t(dayKey, dayText) : _t(totalKey, totalText);
    };
    var h = '<div class="hnp-hero panel-hero-tinted panel-hero-tint--cyan">' +
      '<div class="hnp-hero-ico" aria-hidden="true">' +
        '<img class="hnp-hero-ico-img" src="assets/svg/plugins/hidratation.svg" alt="" />' +
      '</div>' +
      '<div class="hnp-hero-body">' +
        // The fallback IS the catalogued title: a longer fallback only reaches
        // the surfaces that have no dictionary, and there the hero would name
        // itself something the tab beside it never says.
        '<div class="hnp-hero-title">' + _esc(_t('panel.hydrationNutrition.title', 'Hydration & Nutrition Planner')) + '</div>' +
        (sub ? '<div class="hnp-hero-sub">' + _esc(sub) + '</div>' : '') +
        // The four numbers are the PLAN's RECOMMENDATION, not a record of what
        // is packed (user request: "we need to have some prefix saying
        // Recommendation"). The caption says so once, above them, and is left
        // out when the engine has no scenario to recommend from — a label over
        // four dashes would claim a recommendation nobody computed.
        // TWO lines, and the second is the one `.hnp-hero-totals-caption`
        // already styles: the label names the group ("Recommendation"), the
        // caption under it states the BASIS (trip totals, people + pets). Run
        // together on one line they read as a single 50-character label, which
        // is how the caption stopped being read as the explanation it is.
        // NO group label and NO basis caption (user request: "remove duplicated
        // info … perhaps we could reduce the number of lines combining some
        // elements"). "Recommendation" was a second title over four numbers
        // that already sit under the hero's own title, and the caption restated
        // the sub-line directly above it — three lines to introduce one row.
        // The pills carry their own labels; the sub-line carries the basis.
        _heroStatsOpenTag() +
          _heroStat(_hnpUiIcon('flame','🔥'), kcal,
            label('panel.hydrationNutrition.needsKcalDay', 'Total kcal / day', 'panel.hydrationNutrition.needsKcal', 'Total kcal'), kcalTotal) +
          _heroStat(_hnpUiIcon('bolt','⚡'), tabs,
            label('panel.hydrationNutrition.needsTabsDay', 'Electrolyte tabs / day', 'panel.hydrationNutrition.needsTabs', 'Electrolyte tabs'), tabsTotal) +
          _heroStat(_hnpUiIcon('foodPack','🥣'), food,
            label('panel.hydrationNutrition.needsFoodDay', 'Food to pack / day', 'panel.hydrationNutrition.needsFood', 'Food to pack'), foodTotal) +
          _heroStat(_hnpUiIcon('water','💧'), water,
            label('panel.hydrationNutrition.needsWaterDay', 'Total fluids / day', 'panel.hydrationNutrition.needsWater', 'Total fluids'), waterTotal) +
          // Pet companion pills — only when the trip has pets, so the numbers
          // don't read as "extra baggage" on a human-only trip.
          (hasPets && petWater ? _heroStat(_hnpUiIcon('paw','🐕'), petWater,
            label('panel.hydrationNutrition.petWaterDay', 'Pet water / day', 'panel.hydrationNutrition.petWater', 'Pet water'), petWaterTotal) : '') +
          (hasPets && petFood ? _heroStat(_hnpUiIcon('bone','🦴'), petFood,
            label('panel.hydrationNutrition.petFoodDay', 'Pet food / day', 'panel.hydrationNutrition.petFood', 'Pet food'), petFoodTotal) : '') +
          _basisBadgeHtml() +
          _devBasisChipHtml() +
        '</div>' +
      '</div>' +
      // The two surfaces this panel shares its subject with: the library it
      // reads (add/edit/delete a meal) and the pack those meals are carried in.
      '<div class="hnp-hero-actions">' +
        // No cooking-help button here (user request: remove it). The reference
        // itself went with it: the meal's own prep/clean-up guidance already
        // travels in its details pane (`_detailViewSegHtml`), so a second door
        // to the same advice was a banner control the banner did not need.
        '<button type="button" class="hnp-btn hnp-btn--primary" data-hnp-add-meal="1">' +
          '<span aria-hidden="true">＋</span> ' + _esc(_t('panel.hydrationNutrition.addMeal', 'Add meal')) + '</button>' +
        // The ⋯ is BACK, with a different set of items. It was removed when its
        // only item was "Clear this trip's meals" and a destructive action that
        // empties a whole trip does not belong behind a glyph in the banner —
        // that action now sits at the BOTTOM of the "On this trip" card, next
        // to the things it clears. Everything here is non-destructive and
        // whole-surface (the library, the list), so the hero is where it lives.
        _heroMenuHtml(chosen) +
      '</div>' +
      // CLOSE THE HERO. Without this the panel body (plan, shopping, library,
      // details) nested INSIDE the hero's flex row: MEASURED in the served app
      // at 1440px the hero was 1424x588 and the body started 355px to its right,
      // because every card became a flex child of the banner.
      '</div>';
    return h;
  }

  /**
   * The shopping list's ⋯ — ONE door to the list's occasional actions.
   *
   * It used to close the card's progress line, four pixels under a hero that
   * stated the same list; the list's actions belong where the list's measure is
   * (user request: "improve the shopping list's hero … then reskin, redo,
   * whatever you need"). Grouping, layout, copy, the two file doors, mark-all-
   * bought and start-over; the FREQUENT ones (print, mark all bought) stay on
   * the hero's face beside it.
   */
  function _shopMenuHtml(buyCount, ownedCount) {
    var grouped = _shopGroupBy === 'meal' ? 'meal' : 'aisle';
    var item = function (role, attr, ico, label, checked) {
      return '<button type="button" class="hnp-menu-item" role="menuitem' + (role || '') + '"' +
        (checked == null ? '' : ' aria-checked="' + (checked ? 'true' : 'false') + '"') +
        ' ' + attr + '="1">' +
        '<span class="hnp-menu-ico" aria-hidden="true">' + ico + '</span>' + _esc(label) +
      '</button>';
    };
    var radio = function (attr, value, ico, label, checked) {
      return '<button type="button" class="hnp-menu-item" role="menuitemradio"' +
        ' aria-checked="' + (checked ? 'true' : 'false') + '" ' + attr + '="' + value + '">' +
        '<span class="hnp-menu-ico" aria-hidden="true">' + ico + '</span>' + _esc(label) +
      '</button>';
    };
    var moreLabel = _t('panel.hydrationNutrition.shopMoreAria', 'More list actions');
    return '<span class="hnp-more hnp-hero-more">' +
        '<button type="button" class="hnp-btn hnp-btn--quiet hnp-more-toggle" data-hnp-more-toggle="1"' +
          ' aria-haspopup="true" aria-expanded="false" aria-label="' + _esc(moreLabel) + '"' +
          ' title="' + _esc(moreLabel) + '">' + _hnpUiIcon('more','⋯') + '</button>' +
        '<div class="hnp-more-list" data-hnp-more-list="1" role="menu" hidden>' +
          '<div class="hnp-menu-label">' + _esc(_t('panel.hydrationNutrition.shopGroupAria', 'Group the list by')) + '</div>' +
          radio('data-hnp-shop-groupby', 'aisle', '🧺', _t('panel.hydrationNutrition.shopGroupAisles', 'Aisles'), grouped === 'aisle') +
          radio('data-hnp-shop-groupby', 'meal', '🍽️', _t('panel.hydrationNutrition.shopGroupMeals', 'By meal'), grouped === 'meal') +
          '<div class="hnp-menu-sep" role="separator"></div>' +
          '<div class="hnp-menu-label">' + _esc(_t('panel.hydrationNutrition.shopMenuView', 'View')) + '</div>' +
          _viewRadiosHtml() +
          '<div class="hnp-menu-sep" role="separator"></div>' +
          item('', 'data-hnp-copy-list', _hnpUiIcon('copy','📋'), _t('panel.hydrationNutrition.copyList', 'Copy list')) +
          // The list's OWN doors — the plan hero's menu carries no second copy
          // (one subject per menu). Both files are CSV, so neither label says
          // so: the format is a fact about the file, not the action. The icons
          // are the meals menu's (tray out / tray in), so the same verb draws
          // the same mark on both surfaces.
          item('', 'data-hnp-export-list', _svgIcon('svgExport', '⬇'), _t('panel.hydrationNutrition.exportListMenu', 'Export shopping list (CSV)')) +
          // The list's own print door (user report: "here we are missing the
          // print shopping list"). It was removed with the row that used to
          // carry it, and the list's ⋯ is where every other list action lives.
          item('', 'data-hnp-export-list-pdf', _svgIcon('svgPrint', '🖨️'), _t('panel.hydrationNutrition.exportListPdf', 'Print shopping list')) +
          // NO print here: the hero carried the print door and it was removed
          // with the rest of that row, so the list is exported as CSV and not
          // printed. NO import here either (user request): the card's import
          // door is the only import control on the shopping surface.
          (ownedCount
            ? item('', 'data-hnp-reset-shop', _hnpUiIcon('undo','↺'), _t('panel.hydrationNutrition.shopReset', 'Start the list over'))
            : '') +
        '</div>' +
      '</span>';
  }

  /**
   * The log's ⋯ — the consumption tab's own view menu.
   *
   * The shopping list has carried this shape since the list was reskinned
   * (grouping, layout, copy, file doors); the log had none of them, and the two
   * lists are read the same way (user request: "the log's tab also need of
   * something similar … so we can see the 2 types of views (list or grid), the
   * group by, the copy etc."). Same menu classes, same radio pairs, same
   * behaviour: a choice repaints the card and nothing else.
   */
  function _logMenuHtml() {
    var grouped = _logGroupBy === 'day' ? 'day' : 'category';
    var radio = function (attr, value, ico, label, checked) {
      return '<button type="button" class="hnp-menu-item" role="menuitemradio"' +
        ' aria-checked="' + (checked ? 'true' : 'false') + '" ' + attr + '="' + value + '">' +
        '<span class="hnp-menu-ico" aria-hidden="true">' + ico + '</span>' + _esc(label) +
      '</button>';
    };
    var item = function (attr, ico, label) {
      return '<button type="button" class="hnp-menu-item" role="menuitem" ' + attr + '="1">' +
        '<span class="hnp-menu-ico" aria-hidden="true">' + ico + '</span>' + _esc(label) +
      '</button>';
    };
    var moreLabel = _t('panel.hydrationNutrition.logMenuAria', 'More log actions');
    return '<span class="hnp-more hnp-hero-more">' +
        '<button type="button" class="hnp-btn hnp-btn--quiet hnp-more-toggle" data-hnp-more-toggle="1"' +
          ' aria-haspopup="true" aria-expanded="false" aria-label="' + _esc(moreLabel) + '"' +
          ' title="' + _esc(moreLabel) + '">' + _hnpUiIcon('more','⋯') + '</button>' +
        '<div class="hnp-more-list" data-hnp-more-list="1" role="menu" hidden>' +
          '<div class="hnp-menu-label">' + _esc(_t('panel.hydrationNutrition.logGroupAria', 'Group the log by')) + '</div>' +
          radio('data-hnp-log-groupby', 'category', '🗂️', _t('panel.hydrationNutrition.logGroupCategory', 'Categories'), grouped === 'category') +
          radio('data-hnp-log-groupby', 'day', '📅', _t('panel.hydrationNutrition.logGroupDays', 'Trip days'), grouped === 'day') +
          '<div class="hnp-menu-sep" role="separator"></div>' +
          '<div class="hnp-menu-label">' + _esc(_t('panel.hydrationNutrition.shopMenuView', 'View')) + '</div>' +
          _viewRadiosHtml() +
          '<div class="hnp-menu-sep" role="separator"></div>' +
          item('data-hnp-log-copy', _hnpUiIcon('copy','📋'), _t('panel.hydrationNutrition.logCopy', 'Copy log')) +
          item('data-hnp-log-reset', _hnpUiIcon('undo','↺'), _t('panel.hydrationNutrition.logClear', 'Clear this day')) +
          // The export is a MENU row, not a hero button (user request: "move
          // [Export consumption PDF] to the ⋯ and remove this button, only
          // [Mark all]"). The hero keeps one action per day + one menu, so a
          // reader looking for a control finds exactly one home for each.
          '<div class="hnp-menu-sep" role="separator"></div>' +
          item('data-hnp-export-consumption-pdf', '🖨️', _t('panel.hydrationNutrition.exportConsumptionPdf', 'Export consumption PDF')) +
        '</div>' +
      '</span>';
  }

  /**
   * The WHOLE trip's log as a choosable list — the log's "by day" grouping.
   *
   * One row per logged day, with its own x/y and a press that lands on that
   * day. It is the trip-level reading the day card cannot give: how many days
   * were actually logged, and which one is thin.
   */
  function _logDaysHtml(activeISO) {
    var store = _consumeStore();
    var allState = {};
    try { allState = (store && typeof store.getConsumptionState === 'function') ? (store.getConsumptionState() || {}) : {}; } catch (_) { allState = {}; }
    var dates = Object.keys(allState).sort();
    if (!dates.length) {
      return '<div class="hnp-empty" role="status">' +
        _esc(_t('panel.hydrationNutrition.logNoDays', 'No day has a log yet.')) + '</div>';
    }
    var rows = '';
    var win = _consumeTripWindow();
    for (var i = 0; i < dates.length; i++) {
      var iso = dates[i];
      var day = allState[iso] || {};
      var items = _consumeItems(iso) || [];
      var done = 0;
      for (var j = 0; j < items.length; j++) if (day[items[j].name] === true) done++;
      var dayNo = _consumeDayNumber(iso, win);
      var pick = _t('panel.hydrationNutrition.logPickDay', 'Show {date}')
        .replace('{date}', _consumeDateLabel(iso));
      rows += '<div class="hnp-row hnp-row--pick' + (iso === activeISO ? ' is-selected' : '') + '">' +
        '<button type="button" class="hnp-row-main" data-hnp-consume-date="' + _esc(iso) + '"' +
          ' title="' + _esc(pick) + '" aria-label="' + _esc(pick) + '">' +
          '<span class="hnp-row-ico" aria-hidden="true">✅</span>' +
          '<span class="hnp-row-name">' + (dayNo
              ? _esc(_t('panel.hydrationNutrition.dayN', 'Day {n}').replace('{n}', String(dayNo))) + ' · '
              : '') + _esc(_consumeDateLabel(iso)) +
            '<span class="hnp-row-wt">' + _esc(_t('panel.hydrationNutrition.logDayRow', '{x} of {y} logged')
              .replace('{x}', String(done)).replace('{y}', String(items.length))) + '</span>' +
          '</span>' +
          '<span class="hnp-row-chevron" aria-hidden="true">›</span>' +
        '</button></div>';
    }
    return '<div class="hnp-sec" data-hnp-log-days="1">' +
      '<div class="hnp-sec-head">' +
        '<span class="hnp-sec-ico" aria-hidden="true">📅</span>' +
        '<span class="hnp-sec-label">' + _esc(_t('panel.hydrationNutrition.logTripTitle', 'The whole trip')) + '</span>' +
        '<span class="hnp-sec-count">' + dates.length + '</span>' +
      '</div>' + rows + '</div>';
  }

  /**
   * Shopping tab hero: the list's ONE measure, its doors, and its actions.
   *
   * The card below used to state the same progress a second time — its own bar,
   * its own "2 / 5 in your basket" and its own ⋯, four pixels under a hero that
   * already carried a bar and two "To buy / I have it" pills. Two measures of one
   * list, and the occasional actions sat in the card while the frequent ones
   * (print, mark all bought) sat in the hero (user request: "improve the
   * shopping list's hero … then reskin, redo, whatever you need to make it
   * better").
   *
   * It is ONE line now — the bar, with the basket's count beside it — and the ⋯
   * moved up next to print, so the tab reads top to bottom as measure, doors,
   * then the list. The pills and the "Shopping list progress" label went with the
   * card's copy: the two numbers are the sentence above them, and the column
   * heads state them again where the rows are.
   */
  function _shopHeroHtml(chosen) {
    var items = _shopItemsCurrent();
    // The SAME counter the card and the widget use (`countToBuy`), so the hero's
    // pair, the column heads and the mini widget cannot disagree.
    var counts = _countToBuy(items, _pantryNow());
    var total = counts.total;
    var ownedCount = counts.owned;
    var toBuy = Math.max(0, total - ownedCount);
    var pct = total > 0 ? Math.round((ownedCount / total) * 100) : 0;
    var subTxt = total > 0
        ? _t('panel.hydrationNutrition.shopHeroSub', '{toBuy} to buy · {owned} already owned')
            .replace('{toBuy}', String(toBuy)).replace('{owned}', String(ownedCount))
        : _t('panel.hydrationNutrition.shopEmpty', 'Pick a few meals and their ingredients show up here.');
    var h = '<div class="hnp-hero panel-hero-tinted panel-hero-tint--cyan">' +
      '<div class="hnp-hero-ico" aria-hidden="true">' +
        '<img class="hnp-hero-ico-img" src="assets/svg/plugins/hidratation.svg" alt="" />' +
      '</div>' +
      '<div class="hnp-hero-body">' +
        '<div class="hnp-hero-title">' + _esc(_t('panel.hydrationNutrition.shopTitle', 'Shopping list')) + '</div>' +
        (subTxt ? '<div class="hnp-hero-sub">' + _esc(subTxt) + '</div>' : '') +
        (total
          ? '<div class="hnp-shop-cart">' +
              // ONE measure (user report: "they are some repeated elements"):
              // the bar, and the sentence above it states the numbers. The
              // "4 / 6 in your basket" figure that used to sit beside the bar
              // repeated the sub-line in the opposite direction, so the line
              // now says what is LEFT TO DO (to buy) and the bar shows how far
              // along the basket is. Its accessible name carries the ratio in
              // words, which is what a non-visual reader needs from a bar.
              _heroTrackHtml(pct, _t('panel.hydrationNutrition.shopProgressAria', '{got} of {total} items in your basket')
                .replace('{got}', String(ownedCount)).replace('{total}', String(total))) +
            '</div>'
          : '') +
      '</div>' +
      '<div class="hnp-hero-actions">' +
        // The list's occasional actions, in the hero with the list's measure
        // (the card's ⋯ moved up here with it). The bulk “Mark all bought”
        // control was removed (user request): each row keeps its own “I own
        // this”, and the menu’s import action was removed with it.
        //
        // The `+` above is load-bearing: this chain was cut short once (a
        // removed button left a bare `''` behind), and ASI ended the statement
        // there — the hero's `hnp-hero-actions` div stayed OPEN, swallowing the
        // journey rail and every tab panel below it.
        _shopMenuHtml(toBuy, ownedCount) +
      '</div>' +
      '</div>';
    return h;
  }

  /**
   * Consumption tab hero: the day's ring + count + mark all / clear all +
   * export PDF.
   *
   *  `sub` is the DAY, not the plan's basis sentence: this hero states what the
   *  CARD below it is showing ("Day 3 of 5 · Mon, 15 Jun"), the same way the
   *  plan hero states the trip's basis and the shop hero states what is left to
   *  buy. It used to be handed the plan's sub-line, so the logging tab explained
   *  a kcal target it does not measure.
   */
  function _consumeHeroHtml(sub) {
    var dateISO = _consumeDateIso();
    var store = _consumeStore();
    var state = store ? store.getConsumption(dateISO) : {};
    var grouped = _consumeGroupedItems(dateISO);
    var done = 0;
    var total = 0;
    for (var c = 0; c < _CONSUME_CATEGORIES.length; c++) {
      var cat = _CONSUME_CATEGORIES[c];
      var items = grouped[cat.key] || [];
      total += items.length;
      for (var i = 0; i < items.length; i++) if (state[items[i].name] === true) done++;
    }
    var pct = total > 0 ? Math.round((done / total) * 100) : 0;
    var remaining = Math.max(0, total - done);
    var totalsLabel = _t('panel.hydrationNutrition.consumeTotals', '{x} of {y} items consumed today')
      .replace('{x}', String(done)).replace('{y}', String(total));
    var heroNote = total === 0
      ? _t('panel.hydrationNutrition.consumeEmptyNote', 'Nothing to log yet — pick meals or add gear and the day fills in.')
      : (remaining === 0
          ? _t('panel.hydrationNutrition.consumeAllDone', 'Everything for this day is logged.')
          : _t('panel.hydrationNutrition.consumeRemaining', '{n} still to log').replace('{n}', String(remaining)));
    var allDoneDay = total > 0 && done === total;
    var allLabel = allDoneDay
      ? _t('panel.hydrationNutrition.consumeClearAll', 'Clear all')
      : _t('panel.hydrationNutrition.consumeMarkAll', 'Mark all');
    var allAria = allDoneDay
      ? _t('panel.hydrationNutrition.consumeMarkAllClearAria', 'Clear every item logged today')
      : _t('panel.hydrationNutrition.consumeMarkAllAria', 'Mark all {n} items for this day as consumed')
          .replace('{n}', String(total));
    var markAllBtn = total > 0
      ? '<button type="button" class="hnp-btn hnp-btn--quiet hnp-consume-markall' + (allDoneDay ? ' is-all' : '') + '"' +
          ' data-hnp-consume-all-day="1" aria-label="' + _esc(allAria) + '" title="' + _esc(allAria) + '">' +
          '<span class="hnp-menu-ico" aria-hidden="true">' + _hnpUiIcon(allDoneDay ? 'undo' : 'check', allDoneDay ? '↺' : '✓') + '</span>' +
          _esc(allLabel) + '</button>'
      : '';
    var h = '<div class="hnp-hero panel-hero-tinted panel-hero-tint--cyan">' +
      _heroIcoHtml() +
      '<div class="hnp-hero-body">' +
        '<div class="hnp-hero-title">' + _esc(_t('panel.hydrationNutrition.consumeTab', 'Consumption')) + '</div>' +
        (sub ? '<div class="hnp-hero-sub">' + _esc(sub) + '</div>' : '') +
        '<div class="hnp-hero-viz">' +
          _heroDonutHtml(pct) +
          '<div class="hnp-hero-copy">' +
            '<strong class="hnp-hero-count" data-bind="hnp-consumption-count">' + _esc(totalsLabel) + '</strong>' +
            '<span class="hnp-hero-note">' + _esc(heroNote) + '</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="hnp-hero-actions">' +
        markAllBtn +
        _logMenuHtml() +
      '</div>' +
      '</div>';
    return h;
  }

  /** Today's date as an ISO string (YYYY-MM-DD), in the device's timezone. */
  function _consumeToday() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  /** The date the consumption card is showing — defaults to today, lazily. */
  function _consumeDateIso() {
    if (!_consumeDate) _consumeDate = _consumeToday();
    return _consumeDate;
  }

  /** A short label for a date: "Mon, 15 Jun". */
  function _consumeDateLabel(dateISO) {
    try {
      var d = new Date(dateISO + 'T00:00:00');
      var opts = { weekday: 'short', month: 'short', day: 'numeric' };
      return d.toLocaleDateString(_locale(), opts);
    } catch (_) { return String(dateISO); }
  }

  /** Category key → label key for i18n lookups. */
  var _CONSUME_CATEGORIES = [
    { key: 'meals', labelKey: 'panel.hydrationNutrition.consumeCategoryMeals', stateTrueKey: 'panel.hydrationNutrition.consumeEaten', stateFalseKey: 'panel.hydrationNutrition.consumeNotEaten' },
    { key: 'water', labelKey: 'panel.hydrationNutrition.consumeCategoryWater', stateTrueKey: 'panel.hydrationNutrition.consumeDrank', stateFalseKey: 'panel.hydrationNutrition.consumeNotDrank' },
    { key: 'food', labelKey: 'panel.hydrationNutrition.consumeCategoryFood', stateTrueKey: 'panel.hydrationNutrition.consumeEaten', stateFalseKey: 'panel.hydrationNutrition.consumeNotEaten' },
    { key: 'electrolytes', labelKey: 'panel.hydrationNutrition.consumeCategoryElectrolytes', stateTrueKey: 'panel.hydrationNutrition.consumeTaken', stateFalseKey: 'panel.hydrationNutrition.consumeNotTaken' },
  ];

  /** The consumable item names for the current trip/day — derived pack rows
   *  (water, electrolytes, pet water, pet food) plus the picked meals.
   *
   *  The engine derives no aggregate food row: the plan's food is the MEALS it
   *  lists (user request: "remove [Food Rations] — we have already the meals, we
   *  don't need to show this anymore"). The consumption card is a list of what
   *  the walker eats today, and there the meals are the food.
   *  This is the single list the card renders from; the store holds the boolean
   *  per item per day. Returns {name, icon, isMeal} objects.
   *
   *  The list is NOT sorted here: which category a row belongs to is
   *  `_consumeCategoryOf`, and the card renders one section per category in its
   *  own order. A second ordering pass in this function only decided the order
   *  of rows inside a section that no longer exists. */
  function _consumeItems(dateISO) {
    var items = [];
    var seen = {};
    var rows = _adjustedDerivedRows() || [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || !row.name) continue;
      var n = String(row.name);
      if (!seen[n]) {
        seen[n] = true;
        var qty = 1;
        var hk = String(row._hydKey || '');
        var totalMl = 0;
        if (hk === 'tabs' || hk === 'electrolytes' || /electrolyte|\btab\b/i.test(n)) {
          var mTabs = n.match(/\sx(\d+)\s*$/i);
          qty = mTabs ? Math.max(1, parseInt(mTabs[1], 10)) : 1;
        } else if (hk === 'water' || hk === 'petWater') {
          var ml = Math.round(Number(row.weight) || 0);
          if (hk === 'water') {
            var manualW = (_packAdjust && _packAdjust.water != null) ? Number(_packAdjust.water) : null;
            var hasManualW = (manualW != null && isFinite(manualW) && manualW > 0);
            if (!hasManualW) {
              var extraMl = 0;
              for (var rj2 = 0; rj2 < rows.length; rj2++) {
                var rk3 = String((rows[rj2] && rows[rj2]._hydKey) || '');
                if (rk3 !== 'cookWater' && rk3 !== 'petWater') continue;
                extraMl += Math.round(Number(rows[rj2].weight) || 0);
              }
              ml = ml + extraMl;
            }
          }
          totalMl = ml;
          if (ml > 0) qty = Math.max(1, Math.ceil(ml / 250));
        }
        items.push({
          name: n,
          icon: '',
          isMeal: false,
          hydKey: String(row._hydKey || ''),
          item: String(row.item || row.name || ''),
          weight: row.weight,
          qty: qty,
          totalMl: totalMl
        });
      }
    }
    var M = _meals();
    var tripKey = _tripKey();
    var chosen = M ? (M.getSelection(tripKey) || {}) : {};
    var ids = Object.keys(chosen).filter(function (id) { return Number(chosen[id]) > 0; });
    for (var j = 0; j < ids.length; j++) {
      var meal = _mealById(ids[j]);
      if (!meal) continue;
      var mn = String(_mealDisplayName(meal));
      // The id rides along: the row's action buttons resolve the meal (its method,
      // its recipe) from the store, and two meals may share a display name.
      // …AND HOW MANY OF IT (user request 2026-11-22: "some meals and water
      // could have multiple units"). The pick count the meal store already holds
      // is the row's unit count: two servings of one meal are two units of one
      // row, not two rows with the same name.
      var qty = Number(chosen[ids[j]]);
      if (!seen[mn]) { seen[mn] = true; items.push({ name: mn, icon: meal.icon || '', isMeal: true, id: String(ids[j]), qty: (isFinite(qty) && qty > 0) ? qty : 1 }); }
    }
    return items;
  }

  /** The emoji a category wears, and the one its rows fall back to. A meal
   *  brings its own icon; a pack row has only its name, so without this a
   *  water or ration row is a bare checkbox with nothing to recognise it by. */
  var _CONSUME_ICON = { meals: '🍱', water: '💧', food: '🥫', electrolytes: '⚡' };
  function _consumeIconHtml(key) {
    if (key === 'meals') return _hnpUiIcon('mealBox', '🍱');
    if (key === 'water') return _hnpUiIcon('water', '💧');
    if (key === 'food') return _hnpUiIcon('can', '🥫');
    if (key === 'electrolytes') return _hnpUiIcon('bolt', '⚡');
    return _esc(_CONSUME_ICON[key] || '•');
  }

  /** Which category a consumable belongs to — ONE classifier for the groups,
   *  the progress rules and the printed log. It used to be a keyword test
   *  copied into all three, so a picked meal whose name mentioned "food" was
   *  listed as a ration by one copy and as a meal by another. A planned meal is
   *  a meal whatever its name says; a pack row is classified by what it is
   *  called (electrolytes before water/food: "Electrolyte Tabs" is neither). */
  function _consumeCategoryOf(item) {
    if (item && item.isMeal) return 'meals';
    var lower = String((item && item.name) || '').toLowerCase();
    if (lower.indexOf('electrolyte') !== -1 || lower.indexOf('tab') !== -1) return 'electrolytes';
    if (lower.indexOf('water') !== -1) return 'water';
    if (lower.indexOf('food') !== -1) return 'food';
    return 'meals';
  }

  /** The trip's calendar window, for the day chip.
   *
   *  The card used to print a hardcoded "Day 1 of 1" on every trip, so a
   *  four-day walk never told the reader which day they were logging. The
   *  window comes from the draft's own dates: `durationDays` is the designer's
   *  field and wins when there is no `endDate`. Null when the draft has no
   *  start date — the card then names the date instead of inventing a day
   *  number. */
  function _consumeTripWindow() {
    var d = _draft() || {};
    var startISO = String(d.startDate || d.endDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startISO)) return null;
    var days = Math.round(Number(d.durationDays) || 0);
    var endISO = String(d.endDate || '').slice(0, 10);
    if (!(days > 0) && /^\d{4}-\d{2}-\d{2}$/.test(endISO)) {
      days = Math.round((Date.parse(endISO + 'T00:00:00') - Date.parse(startISO + 'T00:00:00')) / 86400000) + 1;
    }
    if (!(days > 0)) days = 1;
    return { startISO: startISO, days: days };
  }

  /** Which day of the trip `dateISO` is, or 0 when the date lies outside the
   *  trip's window (the reader has stepped past either end). */
  function _consumeDayNumber(dateISO, win) {
    if (!win) return 0;
    var n = Math.round((Date.parse(dateISO + 'T00:00:00') - Date.parse(win.startISO + 'T00:00:00')) / 86400000) + 1;
    return (n >= 1 && n <= win.days) ? n : 0;
  }

  function _consumeItemQty(item) {
    var q = Number(item && item.qty);
    return (q > 1) ? Math.round(q) : 1;
  }
  function _consumeItemDoneCount(state, item) {
    var name = String(item && item.name || '');
    var qty = _consumeItemQty(item);
    if (state[name] === true) return qty;
    if (qty <= 1) return state[name] === true ? 1 : 0;
    var n = 0;
    for (var i = 1; i <= qty; i++) if (state[name + '::__u' + i] === true) n++;
    return n;
  }
  function _consumeItemIsDone(state, item) {
    var qty = _consumeItemQty(item);
    return _consumeItemDoneCount(state, item) >= qty;
  }

  /** The day's items bucketed by category, in the card's own category order. */
  function _consumeGroupedItems(dateISO) {
    var items = _consumeItems(dateISO) || [];
    var out = {};
    for (var c = 0; c < _CONSUME_CATEGORIES.length; c++) out[_CONSUME_CATEGORIES[c].key] = [];
    for (var i = 0; i < items.length; i++) {
      var key = _consumeCategoryOf(items[i]);
      if (!out[key]) out[key] = [];
      out[key].push(items[i]);
    }
    return out;
  }

  /** One category's rows. Each row is a single toggle: a drawn check (not a
   *  ☐/☑ glyph, which renders at a different weight on every platform), the
   *  item's emoji, its name, and — only once it is logged — the state chip.
   *  The negative sentence stays out of the row: four "Not … today" lines say
   *  nothing a drawn empty box does not, and `aria-pressed` still carries the
   *  state for a screen reader. The button's label flips with the state, so the
   *  action it announces is the one the tap will take.
   *
   *  A MEAL also gets its own "recipe" button at the end of the row. The detail
   *  used to open from the meal's emoji — a span inside the toggle, so the only
   *  way in was to guess that the little 🥤 was a door, and a keyboard could not
   *  reach it at all (user report: "there is no way to click anywhere and show
   *  the item's detail"). Now the toggle is the tick and a real button beside it
   *  is the recipe, each with its own accessible name. */
  function _consumeRowsHtml(cat, items, state) {
    var lis = '';
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var name = item.name;
      var pressed = state[name] === true;
      var ico = item.icon || _CONSUME_ICON[cat.key] || '•';
      var doneLabel = _t(cat.stateTrueKey, 'Eaten today');
      var aria = pressed
        ? _t('panel.hydrationNutrition.consumeUnmarkAria', 'Mark {item} as not consumed today').replace('{item}', name)
        : _t('panel.hydrationNutrition.consumeAria', 'Mark {item} consumed today').replace('{item}', name);
      var detailLabel = _t('panel.hydrationNutrition.detailsAria', 'Show details for {name}').replace('{name}', name);
      var qty = (Number(item.qty) > 1) ? Math.round(Number(item.qty)) : 1;
      var displayName = String(name || '');
      var isTabs = (item.hydKey === 'tabs' || item.hydKey === 'electrolytes' || /electrolyte|\btab\b/i.test(String(name || '')));
      if (isTabs && !/\sx\d+$/i.test(displayName)) displayName = displayName + ' x1';
      if (item.isMeal && qty > 1) displayName = displayName + ' x' + qty;
      if (item.hydKey === 'water') {
        try {
          var manualW = (_packAdjust && _packAdjust.water != null) ? Number(_packAdjust.water) : null;
          var hasManualW = (manualW != null && isFinite(manualW) && manualW > 0);
          if (!hasManualW) {
            var rowsAll = _adjustedDerivedRows() || [];
            var baseLw = Number(item.weight) / 1000 || 0;
            var extraLw = 0;
            for (var rjw = 0; rjw < rowsAll.length; rjw++) {
              var rk2w = String((rowsAll[rjw] && rowsAll[rjw]._hydKey) || '');
              if (rk2w !== 'cookWater' && rk2w !== 'petWater') continue;
              extraLw += (Number(rowsAll[rjw].weight) / 1000) || 0;
            }
            var totalLw = Math.round((baseLw + extraLw) * 100) / 100;
            var baseLabelW = String(item.item || '').trim() || _rowBaseLabel({ name: name, item: item.item });
            if (baseLabelW && totalLw > 0) displayName = baseLabelW + ' ' + totalLw.toFixed(1) + 'L';
          }
        } catch (_) {}
      }
      var isSub = item.hydKey === 'petWater';
      var doneCount = 0;
      if (qty > 1) {
        if (state[name] === true) doneCount = qty;
        else { for (var ui = 1; ui <= qty; ui++) if (state[name + '::__u' + ui] === true) doneCount++; }
      } else {
        doneCount = state[name] === true ? 1 : 0;
      }
      var pressed = doneCount >= qty;
      var partial = qty > 1 && doneCount > 0 && doneCount < qty;
      // Every row is a door to what the row IS (user request: "we need a way to
      // see the item details and the cooking step by step directly. maybe add a
      // couple of buttons in that row"). A MEAL opens its recipe, gets a second
      // button that lands on the step-by-step view, and only when the meal HAS a
      // method; a PACK row (water, electrolytes, the animal's) has no recipe, so
      // its one button shows the row in the gear pack, where its amount lives.
      var rowActs = '';
      if (item.isMeal) {
        var mealObj = _mealById(String(item.id || '')) || null;
        var hasSteps = false;
        try {
          hasSteps = !!(mealObj && ((_mealIngredients(mealObj) || []).length
            || (_mealMethod(mealObj) || []).length));
        } catch (_) { hasSteps = false; }
        var stepsLabel = _t('panel.hydrationNutrition.consumeStepsAria', 'Show the step-by-step for {name}').replace('{name}', name);
        var notesLabel = _t('panel.hydrationNutrition.consumeNotesAria', 'Show the notes for {name}').replace('{name}', name);
        var mealNotes = '';
        try { mealNotes = _mealNotes(mealObj); } catch (_) { mealNotes = ''; }
        rowActs = '<button type="button" class="hnp-consume-detail" data-hnp-consume-meal="' + _esc(name) + '"' +
            ' aria-label="' + _esc(detailLabel) + '" title="' + _esc(detailLabel) + '">' +
            '<span aria-hidden="true">›</span></button>' +
          (hasSteps
            ? '<button type="button" class="hnp-consume-steps" data-hnp-consume-cook="' + _esc(name) + '"' +
                ' aria-label="' + _esc(stepsLabel) + '" title="' + _esc(stepsLabel) + '">' +
                '<span aria-hidden="true">👣</span></button>'
            : '') +
          (mealNotes
            ? '<button type="button" class="hnp-consume-steps" data-hnp-consume-notes="' + _esc(name) + '"' +
                ' aria-label="' + _esc(notesLabel) + '" title="' + _esc(notesLabel) + '">' +
                '<span aria-hidden="true">' + _hnpUiIcon('note','📝') + '</span></button>'
            : '');
      } else {
        rowActs = '';
      }
      var unitPips = '';
      var unitsLabel = doneCount + '/' + qty;
      if (qty > 1 && (item.hydKey === 'water' || item.hydKey === 'petWater') && Number(item.totalMl) > 0) {
        var stepMl = 250;
        var doneMl = Math.min(Number(item.totalMl), doneCount * stepMl);
        var fmtL = function (ml) { return (ml / 1000).toFixed(2).replace(/\.?0+$/, '') + 'L'; };
        unitsLabel = fmtL(doneMl) + ' / ' + fmtL(Number(item.totalMl));
      }
      if (qty > 1) {
        for (var u = 1; u <= qty; u++) {
          var uDone = (state[name] === true) || (state[name + '::__u' + u] === true);
          var uAria = uDone
            ? _t('panel.hydrationNutrition.consumeUnmarkUnitAria', 'Mark {item} unit {n} as not consumed').replace('{item}', name).replace('{n}', String(u))
            : _t('panel.hydrationNutrition.consumeMarkUnitAria', 'Mark {item} unit {n} as consumed').replace('{item}', name).replace('{n}', String(u));
          unitPips += '<button type="button" class="hnp-consume-pip' + (uDone ? ' is-on' : '') + '" data-hnp-consume="u:' + u + ':' + qty + ':' + _esc(name) + '" aria-pressed="' + (uDone ? 'true' : 'false') + '" aria-label="' + _esc(uAria) + '" title="' + _esc(uAria) + '">' +
            '<span class="hnp-consume-pip-check" aria-hidden="true"></span>' +
            '</button>';
        }
      }
      lis += '<li class="hnp-consumption-item' + (pressed ? ' is-done' : '') + (partial ? ' is-partial' : '') + (isSub ? ' hnp-consumption-item--sub' : '') + '" data-hnp-consume-item="' + _esc(name) + '"' + (isSub ? ' data-hnp-consume-sub="1"' : '') + '>' +
        (qty > 1
          ? '<div class="hnp-consumption-toggle hnp-consumption-toggle--multi">' +
              '<span class="hnp-consume-emoji" aria-hidden="true">' + _esc(ico) + '</span>' +
              '<span class="hnp-consume-label">' + _esc(displayName) + '</span>' +
              '<span class="hnp-consume-units" aria-label="' + _esc(unitsLabel) + '">' + _esc(unitsLabel) + '</span>' +
              '<span class="hnp-consume-pips">' + unitPips + '</span>' +
            '</div>'
          : '<button type="button" class="hnp-consumption-toggle" ' +
              'data-hnp-consume="item:' + _esc(name) + '" aria-pressed="' + (pressed ? 'true' : 'false') + '"' +
              ' aria-label="' + _esc(aria) + '">' +
              '<span class="hnp-consume-check" aria-hidden="true"></span>' +
              '<span class="hnp-consume-emoji" aria-hidden="true">' + _esc(ico) + '</span>' +
              '<span class="hnp-consume-label">' + _esc(displayName) + '</span>' +
            '</button>') +
        (pressed ? '<span class="hnp-consume-state">' + _esc(doneLabel) + '</span>' : '') +
        rowActs +
        '</li>';
    }
    return lis;
  }

  /** One category: emoji + name + count in the header, the group's own progress
   *  rule, then its rows. The bars used to be a second block BELOW every group,
   *  which listed the same four categories twice and put the number a reader
   *  wants (this group, 1 of 2) a screenful from the rows it describes.
   *
   *  The ✓ in the header is a per-group "the whole group is done" shortcut — the
   *  one tap a hiker still makes at the end of a day ("all the water", "all the
   *  rations"); once the group is complete it turns into ↺ and undoes it. */
  function _consumeGroupHtml(cat, items, state) {
    if (!items.length) return '';
    var done = 0;
    for (var i = 0; i < items.length; i++) if (_consumeItemIsDone(state, items[i])) done++;
    var total = items.length;
    var pct = Math.round((done / total) * 100);
    var allDone = done === total;
    var label = _t(cat.labelKey, cat.key.charAt(0).toUpperCase() + cat.key.slice(1));
    var allAria = allDone
      ? _t('panel.hydrationNutrition.consumeGroupNone', 'Mark every {category} item as not consumed today').replace('{category}', label)
      : _t('panel.hydrationNutrition.consumeGroupAll', 'Mark every {category} item as consumed today').replace('{category}', label);
    return '<section class="hnp-consumption-group is-' + cat.key + '" data-hnp-consume-group="' + cat.key + '">' +
      // A COMPLETE group is titled in the tint the Shopping list's "I have it"
      // column wears (user request): the same green wash, rule and count pill
      // says "this category is done" on both lists, and the ↺ beside it is the
      // way back. Never colour alone — the n/m count and the ↺ word-stem carry
      // the state too.
      '<div class="hnp-consume-group-head' + (allDone ? ' is-done' : '') + '">' +
        '<span class="hnp-consume-group-ico" aria-hidden="true">' + _consumeIconHtml(cat.key) + '</span>' +
        '<span class="hnp-consumption-category">' + _esc(label) + '</span>' +
        '<span class="hnp-consume-group-count"><b>' + done + '</b>/' + total + '</span>' +
        '<button type="button" class="hnp-consume-all' + (allDone ? ' is-all' : '') + '"' +
        ' data-hnp-consume-all="' + cat.key + '" aria-label="' + _esc(allAria) + '" title="' + _esc(allAria) + '">' +
        '<span aria-hidden="true">' + (allDone ? '↺' : '✓') + '</span></button>' +
      '</div>' +
      '<div class="hnp-consume-track">' +
        '<span class="hnp-consume-track-fill" style="width:' + pct + '%"></span>' +
      '</div>' +
      '<ul class="hnp-consumption-list' + (_viewMode === 'grid' ? ' hnp-consumption-list--grid' : '') + '">' +
        _consumeRowsHtml(cat, items, state) + '</ul>' +
      '</section>';
  }

  /** Litres the user has logged TODAY, read from the ONE intake event log
   *  (`JournalService.readIntake` — the entries Nearby Trails mirrors and the
   *  Active Trip timeline renders). 0 when the seam is absent or empty: the
   *  panel never invents a drink. */
  function _loggedWaterLitersToday() {
    try {
      if (typeof window === 'undefined' || !window.JournalService
          || typeof window.JournalService.readIntake !== 'function') return 0;
      var entries = window.JournalService.readIntake() || [];
      var ml = 0;
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i] || {};
        if (e.kind !== 'water') continue;
        var n = Number(e.amountMl);
        if (isFinite(n) && n > 0) ml += n;
      }
      return ml / 1000;
    } catch (_) { return 0; }
  }

  /** The litres a pack row states in its own name ("Water Carry 0.4L" -> 0.4,
   *  "500ml" -> 0.5). 0 when the name carries no volume. */
  function _itemWaterLiters(name) {
    var m = /(\d+(?:[.,]\d+)?)\s*(ml|l)\b/i.exec(String(name || ''));
    if (!m) return 0;
    var n = Number(String(m[1]).replace(',', '.'));
    if (!isFinite(n) || n <= 0) return 0;
    return /^ml$/i.test(m[2]) ? n / 1000 : n;
  }

  /** The day's logged FOOD in grams, read from the same intake log. A food
   *  entry states `grams`; one written before that field existed states its
   *  amount in its label ("100 g"), which is parsed rather than guessed. */
  function _loggedFoodGramsToday() {
    try {
      // The intake log owns its total (JournalService.readIntakeFoodGrams), so
      // the on-trail cards and this panel cannot state two gram figures.
      if (typeof window !== 'undefined' && window.JournalService
          && typeof window.JournalService.readIntakeFoodGrams === 'function') {
        return Number(window.JournalService.readIntakeFoodGrams()) || 0;
      }
      if (typeof window === 'undefined' || !window.JournalService
          || typeof window.JournalService.readIntake !== 'function') return 0;
      var entries = window.JournalService.readIntake() || [];
      var grams = 0;
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i] || {};
        if (e.kind !== 'food') continue;
        var n = Number(e.grams);
        if (!(isFinite(n) && n > 0)) {
          var m = /(\d+(?:[.,]\d+)?)\s*g\b/i.exec(String(e.label || ''));
          n = m ? Number(String(m[1]).replace(',', '.')) : 0;
        }
        if (isFinite(n) && n > 0) grams += n;
      }
      return grams;
    } catch (_) { return 0; }
  }

  /** What one picked meal weighs for the servings the trip holds. 0 when the
   *  meal or its grams are unknown: an unknown amount is never counted. */
  function _mealRowGrams(item) {
    if (!item || !item.isMeal) return 0;
    var meal = _mealById(String(item.id || ''));
    var g = meal ? Number(meal.grams) : 0;
    if (!(isFinite(g) && g > 0)) return 0;
    try {
      var M = _meals();
      var chosen = M ? (M.getSelection(_tripKey()) || {}) : {};
      var servings = Number(chosen[String(item.id)]) || 1;
      return g * Math.max(1, servings);
    } catch (_) { return g; }
  }

  /** Mark rows consumed while the logged amount covers their stated size,
   *  smallest first: 0.6 L covers a 0.4 L carry, not a 2.8 L one; 100 g covers
   *  a 60 g bar, not a 120 g meal. A row that does not state its size is never
   *  guessed at, and an existing flag (true or false) is never overwritten. */
  function _coverRows(rows, budget, weigh, out) {
    var ranked = [];
    for (var i = 0; i < (rows || []).length; i++) {
      var w = weigh(rows[i]);
      if (w > 0) ranked.push({ name: rows[i].name, w: w });
    }
    ranked.sort(function (a, b) { return a.w - b.w; });
    var covered = 0;
    for (var r = 0; r < ranked.length; r++) {
      covered += ranked[r].w;
      if (covered > budget + 0.000001) break;
      if (out[ranked[r].name] === undefined) out[ranked[r].name] = true;
    }
  }

  /** Merge the day's logged intake into its rows (user request 2026-11-18:
   *  "the whole widget should work with the hydration and meals plugin"):
   *  water covers the water carries, logged food covers the picked meals — the
   *  plan's food IS its meals. Stored flags win, so a row the user un-logged
   *  stays un-logged, and only today is derived: a past day has no log to read. */
  function _withAutoLoggedConsumption(state, grouped, dateISO) {
    var base = state || {};
    if (dateISO !== _consumeToday()) return base;
    var water = _loggedWaterLitersToday();
    var food = _loggedFoodGramsToday();
    if (!(water > 0) && !(food > 0)) return base;
    var out = {};
    for (var k in base) { if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k]; }
    if (water > 0) {
      _coverRows((grouped && grouped.water) || [], water, function (it) { return _itemWaterLiters(it && it.name); }, out);
    }
    if (food > 0) _coverRows((grouped && grouped.meals) || [], food, _mealRowGrams, out);
    return out;
  }

  /** The "Today's consumption" card: which day, how the day is going, then one
   *  section per category with its own count and progress rule, then the
   *  export. The order is the reading order the card is used in — pick the day,
   *  see how far along it is, work down the categories — and it keeps the
   *  export at the end, where a done-with-the-day action belongs.
   *
   *  Hidden when there is no trip: the log is per-trip, keyed by date. */
  function _consumptionCardHtml() {
    var hasTrip = _hasTrip();
    if (!hasTrip) return '';
    var dateISO = _consumeDateIso();
    var store = _consumeStore();
    var state = store ? store.getConsumption(dateISO) : {};
    var grouped = _consumeGroupedItems(dateISO);
    // Logging water or food IS consuming it (user request 2026-11-18): the
    // day's rows fill from the ONE intake event log (JournalService.readIntake
    // — the entries Nearby Trails quick-add mirrors and the timeline renders),
    // smallest carry/meal first. An explicit row toggle always wins.
    try { state = _withAutoLoggedConsumption(state, grouped, dateISO); } catch (_) {}
    var done = 0;
    var total = 0;
    var groupsHtml = '';
    for (var c = 0; c < _CONSUME_CATEGORIES.length; c++) {
      var cat = _CONSUME_CATEGORIES[c];
      var items = grouped[cat.key] || [];
      total += items.length;
      for (var i = 0; i < items.length; i++) if (_consumeItemIsDone(state, items[i])) done++;
      groupsHtml += _consumeGroupHtml(cat, items, state);
    }
    // The ⋯ menu's grouping: "Trip days" replaces the categories with one row
    // per logged day, so the trip is readable as a whole from this tab.
    if (_logGroupBy === 'day') groupsHtml = _logDaysHtml(dateISO);
    var pct = total > 0 ? Math.round((done / total) * 100) : 0;
    var remaining = Math.max(0, total - done);
    // The counts are the DAY's items, not the store's keys: a key left behind by
    // an older plan must not inflate the total the reader is judged against.
    var totalsLabel = _t('panel.hydrationNutrition.consumeTotals', '{x} of {y} items consumed today')
      .replace('{x}', String(done)).replace('{y}', String(total));
    var heroNote = total === 0
      ? _t('panel.hydrationNutrition.consumeEmptyNote', 'Nothing to log yet — pick meals or add gear and the day fills in.')
      : (remaining === 0
          ? _t('panel.hydrationNutrition.consumeAllDone', 'Everything for this day is logged.')
          : _t('panel.hydrationNutrition.consumeRemaining', '{n} still to log').replace('{n}', String(remaining)));
    var win = _consumeTripWindow();
    var dayNo = _consumeDayNumber(dateISO, win);
    var dayLabel = dayNo
      ? _t('panel.hydrationNutrition.consumeDateLabel', 'Day {n} of {m}')
          .replace('{n}', String(dayNo)).replace('{m}', String(win.days))
      : (dateISO === _consumeToday()
          ? _t('panel.hydrationNutrition.consumeTodayChip', 'Today')
          : _consumeDateLabel(dateISO));
    var prevLabel = _t('panel.hydrationNutrition.consumePrevDay', 'Previous day');
    var nextLabel = _t('panel.hydrationNutrition.consumeNextDay', 'Next day');
    // The day's OWN shortcut, beside the export: mark every remaining item in
    // one press, or clear the day once it is complete (the same two-state
    // behaviour the per-group ✓ has, with the same ↺ glyph). It is the one
    // control that spans the categories, so the reader who finished a day does
    // not have to press four group boxes.
    var allDoneDay = total > 0 && done === total;
    var allLabel = allDoneDay
      ? _t('panel.hydrationNutrition.consumeClearAll', 'Clear all')
      : _t('panel.hydrationNutrition.consumeMarkAll', 'Mark all');
    var allAria = allDoneDay
      ? _t('panel.hydrationNutrition.consumeMarkAllClearAria', 'Clear every item logged today')
      : _t('panel.hydrationNutrition.consumeMarkAllAria', 'Mark all {n} items for this day as consumed')
          .replace('{n}', String(total));
    var markAllBtn = total > 0
      ? '<button type="button" class="hnp-btn hnp-btn--quiet hnp-consume-markall' + (allDoneDay ? ' is-all' : '') + '"' +
          ' data-hnp-consume-all-day="1" aria-label="' + _esc(allAria) + '" title="' + _esc(allAria) + '">' +
          '<span class="hnp-menu-ico" aria-hidden="true">' + _hnpUiIcon(allDoneDay ? 'undo' : 'check', allDoneDay ? '↺' : '✓') + '</span>' +
          _esc(allLabel) + '</button>'
      : '';
    var showDayBar = !(win && win.days <= 1);
    return _cardHtml('consumption', _t('panel.hydrationNutrition.consumeCardTitle', 'Today\'s consumption'),
      '<span class="hnp-card-meta" data-bind="hnp-consumption-date">' + _esc(_consumeDateLabel(dateISO)) + '</span>',
      (showDayBar
        ? '<div class="hnp-consume-daybar">' +
            '<button type="button" class="hnp-consume-arrow" data-hnp-consume-date="prev"' +
            ' aria-label="' + _esc(prevLabel) + '" title="' + _esc(prevLabel) + '">' +
            '<span aria-hidden="true">‹</span></button>' +
            '<span class="hnp-consume-daychip" data-bind="hnp-consumption-date-label">' + _esc(dayLabel) + '</span>' +
            '<button type="button" class="hnp-consume-arrow" data-hnp-consume-date="next"' +
            ' aria-label="' + _esc(nextLabel) + '" title="' + _esc(nextLabel) + '">' +
            '<span aria-hidden="true">›</span></button>' +
          '</div>'
        : '') +
      groupsHtml);
  }

  /**
   * The WHOLE TRIP on one printed sheet — the journey's Print stage.
   *
   * A shop list answers "what do I still need" and the consumption export
   * answers "what did I log"; neither carries the thing a walker at the trailhead
   * actually needs together: the meals (packed or not), each one's recipe with
   * its ingredients marked owned or to-buy, the water/tabs the pack carries, the
   * shopping split, and every logged day. That is this sheet (user request:
   * "it should export the meals for the trip, including if the user has packed
   * or not those elements, if … ´i own them´. or if the user nees to buy them.
   * also print out the consumtion logs for the whole trip. include the
   * igredients, recipes. notes, emojis … make it very visual and nice").
   *
   * One implementation, published as `window.hnpPrintTripReport`, so the Trip
   * Summary can print the same sheet without a second renderer.
   */
  /**
   * The trip's food & water sheet as PLAIN DATA.
   *
   * The DOCUMENT is `js/print-export.mjs`'s (`buildTripMealsPageHtml` /
   * `openTripMealsReport`): this panel owns the stores and the engine, so it
   * gathers; the print module owns the page, so it renders. That split is what
   * lets the composed trip PDF carry the SAME sheet the panel prints instead of
   * a thinner second version (user request: "move the hydration panel's
   * trip-report renderer into PrintExport and use it for the pack PDF's
   * nutrition page").
   *
   * Nothing here formats HTML: names, servings, packed state, ingredients with
   * their owned/to-buy answer, the shopping split and every logged day come out
   * as objects the renderer can escape in one place.
   */
  function _tripReportPayload(tripKey) {
    var M = _meals();
    var key = tripKey || _tripKey();
    var chosen = M ? (M.getSelection(key) || {}) : {};
    var pantry = M ? (M.getPantry(key) || {}) : {};
    var bridge = _packBridge();
    var packedOf = function (label) {
      if (!bridge || typeof bridge.hasRow !== 'function') return false;
      try { return bridge.hasRow(label) === true; } catch (_) { return false; }
    };
    var ownedLine = function (line) {
      var k = null;
      try {
        k = (M && typeof M.normalizeItemKey === 'function')
          ? M.normalizeItemKey(line) : String(line || '').toLowerCase();
      } catch (_) { k = String(line || '').toLowerCase(); }
      return !!(pantry && k && pantry[k]);
    };

    // The trip's OWN record travels with the report: an export of a trip states
    // what that trip said (gear, route, timeline), not what this browser's stores
    // happen to hold now. Absent sections simply do not appear.
    var gateForReport = null;
    try {
      var TG = (typeof window !== 'undefined') ? window.TripGate : null;
      if (TG && typeof TG.gateSnapshot === 'function') {
        var snap = TG.gateSnapshot(_draft());
        if (snap && Object.keys(snap).length) gateForReport = snap;
        // A TRIP THAT STATES A PLAN IS EXPORTED FROM THAT PLAN: the store can be
        // empty (another device, a fresh bucket) while the trip's record already
        // knows its meals.
        if (snap && snap.plan && snap.plan.meals && snap.plan.meals.length) {
          var recordPicks = {};
          for (var gi = 0; gi < snap.plan.meals.length; gi++) {
            var gm = snap.plan.meals[gi];
            if (gm && gm.id) recordPicks[gm.id] = gm.servings;
          }
          if (!Object.keys(chosen).length && Object.keys(recordPicks).length) chosen = recordPicks;
        }
      }
    } catch (_) { gateForReport = null; }

    var meals = [];
    var picks = Object.keys(chosen).filter(function (id) { return Number(chosen[id]) > 0; });
    for (var i = 0; i < picks.length; i++) {
      var meal = _mealById(picks[i]);
      if (!meal) continue;
      var ings = [];
      var method = [];
      var notes = '';
      try { ings = _mealIngredients(meal) || []; } catch (_) { ings = []; }
      try { method = _mealMethod(meal) || []; } catch (_) { method = []; }
      try { notes = _mealNotes(meal) || ''; } catch (_) { notes = ''; }
      var steps = [];
      for (var s = 0; s < method.length; s++) {
        var stepTxt = method[s];
        if (stepTxt && typeof stepTxt === 'object') stepTxt = stepTxt.text || stepTxt.label || stepTxt.step || '';
        if (String(stepTxt || '').trim()) steps.push(String(stepTxt));
      }
      var ingredients = [];
      for (var g = 0; g < ings.length; g++) {
        ingredients.push({ label: String(ings[g] || ''), owned: ownedLine(ings[g]) });
      }
      meals.push({
        name: _mealDisplayName(meal),
        icon: meal.icon || '\uD83C\uDF7D\uFE0F',
        servings: Number(chosen[picks[i]]) || 0,
        packed: packedOf(_mealName(meal)),
        ingredients: ingredients,
        steps: steps,
        notes: notes,
      });
    }

    var carried = [];
    var carriedRows = _bulkSubjectRows() || [];
    for (var c = 0; c < carriedRows.length; c++) {
      var row = carriedRows[c];
      if (!row || !row.name) continue;
      carried.push({
        name: String(row.name),
        icon: row._hydKey === 'electrolytes' ? '\uD83E\uDDC2'
          : row._hydKey === 'water' ? '\uD83D\uDCA7'
          : row._hydKey === 'petWater' ? '\uD83D\uDC15'
          : row._hydKey === 'petFood' ? '\uD83E\uDDB4' : '\uD83C\uDF92',
        packed: packedOf(row.name),
      });
    }

    var shopItems = [];
    try { shopItems = _shopItems(chosen) || []; } catch (_) { shopItems = []; }
    var buyByAisle = {};
    var owned = [];
    for (var si = 0; si < shopItems.length; si++) {
      var item = shopItems[si] || {};
      var line = { label: String(item.label || ''), meal: String(item.meal || '') };
      if (ownedLine(item.label)) owned.push({ label: line.label });
      else {
        var aisleKey = _aisleOf(item.label);
        if (!buyByAisle[aisleKey]) buyByAisle[aisleKey] = { aisle: _aisleName(aisleKey), items: [] };
        buyByAisle[aisleKey].items.push(line);
      }
    }
    var toBuy = [];
    var walk = _aisleOrder();
    for (var a = 0; a < walk.length; a++) {
      if (buyByAisle[walk[a]]) toBuy.push(buyByAisle[walk[a]]);
    }

    var store = _consumeStore();
    var allState = {};
    try { allState = (store && typeof store.getConsumptionState === 'function') ? (store.getConsumptionState() || {}) : {}; } catch (_) { allState = {}; }
    var dates = Object.keys(allState).sort();
    var days = [];
    var totalConsumed = 0;
    var totalItems = 0;
    for (var d = 0; d < dates.length; d++) {
      var dateISO = dates[d];
      var day = allState[dateISO] || {};
      var dayItems = _consumeItems(dateISO) || [];
      if (!dayItems.length) continue;
      var done = 0;
      for (var n = 0; n < dayItems.length; n++) if (day[dayItems[n].name] === true) done++;
      totalConsumed += done;
      totalItems += dayItems.length;
      var grouped = _consumeGroupedItems(dateISO);
      var groups = [];
      for (var cc = 0; cc < _CONSUME_CATEGORIES.length; cc++) {
        var cat = _CONSUME_CATEGORIES[cc];
        var catItems = grouped[cat.key] || [];
        if (!catItems.length) continue;
        var rows = [];
        for (var ri = 0; ri < catItems.length; ri++) {
          var it = catItems[ri];
          rows.push({
            name: String(it.name || ''),
            icon: it.icon || _CONSUME_ICON[cat.key] || '\u2022',
            eaten: day[it.name] === true,
          });
        }
        groups.push({ label: _t(cat.labelKey, cat.key), icon: _CONSUME_ICON[cat.key] || '\u2022', items: rows });
      }
      days.push({
        label: _consumeDateLabel(dateISO),
        dayNo: _consumeDayNumber(dateISO, _consumeTripWindow()) || null,
        done: done,
        total: dayItems.length,
        groups: groups,
      });
    }

    var dd = _draft() || {};
    var tripLabel = String(dd.destination || dd.tripName || dd.name || '').trim();
    var date = '';
    try { date = new Date().toLocaleDateString(_locale()); } catch (_) { date = ''; }
    return {
      title: _t('panel.hydrationNutrition.tripReportTitle', 'Trip food & water sheet'),
      meta: [tripLabel, date].filter(Boolean).join(' \u00b7 '),
      meals: meals,
      carried: carried,
      shop: { toBuy: toBuy, owned: owned },
      days: days,
      totals: { consumed: totalConsumed, total: totalItems, days: days.length },
      // The trip's own record — gear, route and timeline as the trip states them
      // — so a printed/exported sheet can show the trip, not just its food.
      gate: gateForReport || {},
    };
  }

  function _printTripReport(tripKey) {
    var toast = function (msg, kind) {
      if (typeof window.globalShowToast === 'function') window.globalShowToast(msg, kind || 'info');
    };
    // ONE renderer: the sheet lives in js/print-export.mjs, so this print and the
    // composed trip PDF cannot produce two different documents. The panel hands
    // over its payload; the print module owns the page.
    try {
      if (typeof window !== 'undefined' && window.PrintExport
        && typeof window.PrintExport.openTripMealsReport === 'function'
        && window.PrintExport.openTripMealsReport(_tripReportPayload(tripKey))) return;
    } catch (_) { /* fall through to the inline sheet below */ }
    var M = _meals();
    var key = tripKey || _tripKey();
    var chosen = M ? (M.getSelection(key) || {}) : {};
    var pantry = M ? (M.getPantry(key) || {}) : {};
    var bridge = _packBridge();
    var packedOf = function (label) {
      if (!bridge || typeof bridge.hasRow !== 'function') return false;
      try { return bridge.hasRow(label) === true; } catch (_) { return false; }
    };
    var ownedLine = function (line) {
      var k = null;
      try {
        k = (M && typeof M.normalizeItemKey === 'function')
          ? M.normalizeItemKey(line) : String(line || '').toLowerCase();
      } catch (_) { k = String(line || '').toLowerCase(); }
      return !!(pantry && k && pantry[k]);
    };
    var mark = function (yes) { return '<span class="box" aria-hidden="true">' + (yes ? '☑' : '☐') + '</span>'; };
    var ico = function (glyph) { return '<span class="ico" aria-hidden="true">' + _esc(glyph || '•') + '</span>'; };
    var stateWord = function (yes) {
      return '<span class="state">' + _esc(yes
        ? _t('panel.hydrationNutrition.printPacked', 'packed')
        : _t('panel.hydrationNutrition.printNotPacked', 'not packed')) + '</span>';
    };

    // ── The meals, each with its recipe ────────────────────────────────
    var picks = Object.keys(chosen).filter(function (id) { return Number(chosen[id]) > 0; });
    var mealsHtml = '';
    for (var i = 0; i < picks.length; i++) {
      var meal = _mealById(picks[i]);
      if (!meal) continue;
      var servings = Number(chosen[picks[i]]) || 0;
      var isPacked = packedOf(_mealName(meal));
      var ings = [];
      var method = [];
      try { ings = _mealIngredients(meal) || []; } catch (_) { ings = []; }
      try { method = _mealMethod(meal) || []; } catch (_) { method = []; }
      var notes = '';
      try { notes = _mealNotes(meal); } catch (_) { notes = ''; }
      var ingHtml = '';
      for (var g = 0; g < ings.length; g++) {
        var have = ownedLine(ings[g]);
        ingHtml += '<li>' + mark(have) + ico(have ? '🏠' : '🛒') + _esc(String(ings[g])) +
          '<span class="state">' + _esc(have
            ? _t('panel.hydrationNutrition.reportOwned', 'Already owned')
            : _t('panel.hydrationNutrition.reportToBuy', 'To buy')) + '</span></li>';
      }
      var stepHtml = '';
      for (var s = 0; s < method.length; s++) {
        var stepTxt = method[s];
        if (stepTxt && typeof stepTxt === 'object') stepTxt = stepTxt.text || stepTxt.label || stepTxt.step || '';
        stepHtml += '<li>' + _esc(String(stepTxt || '')) + '</li>';
      }
      mealsHtml += '<section class="card">' +
        '<h3>' + ico(meal.icon || '🍽️') + _esc(_mealDisplayName(meal)) +
          '<span class="pill">' + _esc(String(servings)) + ' × ' +
            _esc(_t('panel.hydrationNutrition.servings', 'servings')) + '</span>' +
          '<span class="pill">' + (isPacked ? '☑ ' : '☐ ') + _esc(isPacked
            ? _t('panel.hydrationNutrition.printPacked', 'packed')
            : _t('panel.hydrationNutrition.printNotPacked', 'not packed')) + '</span>' +
        '</h3>' +
        (ingHtml ? '<h4>' + _esc(_t('panel.hydrationNutrition.recipeIngredients', 'Ingredients')) + '</h4><ul>' + ingHtml + '</ul>' : '') +
        (stepHtml ? '<h4>' + _esc(_t('panel.hydrationNutrition.recipeSteps', 'Method')) + '</h4><ol class="steps">' + stepHtml + '</ol>' : '') +
        (notes ? '<p class="notes"><strong>' + _esc(_t('panel.hydrationNutrition.recipeNotes', 'Notes')) + '</strong> ' + _esc(notes) + '</p>' : '') +
        '</section>';
    }

    // ── What the pack carries (the SAME subject the card draws) ─────────
    var carriedRows = _bulkSubjectRows() || [];
    var carriedHtml = '';
    for (var c = 0; c < carriedRows.length; c++) {
      var row = carriedRows[c];
      if (!row || !row.name) continue;
      var rowPacked = packedOf(row.name);
      carriedHtml += '<li>' + mark(rowPacked) + ico(row._hydKey === 'electrolytes' ? '🧂'
        : row._hydKey === 'water' ? '💧'
        : row._hydKey === 'petWater' ? '🐕'
        : row._hydKey === 'petFood' ? '🦴' : '🎒') + _esc(row.name) +
        stateWord(rowPacked) + '</li>';
    }

    // ── The shopping list, split the way the shelf splits it ─────────────
    var shopItems = [];
    try { shopItems = _shopItems(chosen) || []; } catch (_) { shopItems = []; }
    var buyGroups = {};
    var ownedHtml = '';
    for (var si = 0; si < shopItems.length; si++) {
      var item = shopItems[si];
      var aisle = _aisleOf(item.label);
      var line = '<li>' + ico(_aisleIcon(aisle)) + _esc(item.label) +
        (item.meal ? '<span class="state">' + _esc(item.meal) + '</span>' : '') + '</li>';
      if (ownedLine(item.label)) ownedHtml += line;
      else buyGroups[aisle] = (buyGroups[aisle] || '') + line;
    }
    var buyHtml = '';
    var walk = _aisleOrder();
    for (var a = 0; a < walk.length; a++) {
      if (!buyGroups[walk[a]]) continue;
      buyHtml += '<h4>' + _esc(_aisleName(walk[a])) + '</h4><ul>' + buyGroups[walk[a]] + '</ul>';
    }

    // ── Every logged day, with its categories and glyphs ────────────────
    var store = _consumeStore();
    var allState = {};
    try { allState = (store && typeof store.getConsumptionState === 'function') ? (store.getConsumptionState() || {}) : {}; } catch (_) { allState = {}; }
    var dates = Object.keys(allState).sort();
    var logHtml = '';
    for (var d = 0; d < dates.length; d++) {
      var dateISO = dates[d];
      var day = allState[dateISO] || {};
      var dayItems = _consumeItems(dateISO) || [];
      if (!dayItems.length) continue;
      var done = 0;
      for (var n = 0; n < dayItems.length; n++) if (day[dayItems[n].name] === true) done++;
      var grouped = _consumeGroupedItems(dateISO);
      var dayNo = _consumeDayNumber(dateISO, _consumeTripWindow());
      var catHtml = '';
      for (var cc = 0; cc < _CONSUME_CATEGORIES.length; cc++) {
        var cat = _CONSUME_CATEGORIES[cc];
        var catItems = grouped[cat.key] || [];
        if (!catItems.length) continue;
        var catRows = '';
        for (var ri = 0; ri < catItems.length; ri++) {
          var it = catItems[ri];
          catRows += '<li>' + mark(day[it.name] === true) +
            ico(it.icon || _CONSUME_ICON[cat.key]) + _esc(it.name) + '</li>';
        }
        catHtml += '<h4>' + _esc(_CONSUME_ICON[cat.key] || '•') + ' ' +
          _esc(_t(cat.labelKey, cat.key)) + '</h4><ul>' + catRows + '</ul>';
      }
      logHtml += '<section class="card">' +
        '<h3>📅 ' + (dayNo
            ? _esc(_t('panel.hydrationNutrition.dayN', 'Day {n}').replace('{n}', String(dayNo))) + ' · '
            : '') + _esc(_consumeDateLabel(dateISO)) +
          '<span class="pill">' + _esc(_t('panel.hydrationNutrition.logDayRow', '{x} of {y} logged')
            .replace('{x}', String(done)).replace('{y}', String(dayItems.length))) + '</span>' +
        '</h3>' + catHtml + '</section>';
    }
    if (!logHtml) {
      logHtml = '<p class="meta">' + _esc(_t('panel.hydrationNutrition.reportNoLog', 'No day logged yet.')) + '</p>';
    }

    var dd = _draft() || {};
    var tripLabel = String(dd.destination || dd.tripName || dd.name || '').trim();
    var date = '';
    try { date = new Date().toLocaleDateString(_locale()); } catch (_) { date = ''; }
    var meta = [tripLabel, date].filter(Boolean).join(' · ');
    var title = _t('panel.hydrationNutrition.tripReportTitle', 'Trip food & water sheet');
    var section = function (glyph, label, inner) {
      return '<h2>' + _esc(glyph + ' ' + label) + '</h2>' + inner;
    };
    var css = 'body{font:13px/1.45 Inter,system-ui,sans-serif;color:#111;margin:24px auto;max-width:680px}' +
      'h1{font-size:21px;margin:0 0 4px}h2{font-size:12px;letter-spacing:.08em;text-transform:uppercase;' +
      'color:#555;margin:22px 0 8px;border-bottom:1px solid #ddd;padding-bottom:4px}' +
      'h3{font-size:14px;margin:0 0 6px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}' +
      'h4{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#666;margin:10px 0 4px}' +
      '.meta{color:#555;margin:2px 0}ul{list-style:none;margin:0;padding:0}' +
      'li{display:flex;gap:7px;align-items:baseline;padding:5px 0;border-bottom:1px solid #eee;break-inside:avoid}' +
      '.box{font-size:14px}.ico{margin-right:1px}.item{flex:1}.state{color:#777;font-size:11px}' +
      '.pill{margin-left:auto;font:700 10px/1 Inter,system-ui,sans-serif;color:#444;background:#f1f1f1;' +
      'border-radius:999px;padding:3px 7px;white-space:nowrap}' +
      '.card{break-inside:avoid;margin:10px 0;padding:11px 13px;border:1px solid #e5e5e5;border-radius:10px;background:#fcfcfc}' +
      '.steps{margin:0;padding-left:18px}.notes{color:#444;background:#f4f4f4;padding:6px 8px;border-radius:6px;white-space:pre-line}' +
      '@media print{body{margin:0}.card{background:#fff}}';
    var html = '<!doctype html><html lang="' + _esc(_locale() || 'en') + '"><head><meta charset="utf-8" />' +
      '<title>' + _esc(title) + '</title><style>' + css + '</style></head><body>' +
      '<h1>' + _esc(title) + '</h1>' +
      (meta ? '<p class="meta">' + _esc(meta) + '</p>' : '') +
      section('🍽️', _t('panel.hydrationNutrition.reportMeals', 'Meals'), mealsHtml || '<p class="meta">' + _esc(_t('panel.hydrationNutrition.chosenEmpty', 'No meals picked yet.')) + '</p>') +
      section('🎒', _t('panel.hydrationNutrition.reportCarried', 'Hydration & essentials'), carriedHtml ? '<ul>' + carriedHtml + '</ul>' : '') +
      section('🛒', _t('panel.hydrationNutrition.reportShop', 'Shopping list'),
        (buyHtml ? '<h4>' + _esc(_t('panel.hydrationNutrition.reportToBuy', 'To buy')) + '</h4>' + buyHtml : '') +
        (ownedHtml ? '<h4>' + _esc(_t('panel.hydrationNutrition.reportOwned', 'Already owned')) + '</h4><ul>' + ownedHtml + '</ul>' : '')) +
      section('✅', _t('panel.hydrationNutrition.reportLog', 'Consumption log'), logHtml) +
      '<p class="meta">' + _esc(_t('panel.hydrationNutrition.reportFooter', 'Planning estimate, not a medical prescription. Drink to thirst and adjust for conditions.')) + '</p>' +
      '</body></html>';
    var w = null;
    try { w = (typeof window.open === 'function') ? window.open('', '_blank', 'width=820,height=1100') : null; } catch (_) { w = null; }
    if (!w || !w.document || typeof w.document.write !== 'function') {
      toast(_t('panel.hydrationNutrition.printBlocked', 'Allow pop-ups to open the printable list.'), 'warning');
      return;
    }
    try {
      w.document.open();
      w.document.write(html);
      w.document.close();
      if (typeof w.focus === 'function') w.focus();
      w.print();
    } catch (_) {
      try { if (w.close) w.close(); } catch (__) { /* already gone */ }
      toast(_t('panel.hydrationNutrition.printBlocked', 'Allow pop-ups to open the printable list.'), 'warning');
    }
  }

  /** Print a per-day consumption report (consumed vs not consumed, grouped by
   *  category, with trip totals). Reuses the print-window path of
   *  `_printShopList`: a new window with inline CSS, then `window.print()`. */
  function _printConsumptionPdf(tripKey) {
    var toast = function (msg, kind) {
      if (typeof window.globalShowToast === 'function') window.globalShowToast(msg, kind || 'info');
    };
    var store = _consumeStore();
    var allState = store ? store.getConsumptionState() : {};
    var dates = Object.keys(allState).sort();
    var totalItems = 0, totalConsumed = 0;
    var daysHtml = '';
    for (var d = 0; d < dates.length; d++) {
      var dateISO = dates[d];
      var day = allState[dateISO];
      if (!day || typeof day !== 'object') continue;
      // Show ALL consumable items for this day (not just toggled ones), so
      // nothing is missing from the export.
      var allItems = _consumeItems(dateISO);
      if (!allItems.length) continue;
      var consumed = 0;
      for (var n = 0; n < allItems.length; n++) {
        if (day[allItems[n].name] === true) consumed++;
      }
      totalItems += allItems.length;
      totalConsumed += consumed;
      // The SAME classifier the card uses: the printed day and the on-screen
      // day must never disagree about which section a row belongs to.
      var grouped = _consumeGroupedItems(dateISO);
      var catRows = {};
      for (var c = 0; c < _CONSUME_CATEGORIES.length; c++) {
        var catKey = _CONSUME_CATEGORIES[c].key;
        catRows[catKey] = (grouped[catKey] || []).map(function (it) {
          return { name: it.name, consumed: day[it.name] === true, icon: it.icon };
        });
      }
      var dayItems = '';
      for (var c = 0; c < _CONSUME_CATEGORIES.length; c++) {
        var cat = _CONSUME_CATEGORIES[c];
        var rows = catRows[cat.key];
        if (!rows.length) continue;
        var itemsHtml = '';
        for (var r = 0; r < rows.length; r++) {
          itemsHtml += '<li><span class="box">' + (rows[r].consumed ? '☑' : '☐') + '</span>' +
            // The row's own emoji, falling back to its category's (user report:
            // "export consumtion is also missing the emojis").
            '<span class="ico" aria-hidden="true">' + (rows[r].icon ? _esc(rows[r].icon) : _consumeIconHtml(cat.key)) + '</span>' +
            '<span class="item">' + _esc(rows[r].name) + '</span>' +
            '<span class="state">' + (rows[r].consumed ? _t('panel.hydrationNutrition.consumeEaten', 'Eaten') : _t('panel.hydrationNutrition.consumeNotEaten', 'Not eaten')) + '</span></li>';
        }
        dayItems += '<h2>' + _t(cat.labelKey, cat.key) + '</h2><ul>' + itemsHtml + '</ul>';
      }
      // The day number is the TRIP's, not this document's row index: a log that
      // starts on the trip's second day must not call that day "Day 1".
      var winP = _consumeTripWindow();
      var dayNoP = _consumeDayNumber(dateISO, winP);
      daysHtml += '<div class="hnp-print-day">' +
        '<h1>' + _esc(_consumeDateLabel(dateISO)) +
        (dayNoP ? ' (' + _t('panel.hydrationNutrition.dayN', 'Day {n}').replace('{n}', String(dayNoP)) + ')' : '') +
        '</h1>' +
        '<p class="meta">' + _t('panel.hydrationNutrition.consumeTotals', '{x} of {y} items consumed today').replace('{x}', String(consumed)).replace('{y}', String(allItems.length)) + '</p>' +
        dayItems + '</div>';
    }
    if (!dates.length) {
      toast(_t('panel.hydrationNutrition.printEmpty', 'Pick a few meals first — there is nothing to print.'), 'warning');
      return;
    }
    var M = _meals();
    var dd = _draft() || {};
    var tripLabel = String(dd.destination || dd.tripName || dd.name || '').trim();
    var date = '';
    try { date = new Date().toLocaleDateString(_locale()); } catch (_) { date = ''; }
    var meta = [tripLabel, date].filter(Boolean).join(' · ');
    var css = 'body{font:13px/1.45 Inter,system-ui,sans-serif;color:#111;margin:24px auto;max-width:640px}' +
      'h1{font-size:20px;margin:0 0 4px}h2{font-size:12px;letter-spacing:.08em;text-transform:uppercase;' +
      'color:#555;margin:18px 0 6px;border-bottom:1px solid #ddd;padding-bottom:4px}' +
      '.meta{color:#555;margin:2px 0}ul{list-style:none;margin:0;padding:0}' +
      'li{display:flex;gap:10px;align-items:baseline;padding:6px 0;border-bottom:1px solid #eee;break-inside:avoid}' +
      '.box{font-size:14px}.item{flex:1}.ico{margin-right:5px}.state{color:#777;font-size:11px}' +
      '.hnp-print-day{margin:24px 0;padding:16px;border:1px solid #ddd;border-radius:10px;background:#fafafa}' +
      '@media print{body{margin:0}}';
    var title = _t('panel.hydrationNutrition.exportConsumptionPdf', 'Export consumption PDF');
    var html = '<!doctype html><html lang="' + _esc(_locale() || 'en') + '"><head><meta charset="utf-8" />' +
      '<title>' + _esc(title) + '</title><style>' + css + '</style></head><body>' +
      '<h1>' + _esc(title) + '</h1>' +
      (meta ? '<p class="meta">' + _esc(meta) + '</p>' : '') +
      '<p class="meta">' + _t('panel.hydrationNutrition.consumeTotals', '{x} of {y} items consumed today').replace('{x}', String(totalConsumed)).replace('{y}', String(totalItems)) + ' across ' + String(dates.length) + ' day' + (dates.length !== 1 ? 's' : '') + '</p>' +
      daysHtml + '</body></html>';
    var w = null;
    try { w = (typeof window.open === 'function') ? window.open('', '_blank', 'width=820,height=1100') : null; } catch (_) { w = null; }
    if (!w || !w.document || typeof w.document.write !== 'function') {
      toast(_t('panel.hydrationNutrition.printBlocked', 'Allow pop-ups to open the printable list.'), 'warning');
      return;
    }
    try {
      w.document.open();
      w.document.write(html);
      w.document.close();
      if (typeof w.focus === 'function') w.focus();
      w.print();
    } catch (_) {
      try { if (w.close) w.close(); } catch (__) { /* already gone */ }
      toast(_t('panel.hydrationNutrition.printBlocked', 'Allow pop-ups to open the printable list.'), 'warning');
    }
  }

  /**
   * The hero's one disclosure: what you do to the whole LIBRARY or the whole
   * TRIP, rather than to a meal.
   *
   * "Reset hidden recommendations (N)" is the way back from "Hide this meal":
   * a hidden meal survived a reload and the only other route back was the note
   * at the BOTTOM of the plan body. It names the live count and only renders
   * when there is something to bring back — a reset with a zero in it is a
   * control that cannot do anything.
   *
   * The import/export pair reuses the handlers the other two menus already
   * have (one implementation each, three doors), and "this trip’s meals" is
   * the picks in the SAME CSV columns the library export writes, so one
   * importer reads both files.
   *
   * ONE SUBJECT PER MENU (user: "the two menus were not otherwise simplified or
   * merged … improve this and simplify"). This menu no longer carries the
   * shopping list's import/export/print: they were a second copy of three rows
   * the list's own ⋯ already has, six rows apart from the card they act on, and
   * a reader who wanted the list had to know which of the two menus was the
   * real one. The list's ⋯ is the only door to the list; this one is meals.
   */
  function _heroMenuHtml(chosen) {
    var hiddenCount = Object.keys(_dismissedIds()).length;
    var picked = Object.keys(chosen || {}).length;
    var off = picked ? '' : ' disabled';
    var item = function (attr, ico, label, extra) {
      return '<button type="button" class="hnp-menu-item" role="menuitem" ' + attr + (extra || '') + '>' +
        '<span class="hnp-menu-ico" aria-hidden="true">' + ico + '</span>' + _esc(label) + '</button>';
    };
    var label = _t('panel.hydrationNutrition.heroMenuAria', 'Library and list actions');
    var h = '<span class="hnp-more hnp-hero-more">' +
      '<button type="button" class="hnp-btn hnp-btn--quiet hnp-more-toggle" data-hnp-more-toggle="1"' +
        ' aria-haspopup="true" aria-expanded="false" aria-label="' + _esc(label) + '"' +
        ' title="' + _esc(label) + '">' + _hnpUiIcon('more','⋯') + '</button>' +
      '<div class="hnp-more-list" data-hnp-more-list="1" role="menu" hidden>' +
      // The MEALS tab's own View pair: the plan's lists are the same kind of
      // surface the log and the shopping list are, and this menu is the plan's
      // one ⋯ — so the layout choice lives here too, on the shared state.
      '<div class="hnp-menu-label">' + _esc(_t('panel.hydrationNutrition.shopMenuView', 'View')) + '</div>' +
      _viewRadiosHtml() +
      '<div class="hnp-menu-sep" role="separator"></div>' +
      // Plan options live here now (user request): the two switches are
      // choices about how the plan is built, not filters on the meal list, and
      // the plan's ⋯ is where the plan's own standing choices belong.
      '<div class="hnp-menu-label">' + _esc(_t('panel.hydrationNutrition.planOptions', 'Plan options')) + '</div>' +
      _planTogglesHtml() +
      '<div class="hnp-menu-sep" role="separator"></div>';
    if (hiddenCount) {
      h += item('data-hnp-restore-hidden="1"', _hnpUiIcon('undo','↺'),
        _t('panel.hydrationNutrition.heroResetHidden', 'Reset hidden recommendations ({n})')
          .replace('{n}', String(hiddenCount))) +
        '<div class="hnp-menu-sep" role="separator"></div>';
    }
    // ICONS (user request: "improve icons"): the menu used two bare arrows for
    // import/export — one of them printed twice, on two different exports — and
    // a 🖨️ font glyph for the print. They are the kit's inline SVGs now, so the
    // rows are distinguishable at 11px and no font can answer with a box: an
    // inbox tray for the import, the outbox tray for the library export, a BOX
    // (the packed subset) for the trip's picks, and the printer for the sheet.
    h += item('data-hnp-import-meals="1"', _svgIcon('svgImport', '⬆'), _t('panel.hydrationNutrition.importMealsMenu', 'Import meals')) +
      '<div class="hnp-menu-sep" role="separator"></div>' +
      item('data-hnp-export-meals="1"', _svgIcon('svgExport', '⬇'), _t('panel.hydrationNutrition.exportMealsMenu', 'Export my meals')) +
      item('data-hnp-export-trip-meals="1"', _svgIcon('svgBox', '🍱'), _t('panel.hydrationNutrition.exportTripMeals', 'Export this trip’s meals'), off);
    // The TRIP's list, not the shopping list: it is the one print that covers
    // both halves of the trip (the meals/consumables it carries AND what is
    // still to buy). The buy list's own print lives on the list's ⋯. Its packed
    // ticks are the pack's, so it is a trip surface — the dashboard's menu stops
    // at the exports above (see `_packAvailable`).
    if (_packAvailable()) {
      h += item('data-hnp-export-trip-list-pdf="1"', _svgIcon('svgPrint', '🖨️'), _t('panel.hydrationNutrition.exportTripListPdf', 'Print this trip’s list (carried + to buy)'), off);
    }
    // NO "delete all my meals" (user request: "remove teh delete my meals . it
    // is not needed"). A library-wide wipe is not a meal-planner action: the ⋯
    // menu is about the list in front of the user (import, export, print), and a
    // destructive, irreversible sweep of the whole library sat one row under
    // "Print this trip's list". Deleting a meal is still on the meal's own ⋯
    // (`data-hnp-del`), where the thing being deleted is the thing you are
    // looking at. The store's `removeAllUserMeals` is unchanged and tested — the
    // panel simply no longer offers it.
    return h + '</div></span>';
  }

  /**
   * A row's own weight, in the unit the eye reads at a glance.
   *
   * The meals card stated servings and kcal but never how much the row WEIGHS,
   * and the carried rows stated an amount without its weight (user request:
   * "include how many grams or kgs does the meal + the What this trip carries
   * weights"). One formatter, so a row and the pack it lands in cannot spell the
   * same number two ways.
   */
  function _fmtRowWeight(grams) {
    var n = Number(grams) || 0;
    if (n <= 0) return '';
    return n >= 1000 ? (n / 1000).toFixed(2) + ' kg' : Math.round(n) + ' g';
  }

  // ── THE CALCULATION'S BASIS (developer only) ─────────────────────────────
  //
  // The hero's four numbers answer "how much", never "from what". Explaining a
  // figure — or seeing which BUCKET a step was filed under — meant opening the
  // console, so the numbers themselves are the door (user request 2026-12-05:
  // "for dev/developer users only … when we tap [the stats] show a dialog with
  // the conditions of the trip based on which the hydration and nutrition were
  // calculated"). It reads `tripPlanResult` / `readTripDraftScenario` — the
  // answers every other surface already asks for — and recomputes NOTHING, so
  // the dialog cannot disagree with the tiles it explains
  // (`audit:hydration-plan-readers`).
  function _isDeveloperUser() {
    try {
      if (typeof window.globalIsUserDeveloper === 'function' && window.globalIsUserDeveloper()) return true;
      return !!(window.__userIdentity && window.__userIdentity.isDeveloper === true);
    } catch (_) { return false; }
  }

  /** The stats row's opening tag: a DEV-ONLY door on the numbers. */
  function _heroStatsOpenTag() {
    if (!_isDeveloperUser()) return '<div class="hnp-hero-stats">';
    return '<div class="hnp-hero-stats" data-hnp-dev-basis="1" role="button" tabindex="0"' +
      ' title="' + _esc(_t('panel.hydrationNutrition.devBasisHint',
        'Developer: the trip conditions these numbers were calculated from')) + '">';
  }

  /**
   * DO THESE FIGURES SPEAK FOR THE PLAN, OR FOR THE PERSON? (user request
   * 2026-12-14: "we need an indicator to know if the hnp-hero-stats is using
   * the planned (recommended) data or if the user has manually altered the
   * figures").
   *
   * A stepped amount is the person's, not the plan's, and the hero shows both
   * kinds side by side without a word about which is which. The chip states it,
   * always — a silent absence would leave the reader guessing whether the
   * figures were edited — and names the rows that carry a step in its tooltip.
   */
  function _basisBadgeHtml() {
    var names = [
      ['water', 'panel.hydrationNutrition.needsWater', 'Water Carry'],
      ['tabs', 'panel.hydrationNutrition.needsTabs', 'Electrolyte Tabs'],
      ['petWater', 'panel.hydrationNutrition.petWater', 'Pet Water'],
      ['petFood', 'panel.hydrationNutrition.petFood', 'Pet Food']
    ];
    var stepped = [];
    for (var i = 0; i < names.length; i++) {
      if (_packAdjust[names[i][0]] != null) stepped.push(_t(names[i][1], names[i][2]));
    }
    var on = stepped.length > 0;
    var label = on
      ? _t('panel.hydrationNutrition.basisEdited', 'Edited')
      : _t('panel.hydrationNutrition.basisPlan', 'Recommended');
    var tip = on
      ? _t('panel.hydrationNutrition.basisEditedTip', 'Your own figures: {rows}. The plan recommends different amounts — the warning below the pack rows names them, and its button puts them back.').split('{rows}').join(stepped.join(', '))
      : _t('panel.hydrationNutrition.basisPlanTip', 'These are the plan\u2019s recommendation. They change when the trip or the plan changes, not by hand.');
    return '<span class="hnp-hero-basis' + (on ? ' is-edited' : '') + '" title="' + _esc(tip) + '" aria-label="' + _esc(tip) + '">' +
      _esc(label) + '</span>';
  }

  /** The row's dev marker — a tap target has to look like one. */
  function _devBasisChipHtml() {
    if (!_isDeveloperUser()) return '';
    return '<span class="hnp-dev-basis-chip" aria-hidden="true">' +
      _esc(_t('panel.hydrationNutrition.devBasisChip', 'Basis')) + '</span>';
  }

  /** Which answer the tiles are: the frozen plan, the engine's, or the sandbox. */
  function _basisPlanSource(calc) {
    if (!_hasTrip()) return 'sandbox';
    try {
      if (calc && typeof calc.frozenTripResult === 'function' && calc.frozenTripResult()) return 'frozen';
    } catch (_) { /* no frozen plan → the engine's own answer stands */ }
    return 'engine';
  }

  /**
   * The dialog: the scenario the engine priced, the party it priced for, the
   * route it was given, and (dev gold) the bucket a step was filed under.
   *
   * Values are shown as the ENGINE reads them — a bare `moderate` is more useful
   * to the person debugging than "Moderate effort" — and every string goes
   * through `_esc` at this output boundary (`textContent` is not available for
   * the shared modal's `bodyHtml`).
   */
  function _openBasisDialog() {
    var calc = _scenarioBridge();
    if (!calc) return;
    var draft = {};
    try { draft = _draft() || {}; } catch (_) { draft = {}; }
    var plan = null;
    try { plan = (typeof calc.tripPlanResult === 'function') ? calc.tripPlanResult(null, null, { cookWaterL: _cookWaterL() }) : null; } catch (_) { plan = null; }
    var scen = (plan && plan.scenario) ? plan.scenario : null;
    if (!scen) {
      try { scen = (typeof calc.readTripDraftScenario === 'function') ? calc.readTripDraftScenario() : null; } catch (_) { scen = null; }
    }
    var rows = [];
    var row = function (labelKey, fallback, value) {
      var v = (value == null) ? '' : String(value).trim();
      if (!v) return;
      rows.push('<div class="hnp-dev-basis-row"><dt>' + _esc(_t(labelKey, fallback)) +
        '</dt><dd>' + _esc(v) + '</dd></div>');
    };
    // PLACE NAMES FIRST. A map-picked draft keeps the LABEL beside the value
    // (`originName` / `destinationName`) and the value can be a bare coordinate
    // pair, so reading `origin` alone printed "38.9838,-3.9307" as the trip.
    var from = String(draft.originName || draft.origin || '').trim();
    var to = String(draft.destinationName || draft.destination || '').trim();
    var tripName = String(draft.name || draft.routeName || '').trim();
    if (from || to) {
      row('panel.hydrationNutrition.devBasisTrip', 'Trip',
        (tripName ? tripName + ' · ' : '') + from + (from && to ? ' → ' : '') + to);
    }
    /** `2026-12-05 18:30` from the draft's two fields, or a Date. */
    var asDateTime = function (dateVal, timeVal) {
      var day = '';
      var time = '';
      if (dateVal && typeof dateVal.getTime === 'function') {
        var iso = new Date(dateVal.getTime()).toISOString();
        day = iso.slice(0, 10);
        time = iso.slice(11, 16);
      } else {
        var s = String(dateVal == null ? '' : dateVal).trim();
        if (s) {
          var parts = s.split('T');
          day = parts[0];
          time = String(parts[1] || '').slice(0, 5);
        }
        var stated = String(timeVal == null ? '' : timeVal).trim();
        if (stated) time = stated;
      }
      if (!day) return '';
      return day + (time ? ' ' + time : '');
    };
    // THE TRIP'S OWN VALUES vs THE ONES THE PLAN WAS PRICED WITH. The app's
    // "Trip conditions" card states the DRAFT's fields; this dialog states the
    // scenario a plan was recorded with. They can differ — a trip edited after
    // deploy, or a resolved route that carries its own activity — and printing
    // only the plan's made the dialog look wrong beside the card (user report
    // 2026-12-05: "these are the official trip conditions but here don't show
    // the same data"). A developer view has to name BOTH, so the disagreement
    // is the finding rather than a mystery.
    // ONE COMPOSER, one source of trip (user instruction 2026-12-05: "1 composer
    // … 1 source of trip"): the trip's own facts come from `tripConditions` —
    // the derivation every surface states them from — never from a private
    // reading of the draft's field names. That private reading is what put
    // "Distance: not set" beside an engine that had priced 22.3 km.
    var conds = null;
    try { conds = (typeof calc.tripConditions === 'function') ? calc.tripConditions(draft) : null; } catch (_) { conds = null; }
    var ownActivity = String((conds && conds.activity) || draft.activity || '').trim();
    var ownDays = Number(conds && conds.days) || Number(draft.durationDays)
      || ((Number(draft.nights) || 0) + 1) || 0;
    var ownDistance = Number(conds && conds.distanceKm) || 0;
    var priced = function (own, pricedVal, unit) {
      var ownTxt = own ? String(own) + (unit || '') : _t('panel.hydrationNutrition.devBasisNotSet', 'not set');
      var pricedTxt = pricedVal ? String(pricedVal) + (unit || '') : '';
      if (!pricedTxt || ownTxt === pricedTxt) return ownTxt;
      return _t('panel.hydrationNutrition.devBasisPricedAs', '{own} · priced as {priced}')
        .replace('{own}', ownTxt).replace('{priced}', pricedTxt);
    };
    // WHAT THE ROUTE SAYS vs WHAT THE PLAN CHARGED (user report 2026-12-10): one
    // row used to read "Route · 10 h active", where 10 was the day model's
    // ceiling and the route's own estimate had been dropped for running past the
    // window. Both facts are read here, once, so the rows below cannot disagree.
    var routeEst = Number((scen && scen.routeEstimateHours) || (plan && plan.routeEstimateHours)) || 0;
    var routeEstKm = Number((scen && scen.routeEstimateKm) || (plan && plan.routeEstimateKm)) || 0;
    // A plan priced per kg·km was priced from the route even when it predates the
    // `routePriced` flag: that model needs the route's own distance.
    var routePriced = !!(scen ? scen.routePriced : (plan && plan.routePriced))
      || String((plan && plan.caloriesSource) || '') === 'distance';
    var fmtH = function (n) { return String(Math.round(Number(n) * 10) / 10); };
    var days = Number(plan && plan.tripDays) || Number(scen && scen.duration) || 0;
    var dates = (conds && conds.startAt) ? asDateTime(new Date(conds.startAt), '') : asDateTime(draft.startDate, draft.startTime);
    if (dates || days) {
      row('panel.hydrationNutrition.devBasisDates', 'Dates',
        [dates, days ? priced(ownDays || days, days, ' d') : ''].filter(Boolean).join(' · '));
    }
    // THE TRIP WINDOW: start → end and how many hours that spans. The END is
    // the app's canonical one (`tdTripEndDate` — next sunrise for an overnight,
    // the stated return for a round trip), and the length is the engine's own
    // `draftWindowHours`, so this row states the window the plan was priced
    // over rather than a second reading of the two date fields (0 h = the draft
    // states no end, and the row says only the start).
    // …and the window is the composer's too: its `endAt` is the app's canonical
    // end and its `windowHours` the engine's own length, so this row and the
    // Trip conditions card cannot state two different windows.
    var winHours = (conds && Number(conds.windowHours)) || 0;
    if (!winHours) {
      try {
        if (typeof calc.draftWindowHours === 'function') winHours = Number(calc.draftWindowHours(draft)) || 0;
      } catch (_) { winHours = 0; }
    }
    var endLabel = (conds && conds.endAt) ? asDateTime(new Date(conds.endAt), '') : asDateTime(draft.endDate, draft.endTime);
    var windowBits = [dates, endLabel].filter(Boolean).join(' → ');
    if (windowBits) {
      row('panel.hydrationNutrition.devBasisWindow', 'Trip window',
        windowBits + (winHours > 0 ? ' · ' + (Math.round(winHours * 10) / 10) + ' h' : ''));
    }
    var peopleN = (plan && plan.people && plan.people.length) ? plan.people.length : 0;
    if (peopleN) row('panel.hydrationNutrition.devBasisParty', 'People', String(peopleN));
    var petsN = (plan && plan.pets && plan.pets.length) ? plan.pets.length : 0;
    if (petsN) row('panel.hydrationNutrition.devBasisPets', 'Pets', String(petsN));
    // THE RESULT ECHOES THE TABLES, NOT THE WORD. `plan.activity` is the whole
    // ACTIVITIES entry (`{ label, icon, profile }`), so reading it printed
    // "[object Object]" — the scenario holds the key the user picked (`hike`),
    // which is also the more useful spelling in a developer view. The object is
    // only a fallback, and only for its own `label`.
    var asText = function (v) {
      if (v == null) return '';
      if (typeof v === 'string' || typeof v === 'number') return String(v);
      if (typeof v === 'object') return String(v.label || v.key || v.id || v.name || '');
      return String(v);
    };
    var scenKey = function (field) {
      var raw = scen ? scen[field] : null;
      return (typeof raw === 'string' || typeof raw === 'number') ? String(raw) : '';
    };
    // An activity the trip never stated is not "not set · priced as hike": the
    // priced word is the only one there is.
    var pricedActivity = scenKey('activity') || asText(plan && plan.activity);
    row('panel.hydrationNutrition.devBasisActivity', 'Activity',
      ownActivity ? priced(ownActivity, pricedActivity, '') : pricedActivity);
    row('panel.hydrationNutrition.devBasisIntensity', 'Intensity', scenKey('intensity') || asText(plan && plan.intensity));
    // The route the plan was PRICED from, beside the trip's own figure — the
    // card says "Not set" while the engine priced 22.3 km from a resolved
    // route, and both facts belong in a basis. When the route states a length
    // the plan could not price (it ran past the window), the row states it as
    // the ROUTE's length rather than claiming it was priced.
    var distPricedKm = Number(plan && plan.distanceKm) || 0;
    var distRow = priced(ownDistance, distPricedKm, ' km');
    if (!distPricedKm && routeEstKm > 0) {
      distRow = (distRow || _t('panel.hydrationNutrition.devBasisNotSet', 'not set')) + ' · '
        + _t('panel.hydrationNutrition.devBasisRouteLength', 'route {km} km')
          .replace('{km}', fmtH(routeEstKm));
    }
    row('panel.hydrationNutrition.devBasisDistance', 'Distance', distRow);
    var tempBand = scenKey('temperature') || asText(plan && plan.temperature);
    var tempC = (plan && Number(plan.temperatureC)) || (plan && plan.temperature && Number(plan.temperature.tempC)) || 0;
    // THE READING, NOT THE BAND'S MIDPOINT. "cool · 12°C" was the band's own
    // canonical figure printed as the trip's weather, beside a banner that said
    // 0–8 °C (user report 2026-12-11: "why if for the trip I got 12º degrees
    // here? … the later is wrong"). The band still decides the multiplier; the
    // degree the row states is the one the plan was priced from.
    var tempSourceC = (plan && Number(plan.sourceTemperatureC)) || 0;
    if (tempSourceC > 0) tempC = tempSourceC;
    // THE MULTIPLIER IS THE ANSWER, not the band: the heat tiers start at 25 °C,
    // so a cool trip is priced ×1 — and a reader who saw "(priced)" beside 12 °C
    // had no way to know the band added nothing (user report 2026-12-09).
    var tempMult = (plan && Number(plan.temperatureMultiplier)) || 1;
    var tempBandText = tempBand + (tempC > 0 && tempBand.indexOf('°') === -1 ? ' · ' + tempC + '°C' : '');
    row('panel.hydrationNutrition.devBasisTemp', 'Temperature band (priced)',
      [tempBandText, '×' + tempMult + (tempMult === 1 ? ' (no heat adjustment)' : '')].filter(Boolean).join(' · '));
    // THE ROUTE AND THE HOURS THAT WERE PRICED ARE TWO DIFFERENT FACTS (user
    // report 2026-12-10: "10 h active inside a 12.3 h window" — the row said
    // "Route · 10 h active" while 10 was the day model's ceiling, and a route
    // longer than the window had been dropped entirely). One row states what the
    // route claims; the next states what the plan actually charges, and why.
    // The elevation the altitude tier read, kept as its own row: it used to ride
    // in the Route line, which this split replaces.
    if (plan && Number(plan.altitudeM) > 0) {
      row('panel.hydrationNutrition.devBasisAltitude', 'Mean elevation',
        Number(plan.altitudeM) + ' m ↑' + (Number(plan.altitudeMultiplier) > 1 ? ' ×' + plan.altitudeMultiplier : ''));
    }
    if (routeEst > 0) {
      row('panel.hydrationNutrition.devBasisRouteEstimate', 'Route estimate',
        fmtH(routeEst) + ' h' + (routeEstKm > 0 ? ' · ' + fmtH(routeEstKm) + ' km' : ''));
    }
    var pricedActiveH = Number(plan && plan.activeHours) || 0;
    if (pricedActiveH > 0) {
      var winH = Math.round(winHours * 10) / 10 || 0;
      var activeWhy;
      if (routePriced) {
        activeWhy = _t('panel.hydrationNutrition.devBasisActiveFromRoute', '{h} h — from the route')
          .replace('{h}', fmtH(pricedActiveH));
      } else if (routeEst > 0) {
        activeWhy = _t('panel.hydrationNutrition.devBasisActiveCeilingRoute',
          '{h} h — day model (route estimate {route} h ≥ window {window} h)')
          .replace('{h}', fmtH(pricedActiveH)).replace('{route}', fmtH(routeEst))
          .replace('{window}', fmtH(winH));
      } else {
        activeWhy = _t('panel.hydrationNutrition.devBasisActiveCeiling', '{h} h — day model (window {window} h)')
          .replace('{h}', fmtH(pricedActiveH)).replace('{window}', fmtH(winH));
      }
      row('panel.hydrationNutrition.devBasisActiveHours', 'Active hours (priced)', activeWhy);
    }
    // CALORIES FROM WHICH MODEL, and why the rate one answered: the per-kg-km
    // model is the calibrated one for running and riding, and it needs a route
    // distance. "rate" alone left the reader to guess whether there was no
    // route or the route simply was not usable.
    var calSrc = String((plan && plan.caloriesSource) || '');
    var calText = '';
    if (calSrc === 'distance') {
      calText = _t('panel.hydrationNutrition.devBasisCalDistance', 'distance (per kg·km)');
    } else if (calSrc === 'rate') {
      if (routeEst > 0 && routeEstKm > 0 && !routePriced) {
        calText = _t('panel.hydrationNutrition.devBasisCalWindow', 'rate (route runs past the window)');
      } else if (routeEst > 0 && !(routeEstKm > 0)) {
        calText = _t('panel.hydrationNutrition.devBasisCalNoDistance', 'rate (route distance unavailable)');
      } else if (!(routeEst > 0)) {
        calText = _t('panel.hydrationNutrition.devBasisCalNoRoute', 'rate (no route)');
      } else {
        calText = calSrc;
      }
    }
    if (routeEst > 0 && Number(plan && plan.distanceKm) > 0) {
      calText = calText || 'distance';
    }
    row('panel.hydrationNutrition.devBasisCalories', 'Calories priced from', calText);
    if (plan && Number(plan.waterFloorPerDayL) > 0 || (plan && plan.waterFloorMult)) {
      // NAME the factor behind the multiplier. A bare "×1.1" read as a pet
      // modifier (user report 2026-12-09); it is the no-resupply stretch (a
      // second day with no refill). Heat and altitude are named by their own
      // rows above when they apply.
      var floorNoResupply = Number(plan && plan.waterFloorNoResupplyMult) || 1;
      row('panel.hydrationNutrition.devBasisWaterFloor', 'Water floor',
        Number(plan.waterFloorPerDayL || 0).toFixed(2) + ' L/day ×' + (plan.waterFloorMult || 1)
        + (floorNoResupply > 1 ? ' (no resupply ×' + floorNoResupply + ')' : '')
        + (plan.waterFloorApplied ? ' (applied)' : ' (not applied)'));
    }
    var adjust = {};
    try { adjust = (typeof calc.readPlanAdjust === 'function') ? (calc.readPlanAdjust() || {}) : {}; } catch (_) { adjust = {}; }
    var steps = [];
    if (adjust.water != null) steps.push(adjust.water + ' L');
    if (adjust.tabs != null) steps.push(adjust.tabs + ' tabs');
    if (adjust.petWater != null) steps.push(adjust.petWater + ' L pet');
    if (adjust.petFood != null) steps.push(adjust.petFood + ' kg pet');
    row('panel.hydrationNutrition.devBasisSteps', 'Stepped amounts', steps.join(' · '));
    var src = _basisPlanSource(calc);
    row('panel.hydrationNutrition.devBasisPlan', 'Plan source',
      src === 'frozen' ? 'frozen at deploy' : (src === 'sandbox' ? 'sandbox (dashboard)' : 'engine · trip draft'));
    row('panel.hydrationNutrition.devBasisBucket', 'Adjustment bucket', _adjustBucket());
    row('panel.hydrationNutrition.devBasisTripId', 'Trip id',
      [String(draft.tripId || '').trim(), String(draft.createdAt || '').trim()].filter(Boolean).join(' · '));
    var note = _esc(_t('panel.hydrationNutrition.devBasisNote',
      'Developer view. These are the inputs the hydration and nutrition engine was given — nothing here is editable.'));
    var bodyHtml = (rows.length
      ? '<dl class="hnp-dev-basis-list">' + rows.join('') + '</dl>'
      : '<p class="hnp-dev-basis-note">' + _esc(_t('panel.hydrationNutrition.devBasisNothing', 'No scenario to explain yet.')) + '</p>') +
      '<p class="hnp-dev-basis-note">' + note + '</p>';
    try {
      window.globalShowSharedModal({
        id: 'hnp-dev-basis',
        icon: '🔧',
        title: _t('panel.hydrationNutrition.devBasisTitle', 'Calculation basis'),
        bodyHtml: bodyHtml,
      });
    } catch (_) { /* the shared modal is unavailable — the numbers stand alone */ }
  }

  /**
   * One hero pill: the icon, the figure and its label, and — on a multi-day
   * trip — the TRIP total under them. The total is a separate line inside the
   * pill rather than a second `.hnp-hero-stat-val`, so the rule "one value per
   * pill" keeps holding for anything that reads the row.
   */
  function _heroStat(icon, value, label, total) {
    return '<span class="hnp-hero-stat">' +
      '<span class="hnp-hero-stat-ico" aria-hidden="true">' + icon + '</span>' +
      '<span class="hnp-hero-stat-body">' +
        '<span class="hnp-hero-stat-line">' +
          '<strong class="hnp-hero-stat-val">' + _esc(value) + '</strong> ' + _esc(label) +
        '</span>' +
        (total ? '<span class="hnp-hero-stat-total">' + _esc(total) + '</span>' : '') +
      '</span>' +
      '</span>';
  }

  /**
   * The plan's own toolbar: which meals exist (source mode), which ones this
   * trip can cook, a search, and the sort order.
   */
  function _planToolsHtml() {
    var h = '<div class="hnp-plan-tools" data-hnp-plan-tools="1">';
    // Cooking mode is the SECOND control: it is a scope (hot meals need a stove
    // and fuel; a cold-soak trip carries neither), so it narrows what the source
    // admits before search or sort arrange it. It is the SAME dropdown as the
    // source mode (user request 2026-12-07) — one control family, one chrome,
    // one dot/chevron — with the no-cook shelf as a fourth option.
    var fuelLabel = _t('panel.hydrationNutrition.fuelLabel', 'Cooking mode');
    var fuelOpt = function (value, label) {
      return '<option value="' + value + '"' + (_fuel === value ? ' selected' : '') + '>' + _esc(label) + '</option>';
    };
    h += '<div class="hnp-plan-row">' +
    // ORDER: scope, then constraint, then the two fields. The source mode is
    // the broadest scope (which meals EXIST), the cooking mode is the second
    // (which of those this trip can actually make), and search/sort only
    // arrange what is left. They read left-to-right in that order, and they
    // are ONE family of four controls — not four idioms — so the row no
    // longer asks the reader to work out why the first chip behaves unlike
    // the other three (user request: "we have like 4 components with
    // different pills … is there a better way to show all of this?").
      // The source mode is a SCOPE, not a sort: it decides which meals exist in
      // the plan at all. It gets its own chrome (status dot + drawn chevron)
      // instead of the browser's select box, so a forgotten "My meals only" is
      // visible at a glance. The wrapper is a <label>, which makes its whole
      // padded area — not just the 20px text — the hit target.
      '<label class="hnp-plan-mode-wrap' + (_mode === 'blend' ? '' : ' is-filtered') + '"' +
        ' title="' + _esc(_t('panel.hydrationNutrition.planMode', 'Show')) + '">' +
        // Where the ideas come from: layers, the same glyph the app uses for a
        // source/stack. The status dot and chevron stay — they carry state and
        // the open affordance, which an icon does not.
        '<span class="hnp-plan-field-ico" aria-hidden="true">' + _svgIcon('svgLayers', '🍽️') + '</span>' +
        '<select class="hnp-plan-mode" data-hnp-plan-mode="1" aria-label="' +
          _esc(_t('panel.hydrationNutrition.planMode', 'Show')) + '">' +
          '<option value="blend"' + (_mode === 'blend' ? ' selected' : '') + '>' +
            _esc(_t('panel.hydrationNutrition.modeBlend', 'Blend')) + '</option>' +
          '<option value="myMealsOnly"' + (_mode === 'myMealsOnly' ? ' selected' : '') + '>' +
            _esc(_t('panel.hydrationNutrition.modeMyMealsOnly', 'My meals only')) + '</option>' +
          '<option value="recommendations"' + (_mode === 'recommendations' ? ' selected' : '') + '>' +
            _esc(_t('panel.hydrationNutrition.modeRecommendations', 'Recommendations only')) + '</option>' +
        '</select>' +
      '</label>' +
      '<label class="hnp-plan-mode-wrap hnp-plan-fuel-wrap' + (_fuel === 'any' ? '' : ' is-filtered') + '"' +
        ' title="' + _esc(fuelLabel) + '">' +
        '<span class="hnp-plan-field-ico" aria-hidden="true">' + _hnpUiIcon('flame', '🔥') + '</span>' +
        '<select class="hnp-plan-mode" data-hnp-plan-fuel="1" aria-label="' +
          _esc(fuelLabel) + '">' +
          // "Cold soak" means meals that need soaking (kind=cold). "No-cook meals"
          // means no heat and no soaking (kind=nocook). Kept separate so "No stove"
          // doesn't confusingly mix soaked and no-prep foods.
          fuelOpt('any', _t('panel.hydrationNutrition.fuelAny', 'Any')) +
          fuelOpt('cold', _t('panel.hydrationNutrition.fuelCold', 'Cold soak')) +
          fuelOpt('hot', _t('panel.hydrationNutrition.fuelHot', 'Stove')) +
          fuelOpt('nocook', _t('panel.hydrationNutrition.fuelNocook', 'No-cook meals')) +
        '</select>' +
      '</label>' +
      // Each filter control carries its own glyph: a search box and two selects
      // with identical grey chrome read as three interchangeable chips. The
      // glyph is the only thing that says which one you type into.
      '<span class="hnp-plan-field hnp-plan-search-wrap">' +
        '<span class="hnp-plan-field-ico" aria-hidden="true">' + _svgIcon('svgSearch', '🔍') + '</span>' +
        '<input class="hnp-plan-search" type="search" data-hnp-plan-search="1"' +
          ' value="' + _esc(_planQuery) + '"' +
          // The field matches the NAME, the TAGS and the weight band (F-5), so
          // it says so: a search that quietly covers more than the title is
          // indistinguishable from one that misses.
          ' placeholder="' + _esc(_t('panel.hydrationNutrition.planSearch', 'Search meals or traits')) + '"' +
          ' aria-label="' + _esc(_t('panel.hydrationNutrition.planSearch', 'Search meals or traits')) + '" />' +
      '</span>' +
      '<label class="hnp-plan-field hnp-plan-sort-wrap" title="' +
        _esc(_t('panel.hydrationNutrition.planSortHint', 'Sort meals — Best fit matches each meal time’s calorie target first')) + '">' +
        '<span class="hnp-plan-field-ico" aria-hidden="true">' + _svgIcon('svgSort', '↕️') + '</span>' +
        '<select class="hnp-plan-sort" data-hnp-plan-sort="1" aria-label="' +
          _esc(_t('panel.hydrationNutrition.planSort', 'Sort meals')) + '">' +
          '<option value="fit"' + (_planSort === 'fit' ? ' selected' : '') + '>' +
            _esc(_t('panel.hydrationNutrition.sortFit', 'Best fit')) + '</option>' +
          '<option value="kcal"' + (_planSort === 'kcal' ? ' selected' : '') + '>' +
            _esc(_t('panel.hydrationNutrition.sortKcal', 'Calories')) + '</option>' +
          '<option value="name"' + (_planSort === 'name' ? ' selected' : '') + '>' +
            _esc(_t('panel.hydrationNutrition.sortName', 'Name')) + '</option>' +
          '<option value="lightest"' + (_planSort === 'lightest' ? ' selected' : '') + '>' +
            _esc(_t('panel.hydrationNutrition.sortLightest', 'Lightest')) + '</option>' +
        '</select>' +
      '</label>' +
      '</div>' +
      '</div>';
    // The cooking reference is NOT here: it moved to the hero, beside the
    // primary action (user request), and it opens as a dialog rather than a
    // block that pushed the plan down.
    // NO ACTION STRIP under the filters. It held "Add meal" — the same primary
    // action the HERO already carries a few pixels above, on every tab (user
    // request: "remove … Add meal"). Import, export, print and "Delete all my
    // meals" live in the hero's ⋯, and Auto-fill lives on the picks card with
    // the list it grows, so the strip is empty rather than thinner: a row of
    // nothing but a duplicate is a row that only costs vertical space.
    // The importer's file input is NOT here: it lives at the panel's own root
    // (`_fileInputsHtml`), outside both tabpanels, so the hero's ⋯ can open it
    // from a card that is not this one. Both formats, because the FILE chooses
    // the format: Export ALWAYS writes CSV (both languages, the recipe, the
    // traits — see `_mealsCsv`), and the importer still reads the JSON files an
    // earlier version wrote, plus that CSV.
    return h;
  }

  /**
   * The plan's five switches, inside the meals hero's ⋯ menu.
   *
   * They are SWITCHES, not chips: each one is a standing choice about what the
   * list is allowed to offer, so `role="switch"` + `aria-checked` is the
   * contract a screen reader announces, and the track/knob shows the same
   * state without colour. The hint is a title on the whole control; the
   * visible label is the switch's accessible name, so no icon-only control.
   *
   * They moved OUT of the filter row (user request: move the plan toggles into
   * the ⋯ menu): filter controls plus standing switches in one strip read as
   * peers, and these are not filters over the current list — they are choices
   * about how the plan is built, which is what the menu is for. `_heroMenuHtml`
   * is their one home; nothing renders this group twice.
   *
   * The autofill switch and the sweet guarantee share a labeled SUBGROUP
   * ("Autofill options"): both answer how a new trip's plan is filled, while
   * fit-only, spread-over-days and resupply shape the list being read now.
   */
  function _planTogglesHtml() {
    // Each switch carries its own tone + glyph: five identical grey rows were
    // a wall you had to read word by word, and a tinted row says which switch
    // is which before the label is read. The tone is a CSS variable, never an
    // inline colour, so the tint stays in the stylesheet. The glyph is a stroke
    // SVG from this panel's own palette (`_hnpUiIcon`) — an emoji here would be
    // drawn by whichever font the OS carries, and reads as a colour blob beside
    // a monochrome menu.
    var toggle = function (attr, on, label, hint, tone, icon) {
      return '<button type="button" class="hnp-toggle hnp-toggle--' + tone + (on ? ' is-on' : '') + '" role="switch"' +
        ' aria-checked="' + (on ? 'true' : 'false') + '" ' + attr +
        ' title="' + _esc(hint) + '">' +
        '<span class="hnp-toggle-ico" aria-hidden="true">' + icon + '</span>' +
        '<span class="hnp-toggle-track" aria-hidden="true"><span class="hnp-toggle-knob"></span></span>' +
        '<span class="hnp-toggle-label">' + _esc(label) + '</span>' +
      '</button>';
    };
    // THE CREATE-THE-TRIP SWITCH IS NOT FOR THE LIVE SIMULATOR (user request
    // 2026-12-07: "hide this if we are in the dashboard live simulator mode").
    // It arms a one-time fill for a trip that is about to exist; the dashboard
    // creates nothing, so the row would state a promise that surface cannot
    // keep. The sweet guarantee stays — it shapes the list being read right
    // now, not the first paint of a future trip.
    var autoFillToggle = _dashboardSurface() ? '' :
      toggle('data-hnp-plan-autofill="1"', _autoFillOnCreate,
        _t('panel.hydrationNutrition.planAutoFill', 'Apply autofill when creating the trip'),
        _t('panel.hydrationNutrition.planAutoFillHint', 'Automatically apply autofill to the meal plan when a new trip is created.'), 'autofill', _hnpUiIcon('bolt'));
    return '<div class="hnp-plan-toggles" role="group" aria-label="' +
        _esc(_t('panel.hydrationNutrition.planOptions', 'Plan options')) + '">' +
      '<div class="hnp-plan-toggles-group" role="group" aria-label="' +
        _esc(_t('panel.hydrationNutrition.planAutoFillGroup', 'Autofill options')) + '">' +
        autoFillToggle +
        toggle('data-hnp-plan-sweet="1"', _sweet,
          _t('panel.hydrationNutrition.planSweet', 'Always include something sweet'),
          _t('panel.hydrationNutrition.planSweetHint', 'Adds at least one sweet to each day when autofill runs.'), 'sweet', _hnpUiIcon('fruit')) +
      '</div>' +
      toggle('data-hnp-plan-fit-only="1"', _fitOnly,
        _t('panel.hydrationNutrition.planFitOnly', 'Show only food that fits the trip'),
        _t('panel.hydrationNutrition.planFitOnlyHint', 'Hides meals marked off target for this meal time.'), 'fit', _hnpUiIcon('leaf')) +
      toggle('data-hnp-plan-multiday="1"', _multiDay,
        _t('panel.hydrationNutrition.planMultiDay', 'Spread meals over the trip’s days'),
        _t('panel.hydrationNutrition.planMultiDayHint', 'Shows each pick’s servings split across the trip’s days, so you can move them between days.'), 'multiday', _hnpUiIcon('calendar')) +
      toggle('data-hnp-plan-resupply="1"', _resupplyPlan,
        _t('panel.hydrationNutrition.planResupply', 'Plan resupply stops'),
        _t('panel.hydrationNutrition.planResupplyHint', 'Adds the gather-between-stops plan under your picks when a leg carries more than you can.'), 'resupply', _hnpUiIcon('pin')) +
    '</div>';
  }

  /**
   * A meal is a treat when it SAYS so. Two lists carry that statement: the
   * catalog's `tags` (a bundled recommendation writes `sweet`) and the reader's
   * own labels in `bestFor` — the meal editor's "Activities & tags it suits"
   * field, which is where a typed "Sugar", "Dessert" or "Treat" lands. Reading
   * only the exact catalog tag made the switch ignore every meal the reader had
   * labelled themselves (user report: "it should include meals and
   * recommendations with tag = sugar or sweet and similar").
   *
   * The match is a WORD, not a substring: `sugar-free` is not a treat, and
   * "sweet potato" is a vegetable even though it starts with the word. A tag
   * that says the opposite is rejected before the word inside it is read.
   */
  var _SWEET_WORDS = {
    sweet: 1, sweets: 1, sugar: 1, sugars: 1, sugary: 1,
    dessert: 1, desserts: 1, treat: 1, treats: 1,
    candy: 1, candies: 1, chocolate: 1, chocolates: 1,
    cookie: 1, cookies: 1, biscuit: 1, biscuits: 1,
    cake: 1, cakes: 1, pastry: 1, pastries: 1
  };
  var _SWEET_DENY = { free: 1, sugarless: 1, unsweetened: 1, sugarfree: 1, zero: 1 };

  function _isSweetTag(tag) {
    var words = String(tag == null ? '' : tag).toLowerCase().trim().split(/[^a-z0-9]+/);
    var last = '';
    for (var i = 0; i < words.length; i++) {
      if (!words[i]) continue;
      if (_SWEET_DENY[words[i]]) return false;
      last = words[i];
    }
    return !!(last && _SWEET_WORDS[last]);
  }

  function _isSweet(meal) {
    if (!meal) return false;
    // `bestFor` keeps the reader's free labels; `tags` keeps the catalog's own.
    // An imported meal can store either as a comma-separated string, so both
    // shapes are read rather than only the array the store normalises to.
    var lists = [meal.tags, meal.bestFor];
    for (var l = 0; l < lists.length; l++) {
      var list = lists[l];
      if (!list) continue;
      if (typeof list === 'string') list = list.split(',');
      if (!list.length) continue;
      for (var i = 0; i < list.length; i++) {
        if (_isSweetTag(list[i])) return true;
      }
    }
    return false;
  }

  /**
   * Does the Plan's source mode admit this meal?
   *
   * The mode is a SOURCE filter (mine vs the bundled recommendations), not a
   * quality filter: "My meals only" must not quietly also claim the user's
   * meals are the planner's best fit, and "Recommendations only" must not hide
   * a recommendation the user has already saved a copy of under their own id.
   */
  function _modeAllows(meal, opts) {
    if (!meal) return false;
    var ignoreUiFilters = !!(opts && opts.ignoreUiFilters);
    // Cooking mode first: it is the harder constraint of the two (a cold-soak
    // trip cannot use a hot meal however well it fits), and a meal that cannot
    // be cooked is not an option at all.
    if (!ignoreUiFilters) {
      if (_fuel === 'cold' && meal.kind !== 'cold') return false;
      if (_fuel === 'hot' && meal.kind !== 'hot') return false;
      if (_fuel === 'nocook' && meal.kind !== 'nocook') return false;
      if (_mode === 'myMealsOnly') return meal.userOwned === true;
      if (_mode === 'recommendations') return meal.userOwned !== true;
    }
    return true;
  }

  /** Is there at least one idea the current mode admits, anywhere in the plan? */
  function _hasAnyIdea(plan, hidden) {
    var off = hidden || _dismissedIds();
    var slots = (plan && plan.slots) || [];
    for (var i = 0; i < slots.length; i++) {
      var ideas = (slots[i] && slots[i].ideas) || [];
      for (var j = 0; j < ideas.length; j++) {
        var idea = ideas[j];
        var meal = idea && idea.meal;
        if (meal && off[meal.id]) continue;
        if (!_modeAllows(meal)) continue;
        if (_fitOnly && idea.fit === 'stretch' && !(_sweet && _isSweet(meal))) continue;
        return true;
      }
    }
    return false;
  }

  function _modeEmptyCopy() {
    return _mode === 'myMealsOnly'
      ? _t('panel.hydrationNutrition.modeEmptyOwn', 'None of your own meals are in this plan yet — save one and it will show up here.')
      : _t('panel.hydrationNutrition.modeEmptyRecs', 'No recommendations are left in this plan — it is all your own meals.');
  }

  /** The plan, arranged by meal time: one list per meal time. */
  function _slotsHtml(plan, pantry, chosen) {
    // Read the dismissal map ONCE for the whole render (see `_dismissedIds`).
    var hidden = _dismissedIds();
    // A brand-new account sees only recommendations, so nothing on screen says
    // it can write its own meal. The hint rides at the end of the list, never
    // above it: the plan is the answer and the note is the invitation.
    var ownHint = _ownMealsCount() ? '' : _libraryEmptyHtml();
    // A source mode that hides EVERY suggestion is not an empty library: name
    // the filter that is on and give the one tap back. Without this, "My meals
    // only" on a fresh account painted three identical "nothing here" boxes and
    // the only way out was a select most users never look at.
    if (_mode !== 'blend' && !_hasAnyIdea(plan, hidden)) {
      return '<div class="hnp-empty hnp-empty--cta">' +
        '<span>' + _esc(_modeEmptyCopy()) + '</span>' +
        '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-mode-reset="1">' +
          _esc(_t('panel.hydrationNutrition.showAllMeals', 'Show all meals')) + '</button>' +
        '</div>' + _hiddenNoteHtml(hidden) + ownHint;
    }
    return _slotListHtml(plan, 0, hidden, pantry, chosen) + _hiddenNoteHtml(hidden) + ownHint;
  }

  /**
   * Add the best-fit meal for EVERY meal time, in one tap.
   *
   * This is the same pick the slot's ＋N makes, repeated across the plan: the
   * lowest fit rank among the ideas the current scope allows (source mode,
   * cooking mode, dismissals). A meal time a day ALREADY answers is skipped, so
   * a second tap cannot double the trip — the button means "give me a plan",
   * not "give me more".
   *
   * THREE rules make it a plan rather than three taps:
   *   • PER DAY — the picks are written day by day (`setDayServings`), so the
   *     day view and the trip total stay one quantity;
   *   • THE TARGET IS A FLOOR — a day is fed to AT LEAST its kcal target, and a
   *     little over is the acceptable side of that error (user: "should try to
   *     ffill food at the very least at 100% ... it is ok if we go over a bit.
   *     but it is worse to not get at that 100%"). Meal times are filled while
   *     the day is short, then extra servings of what the day already holds top
   *     it up — the old ceiling left a day it could not fit a whole meal into
   *     at 60–95% of its target;
   *   • ONE MEAL PER MEAL TIME, FOR THE WHOLE TRIP — every day it lasts gets the
   *     same meal for that meal time, so a row is the trip's provisions and its
   *     per-day split adds up to the trip total (user instruction 2026-12-07:
   *     "we should add all the meals for the whole trip, that is the reason of
   *     having that multiday support" — pointing at the row's own split chip).
   *     The fill used to rotate to the next best idea on each day, so a 2-day
   *     trip read as six single-day meals (4 + 0, 0 + 3) instead of the food it
   *     actually carries.
   *
   * @returns {number} meals added
   */
  function _autoFill(plan, tripKey) {
    var M = _meals();
    if (!M || !plan || typeof M.setSelectionCount !== 'function') return 0;
    tripKey = tripKey || _tripKey();
    var off = _dismissedIds();
    var slots = plan.slots || [];
    // A SHORT outing is not fed with a sit-down meal (user request: "if I hike
    // for 3 hours I prefer to have some trail mix or small snacks rather than a
    // cold soaked oat meal. perhaps the rule is more little meals than 1 big
    // meal"). Under ~1,200 kcal for the day the fill draws ONLY from the trail
    // slot, so the list it writes is snacks and not a breakfast-and-dinner day.
    var shortKcal = Number(plan.kcalPerDay) || 0;
    if (shortKcal > 0 && shortKcal <= 1200) {
      var trailOnly = slots.filter(function (s) { return String((s && s.key) || '') === 'trail'; });
      if (trailOnly.length) slots = trailOnly;
    }
    // What the trip already holds, read once per fill. This is the difference
    // between "fill the empty meal times" and "replace the day": a pick that
    // still fits the CURRENT mode is the user's answer for that meal time, and
    // the fill must not add a second meal beside it (user request: "auto-fill
    // should take into account the meal already added … it should remove or edit
    // so it adjusts correctly the meals for that trip").
    // A MEAL THE TRIP CANNOT PREPARE IS NOT KEPT (user request 2026-12-14:
    // "when cycling or running you don't want to cook big meals with lots of
    // water … you prefer trail mixes"). The engine already says a hot meal is
    // not suitable for a run or a ride that is not overnight
    // (`MealPlanner.suitabilityFor`, reason 'prep'), but the fill KEPT such a
    // pick forever and then refused to place a snack beside it — so a 10 h run
    // carried 16 servings of noodle soup and 4.8 L of cooking water. Only the
    // 'prep' reason is acted on here: a temperature or stove mismatch stays the
    // reader's own call.
    var _fillDays = Math.max(1, Number(plan.days) || 1);
    // THE ACTIVITY THE PLAN WAS PRICED FROM, not one spelling of the draft.
    // The trip's activity is stored under `activity`, `sport` or `type`
    // depending on the surface that wrote it, and `tripDraftScenario()` is the
    // normaliser the planner itself reads. Asking the draft directly left a
    // RUN reading as an unknown activity on a record that states it only as
    // `sport`, and an unknown activity is a hike — so the hot meals stayed
    // (user report 2026-12-14: "still recommending me the same heavy meals
    // when running or sycling").
    var _fillPrepBlocked = function (meal) {
      // The same verdict the mount-time heal asks, with the fill's own day count.
      return _prepBlockedMeal(meal, _fillDays);
    };
    var sel = M.getSelection(tripKey) || {};
    var bySlot = {};
    Object.keys(sel).forEach(function (id) {
      if (!(Number(sel[id]) > 0)) return;
      var meal = _mealById(id);
      if (!meal) return;
      // A pick the surface no longer admits — a hot meal after the trip switched
      // to cold soak, a recommendation the user hid — cannot stay in a day the
      // fill is about to describe. It leaves WITH its pack row, or the checklist
      // would carry food this trip will not eat. Auto-fill ignores UI show/cooking
      // filters (user request) but still drops dismissed/prep-blocked meals.
      if (!_modeAllows(meal, { ignoreUiFilters: true }) || off[meal.id] || _fillPrepBlocked(meal)) {
        try { M.setSelectionCount(tripKey, id, 0); } catch (_) { /* already gone */ }
        delete sel[id];
        try { if (_packAvailable()) _removeFromPack(meal, { silent: true }); } catch (_) { /* no pack */ }
        return;
      }
      var slotKey = meal.slot ? String(meal.slot) : '';
      if (!slotKey) return;                       // no slot to place it in
      (bySlot[slotKey] || (bySlot[slotKey] = [])).push(id);
    });

    var added = 0;
    var perDay = Number(plan.kcalPerDay) || 0;
    var days = Math.max(1, Number(plan.days) || 1);
    // The ideas a meal time may draw on, in fit order. ONE filter for both paths
    // below, so the day path cannot admit a meal the trip path would skip (a
    // dismissed recommendation, a hot meal on a cold-soak trip). Auto-fill
    // ignores UI show/cooking filters (user request).
    function bestIdeas(slot) {
      var ideas = ((slot && slot.ideas) || []).filter(function (idea) {
        var m = idea && idea.meal;
        return !!(m && !off[m.id] && _modeAllows(m, { ignoreUiFilters: true }));
      });
      // SUITABILITY is the plan's own verdict (`MealPlanner.suitabilityFor`:
      // activity, stove, temperature), decided once in the engine rather than
      // re-guessed here. The fill places only meals it says this trip can eat;
      // the full list a person browses still shows the rest, sorted last.
      var usable = ideas.filter(function (idea) { return idea.suitable !== false; });
      if (usable.length) ideas = usable;
      else {
        // NOTHING SUITABLE: an empty meal time beats a meal the trip cannot
        // prepare, so a cooking idea is the last thing the fill would place on
        // a run (see `_fillPrepBlocked`).
        var readyOnly = ideas.filter(function (idea) { return !_fillPrepBlocked(idea && idea.meal); });
        if (readyOnly.length) ideas = readyOnly;
      }
      // "ONLY FOOD THAT FITS" BINDS THE FILL TOO. The switch hides off-target
      // ideas from the list, and the fill used to place one anyway — a trip could
      // carry a meal the reader cannot see (user question 2026-12-07: "is
      // working ?"). Same exemption as the list: a recognised sweet while the
      // sweet switch is on, because "always" is the stronger promise.
      if (_fitOnly) {
        ideas = ideas.filter(function (idea) {
          var m = idea && idea.meal;
          return idea.fit !== 'stretch' || (_sweet && _isSweet(m));
        });
      }
      ideas.sort(function (a, b) { return _fitRank(a.fit) - _fitRank(b.fit); });
      // "ALWAYS INCLUDE SOMETHING SWEET" IS A PICK (user report 2026-12-03: the
      // switch was on and the fill still chose potatoes). The fill takes the
      // first idea, and this sort re-orders by fit — so the switch has to be
      // applied HERE, once, or the planner's sweet lead is undone by it.
      if (_sweet) {
        for (var sw = 0; sw < ideas.length; sw++) {
          if (ideas[sw] && ideas[sw].sweet) {
            if (sw > 0) ideas.unshift(ideas.splice(sw, 1)[0]);
            break;
          }
        }
      }
      return ideas;
    }

    // THE FILL COVERS THE WHOLE TRIP (user report 2026-12-05: "autofill didn't
    // fill it the entire trip as it should" — a two-day, 6 000 kcal trip came
    // back with three meals and 1 300 kcal, because the day-aware path was gated
    // on the "Spread meals over the trip's days" SWITCH. That switch is a VIEW:
    // it shows the split and lets the reader move servings between days. What
    // the fill writes was never the switch's business — a trip needs food for
    // every day it lasts, whether or not the split happens to be on screen.
    // `setDayServings` keeps the trip total equal to the sum of its days, so the
    // picks card still states one number per meal.
    var perDayFill = typeof M.getDayPlan === 'function' && typeof M.setDayServings === 'function';
    if (!perDayFill) {
      // A store with no day plan: the whole-trip path, unchanged.
      for (var i0 = 0; i0 < slots.length; i0++) {
        var ideas0 = bestIdeas(slots[i0]);
        var best0 = ideas0.length ? ideas0[0] : null;
        if (!best0 || !best0.meal) continue;
        var id0 = best0.meal.id;
        var slotKey0 = String((slots[i0] && slots[i0].key) || '');
        if (slotKey0 && bySlot[slotKey0] && bySlot[slotKey0].length) continue;
        if (Number(sel[id0] || 0) > 0) continue;
        M.setSelectionCount(tripKey, id0, Math.max(1, Math.round(Number(best0.servings) || 1)));
        added++;
      }
      return added;
    }

    // ── Per day, per meal time ─────────────────────────────────────────────
    //
    // The fill used to write the TRIP's total, one serving per meal time, and
    // never look at the day the plan was for: with three meals of ~380 kcal and
    // a 475 kcal day it produced 240% of the day (user: "auto fill is not working
    // as expected. it is adding too many kcals"). It now fills day by day,
    // against THAT day's target, so the picks cannot stack past the plan.
    var dayPlan = M.getDayPlan(tripKey, days) || {};
    var dayKcal = [];
    var daySlot = [];
    for (var d0 = 0; d0 < days; d0++) { dayKcal.push(0); daySlot.push({}); }
    Object.keys(dayPlan).forEach(function (id) {
      var m = _mealById(id);
      if (!m) return;
      var counts = dayPlan[id] || [];
      for (var k = 0; k < days; k++) {
        var n = Number(counts[k]) || 0;
        if (!(n > 0)) continue;
        dayKcal[k] += (Number(m.kcal) || 0) * n;
        if (m.slot) daySlot[k][String(m.slot)] = true;
      }
    });
    // PICKS THAT ARE NOT DAY-SERVED STILL FEED THE DAY (user report 2026-11-23:
    // "why autofill is adding too much? when I reset and I autofill again it
    // shows the correct amount"). A meal added from the list is a TRIP pick
    // (`setSelectionCount`), not a day serving, so `getDayPlan` knew nothing
    // about it: the fill measured an empty day and wrote a whole second day
    // beside food that was already there (3,990 kcal against a 1,200 kcal day).
    // With no day plan at all, the trip's picks ARE the day being filled — that
    // is the same list the card draws — so they are counted, and the fill only
    // tops up the deficit.
    var _anyDayServed = false;
    for (var _dd = 0; _dd < days; _dd++) { if (dayKcal[_dd] > 0) { _anyDayServed = true; break; } }
    if (!_anyDayServed) {
      Object.keys(sel).forEach(function (id) {
        var n = Number(sel[id]) || 0;
        if (!(n > 0)) return;
        var m = _mealById(id);
        if (!m) return;
        dayKcal[0] += (Number(m.kcal) || 0) * n;
        if (m.slot) daySlot[0][String(m.slot)] = true;
      });
    }
    for (var d = 0; d < days; d++) {
      for (var i = 0; i < slots.length; i++) {
        var slotKey = String((slots[i] && slots[i].key) || '');
        // This day already answers the meal time — the user's own pick, or one
        // this fill (or an earlier day's) already wrote.
        if (slotKey && daySlot[d][slotKey]) continue;
        // THE DAY IS FED: remaining meal times stay empty rather than stacking
        // a second full meal past a target this day already reached (the
        // "240% of the day" report is what stacking three meals against a small
        // target looks like). Below the target the opposite rule applies — the
        // day gets its meals, and the floor pass finishes the count.
        if (perDay > 0 && dayKcal[d] >= perDay) continue;
        var ideas = bestIdeas(slots[i]);
        if (!ideas.length) continue;
        // THE SAME MEAL FOR THIS MEAL TIME ON EVERY DAY (see the rule above):
        // the row then states the trip total and its split writes the days out
        // (4 + 4 = 8). Rotating per day made each row a single day's meal.
        var pool = ideas;
        // THE PICK THAT LANDS NEAREST THE TARGET — from ABOVE when it can, since
        // an underfed day is the worse error (user: "it is worse to not get at
        // that 100%"). Among the ideas that reach it, the LIGHTEST wins so the
        // overshoot stays small; when none reaches it, the heaviest one that
        // still fits under it wins, leaving the least to top up later.
        var pick = pool[0];
        var n = Math.max(1, Math.round(Number(pick.servings) || 1));
        var kcal = (Number(pick.meal.kcal) || 0) * n;
        if (perDay > 0) {
          var bestOver = null, bestOverKcal = Infinity, bestOverN = 1;
          var bestUnder = null, bestUnderKcal = -1, bestUnderN = 1;
          for (var pj = 0; pj < pool.length; pj++) {
            var pjN = Math.max(1, Math.round(Number(pool[pj].servings) || 1));
            var pjK = (Number(pool[pj].meal.kcal) || 0) * pjN;
            if (dayKcal[d] + pjK >= perDay) {
              if (pjK < bestOverKcal) { bestOver = pool[pj]; bestOverKcal = pjK; bestOverN = pjN; }
            } else if (pjK > bestUnderKcal) {
              bestUnder = pool[pj]; bestUnderKcal = pjK; bestUnderN = pjN;
            }
          }
          if (bestOver) { pick = bestOver; n = bestOverN; kcal = bestOverKcal; }
          else if (bestUnder) { pick = bestUnder; n = bestUnderN; kcal = bestUnderKcal; }
        }
        var already = Number((dayPlan[pick.meal.id] || [])[d]) || 0;
        M.setDayServings(tripKey, pick.meal.id, d, already + n, days);
        // Keep the local view in step, so the NEXT meal time on this day (and the
        // next day) measures the day the write just changed.
        if (!dayPlan[pick.meal.id]) dayPlan[pick.meal.id] = [];
        dayPlan[pick.meal.id][d] = already + n;
        dayKcal[d] += kcal;
        if (slotKey) daySlot[d][slotKey] = true;
        added++;
      }

      // ── THE FLOOR PASS ────────────────────────────────────────────────
      // A day that is still short of its target after its meal times are filled
      // is topped up with MORE SERVINGS of what it already holds — extra
      // portions are how a plan reaches 100% when the next whole meal would
      // blast past it. The serving that fits the remaining deficit best is
      // added first (heaviest that still fits); when none fits, the LIGHTEST
      // meal is added, which is the smallest overshoot available. That is the
      // user's rule: at least 100%, a little over is fine, under is not.
      if (perDay > 0 && dayKcal[d] < perDay) {
        var topUp = [];
        Object.keys(dayPlan).forEach(function (id) {
          var m = _mealById(id);
          var served = Number((dayPlan[id] || [])[d]) || 0;
          var k = m ? (Number(m.kcal) || 0) : 0;
          if (served > 0 && k > 0) topUp.push({ id: id, kcal: k });
        });
        // Heaviest first, so the scan below finds the biggest serving that still
        // fits under the remaining deficit.
        topUp.sort(function (a, b) { return b.kcal - a.kcal; });
        var guard = 0;
        while (topUp.length && dayKcal[d] < perDay && guard++ < 60) {
          var deficit = perDay - dayKcal[d];
          var cand = null;
          // VARIETY FIRST (user request 2026-12-10: "add variety … it is a bit
          // boring" — 13 of 21 servings were one granola bar). The top-up used
          // to restart at the heaviest serving that fits, so every extra portion
          // landed on the same meal: the list grew long before it grew varied.
          // Among the servings that fit the deficit, the one with the FEWEST so
          // far wins (heaviest as the tie-break, since this list is heaviest
          // first), so the extras spread across what the day already carries.
          var fewest = Infinity;
          for (var ti = 0; ti < topUp.length; ti++) {
            if (topUp[ti].kcal > deficit) continue;
            var servedNow = Number((dayPlan[topUp[ti].id] || [])[d]) || 0;
            if (servedNow < fewest) { cand = topUp[ti]; fewest = servedNow; }
          }
          // Nothing fits under the deficit: the LIGHTEST serving (last in the
          // heaviest-first list) is the smallest overshoot there is.
          if (!cand) cand = topUp[topUp.length - 1];
          var had = Number((dayPlan[cand.id] || [])[d]) || 0;
          M.setDayServings(tripKey, cand.id, d, had + 1, days);
          if (!dayPlan[cand.id]) dayPlan[cand.id] = [];
          dayPlan[cand.id][d] = had + 1;
          dayKcal[d] += cand.kcal;
          added++;
        }
      }
    }

    // ── SOMETHING SWEET, GUARANTEED ────────────────────────────────────
    // The switch is a PICK, not a hint (user report 2026-12-07: "not working, it
    // should add a snack or chocolate or sugary thing to the trip"). The
    // planner leads each meal time with a sweet, but the nearest-target rule
    // above re-chooses from the WHOLE pool — undoing that lead — and a trip
    // whose only sweet sits in a meal time the user had already answered got
    // none at all. So: if the finished trip holds no sweet, one serving of the
    // best sweet the plan offers is added to every day. Over the target is the
    // accepted side of that error; "always" is what the switch says.
    if (_sweet) {
      var sweetPerDay = [];
      for (var sp = 0; sp < days; sp++) sweetPerDay.push(0);
      Object.keys(dayPlan).forEach(function (id) {
        var m = _mealById(id);
        if (!m || !_isSweet(m)) return;
        for (var dq = 0; dq < days; dq++) sweetPerDay[dq] += Number((dayPlan[id] || [])[dq]) || 0;
      });
      var lacking = [];
      for (var dl = 0; dl < days; dl++) if (!(sweetPerDay[dl] > 0)) lacking.push(dl);
      if (lacking.length) {
        // THE GUARANTEE SEARCHES EVERY MEAL TIME, not the fill's narrowed pool:
        // a short outing fills from `trail` only, so a plan whose one sweet is a
        // breakfast found none and the switch that says "always" added nothing
        // (user report 2026-12-09). `bestIdeas` still applies the mode, the
        // dismissals and the fit verdict — this only widens WHERE it looks.
        var allSlots = Array.isArray(plan.slots) && plan.slots.length ? plan.slots : slots;
        var sweetIdea = null;
        for (var si = 0; si < allSlots.length && !sweetIdea; si++) {
          var sIdeas = bestIdeas(allSlots[si]);
          for (var sj = 0; sj < sIdeas.length; sj++) {
            var sm = sIdeas[sj] && sIdeas[sj].meal;
            if (sm && _isSweet(sm)) { sweetIdea = sIdeas[sj]; break; }
          }
        }
        // …AND THE TRIP'S OWN MEALS ARE THE LAST RESORT: a plan that offers no
        // sweet idea at all can still have one the trip is allowed to eat, and
        // "always" is the promise the switch makes.
        if (!sweetIdea) {
          var libMeals = [];
          try { libMeals = M.listLibrary() || []; } catch (_) { libMeals = []; }
          for (var lb = 0; lb < libMeals.length && !sweetIdea; lb++) {
            var lm = libMeals[lb];
            if (!lm || !lm.id || off[lm.id] || !_isSweet(lm)) continue;
            if (!_modeAllows(lm)) continue;
            sweetIdea = { meal: lm, servings: 1 };
          }
        }
        if (sweetIdea) {
          var sweetId = sweetIdea.meal.id;
          var sweetKcal = Number(sweetIdea.meal.kcal) || 0;
          for (var sl = 0; sl < lacking.length; sl++) {
            var sd = lacking[sl];
            var hadSweet = Number((dayPlan[sweetId] || [])[sd]) || 0;
            M.setDayServings(tripKey, sweetId, sd, hadSweet + 1, days);
            if (!dayPlan[sweetId]) dayPlan[sweetId] = [];
            dayPlan[sweetId][sd] = hadSweet + 1;
            dayKcal[sd] += sweetKcal;
          }
          added += lacking.length;
        }
      }
    }
    return added;
  }

  /**
   * Re-render just the plan's slot lists, in place.
   *
   * The filter runs on every keystroke, so a full `refresh()` would rebuild the
   * search box and drop the caret. The toolbar is OUTSIDE the container this
   * replaces (`[data-hnp-plan-body]`), which is the whole reason the split
   * exists — one delegated listener on the panel still wires every new row.
   */
  function _applyPlanFilter(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var body = slotEl.querySelector('[data-hnp-plan-body]');
    if (!body) return;
    var result = _planResult();
    if (!result || !result.plan) return;
    body.innerHTML = _slotsHtml(result.plan, _pantryNow(), _chosenNow());
  }

  /**
   * Set the cooking mode, and repaint only the lists.
   *
   * Same contract as `_setMode`: the toolbar sits outside `[data-hnp-plan-body]`
   * so its controls are not rebuilt (focus and the search caret stay put), which
   * means the pressed state is brought in line here by hand.
   */
  /** Flip one plan switch, persist the choice, sync the control in place and
   *  repaint only the lists (the toolbar stays put, like the other filters). */
  function _setPlanToggle(kind, slotEl) {
    var selFor = {
      sweet: '[data-hnp-plan-sweet]',
      fitOnly: '[data-hnp-plan-fit-only]',
      autoFillOnCreate: '[data-hnp-plan-autofill]',
      multiDay: '[data-hnp-plan-multiday]',
      resupplyPlan: '[data-hnp-plan-resupply]',
    };
    var sel = selFor[kind];
    if (!sel) return;
    var current = (kind === 'sweet') ? _sweet
      : (kind === 'fitOnly') ? _fitOnly
      : (kind === 'multiDay') ? _multiDay
      : (kind === 'resupplyPlan') ? _resupplyPlan : _autoFillOnCreate;
    var next = (current ? 'off' : 'on');
    var stored = _writePref(kind, next) === 'on';
    if (kind === 'sweet') _sweet = stored;
    else if (kind === 'fitOnly') _fitOnly = stored;
    else if (kind === 'multiDay') _multiDay = stored;
    else if (kind === 'resupplyPlan') _resupplyPlan = stored;
    else _autoFillOnCreate = stored;
    var on = (kind === 'sweet') ? _sweet
      : (kind === 'fitOnly') ? _fitOnly
      : (kind === 'multiDay') ? _multiDay
      : (kind === 'resupplyPlan') ? _resupplyPlan : _autoFillOnCreate;
    var btn = (slotEl && typeof slotEl.querySelector === 'function') ? slotEl.querySelector(sel) : null;
    if (btn) {
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      if (btn.classList && typeof btn.classList.toggle === 'function') btn.classList.toggle('is-on', on);
    }
    // THE SWEET SWITCH IS AN AUTOFILL INSTRUCTION, NOT A VIEW (user report
    // 2026-12-09: "this option should include sweet … it shouldn't change the
    // plan card"). It shapes what the next fill writes; repainting the plan body
    // here rebuilt the card the reader was working in, so the switch answers by
    // repainting nothing.
    if (kind === 'sweet') return;
    // TWO SWITCHES PAINT THE PICKS CARD, not just the idea list: the day split
    // and every resupply figure live below it. Repainting only the plan body
    // left the card stating gather lines the switch had just turned off until
    // the next full repaint (audit 2026-12-07).
    _applyPlanFilter(slotEl);
  }

  function _setFuel(value, slotEl) {
    var next = (value === 'cold' || value === 'hot' || value === 'nocook') ? value : 'any';
    _fuel = _writePref('fuel', next);
    // Same in-place contract as the source mode: the select keeps focus and its
    // own value, and only the lists are rebuilt. The dot + tint say the plan is
    // filtered whenever the mode is not Any.
    if (slotEl && typeof slotEl.querySelector === 'function') {
      var wrap = slotEl.querySelector('.hnp-plan-fuel-wrap');
      if (wrap && wrap.classList && typeof wrap.classList.toggle === 'function') {
        wrap.classList.toggle('is-filtered', _fuel !== 'any');
      }
      var sel = slotEl.querySelector('[data-hnp-plan-fuel]');
      if (sel && sel.value !== _fuel) sel.value = _fuel;
    }
    _applyPlanFilter(slotEl);
  }

  /**
   * Set the plan's idea source, and repaint only the lists.
   *
   * The toolbar sits OUTSIDE `[data-hnp-plan-body]` on purpose (repainting it
   * would drop the caret / the select's focus), so the control's own state is
   * brought in line by hand here: its selected value, and the dot + accent that
   * say the plan is filtered. Both entry points — the select and the empty
   * state's "Show all meals" — go through this, so they cannot disagree.
   */
  function _setMode(value, slotEl) {
    _mode = _writePref('mode', (value === 'myMealsOnly' || value === 'recommendations') ? value : 'blend');
    if (slotEl && typeof slotEl.querySelector === 'function') {
      var wrap = slotEl.querySelector('.hnp-plan-mode-wrap');
      if (wrap && wrap.classList && typeof wrap.classList.toggle === 'function') {
        wrap.classList.toggle('is-filtered', _mode !== 'blend');
      }
      var sel = slotEl.querySelector('[data-hnp-plan-mode]');
      if (sel && sel.value !== _mode) sel.value = _mode;
    }
    _applyPlanFilter(slotEl);
  }

  /**
   * One row's ⋯ menu — the actions that belong to THAT meal, behind one
   * disclosure.
   *
   * The list is the library now, so a row has to carry what the separate "My
   * meals" rows used to: edit and delete for the user's own meals, and “save a
   * copy” / “stop offering this” for a bundled one. They live behind ⋯ rather
   * than as four buttons per row because a 40-row list of six-button rows is a
   * wall of chrome, and Delete sitting next to Pin reads as a peer.
   *
   * The toggle is a SIBLING of `hnp-idea-main`, never a child: a button inside a
   * button is invalid, and the row's selection action must not swallow a tap on
   * the menu.
   */
  function _rowMenuHtml(meal, name) {
    var fav = _isFav(meal.id);
    var items = '<button type="button" class="hnp-menu-item" role="menuitem" data-hnp-fav="' + _esc(meal.id) + '">' +
      (fav
        ? _hnpUiIcon('star','★') + ' ' + _esc(_t('panel.hydrationNutrition.unpin', 'Unpin'))
        : _hnpUiIcon('starOff','☆') + ' ' + _esc(_t('panel.hydrationNutrition.pin', 'Pin'))) + '</button>';
    if (meal.userOwned) {
      items += '<button type="button" class="hnp-menu-item" role="menuitem" data-hnp-dup="' + _esc(meal.id) + '">' +
          _hnpUiIcon('copy','⧉') + ' ' + _esc(_t('panel.hydrationNutrition.duplicate', 'Duplicate')) + '</button>' +
        '<button type="button" class="hnp-menu-item" role="menuitem" data-hnp-edit="' + _esc(meal.id) + '">' +
          _hnpUiIcon('edit','✏️') + ' ' + _esc(_t('panel.hydrationNutrition.edit', 'Edit')) + '</button>' +
        '<button type="button" class="hnp-menu-item hnp-menu-item--danger" role="menuitem" data-hnp-del="' + _esc(meal.id) + '">' +
          _hnpUiIcon('trash','🗑️') + ' ' + _esc(_t('panel.hydrationNutrition.del', 'Delete')) + '</button>';
    } else {
      items += _ownedCopyOf(meal)
        ? '<button type="button" class="hnp-menu-item" role="menuitem" disabled>' +
          _hnpUiIcon('check','✓') + ' ' + _esc(_t('panel.hydrationNutrition.inMyMeals', 'In My meals')) + '</button>'
        : '<button type="button" class="hnp-menu-item" role="menuitem" data-hnp-save-copy="' + _esc(meal.id) + '">' +
          _hnpUiIcon('plus','＋') + ' ' + _esc(_t('panel.hydrationNutrition.saveToMyMeals', 'Save to My meals')) + '</button>';
      items += '<button type="button" class="hnp-menu-item" role="menuitem" data-hnp-dismiss="' + _esc(meal.id) + '">' +
          _hnpUiIcon('ban','🚫') + ' ' + _esc(_t('panel.hydrationNutrition.dontRecommend', 'Hide this meal')) + '</button>';
    }
    return '<span class="hnp-more hnp-idea-more">' +
      '<button type="button" class="hnp-btn hnp-btn--quiet hnp-more-toggle" data-hnp-more-toggle="1"' +
        ' aria-haspopup="true" aria-expanded="false" aria-label="' +
        _esc(_t('panel.hydrationNutrition.rowMoreAria', 'More actions for {name}').replace('{name}', name)) + '"' +
        ' title="' + _esc(_t('panel.hydrationNutrition.rowMoreAria', 'More actions for {name}').replace('{name}', name)) + '">' + _hnpUiIcon('more','⋯') + '</button>' +
      '<div class="hnp-more-list" data-hnp-more-list="1" role="menu" hidden>' + items + '</div>' +
    '</span>';
  }

  /**
   * "N recommendations hidden · Show" — the way back from "don't recommend this".
   *
   * Hiding is stored, so without this the control would be a one-way door and a
   * user who hid the whole catalogue could not put it back. It only renders when
   * something is hidden, so the normal card says nothing about it.
   */
  function _hiddenNoteHtml(hidden) {
    var ids = Object.keys(hidden || {});
    if (!ids.length) return '';
    return '<div class="hnp-hidden-note">' +
      '<span>' + _esc(_t('panel.hydrationNutrition.hiddenRecommendations', '{n} recommendations hidden')
        .replace('{n}', String(ids.length))) + '</span>' +
      '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-restore-hidden="1">' +
        _esc(_t('panel.hydrationNutrition.showHidden', 'Show')) + '</button>' +
    '</div>';
  }

  /**
   * The three slots for one day. `rotate` starts each idea list that many rows
   * in, so the day view does not print Day 1's top pick under every heading —
   * the suggestions stay the SAME ranked set, just offered in turn.
   * `dayIndex` (0-based, or null in the meal-time view) tags every add action
   * with the day it belongs to. `hidden` is the dismissal map, read once by
   * `_slotsHtml` and passed down.
   */
  /**
   * The batch-selection bar above the plan's meal rows.
   *
   * Hidden until a row's checkbox is ticked (the DOM holds the selection).
   * "Add selected" is the ＋ action applied to every ticked row; "Remove
   * selected" zeros the trip's servings for them, and is disabled while none of
   * the ticked meals is actually in the plan — a remove button with nothing to
   * remove is a control that does nothing (user request: select a few meals and
   * either add or remove them).
   */
  function _pickBarHtml() {
    return '<div class="hnp-pick-bar" data-hnp-pick-bar hidden>' +
      '<span class="hnp-pick-count" data-hnp-pick-count aria-live="polite"></span>' +
      // Select-all is the bar's own companion to the per-row boxes: after
      // ticking one row the reader can take the whole visible list (or drop it)
      // with one press instead of aiming at every 18px box in turn.
      '<button type="button" class="hnp-btn hnp-btn--quiet hnp-pick-all" data-hnp-pick-all="1">' +
        _esc(_t('panel.hydrationNutrition.pickAll', 'Select all')) + '</button>' +
      '<button type="button" class="hnp-btn hnp-btn--quiet hnp-pick-add" data-hnp-pick-add="1">' +
        _esc(_t('panel.hydrationNutrition.addSelected', 'Add selected')) + '</button>' +
      '<button type="button" class="hnp-btn hnp-btn--quiet hnp-pick-remove" data-hnp-pick-remove="1">' +
        _esc(_t('panel.hydrationNutrition.removeSelected', 'Remove selected')) + '</button>' +
      '<button type="button" class="hnp-pick-clear" data-hnp-pick-clear="1" aria-label="' +
        _esc(_t('panel.hydrationNutrition.clearSelection', 'Clear selection')) + '" title="' +
        _esc(_t('panel.hydrationNutrition.clearSelection', 'Clear selection')) + '">✕</button>' +
      '</div>';
  }

  /** The ticked meal ids, in DOM order (the plan's own order). */
  function _checkedPickIds(slotEl) {
    var ids = [];
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return ids;
    var boxes = slotEl.querySelectorAll('[data-hnp-pick]');
    for (var i = 0; i < boxes.length; i++) {
      if (!boxes[i] || !boxes[i].checked) continue;
      var id = boxes[i].getAttribute('data-hnp-pick');
      if (id) ids.push(id);
    }
    return ids;
  }

  /** Repaint the selection bar's count + Remove availability without a full re-render. */
  function _syncPickBar(slotEl) {
    if (!slotEl || typeof slotEl.querySelector !== 'function') return;
    var bar = slotEl.querySelector('[data-hnp-pick-bar]');
    var ids = _checkedPickIds(slotEl);
    if (bar) {
      bar.hidden = ids.length === 0;
      var countEl = bar.querySelector ? bar.querySelector('[data-hnp-pick-count]') : null;
      if (countEl) {
        countEl.textContent = _t('panel.hydrationNutrition.selectedCount', '{n} selected')
          .replace('{n}', String(ids.length));
      }
      // The select-all control states the NEXT press, not the current state:
      // with every row ticked its work is to drop the selection.
      var allBtn = bar.querySelector ? bar.querySelector('[data-hnp-pick-all]') : null;
      if (allBtn) {
        var boxes = slotEl.querySelectorAll('[data-hnp-pick]');
        var allChecked = boxes.length > 0;
        for (var a = 0; a < boxes.length; a++) {
          if (!boxes[a] || !boxes[a].checked) { allChecked = false; break; }
        }
        allBtn.textContent = allChecked
          ? _t('panel.hydrationNutrition.pickNone', 'Unselect all')
          : _t('panel.hydrationNutrition.pickAll', 'Select all');
      }
      var removeBtn = bar.querySelector ? bar.querySelector('[data-hnp-pick-remove]') : null;
      if (removeBtn) {
        var selected = null;
        var M = _meals();
        if (M && typeof M.getSelection === 'function') {
          try { selected = M.getSelection(_tripKey()) || {}; } catch (_) { selected = null; }
        }
        var anyPicked = false;
        if (selected) {
          for (var i = 0; i < ids.length; i++) {
            if (Number(selected[ids[i]]) > 0) { anyPicked = true; break; }
          }
        }
        removeBtn.disabled = !anyPicked;
      }
    }
    // The row reads as selected, not only its 18px box.
    if (typeof slotEl.querySelectorAll === 'function') {
      var rows = slotEl.querySelectorAll('.hnp-idea[data-hnp-meal-row]');
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        if (!row || !row.classList) continue;
        var box = row.querySelector ? row.querySelector('[data-hnp-pick]') : null;
        row.classList.toggle('is-pick-checked', !!(box && box.checked));
      }
    }
  }

  /**
   * How many kcal the user has ALREADY put in one meal time.
   *
   * The chip beside the meal time states the target; this is the other half of
   * that sentence, so "≈105 kcal" becomes "87/105 kcal" the moment a meal is
   * added and keeps up as servings are stepped (the add/step handlers refresh,
   * which rebuilds these lists through _slotsHtml).
   *
   * Measured on the per-day basis the chip prints: a 3-day trip holding three
   * breakfasts is 1 serving a day, not 300% of the target. Read-only: the store
   * owns the counts, this only sums them.
   */
  function _slotPickedKcal(slot, chosen, days) {
    var key = slot && slot.key;
    if (!key) return 0;
    var counts = chosen || {};
    var kcal = 0;
    var ids = Object.keys(counts);
    for (var j = 0; j < ids.length; j++) {
      var n = Number(counts[ids[j]]) || 0;
      if (n <= 0) continue;
      var meal = _mealById(ids[j]);
      if (!meal || meal.slot !== key) continue;
      kcal += (Number(meal.kcal) || 0) * n;
    }
    var perDay = Math.max(1, Number(days) || 1);
    if (perDay > 1) kcal = kcal / perDay;
    return Math.round(kcal);
  }

  function _slotListHtml(plan, rotate, hidden, pantry, chosen) {
    // Read once: the food cap every row is measured against (NaN when the plan
    // states none, which marks nothing).
    var _rowFoodCapKg = _foodCapKg();
    var off = hidden || {};
    var slotNames = {
      breakfast: _t('panel.hydrationNutrition.slotBreakfast', 'Breakfast'),
      trail: _t('panel.hydrationNutrition.slotTrail', 'On the trail'),
      dinner: _t('panel.hydrationNutrition.slotDinner', 'Dinner')
    };
    // Each meal time wears a glyph, the way each consumption category does:
    // "breakfast / on the trail / dinner" as three uppercase lines was the one
    // place in the panel where a section had no picture at all.
    var slotIcons = { breakfast: '🍳', trail: '🥜', dinner: '🍲' };
    var fitNames = {
      spot: _t('panel.hydrationNutrition.fitSpot', 'on target'),
      close: _t('panel.hydrationNutrition.fitClose', 'close'),
      stretch: _t('panel.hydrationNutrition.fitStretch', 'off target')
    };
    // The batch bar heads the one list of each meal time.
    var h = _pickBarHtml();
    var hotIdea = false;
    // The add controls render in BOTH states. With no trip they write to the
    // draft's "no trip yet" key — the scenario IS a trip you can pack for, which
    // is why the no-trip state has the same picks card and shopping list.
    var query = String(_planQuery || '').trim().toLowerCase();
    var filtered = !!query;
    for (var i = 0; i < plan.slots.length; i++) {
      var slot = plan.slots[i];
      var ideas = (slot.ideas || []).slice();
      // Pinned first: a favourite the user keeps choosing must not sit below
      // meals they never pick. Stable sort keeps the planner's fit order
      // within each group.
      ideas.sort(function (a, b) {
        return (_isFav(b.meal && b.meal.id) ? 1 : 0) - (_isFav(a.meal && a.meal.id) ? 1 : 0);
      });
      if (rotate && ideas.length > 1) {
        var shift = rotate % ideas.length;
        ideas = ideas.slice(shift).concat(ideas.slice(0, shift));
      }
      // The search filter runs AFTER the ranking and the rotation, so the
      // first row is still the best match of what the user asked for.
      //
      // The SOURCE MODE is independent of the search and runs on every render.
      // It used to sit inside this branch, which is how a control labelled "My
      // meals only" did nothing until the user also typed a query.
      // What this meal time still needs, computed BEFORE the filter: the fit
      // switch judges a row by the same verdict the row prints (see
      // `_rowFitBand`), so the two can never disagree.
      var slotTarget = Number(slot.kcalTarget) || 0;
      var slotPicked = _slotPickedKcal(slot, chosen, plan.days);
      // THE LIGHTEST MEAL THIS MEAL TIME CAN TAKE (user report 2026-12-14: "it is
      // not able to recommend a meal", with every slot saying "Nothing here fits").
      // `_rowFitBand` calls a meal a 'spot' only while it is no larger than the
      // gap; a gap smaller than the lightest meal makes every candidate 'close',
      // and the fit switch keeps only a 'spot' — so the slot showed an empty list
      // and no way to pick anything at all. The floor is read from the ideas the
      // mode and the search admit, so the lightest one stays offered and its row
      // states the overshoot it carries.
      var _floorKcal = 0;
      for (var fi = 0; fi < ideas.length; fi++) {
        var fm = ideas[fi] && ideas[fi].meal;
        if (!fm || off[fm.id] || !_modeAllows(fm) || !_mealMatchesQuery(fm, query)) continue;
        var fk = Number(ideas[fi].kcalTotal) || 0;
        if (fk > 0 && (!(_floorKcal > 0) || fk < _floorKcal)) _floorKcal = fk;
      }
      ideas = ideas.filter(function (idea) {
        var meal = idea && idea.meal;
        if (!meal) return false;
        // A dismissed recommendation is gone from BLEND and RECOMMENDATIONS —
        // the two modes that would have offered it. “My meals only” cannot show
        // one anyway (dismissal is only offered on bundled meals), so one check
        // here covers all three.
        if (off[meal.id]) return false;
        if (!_modeAllows(meal)) return false;
        if (!_mealMatchesQuery(meal, query)) return false;
        // "Only food that fits": the ROW's verdict against the open gap, which
        // is what the reader sees. Filtering on `idea.fit` alone let a row
        // marked "+250 over" survive the switch. A sweet option is exempt while
        // the sweet switch is on — that switch is the stronger promise.
        if (_fitOnly && _rowFitBand(idea, slotTarget, slotPicked) !== 'spot' && !(_sweet && _isSweet(meal))
          && !(_floorKcal > 0 && (Number(idea.kcalTotal) || 0) === _floorKcal)) return false;
        return true;
      });
      if (_planSort === 'kcal') {
        ideas.sort(function (a, c) { return (Number(a.kcalTotal) || 0) - (Number(c.kcalTotal) || 0); });
      } else if (_planSort === 'name') {
        ideas.sort(function (a, c) { return _mealDisplayName(a.meal).localeCompare(_mealDisplayName(c.meal)); });
      } else if (_planSort === 'lightest') {
        // The weight axis lives where a packer looks for weight: a sort. The
        // number is PER SERVING (the meal's own `grams`), not the slot's total,
        // because "what does this cost me to carry" is a property of the meal.
        ideas.sort(function (a, c) {
          return (Number(a.meal && a.meal.grams) || 0) - (Number(c.meal && c.meal.grams) || 0);
        });
      }
      // The chip answers ONE question: how much do I still have to ADD for this
      // meal time? (user request 2026-11: "those ≈105 kcal should tell the user
      // how much kcal to add … aware of the meals already added"). It used to
      // print the target alone ("≈105 kcal") or a ratio ("380/88 kcal") — both
      // make the reader subtract, and 380/88 read as a 380 kcal requirement
      // rather than an overshoot. `slotLeft` is the target MINUS what the trip
      // already holds here, on the same per-day basis the picks are counted on,
      // so an added meal moves the number the user is being told to fill.
      var slotLeft = Math.max(0, slotTarget - slotPicked);
      var slotOver = Math.max(0, slotPicked - slotTarget);
      var chipTxt = '', chipCls = '', chipTitle = '';
      if (slotTarget > 0) {
        if (slotPicked <= 0) {
          chipTxt = _t('panel.hydrationNutrition.slotAdd', 'Add ≈{kcal} kcal').replace('{kcal}', String(slotTarget));
          chipTitle = _t('panel.hydrationNutrition.slotAddAria', 'About {kcal} kcal to add for this meal time')
            .replace('{kcal}', String(slotTarget));
        } else if (slotLeft > 0) {
          chipTxt = _t('panel.hydrationNutrition.slotAdd', 'Add ≈{kcal} kcal').replace('{kcal}', String(slotLeft));
          chipTitle = _t('panel.hydrationNutrition.slotAddPickedAria', '{picked} of {target} kcal planned · about {left} kcal to add')
            .replace('{picked}', String(slotPicked)).replace('{target}', String(slotTarget)).replace('{left}', String(slotLeft));
        } else {
          chipCls = ' is-met';
          chipTxt = _t('panel.hydrationNutrition.slotMet', '✓ {picked}/{target} kcal')
            .replace('{picked}', String(slotPicked)).replace('{target}', String(slotTarget));
          chipTitle = (slotOver > 0
            ? _t('panel.hydrationNutrition.slotOverAria', '{picked} of {target} kcal planned · {over} kcal over')
            : _t('panel.hydrationNutrition.slotMetAria', '{picked} of {target} kcal planned — met'))
            .replace('{picked}', String(slotPicked)).replace('{target}', String(slotTarget)).replace('{over}', String(slotOver));
        }
      }
      // "Best fit" means best for what is STILL missing: with the gap known, the
      // default order prefers the largest meal that fits inside it, then the
      // smallest overshoot — a 520 kcal dinner should not lead a 158 kcal gap.
      if (_planSort === 'fit' && slotTarget > 0) {
        var _sortGap = Math.max(0, slotTarget - slotPicked);
        ideas.sort(function (a, c) {
          // A pinned favourite stays on top (its own sort above this one), then
          // the gap decides: this pass must not undo the pin.
          var af = _isFav(a.meal && a.meal.id) ? 0 : 1;
          var cf = _isFav(c.meal && c.meal.id) ? 0 : 1;
          if (af !== cf) return af - cf;
          // THE ENGINE'S SUITABILITY OUTRANKS THE OVERSHOOT. Sorting on the gap
          // alone put a hot meal ahead of a shelf meal on a run because it
          // landed closer to the target, so the plan led with food the trip
          // cannot cook (user: "if running or cycling I'm not expected to cook
          // or even soak too much"). Unsuitable rows keep the back of the list,
          // exactly where `rankIdeas` put them, while still stating their own
          // fit — nothing is hidden by this.
          var as = a.suitable === false ? 1 : 0;
          var cs = c.suitable === false ? 1 : 0;
          if (as !== cs) return as - cs;
          var ak = Number(a.kcalTotal) || 0, ck = Number(c.kcalTotal) || 0;
          var ao = Math.max(0, ak - _sortGap), co = Math.max(0, ck - _sortGap);
          if (ao !== co) return ao - co;
          return ck - ak;
        });
      }
      // "Always include something sweet": after every filter and sort, ONE
      // sweet idea is guaranteed at the top of the list — the visible sweet
      // when one survived, otherwise the best-ranked sweet the slot has (the
      // fit filter is deliberately bypassed here; the switch says "always").
      // It also means a slot with sweets never opens on a purely savoury list.
      if (_sweet) {
        var sweetIdea = null;
        for (var sw = 0; sw < ideas.length; sw++) { if (_isSweet(ideas[sw].meal)) { sweetIdea = ideas[sw]; break; } }
        if (!sweetIdea) {
          var pool = slot.ideas || [];
          var bestRank = 9;
          for (var sp = 0; sp < pool.length; sp++) {
            var pIdea = pool[sp];
            var pMeal = pIdea && pIdea.meal;
            if (!pMeal || off[pMeal.id] || !_modeAllows(pMeal) || !_isSweet(pMeal)) continue;
            var rank = _fitRank(pIdea.fit);
            if (rank < bestRank) { bestRank = rank; sweetIdea = pIdea; }
          }
        }
        if (sweetIdea) {
          ideas = ideas.filter(function (x) { return x !== sweetIdea; });
          ideas.unshift(sweetIdea);
        }
      }
      h += '<div class="hnp-slot"><div class="hnp-slot-head">' +
        '<span class="hnp-slot-ico" aria-hidden="true">' + _esc(slotIcons[slot.key] || '🍽️') + '</span>' +
        '<span class="hnp-slot-name">' + _esc(slotNames[slot.key] || slot.key) + '</span>' +
        // No target to print when nothing computed one (the fallback list for a
        // planner that failed): "≈0 kcal" would be a target, and a wrong one.
        (chipTxt
          ? '<span class="hnp-slot-target' + chipCls + '"' +
              (chipTitle ? ' title="' + _esc(chipTitle) + '"' : '') + '>' + _esc(chipTxt) + '</span>'
          : '') +
        '</div>';
      if (!ideas.length) {
        // Name the filter that emptied the slot. "Nothing in your library for
        // this slot yet" is wrong when the library HAS meals and the source
        // mode excluded them.
        var emptyCopy = filtered
          ? _t('panel.hydrationNutrition.planNoMatch', 'No meals match this search.')
          : (_fuel === 'cold'
            ? _t('panel.hydrationNutrition.planNoCold', 'No cold-soak meals for this meal time — switch to Hot or Any.')
            : (_fuel === 'hot'
              ? _t('panel.hydrationNutrition.planNoHot', 'No hot meals for this meal time — switch to Cold soak or Any.')
              : (_mode === 'myMealsOnly'
                ? _t('panel.hydrationNutrition.planNoOwnMeals', 'No meals of your own for this meal time yet.')
                : (_mode === 'recommendations'
                  ? _t('panel.hydrationNutrition.planNoRecommendations', 'No recommendations left for this meal time.')
                  : _t('panel.hydrationNutrition.slotNoIdeas', 'Nothing in your library for this slot yet.')))));
        // "Only food that fits" can empty a meal time by itself, so it gets its
        // own way out: the switch sits above the list and is easy to miss, and
        // the old sentence only told the reader to go find it. Same shape as the
        // source mode's empty state — one tap back to the whole list.
        if (_fitOnly && !filtered) {
          h += '<div class="hnp-empty hnp-empty--cta">' +
            '<span>' + _esc(_t('panel.hydrationNutrition.planNoFit', 'Nothing here fits what this meal time still needs.')) + '</span>' +
            '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-fit-reset="1">' +
              _esc(_t('panel.hydrationNutrition.showAllMeals', 'Show all meals')) + '</button>' +
            '</div>';
        } else {
          h += '<div class="hnp-empty">' + _esc(emptyCopy) + '</div>';
        }
      } else {
        h += '<div class="hnp-ideas' + (_viewMode === 'grid' ? ' hnp-ideas--grid' : '') + '">';
        for (var j = 0; j < ideas.length; j++) {
          var idea = ideas[j];
          var meal = idea.meal;
          var name = _mealName(meal);
          if (idea.needsFuel) hotIdea = true;
          var servingsTxt = idea.servings > 1
            ? idea.servings + '× ' + _t('panel.hydrationNutrition.servings', 'servings')
            : _t('panel.hydrationNutrition.oneServing', '1 serving');
          // Two distinct actions in one row, as siblings (a button inside a
          // button is invalid): the meal itself SELECTS it into the details
          // pane, the ＋ quick-adds it to this trip.
          // ONE row type for the whole library — a bundled recommendation and
          // a meal the user wrote are the same entry, differing only in which
          // actions they own. The grams are here because the library row used
          // to carry them and weight is how a packer judges a meal; the origin
          // badge is here so "Blend" can never be mistaken for "all mine".
          // BOTH numbers on this line are for the SERVINGS the slot needs, i.e.
          // the same basis as `idea.kcalTotal`. The row is what you would add, so
          // a per-serving weight beside a multiplied calorie figure read as
          // "2480 kcal, 240 g" for a meal that is 620 kcal alone — two different
          // units on one line, and no way to tell which was which.
          var gramsTxt = Math.round((Number(meal.grams) || 0) * (Number(idea.servings) || 1));
          // ALREADY PICKED: without this the row is identical before and after a
          // tap, so "did that work?" and "am I about to double it?" had no answer
          // in the plan (the count lived in a different card).
          var picked = Math.max(0, Math.round(Number((chosen || {})[meal.id]) || 0));
          // PANTRY READINESS: the one question a meal list cannot answer from
          // calories — can I make this from what I already have?
          var stock = _mealPantry(meal, pantry);
          var pantryNote = '';
          var ingredientReady = false;
          if (stock.total > 0) {
            var pantryTxt = stock.missing === 0
              ? _t('panel.hydrationNutrition.allInPantry', 'All in your cupboard')
              : _t('panel.hydrationNutrition.toBuy', '{n} to buy').replace('{n}', String(stock.missing));
            pantryNote = pantryTxt;
            ingredientReady = stock.missing === 0;
            // NO PANTRY CHIP ON THE ROW, in any state (user request: remove the
            // "4 to buy" chip). The count is not lost: the 🛒 badge above the
            // name carries it in its `title`, and the row button's accessible
            // name states it outright, so a row still says how much of it is
            // missing without a pill competing with the controls that CHOOSE
            // the meal. The details pane still states it once, with room to.
          }
          // HOT or COLD, on every row and never by colour alone: the word says
          // which way it is cooked, and the glyph reads first. This is the fact
          // the cooking-mode filter above is filtering on, so a filtered list
          // still shows what it kept.
          var isHot = meal.kind === 'hot';
          var cookLabel = isHot
            ? _t('panel.hydrationNutrition.kindShortHot', 'Hot')
            : (meal.kind === 'nocook'
              ? _t('panel.hydrationNutrition.kindShortNocook', 'No cook')
              : _t('panel.hydrationNutrition.kindShortCold', 'Cold soak'));
          // ONE builder for the row and the details pane (`_cookChipHtml`), so
          // "Hot" is the same word, icon and tint on both surfaces.
          var cookChip = _cookChipHtml(meal.kind);
          // HOW MUCH WATER THIS SERVING TAKES (user request 2026-12-13:
          // "mention how much water we need"). A row that only said "Hot" left
          // the reader to guess whether the meal wanted a splash or half a
          // litre — and the trip's water plan already prices exactly this
          // figure. It is asked from its ONE owner (`MealPlanner.mealWaterMl`:
          // the meal's own amount when it has one, else the kind's default), so
          // the row and the plan cannot disagree. A no-cook meal needs none and
          // draws no chip.
          var waterMl = 0;
          try {
            var _mpWater = _planner();
            if (_mpWater && typeof _mpWater.mealWaterMl === 'function') {
              waterMl = Math.max(0, Math.round(Number(_mpWater.mealWaterMl(meal)) || 0));
            }
          } catch (_) { waterMl = 0; }
          var waterChip = waterMl > 0
            ? '<span class="hnp-idea-water" title="' + _esc(_t('panel.hydrationNutrition.rowWaterTitle',
              'Water this one serving takes to make')) + '"><span aria-hidden="true">💧</span> ' +
              _esc(_t('panel.hydrationNutrition.rowWater', '{ml} ml water').replace('{ml}', String(waterMl))) +
              '</span>'
            : '';
          // Built first, escaped ONCE: an attribute is text, so the pieces are
          // joined as plain strings and the whole label goes through `_esc`.
          var detailAria = _t('panel.hydrationNutrition.detailsAria', 'Show details for {name}').replace('{name}', name) +
            ' · ' + cookLabel +
            // The wand that marks a suggestion is a picture, so the word it
            // stands for lives in the accessible name: a row's origin is a
            // fact about the row, and "no badge" must never be the only way to
            // learn that a meal was not yours (user request: the pill became
            // the ✨ the plan rows already use).
            (meal.userOwned ? '' : ' · ' + _t('panel.hydrationNutrition.recommended', 'Recommended by the plan')) +
            (picked ? ' · ' + _t('panel.hydrationNutrition.inTripAria', '{n} in this trip').replace('{n}', String(picked)) : '') +
            (stock.total > 0 ? ' · ' + (stock.missing === 0
              ? _t('panel.hydrationNutrition.allInPantry', 'All in your cupboard')
              : _t('panel.hydrationNutrition.toBuy', '{n} to buy').replace('{n}', String(stock.missing))) : '');
          // WHETHER THIS ROW OVERFILLS (user request 2026-11: how much to add,
          // "without over-adding"). The planner's fit compares a meal with the
          // WHOLE slot target, so on a half-fed slot every row said the same
          // "off target" and none said what it would cost beyond the gap. With
          // the head's gap known, the row states it: "fits" inside the gap, or
          // "+275 over" — and a full slot marks the row "extra".
          // The band comes from `_rowFitBand` — the same call the fit switch
          // filters on, so a hidden row is never one the list would have shown
          // as fitting and a kept row is never one it marks over.
          var rowBand = _rowFitBand(idea, slotTarget, slotPicked);
          var _rowGap = slotTarget - slotPicked;
          var _rowKcal = Number(idea.kcalTotal) || 0;
          var rowFitCls = idea.fit;
          var rowFitTxt = fitNames[idea.fit] || '';
          if (slotTarget > 0) {
            if (rowBand === 'extra') {
              rowFitCls = 'close';
              rowFitTxt = _t('panel.hydrationNutrition.fitExtra', 'extra');
            } else if (rowBand === 'spot') {
              rowFitCls = 'spot';
              rowFitTxt = _t('panel.hydrationNutrition.fitFits', 'fits');
            } else {
              rowFitCls = rowBand;
              rowFitTxt = _t('panel.hydrationNutrition.fitOver', '+{n} over')
                .replace('{n}', String(Math.round(_rowKcal - _rowGap)));
            }
          }
          h += '<div class="hnp-idea' + (_selectedMealId === meal.id ? ' is-selected' : '') +
              (meal.userOwned ? ' is-own' : '') + (picked ? ' is-picked' : '') +
              // A DAY-GROUPED row renders no pick/icon/cart group, so its
              // columns 1-3 are empty: the name must take them (`.is-day` in
              // the CSS) instead of starting at column 4 past a hole.
              '" data-hnp-meal-row="' + _esc(meal.id) + '"' + (picked ? ' data-hnp-picked="' + picked + '"' : '') + '>' +
            // TWO lines: the row itself (select, quick-add, ⋯) and the meta
            // line under it. The meta line sits OUTSIDE the select button
            // because it is its own action — a button inside the row button
            // would nest two actions in one tap.
              '<div class="hnp-idea-row">' +
                // One box per ROW, for acting on several meals at once. It is a
                // real checkbox (keyboard + AT native) and states the meal it
                // selects; the label supplies the 44px-high hit area without
                // widening the row.
'<label class="hnp-idea-pick" title="' + _esc(_t('panel.hydrationNutrition.selectMeal', 'Select {name}').replace('{name}', name)) + '">' +
                      '<input type="checkbox" data-hnp-pick="' + _esc(meal.id) + '" aria-label="' +
                        _esc(_t('panel.hydrationNutrition.selectMeal', 'Select {name}').replace('{name}', name)) + '">' +
                    '</label>' +
                    // Meal icon + pantry (shopping cart) badge sit OUTSIDE the
                    // name button so the whole left group reads as ONE visual
                    // unit: checkbox → icon → cart → name.
                    '<span class="hnp-idea-ico" aria-hidden="true">' + _esc(meal.icon || '🍽️') + '</span>' +
                    // ONE glyph: the tick that marks it ready is the CSS
                    // overlay, so the two never drift apart at another size.
                    // The cart is a DOOR now (user request: "tapping here should
                    // open the shopping list tab"): it states the same title and
                    // opens the list it measures instead of being decoration.
                    '<button type="button" class="hnp-idea-cart' + (ingredientReady ? ' is-ready' : '') + '"' +
                      ' title="' + _esc(pantryNote || '') + '"' +
                      ' data-hnp-open-shop="1"' +
                      ' aria-label="' + _esc(pantryNote
                        ? _t('panel.hydrationNutrition.openShopAria', 'Open the shopping list · {note}').replace('{note}', pantryNote)
                        : _t('panel.hydrationNutrition.openShop', 'Open the shopping list')) + '">' + _hnpUiIcon('cart','🛒') +
                      // NO COUNT ON THE GLYPH (user request 2026-12-07: "hide
                      // <span class=\"hnp-idea-cart-n\">3</span>"). The count is
                      // not lost: the title and the accessible name still state
                      // "3 to buy", and the details pane says it once with room.
                    '</button>' +
                '<button type="button" class="hnp-idea-main" data-hnp-select="' + _esc(meal.id) + '"' +
                  ' data-hnp-sel-key="idea:' + _esc(meal.id) + '"' +
                  // The accessible name carries the states a screen reader would
                  // otherwise have to infer from three separate spans.
                  ' aria-label="' + _esc(detailAria) + '">' +
                  '<span class="hnp-idea-copy">' +
                  '<span class="hnp-idea-name">' + (_isFav(meal.id) ? '<span class="hnp-idea-star" aria-hidden="true">★</span>' : '') + _esc(name) +
                    // EVERY row says where it came from: a suggestion used to be
                    // identified only by the ABSENCE of "Mine", which reads as
                    // "unknown" in Blend; then by a "Recommended" pill, which
                    // took as much width as a word and carried its own amber
                    // frame into a facts line that already has one. It is the
                    // SAME ✨ the plan's own rows wear for "the planner decided
                    // this" (user request), so one glyph means one thing on
                    // every row of this panel.
                    (meal.userOwned
                      ? '<span class="hnp-idea-own">' + _esc(_t('panel.hydrationNutrition.mine', 'Mine')) + '</span>'
                      : '<span class="hnp-row-wand" role="img" aria-label="' +
                          _esc(_t('panel.hydrationNutrition.recommended', 'Recommended by the plan')) + '" title="' +
                          _esc(_t('panel.hydrationNutrition.recommended', 'Recommended by the plan')) + '">\u2728</span>') +
                  '</span>' +
                '</span>' +
              '</button>' +
              '<button type="button" class="hnp-idea-add"' +
                ' data-hnp-add="' + _esc(meal.id) + '"' +
                ' title="' + _esc(_t('panel.hydrationNutrition.addAria', 'Add {name} to this trip').replace('{name}', name)) + '"' +
                ' aria-label="' + _esc(_t('panel.hydrationNutrition.addAria', 'Add {name} to this trip').replace('{name}', name)) + '">＋</button>' +
              _rowMenuHtml(meal, name) +
              // The facts line is part of the ROW (user request: it read as a
              // detached paragraph). Every fact is ONE pill in it — the calories
              // and servings share the first pill (same basis, same number line),
              // then the picked count, the cooking mode, the pantry state and the
              // fit verdict. The line WRAPS, so a narrow card moves the last pills
              // to a second row instead of cutting them off.
              //
              // The weight band and the traits are NOT here (user request: they
              // could go): they are the details pane's subject, and a row with
              // six pills had stopped reading as a choice between meals.
              // The facts line is part of the ROW (user request: it read as a
              // detached paragraph). Every fact is ONE pill in it — the calories
              // and servings share the first pill (same basis, same number line),
              // then the picked count, the cooking mode, the pantry state and the
              // fit verdict. The line WRAPS, so a narrow card moves the last pills
              // to a second row instead of cutting them off.
              //
              // The whole meta line is ALSO a door into the meal's detail pane
              // (user request: the facts line should open the same detail view as
              // the row's name button): a transparent hit area OUTSIDE the
              // select button, so neither control nests inside the other.
              '<div class="hnp-idea-meta hnp-idea-cta"' +
                ' data-hnp-meal-row-id="' + _esc(meal.id) + '"' +
                ' aria-label="' + _esc(_t('panel.hydrationNutrition.detailsAria', 'Show details for {name}').replace('{name}', name)) + '"' +
                ' tabindex="0" role="button">' +
                '<span class="hnp-idea-amt">' + idea.kcalTotal + ' kcal · ' + gramsTxt + ' g · ' + _esc(servingsTxt) + '</span>' +
                // The row that would put the bag over the limit says so here, so
                // the cap is visible before the meal is picked.
                ((_rowFoodCapKg > 0 && gramsTxt > _rowFoodCapKg * 1000)
                  ? '<span class="hnp-row-limit" title="' + _esc(_t('panel.hydrationNutrition.rowOverFoodCap',
                      'This meal is {kg} kg in this trip — over the {cap} kg food carry limit')
                      .split('{kg}').join(_fmtRowWeight(gramsTxt).replace(/ kg$| g$/, ''))
                      .split('{cap}').join(String(Math.round(_rowFoodCapKg * 100) / 100))) + '">⚠ ' + _esc(_fmtRowWeight(gramsTxt)) + '</span>'
                  : '') +
                (picked
                  ? '<span class="hnp-idea-picked">' + _esc(_t('panel.hydrationNutrition.inTrip', '{n} in trip').replace('{n}', String(picked))) + '</span>'
                  : '') +
                cookChip +
                waterChip +
                '<span class="hnp-fit ' + _fitClass(rowFitCls) + '">' + _esc(rowFitTxt) + '</span>' +
              '</div>' +
            '</div>' +
            '</div>';
        }
        h += '</div>';
      }
      h += '</div>';
    }
    // The note states a fact about the PACK (no stove), so an explicit Stove
    // scope answers it: telling a trip that chose to cook that it has no stove
    // contradicts the control two rows above (user report 2026-12-07).
    if (hotIdea && _fuel !== 'hot') {
      h += '<div class="hnp-note">' + _esc(_t('panel.hydrationNutrition.fuelNote', 'Hot meals need a stove and fuel. A day trip’s pack leaves both out, so treat these as a shopping list, not a suggestion.')) + '</div>';
    }
    return h;
  }

  /**
   * How much meal state this trip owns — its picks, its shelf and its buy
   * list. The clear action empties all three at once, so it is only offered
   * when the count is above zero: a "clear" button with nothing to clear is
   * a control that does nothing.
   */
  function _tripMealCount() {
    var M = _meals();
    if (!M) return 0;
    var key = _tripKey();
    var count = 0;
    var add = function (fn) {
      if (typeof fn !== 'function') return;
      try {
        var bag = fn.call(M, key);
        if (bag && typeof bag === 'object') count += Object.keys(bag).length;
      } catch (_) { /* a missing bucket is not a count */ }
    };
    add(M.getSelection);
    add(M.getPantry);
    return count;
  }

  /**
   * The trip's own "start over": ONE button for the three things a trip owns
   * (its picks, its shelf, its buy list). It lives at the BOTTOM of this
   * card, next to the things it clears, instead of behind a ⋯ glyph in the
   * hero — a destructive action that empties a whole trip should be where
   * its effect is, and it asks for confirmation first (see the click
   * handler).
   */
  /**
   * The picks card's FOOTER: the two actions that finish the job — put every
   * picked meal in the pack, and start the list over.
   *
   * Both moved here from the old mixed action row (user request): they act on
   * the WHOLE list, so they read at its end, under the rows they apply to.
   * Auto-fill left this strip — it now sits in the control bar under the card
   * head, beside the mode that decides what a filled day means.
   */
  /**
   * The meals that are IN the pack but whose ingredients are not all bought.
   *
   * The row's green/grey dot already states this per meal; the footer states it
   * once for the list (user request: "at the footer add a note saying if some
   * elements are added but some ingredients are missing"). A meal with no
   * ingredient lines makes no claim, and a meal that is not in the pack is not
   * a warning — the pack is what carries a shopping gap onto the trail.
   */
  function _packedShortMeals() {
    var out = [];
    try {
      var M = _meals();
      var chosen = M ? (M.getSelection(_tripKey()) || {}) : {};
      var pantry = _pantryNow();
      for (var id in chosen) {
        if (!Object.prototype.hasOwnProperty.call(chosen, id)) continue;
        if (!(Number(chosen[id]) > 0)) continue;
        var meal = _mealById(id);
        if (!meal || !_packHasMeal(_mealName(meal))) continue;
        var stock = _mealPantry(meal, pantry);
        if (stock.total > 0 && stock.missing > 0) out.push({ id: id, missing: stock.missing });
      }
    } catch (_) { return []; }
    return out;
  }

  /** The ONE note a packed-but-uncookable trip raises, at the foot of the meals
   *  section it describes. A meal outside the pack raises nothing. */
  function _packShortWarnHtml() {
    // No gear manager, no pack: the note is about meals the PACK carries, so
    // with the plugin off there is nothing for it to be true about.
    if (!_packAvailable()) return '';
    var shortMeals = _packedShortMeals();
    if (!shortMeals.length) return '';
    return '<div class="hnp-chosen-warn" role="status" data-hnp-tab="shop" style="cursor:pointer">' +
      '<span aria-hidden="true">🛒</span> ' +
      _esc(_t('panel.hydrationNutrition.packShortWarn', '{n} of your packed meals still need ingredients — see the shopping list.')
        .replace('{n}', String(shortMeals.length))) +
    '</div>';
  }


  /**
   * The card's control bar, directly under its head: "Auto-fill the day" at the
   * right edge (user request — the fill belongs under the header).
   *
   * It once shared the line with the pack-sync chip; that chip moved into the
   * gear foot, where the state it governs is stated, so this bar is one control
   * now and the fill reads as an action on the card's head rather than as one
   * half of a switch pair.
   */
  function _planBarHtml(plan) {
    var canFill = !!(plan && plan.slots && plan.slots.length);
    // THE NOUN FOLLOWS THE SURFACE. On the dashboard there is no trip: the card
    // says "In this scenario" and the rows say "What this scenario carries", so
    // a button promising to fill "the trip" named something the reader has not
    // made (audit 2026-12-07). The action is the same; the subject is not.
    var simSurface = _dashboardSurface();
    var fillLabel = simSurface
      ? _t('panel.hydrationNutrition.autoFillAriaSim', 'Add the best meals for every day of this scenario')
      : _t('panel.hydrationNutrition.autoFillAria', 'Add the best meal for each meal time');
    var open = '<div class="hnp-plan-bar">';
    var bar = open;
    // The mode belongs to the GEAR PACK (`htfp_pack_mode`), not to a trip, so
    // every surface that states the pack's rows states the switch beside them —
    // including the dashboard's planner, which was the one place it never
    // appeared (user request: "we still need this in the dashboard → meal
    // planner panel").
    // Always show the auto-fill button (user request).
    // The visible word says WHAT it fills (user: "the auto fill button is now
    // not clear what it does — does it add meals to the trip or to the pack?"):
    // it writes the TRIP's picks, one serving per meal time. Purple, because
    // it is the plan's own recommendation doing the writing (user request).
    bar += '<button type="button" class="hnp-btn hnp-btn--quiet hnp-autofill hnp-autofill--plan" data-hnp-autofill="1"' +
      (canFill ? '' : ' disabled') +
      ' title="' + _esc(fillLabel) + '" aria-label="' + _esc(fillLabel) + '">' +
      '<span aria-hidden="true">✨</span> ' + _esc(simSurface
        ? _t('panel.hydrationNutrition.autoFillSim', 'Auto-fill the scenario')
        : _t('panel.hydrationNutrition.autoFill', 'Auto-fill the trip')) +
    '</button>';
    // Reset closes the row (user request): the fill leads on the left and the
    // action that empties the trip sits at the FAR RIGHT — the same two actions
    // the picks card's footer used to carry, now on the one line under its head.
    bar += '<button type="button" class="hnp-btn hnp-btn--quiet hnp-chosen-clear" data-hnp-clear="1">' +
      '<span aria-hidden="true">' + _hnpUiIcon('trash', '🧹') + '</span> ' + _esc(_t('panel.hydrationNutrition.clearTrip', 'Reset')) +
    '</button>';
    // NO "Recalculate plan" ON THIS LINE (user request 2026-11-23: "hide …
    // Recalculate plan"). The act itself still exists — a frozen trip can take
    // corrected engine numbers through `recalculateTripPlan` — but the card's
    // one control line carries the actions on the trip's picks (fill / reset)
    // and nothing else, so the button is simply not rendered.
    // The sync switch is NOT here (user request: "the Pack sync should be part
    // of the gear foot … let's move it there"). It belongs to the gear pack,
    // and the sheet's footer strip is the one place that states the pack's
    // state on every tab — `_gearFootHtml` paints it beside that state. The
    // dashboard is unaffected: it renders no strip at all, which is what its
    // "no pack in the sandbox" rule already asked for.
    // CLOSED here, not left to the caller: an unclosed wrapper made the LANE
    // open — the meals section, the carried-consumables section and the footer
    // all became flex children of this bar (MEASURED in the served panel: the
    // bar was 391px tall and the pack section sat 207px wide beside a 397px
    // meals section). No control, no bar: an empty one would still draw its
    // 10px margin over the card body.
    return bar === open ? '' : bar + '</div>';
  }

  /**
   * The MEALS half of "On this trip": a section head (label + count) over the
   * rows the reader already had, so the consumables section below reads as a
   * sibling rather than as a card pasted under them (user: "we just need a
   * section so we separate them from the meals … we treat them in a uniform
   * way"). Both sections use the same `.hnp-sec` frame and the same row.
   */
  function _mealsSectionHtml(inner, count, units) {
    return '<div class="hnp-sec hnp-sec--meals" data-hnp-sec="meals">'
      + '<div class="hnp-sec-head">'
      + '<span class="hnp-sec-ico" aria-hidden="true">🍱</span>'
      + '<span class="hnp-sec-label">' + _esc(_t('panel.hydrationNutrition.mealsSecTitle', 'Meals')) + '</span>'
      // THE COUNT IS PORTIONS, NOT PICKS (user request 2026-12-12: "Meals should
      // count the total of meals, including the units"). A day of two flapjacks
      // and one porridge is three things to carry, not two lines — the row's own
      // stepper is what the figure follows.
      + '<span class="hnp-sec-count">' + Number(units || count || 0) + '</span>'
      // NO over-the-cap chip here (user request 2026-12-07: "per-meal hint"):
      // the section's figure said the bag was over but not WHICH meal put it
      // there, and the reader had to open rows to find out. The meal's own pane
      // states it (`_detailHtml`), on the meal they can actually change.
      + '</div>'
      + inner
      // The meals a PACKED trip cannot cook yet: one note, at the foot of the
      // section whose rows it describes (user request: "move … at the footer of
      // hnp-sec--meals").
      + _packShortWarnHtml()
      + '</div>';
  }

  /**
   * The water half of the day's coverage — the same bar as the calories, for the
   * number that leads the trip (user request: "maybe let's have another progress
   * bar with the water").
   *
   * It measures the water the ROWS carry against the water the PLAN recommends,
   * so a MANUAL trip whose amounts were tuned below the recommendation shows the
   * shortfall instead of a second copy of the figure in the section head. The
   * chip still states the litres; the bar states the proportion.
   */
  function _waterProgressHtml() {
    try {
      var recRows = _derivedPackRows() || [];
      var target = 0;
      for (var r = 0; r < recRows.length; r++) {
        if (recRows[r] && String(recRows[r]._hydKey || '') === 'water') { target = _rowAmount(recRows[r]); break; }
      }
      var carried = target;
      if (_packAdjust.water != null) carried = Number(_packAdjust.water) || 0;
      if (!(target > 0) || !(carried > 0)) return '';
      var pct = Math.round((carried / target) * 100);
      var fill = Math.max(0, Math.min(100, pct));
      var tone = pct >= 100 ? ' is-full' : (pct >= 60 ? '' : ' is-low');
      return '<div class="hnp-progress hnp-progress--water' + tone + '" role="img" aria-label="' +
          _esc(_t('panel.hydrationNutrition.waterCoverageAria', '{pct}% of the recommended water carried').replace('{pct}', String(pct))) + '">' +
          '<span class="hnp-progress-fill" style="--hnp-pct:' + fill + '%"></span>' +
        '</div>' +
        '<div class="hnp-progress-meta hnp-progress-meta--water">' +
          '<span class="hnp-progress-pct">' + _esc(Number(carried).toFixed(1)) + ' L</span>' +
          '<span class="hnp-progress-label">' + _esc(_t('panel.hydrationNutrition.waterOfPlan', 'of {target} L planned').replace('{target}', Number(target).toFixed(1))) + '</span>' +
        '</div>';
    } catch (_) { /* no plan rows → no water bar */ }
    return '';
  }

  /**
   * Plan target and what the bag actually holds, summed over the derived rows of
   * the given `_hydKey`s.
   *
   * The PET'S rows are part of the trip's water and food (user report
   * 2026-11-22: "it should count the pet water and pet food"): the bar measured
   * only the human bottle, so a trip carrying 0.9 L for the walker and 0.2 L for
   * the dog read "0.9 L of 0.9 L planned" and the pet's food was not part of the
   * day's energy at all. `_packAdjust` keys match `_hydKey`, so a stepped row is
   * counted at the person's figure, exactly like the row itself states.
   */
  function _coverageSum(rows, keys) {
    var out = { target: 0, carried: 0 };
    for (var i = 0; i < rows.length; i++) {
      var key = String((rows[i] && rows[i]._hydKey) || '');
      if (keys.indexOf(key) < 0) continue;
      var amount = _rowAmount(rows[i]);
      // A derived row with no stepper (cook water) states its own litres.
      if (amount == null) amount = Number(rows[i] && rows[i].weight) / 1000 || 0;
      amount = Number(amount) || 0;
      out.target += amount;
      out.carried += (_packAdjust[key] != null) ? (Number(_packAdjust[key]) || 0) : amount;
    }
    return out;
  }

  /**
   * One consolidated coverage block: the calorie bar leads (it is the day's
   * headline coverage figure), and water rides beside it as a stat line — not
   * a second bar fighting for attention. The two numbers answer the same
   * question ("how much of the day do we have?") in one frame instead of two
   * competing progress tracks.
   */
  /**
   * WHERE THE TRIP RE-SUPPLIES, as marks on the coverage bars (user instruction
   * 2026-12-07: "if resupply is needed, modify the progressbar adding some kind
   * of visual indicator with a tooltip").
   *
   * The position is the engine's own boundary rule, not a second derivation:
   * the user's tagged stops carry their fractions, and a plan that split the
   * trip itself used `bi / numLegs` even legs. Each mark is a tooltip, and the
   * bars' accessible names state the count (the marks themselves are hidden
   * from assistive tech — a mark is a shape, not a second control).
   */
  /**
   * IS THERE FOOD IN THE BAG TO SPLIT?
   *
   * The engine states a food REQUIREMENT for any trip (calories ÷ density), so
   * its resupply legs overflow even when the reader has picked nothing: the
   * meals bar read 0% of the trip with a food stop and a gather line beside it
   * (user report 2026-12-07: "if food is 0 why are we showing the resupply
   * marker"). A carry limit is about what is CARRIED, so with no food picked
   * there is nothing that can exceed it. Unanswerable reads as carried — a
   * renderer must not hide advice on a missing plan.
   */
  function _foodIsCarried() {
    try {
      var result = _planResult();
      var chosen = result && result.plan && result.plan.chosen;
      if (!chosen) return true;
      return (Number(chosen.kcalPerDay) || 0) > 0;
    } catch (_) { return true; }
  }

  /** THE TRIP'S BOUNDARIES, in the engine's own rule: the user's tagged stops
   *  when there are any, else `j / numLegs` even legs. Every leg spans two
   *  consecutive boundaries, and `bounds[last]` is the trip's own end. One
   *  builder, because the marks and the gather band must sit in the same legs. */
  function _resupplyBounds(res) {
    var tagged = Array.isArray(res.stops) ? res.stops : [];
    var legCount = Math.max(1, Math.round(Number(res.numLegs) || 0) || 1);
    var bounds = [0];
    var labels = [null];
    for (var t = 0; t < tagged.length; t++) {
      var tf = Number(tagged[t] && tagged[t].fraction);
      if (!isFinite(tf) || tf <= 0 || tf >= 1) continue;
      if (tf <= bounds[bounds.length - 1]) continue;
      bounds.push(tf);
      labels.push(tagged[t]);
    }
    if (bounds.length < 2) {
      for (var bj = 1; bj < legCount; bj++) { bounds.push(bj / legCount); labels.push(null); }
    }
    bounds.push(1);
    labels.push(null);
    return { bounds: bounds, labels: labels, legCount: bounds.length - 1 };
  }

  function _resupplyStops(scen, kind) {
    var res = scen && scen.resupply;
    if (!res) return [];
    if (kind === 'food' && !_foodIsCarried()) return [];
    var bset = _resupplyBounds(res);
    var bounds = bset.bounds;
    var labels = bset.labels;
    var legCount = bset.legCount;

    // FOOD AND WATER RUN OUT AT DIFFERENT POINTS — a food cap is KILOGRAMS, a
    // water cap is LITRES — so each bar marks its OWN resource (user instruction
    // 2026-12-07: "resupply meals depends on the kgs … it is independent from
    // the water resupply"). A leg's shortfall is where that resource has to be
    // gathered, and it is gathered at the stop the leg ENDS at.
    //
    // The SHORTFALL LIST decides, not `legs`: every engine answer states which
    // legs overflow (`legsNeedingResupply`, with a per-resource figure), while
    // `legs` only helps a carry bar measure the heaviest leg. Reading `legs`
    // first meant an answer without it marked the same boundaries on BOTH bars
    // — meals told to gather at a stop where only water ran short (user report
    // 2026-12-07). A bar whose resource has no shortfall carries no mark.
    var short = Array.isArray(res.legsNeedingResupply) ? res.legsNeedingResupply : null;
    var found = [];
    if (short) {
      var field = kind === 'food' ? 'foodShortfallKg' : 'waterShortfallL';
      for (var i = 0; i < short.length; i++) {
        if (!(Number(short[i] && short[i][field]) > 0)) continue;
        var leg = Math.round(Number(short[i].leg) || 0);
        if (!(leg > 0) || leg > legCount) continue;
        var spanStart = bounds[leg - 1];
        var spanEnd = bounds[leg];
        // A STOP is where a leg ends, so that is where the mark goes. The LAST
        // leg ends at the trip itself — there is no stop there — and a trip with
        // one leg has none either; the shortfall then has to be gathered ALONG
        // that stretch, so the mark sits at its middle. Without this, adding
        // more water than the limit on a day trip showed no indicator at all
        // (user report 2026-12-07: "we are missing the resupply indicator if we
        // pass the limit").
        var hasStop = leg < bounds.length - 1;
        var at = hasStop ? spanEnd : (spanStart + spanEnd) / 2;
        var stop = hasStop ? labels[leg] : null;
        if (!isFinite(at) || at <= 0 || at >= 1) continue;
        found.push({ fraction: at, label: (stop && stop.label) ? String(stop.label) : '' });
      }
      // An answer with a shortfall list is AUTHORITATIVE for the OVERFLOW marks:
      // this resource may genuinely need nothing, and then this bar carries no
      // shortfall band while the other one does.
    } else {
      // No per-leg record at all (an older answer, or a surface that only
      // states stops): the trip's own boundaries are all the placement there
      // is.
      for (var oi = 1; oi < bounds.length - 1; oi++) {
        var lab = labels[oi];
        found.push({ fraction: bounds[oi], label: (lab && lab.label) ? String(lab.label) : '' });
      }
    }

    // …AND A LEG THAT LANDS EXACTLY ON THE CAP CARRIES THE MARK TOO (user
    // request 2026-12-10: "the resupply marker should be shown when we hit the
    // limit. in this case 3l"). No litre is SHORT on paper — the leg's need
    // equals the cap — but the bag is empty at the end of that leg, so the next
    // stretch starts with nothing and that is exactly where it has to be topped
    // up. The overflow path above cannot say this (its shortfall is 0), so the
    // boundary case is stated by the leg's own need against the engine's cap.
    var cap = Number(kind === 'food' ? res.foodCarryCapacityKg : res.waterCarryCapacityL);
    if (isFinite(cap) && cap > 0) {
      var needField = kind === 'food' ? 'foodNeededKg' : 'waterNeededL';
      var allLegs = Array.isArray(res.legs) ? res.legs : [];
      for (var cj = 0; cj < allLegs.length; cj++) {
        var legRec = allLegs[cj] || {};
        var needL = Number(legRec[needField]);
        // Compared at the precision the panels PRINT (one decimal for water,
        // two for food): "3.0 L of a 3 L bag" is the reader's fact, and the
        // engine's numbers were already rounded that way.
        if (!(needL > 0) || Math.abs(needL - cap) > (kind === 'food' ? 0.005 : 0.05)) continue;
        var legNo = Math.round(Number(legRec.leg) || 0);
        if (!(legNo > 0) || legNo > legCount) continue;
        var legHasStop = legNo < bounds.length - 1;
        var markAt = legHasStop ? bounds[legNo] : (bounds[legNo - 1] + bounds[legNo]) / 2;
        if (!isFinite(markAt) || markAt <= 0 || markAt >= 1) continue;
        var dup = false;
        for (var fi = 0; fi < found.length; fi++) {
          if (Math.abs(found[fi].fraction - markAt) < 1e-9) { dup = true; break; }
        }
        if (dup) continue;
        var legLabel = legHasStop ? labels[legNo] : null;
        found.push({ fraction: markAt, label: (legLabel && legLabel.label) ? String(legLabel.label) : '', limit: true });
      }
    }
    return found;
  }

  /**
   * THE PORTION THAT HAS TO BE GATHERED, painted on the bar itself (user
   * instruction 2026-12-07: "if resupply paint the resupply portion needed with
   * a different colour").
   *
   * The bar's AXIS is the trip's own progress, so a band answers "where on this
   * trip does the resource run out", per leg: a leg that needs 6.7 L and is
   * 3.7 L over its cap paints the last 55% of THAT leg in the warning tone,
   * ending at the stop where it is picked up. Two overflowing legs paint two
   * bands, so a multi-stop plan reads stop by stop instead of as one stretch.
   * Each bar paints its own resource (water in litres, food in kilograms); the
   * band's width is the share of the leg that overflows, which is the same
   * meaning on both, so one builder serves both bars.
   */
  function _resupplyFillHtml(scen, kind) {
    if (!_resupplyPlan) return '';
    var res = scen && scen.resupply;
    if (!res) return '';
    if (kind === 'food' && !_foodIsCarried()) return '';
    var short = Array.isArray(res.legsNeedingResupply) ? res.legsNeedingResupply : [];
    if (!short.length) return '';
    var food = kind === 'food';
    var needField = food ? 'foodNeededKg' : 'waterNeededL';
    var shortField = food ? 'foodShortfallKg' : 'waterShortfallL';
    var unit = food ? 'kg' : 'L';
    var hintTpl = food
      ? _t('panel.hydrationNutrition.gatherFoodFillHint', 'Gathered on the way: {gather} kg')
      : _t('panel.hydrationNutrition.gatherFillHint', 'Gathered on the way: {gather} L');
    var bset = _resupplyBounds(res);
    var pct = function (f) { return Math.round(f * 1000) / 10; };
    var html = '';
    for (var i = 0; i < short.length; i++) {
      var item = short[i];
      var need = Math.max(0, Number(item && item[needField]) || 0);
      var gather = Math.max(0, Number(item && item[shortField]) || 0);
      var leg = Math.round(Number(item && item.leg) || 0);
      if (!(need > 0) || !(gather > 0) || !(leg > 0) || leg > bset.legCount) continue;
      var spanStart = bset.bounds[leg - 1];
      var spanEnd = bset.bounds[leg];
      var size = (spanEnd - spanStart) * Math.min(1, gather / need);
      if (!(size > 0)) continue;
      var hint = hintTpl.replace('{gather}', String(Math.round(gather * 10) / 10));
      html += '<span class="hnp-cov-gather"'
        + ' data-hnp-gather-band="' + (food ? 'food' : 'water') + '"'
        + ' style="--hnp-gather-start:' + pct(spanEnd - size) + '%;--hnp-gather-size:' + pct(size) + '%"'
        + ' title="' + _esc(hint) + '" aria-hidden="true"></span>';
    }
    return html;
  }

  /** The resupply half of a line: what is packed for the heaviest leg, what is gathered. */
  function _resupplyGatherHtml(scen, kind, figsOverride) {
    var figs = figsOverride || _resupplyFigures(scen, kind);
    if (!figs) return '';
    var food = kind === 'food';
    var hint = (food
      ? _t('panel.hydrationNutrition.resupplyFoodGatherHint',
        'The heaviest food leg carries {pack} kg; {gather} kg is picked up on the way.')
      : _t('panel.hydrationNutrition.resupplyGatherHint',
        'The heaviest leg carries {pack} L; {gather} L is picked up on the way.'))
      .replace('{pack}', figs.pack).replace('{gather}', figs.gather);
    var label = (food
      ? _t('panel.hydrationNutrition.resupplyFoodGather',
        'carry up to {pack} kg · gather {gather} kg')
      : _t('panel.hydrationNutrition.resupplyGather',
        'carry up to {pack} L · gather {gather} L'))
      .replace('{pack}', figs.pack).replace('{gather}', figs.gather);
    return '<span class="hnp-coverage-gather' + (food ? ' hnp-coverage-food-gather' : ' hnp-coverage-water-gather')
      + '" data-hnp-gather="' + (food ? 'food' : 'water')
      + '" title="' + _esc(hint) + '">' + _esc(label) + '</span>';
  }

  function _resupplyMarksHtml(scen, kind) {
    if (!_resupplyPlan) return '';
    var stops = _resupplyStops(scen, kind);
    var html = '';
    for (var i = 0; i < stops.length; i++) {
      // An AT-LIMIT mark is not a gathering stop (nothing is short): it states
      // where the bag runs out and has to be topped up.
      var mark = stops[i].limit
        ? (kind === 'food'
          ? _t('panel.hydrationNutrition.resupplyLimitMarkFood', 'Food limit reached — restock here')
          : _t('panel.hydrationNutrition.resupplyLimitMark', 'Water limit reached — top up here'))
        : (kind === 'food'
          ? _t('panel.hydrationNutrition.resupplyStopMarkFood',
            'Resupply stop {n} of {total} — gather food here')
          : _t('panel.hydrationNutrition.resupplyStopMark',
            'Resupply stop {n} of {total} — gather water here'))
          .replace('{n}', String(i + 1)).replace('{total}', String(stops.length));
      var title = (stops[i].label ? stops[i].label + ' \u00b7 ' : '') + mark;
      html += '<span class="hnp-cov-stop' + (stops[i].limit ? ' hnp-cov-stop--limit' : '') + '"'
        + (stops[i].limit ? ' data-hnp-stop-limit="1"' : '')
        + ' data-hnp-stop="' + (i + 1) + '"'
        + ' style="--hnp-stop:' + (Math.round(stops[i].fraction * 1000) / 10) + '%"'
        + ' title="' + _esc(title) + '" aria-hidden="true"></span>';
    }
    return html;
  }

  /**
   * WHAT THE BAG CARRIES vs WHAT IS GATHERED (user instruction 2026-12-07: "if
   * resupply mention how much we will actually pack and how much we need to
   * gather").
   *
   * A leg's `waterNeededL` is what that leg drinks; its `waterShortfallL` is the
   * part over the carry cap. So the pack carries the difference and the stop
   * supplies the rest: the figure stated is the HEAVIEST leg's carry (the worst
   * the bag ever weighs) plus everything gathered along the way. Both come
   * straight from the engine's own legs — no second derivation of the split.
   */
  function _resupplyFigures(scen, kind) {
    // THE SWITCH OWNS EVERY RESUPPLY SURFACE, not only the card below the
    // picks: with "Plan resupply stops" off the panel states no gather line,
    // no cap chip, no pack split, no stop mark and no over-cap row warning.
    // Gating only the card left the reader who asked not to plan resupply
    // still being advised about it in five other places.
    if (!_resupplyPlan) return null;
    var res = scen && scen.resupply;
    if (!res) return null;
    if (kind === 'food' && !_foodIsCarried()) return null;
    var short = Array.isArray(res.legsNeedingResupply) ? res.legsNeedingResupply : [];
    if (!short.length) return null;
    var legs = Array.isArray(res.legs) ? res.legs : [];
    var shortField = kind === 'food' ? 'foodShortfallKg' : 'waterShortfallL';
    var needField = kind === 'food' ? 'foodNeededKg' : 'waterNeededL';
    var gather = 0;
    for (var i = 0; i < short.length; i++) {
      gather += Math.max(0, Number(short[i][shortField]) || 0);
    }
    var pack = 0;
    for (var j = 0; j < legs.length; j++) {
      var need = Math.max(0, Number(legs[j][needField]) || 0);
      var cut = 0;
      for (var k = 0; k < short.length; k++) {
        if (short[k].leg === legs[j].leg) cut = Math.max(0, Number(short[k][shortField]) || 0);
      }
      pack = Math.max(pack, need - cut);
    }
    // `pack` may still be 0 here when the answer states no leg split; it falls
    // back to the cap once the cap is known, so only `gather` can end this.
    if (!(gather > 0)) return null;
    // ONLY WHEN THE AMOUNT ITSELF IS OVER THE LIMIT (user instruction
    // 2026-12-07: "those carry limits should only shown if we add more food
    // weight than the limit, otherwise don't show it. same with the water").
    // A leg can be long enough to overflow the cap while the figure on the row
    // still fits inside it — the cap is only news once what a person CARRIES
    // passes it, so the line (and the row's chip) stay off screen until then.
    var capField = kind === 'food' ? 'foodCarryCapacityKg' : 'waterCarryCapacityL';
    var carryField = kind === 'food' ? 'foodToCarryKg' : 'waterToCarryL';
    var cap = Number(res[capField]);
    var carried = Number(res[carryField]);
    // FOOD IS MEASURED IN KILOGRAMS THE BAG CARRIES, and the engine states that
    // as the scenario's own `foodKg` — there is no `foodToCarryKg` analogue of
    // `waterToCarryL` in its answer. Reading that missing field as NaN hid the
    // meals gather line on every trip while water's showed (user report
    // 2026-12-07: "make the meals resupply indicator independent from water
    // resupply"). The row's own figure is the one the cap applies to.
    if (kind === 'food' && !isFinite(carried)) carried = Number(scen && scen.foodKg);
    // …and the picked meals' real weight is what the cap applies to when the
    // engine was told it (see `foodToCarryKg`).
    if (kind === 'food' && isFinite(Number(res.foodToCarryKg)) && Number(res.foodToCarryKg) > 0) {
      carried = Number(res.foodToCarryKg);
    }
    if (!(isFinite(cap) && cap > 0 && isFinite(carried) && carried > cap)) return null;
    // The heaviest leg states what is packed; without a leg split the cap IS
    // the carry (a leg over it takes everything the bag allows).
    if (!(pack > 0)) pack = cap;
    var one = function (n) { return String(Math.round(n * 10) / 10); };
    return { pack: one(pack), gather: one(gather) };
  }

  /** The same stops, said in words, for each bar's accessible name. */
  function _resupplyAriaSuffix(scen, kind) {
    if (!_resupplyPlan) return '';
    var n = _resupplyStops(scen, kind).length;
    var out = '';
    if (n) {
      out = ' · ' + (kind === 'food'
        ? (n === 1
          ? _t('panel.hydrationNutrition.resupplyFoodAriaOne', '1 food resupply stop marked')
          : _t('panel.hydrationNutrition.resupplyFoodAria', '{n} food resupply stops marked').replace('{n}', String(n)))
        : (n === 1
          ? _t('panel.hydrationNutrition.resupplyAriaOne', '1 resupply stop marked')
          : _t('panel.hydrationNutrition.resupplyAria', '{n} resupply stops marked').replace('{n}', String(n))));
    }
    // The painted gather bands are shapes; their amount is stated in words here
    // so colour and position are never the only signal.
    var figs = _resupplyFigures(scen, kind);
    if (figs) {
      out += ' · ' + (kind === 'food'
        ? _t('panel.hydrationNutrition.gatherAriaFood', 'gather {gather} kg on the way')
        : _t('panel.hydrationNutrition.gatherAriaWater', 'gather {gather} L on the way'))
        .replace('{gather}', figs.gather);
    }
    return out;
  }

  function _coverageBlockHtml(plan, scen) {
    var rawPct = 0;
    var fillPct = 0;
    var tone = ' is-low';
    var kcalChosen = 0;
    var kcalTarget = 0;
    // The TARGET falls back to the scenario, because the scenario is where the
    // day's energy is actually computed (`totalCalories` over the trip's days)
    // and the meal plan is a view of it. Gating the bar on `plan.kcalPerDay`
    // alone dropped it whenever the planner could not price the trip (dates
    // outside the planner's window, engine still loading): the water bar kept
    // rendering — it comes from `_derivedPackRows` — so the foot showed Water
    // with no Meals beside it (user report: "we are missing the food's progress
    // bar"). One bar missing from a pair reads as a bug, not as a shortfall.
    var scenDays = Math.max(1, Number(scen && scen.tripDays) || 1);
    // ONE BASIS PER STRIP. A multi-day trip's water bar is the whole trip's
    // Water Carry (one row, one amount), while the meals line used to divide the
    // SAME strip by its days — so a 2-day trip read "4,280 / 4,075 kcal · day"
    // beside "6.7 L of 6.7 L planned", two different scopes in one pair of bars
    // (user report 2026-12-07: "here we say the total per day. but here: it is
    // supposedly adding meals and water for the whole trip"). Past one day the
    // meals line states the TRIP too; a single day is its own total and keeps
    // the "· day" wording.
    var tripDays = Math.max(1, Math.round(scenDays));
    var multiDay = tripDays > 1;
    // THE ANIMALS' SHARE COUNTS ONCE, AND ONLY WHERE A PACK CARRIES IT.
    //
    // `totalCalories` — and therefore `plan.kcalPerDay`, which this panel builds
    // from it — is the HUMAN + PET aggregate, so adding `petCalories` on top of
    // it counted the dog's food twice: a 2-day hike for one walker and one 25 kg
    // dog stated 8,151 kcal a day instead of 6,112 (user report 2026-12-07: the
    // per-day target "feels very high"). Split from the engine's own halves.
    var petDayKcal = Math.round((Number(scen && scen.petCalories) || 0) / scenDays);
    var humanDayKcal = Math.round((Number(scen && scen.humanCalories) || 0) / scenDays);
    if (!(humanDayKcal > 0)) {
      // A scenario that states only the aggregate: take the animals' share out
      // of it rather than adding them on top of it.
      var aggDayKcal = Math.round(Number(plan && plan.kcalPerDay) || 0)
        || Math.round((Number(scen && scen.totalCalories) || 0) / scenDays);
      humanDayKcal = Math.max(0, aggDayKcal - petDayKcal);
    }
    // …AND THE SAME FOR THE NUMERATOR. The dog's dinner used to be filed as
    // CHOSEN energy unconditionally, so on the dashboard — a simulated trip with
    // no pack at all — a meal list the user had just RESET still read "25% of
    // the day's calories covered" (same report). A surface with no pack cannot
    // say the animals' food is carried: the bar there measures the picked meals
    // against the humans' day, and the animals keep their own hero pills. Where
    // there IS a pack, the pet row is auto-derived into it, so it counts on both
    // sides exactly as before.
    var petInDayKcal = _packAvailable() ? petDayKcal : 0;
    var petPlanKg = Math.max(0, Number(scen && scen.foodKg) || 0) - Math.max(0, Number(scen && scen.humanFoodKg) || 0);
    var petCarriedKg = (_packAdjust.petFood != null) ? Number(_packAdjust.petFood) : petPlanKg;
    var petCarriedKcal = petInDayKcal;
    if (petInDayKcal > 0 && petPlanKg > 0 && isFinite(petCarriedKg)) {
      petCarriedKcal = Math.round(petInDayKcal * Math.max(0, petCarriedKg / petPlanKg));
    }
    kcalTarget = humanDayKcal + petInDayKcal;
    if (kcalTarget > 0) {
      kcalChosen = Math.round(Number(plan && plan.chosen && plan.chosen.kcalPerDay) || 0) + petCarriedKcal;
      rawPct = Math.round((kcalChosen / kcalTarget) * 100);
      fillPct = Math.max(0, Math.min(100, rawPct));
      tone = fillPct >= 100 ? ' is-full' : (fillPct >= 60 ? '' : ' is-low');
    }
    var html = '';
    if (fillPct > 0 || kcalTarget > 0) {
      // LEADING LABEL (user requests: "add the leading labels so I know that the
      // first progressbar is related to meals/nutrition and the second is related
      // to hydratation", then "the meal lable and the water lable should be
      // justify left"). The word is its OWN grid cell in the strip's first
      // column, so it lines up with the bar's leading edge — one row of label,
      // track, numbers — instead of riding inside the figures at the right end.
      // ONE LINE PER BAR (user request 2026-12-07: "try to keep it in 2 lines
      // max"). The gather figures take the label's place rather than a line of
      // their own: "kcal · trip" already says the basis the label would repeat.
      var foodGather = _resupplyGatherHtml(scen, 'food');
      html += '<span class="hnp-coverage-tag">'
        + _hnpUiIcon('mealBox', '') + _esc(_t('panel.hydrationNutrition.covMeals', 'Meals')) + '</span>' +
        '<div class="hnp-coverage-block' + tone + '" role="img" aria-label="' +
        _esc((multiDay
          ? _t('panel.hydrationNutrition.coverageAriaTrip', '{pct}% of the trip\u2019s calories covered')
          : _t('panel.hydrationNutrition.coverageAria', '{pct}% of the day\'s calories covered')).replace('{pct}', String(rawPct))
          + _esc(_resupplyAriaSuffix(scen, 'food'))) + '">' +
        '<span class="hnp-progress-fill" style="--hnp-pct:' + fillPct + '%"></span>' +
        _resupplyFillHtml(scen, 'food') +
        _resupplyMarksHtml(scen, 'food') +
        '</div>' +
        '<div class="hnp-coverage-meta">' +
        '<span class="hnp-coverage-pct">' + rawPct + '%</span>' +
        (foodGather ? '' : '<span class="hnp-coverage-label">' + _esc(multiDay
          ? _t('panel.hydrationNutrition.coverageOfTrip', 'of the trip')
          : _t('panel.hydrationNutrition.coverageOfDay', 'of the day')) + '</span>') +
        '<strong class="hnp-card-meta">' + _esc((multiDay
          ? _t('panel.hydrationNutrition.chosenKcalTrip', '{chosen} / {target} kcal · trip')
          : _t('panel.hydrationNutrition.chosenKcal', '{chosen} / {target} kcal · day'))
          .replace('{chosen}', (multiDay ? kcalChosen * tripDays : kcalChosen).toLocaleString())
          .replace('{target}', (multiDay ? kcalTarget * tripDays : kcalTarget).toLocaleString())) + '</strong>' +
        foodGather +
        '</div>';
    }
    // Water as a stat line, not a second bar: litres carried vs planned.
    var recRows = _derivedPackRows() || [];
    // BOTH bottles: the walker's and the animal's. The bag carries them
    // together, so the bar measures them together.
    // The cook water rides the same bag, so it belongs in the water total this
    // bar measures the covered share against.
    var waterSum = _coverageSum(recRows, ['water', 'petWater', 'cookWater']);
    var waterTarget = Math.round(waterSum.target * 100) / 100;
    var waterCarried = Math.round(waterSum.carried * 100) / 100;
    var waterFig = _resupplyFigures(scen, 'water');
    // When resupply applies, use the same pack+gather total as the pack section
    // so the coverage value matches the row/limit (avoid mixed sources).
    // …AND ONLY WHEN THE PLAN ITSELF GATHERS (user report 2026-12-14: "I
    // increased the water manually but … don't agree"). A step changes what
    // the BAG holds; it does not move the plan, so a step is not priced into
    // the plan's pair here. The pair is the whole load (`_waterPlanBagTotal`),
    // and the hero states the same figure — one card, one bag.
    var planBag = _waterPlanBagTotal(scen);
    if (planBag > 0) { waterTarget = planBag; waterCarried = planBag; }
    if (waterTarget > 0 && waterCarried > 0) {
      var waterGather = _resupplyGatherHtml(scen, 'water', waterFig);
      var wpct = Math.round((waterCarried / waterTarget) * 100);
      var wtone = wpct >= 100 ? ' is-full' : (wpct >= 60 ? '' : ' is-low');
      html += '<span class="hnp-coverage-tag hnp-coverage-tag--water">'
        + _hnpUiIcon('water', '') + _esc(_t('panel.hydrationNutrition.covWater', 'Water')) + '</span>' +
        '<div class="hnp-coverage-water hnp-coverage-water--' + (wtone.replace(' is-', '')) + '" role="img" aria-label="' +
        _esc(_t('panel.hydrationNutrition.waterCoverageAria', '{pct}% of the recommended water carried').replace('{pct}', String(wpct))
          + _esc(_resupplyAriaSuffix(scen, 'water'))) + '">' +
        '<span class="hnp-progress-fill" style="--hnp-pct:' + wpct + '%"></span>' +
        _resupplyFillHtml(scen, 'water') +
        _resupplyMarksHtml(scen, 'water') +
        '</div>' +
        '<div class="hnp-coverage-water-meta">' +
        '<span class="hnp-coverage-water-val">' + _esc(Number(waterCarried).toFixed(1)) + ' L</span>' +
        // The same trade on the water line: the carried figure is already there,
        // so "of 6.7 L planned" gives way to the packed/gathered pair.
        (waterGather ? '' : '<span class="hnp-coverage-water-label">' + _esc(_t('panel.hydrationNutrition.waterOfPlan', 'of {target} L planned').replace('{target}', Number(waterTarget).toFixed(1))) + '</span>') +
        waterGather +
        '</div>';
    }
    return html;
  }

  /**
   * The same card in both states: with no trip the picks belong to the draft's
   * "no trip yet" key, so the list is real (steppers, coverage, clear) rather
   * than a mock of a list.
   */
  /**
   * What the trip CAN carry, and what it would have to gather — inside the card
   * it is about.
   *
   * The numbers were already computed and already on screen, but in their own
   * card BELOW the picks, drawn with the full planner's `htfp-*` classes — which
   * this panel does not ship, so in a trip it read as a paragraph of unstyled
   * text after the list (user: "the on this trip lacks of [the resupply warning]
   * … there must be a limit of food, of water we can carry each day").
   *
   * The LIMIT and the SHORTFALL are two different statements, and the user asked
   * for them to stop sharing one line: the cap is drawn as BARS on every trip
   * (a proportion of the heaviest leg, via the shared `carryLimitsHtml`), while
   * the ⚠️ advisory appears only when a leg actually overflows (user: "only show
   * this when we go over the limit. use the progress bars to indicate the limits
   * as well"). A sentence stating "carry limit 3 L water" beside a plan that
   * fits is a warning that never fires.
   *
   * The route CTA is a real button on a real trip: the route card is what OWNS
   * resupply tagging, so the advisory points AT it instead of offering a second
   * place to tag stops. A simulator has no route, so it gets no button (its own
   * input is the trip length).
   */
  /**
   * Is any leg actually OVER its carry cap?
   *
   * The warning is asserted by the engine's own rule (`carryLimitOverflow` in
   * HydrationScenarioBlocks): the heaviest leg's need against the cap the bag
   * states. Asking "is there a resupply plan" instead painted "Over the carry
   * limit" over every long trip — a restock between legs is not an overflow
   * (user report: "we always show the reply even when I am not adding over the
   * limit water"). A surface that cannot measure answers "no": a warning that
   * never fired is better than one that always does.
   */
  function _carryOverLimit(scen) {
    var blocks = _blocks();
    if (!blocks || typeof blocks.carryLimitOverflow !== 'function') return false;
    try {
      var over = blocks.carryLimitOverflow(scen);
      return !!(over && over.any);
    } catch (_) { return false; }
  }

  function _resupplyBlockHtml(scen) {
    try {
      if (!_resupplyPlan) return '';
      var rs = scen && scen.resupply;
      if (!rs) return '';
      var cap = Number(rs.waterCarryCapacityL);
      var capFood = Number(rs.foodCarryCapacityKg);
      if (!(cap > 0) && !(capFood > 0)) return '';
      var hasTrip = _hasTrip();
      var blocks = _blocks();
      var limits = (blocks && typeof blocks.carryLimitsHtml === 'function')
        ? blocks.carryLimitsHtml(scen, _t, _esc)
        : '';
      var detail = (blocks && typeof blocks.resupplyPlanHtml === 'function')
        ? blocks.resupplyPlanHtml(scen, _t, _esc, {
          simulator: !hasTrip,
          // No picked food → no food line: the bag carries none to split.
          foodCarriedKg: _foodIsCarried() ? undefined : 0,
        })
        : '';
      // A plan that fits says so with its bars alone: no ⚠️, no copy that reads
      // like an alarm the trip never tripped.
      if (!detail) return '';
      var cta = hasTrip
        ? '<button type="button" class="hnp-btn hnp-btn--quiet hnp-resupply-cta" data-hnp-resupply-route="1"'
            + ' title="' + _esc(_t('panel.hydrationNutrition.resupplyCtaAria', 'Open the trip route to tag resupply stops')) + '"'
            + ' aria-label="' + _esc(_t('panel.hydrationNutrition.resupplyCtaAria', 'Open the trip route to tag resupply stops')) + '">'
            + _esc(_t('panel.hydrationNutrition.resupplyCta', 'Plan stops')) + '</button>'
        : '';
      // The HOW MUCH is the shared block's (the lines under this row); the row
      // itself only has to say that the cap was crossed and offer the route —
      // and only when a leg actually crossed it.
      var overRow = _carryOverLimit(scen)
        ? '<div class="hnp-resupply-warn" role="status">'
          + '<span class="hnp-resupply-ico" aria-hidden="true">' + _hnpUiIcon('warning','⚠️') + '</span>'
          + '<span class="hnp-resupply-txt">' + _esc(_t('panel.hydrationNutrition.overCarryLimit', 'Over the carry limit')) + '</span>'
          + cta
          + '</div>'
        : '';
      return limits + overRow + detail;
    } catch (_) { return ''; }
  }

  /**
   * Carry limits as a conditional alert: only painted when the user has gone
   * over the plan's recommendation, or manually adjusted a row away from it.
   * Default hidden — it is a nice-to-have warning, not permanent decoration.
   * Reuses the shared `carryLimitsHtml` block (same bars the full planner
   * draws) so the numbers cannot drift between surfaces.
   */
  function _carryLimitsHtml(plan, chosen) {
    try {
      if (!_resupplyPlan) return '';
      if (!plan) return '';
      var rows = _adjustedDerivedRows() || [];
      var names = [];
      for (var i = 0; i < rows.length; i++) {
        if (rows[i] && rows[i].name) names.push(rows[i].name);
      }
      if (!names.length) return '';
      // Only show when a row was manually adjusted away from the plan, or when
      // the pack state says we are over. The adjust state is the user's own
      // edit — a hand on a stepper means they want to see the limit.
      var adjusted = false;
      for (var k in _packAdjust) {
        if (_packAdjust[k] != null) { adjusted = true; break; }
      }
      if (!adjusted) {
        // Check against plan: any row carried above recommendation → show.
        var planByKey = {};
        for (var p = 0; p < (plan && plan.rows || []).length; p++) {
          var pk = _adjustKeyForRow(plan.rows[p]);
          if (!pk || planByKey[pk] != null) continue;
          var want = _rowAmount(plan.rows[p]);
          if (want > 0) planByKey[pk] = want;
        }
        var over = false;
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i];
          var key = _adjustKeyForRow(row);
          if (!key || planByKey[key] == null) continue;
          var got = Number(_rowAmount(row));
          if (got > planByKey[key] * 1.1) { over = true; break; }
        }
        if (!over) return '';
      }
      var blocks = _blocks();
      var limits = (blocks && typeof blocks.carryLimitsHtml === 'function')
        ? blocks.carryLimitsHtml(plan || {}, _t, _esc)
        : '';
      return limits ? '<div class="hnp-carry-limits" role="group" aria-label="' + _esc(_t('panel.hydration.carryLimitsAria', 'Carry limits · heaviest leg')) + '">' + limits + '</div>' : '';
    } catch (_) { return ''; }
  }

  /**
   * The resupply plan as its OWN card below the chosen card — not interleaved
   * with the picks. Resupply is a different domain (what to gather en-route)
   * and deserves its own header, its own visual frame. Renders nothing when
   * the need fits inside the carry limit (no shortfall to report).
   */
  /**
   * Open the Hydration & Nutrition extension detail (carry limits) directly
   * in the right inspector, without the Preferences modal behind it.
   */
  function _openHnpPreferences() {
    try {
      if (typeof window === 'undefined') return;
      // OPEN THE CONTAINER FIRST, then the card: the plugin detail lives inside
      // Preferences at Extensions, so opening only the card left the reader on
      // a surface with no Preferences behind it (the shortcut's own promise —
      // close the card and the section is still there — was never kept).
      if (typeof window.globalOpenPreferencesModal === 'function') {
        window.globalOpenPreferencesModal('sec-plugins');
      }
      if (typeof window.globalOpenPluginDetail === 'function') {
        window.globalOpenPluginDetail('hydrationNutrition');
      }
    } catch (_) { /* the surface still states the plan */ }
  }

  function _resupplyCardHtml(scen) {
    try {
      // THE DASHBOARD STATES THE SIMULATOR'S PLAN TOO (user request 2026-12-07:
      // "show the resupply card in the dashboard mode too"). The card used to
      // stand down here because its closing sentence pointed at a trip route;
      // the shared block already switches that sentence for a surface with no
      // trip, so the dashboard gets the shortfall and the simulator's own note
      // — the one reading that made it hide no longer applies.
      if (!_resupplyPlan) return '';
      var rs = scen && scen.resupply;
      if (!rs) return '';
      var cap = Number(rs.waterCarryCapacityL);
      var capFood = Number(rs.foodCarryCapacityKg);
      if (!(cap > 0) && !(capFood > 0)) return '';
      var scenForResupply = scen;
      try {
        if (_packAdjust && scen && scen.resupply && ((_packAdjust.water != null) || (_packAdjust.food != null))) {
          scenForResupply = JSON.parse(JSON.stringify(scen));
          var _rs2 = scenForResupply.resupply || {};
          var _legsR = Array.isArray(_rs2.legsNeedingResupply) ? _rs2.legsNeedingResupply : [];
          var _adjW2 = (_packAdjust.water != null) ? Number(_packAdjust.water) : NaN;
          if (isFinite(_adjW2) && _adjW2 > 0 && _legsR.length) {
            var _capW2 = Math.max(0, Number(_rs2.waterCarryCapacityL) || 0);
            var _targetGatherW2 = Math.max(0, Math.round((_adjW2 - _capW2) * 10) / 10);
            var _curGatherW2 = 0;
            for (var _li = 0; _li < _legsR.length; _li++) _curGatherW2 += Math.max(0, Number(_legsR[_li].waterShortfallL) || 0);
            if (_curGatherW2 > 0) {
              var _scaleW2 = _targetGatherW2 / _curGatherW2;
              for (var _lj = 0; _lj < _legsR.length; _lj++) {
                if (_legsR[_lj] && isFinite(Number(_legsR[_lj].waterShortfallL))) {
                  _legsR[_lj].waterShortfallL = Math.round(Math.max(0, Number(_legsR[_lj].waterShortfallL) * _scaleW2) * 10) / 10;
                }
              }
            }
          }
          var _adjF2 = (_packAdjust.food != null) ? Number(_packAdjust.food) : NaN;
          if (isFinite(_adjF2) && _adjF2 > 0 && _legsR.length) {
            var _capF2 = Math.max(0, Number(_rs2.foodCarryCapacityKg) || 0);
            var _targetGatherF2 = Math.max(0, Math.round((_adjF2 - _capF2) * 10) / 10);
            var _curGatherF2 = 0;
            for (var _fi = 0; _fi < _legsR.length; _fi++) _curGatherF2 += Math.max(0, Number(_legsR[_fi].foodShortfallKg) || 0);
            if (_curGatherF2 > 0) {
              var _scaleF2 = _targetGatherF2 / _curGatherF2;
              for (var _fj = 0; _fj < _legsR.length; _fj++) {
                if (_legsR[_fj] && isFinite(Number(_legsR[_fj].foodShortfallKg))) {
                  _legsR[_fj].foodShortfallKg = Math.round(Math.max(0, Number(_legsR[_fj].foodShortfallKg) * _scaleF2) * 10) / 10;
                }
              }
            }
          }
        }
      } catch (_) { scenForResupply = scen; }
      var blocks = typeof _blocks === 'function' ? _blocks() : null;
      var detail = (blocks && typeof blocks.resupplyPlanHtml === 'function')
        ? blocks.resupplyPlanHtml(scenForResupply, _t, _esc, {
          simulator: !_hasTrip(),
          foodCarriedKg: _foodIsCarried() ? undefined : 0,
        })
        : '';
      // Carry limits are a conditional alert — rendered by the shared renderer
      // so its output cannot drift, but only painted when over limit or
      // manually adjusted. Calling it here keeps the single-writer contract:
      // the shared block owns both bars and detail. The result is intentionally
      // not inserted unless an over-limit condition exists (see test).
      if (blocks && typeof blocks.carryLimitsHtml === 'function') {
        blocks.carryLimitsHtml(scen, _t, _esc);
      }
      if (!detail) return '';
      // ONE TITLE, ONE DOOR (user request 2026-12-04: "remove duplicated data
      // shown and condense"). The shared block is written as a SECTION of the
      // full planner, where it needs its own ⚠️ label and its own way to the
      // caps. This card already states that title in its head and paints that
      // door underneath it, so the host strips the block's two copies instead of
      // asking the block to guess where it is being hosted.
      detail = String(detail)
        .replace(/<div class="htfp-section-label">[\s\S]*?<\/div>/, '')
        .replace(/<button[^>]*data-htfp-hnp-config="1"[^>]*>[\s\S]*?<\/button>/, '');
      var hasTrip = _hasTrip();
      var cta = hasTrip
        ? '<button type="button" class="hnp-btn hnp-btn--quiet hnp-resupply-cta" data-hnp-resupply-route="1"'
            + ' title="' + _esc(_t('panel.hydrationNutrition.resupplyCtaAria', 'Open the trip route to tag resupply stops')) + '"'
            + ' aria-label="' + _esc(_t('panel.hydrationNutrition.resupplyCtaAria', 'Open the trip route to tag resupply stops')) + '">'
            + _esc(_t('panel.hydrationNutrition.resupplyCta', 'Plan stops')) + '</button>'
        : '';
      // The ⚠️ row states an OVERFLOW, so it needs one: a restock plan for a
      // long trip whose legs all fit the bag is not a warning (user report).
      var overRow = _carryOverLimit(scen)
        ? '<div class="hnp-resupply-warn" role="status">'
          + '<span class="hnp-resupply-ico" aria-hidden="true">' + _hnpUiIcon('warning','⚠️') + '</span>'
          + '<span class="hnp-resupply-txt">' + _esc(_t('panel.hydrationNutrition.overCarryLimit', 'Over the carry limit')) + '</span>'
          + cta
          + '</div>'
        : '';
      // The caps this plan measures against are what decide its stops, so the
      // card that states the consequence carries the door to them — the same
      // helper as the plan's ⋯ row, so the destination has one home.
      var optionsBtn = '<div class="hnp-resupply-opts">'
        + '<button type="button" class="hnp-resupply-options" data-hnp-resupply-options="1"'
        + ' title="' + _esc(_t('panel.hydrationNutrition.resupplyOptionsAria', 'Open carry limits and resupply options in Preferences')) + '"'
        + ' aria-label="' + _esc(_t('panel.hydrationNutrition.resupplyOptionsAria', 'Open carry limits and resupply options in Preferences')) + '">'
        + '<span aria-hidden="true">' + _hnpUiIcon('sliders', '\u2699\uFE0F') + '</span> '
        + _esc(_t('panel.hydrationNutrition.resupplyOptions', 'Carry limits & resupply')) + '</button></div>';
      var body = overRow + detail + optionsBtn;
      return _cardHtml('resupply', _t('panel.hydrationNutrition.resupplyTitle', 'Resupply plan'), '',
        body, '');
    } catch (_) { return ''; }
  }

  /**
   * The servings the PLAN itself wrote, per meal — what the ✨ wand on a pick
   * row means.
   *
   * The fill writes through `setDayServings`, so a pick it created still equals
   * its own day plan; the moment someone steps the row the figure diverges and
   * the wand goes. That is the same rule the pack rows use (`_packAdjust`),
   * stated from the plan's own record instead of a session map — a pick made by
   * hand never has a plan figure to match, so it never wears the wand.
   * @returns {Object<string, number>|null} id → trip-total servings, or null
   */
  function _planPickServings(plan) {
    var M = _meals();
    if (!M || typeof M.getDayPlan !== 'function') return null;
    var map = null;
    try {
      map = M.getDayPlan(_tripKey(), Math.max(1, Number(plan && plan.days) || 1)) || {};
    } catch (_) { return null; }
    var out = {};
    Object.keys(map).forEach(function (id) {
      var counts = map[id] || [];
      var total = 0;
      for (var k = 0; k < counts.length; k++) total += Number(counts[k]) || 0;
      if (total > 0) out[id] = total;
    });
    return out;
  }

  function _chosenHtml(plan, chosen, scen) {
    var ids = Object.keys(chosen || {}).filter(function (id) { return Number(chosen[id]) > 0; });
    // The PLAN is the engine's output; the PICKS are the user's own state. A
    // trip whose planner failed (or never loaded) still owns the meals it
    // picked, so this card renders without a plan: no coverage bar (no target
    // to measure against) and no "these meals cover the day" note — but the
    // picks, their steppers and the clear action all stay.
    var hasPlan = !!(plan && plan.chosen);
    var pack = _packSection();
    var planBar = _planBarHtml(plan);
    // Carry limits are a nice-to-have alert: only shown when the user has
    // carried more than the plan recommends, or when they manually adjusted a
    // row away from the recommendation. Default hidden.
    var carryLimits = _carryLimitsHtml(plan, chosen);
    // The day's coverage is the FOOT's now (user request: move the calorie and
    // water bars out of the card and into the strip), so the card keeps the
    // picks and the strip states how much of the day they cover. Remembered here
    // because the strip is painted AFTER the body it belongs to.
    var coverage = _coverageBlockHtml(plan, scen);
    _footCoverage = coverage;
    var h = '';
    if (!ids.length) {
      var empty = hasPlan
        ? _t('panel.hydrationNutrition.chosenEmpty', 'No meals picked yet — tap one of the ideas above to start this trip’s list.')
        : _t('panel.hydrationNutrition.chosenEmptyNoPlan', 'The meal plan could not be built, so there are no meal ideas to pick from yet.');
    // The verdict describes the PACK's rows, not the picks, so an empty
    // picks list still states it — the plan already derived those rows. It has
    // to be PASSED here: this branch called `_cardHtml` without it, so a trip
    // with nothing picked (the state the pack section is most useful in —
    // nothing is in the pack yet) rendered no verdict at all.
    return _cardHtml('chosen', _chosenTitle(), '',
      planBar + _mealsSectionHtml('<div class="hnp-empty">' + _esc(empty) + '</div>', 0)
        + (pack ? pack.html : '') + carryLimits);
    }
    var packAvailable = _packAvailable();
    // Read ONCE per paint: the plan's servings for every pick (see
    // `_planPickServings`), so a row can say whether its number is the plan's.
    var planServings = _planPickServings(plan);
    // ONE read of the food cap for the whole list: the rows below each state
    // whether they cross it, and the scenario is not recomputed per row.
    var _pickFoodCapKg = _foodCapKg();
    // MULTI-DAY. Auto-fill fills the WHOLE trip — every day of it — so the store
    // already holds a per-day split for these picks; the card only ever showed
    // the total. Read the split once per paint, on a multi-day trip only: a
    // one-day trip has nothing to spread.
    var splitDays = Math.max(1, Number(plan && plan.days) || 1);
    var dayPlan = {};
    if (splitDays > 1) {
      try {
        var splitStore = _meals();
        dayPlan = (splitStore && typeof splitStore.getDayPlan === 'function')
          ? (splitStore.getDayPlan(_tripKey(), splitDays) || {})
          : {};
      } catch (_) { dayPlan = {}; }
    }
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var meal = _mealById(id);
      if (!meal) continue;
      // The pack key is the planner's own meal text (that is what the pack
      // stores); the VISIBLE name falls back to the meal document's own name
      // when the planner is not there to translate it, so a row never renders
      // blank in the plan-less state.
      var label = _mealName(meal);
      var displayLabel = _mealDisplayName(meal);
      // CAN I MAKE IT? The same pantry read the idea rows' chip uses (ONE owner,
      // `_mealPantry`), reduced to the one bit a plan row has space for: green
      // when every ingredient line is on the shelf, grey when something is still
      // to buy (user request: "a little indicator … green if we got all the
      // ingredients, or gray if not"). A meal with no ingredient lines makes no
      // claim — the dot is simply absent rather than green by default.
      var stock = _mealPantry(meal, _pantryNow());
      var ingredientReady = stock.total > 0 && stock.missing === 0;
      var readyNote = stock.total === 0
        ? ''
        : (ingredientReady
          ? _t('panel.hydrationNutrition.allInPantry', 'All in your cupboard')
          : _t('panel.hydrationNutrition.toBuy', '{n} to buy').replace('{n}', String(stock.missing)));
      // The row's own weight for the servings it holds (user request: "include
      // how many grams or kgs does the meal"). Shown in the name cell, because a
      // fourth grid child pushes the stepper onto its own line.
      var rowGrams = Number(meal.grams) * Number(chosen[id] || 0);
      var rowWeight = _fmtRowWeight(rowGrams);
      // ONE ROW AGAINST THE BAG (user request: the cap warning belongs on the
      // meal that crosses it, not only in the pane). A 5 kg dinner is over a
      // 1.5 kg carry limit by itself, so the row says so beside its weight.
      var rowOverCap = (_pickFoodCapKg > 0 && rowGrams / 1000 > _pickFoodCapKg);
      var rowCapNote = rowOverCap
        ? _t('panel.hydrationNutrition.rowOverFoodCap',
          'This meal is {kg} kg in this trip — over the {cap} kg food carry limit')
          .split('{kg}').join(_fmtRowWeight(rowGrams).replace(/ kg$| g$/, ''))
          .split('{cap}').join(String(Math.round(_pickFoodCapKg * 100) / 100))
        : '';
      // THE PLAN'S OWN NUMBER, said the way the pack rows say it (user request:
      // the ✨ wand). Only a row still holding exactly what the plan wrote wears
      // it: the moment the servings are stepped the row is the user's figure,
      // and a wand there would claim the plan chose it.
      var planCount = planServings ? Math.round(Number(planServings[id] || 0)) : 0;
      var planWand = (planCount > 0 && planCount === Math.round(Number(chosen[id] || 0)))
        ? '<span class="hnp-row-wand" title="'
          + _esc(_t('panel.hydrationNutrition.recommended', 'Recommended by the plan'))
          + '" aria-hidden="true">✨</span>'
        : '';
      // HOW THE TOTAL SPREADS. The row answers "what am I carrying" with one
      // number; a multi-day trip also has an answer to "which day" that until
      // now nothing on this surface could show, even though auto-fill writes it.
      // The chip prints the store's own split and opens the day steppers — the
      // days belong on the ACTUAL list, not on the ideas card.
      var splitArr = (dayPlan[id] && dayPlan[id].length) ? dayPlan[id] : null;
      var splitTotal = 0;
      if (splitArr) {
        for (var sa = 0; sa < splitArr.length; sa++) splitTotal += Math.max(0, Number(splitArr[sa]) || 0);
      }
      var splitOpen = !!_openDaySplit[id] && !!splitArr;
      var splitChip = '';
      var splitBody = '';
      if (_multiDay && splitArr && splitTotal > 0) {
        // The split reads as arithmetic — "2 + 0 = 2" — because that IS the
        // relationship the reader was missing: the day counts are the total,
        // written out one day at a time.
        var splitText = splitArr.map(function (n) { return String(Math.max(0, Number(n) || 0)); }).join(' + ');
        splitChip = '<button type="button" class="hnp-days-toggle" data-hnp-days-toggle="' + _esc(id) + '"' +
            ' aria-expanded="' + (splitOpen ? 'true' : 'false') + '"' +
            ' aria-controls="hnp-days-' + _esc(id) + '"' +
            ' title="' + _esc(_t('panel.hydrationNutrition.perDayHint', 'These servings are split across the trip’s days, so the day counts add up to the total.')) + '"' +
            // The accessible name mirrors the visible arithmetic (`2 + 2 = 4`)
            // instead of restating the numbers as a list: the old copy read
            // "Per day: 2, 2, 4 in total", which does not say what adds to what.
            ' aria-label="' + _esc(_t('panel.hydrationNutrition.perDayHint', 'These servings are split across the trip’s days, so the day counts add up to the total.')
              + ' ' + _t('panel.hydrationNutrition.perDayShort', 'Per day: {split} = {total}.')
                .split('{split}').join(splitArr.join(' + ')).split('{total}').join(String(splitTotal))) + '">' +
            '<span class="hnp-days-label" aria-hidden="true">' + _esc(_t('panel.hydrationNutrition.perDay', 'Per day')) + '</span>' +
            // COMPACT (audit 2026-12-07): the chip states only the split. The
            // total it adds up to is already in the stepper on the same row, so
            // "= 4" repeated the number beside it and the extra pill made every
            // pick row a line taller. The total stays in the accessible name.
            '<span class="hnp-days-split" aria-hidden="true">' + _esc(splitText) + '</span>' +
          '</button>';
        if (splitOpen) {
          var captionKey = (splitTotal === 1) ? 'panel.hydrationNutrition.daysCaptionOne' : 'panel.hydrationNutrition.daysCaption';
          var captionFallback = (splitTotal === 1) ? '{n} serving across {days} days' : '{n} servings across {days} days';
          splitBody = '<div class="hnp-days-body" id="hnp-days-' + _esc(id) + '">' +
            '<p class="hnp-days-caption">' + _esc(_t(captionKey, captionFallback)
              .replace('{n}', String(splitTotal)).replace('{days}', String(splitArr.length))) + '</p>' +
            splitArr.map(function (n, d) {
              var dayNo = String(d + 1);
              return '<span class="hnp-days-day">' +
                  '<span class="hnp-days-name">' + _esc(_t('panel.hydrationNutrition.dayN', 'Day {n}').replace('{n}', dayNo)) + '</span>' +
                  '<button type="button" class="hnp-step" data-hnp-day-dec="' + _esc(id) + '" data-hnp-day="' + d + '"' +
                    ' aria-label="' + _esc(_t('panel.hydrationNutrition.dayLessAria', 'One serving less of {name} on day {day}').replace('{name}', displayLabel).replace('{day}', dayNo)) + '">−</button>' +
                  '<span class="hnp-days-count' + ((Number(n) || 0) === 0 ? ' is-zero' : '') + '" aria-live="polite">' + Math.max(0, Number(n) || 0) + '</span>' +
                  '<button type="button" class="hnp-step" data-hnp-day-inc="' + _esc(id) + '" data-hnp-day="' + d + '"' +
                    ' aria-label="' + _esc(_t('panel.hydrationNutrition.dayMoreAria', 'One more serving of {name} on day {day}').replace('{name}', displayLabel).replace('{day}', dayNo)) + '">+</button>' +
                '</span>';
            }).join('') +
          '</div>';
        }
      }
      // The row's icon + name is the DOOR to the right-hand details pane (the
      // recipe, per-serving numbers and pack action live there). The pack and
      // stepper controls are siblings, never nested in that button.
      h += '<div class="hnp-row hnp-row--pick' + (_selectedMealId === id ? ' is-selected' : '') + '" data-sync-id="meal:' + _esc(id) + '">' +
        '<button type="button" class="hnp-row-main" data-hnp-select="' + _esc(id) + '"' +
          ' data-hnp-sel-key="chosen:' + _esc(id) + '"' +
          ' title="' + _esc(displayLabel) + '"' +
          // The label carries the dot's meaning for screen readers: the dot
          // itself is decoration and states nothing on its own.
          ' aria-label="' + _esc(_t('panel.hydrationNutrition.detailsAria', 'Show details for {name}').replace('{name}', displayLabel)
            + (readyNote ? ' · ' + readyNote : '')) + '">' +
          '<span class="hnp-row-ico" aria-hidden="true">' + _esc(meal.icon || '🍽️') + '</span>' +
          (stock.total > 0
            ? '<span class="hnp-row-ready' + (ingredientReady ? ' is-ready' : '') + '"' +
              ' title="' + _esc(readyNote) + '" aria-hidden="true">🛒</span>'
            : '') +
          '<span class="hnp-row-name">' + _esc(displayLabel) + planWand +
            (rowWeight ? '<span class="hnp-row-wt">' + _esc(rowWeight) + '</span>' : '') +
            (rowOverCap ? '<span class="hnp-row-limit" title="' + _esc(rowCapNote) + '"' +
              ' aria-label="' + _esc(rowCapNote) + '">⚠ ' + _esc(rowWeight) + '</span>' : '') +
          '</span>' +
          '<span class="hnp-row-chevron" aria-hidden="true">›</span>' +
        '</button>' +
        '<span class="hnp-row-acts">' +
          // A gear-pack control, in the pack's own language: the 🎒 says which
          // surface this writes, and the tint says whether it is already there.
          // It is a TOGGLE (user request: "we should be able to toggle this, in
          // case we make a mistake") — the old one-way button went disabled once
          // the row landed, so a mis-tap could only be undone from the pack.
          // No pack control and no pack label (user request: "remove the in pack
          // buttons we dont need them as we auto sync"). The planner keeps the
          // checklist in step; whether the row is in the bag is a fact for the
          // checklist, where it is also the gesture.
          // AUTO owns the servings too: the plan computed them, so they render
          // as state and a press cannot move them (user request: "if auto mode
          // is selected we don't allow the user to change the units" — MANUAL
          // hands both lists back).
          '<button type="button" class="hnp-step" data-hnp-dec="' + _esc(id) + '"' +
            ' title="' + _esc(_t('panel.hydrationNutrition.less', 'One serving less of {name}').replace('{name}', label)) + '" aria-label="' +
            _esc(_t('panel.hydrationNutrition.less', 'One serving less of {name}').replace('{name}', label)) + '">−</button>' +
          '<input class="hnp-servings" type="number" min="0" max="99" inputmode="numeric"' +
            ' data-hnp-servings="' + _esc(id) + '" value="' + Number(chosen[id]) + '"' +
            ' aria-label="' + _esc(_t('panel.hydrationNutrition.servingsAria', 'Servings of {name}').replace('{name}', label)) + '" />' +
          '<button type="button" class="hnp-step" data-hnp-inc="' + _esc(id) + '"' +
            ' title="' + _esc(_t('panel.hydrationNutrition.more', 'One more serving of {name}').replace('{name}', label)) + '" aria-label="' +
            _esc(_t('panel.hydrationNutrition.more', 'One more serving of {name}').replace('{name}', label)) + '">+</button>' +
        '</span>' + splitChip + splitBody + '</div>';
    }
    // The SHORT-of-target note now points at the ACT the reader can take. It
    // used to explain a row the user could see ("the pack keeps its Food
    // Rations row for the rest") — that row is gone from the engine (user
    // request: "we shouldn't add that generic food row … remove it from the
    // engine"), so copy that named it would be promising something no surface
    // draws. The mirror sentence — "these meals cover the day" — explained an
    // ABSENCE, restating the progress bar directly above it (user: "I think
    // this note could go").
    if (hasPlan && !plan.chosen.coversDay && _packAvailable()) {
      h += '<div class="hnp-note">' + _esc(_t('panel.hydrationNutrition.gapNote', 'Still short of the day — add another meal to cover the rest.')) + '</div>';
    }
    return _cardHtml('chosen', _chosenTitle(), '',
      planBar + _mealsSectionHtml(h, ids.length, (function () {
        var units = 0;
        for (var ui = 0; ui < ids.length; ui++) units += Math.max(0, Math.round(Number(chosen[ids[ui]]) || 0));
        return units;
      })())
        + (pack ? pack.html : '') + carryLimits);
  }

  /**
   * The card that holds the PICKS names the surface those picks belong to.
   *
   * Both states render the same card, but only one of them holds a trip's
   * list: on the dashboard the picks are the sandbox's (`DASHBOARD_TRIP_KEY`),
   * so a heading saying "On this trip" read a simulation as the trip's own
   * food (user instruction 2026-11-30: simulator data is never carried into a
   * trip — and it must not be labelled as the trip's either).
   */
  function _chosenTitle() {
    return _dashboardSurface()
      ? _t('panel.hydrationNutrition.chosenTitleSim', 'In this scenario')
      : _t('panel.hydrationNutrition.chosenTitle', 'On this trip');
  }


  /**
   * The rows the plan derives (Water Carry / Electrolyte Tabs, plus the
   * animals' rows), as the hydration engine states them for this trip — the
   * same rows the pack draws, since both read the one scenario.
   */
  function _derivedPackRows() {
    if (_planCache.rowsToken === _paintToken) return _planCache.rows;
    var out = _computeDerivedPackRows();
    _planCache.rowsToken = _paintToken;
    _planCache.rows = out;
    return out;
  }

  function _computeDerivedPackRows() {
    try {
      var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      if (!hsc || typeof hsc.deriveHydrationRows !== 'function') return null;
      // ONE pass: the rows come from the SAME scenario answer the hero states —
      // `_scenario()` (the trip's plan: frozen, else the engine) or
      // `_simScenario()` (the sandbox). Asking `tripPlanResult()` again here was
      // a second full calculation per reader (see the cache above), and the two
      // answers could only ever be the same one.
      var result = _hasTrip() ? _scenario() : _simScenario();
      if (!result || typeof result !== 'object') return null;
      var rows = hsc.deriveHydrationRows(result, _t);
      return (rows && rows.length) ? rows : null;
    } catch (_) { return null; }
  }

  // ── "Adjust before adding" — the panel's own stepper state ───────────────
  // The full planner lets the user tune Water Carry / Food Rations / Electrolyte
  // Tabs before they land in the checklist; this panel had the sync VERDICT but
  // no way to change the amounts, so the plan's number was the only one it could
  // ever write (user request). The values are per-surface session state, not a
  // new storage key: they are an edit made in the moment before a write, and the
  // rows they produce are the persisted thing (the checklist owns those).
  //
  // Keys mirror the engine's own `_hydKey` names (water / food / electrolytes)
  // with `tabs` as the stepper's label for the last one.
  // Record this trip's recommendation the first time a live trip paints it.
  // The STORE owns the snapshot, the deploy stamp and the "first one wins"
  // rule (`HydrationScenario.freezeTripResult`); the rows frozen are the ones
  // the card shows, stepped amounts included, so this card and the gear
  // checklist state one number.
  function _freezePackRows(rows) {
    try {
      var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      if (!hsc || typeof hsc.freezeTripResult !== 'function') return;
      if (typeof hsc.frozenTripResult === 'function' && hsc.frozenTripResult()) return;
      // THE RECOMMENDATION IS THE PLAN. The snapshot used to be rebuilt from the
      // DISPLAY rows (`resultFromRows(rows)`), which (a) dropped every figure a
      // row does not carry — calories, food, days, the party — and (b) adopted
      // the checklist's stale spelling, so a pack row of 0.3 L was frozen as
      // this trip's recommendation and every surface stated 0.4 L beside the
      // card's 1.1 L (user report 2026-11-22). Only the user's OWN stepped
      // amounts ride on top of the plan; a drifted pack row is reconciled into
      // the checklist by mount (`_planDriftedFromPack`), never back into the plan.
      // FREEZE THE TRIP'S PLAN — `tripPlanResult` (frozen plan, else the engine
      // on the trip draft, with the user's own steps applied) and nothing else.
      // This snapshot is what every trip surface quotes after a restart, so the
      // DASHBOARD SANDBOX is never a candidate (user instruction 2026-11-22:
      // "never carry the dashboard hydration simulation data into the active
      // trip"). It used to be one — the confirm read the dialled dashboard
      // scenario first, which is how an opened trip came to state 4.4 L planned /
      // 124% of the day beside the card's own 1.1 L / 1,000 kcal (user report
      // 2026-11-22). A surface with no trip has no deploy stamp, so there is
      // nothing to freeze there; and a bridge that cannot answer for the plan
      // freezes the trip's own rows below, never a simulation.
      var plan = null;
      if (typeof hsc.tripPlanResult === 'function') {
        // WITH THE MEAL PICKS' WATER AND FOOD, like every other caller in this
        // file (`_scenario`, `_recalculatePlan`). Asked bare, the plan was
        // priced without `cookWaterL`, so it carried `cookWaterL: 0` and
        // `deriveHydrationRows` emitted no Cook & soak water row — and this
        // snapshot is what every surface quotes afterwards, so the meals' share
        // of the bag disappeared the moment a trip froze (user report
        // 2026-12-11: "water for cooking disappeared after I packed").
        try {
          plan = hsc.tripPlanResult(_draft(), undefined, { cookWaterL: _cookWaterL(), foodKgCarried: _pickedFoodKg() });
        } catch (_) { plan = null; }
      }
      var result = null;
      if (plan && typeof plan === 'object') {
        // ONE ARITHMETIC FOR A RE-STATED PLAN. This copy inferred the animals'
        // share as `total - human` and wrote it into the frozen plan, so a plan
        // whose human figure was the whole carry froze the animals at 0 — the
        // snapshot then drew Pet Food and no Pet Water on every surface, and the
        // row came back only when the trip re-derived (user report 2026-12-03:
        // "when I pack something … some of the elements of the list
        // disappeared"). The stepped amounts ARE plan figures, so the store that
        // owns plan figures states them (`applyPlanAdjust`, which reads the
        // animals' own shares first).
        if (typeof hsc.applyPlanAdjust === 'function') {
          result = hsc.applyPlanAdjust(plan, _packAdjust);
        } else {
          result = {};
          for (var pk in plan) {
            if (Object.prototype.hasOwnProperty.call(plan, pk)) result[pk] = plan[pk];
          }
          var human = Number(result.humanWater || result.totalWater || 0);
          var pet = (typeof hsc.petsWaterShare === 'function')
            ? hsc.petsWaterShare(result, human)
            : Number(result.petWater || Math.max(0, Number(result.totalWater || 0) - human));
          if (_packAdjust.water > 0) human = Number(_packAdjust.water);
          if (_packAdjust.petWater > 0) pet = Number(_packAdjust.petWater);
          result.humanWater = human;
          result.petWater = pet;
          result.totalWater = Math.round((human + pet) * 100) / 100;
          if (_packAdjust.tabs > 0) result.electrolytes = Math.round(Number(_packAdjust.tabs));
          var humanFood = Number(result.humanFoodKg || result.foodKg || 0);
          if (_packAdjust.petFood > 0) {
            result.foodKg = Math.round((humanFood + Number(_packAdjust.petFood)) * 1000) / 1000;
          }
        }
      } else if (_hasTrip() && typeof hsc.resultFromRows === 'function') {
        // A trip that cannot answer through the bridge still freezes from ITS
        // rows — the same rows the checklist carries. On a trip-less surface the
        // rows may be the sandbox's, so nothing is frozen at all (there is no
        // deploy stamp to freeze against either).
        result = hsc.resultFromRows(rows);
      }
      if (!result || !hsc.freezeTripResult(result)) return;
      // The frozen plan is this trip's answer now; a cached pre-freeze read must
      // not outlive it (costs one extra pass on the DEPLOY paint, never stale).
      _invalidatePlanCache();
      // The pack derives its rows from this announcement channel: without it the
      // checklist kept the pre-freeze 0.7 L until the next repaint.
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
          && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('td:hydration-changed', { detail: { result: result, trip: true } }));
      }
    } catch (_) { /* no freeze seam → the live plan keeps */ }
  }

  /**
   * Re-derive a DEPLOYED trip's plan (user request 2026-11-22).
   *
   * The freeze is what keeps a mid-trip draft edit from moving the
   * recommendation on its own; it must not also make a corrected engine
   * unreachable. The act is explicit and confirmed with the numbers it is about
   * to change, because it rewrites what every surface states mid-trip. The new
   * plan is announced on `td:hydration-changed` — the channel the Gear Pack
   * already listens to — and this panel repaints from the same answer.
   *
   * `onDone` is the mount's repaint; the confirmation may outlive the click, so
   * it is passed in rather than captured from a scope that can tear down.
   */
  function _recalculatePlan(onDone) {
    var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
    if (!hsc || typeof hsc.recalculateTripPlan !== 'function') return;
    var before = null;
    try { before = hsc.frozenTripResult ? hsc.frozenTripResult() : null; } catch (_) { before = null; }
    if (!before) return;   // not deployed: the live plan is already current
    var run = function () {
      var next = null;
      try { next = hsc.recalculateTripPlan(null, null, { cookWaterL: _cookWaterL(), foodKgCarried: _pickedFoodKg() }); } catch (_) { next = null; }
      if (!next || typeof next !== 'object') return;
      try {
        if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function'
            && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new window.CustomEvent('td:hydration-changed', { detail: { result: next, trip: true } }));
        }
      } catch (_) { /* the repaint below still states it here */ }
      if (typeof onDone === 'function') { try { onDone(); } catch (_) { /* the panel reports its own failure */ } }
    };
    var water = Number(before.humanWater || before.totalWater || 0);
    var food = Number(before.humanFood || before.foodKg || 0);
    var body = _t('panel.hydrationNutrition.recalculateBody',
      'This trip started on {water} of water and {food} of food. The plan will be re-derived from its current details, and every surface will state the new numbers.')
      .replace('{water}', water.toFixed(1) + ' L')
      .replace('{food}', food.toFixed(2) + ' kg');
    if (typeof window !== 'undefined' && typeof window.globalShowConfirmDialogV2 === 'function') {
      try {
        window.globalShowConfirmDialogV2({
          title: _t('panel.hydrationNutrition.recalculateTitle', 'Recalculate this trip’s plan?'),
          message: body,
          confirmLabel: _t('panel.hydrationNutrition.recalculateConfirm', 'Recalculate'),
          cancelLabel: _t('panel.common.cancel', 'Cancel'),
          iconHtml: '↻',
          onConfirm: run
        });
        return;
      } catch (_) { /* no dialog seam → run directly below */ }
    }
    run();
  }

  var _packAdjust = { water: null, tabs: null, petWater: null, petFood: null };
  // Did THIS mount already hand the plan's rows to the checklist? The mount does
  // it when a stepped amount or a drifted plan has to be stated before the first
  // paint, and the automatic sync runs on the same paint — without this flag it
  // re-handed the same rows, a second reconcile and a second repaint for one
  // paint (pinned by "the mount hands the plan rows over once").
  var _planRowsHanded = false;
  // A GRADUAL WATER STEP (user request 2026-12-14: "allow me to change the water
  // more gradually"). 0.25 L a press asked the person to overshoot the figure
  // they wanted and step back. A litre is stored and shown to one decimal, so
  // 0.1 L is the smallest step the row can state — every press moves the number
  // on screen, and no press can land on an amount the row cannot spell.
  var _ADJUST_STEPS = { water: 0.1, tabs: 1, petWater: 0.1, petFood: 0.01 };

  // ── The plan's stepped amounts, PERSISTED ─────────────────────────────────
  //
  // A stepped amount used to live in this session map plus a write into the
  // checklist row's NAME. That is enough while a checklist is listening, and
  // nothing at all when one is not — the planner open on its own, the gear
  // checklist not mounted, a press between the two — so the next paint put the
  // engine's figure back here while the pack drew its own, and one trip stated
  // 1.0 L and 0.4 L (user report: "they are still different. not in synch").
  //
  // This key is the PANEL's own record of what the person chose. It is keyed by
  // the trip bucket the picks use and holds only the four adjustable amounts, so
  // it can never resurrect a meal, a pick or a plan — and mount() hands it back
  // to the checklist as soon as a surface that owns one is listening.
  var _ADJUST_KEY = 'td_hnp_plan_adjust';
  var _ADJUST_KEYS = { water: 1, tabs: 1, petWater: 1, petFood: 1 };
  var _ADJUST_TRIPS_MAX = 20;

  /**
   * THE BUCKET A SANDBOX WRITES TO (user instruction 2026-11-22: "save this in a
   * sandbox and never associated with a trip").
   *
   * With no trip the stepped amounts were filed under the bucket the picks use
   * (`draft:current`) — which is also the key `tripPlanResult` reads before a
   * trip's dates exist, so a 70.9 L Water Carry dialled in the simulator became
   * the starting plan of the next trip. A sandbox figure now lives in a bucket
   * no trip key can equal; the service refuses that bucket for a trip's plan and
   * reads it only when the sandbox asks (`sandboxPlanResult`).
   *
   * Keep in step with `SANDBOX_ADJUST_BUCKET` in `src/services/HydrationScenario.mjs`.
   */
  var _SANDBOX_ADJUST_KEY = 'sandbox:current';
  /**
   * The SANDBOX's stepped amounts are never stored either (user instruction
   * 2026-11-30: "do not store anywhere any of those elements if dashboard live
   * simulator"). A handed amount is a figure dialled in the moment, so it lives
   * here for the length of the page and the stored document never names the
   * sandbox bucket — a reload is a fresh scenario, not yesterday's taps.
   *
   * A historical `sandbox:current` entry is still READ ONCE (migration), so a
   * figure dialled under the old rule is not silently dropped; the next write
   * removes it from the document.
   */
  var _sandboxAdjust = null;

  /** This surface's stepped-amount bucket: the trip's, or the sandbox's. */
  function _adjustBucket() {
    if (!_hasTrip()) return _SANDBOX_ADJUST_KEY;
    // ONE OWNER for the bucket (the engine's `planAdjustKey`), which scopes it to
    // the CREATED trip — the stepper, the mount and every plan reader that asks
    // `readPlanAdjust` then name the same per-trip bucket, and a previous trip's
    // stepped amounts cannot be read as this one's.
    try {
      var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      if (hsc && typeof hsc.planAdjustKey === 'function') {
        var k = hsc.planAdjustKey(_draft());
        if (k) return String(k);
      }
    } catch (_) { /* fall through to the panel's own rule */ }
    try { return _tripKey(); } catch (_) { return ''; }
  }

  function _adjustStore() {
    try {
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      var raw = ls ? String(ls.getItem(_ADJUST_KEY) || '') : '';
      var parsed = raw ? JSON.parse(raw) : null;
      return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch (_) { return {}; }
  }

  /** This trip's stepped amounts, in the stepper's own units. */
  function _readAdjust() {
    var out = { water: null, tabs: null, petWater: null, petFood: null };
    var key = '';
    try { key = _adjustBucket(); } catch (_) { key = ''; }
    // The simulator's own bucket: memory first (see `_sandboxAdjust`), adopting
    // a stored entry once as its migration source.
    if (key === _SANDBOX_ADJUST_KEY) {
      if (!_sandboxAdjust) {
        var adopted = {};
        try {
          var legacy = _adjustStore()[_SANDBOX_ADJUST_KEY];
          if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
            Object.keys(_ADJUST_KEYS).forEach(function (k) {
              var n = Number(legacy[k]);
              if (isFinite(n) && n > 0) adopted[k] = n;
            });
          }
        } catch (_) { /* unreadable history → nothing adopted */ }
        _sandboxAdjust = adopted;
      }
      Object.keys(_ADJUST_KEYS).forEach(function (k) {
        var n = Number(_sandboxAdjust[k]);
        if (isFinite(n) && n > 0) out[k] = n;
      });
      return out;
    }
    var store = _adjustStore();
    var mine = (key && store[key] && typeof store[key] === 'object' && !Array.isArray(store[key]))
      ? store[key] : null;
    if (!mine) return out;
    Object.keys(_ADJUST_KEYS).forEach(function (k) {
      var n = Number(mine[k]);
      if (isFinite(n) && n > 0) out[k] = n;
    });
    return out;
  }

  /** Record the current figures for this trip (and forget a trip that has none). */
  function _writeAdjust() {
    try {
      var ls = (typeof window !== 'undefined') ? window.localStorage : null;
      if (!ls) return;
      var key = '';
      try { key = _adjustBucket(); } catch (_) { key = ''; }
      if (!key) return;
      var all = _adjustStore();
      var mine = {};
      Object.keys(_ADJUST_KEYS).forEach(function (k) {
        var n = Number(_packAdjust[k]);
        if (isFinite(n) && n > 0) mine[k] = n;
      });
      if (key === _SANDBOX_ADJUST_KEY) {
        // Never written: the memory takes it, and a legacy entry goes away.
        _sandboxAdjust = mine;
        delete all[key];
      } else if (Object.keys(mine).length) all[key] = mine;
      else delete all[key];
      // Bounded: four numbers a trip, the newest trips kept. A key that can only
      // ever hold amounts cannot grow into a second copy of the plan.
      var trips = Object.keys(all);
      while (trips.length > _ADJUST_TRIPS_MAX) { delete all[trips.shift()]; }
      ls.setItem(_ADJUST_KEY, JSON.stringify(all));
      // A stepped amount is a NEW PLAN FIGURE, so the card that states the plan
      // has to hear about it: the hydration card's mini states this number and
      // used to keep the engine's old one until a reload (user report: "here …
      // still shows the old values"). Same announcement shape as the scenario
      // write at `td:hydration-changed`.
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function'
        && typeof window.CustomEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('td:hnp-plan-adjust-changed'));
      }
    } catch (_) { /* the session keeps it */ }
  }

  function _adjustKeyForRow(row) {
    var k = row && row._hydKey;
    if (k === 'water') return 'water';
    if (k === 'electrolytes') return 'tabs';
    // The animals' rows are the user's too (user request: "let me adjust the
    // pet and pet food"): the engine computes them from the pet's weight and
    // the trip, and a hand on either one renames the row exactly as the human
    // amounts do — it never rescales anything else, because each row carries
    // its OWN key.
    if (k === 'petWater') return 'petWater';
    if (k === 'petFood') return 'petFood';
    return null;
  }

  /** The amount a row's name states, as a number (null when it states none). */
  function _rowAmount(row) {
    var key = _adjustKeyForRow(row);
    if (!key) return null;
    if (key === 'tabs') return Math.round(Number(row && row.weight) / 5) || 0;
    return Number(row && row.weight) / 1000 || 0;
  }

  /** Does the plan hold at least one picked meal (servings > 0)? */
  function _hasPickedMeals() {
    try {
      var store = _meals();
      if (!store) return false;
      var chosen = store.getSelection(_tripKey()) || {};
      for (var id in chosen) {
        if (Object.prototype.hasOwnProperty.call(chosen, id) && Number(chosen[id]) > 0) return true;
      }
    } catch (_) { /* no store → nothing is picked */ }
    return false;
  }

  /**
   * The rows the card's bulk action writes — ONE subject for the button's count,
   * its title, the section's verdict and the press itself.
   *
   * It is the plan's own row list: the engine derives no aggregate "Food
   * Rations" row (the plan's food is its MEALS), so the list the card draws is
   * the list the press hands over.
   */
  function _bulkSubjectRows() {
    return _adjustedDerivedRows() || [];
  }

  function _carriedRowNames() {
    try {
      var rows = _bulkSubjectRows();
      var names = [];
      for (var i = 0; i < rows.length; i++) {
        if (!rows[i] || !rows[i].name) continue;
        // The animals' water is a LINE inside the Water Carry, not a subject of
        // its own (see `_isPetWaterRowName`).
        if (rows[i]._hydKey === 'petWater') continue;
        names.push(String(rows[i].name));
      }
      return names;
    } catch (_) { return []; }
  }


  /**
   * The row's BASE label — its name without the amount the plan baked into it
   * ("Water Carry 2.8L" → "Water Carry", "Electrolyte Tabs x2" →
   * "Electrolyte Tabs").
   *
   * The engine states `item` on most rows but not all, and every seam below
   * reconciles BY BASE: `syncPlanRows` keys its payload on it and
   * `carriedRowFor` looks the pack's spelling up with it. Reading `row.item`
   * alone therefore left a row with no `item` unwritable and unreadable — the
   * stepper moved the figure on screen, the checklist kept the plan's amount,
   * and a fresh paint (which drops the session step) showed the old value again
   * (user report: the water row does not update, "and if I close and I open the
   * app, it shows here the old values").
   */
  function _rowBaseLabel(row) {
    var item = String((row && row.item) || '').trim();
    if (item) return item;
    var name = String((row && row.name) || '').trim();
    if (!name) return '';
    var m = /^(.*?)\s(?:x\d+|\d+(?:\.\d+)?(?:L|kg))$/.exec(name);
    return m && m[1] ? String(m[1]).trim() : name;
  }

  /**
   * The rows the pack will be asked for, with the user's adjustments applied.
   *
   * The NAME carries the amount ("Water Carry 2.8L"), so an adjusted row is a
   * renamed row — the pack's own vocabulary, not a new field. Everything else
   * (`item`, category, subcategory) is carried through untouched, so the row
   * still files where the engine put it. Each row has its OWN adjust key, so a
   * hand on the dog's water cannot rescale the human carry (and vice versa).
   */
  function _adjustedDerivedRows(planRows) {
    var rows = planRows || _derivedPackRows();
    if (!rows) return null;
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row) continue;
      var key = _adjustKeyForRow(row);
      // THE ROW STATES THE PLAN, not whatever spelling the checklist holds. A
      // step is persisted for the trip (`td_hnp_plan_adjust`, hydrated into
      // `_packAdjust` on mount), so the user's OWN figure is still here — but a
      // checklist row an OLDER plan wrote is not a choice, and adopting it made
      // the card put "Water Carry 300 g / 0.3 L" under a plan of 1.1 L (user
      // report 2026-11-22). Drift in the other direction is reconciled by mount
      // (`_planDriftedFromPack` → `_syncDerivedRowsToPack`): the bag is moved
      // onto the plan, the plan is never moved onto the bag.
      var value = (key && _packAdjust[key] != null) ? Number(_packAdjust[key]) : null;
      // `item` is the row's base label — the name without its amount. Without it
      // the amount cannot be restated ("Water Carry 1.0L 1.3L") and no seam can
      // reconcile the row, so it is derived from the row's own name when the
      // engine did not state it (`_rowBaseLabel`).
      var item = _rowBaseLabel(row);
      if (!key || !item || value == null || !isFinite(value) || value <= 0) {
        if (!item || String(row.item || '') === item) { out.push(row); continue; }
        var plain = {};
        for (var pk in row) {
          if (Object.prototype.hasOwnProperty.call(row, pk)) plain[pk] = row[pk];
        }
        plain.item = item;
        out.push(plain);
        continue;
      }
      var copy = {};
      for (var k in row) {
        if (Object.prototype.hasOwnProperty.call(row, k)) copy[k] = row[k];
      }
      copy.item = item;
      // THE WATER ROW IS THE WHOLE BAG, NOT THE DRINKING SHARE. The step moves
      // the person's drinking water; the meals' water and the animals' bottles
      // ride the same litres and are listed under this row as shares. Stating
      // the step alone gave the pack "Water Carry 5.2L / 5.20 kg" beside a
      // planner card reading 1.0 L for the same trip — one bag, two litres, and
      // the pack counted the difference (user report 2026-12-14: "the water
      // shown here it is completely wrong … not synched with real trip or the
      // hydration and nutrition plugin"). This is the list the pack mirrors, so
      // the figure has to be the one the row stands for.
      if (key === 'water') {
        var extraL = 0;
        for (var ri = 0; ri < rows.length; ri++) {
          var rk = String((rows[ri] && rows[ri]._hydKey) || '');
          if (rk !== 'cookWater' && rk !== 'petWater') continue;
          var rw = Number(rows[ri].weight != null ? rows[ri].weight : rows[ri].wt) || 0;
          var radj = Number(_packAdjust[rk]);
          extraL += (isFinite(radj) && radj > 0) ? radj : (Math.round(rw) / 1000);
        }
        if (extraL > 0) value = Math.round((value + extraL) * 100) / 100;
      }
      if (key === 'tabs') {
        var tabsN = Math.round(value);
        // One tab is the row itself: the suffix only says something above 1
        // (user request: "Electrolyte tabs x1" → "Electrolyte tabs").
        copy.name = item + (tabsN > 1 ? ' x' + tabsN : '');
        copy.weight = tabsN * 5;
      } else {
        var litres = (key === 'water' || key === 'petWater');
        var fmt = litres ? value.toFixed(1) + 'L' : value.toFixed(2) + 'kg';
        copy.name = item + ' ' + fmt;
        copy.weight = Math.round(value * 1000);
      }
      out.push(copy);
    }
    // A CAP PACKS THE CAP — IN THE CHECKLIST TOO (user report 2026-12-09: the
    // plan card read "⚠ pack 3 L · gather 7.7 L" beside a gear checklist
    // carrying "Water Carry 6.7L" — the trip's REQUIREMENT, written into the bag
    // as if one leg could carry it). These rows are the one place the card and
    // the checklist meet, so the resupply split renames the row it applies to:
    // the bag states the litres it holds, and the amount picked up on the way
    // travels on the row. A STEPPED amount is the person's own figure and is
    // never overruled; the plan's own figure is.
    try {
      var scenNow = _currentScenario();
      for (var ri = 0; ri < out.length; ri++) {
        var rr = out[ri];
        var rkey = String((rr && rr._hydKey) || '');
        if (rkey !== 'water' && rkey !== 'food') continue;
        var stepKeyR = _adjustKeyForRow(rr);
        if (stepKeyR && _packAdjust[stepKeyR] != null) continue;
        var figsR = _resupplyFigures(scenNow, rkey);
        if (!figsR) continue;
        var packL = Number(figsR.pack);
        if (!(packL > 0)) continue;
        var baseR = _rowBaseLabel(rr);
        if (!baseR) continue;
        var capped = {};
        for (var ck in rr) {
          if (Object.prototype.hasOwnProperty.call(rr, ck)) capped[ck] = rr[ck];
        }
        capped.item = baseR;
        capped.name = baseR + ' ' + (rkey === 'water' ? packL.toFixed(1) + 'L' : packL.toFixed(2) + 'kg');
        capped.weight = Math.round(packL * 1000);
        capped._gather = figsR.gather;
        capped._gatherUnit = rkey === 'water' ? 'L' : 'kg';
        out[ri] = capped;
      }
    } catch (_) { /* the plan's own rows stand */ }
    return out.length ? out : null;
  }

  /**
   * The amount a stepped row is CARRYING at, as the PACK states it.
   *
   * A step is persisted as the checklist row's name ("Electrolyte Tabs x2"), and
   * this card's stepper is session state — so a fresh paint re-derived the plan's
   * number and the two surfaces stated different amounts for one row (user
   * report: "when I added a unit from 1 to 2. in the gear checklist I still see
   * x1 only. we need to sync pls"). The pack owns that parse; this asks it
   * through the same bridge everything else here reads, and the key it answers
   * with is the row's own `_hydKey` vocabulary (`electrolytes`, not `tabs`).
   * Null when the pack has no row for the base — the plan's figure then stands.
   */
  function _carriedFromPack(key, planRows) {
    try {
      var bridge = _packBridge();
      if (!bridge || typeof bridge.carriedRowFor !== 'function') return null;
      var rows = planRows || _derivedPackRows() || [];
      var base = '';
      for (var i = 0; i < rows.length; i++) {
        if (_adjustKeyForRow(rows[i]) !== key) continue;
        base = _rowBaseLabel(rows[i]);
        break;
      }
      if (!base) return null;
      var found = bridge.carriedRowFor(base, key === 'tabs' ? 'electrolytes' : key);
      var grams = found ? Number(found.grams) : 0;
      if (!(grams > 0)) return null;
      // Back from grams to the unit this stepper steps in (5 g a tab, 1 kg a
      // litre) — the same arithmetic `_adjustedDerivedRows` writes.
      if (key === 'tabs') return Math.round(grams / 5);
      return Math.round((grams / 1000) * 100) / 100;
    } catch (_) { return null; }
  }

  /**
   * Has the PLAN moved on since the checklist was written?
   *
   * The card's unstepped rows are the plan's now (`_adjustedDerivedRows`), so a
   * checklist still holding an older amount would state one figure here and
   * another in the pack. This asks the pack which of the plan's rows it carries
   * at a DIFFERENT amount — the case a new scenario, a new activity or a new
   * duration creates — so `mount` can hand the current plan over instead of
   * leaving the two surfaces disagreeing (user report: the card warned
   * "Less than the plan recommends" about its own, stale, pack figure).
   */
  function _planDriftedFromPack() {
    try {
      var bridge = _packBridge();
      if (!bridge || typeof bridge.carriedRowFor !== 'function') return false;
      var rows = _derivedPackRows() || [];
      for (var i = 0; i < rows.length; i++) {
        var key = _adjustKeyForRow(rows[i]);
        // A stepped row is the person's figure: it is handed over by the mount
        // that has one, never "corrected" back to the plan.
        if (!key || _packAdjust[key] != null) continue;
        var want = _rowAmount(rows[i]);
        if (!(want > 0)) continue;
        var carried = _carriedFromPack(key, rows);
        if (carried != null && Math.abs(carried - want) > 0.001) return true;
      }
      return false;
    } catch (_) { return false; }
  }

  /** The stepper value: the user's own figure, or the plan's (the human share). */
  function _adjustValueFor(key, planRows) {
    if (_packAdjust[key] != null) return Number(_packAdjust[key]);
    // The PLAN's row amount — not the checklist's spelling, for the same reason
    // `_adjustedDerivedRows` reads the plan (a stale pack row is not a step).
    var rows = planRows || _derivedPackRows() || [];
    for (var i = 0; i < rows.length; i++) {
      if (_adjustKeyForRow(rows[i]) === key) return _rowAmount(rows[i]);
    }
    return 0;
  }

  function _fmtAdjustValue(key, value) {
    if (key === 'water' || key === 'petWater') return Number(value).toFixed(1) + ' L';
    if (key === 'tabs') return Math.round(value) + ' tabs';
    return Number(value).toFixed(2) + ' kg';
  }

  /**
   * Push the planner's adjusted rows into the checklist — ONE writer, because
   * the amount has two homes (this card's stepper and the same row's stepper in
   * the GEAR CHECKLIST) and they must state one figure.
   *
   * `syncPlanRows` reconciles by BASE, so a row the pack already carries is
   * RENAMED at the chosen amount rather than joined by a second one. The base
   * travels with the name on purpose: a payload that carried only the amount was
   * skipped row by row and answered `{ changed: false }` — the stepper moved the
   * figure on screen and the pack never heard about it (user request: "if pack
   * sync auto and I change the amount of water … I shouldn't need to manually
   * click on add to pack").
   */
  /**
   * THE TRIP'S PICKS, AS CHECKLIST ROWS.
   *
   * The band in the gear checklist is a MIRROR of the "On this trip" card, so the
   * card's own writer hands it its rows — the same way the hydration rows travel
   * (user instruction 2026-12-05: meals and water "should always autosync with
   * whatever the hydration and nutrition ON THIS TRIP has"). Deriving them only
   * inside the pack meant the pack had to guess which meal bucket this card was
   * writing; here the key is the card's own, so the rows cannot miss.
   *
   * `universe` is every meal the library knows, which is what lets the pack's
   * writer tell "a pick that left the plan" (remove it) from "the reader's own
   * gear that happens to be named like a meal" (never touch it).
   */
  function _planMealPackRows() {
    var M = _meals();
    if (!M || typeof M.listLibrary !== 'function') return null;
    var picked = _chosenNow();
    var lib = [];
    try { lib = M.listLibrary() || []; } catch (_) { return null; }
    var rows = [];
    var universe = [];
    for (var i = 0; i < lib.length; i++) {
      var meal = lib[i];
      if (!meal || !meal.id) continue;
      var name = _mealDisplayName(meal);
      if (!name) continue;
      universe.push(name);
      var servings = Math.max(0, Math.round(Number(picked[meal.id]) || 0));
      if (servings <= 0) continue;
      var grams = Math.round((Number(meal.grams) || 0) * servings);
      if (!(grams > 0)) continue;
      rows.push({
        name: name,
        grams: grams,
        category: 'Cook & Hydration',
        sub: 'Food',
        servings: servings,
        icon: String(meal.icon || ''),
      });
    }
    return { rows: rows, universe: universe };
  }

  /**
   * PUT THE TRIP'S PLAN IN THE TRIP (the trip gate's `plan` section).
   *
   * The card is this section's only writer, and every other surface — the gear
   * checklist's band, an export, an archived trip — reads it instead of
   * re-deriving which store bucket the picks were filed under (report
   * 2026-12-05: the band mirrored the trip's water and none of its meals).
   * A trip that predates the gate answers null, and readers keep their own
   * derivation as the fallback, so nothing has to be migrated in one jump.
   */
  function _writeTripGatePlan() {
    if (!_hasTrip()) return;
    try {
      var payload = _planMealPackRows();
      if (!payload) return;
      var rows = _adjustedDerivedRows() || [];
      var hydration = rows.map(function (r) {
        return {
          key: (r && r._hydKey) || '',
          name: (r && r.name) || '',
          grams: r ? (r.weight != null ? r.weight : r.wt) : 0,
          amount: (r && r.amount != null) ? r.amount : null,
        };
      });
      var TG = (typeof window !== 'undefined') ? window.TripGate : null;
      if (!TG || typeof TG.writeGateSection !== 'function') return;
      TG.writeGateSection('plan', { meals: payload.rows, hydration: hydration });
    } catch (_) { /* the town's gate is best-effort — never block the card */ }
  }

  /** Hand the picks to the pack's own writer when this surface is a TRIP's. */
  function _syncPlanMealsToPack() {
    if (!_hasTrip()) return;
    // The trip's own record first, so the plan exists for EVERY reader even on a
    // surface with no gear checklist mounted.
    _writeTripGatePlan();
    try {
      var bridge = _packBridge();
      if (!bridge || typeof bridge.syncPlanMeals !== 'function') return;
      var payload = _planMealPackRows();
      if (!payload) return;
      bridge.syncPlanMeals(payload);
    } catch (_) { /* the pack owns the write */ }
  }

  function _syncDerivedRowsToPack(sourceRows) {
    // A SIMULATOR'S ROWS NEVER LEAVE THE SIMULATOR (user instruction 2026-11-30:
    // "those dashboard hydration live simulator values … never!!! should be
    // carried anywhere else but the dashboard. never on a real trip").
    //
    // `_hasTrip()` is the exact predicate these rows were DERIVED under —
    // `_computeDerivedPackRows` answers `_scenario()` (the trip's plan) when it
    // is true and `_simScenario()` (the dialled what-if) when it is false — so
    // when it is false there is nothing here to hand over but a simulation.
    // Writing one into `td_gear_checklist` is how a dashboard what-if became a
    // real trip's packing list: Water Carry 7.8 L, Electrolyte Tabs x16, Pet
    // Water 0.1 L (report 2026-11-30), carried into the next trip's pack. The
    // old guard was the PACK's lock alone, which says nothing about where the
    // numbers came from — an unlocked checklist took them, and a MOUNT did the
    // writing (`stepped` reads the SANDBOX adjust bucket on this surface), so no
    // press was involved.
    if (!_hasTrip()) return;
    // The MEALS first: they are the picks the reader just made, and they travel
    // through the same writer even when no hydration row is outstanding (the
    // early return below is about the water, not about the food).
    _syncPlanMealsToPack();
    // …AND THE ANIMALS' WATER LEAVES THE CHECKLIST (user report 2026-12-11:
    // "still happening it shows the pet water as an independent row"). Its
    // litres ride in the Water Carry, but a checklist written by an earlier
    // build still holds the row, and the pack card's own sweep runs on ITS
    // mount — which the Active Trip's plan section does not depend on. This
    // panel is the row's author, so it is the surface that takes it back, on a
    // surface that is certainly painted.
    try { _sweepPetWaterChecklistRows(_packBridge()); } catch (_) { /* best-effort */ }
    // THE BRIDGE IS THE TEST, not `_packAvailable()`. That predicate answers
    // "does this panel DRAW the pack strip" — and it answers false on the
    // dashboard, where the gear checklist is a WIDGET beside the card rather
    // than a strip inside it. Using it here meant a step wrote nothing: the side
    // card stated 1.3 L while the checklist kept re-deriving the plan's 0.4 L
    // (user report: a Water Carry row at 1.30 kg here, "but here it is not
    // updated" in the pack). `_packBridge()` already fails closed when no
    // checklist is listening, so it is the honest guard.
    try {
      var bridge = _packBridge();
      // `sourceRows` lets a drift reconcile push the PLAN's own figures (an
      // unstepped row the checklist still carries at an older amount), while a
      // step hands over the person's figure — the only two writers of an amount.
      // PET WATER IS NEVER HANDED OVER (user request 2026-12-11: "pet water
      // shouldn't be an independent row anymore"). Its litres are already
      // inside the Water Carry figure the plan states (one bag holds drinking,
      // cooking and the animals' water), and the plan's own card draws the
      // animal's share as a line beneath the carry. Writing it as a checklist
      // row made a row that could never be ticked by itself while its litres
      // sat packed in the carry above it.
      var rows = (sourceRows || _adjustedDerivedRows() || []).filter(function (r) {
        return !(r && r._hydKey === 'petWater');
      });
      if (!bridge || !rows.length) return;
      var payload = rows.map(function (r) {
        return {
          name: r && r.name,
          item: r && _rowBaseLabel(r),
          weight: r ? (r.weight != null ? r.weight : r.wt) : 0,
          category: r && r.category,
          sub: r && r.sub,
          // The row's OWN hydration key, so the quick-add path below can ask
          // the pack which spelling of this base it is carrying (see `oldName`).
          hydKey: r && r._hydKey,
          // The part of a capped row that is PICKED UP on the way (see
          // `_adjustedDerivedRows`), stated beside the amount the bag holds.
          gather: r && r._gather,
          gatherUnit: r && r._gatherUnit
        };
      });
      // The plan's OWN reconcile when the pack publishes one…
      if (typeof bridge.syncPlanRows === 'function') {
        // The reconcile is often the ONLY writer of a step (AUTO renames the row
        // to the stepped amount, so the per-row check below finds the desired
        // spelling already there and writes nothing).
        try { bridge.syncPlanRows(payload); } catch (_) { /* the pack owns the write */ }
      }
      // …then a PER-ROW check, because the summary is not a statement about this
      // row: `syncPlanRows` can report a change for one base while another row's
      // amount never moved (its payload key was missing, or the pack held a
      // spelling it could not place), and the old gate then skipped the row that
      // was actually wrong. Each row asks the pack what it is CARRYING and writes
      // only when that differs from the figure on screen — so a step lands, a
      // repaint after it is idempotent, and the tick on the row is untouched
      // (`addMealRow` renames rather than re-adding).
      for (var wi = 0; wi < payload.length; wi++) {
        var wRow = payload[wi];
        if (!wRow || !wRow.name || !wRow.item) continue;
        var wantNow = '';
        try {
          var carried = (bridge.carriedRowFor)
            ? bridge.carriedRowFor(wRow.item, wRow.hydKey || '')
            : null;
          wantNow = (carried && carried.name) ? String(carried.name) : '';
        } catch (_) { wantNow = ''; }
        // The pack already states this amount: nothing to write.
        if (wantNow === String(wRow.name)) continue;
        try {
          // THE BASE'S CURRENT SPELLING, so the write MOVES the row instead of
          // joining it with a second one. A step persists as the row's name, so
          // writing "Water Carry 0.7L" while the checklist still holds "Water
          // Carry 0.4L" is two rows for one garment — and the old one is the row
          // that keeps stating the previous grams. Handed back as `oldName`, the
          // pack renames through its own checklist writer, so the tick and the
          // row's decisions travel with it.
          // NO CHECKLIST ROW (user instruction 2026-12-12: one way, read-only).
          // The stepped amount is already in the trip's plan section, written at
          // the top of this pass, and that is what the checklist reads.
          void wantNow;
        } catch (_) { /* the pack owns the write */ }
      }
      // PAINT NOW (user request: "make the meal planner's stepper repaint the
      // gear checklist immediately instead of one deferred tick later"). The
      // pack's list-change channel is deferred by design — a writer repaints its
      // own surface first — and this writer's surface is NOT the pack, so the
      // checklist beside it drew the old amount until a later tick. `refresh` is
      // the pack's own paint, asked for once after the step's writes.
      // EVERY step asks for the paint, not only the ones that wrote here: the
      // row can already sit at the stepped amount in the checklist (written by an
      // earlier step, or by the reconcile above) while the card on screen is
      // still the render from before it — which is exactly the user report
      // "it still shows the old water carry". A no-op paint is cheap; a stale
      // one is the bug.
      if (typeof bridge.refresh === 'function') {
        try { bridge.refresh(); } catch (_) { /* the deferred announce repaints */ }
      }
    } catch (_) { /* the pack owns the write */ }
  }

  /**
   * ONE step on a derived row's amount, from whichever surface asked.
   *
   * Quantised to the precision the row NAME states (1 decimal for litres, 2 for
   * kilograms, whole tabs), so the figure on screen, the row's name and the
   * grams the pack receives are one number — a 0.25 L step that named "1.3L" but
   * weighed 1250 g would be three answers to one question. Bounds match the
   * planner's own: a row cannot be stepped below a positive amount.
   */
  function _applyAdjustStep(key, dir) {
    if (!key || !dir) return false;
    var step = _ADJUST_STEPS[key] || 1;
    var start = _adjustValueFor(key);
    var litres = (key === 'water' || key === 'petWater');
    var scale = key === 'tabs' ? 1 : (litres ? 10 : 100);
    var next = Math.round(Math.round((start + dir * step) * 100) / 100 * scale) / scale;
    var min = key === 'tabs' ? 1 : (litres ? 0.1 : 0.01);
    var clamped = Math.max(min, next);
    if (clamped === start) return false;
    _packAdjust[key] = clamped;
    _writeAdjust();
    _syncDerivedRowsToPack();
    return true;
  }

  /**
   * Put the plan's own amounts back on this trip's rows — the way out of a step
   * that outlived the plan it was stepped against.
   *
   * A stepped amount is the PERSON's figure, so nothing overwrites it: not a
   * new scenario, not a corrected day count, not the mount's drift reconcile
   * (`_planDriftedFromPack` skips a stepped key on purpose). That is right while
   * the step still means something, and wrong after the trip changed underneath
   * it — a two-day walk priced at 4.3 L kept the 1.0 L Water Carry that was
   * stepped against a one-day plan (user report 2026-12-04: "for this trip seem
   * super low"), and the only control that cleared it was Reset, which also
   * throws the trip's picks, its shelf and its shopping list away.
   *
   * So this is Reset's OTHER half: drop the four stepped amounts and hand the
   * PLAN's rows to the checklist. `_derivedPackRows()` rather than
   * `_adjustedDerivedRows()`, because there is no step left to state.
   */
  function _usePlanFigures() {
    var had = false;
    Object.keys(_ADJUST_KEYS).forEach(function (k) {
      if (_packAdjust[k] != null) had = true;
      _packAdjust[k] = null;
    });
    if (!had) return false;
    // An empty map is a DELETED bucket (`_writeAdjust`), so the next mount reads
    // the plan again instead of resurrecting the amounts this press just dropped.
    try { _writeAdjust(); } catch (_) { /* the session keeps it */ }
    try { _syncDerivedRowsToPack(_derivedPackRows()); } catch (_) { /* the pack owns the write */ }
    return true;
  }

  /** The derived row a surface named, or null. The NAME is the only handle the
   *  two lists share (a derived row's amount is baked into it), so a stepper on
   *  the checklist row resolves here exactly as the card's own stepper does. */
  function _derivedRowByName(name) {
    var label = String(name || '');
    if (!label) return null;
    var rows = _adjustedDerivedRows() || [];
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] && String(rows[i].name || '') === label) return rows[i];
    }
    return null;
  }

  /** Today's local calendar date (ISO `YYYY-MM-DD`) — the consumption document's
   *  key, one entry per day, matching `td_hnp_consumption_state`. */
  function _consumptionDateISO() {
    if (typeof window !== 'undefined' && window.Date) {
      var d = new window.Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    return '';
  }

  /** The HNP consumption store, resolved at CALL time: the shell publishes
   *  `window.hnpConsumptionStore` after this IIFE is parsed, so a `var` at the
   *  top would freeze null for the session. Returns null when absent so every
   *  caller degrades to "not tracked" rather than throwing. */
  function _consumptionStore() {
    try { return (typeof window !== 'undefined' && window.hnpConsumptionStore) || null; } catch (_) { return null; }
  }

  /** Today's whole consumption map, or {} when the store is absent. Read once
   *  per render so every row shares one snapshot instead of re-reading storage
   *  for every row. */
  function _consumedTodayMap() {
    var store = _consumptionStore();
    if (!store || typeof store.getConsumption !== 'function') return {};
    var day = store.getConsumption(_consumptionDateISO());
    return day && typeof day === 'object' && !Array.isArray(day) ? day : {};
  }

  /**
   * "Adjust before adding" — the same three steppers the full planner has.
   *
   * The planner could tune the amounts before they landed in the checklist and
   * this panel could not, so the plan's figure was the only one it could ever
   * write (user request). The rows are the HUMAN share (the animals' water and
   * food follow their own weight and trip, so a hand on the human carry must not
   * rescale what the dog drinks), which is why they are named one by one here
   * rather than derived from the row list: the pet rows are the plan's.
   *
   * Buttons carry the amount's own name in their label ("Increase Water
   * Carry"), never a bare +/−, and each row's value is a live region so a
   * stepping press is announced rather than silently repainting.
   */
  /**
   * The scenario the current paint is measuring — the trip's frozen plan when
   * there is a trip, the sandbox's own answer otherwise. One reader, the same
   * one `_derivedPackRows` uses, so a row and the strip cannot describe two
   * different trips.
   */
  function _currentScenario() {
    try { return _hasTrip() ? _scenario() : _simScenario(); } catch (_) { return null; }
  }

  /** The over-the-limit chip a Water Carry / Food Rations row wears, or ''. */
  /** The plan's own food density (kcal per kg), stated once. */
  function _kcalPerKg() {
    var perKg = 4000;
    try {
      var cfg = (typeof window !== 'undefined') ? window.NUTRITION_CONFIG : null;
      perKg = Number(cfg && cfg.consumables && cfg.consumables.kcalPerKg) || perKg;
    } catch (_) { /* the config's default is the fallback */ }
    return perKg;
  }

  /** Energy a packed weight buys, from the same density the plan uses. */
  function _foodKcal(kg) {
    return Math.round(Math.max(0, Number(kg) || 0) * _kcalPerKg());
  }

  /** The plan's food carry cap in kg, or NaN when this trip states none. */
  function _foodCapKg() {
    var scen = _currentScenario();
    var res = (scen && scen.resupply) || {};
    var cap = Number(res.foodCarryCapacityKg);
    return isFinite(cap) ? cap : NaN;
  }

  function _packLimitHtml(hydKey, figsIn) {
    var kind = hydKey === 'water' ? 'water' : (hydKey === 'food' ? 'food' : '');
    if (!kind) return '';
    var scen = _currentScenario();
    var figs = figsIn || _resupplyFigures(scen, kind);
    if (!figs) return '';
    var res = (scen && scen.resupply) || {};
    var cap = kind === 'water' ? res.waterCarryCapacityL : res.foodCarryCapacityKg;
    var unit = kind === 'water' ? 'L' : 'kg';
    // `null` is UNLIMITED in the engine, and an unlimited cap cannot overflow —
    // the figures only exist when a leg did, so a missing cap states the packed
    // figure instead of inventing a limit.
    // EVERY placeholder, EVERY time: a string `.replace` swaps only the first
    // `{unit}`, so the boundary copy rendered a literal `{unit}` in its second
    // sentence (user report 2026-12-07). Fill by split/join instead.
    var fill = function (tpl, vars) {
      var out = String(tpl);
      for (var key in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, key)) out = out.split('{' + key + '}').join(vars[key]);
      }
      return out;
    };
    var hint = (cap != null && isFinite(Number(cap)))
      ? fill(_t('panel.hydrationNutrition.packOverLimit',
        'Over the {cap} {unit} carry limit — pack {pack} {unit} and gather {gather} {unit} along the way'),
        { cap: String(cap), pack: figs.pack, gather: figs.gather, unit: unit })
      : fill(_t('panel.hydrationNutrition.packOverLimitNoCap',
        'Pack {pack} {unit} and gather {gather} {unit} — more than one leg can carry'),
        { pack: figs.pack, gather: figs.gather, unit: unit });
    // WHAT THE LIMIT COUNTS, SAID OUT LOUD (user report 2026-12-09: "the water
    // for the pet and cooking should be counted as the water weight limit").
    // They are: the engine measures the whole bag — drinking, cooking and the
    // animals' bottles — against the cap. The row only ever stated the drinking
    // figure and the cap, so the reader could not see the other litres counted.
    if (kind === 'water') {
      var cookL = Math.round((Number(scen && scen.cookWaterL) || 0) * 100) / 100;
      var petL = Math.round((Number(scen && scen.petWater) || 0) * 100) / 100;
      if (cookL > 0 || petL > 0) {
        hint += ' ' + _t('panel.hydrationNutrition.packLimitCoversCookPet',
          'This limit covers the whole water load — cooking and pet water included.');
      }
    }
    var chip = fill(_t('panel.hydrationNutrition.packGatherChip', '⚠ pack {pack} {unit} · gather {gather} {unit}'),
      { pack: figs.pack, gather: figs.gather, unit: unit });
    return '<span class="hnp-row-limit" title="' + _esc(hint) + '" aria-label="' + _esc(hint) + '">'
      + _esc(chip) + '</span>';
  }

  function _packRowsHtml(rows, canStep) {
    var icons = { water: _hnpUiIcon('water','💧'), cookWater: _hnpUiIcon('flame','🍲'), food: _hnpUiIcon('fruit','🍎'), electrolytes: _hnpUiIcon('salt','🧂'), petWater: _hnpUiIcon('paw','🐕'), petFood: _hnpUiIcon('bone','🦴') };
    // THE ANIMALS' SHARE IS NOT A KNOB (user request 2026-12-10): Pet Water is
    // part of Water Carry the same way the cooking water is — a line under the
    // total, not a bottle the reader sets. Without a step the row drops its − / +
    // and states its litres + "included" exactly like Cook & soak water. Pet
    // FOOD keeps its step: it is bought by energy, and how much of it to carry is
    // the reader's call.
    var steps = { water: 'water', food: 'food', electrolytes: 'tabs', petFood: 'petFood' };
    // One snapshot of today's consumption so every row shares the same read.
    var consumedMap = _consumedTodayMap();
    var html = '';
    for (var i = 0; i < (rows || []).length; i++) {
      var row = rows[i];
      if (!row) continue;
      // Every row the plan derives has its OWN adjust key (`water` / `food` /
      // `tabs` / `petWater` / `petFood`), so a stepper can only ever move the
      // row it sits on.
      var hydKey = String(row._hydKey || '');
      var stepKey = steps[hydKey] || null;
      if (stepKey && !(_rowAmount(row) > 0)) stepKey = null;
      // `canStep` is the caller's answer to "may this surface write amounts at
      // all" — a surface with a pack sync seam to hand them to. It is NOT the
      // mode (user request: "even pack sync AUTO allow the user to increase or
      // decrease"): AUTO keeps the CHECKLIST in step, it does not overrule the
      // person about how much water to carry, so its rows carry the same −/+
      // and the press reconciles the packed row (`syncPlanRows`) instead of
      // waiting to be undone by the next reconcile.
      var adjustable = !!stepKey && !!canStep;
      // `item` is the base label; a row of a shape this panel does not know
      // keeps the name the engine gave it (which already states its amount)
      // rather than being restated with a figure nobody computed.
      var label = String(row.item || row.name || '');
      if (!label) continue;
      // WHAT THE BAG ACTUALLY CARRIES (user request 2026-12-07: "it should only
      // pack 3L … so show 3L here"). Over a leg's cap the row's figure is the
      // trip's REQUIREMENT (6.7 L); the bag cannot hold it in one go, so the
      // amount and weight on the row state what is packed (the cap) and the
      // trip's need moves into the tooltip. The gather chip beside it already
      // states the rest. Water and food only — the animals are not measured
      // against the walker's caps.
      var figs = (hydKey === 'water' || hydKey === 'food')
        ? _resupplyFigures(_currentScenario(), hydKey) : null;
      if (figs && stepKey && _packAdjust && _packAdjust[stepKey] != null) {
        var _adjNeed = Math.max(0, Number(_packAdjust[stepKey]) || 0);
        var _capN = Math.max(0, Number(figs.pack) || 0);
        if (_adjNeed > _capN) {
          figs = { pack: figs.pack, gather: String(Math.round((_adjNeed - _capN) * 10) / 10) };
        }
      }
      var packAmount = figs ? Number(figs.pack) : NaN;
      var overPack = (isFinite(packAmount) && packAmount > 0) ? packAmount : null;
      // THE WHOLE LOAD, AND WHAT IS INSIDE IT (user request 2026-12-09: "there is
      // a total water carry but included it is the water for cooking and the
      // water for pet and how much of each is"). One bag holds the person's
      // drinking water, the meals' water and the animals' bottles, so the water
      // row states the TOTAL — the figure the carry limit actually measures —
      // and each share states its part of it once.
      var waterShares = null;
      if (hydKey === 'water') {
        // The shares are the ROWS below this one — not the scenario's own
        // numbers, which state a pet's litres even on a trip that carries no
        // animal. A row that is not on screen is not part of the total.
        var cookShareL = 0, petShareL = 0;
        for (var si = 0; si < (rows || []).length; si++) {
          var srow = rows[si] || {};
          var skey = String(srow._hydKey || '');
          // The row's OWN litres: a share has no stepper of its own, so
          // `_rowAmount` (which answers through the adjust keys) states nothing
          // for it — its weight is the figure the line prints.
          var shareGrams = Math.max(0, Number(srow.weight != null ? srow.weight : srow.wt) || 0);
          if (skey === 'cookWater') cookShareL = Math.round(shareGrams) / 1000;
          else if (skey === 'petWater') petShareL = Math.round(shareGrams) / 1000;
        }
        if (cookShareL > 0 || petShareL > 0) {
          // THE WHOLE LOAD is the trip's requirement, which on an overflowing
          // leg is the pack plus the part gathered on the way — not the capped
          // figure on the row beside it.
          // THE BAG IS THE DRINKING STEP PLUS ITS SHARES. `_rowAmount` answers
          // through the adjust keys, so it is the person's DRINKING figure — the
          // shares are not inside it. Treating it as the total made
          // `waterShares.total` the drinking number again, so the row kept
          // reading "1.0 L" over a bag of 1.7 L (user report 2026-12-14: "we show
          // 1.0L but we need to show there the total, in this case 1.7L").
          // ONE STATEMENT (user request 2026-12-14: "audit the whole thing … so
          // it is not too complex"). The bag is the drinking step plus the two
          // shares, and the engine states that sum once
          // (`HydrationScenario.waterStatement`) — so this row, the coverage bar
          // and every other surface read one number instead of each adding the
          // same three figures its own way.
          var _stmt = (typeof window !== 'undefined' && window.HydrationScenarioCalculator
            && typeof window.HydrationScenarioCalculator.waterStatement === 'function')
            ? window.HydrationScenarioCalculator.waterStatement : null;
          // THE DRINKING SHARE, NOT THE WHOLE BAG (user report 2026-12-14: "I
          // increased the water manually but … don't agree" — each press added
          // the two shares again, 2.7 L → 3.4 L). A stepped amount IS the
          // drinking share, so it wins. With no step the row can already hold
          // the bag (the pack carries the litres, not the bottle inside them),
          // and the shares are taken out before they are added back below.
          var _adjWaterL = Number(_packAdjust && _packAdjust.water);
          var _drinkStep = (isFinite(_adjWaterL) && _adjWaterL > 0)
            ? _adjWaterL
            : Math.max(0, Number(_rowAmount(row)) || 0);
          var wholeL = 0;
          if (_stmt) {
            try {
              wholeL = Number(_stmt(
                { cookWaterL: cookShareL, petWaterL: petShareL },
                (overPack != null)
                  ? { drinkingL: _drinkStep, totalL: Number(overPack) + Math.max(0, Number(figs && figs.gather) || 0) }
                  : { drinkingL: _drinkStep }
              ).totalL) || 0;
            } catch (_) { wholeL = 0; }
          }
          if (!(wholeL > 0)) {
            wholeL = (overPack != null)
              ? Number(overPack) + Math.max(0, Number(figs && figs.gather) || 0)
              : _drinkStep + cookShareL + petShareL;
          }
          if (!(wholeL > 0)) wholeL = cookShareL + petShareL;
          var drinkShareL = Math.max(0, wholeL - cookShareL - petShareL);
          waterShares = {
            drink: drinkShareL, cook: cookShareL, pet: petShareL,
            total: Math.round(wholeL * 100) / 100
          };
        }
      }
      var valueText = '';
      if (stepKey) {
        if (overPack != null && figs) {
          // Over the carry limit the row carries the cap, but +/- changes the
          // total need — show "cap / total" so the stepper gives visible feedback
          // instead of appearing stuck at the cap.
          var _adjTotal = (_packAdjust && _packAdjust[stepKey] != null) ? Number(_packAdjust[stepKey]) : _rowAmount(row);
          var _totalNeed = Math.max(0, Number(_adjTotal) || 0);
          if (!(_totalNeed > 0) || _totalNeed <= Number(overPack)) {
            _totalNeed = Math.round((Number(overPack) + Math.max(0, Number(figs.gather) || 0)) * 10) / 10;
          }
          var _capTxt = _fmtAdjustValue(stepKey, overPack);
          var _totalTxt = _fmtAdjustValue(stepKey, _totalNeed);
          valueText = _capTxt.replace(/\s*(L|kg)\s*$/i, '') + ' / ' + _totalTxt;
        } else if (hydKey === 'water' && waterShares && waterShares.total > 0) {
          // THE ROW STATES THE WHOLE BAG — the figure the carry limit actually
          // measures (see `waterShares` above). It stated the drinking share, so
          // a bag of 1.7 L read "1.0 L" beside a coverage line saying 1.7 and a
          // summary saying "1 / 1.1" (user report 2026-12-14: "they all should
          // agree"). The steps still move the drinking share; the tooltip says
          // so, and the shares below state their own litres.
          valueText = _fmtAdjustValue('water', waterShares.total);
        } else {
          valueText = _fmtAdjustValue(stepKey, _rowAmount(row));
        }
      }
      var valueTitle = '';
      if (overPack != null) {
        var unit = hydKey === 'water' ? 'L' : 'kg';
        // NO "the trip needs N" CLAUSE HERE. It quoted the plan's own row
        // amount, which on an over-cap leg is neither the packed figure beside
        // it nor the leg total — the row read "3 L packed … the trip needs 4.3 L;
        // gather 5.8 L", three numbers that cannot all describe one leg (audit
        // 2026-12-07). The resupply split is the honest pair: what rides the
        // bag, and what is collected.
        valueTitle = ' title="' + _esc(_t('panel.hydrationNutrition.packCarryValueHintGather',
          '{pack} {unit} packed for the heaviest leg; gather {gather} {unit} on the way.')
          .split('{pack}').join(figs.pack)
          .split('{gather}').join(figs.gather).split('{unit}').join(unit)) + '"';
      }
      // …and when the row states the whole load, the number beside − / + is the
      // DRINKING part the steps move — it has to say so, or the two figures on
      // one line look like a contradiction.
      if (waterShares && adjustable && !valueTitle) {
        var drinkHint = _t('panel.hydrationNutrition.packCarryDrinkHint',
          '{pack} L in the bag — drinking water, the meals\u2019 water and the animals\u2019 bottles. The − / + moves the drinking share; the rest is listed below.')
          .split('{pack}').join(valueText);
        valueTitle = ' title="' + _esc(drinkHint) + '"';
      }
      var dec = _t('widget.hydration.packDecreaseAria', 'Decrease {item}').replace('{item}', label);
      var inc = _t('widget.hydration.packIncreaseAria', 'Increase {item}').replace('{item}', label);
      // The row states the plan's amount and nothing about the bag: presence is
      // the sync's job, the tick is the checklist's, and the planner shows
      // neither (user request: "remove the in pack buttons").
      var planRec = stepKey ? _packAdjust[stepKey] == null : true;
      // The SAME anatomy as a meal row (user: consolidate the gear pack sync
      // with "On this trip" and treat the consumables uniformly): icon, name,
      // then the amount where a meal row holds its servings, and the shared
      // `.hnp-step` pair.
      // A row still carrying the plan's own amount wears the ✨ marker the
      // auto-fill button uses: the number came from the planner, not from a hand
      // (user request: "add a magic wand to those rows"). A row the user has
      // stepped away from the recommendation drops it — the wand would be a lie
      // about a figure they chose.
      var wand = planRec
        ? '<span class="hnp-row-wand" title="' + _esc(_t('panel.hydrationNutrition.recommended', 'Recommended by the plan')) + '" aria-hidden="true">✨</span>'
        : '';
      // What this row WEIGHS, beside the amount it is named with (user request:
      // "the What this trip carries weights"): "2.70 kg" and "2.7 L" are the
      // same water said two ways, and "25 g" is the only place a tab count
      // becomes a weight the pack can add up.
      var rowWeightHtml = (function () {
        // The weight follows the figure beside it: a row that states 3 L packed
        // must not still weigh 6.70 kg (water is 1 L ≈ 1 kg).
        var grams = overPack != null
          ? Math.round(overPack * 1000)
          : Number(row.weight != null ? row.weight : row.wt) || 0;
        // WATER IS MEASURED IN LITRES, and its weight IS its volume (1 L ≈ 1
        // kg). A row that already shows its amount beside a stepper does not
        // need it again as a weight — "3.00 L" and "3.0 L" were the same
        // number twice on the same line (audit 2026-12-07). The weight stays
        // where it is the ONLY figure (Cook & soak water has no stepper).
        // …EXCEPT THE TOTAL, which is the one figure the row is about: it stays
        // whether or not the row is editable, and it is the only place the whole
        // bag is stated.
        if (hydKey === 'water' && waterShares) {
          return '';
        }
        // A SHARE'S LITRES ARE STATED ONCE. Whether the row is editable or not,
        // the number lives in one slot: beside − / + when there are steps, in the
        // name when there are not — never both (the row read "0.90 L" and
        // "0.9 L" on the same line).
        if ((hydKey === 'water' || hydKey === 'cookWater' || hydKey === 'petWater') && adjustable) return '';
        if (hydKey === 'water' || hydKey === 'cookWater' || hydKey === 'petWater') {
          var litres = grams / 1000;
          return litres > 0
            ? '<span class="hnp-row-wt">' + _esc(litres.toFixed(2) + ' L') + '</span>'
            : '';
        }
        // DOG FOOD IS BOUGHT IN ENERGY, NOT GRAMS (user request 2026-12-07:
        // "dont repeat the kg, we could show the kcal instead of that 80 g").
        // The acts slot already states the packed weight, so the chip states the
        // energy that weight buys — the figure the rest of the card is planned
        // around.
        if (hydKey === 'petFood' && grams > 0) {
          var kcal = _foodKcal(grams / 1000);
          return kcal > 0
            ? '<span class="hnp-row-wt">' + _esc(kcal.toLocaleString()) + ' kcal</span>'
            : '';
        }
        var wt = _fmtRowWeight(grams);
        return wt ? '<span class="hnp-row-wt">' + _esc(wt) + '</span>' : '';
      })();
      // OVER THE CARRY LIMIT, stated ON THE ROW (user instruction 2026-12-07:
      // "here too we need to indicate when the user adds more water than the
      // carrying limit"). The strip's mark says where the trip re-supplies; the
      // row that will exceed the limit says HOW MUCH has to be gathered, with
      // the limit itself in the tooltip. Water and food only — the animals'
      // rows are not measured against the walker's carry caps.
      var limitHtml = _packLimitHtml(hydKey, figs);
      // NOT `.hnp-row-ready`: that is the pick row's ready DOT (a 14px box with
      // its own opacity), so a row wearing the class was drawn as a 14×14 dot
      // and the whole "Carried with the pack" block collapsed (user report:
      // "the layout seems broken"). The row's own frame is `.hnp-row--pack`.
      // The cook water and the animals' bottles are SHARES of the water above
      // them, not bottles of their own: both are indented under Water Carry so
      // the group reads as one bag with a breakdown (user request 2026-12-09:
      // "place the pet water below the cook / cook water row … make it similar
      // style"). Pet Water keeps its own paw glyph — it is the dog's share, not
      // a second row of the person's.
      var subRow = hydKey === 'cookWater' || hydKey === 'petWater';
      // …AND THE SHARE SAYS SO. A '0.60 L' row indented under 'Water Carry 5.8 L
      // total' still reads as another bottle unless it says where it belongs, so
      // the chip carries the word the request named ("included").
      var shareHint = !subRow ? '' : _t(hydKey === 'petWater'
        ? 'panel.hydrationNutrition.waterShareHintPet'
        : 'panel.hydrationNutrition.waterShareHintCook',
        hydKey === 'petWater'
          ? 'Included in the Water Carry above — this is what your pet drinks, not a separate bottle.'
          : 'Included in the Water Carry above — this is the water your meals need, not a separate bottle.');
      var shareIncHtml = !subRow ? ''
        : '<span class="hnp-row-inc" title="' + _esc(shareHint) + '">'
          + _esc(_t('panel.hydrationNutrition.waterShareWord', 'included')) + '</span>';
      // A share with no steps keeps its litres beside its name; the acts slot
      // repeated them (0.9 L beyond 0.90 L), so it stays empty for that row.
      if (subRow && !adjustable) valueText = '';
      html += '<div class="hnp-row hnp-row--pack' + (planRec ? ' is-auto' : '') + (subRow ? ' is-sub' : '') + '"'
        + (hydKey ? ' data-sync-id="hyd:' + _esc(hydKey) + '"' : '')
        + (adjustable ? ' data-hnp-adj="' + stepKey + '"' : '') + '>'
        + '<span class="hnp-row-ico" aria-hidden="true">' + (icons[hydKey] || '🎒') + '</span>'
        // The wand rides INSIDE the name cell: `.hnp-row` is a three-column
        // grid, so a sibling ✨ became a fourth child and pushed the pack
        // button onto its own line (user request: "it should try to keep it in
        // 1 row"). The name cell already truncates, so a long label loses its
        // tail rather than the row losing its shape.
        + '<span class="hnp-row-name">' + _esc(label) + wand + rowWeightHtml + shareIncHtml + limitHtml + '</span>'
        + '<span class="hnp-row-acts">'
        + (adjustable
          ? '<button type="button" class="hnp-step hnp-pack-adj-btn" data-hnp-adj="' + stepKey + '" data-hnp-adj-dir="-1" aria-label="' + _esc(dec) + '">−</button>'
          : '')
        + (valueText
          ? '<span class="hnp-pack-adj-val"' + (adjustable ? ' aria-live="polite"' : '') + valueTitle + '>'
            + _esc(valueText) + '</span>'
          : '')
        + (adjustable
          ? '<button type="button" class="hnp-step hnp-pack-adj-btn" data-hnp-adj="' + stepKey + '" data-hnp-adj-dir="1" aria-label="' + _esc(inc) + '">+</button>'
          : '')
        + '</span></div>';
    }
    return html;
  }

  // ── The checklist door's home: the SHEET HEAD ──────────────────────────
  // It used to sit inside the footer strip, which scrolls with the body on a
  // narrow sheet and shares its row with the confirm CTA. The door is a way OUT
  // of the panel, so it belongs beside the sheet's own controls (⛶ / ✕) and
  // stays put on every tab (user request: move it into `.rail-sheet-head`, to
  // the LEFT of the sheet's own ✕ — the head reads "← | title | door | ✕", so
  // the planner's door sits with the sheet's controls, not in the title).
  //
  // The head belongs to InspectorSlot, so this mounts INTO it rather than
  // restructuring the chrome: one holder span, removed on unmount because the
  // next panel inherits the same head. The click is handled by the panel's ONE
  // delegated `onClick`, bound to the head's `.actions` the same way it is
  // bound to the sheet footer.
  var _sheetHeadActionsEl = null;

  /**
   * The one thing the carried rows cannot state about themselves: an amount
   * that no longer matches what the plan recommends.
   *
   * The steppers hand the reader the amounts, so the list can leave the plan's
   * answer in either direction — and both directions matter on the trail: too
   * little water (or too few electrolytes) is a safety question, too much is a
   * weight the walker carries for nothing. One note per direction, naming the
   * rows and both figures, at the foot of the section whose rows it describes
   * (user request).
   *
   * The 10% band is the plan's own tolerance for rounding (a derived 10.71 L row
   * is shown as 10.7), so only a real change is announced.
   */
  function _carryWarnHtml(planRows, rows) {
    try {
      // No `_packAvailable()` guard: the rows are steppable on every surface
      // that shows them (the gear-manager-off card included, where MANUAL is
      // the mode), so a carry that leaves the plan's answer has to be named
      // there too — an amount no longer matching the recommendation is a fact
      // about the ROWS, not about the checklist behind them.
      var planByKey = {};
      for (var p = 0; p < (planRows || []).length; p++) {
        var pk = _adjustKeyForRow(planRows[p]);
        if (!pk || planByKey[pk] != null) continue;
        var want = _rowAmount(planRows[p]);
        if (want > 0) planByKey[pk] = want;
      }
      var shortItems = [];
      var overItems = [];
      for (var i = 0; i < (rows || []).length; i++) {
        var row = rows[i];
        var key = _adjustKeyForRow(row);
        if (!key || planByKey[key] == null) continue;
        // ONLY an amount the person set can be short of the plan. An unstepped
        // row was written by the plan itself, so a difference here is a stale
        // checklist row (reconciled on mount, `_planDriftedFromPack`) — warning
        // the reader about a figure they never chose is a false alarm (user
        // report: AUTO-fill then "Less than the plan recommends" for every row).
        if (_packAdjust[key] == null) continue;
        var got = Number(_rowAmount(row));
        if (!(got >= 0)) continue;
        var label = String(row.item || row.name || '');
        if (!label) continue;
        var named = label + ' (' + _fmtAdjustValue(key, got) + ' / ' + _fmtAdjustValue(key, planByKey[key]) + ')';
        if (got < planByKey[key] * 0.9) shortItems.push(named);
        else if (got > planByKey[key] * 1.1) overItems.push(named);
      }
      var notes = '';
      var msgs = [];
      if (shortItems.length) {
        msgs.push(_t('panel.hydrationNutrition.carryShort', 'Less than the plan recommends: {items}')
          .replace('{items}', shortItems.join(', ')));
      }
      if (overItems.length) {
        msgs.push(_t('panel.hydrationNutrition.carryOver', 'More than the plan recommends: {items}')
          .replace('{items}', overItems.join(', ')));
      }
      // Combined warning + recovery action: one actionable element when carry
      // differs from the plan (`_usePlanFigures`).
      if (msgs.length) {
        var usePlan = _t('panel.hydrationNutrition.usePlanFigures', 'Use the plan’s figures');
        notes += '<button type="button" class="hnp-chosen-warn hnp-chosen-warn--carry hnp-warn-cta" data-hnp-plan-figures="1"'
          + ' title="' + _esc(usePlan) + '">'
          + '<span class="hnp-warn-copy"><span aria-hidden="true">⚠️</span> ' + _esc(msgs.join(' · ')) + '</span>'
          + '<span class="hnp-warn-cta-label"><span aria-hidden="true">' + _hnpUiIcon('undo', '↺') + '</span> ' + _esc(usePlan) + '</span>'
          + '</button>';
      }
      return notes;
    } catch (_) { return ''; }
  }

  /**
   * The picks card's SECOND section: the rows the pack carries alongside the
   * meals (Water Carry / Electrolyte Tabs / the animals' rows), under the same
   * section head as the meals and in the same `.hnp-row` frame — plus the mode,
   * what the checklist holds and what is ticked.
   *
   * The verdict itself is `gearPackPlanSyncState`, read through the pack's
   * published bridge — it used to read `window.GearPackCore`, which nothing
   * publishes, so the strip never painted at all (the same dead dependency that
   * made "Add to pack" do nothing). The mode chip and the MANUAL steppers are
   * the two controls; both write through that bridge, never to a checklist key.
   */
  function _packSection() {
    // The DASHBOARD shows these rows too (user request: "this should be shown
    // in the dashboard mode as well (without the add to pack or in pack
    // buttons)"). Water, electrolyte tabs and the animals' lines are the
    // SCENARIO's nutrition — the same numbers the plan above is measured
    // against — so hiding them left the sandbox describing a thirst it would
    // not list. What the dashboard does NOT get is a control that writes a
    // checklist: no per-row 🎒 toggle, no steppers, no mode chip. Every branch
    // below asks `dashboard` before it offers a write.
    var dashboard = _dashboardSurface();
    // NO GEAR MANAGER: no checklist to write — but the ROWS are the trip's, not
    // the plugin's, so they stay (user request: "if no gear manager, we still
    // need to display the hidratation, electrolites, food for the pet companion
    // etc."). With no plugin there is no AUTO sync either, so the card is in
    // MANUAL by definition (user request: "if no gear manager we should assume
    // manual mode by default"): the amounts are the user's, so the rows carry
    // the SAME −/+ the meal rows do (user request: "unify the rows … the - and +
    // buttons are missing"). What they do not carry is a pack toggle (there is
    // no checklist to write) or the "See My Gear Pack" door (nothing to open).
    // THIS SECTION IS THE SCENARIO'S OWN NUTRITION, NOT THE FILL'S OUTPUT (user
    // instruction 2026-12-07: "this is not part of the autofill, so it should
    // always shown, even if we reset"). It used to be suppressed on the
    // dashboard until a pick or a stepped amount existed, which read as the
    // section vanishing on Reset; what it states — the water, the tabs, the
    // animals' rows — is true of the scenario before anything is picked.
    if (!_packAvailable()) {
      var offRows = _adjustedDerivedRows();
      if (!offRows || !offRows.length) return null;
      var keepRows = offRows;
      return {
        html: '<div class="hnp-sec" data-hnp-sec="pack">'
          + '<div class="hnp-sec-head">'
          + '<span class="hnp-sec-ico" aria-hidden="true">' + _hnpUiIcon('backpack', '🎒') + '</span>'
          // The heading names the surface these rows belong to. On the
          // dashboard they are the SIMULATOR's (user instruction 2026-11-30: a
          // simulation is never carried into a trip), so "What this trip
          // carries" would label a what-if as the user's backpack.
          + '<span class="hnp-sec-label">' + _esc(dashboard
            ? _t('panel.hydrationNutrition.packSecSimTitle', 'What this scenario carries')
            : _t('panel.hydrationNutrition.packSecTripTitle', 'What this trip carries')) + '</span>'
          + '<span class="hnp-sec-count">' + keepRows.length + '</span>'
          + '</div>'
          + _packRowsHtml(keepRows, !dashboard, false, false)
          + '</div>',
        auto: false,
        canFlip: false,
      };
    }
    try {
      // ONE engine pass per paint: the plan's rows are read once and the two
      // views (the plan's own amounts, the adjusted names) are derived from it.
      var planRows = _derivedPackRows();
      // The rows the user sees are the ones the strip states a verdict about, so
      // an adjusted amount is named here too — otherwise the strip would count
      // "present" against a row nobody is being shown.
      var rows = _adjustedDerivedRows(planRows);
      if (!rows) return null;
      // FREEZE THE PLAN AT START (user request 2026-11-21): the first paint of a
      // live trip records the waters and food it recommends; every later paint
      // — and the gear checklist — reads that answer instead of re-deriving it
      // from a draft that moved. The user still steps the amounts; the
      // RECOMMENDATION is what stays put.
      _freezePackRows(rows);
      // NO TRIP YET: a deployed surface that has not created one (the dashboard
      // returned above — it is the sandbox, not a trip-less trip). There is no
      // created trip, but the scenario still needs to SAY what it would carry
      // (user request: "we still need to show the water, electrolites, pet water
      // and food if applicable"). The rows are read-only: no pack toggle, no
      // steppers. What they describe is the scenario's pack (the gear store
      // resolves every pack key per surface), so the card's action is a doorway
      // and the trip never inherits the rows.
      if (!_hasTrip()) {
        var simRows = rows;
        if (!simRows.length) return null;
        // The scenario's rows are READ-ONLY state on this surface: they are the
        // plan's projection, not entries the user placed, and the simulator has
        // no trip pack to create them in. There is no mode chip any more — the
        // planner syncs the trip's checklist automatically (see `_syncPackNow`)
        // and packing itself is the checklist's own gesture.
        return {
          html: '<div class="hnp-sec" data-hnp-sec="pack">'
            + '<div class="hnp-sec-head">'
            + '<span class="hnp-sec-ico" aria-hidden="true">' + _hnpUiIcon('backpack', '🎒') + '</span>'
            + '<span class="hnp-sec-label">' + _esc(_t('panel.hydrationNutrition.packSecTitle', 'Hydration & essentials')) + '</span>'
            + '<span class="hnp-sec-count">' + simRows.length + '</span>'
            + '</div>'
            + _packRowsHtml(simRows, false)
            // The "See My Gear Pack" door moved to the sheet's footer strip
            // (user request): the strip is on screen on every tab, so the card
            // does not need to repeat it.
            + '</div>',
        };
      }
      var bridge = _packBridge();
      if (!bridge || typeof bridge.planSyncState !== 'function') return null;
      var subjectRows = rows;
      if (!subjectRows.length) return null;
      var names = [];
      for (var i = 0; i < subjectRows.length; i++) {
        if (subjectRows[i] && subjectRows[i].name) names.push(subjectRows[i].name);
      }
      if (!names.length) return null;
      var sync = bridge.planSyncState(names.map(function (n) { return { name: n }; }));
      if (!sync || !sync.total) return null;
      // The mode itself lives on the card's control bar (`_packChipHtml`), because it
      // governs the meals above as well as these rows.
      // MANUAL is the user's own list, so the plan's rows land only when they
      // say so — the same shape the full planner has (steppers, then one Add
      // button). AUTO writes as you go, so it offers no second Add button —
      // but it DOES keep the steppers (user request: "even pack sync AUTO allow
      // the user to increase or decrease"): the mode decides who writes the
      // checklist, not who decides the amount. A step in AUTO reconciles the
      // packed row through the same `syncPlanRows` seam, so the figure on
      // screen and the row in the pack stay one number.
      var canSync = typeof bridge.syncPlanRows === 'function';
      // The "In your checklist · n of n" pill that used to close this section
      // is GONE (user request). It restated what the rows already state — each
      // row's own 🎒 button says whether it is in the pack — and the one thing
      // worth reading here is the way to the checklist, which stays.
      var rowsHtml = _packRowsHtml(subjectRows, canSync);
      // The two notes that used to sit here are GONE (user request): "Already
      // added · 0 of 4 packed" restated the rows above it, and the kcal line
      // explained an absence the progress bar already stated. The rows' own
      // pack buttons and the section count carry both facts once.
      // The write itself lives in the card FOOTER now (user request: "consolidate
      // [Add N to gear checklist] with [All in your pack]"). Two buttons wrote
      // one checklist from two places, and the reader had to work out which
      // half of the trip each one covered. One action covers both: the picked
      // meals and the plan's rows. This section keeps the STATE — the status it
      // already stated once the write was done.
      // …and the way to SEE what was added. The strip stated a verdict about a
      // list the user could not open from here, so the one question it raises
      // ("what is on it?") had no answer on this surface (user request). It
      // opens the gear CHECKLIST panel — the same destination the full
      // planner's CTA uses — not the Gear Closet, which is where the items come
      // from rather than what the trip carries.
      // The control is named after where it GOES (the gear pack's checklist),
      // not after the press ("open checklist"): the section head already says
      // "Carried with the pack", so the backpack icon and two words are the
      // whole vocabulary this strip needs (user request).
      // The "See My Gear Pack" door lives in the sheet's footer strip now —
      // `openHtml` stays empty so the card below renders no second door.
      var openHtml = '';
      // ONE card, two sections: the meals, then the consumables the pack
      // carries alongside them (user: "let's consolidate the gear pack sync and
      // the on this trip … we just need a section so we separate them from the
      // meals. but we treat them in a uniform way"). The strip used to be a
      // second, differently-shaped card-inside-the-card; the rows below are the
      // same `.hnp-row` the meals use, under their own section head, so the same
      // rhythm reads down the whole card. The mode chip is on the card head, not
      // here: it governs the meals section too.
      var sectionHtml = '<div class="hnp-sec" data-hnp-sec="pack">'
        + '<div class="hnp-sec-head">'
        + '<span class="hnp-sec-ico" aria-hidden="true">' + _hnpUiIcon('backpack', '🎒') + '</span>'
        + '<span class="hnp-sec-label">' + _esc(_t('panel.hydrationNutrition.packSecTitle', 'Hydration & essentials')) + '</span>'
        + '<span class="hnp-sec-count">' + subjectRows.length + '</span>'
        + '</div>'
        // No caption above the rows: the steppers name themselves (each −/+
        // states the row it moves) and the mode chip already says whose list
        // this is, so "Adjust before adding" was a third sentence over the same
        // two facts (user request: remove it).
        + rowsHtml
        // …and the one thing the rows cannot state about themselves: a carry
        // that no longer matches what the plan recommends.
        + _carryWarnHtml(planRows, subjectRows)
        + (openHtml ? '<div class="hnp-sec-acts">' + openHtml + '</div>' : '')
        + '</div>';
      return { html: sectionHtml };
    } catch (_) { /* no pack bridge → no section */ }
    return null;
  }

  /**
   * The shopping list — ONE card, two views.
   *
   * It used to be two cards: the list, and a "Pantry" column of everything the
   * user already had. Two cards of the same items read as two lists that
   * disagree, and the word "pantry" ran through a surface that is, from top to
   * bottom, a shopping list. There is one list now, shown as TWO columns:
   * **To buy** and **I have it** are the SAME rows split by ownership, so
   * ticking an item moves it across instead of printing it twice. Ownership is
   * still the only state (`getPantry`) and a column is a view, never a write.
   *
   * Order is a second, independent choice — the aisle you walk (`Aisles`) or the
   * meal that asked for the item (`By meal`) — and layout a third: rows, or the
   * same rows as tiles (`Grid`). All three live in session state, so a repaint
   * (every tick is one) cannot throw the reader back to the defaults.
   *
   * The card carries NO controls and NO measure of its own: copy, export,
   * import, mark-all and start-over live behind the hero's ⋯, and the progress
   * line that used to sit above the list is the hero's line now (see
   * `_shopHeroHtml`). The column heads state their own counts, which is the one
   * summary the list itself owns.
   */
  function _shopHtml(items, pantry) {
    var buy = [];
    var have = [];
    for (var i = 0; i < items.length; i++) {
      if (pantry[items[i].key]) have.push(items[i]);
      else buy.push(items[i]);
    }
    var grouped = _shopGroupBy === 'meal' ? 'meal' : 'aisle';
    var grid = _viewMode === 'grid';
    // ONE state for "I have this": the shelf. A bought item IS owned, so the
    // list is simply the items not on it — there is no separate check mark that
    // could disagree with the shelf. The two views below are one filter over it.
    // The counts come from the service's `countToBuy`, the same function the
    // full widget states its "To buy" number with, so the two surfaces cannot
    // count differently.
    // The card head carries no count and no control: the two column heads state
    // their own counts, and the list's one measure and its one ⋯ are the hero's
    // (see `_shopHeroHtml`).
    var meta = '';
    if (!items.length) {
      // A QUIET hint, not the state box: the list is waiting for picks, which is
      // a step below "this surface has no data at all". No toolbar either —
      // actions over an empty list are buttons that can only say "nothing".
      return _cardHtml('shop', _t('panel.hydrationNutrition.shopTitle', 'Shopping list'), meta,
        '<div class="hnp-hint">' + _esc(_t('panel.hydrationNutrition.shopEmpty', 'Pick a few meals and their ingredients show up here.')) + '</div>');
    }
    /**
     * One item. On the LIST the icon + name is a TOGGLE for "I have this"
     * (tick it by tapping the item, not by aiming at a 30px pill at the far
     * edge) and the explicit "I own this" pill stays beside it for the same
     * action; `aria-pressed` lives on the control that was tapped, which is
     * what the handler reads back. A row on the SHELF is not a toggle — its one
     * action is Put back.
     */
    function row(it, state) {
      var ownedRow = state === 'owned';
      var ownLabel = _t('panel.hydrationNutrition.ownAria', 'I already own {name}').replace('{name}', it.label);
      // A line the user added has no meal to name, so it says where it came
      // from instead of "for " with nothing after it.
      var sub = ownedRow
        ? _t('panel.hydrationNutrition.ownedSub', 'In your cupboard — not on the list')
        : (it.extra
            ? _t('panel.hydrationNutrition.shopExtraTag', 'Added by you')
            : _t('panel.hydrationNutrition.itemFrom', 'for {meal}').replace('{meal}', it.meal));
      // The aisle glyph the TILES lead with, on the row too: a list of names is
      // hard to scan, and the same emoji in both layouts is the one picture the
      // user learns for "this is produce / dairy / dry goods". It is decorative
      // (`aria-hidden`): the aisle is already stated by the group heading.
      var itemIco = _aisleIcon(_aisleOf(it.label));
      var main = ownedRow
        ? '<span class="hnp-shop-main">' +
            '<span class="hnp-shop-box hnp-shop-box--owned" aria-hidden="true">🏠</span>' +
            '<span class="hnp-row-ico" aria-hidden="true">' + itemIco + '</span>' +
            '<span class="hnp-row-name">' + _esc(it.label) +
              '<span class="hnp-row-sub">' + _esc(sub) + '</span></span>' +
          '</span>'
        : '<button type="button" class="hnp-shop-main" data-hnp-own="' + _esc(it.key) + '"' +
            ' aria-pressed="false"' +
            ' aria-label="' + _esc(ownLabel) + '" title="' + _esc(ownLabel) + '">' +
            '<span class="hnp-shop-box" aria-hidden="true"></span>' +
            '<span class="hnp-row-ico" aria-hidden="true">' + itemIco + '</span>' +
            '<span class="hnp-row-name">' + _esc(it.label) +
              '<span class="hnp-row-sub">' + _esc(sub) + '</span></span>' +
          '</button>';
      // An added line is the only row the list can delete: a meal's ingredient
      // belongs to the meal, and dropping the meal drops it.
      var removeLabel = _t('panel.hydrationNutrition.shopExtraRemoveAria', 'Remove {name} from the list')
        .replace('{name}', it.label);
      var removeBtn = it.extra
        ? '<button type="button" class="hnp-btn hnp-btn--quiet hnp-btn--x" data-hnp-remove-extra="' + _esc(it.key) + '"' +
            ' aria-label="' + _esc(removeLabel) + '" title="' + _esc(removeLabel) + '">✕</button>'
        : '';
      return '<div class="hnp-row hnp-row--shop' + (ownedRow ? ' hnp-row--owned' : '') + '">' +
        main +
        '<span class="hnp-row-acts">' + removeBtn +
          (ownedRow
            ? '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-own="' + _esc(it.key) + '"' +
                ' aria-pressed="true" aria-label="' +
                _esc(_t('panel.hydrationNutrition.unmarkAria', 'Put {name} back on the list').replace('{name}', it.label)) + '">' +
                _esc(_t('panel.hydrationNutrition.putBack', 'Put back')) + '</button>'
            : '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-own="' + _esc(it.key) + '"' +
                ' aria-pressed="false" aria-label="' + _esc(ownLabel) + '">' +
                _esc(_t('panel.hydrationNutrition.own', 'I own this')) + '</button>') +
        '</span></div>';
    }
    /**
     * One item at GRID size: the same row as a tile, with its aisle as the
     * picture. The layout is a reading choice, so a tile carries exactly the
     * same state and the same ONE action as the row — ticking a tile moves it
     * across views just like ticking a row.
     */
    function tile(it, state) {
      var ownedTile = state === 'owned';
      var actionLabel = ownedTile
        ? _t('panel.hydrationNutrition.unmarkAria', 'Put {name} back on the list').replace('{name}', it.label)
        : _t('panel.hydrationNutrition.ownAria', 'I already own {name}').replace('{name}', it.label);
      var sub = ownedTile
        ? _t('panel.hydrationNutrition.ownedSub', 'In your cupboard — not on the list')
        : (it.extra
            ? _t('panel.hydrationNutrition.shopExtraTag', 'Added by you')
            : _t('panel.hydrationNutrition.itemFrom', 'for {meal}').replace('{meal}', it.meal));
      var removeLabel = _t('panel.hydrationNutrition.shopExtraRemoveAria', 'Remove {name} from the list')
        .replace('{name}', it.label);
      var ico = _aisleIcon(_aisleOf(it.label));
      return '<div class="hnp-shop-tile' + (ownedTile ? ' is-owned' : '') + '">' +
        '<button type="button" class="hnp-shop-tile-main" data-hnp-own="' + _esc(it.key) + '"' +
          ' aria-pressed="' + (ownedTile ? 'true' : 'false') + '"' +
          ' aria-label="' + _esc(actionLabel) + '" title="' + _esc(actionLabel) + '">' +
          '<span class="hnp-shop-tile-ico" aria-hidden="true">' + ico + '</span>' +
          '<span class="hnp-shop-tile-name">' + _esc(it.label) + '</span>' +
          '<span class="hnp-shop-tile-sub">' + _esc(sub) + '</span>' +
        '</button>' +
        (it.extra
          ? '<button type="button" class="hnp-shop-tile-x" data-hnp-remove-extra="' + _esc(it.key) + '"' +
              ' aria-label="' + _esc(removeLabel) + '" title="' + _esc(removeLabel) + '">✕</button>'
          : '') +
      '</div>';
    }

    // ── One column, grouped ────────────────────────────────────────────────
    // Both columns run over the SAME rows split by ownership, so a column is a
    // filter over the list and never a second list. Grouping and layout are
    // shared, so switching one never changes what is on the list — only the
    // order it is read in. Aisle order is the walk; meal order keeps the plan's
    // own order, and an item added by hand (no meal to name) gets a group of
    // its own.
    function columnItemsHtml(list, rowState) {
      var groups = [];
      var groupOf = {};
      for (var v = 0; v < list.length; v++) {
        var vis = list[v];
        var gKey;
        var gIco;
        var gName;
        if (grouped === 'meal') {
          gKey = (vis.extra || !vis.meal) ? '__extra' : vis.meal;
          gIco = gKey === '__extra' ? _hnpUiIcon('note','✎') : _hnpUiIcon('mealBox','🍽️');
          gName = gKey === '__extra'
            ? _t('panel.hydrationNutrition.shopExtraTag', 'Added by you')
            : vis.meal;
        } else {
          gKey = _aisleOf(vis.label);
          gIco = _aisleIcon(gKey);
          gName = _aisleName(gKey);
        }
        if (!groupOf[gKey]) {
          groupOf[gKey] = { name: gName, icon: gIco, items: [] };
          groups.push(gKey);
        }
        groupOf[gKey].items.push(vis);
      }
      if (grouped === 'aisle') {
        // The walk, not the recipe: a shopper visits the aisles in one order.
        groups = _aisleOrder().filter(function (k) { return !!groupOf[k]; });
      }
      var html = '';
      for (var gi = 0; gi < groups.length; gi++) {
        var grp = groupOf[groups[gi]];
        html += '<div class="hnp-shop-group">' +
          '<span class="hnp-shop-group-ico" aria-hidden="true">' + grp.icon + '</span>' +
          '<span class="hnp-shop-group-name">' + _esc(grp.name) + '</span>' +
          '<span class="hnp-shop-group-count">' + grp.items.length + '</span></div>' +
          (grid
            ? '<div class="hnp-shop-grid">' + grp.items.map(function (x) { return tile(x, rowState); }).join('') + '</div>'
            : grp.items.map(function (x) { return row(x, rowState); }).join(''));
      }
      return html;
    }

    // ── The two columns ────────────────────────────────────────────────────
    // Side by side and both open: "what is left to get" and "what I already
    // have" are two halves of one fact, and a segmented switch put one of them
    // behind a tap. Each column states its own count, so the pair is the
    // summary as well as the list.
    function columnHtml(kind, label, ico, count, contentHtml, keys, listDone) {
      // A text attribute is TEXT: the count is joined into the label first, and
      // the whole string leaves through one `_esc`.
      var ariaName = label + ' · ' + String(count);
      // ONE PRESS FOR THE WHOLE COLUMN (user request: "in the shopping list's
      // headers we could also add" the Log tab's ✓/↺). It is the SAME control as
      // a consumption group's: ✓ owns everything the column still lists, ↺ puts
      // the owned half back, and `is-all` greens it once the list itself is
      // complete. Each press writes the pantry flag its own rows write, one key
      // at a time, so the bulk and the single press cannot disagree.
      var bulkLabel = kind === 'buy'
        ? _t('panel.hydrationNutrition.shopBuyAllAria', 'Mark every item to buy as owned')
        : _t('panel.hydrationNutrition.shopHaveAllAria', 'Put every owned item back on the list');
      var bulkBtn = (keys && keys.length)
        ? '<button type="button" class="hnp-col-all' + (listDone ? ' is-all' : '') + '"' +
          ' data-hnp-shop-col-all="' + kind + '"' +
          ' aria-label="' + _esc(bulkLabel) + '" title="' + _esc(bulkLabel) + '">' +
          '<span aria-hidden="true">' + (kind === 'buy' ? '\u2713' : '\u21BA') + '</span></button>'
        : '';
      return '<div class="hnp-shop-col hnp-shop-col--' + kind + '" data-hnp-shop-col="' + kind + '"' +
        ' role="group" aria-label="' + _esc(ariaName) + '">' +
        '<div class="hnp-shop-col-head">' +
          '<span class="hnp-shop-col-ico" aria-hidden="true">' + ico + '</span>' +
          '<span class="hnp-shop-col-name">' + _esc(label) + '</span>' +
          '<span class="hnp-shop-col-n">' + count + '</span>' +
          bulkBtn +
        '</div>' +
        contentHtml +
      '</div>';
    }

    // ── The two empty columns say different things ─────────────────────────
    // "To buy" with nothing left is a DONE list (with the one undo it needs);
    // "I have it" with nothing in it is a hint that names the action that
    // fills it. Neither column is blank.
    var buyBody = buy.length
      ? columnItemsHtml(buy, 'need')
      : '<div class="hnp-shop-done"><span aria-hidden="true">✓</span> ' +
          _esc(_t('panel.hydrationNutrition.shopAllDone', 'You have everything on this list.')) +
          '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-reset-shop="1">' +
            _esc(_t('panel.hydrationNutrition.shopReset', 'Start the list over')) + '</button></div>';
    var haveBody = have.length
      ? columnItemsHtml(have, 'owned') +
        // The footnote explains the action that is ON the shelf rows, so it
        // belongs to that column alone.
        '<div class="hnp-footnote hnp-footnote--inset">' +
          _esc(_t('panel.hydrationNutrition.ownNote', '“I own this” keeps an item off the list for this trip only — put it back any time.')) +
          '</div>'
      : '<div class="hnp-hint">' + _esc(_t('panel.hydrationNutrition.pantryEmpty', 'Nothing here yet — tap an item under “To buy” and it moves here, off the list.')) + '</div>';

    // The progress line and the ⋯ are GONE from this card: both moved into the
    // hero (user request: "improve the shopping list's hero … then reskin, redo,
    // whatever you need"), which was already stating the same pair of counts. One
    // measure, one door — the card is the list itself now.
    var body =
      '<div class="hnp-shop-cols">' +
        columnHtml('buy', _t('panel.hydrationNutrition.shopViewToBuy', 'To buy'), _hnpUiIcon('cart','🛒'), buy.length, buyBody, buy, false) +
        columnHtml('have', _t('panel.hydrationNutrition.shopViewHave', 'I have it'), _hnpUiIcon('checkCircle','✅'), have.length, haveBody, have, buy.length === 0) +
      '</div>';
    return _cardHtml('shop', _t('panel.hydrationNutrition.shopTitle', 'Shopping list'), meta, body);
  }

  /**
   * The panel body. The FOUR states the panel can be in are decided here, once,
   * and each says one thing:
   *   no trip   — the header line explains what to set, and the targets are "—"
   *               (the numbers behind them are the DEFAULTS scenario, not this
   *               trip's, so printing them would be inventing data);
   *   no engine — the engine's own line, and no claim about a trip;
   *   no plan   — the planner is here but could not build one for this trip;
   *   planned   — the meal plan, this trip's picks and the shopping list.
   * Before this split the panel printed "No trip plan yet" AND "the engine has
   * not loaded yet — reload" AT THE SAME TIME, with the engine loaded and a full
   * plan available: two contradicting statements, one of them false.
   */
  /**
   * The no-trip simulator: four inputs, live numbers, and a real plan below.
   *
   * It is deliberately NOT a trip form. Nothing is saved, so leaving the panel
   * loses nothing and there is no half-created trip to come back to; the copy
   * says so, and the footer still points at the one real action (plan a trip).
   * The four inputs are the Gear Optimizer's pills, so the whole card is
   * keyboard-operable without new widgets.
   */
  // ── The simulator's scenario controls ─────────────────────────────
  //
  // The Gear Optimizer's simulator already owns this pattern: a row of
  // `sim-param-pill` buttons, each opening a `sim-popover-picker` of
  // `sim-opt-card` rows. The meal planner carried a SECOND shape for the same
  // idea — labelled rows of inline chips — so the app had two behaviours for
  // "change the scenario". This is the Gear Optimizer's shape, used here
  // unchanged: ONE pill per parameter, the pill states the CURRENT value, and
  // the picker holds the choices.
  //
  // Only one picker is open at a time, and the open one is dismissed like a
  // dialog: a click outside it, Escape, or picking an option.
  function _simPickers(slotEl) {
    if (!slotEl || typeof slotEl.querySelectorAll !== 'function') return [];
    try {
      return Array.prototype.slice.call(slotEl.querySelectorAll('.sim-popover-picker'));
    } catch (_) { return []; }
  }

  function _closeSimPickers(slotEl) {
    var picks = _simPickers(slotEl);
    for (var i = 0; i < picks.length; i++) {
      var picker = picks[i];
      if (picker && picker.classList) picker.classList.remove('open');
      var wrap = picker && picker.parentElement;
      var btn = wrap && typeof wrap.querySelector === 'function' ? wrap.querySelector('[data-hnp-pill]') : null;
      if (btn && typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', 'false');
    }
  }

  /**
   * Close every ⋯ menu on the screen at once.
   *
   * The delegated click handler already closes the menus a click landed
   * OUTSIDE of; a menu ITEM is inside its own wrapper, so an action that picks
   * something (group the list, change layout, import) has to dismiss its own
   * menu. Without this the list re-renders under a menu that is still open.
   */
  function _closeMoreMenus() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    var lists = document.querySelectorAll('[data-hnp-more-list]');
    for (var i = 0; i < lists.length; i++) {
      lists[i].hidden = true;
      var wrap = lists[i].parentNode;
      var btn = (wrap && wrap.querySelector) ? wrap.querySelector('[data-hnp-more-toggle]') : null;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  }

  function _toggleSimPicker(slotEl, name) {
    if (!slotEl || !name) return;
    var picker = null;
    try { picker = slotEl.querySelector('#hnp-picker-' + name); } catch (_) { picker = null; }
    if (!picker || !picker.classList) return;
    var isOpen = picker.classList.contains('open');
    _closeSimPickers(slotEl);
    if (isOpen) return;
    picker.classList.add('open');
    var wrap = picker.parentElement;
    var btn = wrap && typeof wrap.querySelector === 'function' ? wrap.querySelector('[data-hnp-pill]') : null;
    if (btn && typeof btn.setAttribute === 'function') btn.setAttribute('aria-expanded', 'true');
  }

  function _simHtml() {
    // One simulator option — the Gear Optimizer's `sim-opt-card` shape: an
    // icon and a title/description column. The `data-hnp-sim` /
    // `data-hnp-sim-value` attributes are the contract the click handler
    // already read for the old chips, so an option card IS the old chip,
    // wearing the Optimizer's clothes.
    var simOpt = function (name, value, ico, title, desc, active) {
      return '<button type="button" class="sim-opt-card' + (active ? ' active' : '') + '"' +
        ' data-hnp-sim="' + name + '" data-hnp-sim-value="' + _esc(String(value)) + '">' +
        '<span class="sim-opt-ico" aria-hidden="true">' + ico + '</span>' +
        '<span class="sim-opt-body"><strong class="sim-opt-title">' + _esc(title) + '</strong>' +
        '<span class="sim-opt-desc">' + _esc(desc) + '</span></span>' +
        '</button>';
    };
    // One parameter pill: the CURRENT value on the button, the choices in the
    // picker it opens. `aria-expanded` is what tells a screen reader whether
    // the picker is open.
    var simPill = function (name, ico, label, value, options) {
      return '<div class="sim-pill-wrap">' +
        '<button type="button" class="sim-param-pill" id="hnp-pill-' + name + '" data-hnp-pill="' + name + '"' +
        ' aria-haspopup="true" aria-expanded="false" aria-controls="hnp-picker-' + name + '">' +
        '<span class="pill-ico" aria-hidden="true">' + ico + '</span>' +
        '<span class="pill-lbl">' + _esc(label) + ':</span>' +
        '<span class="pill-val" id="hnp-pill-' + name + '-val">' + _esc(value) + '</span>' +
        '<span class="pill-caret" aria-hidden="true">' + _hnpUiIcon('chevronDown','▼') + '</span>' +
        '</button>' +
        '<div class="sim-popover-picker" id="hnp-picker-' + name + '" role="group" aria-label="' + _esc(label) + '">' +
        '<div class="sim-pop-head"><span>' + _esc(label) + '</span></div>' +
        '<div class="sim-picker-options">' + options + '</div>' +
        '</div>' +
        '</div>';
    };
    // ── Length: how many days the trip runs ─────────────────────────
    var dayOpts = '';
    for (var i = 0; i < _SIM_DAYS.length; i++) {
      var d = _SIM_DAYS[i];
      var dLabel = d === 1
        ? _t('panel.hydrationNutrition.simOneDay', '1 day')
        : _t('panel.hydrationNutrition.simDays', '{n} days').replace('{n}', String(d));
      var dDesc = d === 1
        ? _t('panel.hydrationNutrition.simDayTripDesc', 'Day trip, no overnight resupply')
        : _t('panel.hydrationNutrition.simDaysDesc', '{n} days on the trail').replace('{n}', String(d));
      dayOpts += simOpt('days', d, _hnpUiIcon('calendar','📅'), dLabel, dDesc, _simDays === d);
    }
    var daysValue = _simDays === 1
      ? _t('panel.hydrationNutrition.simOneDay', '1 day')
      : _t('panel.hydrationNutrition.simDays', '{n} days').replace('{n}', String(_simDays));
    // ── Weather: the temperature band the engine is given ───────────
    var temps = [
      ['cool', _hnpUiIcon('cool','❄️'), _t('panel.hydrationNutrition.simCool', 'Cool'), _t('panel.hydrationNutrition.simCoolDesc', 'Cold conditions')],
      ['mild', _hnpUiIcon('mild','🌤️'), _t('panel.hydrationNutrition.simMild', 'Mild'), _t('panel.hydrationNutrition.simMildDesc', 'Mild conditions')],
      ['warm', _hnpUiIcon('warm','☀️'), _t('panel.hydrationNutrition.simWarm', 'Warm'), _t('panel.hydrationNutrition.simWarmDesc', 'Warm conditions')],
      ['hot', _hnpUiIcon('hot','🔥'), _t('panel.hydrationNutrition.simHot', 'Hot'), _t('panel.hydrationNutrition.simHotDesc', 'Hot conditions')]
    ];
    var tempOpts = '';
    var tempValue = temps[1][2];
    var tempIco = temps[1][1];
    for (var t = 0; t < temps.length; t++) {
      tempOpts += simOpt('temp', temps[t][0], temps[t][1], temps[t][2], temps[t][3], _simTemp === temps[t][0]);
      if (_simTemp === temps[t][0]) { tempValue = temps[t][2]; tempIco = temps[t][1]; }
    }
    // ── Activity: what the party is doing ──────────────────────────
    // FOUR options, the same four the Trip Designer and the engine's ACTIVITIES
    // table carry (a walker could not simulate their own trip before, because
    // `walk` was the one activity this card omitted).
    var acts = [
      ['walk', _hnpUiIcon('walk','🚶'), _t('panel.hydrationNutrition.simWalk', 'Walk'), _t('panel.hydrationNutrition.simWalkDesc', 'On foot, no pack')],
      ['hike', _hnpUiIcon('hike','🥾'), _t('panel.hydrationNutrition.simHike', 'Hike'), _t('panel.hydrationNutrition.simHikeDesc', 'Walking with a pack')],
      ['run', _hnpUiIcon('run','🏃'), _t('panel.hydrationNutrition.simRun', 'Run'), _t('panel.hydrationNutrition.simRunDesc', 'Running')],
      ['cycle', _hnpUiIcon('cycle','🚴'), _t('panel.hydrationNutrition.simCycle', 'Cycle'), _t('panel.hydrationNutrition.simCycleDesc', 'Cycling')]
    ];
    var actOpts = '';
    var actValue = acts[0][2];
    var actIco = acts[0][1];
    for (var a = 0; a < acts.length; a++) {
      actOpts += simOpt('activity', acts[a][0], acts[a][1], acts[a][2], acts[a][3], _simActivity === acts[a][0]);
      if (_simActivity === acts[a][0]) { actValue = acts[a][2]; actIco = acts[a][1]; }
    }
    // No effort dial (user request: remove the Intensity pill): the activity
    // already states the effort through the trip's ONE shared grade
    // (`effortGrade` → `GRADE_TO_INTENSITY` in the scenario builder), so a
    // simulated run plans as veryHard and a walk as easy, exactly like a real
    // trip — a hand-set level beside a run would be a second, conflicting answer.
    // ── Crew: the party the totals are for ─────────────────────────
    // "People" named half of it: the party also carries the animals' water and
    // food, and the app calls that list the Crew everywhere else (user request:
    // "rename this to Crew"). One option is the animal case — 1 person + 1 pet —
    // because a walker with a dog could not state it at all (the roster's crew
    // editor is a separate trip, and the pet rows on the plan had no control
    // that would put them there).
    var peopleOpts = '';
    var peopleValue = '';
    var petOption = _t('panel.hydrationNutrition.simOnePersonOnePet', '1 person + 1 pet');
    for (var p = 1; p <= 4; p++) {
      var pTitle = p === 1
        ? _t('panel.hydrationNutrition.simOnePerson', '1 person')
        : _t('panel.hydrationNutrition.simPeopleAria', '{n} people').replace('{n}', String(p));
      var pDesc = _t('panel.hydrationNutrition.simCookingFor', 'Cooking for {n}').replace('{n}', String(p));
      peopleOpts += simOpt('people', p, _hnpUiIcon('users','👥'), pTitle, pDesc, _simPeople === p && !_simPets);
      if (_simPeople === p && !_simPets) peopleValue = pTitle;
    }
    // The animal case is a PARTY of one, with one pet beside it (pets take no
    // person slot — the service's own rule).
    peopleOpts += simOpt('crew', 1, _hnpUiIcon('dog','🐕'), petOption,
      _t('panel.hydrationNutrition.simOnePersonOnePetDesc', 'One walker and one animal'),
      _simPeople === 1 && _simPets > 0);
    if (_simPeople === 1 && _simPets > 0) peopleValue = petOption;

    // NO per-person numbers here: the hero above already states the scenario's
    // targets (and follows every dial), so a second pair of figures for the same
    // scenario would be the same fact in two labels (user request: "remove
    // this"). The card is the dials, nothing else.
    // WHAT THE CALCULATION ASSUMED (user request 2026-12-10): the pills state the
    // scenario's inputs, but the engine also prices the day at an ACTIVE-HOUR
    // count the dials never show — so the targets could not be checked against
    // anything. It is the engine's own answer (`activeHours`), read from the
    // same scenario the plan below is derived from, not a second estimate.
    var simHours = (function () {
      var sc = _simScenario();
      var hrs = sc && Number(sc.activeHours);
      return (isFinite(hrs) && hrs > 0) ? Math.round(hrs * 10) / 10 : null;
    })();
    var hoursHoursTxt = _t('panel.hydrationNutrition.simActiveHoursUnit', '{n} h/day').replace('{n}', String(simHours));
    var hoursHint = _t('panel.hydrationNutrition.simActiveHoursHint',
      'Active hours per day this scenario is priced at — the water and calorie targets come from it.');
    // A FACT, not a control: it is a span with the pill's own anatomy, so it reads
    // as one of the scenario's parameters without pretending to open a picker.
    var hoursFact = simHours == null ? ''
      : '<span class="sim-param-fact" id="hnp-sim-active-hours" title="' + _esc(hoursHint) + '">' +
        '<span class="pill-ico" aria-hidden="true">' + _hnpUiIcon('clock', '') + '</span>' +
        '<span class="pill-lbl">' + _esc(_t('panel.hydrationNutrition.simActiveHours', 'Active')) + ':</span>' +
        '<span class="pill-val">' + _esc(hoursHoursTxt) + '</span>' +
        '</span>';

    var body = '<div class="hnp-sim">' +
      // The fallback is the dictionary's own English line, and it states the
      // CONTRACT, not a convenience: this card is the simulator, whose bucket
      // is never adopted by a created trip (`mealLibraryStore.adoptTrip`). Copy
      // that promised the picks would travel was the promise this separation
      // exists to break (user instruction 2026-11-30: "make sure that data is
      // NEVER carried to a created trip").
      '<p class="hnp-sim-hint">' + _esc(_t('panel.hydrationNutrition.simHint',
        'No trip yet? Change the scenario and the targets and the plan below follow it. What you pick here stays in the simulator — it is never added to a trip.')) + '</p>' +
      '<div class="sim-pills-row">' +
        simPill('days', _hnpUiIcon('calendar','📅'), _t('panel.hydrationNutrition.simLength', 'Length'), daysValue, dayOpts) +
        hoursFact +
        simPill('temp', tempIco, _t('panel.hydrationNutrition.simWeather', 'Weather'), tempValue, tempOpts) +
        simPill('activity', actIco, _t('panel.hydrationNutrition.simActivity', 'Activity'), actValue, actOpts) +
        simPill('people', _simPets > 0 ? _hnpUiIcon('dog','🐕') : _hnpUiIcon('users','👥'), _t('panel.hydrationNutrition.simPeople', 'Crew'), peopleValue, peopleOpts) +
      '</div>' +
      '</div>';
    return _cardHtml('sim', _t('panel.hydrationNutrition.simTitle', 'Try a scenario'), '', body);
  }

  function _bodyHtml(slot) {
    // A new paint: the plan is derived fresh for it, and every reader inside
    // this render shares the one answer (see `_planCache`).
    _paintToken++;
    var hasTrip = _hasTrip();
    // No trip: the five display vars are read back from the SHARED patch and
    // the shared builder before anything is measured, so the pills, the hero
    // and the plan are one scenario (and a change made elsewhere shows here).
    if (!hasTrip) _syncSim();
    // No trip -> the SIMULATOR's scenario: the same one the plan below is
    // derived from. The hero's four numbers are the live answer to the
    // scenario's dials. They used to be dashes in this state, so the banner sat
    // blank while the simulator underneath computed the very same totals — two
    // surfaces disagreeing about one scenario.
    var scen = hasTrip ? _scenario() : _simScenario();
    var result = _planResult();
    var plan = result.plan;
    var tripKey = _tripKey();
    var M = _meals();
    var chosen = M ? M.getSelection(tripKey) : {};
    var pantry = M ? M.getPantry(tripKey) : {};
    // The sub-line speaks ONLY about the trip, and the TRIP is the first
    // question: without one there is no basis to state, whatever the defaults
    // scenario happens to compute.
    var sub = '';
    if (!hasTrip) {
      sub = _t('panel.hydrationNutrition.basisNoTrip', 'No trip plan yet — change the scenario below and these targets follow it.');
    }
    // Hero banner (Gear Closet shape) with the four targets as pills. In BOTH
    // states they come from the scenario the plan below is built on: this
    // trip's, or the simulator's when there is no trip.
    var shopItems = _shopItemsCurrent();
    // The active tab decides what the hero shows at the top: plan stats when
    // planning, list progress when shopping, today's consumption when logging.
    var activeTab = (_activeTab === 'shop' && shopItems.length === 0) ? 'plan' : _activeTab;
    // The consumption hero states ITS OWN basis — the day the card below is
    // showing — never the plan's kcal sentence.
    var consumeSub = '';
    if (hasTrip) {
      var cWin = _consumeTripWindow();
      var cDate = _consumeDateIso();
      var cDayNo = _consumeDayNumber(cDate, cWin);
      var cDayLbl = cDayNo
        ? _t('panel.hydrationNutrition.consumeDateLabel', 'Day {n} of {m}')
            .replace('{n}', String(cDayNo)).replace('{m}', String(cWin.days))
        : (cDate === _consumeToday()
            ? _t('panel.hydrationNutrition.consumeTodayChip', 'Today')
            : _consumeDateLabel(cDate));
      consumeSub = cDayLbl + ' · ' + _consumeDateLabel(cDate);
    }
    var h = _heroHtml(activeTab, sub, scen, chosen, consumeSub);

    // ── ONE body for both states ───────────────────────────────────────────
    // The no-trip state is not a different panel: it is the same panel with a
    // scenario the user can dial instead of a trip they created. Meals, picks,
    // the shopping list and the pantry all work off `_tripKey()`, which with no
    // trip resolves to the draft's stable "no trip yet" key — so a scenario's
    // picks are a REAL list you can add to, measure and shop from, not a
    // preview, and the two states cannot drift apart again.
    //
    // What actually differs is stated by the state itself: the simulator card
    // (only without a trip, because it IS the no-trip input), the plan card's
    // title and meta, and the failure sentence.
    var planCardHtml = '';
    var planTitle = hasTrip
      ? _t('panel.hydrationNutrition.planTitle', 'Meal plan')
      : _t('panel.hydrationNutrition.simPlanTitle', 'Meals for this scenario');
    // No card meta line: the scenario card's "2 days · 5,138 kcal a day" restated
    // the simulator's own dials right above it (user request: remove it).
    if (!plan) {
      // The engine case has two truths now that the panel loads its own copy:
      // still arriving is "loading", only a failed load earns the reload line.
      var why = result.reason === 'engine-missing'
        ? (_engineLoad === 'failed'
            ? _t('panel.hydrationNutrition.engineMissing', 'The meal planner could not load on this screen, so meal ideas are hidden. Check your connection and reload.')
            : _t('panel.hydrationNutrition.engineLoading', 'Loading the meal planner…'))
        : (hasTrip
            ? _t('panel.hydrationNutrition.planFailed', 'Could not build a meal plan for this trip — check its dates in the Trip Designer.')
            : _t('panel.hydrationNutrition.simFailed', 'Could not build a preview for this scenario.'));
      planCardHtml = _cardHtml('plan', planTitle, '',
        _planToolsHtml() +
        '<div class="hnp-empty" role="status">' + _esc(why) + '</div>' +
        '<div data-hnp-plan-body="1">' + _slotsHtml(_fallbackPlan(), pantry, chosen) + '</div>');
    } else {
      planCardHtml = _cardHtml('plan', planTitle, '',
        _planToolsHtml() + '<div data-hnp-plan-body="1">' + _slotsHtml(plan, pantry, chosen) + '</div>');
    }
    // The picks are the user's own state, not the planner's output: a planner
    // that failed (or is still loading) must not take the picked meals away with
    // it. The card renders without a plan — no coverage bar, no target — so the
    // picks, their steppers and the clear action all stay reachable. It is only
    // shown when the key actually owns something: an empty card next to an error
    // says nothing.
    // ONE right-hand column: the picks and the resupply plan they imply. The
    // two are a stack, not grid neighbours — the plan card beside them is far
    // taller, so placing them as separate grid rows left the resupply card
    // stranded at the bottom of the plan with a wall of empty space above it
    // (user: it belongs "under the On this trip's card").
    var picks = '';
    if (plan) picks += _chosenHtml(plan, chosen, scen);
    else if (_tripMealCount() > 0) picks += _chosenHtml(null, chosen, scen);
    // Resupply as its own card below the chosen card: a separate domain
    // (what to gather en-route) with its own header. Renders nothing when
    // the need fits inside the carry limit.
    picks += _resupplyCardHtml(scen);
    var showShop = !!(plan || shopItems.length);
    var shopCards = showShop ? _shopHtml(shopItems, pantry) : '';
    // Both panels are rendered and the inactive one is `hidden` (not merely
    // styled away): the markup stays one state → one DOM, so a repaint cannot
    // desynchronise the tabs, and assistive tech skips the panel it is not on.
    var planPanel = '<div class="hnp-plan-layout hnp-plan-layout--split">' +
      planCardHtml +
      (picks ? '<div class="td-side-drawer-main hnp-col">' + picks + '</div>' : '') +
      '</div>';
    if (!hasTrip) {
      if (_simClosed) {
        var revealLabel = _t('panel.hydrationNutrition.revealSim', 'Show scenario');
        planPanel = '<div class="hnp-sim-layout td-side-drawer-layout td-side-drawer-layout--right td-side-drawer-layout--closed">' +
          '<div class="td-side-drawer-main hnp-col">' + planPanel + '</div>' +
          '<button type="button" class="hnp-sim-reveal td-side-drawer__action td-side-drawer__action--reveal" data-td-side-drawer="reveal" aria-label="' + _esc(revealLabel) + '" title="' + _esc(revealLabel) + '">' +
            '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m9 18 6-6-6-6"></path></svg>' +
          '</button>' +
          '</div>';
      } else {
        planPanel = '<div class="hnp-sim-layout ' + _simLayoutClass(_simFolded) + '">' +
          '<div class="td-side-drawer-main hnp-col">' + planPanel + '</div>' +
          _simHtml() +
          '</div>';
      }
    }
    var consumePanel = _consumptionCardHtml();
    h +=
      // The journey IS the navigation now: the tab strip beside it listed the
      // same destinations, so it was removed (user request: "it feels
      // redundant"). A stage states WHICH panel is open and HOW FAR the trip
      // is at once — the tick stays on Shop while the reader is on Meals, which
      // a tab could not say. Stages whose panel is not on screen are not
      // rendered, so the flow never offers a door that opens nothing: Shop
      // steps aside with an empty list, Log needs a trip, Pack the checklist.
      _journeyHtml(chosen, { hasTrip: hasTrip, showShop: showShop }) +
      _tabPanelHtml(activeTab, 'plan', planPanel, hasTrip ? '' : 'hnp-body--sim') +
      (showShop ? _tabPanelHtml(activeTab, 'shop', shopCards) : '') +
      (hasTrip ? _tabPanelHtml(activeTab, 'consume', consumePanel, null, 'consume') : '');
    // ORDER MATTERS at the end of the panel: the gear-pack footer is pinned to
    // the bottom of the sheet, so it is the LAST child — anything after it
    // would scroll under a bar that never moves.
    // When the shell handed us a footer strip (`props.footerEl`, the mount path
    // the sheet uses), the strip IS that foot: painting a second copy at the end
    // of the body would give every one of its controls a twin.
    return h + _fileInputsHtml() + _footHtml(slot, chosen, hasTrip) + (_sheetFootEl ? '' : _gearFootHtml());
  }

  /**
   * The two importers' file inputs, at the panel's root — OUTSIDE both
   * tabpanels.
   *
   * They used to live inside the card that owns the import (the plan toolbar's
   * ⋯, the shopping list's ⋯), which was fine while the only door to each was
   * that card's own menu. The hero's ⋯ is a third door: opening the meal
   * importer while the Shopping tab is showing used to mean `input.click()` on
   * an input inside a `hidden` tabpanel — a browser-dependent path — and the
   * list importer's input did not exist at all when the list was empty. One
   * input each, one place, whichever tab is up.
   */
  function _fileInputsHtml() {
    return '<div class="hnp-file-inputs" hidden>' +
      '<input type="file" accept="application/json,.json,text/csv,.csv" data-hnp-meal-file="1" />' +
      '<input type="file" accept=".csv,.txt,text/csv,text/plain" data-hnp-shop-file="1" />' +
    '</div>';
  }

  /**
   * One panel wrapper. The `hidden` attribute — not a CSS class — is what keeps
   * the off-screen panel out of the accessibility tree, and it is what
   * `applyTab` toggles in place.
   *
   * `role="region"` named after its OWN stage, not `role="tabpanel"`: the
   * journey rail is a stages navigation rather than a tablist — one of its steps
   * (Pack) opens another surface — so nothing here may claim to be its panel.
   * The name is the stage's own word (Meals / Shop / Log), so landmark
   * navigation and the rail agree on what each place is called.
   */
  function _tabPanelHtml(active, name, inner, extraClass, secName) {
    var label = (name === 'shop')
      ? _t('panel.hydrationNutrition.journeyShop', 'Shop')
      : ((name === 'consume')
        ? _t('panel.hydrationNutrition.journeyLog', 'Log')
        : _t('panel.hydrationNutrition.journeyPlan', 'Meals'));
    return '<div class="hnp-body' + (extraClass ? ' ' + extraClass : '') + '" id="hnp-tab-' + name + '"' +
      ' role="region" aria-label="' + _esc(label) + '" data-hnp-tabpanel="' + name + '"' +
      (secName ? ' data-hnp-sec="' + secName + '"' : '') +
      (active === name ? '' : ' hidden') + '>' + inner + '</div>';
  }

  /**
   * The TRIP JOURNEY — the panel's ONLY navigation, and the order it is used in.
   *
   * It answers both questions a reader has at once, which is why the tab strip
   * it replaced was redundant (user request: the tabs "feel redundant" beside
   * it). WHICH panel is open — every panel stage switches to it in place — and
   * HOW FAR the trip has got, because a stage can be finished while its panel
   * is closed (`Shop` stays ticked on Meals), with the live count under each
   * label as the evidence:
   *  1 Meals → plan, write and pick what the trip eats
   *  2 Shop  → buy what the plan cannot make from the cupboard
   *  3 Pack  → the gear checklist's own door (the strip at the bottom)
   *  4 Log   → mark what was actually eaten/drunk on the trip
   *
   * Pack is the one stage that opens a DIFFERENT surface (the pinned gear foot),
   * so it is an action, not a panel switch, and the rail is therefore a steps
   * navigation rather than a tablist. A stage with no panel to switch to is not
   * rendered at all — see the guards below.
   */
  // Has the trip sheet been printed in this session? The Print stage's own
  // done-mark, and nothing else reads it: the printed document is not app
  // state, so it is remembered for the session that printed it and no longer.
  var _journeyPrinted = false;

  /** Tick the Print stage the moment its sheet is asked for.
   *
   *  Printing does not change any store, so nothing re-renders the rail on its
   *  own: the stage would keep saying "Full trip sheet" until the panel was next
   *  mounted, which reads as a press that did nothing. This marks the stage that
   *  was actually pressed — `is-done` plus the ✓ and the spoken word, the same
   *  three carriers `_journeyHtml` writes — and touches nothing else. Guarded
   *  throughout: a missing mark is an affordance lost, never a failed print. */
  function _markPrintStageDone(btn) {
    try {
      var li = btn && btn.closest ? btn.closest('.hnp-jstep') : null;
      if (!li || !li.classList) return;
      li.classList.add('is-done');
      if (li.setAttribute) li.setAttribute('data-hnp-done', '1');
      var lbl = li.querySelector ? li.querySelector('.hnp-jstep-lbl') : null;
      if (lbl && lbl.insertAdjacentHTML && !(lbl.querySelector && lbl.querySelector('.hnp-jstep-mark'))) {
        lbl.insertAdjacentHTML('beforeend', '<span class="hnp-jstep-mark" aria-hidden="true">✓</span>');
      }
      var copy = li.querySelector ? li.querySelector('.hnp-jstep-copy') : null;
      if (copy && copy.insertAdjacentHTML && !(copy.querySelector && copy.querySelector('.sr-only'))) {
        copy.insertAdjacentHTML('beforeend', '<span class="sr-only">'
          + _esc(_t('panel.hydrationNutrition.journeyDone', 'Done')) + '</span>');
      }
    } catch (_) { /* see above: a mark must never break the print */ }
  }

  function _journeyHtml(chosen, opts) {
    opts = opts || {};
    var picked = 0;
    var ids = Object.keys(chosen || {});
    for (var i = 0; i < ids.length; i++) picked += Number(chosen[ids[i]]) || 0;
    var M = _meals();
    var pantry = M ? (M.getPantry(_tripKey()) || {}) : {};
    var shopTotal = 0;
    var toBuy = 0;
    try {
      var shopItems = _shopItems(chosen);
      shopTotal = shopItems.length;
      toBuy = _countToBuy(shopItems, pantry).toBuy;
    } catch (_) { shopTotal = 0; toBuy = 0; }
    // The pack's pair comes from the pack's OWN seam, the same read the gear
    // foot makes: two surfaces, one list.
    var packTotal = 0;
    var packRemaining = 0;
    var packReady = false;
    try {
      // The plugin gate comes FIRST: a bridge left over from a session whose
      // Gear Manager is now off still answers, so reading it alone let the Pack
      // stage draw "0 of 4 packed" and open a checklist the plugin no longer
      // owns (user report 2026-11: "hide or disable this as the gear plugin is
      // disabled").
      var seam = _packAvailable() ? _gearSeam() : null;
      if (seam && typeof seam.packableCount === 'function') {
        // The SAME trimmed pair the sheet foot states (see `_packSubjectCounts`),
        // so the rail and the strip cannot count different lists.
        var subjectPair = _packSubjectCounts(seam);
        if (subjectPair) {
          packTotal = subjectPair.total;
          packRemaining = subjectPair.remaining;
          packReady = true;
        }
      }
    } catch (_) { packReady = false; }
    // The stage counts the SAME subject the sheet foot does — the checklist PLUS
    // the picks and the carried rows still to hand over (user report: one pick
    // with Water Carry and Electrolyte Tabs read "Nothing to pack yet" beside a
    // strip that promised three). A single count for the whole pack journey, so
    // the rail and the foot cannot disagree about where the trip is.
    if (packReady) {
      var pendingPack = 0;
      try {
        pendingPack = _packPendingMealLabels().length + _packPendingRowLabels().length;
      } catch (_) { pendingPack = 0; }
      packTotal += pendingPack;
      packRemaining += pendingPack;
    }
    var logged = 0;
    var logTotal = 0;
    try {
      var cStore = _consumeStore();
      var cDay = _consumeDateIso();
      var cState = cStore ? (cStore.getConsumption(cDay) || {}) : {};
      var cItems = _consumeItems(cDay) || [];
      logTotal = cItems.length;
      for (var c = 0; c < cItems.length; c++) if (cState[cItems[c].name] === true) logged++;
    } catch (_) { logged = 0; logTotal = 0; }

    var active = _activeTab || 'plan';
    // The stage numbers are assigned AS RENDERED, so they are the order on
    // screen: a flow of two stages must not read "1 → 4" just because Shop and
    // Log have nothing to show on this trip yet.
    var seq = 0;
    var step = function (target, icon, label, meta, o) {
      o = o || {};
      seq += 1;
      var current = !!target && active === target;
      var cls = 'hnp-jstep' + (current ? ' is-current' : '')
        + (o.done ? ' is-done' : '') + (o.static ? ' is-static' : '');
      // DONE IS A MARK, NOT A REPLACED NUMBER (the gear checklist's strip has the
      // same contract): the stage keeps its place in the order, and the ✓ rides
      // beside the label so a finished stage still reads as "this is step 1, and
      // it is done" — including while it is the step on screen. Swapping the
      // number for a ✓ erased the order the moment a step was finished, and hid
      // the tick entirely on the current stage, which is exactly where the user
      // performs the act that finishes it (pick the meals, confirm the pack).
      // The tick is decorative (the number is too); the word is for non-visual
      // readers, because colour and glyph are not the only carrier of `is-done`.
      var inner = '<span class="hnp-jstep-no" aria-hidden="true">' + String(seq) + '</span>' +
        '<span class="hnp-jstep-copy">' +
          '<span class="hnp-jstep-lbl"><span class="hnp-jstep-ico" aria-hidden="true">' + icon + '</span>' + _esc(label) +
            (o.done ? '<span class="hnp-jstep-mark" aria-hidden="true">✓</span>' : '') +
          '</span>' +
          (meta ? '<span class="hnp-jstep-meta">' + _esc(meta) + '</span>' : '') +
          (o.done ? '<span class="sr-only">' + _esc(_t('panel.hydrationNutrition.journeyDone', 'Done')) + '</span>' : '') +
        '</span>';
      var doneAttr = o.done ? ' data-hnp-done="1"' : '';
      if (o.static) {
        return '<li class="' + cls + '"' + doneAttr + '><span class="hnp-jstep-btn">' + inner + '</span></li>';
      }
      // A panel stage wears the panel's own hook — `data-hnp-tab` and the id the
      // old tab strip used — because it IS the switch now: `applyTab` reads
      // those, and it repaints this stage's marker in place. Pack carries its
      // own action attribute instead, and claims no panel.
      var attrs = o.attr || (' data-hnp-tab="' + target + '" id="hnp-tabbtn-' + target + '"');
      return '<li class="' + cls + '"' + doneAttr + '><button type="button" class="hnp-jstep-btn"' + attrs +
        (current ? ' aria-current="step"' : '') + '>' + inner + '</button></li>';
    };

    // INLINE SVG, NOT THE GLYPH. `🍽` U+1F37D is Emoji_Presentation=No, so an
    // icon position that asks for it gets a TEXT glyph no ordinary font carries
    // and the platform answers with the boxed hex code (audit:emoji-presentation,
    // the same family as the bin and the thermometer). The glyph stays as the
    // FALLBACK for a surface that never loaded the UiKit registry, so the stage
    // can't render blank. The SVG strokes with `currentColor`, so the icon
    // follows the label's state colours (green when done) for free.
    var body = step('plan', _svgIcon('svgMeal', '🍽️'),
      _t('panel.hydrationNutrition.journeyPlan', 'Meals'),
      picked
        ? _t('panel.hydrationNutrition.journeyPicked', '{n} serving(s) picked').replace('{n}', String(picked))
        : _t('panel.hydrationNutrition.journeyNoPicks', 'Pick your meals'),
      { done: picked > 0 });
    // The Shop stage only exists when the Shop panel does (the list steps aside
    // when it is empty), so the rail never points at a panel that is not there.
    if (opts.showShop) {
      body += step('shop', _hnpUiIcon('cart','🛒'),
        _t('panel.hydrationNutrition.journeyShop', 'Shop'),
        shopTotal
          ? (toBuy
              ? _t('panel.hydrationNutrition.journeyToBuy', '{n} to buy').replace('{n}', String(toBuy))
              : _t('panel.hydrationNutrition.journeyBought', 'All bought'))
          : _t('panel.hydrationNutrition.journeyShopEmpty', 'List is empty'),
        { done: shopTotal > 0 && toBuy === 0 });
    }
    // THE PACK STAGE IS GONE (user request 2026-12-12: "we need to remove the
    // step 3"). The plan's rows are a mirror here and are no longer checklist
    // rows, so a stage that graded "is this packed" would grade a list this
    // panel no longer writes. The flow is Meals → Shop → Log → Print.
    if (opts.hasTrip) {
      body += step('consume', '✅',
        _t('panel.hydrationNutrition.journeyLog', 'Log'),
        logTotal
          ? _t('panel.hydrationNutrition.journeyLogged', '{n} of {m} today')
              .replace('{n}', String(logged)).replace('{m}', String(logTotal))
          : _t('panel.hydrationNutrition.journeyLogEmpty', 'Nothing to log yet'),
        // The day is finished when every row on it is logged — the same
        // "finished means the whole list" rule Pack and Shop use. A day with
        // nothing on it is not a finished day, so it makes no claim.
        { done: logTotal > 0 && logged >= logTotal });
      // The LAST stage is not a panel: it is the sheet you take with you. It
      // claims no tab (its own hook), so `applyTab` never treats it as a
      // destination (user request: "class=hnp-journey add a new element. it is
      // call print").
      body += step('', _hnpUiIcon('print','🖨️'),
        _t('panel.hydrationNutrition.journeyPrint', 'Print'),
        _t('panel.hydrationNutrition.journeyPrintMeta', 'Full trip sheet'),
        // Printing is an ACT, so it finishes the stage once it has happened in
        // this session: there is no stored "printed" state to read (a sheet is
        // not app state), and claiming it from the store would be a second
        // truth beside the document itself.
        { attr: ' data-hnp-trip-report="1"', done: !!_journeyPrinted });
    }
    return '<nav class="hnp-journey" aria-label="' + _esc(_t('panel.hydrationNutrition.journeyAria', 'Trip flow')) + '">' +
      '<ol class="hnp-journey-list">' + body + '</ol>' +
      '</nav>';
  }

  /**
   * The bottom of the panel — only for a planned trip, where the one forward
   * action is widening the sheet everything is already shown in.
   *
   * There is no footer without a trip. It used to carry a "Plan a trip" button
   * and the estimate sentence, but the button was the only thing in it: the
   * panel's work (simulate, pick, shop) is all on this surface, and a CTA to
   * leave it sat under a plan that did not need a trip to be built. The
   * estimate sentence went with it — a no-trip sheet has no estimate of its
   * own to disclaim, and the trip sheet still states it below its own CTA.
   */
  /**
   * The pack's published seam as a whole OBJECT (not just the meal-row write).
   *
   * `_packBridge()` asks "can I write a meal row", which is the one question the
   * picks need; the gear foot asks several (progress, bulk writes, the confirm
   * flag), so it resolves the same bridge without narrowing it to one method.
   */
  function _gearSeam() {
    try {
      var b = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
      return (b && typeof b === 'function') ? b : null;
    } catch (_) { return null; }
  }

  /**
   * EVERY ROW OF THE SHOPPING LIST in one press: ✓ owns everything still on
   * "To buy", ↺ puts the owned half back. ONE writer for the two surfaces that
   * offer it — the columns' own heads and the foot's Shopping pair — so the bulk
   * press and a single row's own control can never disagree. Each write is the
   * pantry flag the row itself toggles, and a row already in the asked-for state
   * is skipped rather than rewritten. Returns how many rows moved.
   */
  function _bulkShopOwned(own) {
    var store = _meals();
    if (!store || typeof store.setPantryItem !== 'function') return 0;
    var items = _shopItemsCurrent() || [];
    var pantry = {};
    try { pantry = store.getPantry(_tripKey()) || {}; } catch (_) { pantry = {}; }
    var moved = 0;
    // Written here rather than inside a `withStore` batch: this helper is read by
    // the panel's click handler, where the batch lives in the mount closure, and
    // each write is the one the row's OWN control makes — the same N writes a
    // user would produce by tapping every row. (The day helper batches, because
    // there the store offers a whole-map persist.)
    for (var i = 0; i < items.length; i++) {
      var item = items[i] || {};
      if (!item.key) continue;
      // Only the rows on the OTHER side of the split: a press must not rewrite
      // what is already in the state it asks for.
      if ((pantry[item.key] === true) === own) continue;
      if (store.setPantryItem(_tripKey(), item.key, own)) moved++;
    }
    return moved;
  }

  /**
   * THE WHOLE DAY'S LOG in one press: every item the day lists, logged or
   * unlogged. The hero's Mark all / Clear all and the foot's Log pair are the
   * same gesture, so both come through here — one composed map and ONE persist
   * (`setConsumptionState`), because thirty `toggleConsumption` calls are thirty
   * writes and thirty events. Older stores that only have the per-item toggle
   * get N writes to the same end state. Returns how many items changed.
   */
  function _bulkDayConsumed(want) {
    var store = _consumeStore();
    if (!store) return 0;
    var date = _consumeDateIso();
    var grouped = _consumeGroupedItems(date) || {};
    var items = [];
    var seen = {};
    for (var g in grouped) {
      if (!Object.prototype.hasOwnProperty.call(grouped, g)) continue;
      var rows = grouped[g] || [];
      for (var i = 0; i < rows.length; i++) {
        var rowName = rows[i] && rows[i].name;
        if (!rowName || seen[rowName]) continue;
        seen[rowName] = true;
        items.push(rows[i]);
      }
    }
    var state = {};
    try { state = store.getConsumption(date) || {}; } catch (_) { state = {}; }
    var moved = 0;
    for (var n = 0; n < items.length; n++) if (_consumeItemIsDone(state, items[n]) !== want) moved++;
    // Nothing disagrees with the request: writing would be a no-op persist and a
    // needless event, so the press is reported as the no-change it is.
    if (!moved) return 0;
    var wrote = false;
    if (typeof store.getConsumptionState === 'function'
      && typeof store.setConsumptionState === 'function') {
      try {
        var doc = store.getConsumptionState() || {};
        var day = {};
        var prev = doc[date] || {};
        for (var dk in prev) {
          if (Object.prototype.hasOwnProperty.call(prev, dk)) day[dk] = prev[dk] === true;
        }
        for (var w = 0; w < items.length; w++) {
          var nm = String(items[w].name || '');
          var qn = _consumeItemQty(items[w]);
          day[nm] = want;
          for (var uk = 1; uk <= qn; uk++) { delete day[nm + '::__u' + uk]; }
        }
        doc[date] = day;
        store.setConsumptionState(doc);
        wrote = true;
      } catch (_) { wrote = false; }
    }
    if (!wrote) {
      for (var t = 0; t < items.length; t++) {
        var nm2 = String(items[t].name || '');
        var qn2 = _consumeItemQty(items[t]);
        if (_consumeItemIsDone(state, items[t]) !== want) {
          if (typeof store.setConsumption === 'function') {
            store.setConsumption(date, nm2, want);
            for (var uk2 = 1; uk2 <= qn2; uk2++) store.setConsumption(date, nm2 + '::__u' + uk2, false);
          } else {
            store.toggleConsumption(date, nm2);
          }
        }
      }
    }
    return moved;
  }

  /**
   * The gear pack's own foot, inside the planner, on the Active Trip only.
   *
   * The planner and the pack answer the same question from two ends — the plan
   * says what food and water the trip needs, the checklist says whether it is in
   * the bag — so a user reading the plan had to close it, find the pack, and
   * come back to see whether anything had moved. This is that round trip
   * removed: the SAME numbers (the pack's `packableCount` subject, so the count,
   * the badge and what "Pack All" writes are one list), the SAME bulk writes
   * (`packAll` / `unpackAll`, and Mark all packed first hands the picks that are
   * not yet listed over through the row's own seam), and the SAME confirmation
   * (`globalFinishPacking`, the one action the AT hero's CTA and the pack's own
   * Confirm call).
   *
   * It renders NOTHING outside the Active Trip, and nothing at all when the pack
   * has no bridge on this page: a footer of dead controls is worse than no
   * footer.
   */
  function _gearFootHtml() {
    // A real trip decides this, NOT the shell's mode string: the mode global is
    // written by whoever entered the trip, so a stale or missing value read at
    // paint time silently deleted the whole footer (user report: "the meal
    // planner also needs a similar footer", over a foot that rendered nowhere).
    // `_hasTrip()` is the panel's own answer to the question the foot depends
    // on, and it already excludes the dashboard's sandbox (`_dashboardSurface`),
    // which is exactly the surface the foot must not appear on.
    // NO TRIP: the pack still has a DOOR (the checklist exists whether or not a
    // trip does), so the strip states exactly that and nothing else — no
    // progress it cannot measure and no confirm to give. The dashboard is the
    // one exception: it is the simulator, where "the pack" means nothing.
    if (!_hasTrip()) {
      // NO PACK, STILL A FOOT (user report: "the panel footer is missing, so I
      // cannot confirm the meals"). The strip used to return '' here, which made
      // the whole footer — including the close-out — disappear on the one
      // surface that is nothing BUT a footer. The panel's own end-of-body foot is
      // the floor: with no pack to report on, the strip says exactly what the
      // body would have said.
      if (_dashboardSurface()) {
        // The DASHBOARD is the simulator: it gets the strip's MEASUREMENT (the
        // day's coverage) but not the two actions — there is no trip pack to
        // open and nothing to confirm (user request: "in the dashboard mode we
        // also need to show this footer but hide the show gear pack and confirm
        // cta buttons").
        if (!_footCoverage) return _closeFootHtml();
        return '<footer class="hnp-gear-foot" aria-label="' + _esc(_t('panel.hydrationNutrition.gearFootLabel', 'Gear pack')) + '">'
          + '<div class="hnp-gf-line hnp-gf-line--measure"><div class="hnp-gf-cov">' + _footCoverage + '</div></div>'
          + '</footer>';
      }
      // The day's coverage is the strip's MEASURE wherever the plan can state
      // one — a trip with no pack still covers (or falls short of) a day, so the
      // block is not conditional on a checklist existing. The checklist door is
      // NOT part of this strip any more: it lives in the sheet head.
      if (!_footCoverage) return _closeFootHtml();
      var covOnly = '<div class="hnp-gf-line hnp-gf-line--measure"><div class="hnp-gf-cov">' + _footCoverage + '</div></div>';
      return '<footer class="hnp-gear-foot" aria-label="' + _esc(_t('panel.hydrationNutrition.gearFootLabel', 'Gear pack')) + '">'
        + covOnly
        + '</footer>';
    }
    // The PROGRESS, the two bulk ticks and the confirm all read the pack's own
    // seam, so without it there is no state to state. The panel's CONFIRM does
    // not read it, and this strip is its only home: dropping it with the seam
    // would delete an action that still works.
    // The seam less the PLUGIN is the same surface: a bridge left over from a
    // session whose gear manager is now off must not resurrect the pack's
    // state, its switch or its door (user request: "if gear manager plugin is
    // disable we don't show anything related to packing"). The fallback below
    // already gates every pack affordance on `_packAvailable()`.
    var seam = _packAvailable() ? _gearSeam() : null;
    if (!seam) {
      // A trip with no pack bridge is the case the user hit: the progress, the
      // bulk ticks and the confirm all read the seam, so the strip dropped its
      // whole markup — footer gone, nothing to press. The panel's close-out
      // does not read the seam, so it is what the strip shows instead (the
      // checklist door lives in the sheet HEAD now, not in this strip).
      // The CONFIRM survives the missing seam (user report 2026-11: "we are
      // missing the Confirm button (if gear plugin is disabled)"). It is the
      // planner's own close-out — on the Meals tab it writes the PLAN's flag
      // (`globalConfirmMeals`), not the pack's — so losing the pack bridge must
      // not take it away from a live trip. The gear hand-off it normally does
      // is guarded inside the handler, so the press is still honest here.
      // The label states the ACTION, not the subject (user request: "do not say
      // in this case Confirm these meals, just say Confirm") — with no pack to
      // report on, this strip has one thing to press and the words now match it.
      var noSeamConfirm = _hasTrip()
        ? '<button type="button" class="hnp-gf-confirm" data-hnp-gear-confirm aria-pressed="false" title="'
            + _esc(_t('panel.hydrationNutrition.footConfirm', 'Confirm')) + '">'
            + _esc(_t('panel.hydrationNutrition.footConfirm', 'Confirm')) + '</button>'
        : '';
      // The same ONE row the packed footer draws: the controls sit to the right
      // of the measurement, behind the vertical rule (user request: save the
      // height the second band cost).
      var noSeamActs = noSeamConfirm
        ? '<div class="hnp-gf-acts">' + noSeamConfirm + '</div>'
        : '';
      var covNoSeam = _footCoverage
        ? '<div class="hnp-gf-line hnp-gf-line--measure"><div class="hnp-gf-cov">' + _footCoverage + '</div>' + noSeamActs + '</div>'
        : '<div class="hnp-gf-line hnp-gf-line--measure">' + noSeamActs + '</div>';
      if (!covNoSeam) return _closeFootHtml();
      return '<footer class="hnp-gear-foot" aria-label="' + _esc(_t('panel.hydrationNutrition.gearFootLabel', 'Gear pack')) + '">'
        + covNoSeam
        + '</footer>';
    }
    // The COUNTS describe the list `packAll` would write — not the gear
    // universe — so the sentence, the two badges and the press cannot disagree
    // (the gear weight card learned this the hard way: "21 remaining" over a
    // pack of 22).
    // ONE reader for the pair, shared with the journey rail: both trim the
    // aggregate ration line this panel does not draw.
    var subjectCounts = _packSubjectCounts(seam);
    var total = subjectCounts.total;
    var remaining = subjectCounts.remaining;
    // The press writes MORE than the pack's own subject: its first gesture hands
    // every pick that is not on the checklist over to it, packed (see the
    // `[data-hnp-gear-pack-all]` handler). Rows the strip did not count made the
    // button promise "Mark all 3" and the bar read "4 of 4" one press later
    // (user report: "when I select mark all packed (3) in the end it shows 4
    // packed items. why?"), so the meals the press would add are part of the
    // number it states.
    // The picks the press would add AND the carried rows it would hand over:
    // the strip states the list its own write produces, which is the meal plus
    // water, tabs, the animals' rows — not the checklist alone (user report:
    // "do we take into account the meals and the carried with the pack items?").
    var packed = Math.max(0, total - remaining);
    var pct = total > 0 ? Math.round((packed / total) * 100) : 0;
    var confirmed = false;
    try {
      var cs = (typeof seam.confirmState === 'function') ? seam.confirmState() : null;
      confirmed = !!(cs && cs.packedComplete === true);
    } catch (_) { confirmed = false; }

    var statusTxt = _t('panel.hydrationNutrition.gearFootPacked', '{packed} of {total} packed ({pct}%)')
      .replace('{packed}', String(packed))
      .replace('{total}', String(total))
      .replace('{pct}', String(pct));
    // ── The action row ANSWERS THE TAB ────────────────────────────────────
    // (user request: "make the bottom part even more context aware, i.e if
    // shopping list tab we could say mark all as bought etc. in Log mode we
    // could say mark all as consumed"). Each tab gets its own two bulk gestures,
    // its own pair of counts and its own subject: the pack's rows on Meals, the
    // shopping list's two halves on Shopping, the day's log on Consumption.
    // Every one of them writes through the SAME seam the single-row control
    // writes (the pack's `packAll`/`unpackAll`, the pantry flag each shopping row
    // toggles, the day map each Log row toggles), so a bulk press can never
    // disagree with ticking one row.
    var tab = _activeTab || 'plan';
    // Shopping: the list's own split, read exactly the way the two columns read
    // it — same items, same pantry bag, same count — so the badge and the column
    // head above it cannot state different numbers. Consumption: the day the
    // state line above counts.
    var shopCounts = null;
    var consumeCounts = null;
    if (tab === 'shop') {
      try {
        var fcItems = _shopItems(_meals() ? _meals().getSelection(_tripKey()) : {});
        var fcPantry = _meals() ? (_meals().getPantry(_tripKey()) || {}) : {};
        var fcTotal = (fcItems || []).length;
        var fcToBuy = _countToBuy(fcItems, fcPantry).toBuy;
        shopCounts = { total: fcTotal, toBuy: fcToBuy, owned: Math.max(0, fcTotal - fcToBuy) };
      } catch (_) { shopCounts = null; }
    } else if (tab === 'consume') {
      try {
        var fcStore = _consumeStore();
        var fcDate = _consumeDateIso();
        var fcDay = _consumeItems(fcDate) || [];
        var fcState = fcStore ? (fcStore.getConsumption(fcDate) || {}) : {};
        var fcLogged = 0;
        for (var fci = 0; fci < fcDay.length; fci++) {
          if (fcState[fcDay[fci].name] === true) fcLogged++;
        }
        consumeCounts = {
          total: fcDay.length,
          logged: fcLogged,
          remaining: Math.max(0, fcDay.length - fcLogged),
        };
      } catch (_) { consumeCounts = null; }
    }
    // The pack's pair is the shape every tab fills in, and the pair the Meals tab
    // keeps. It carries the rule that made it the write it is: three pack-wide
    // buttons on one row read as the same gesture with different words, so "Mark
    // all packed" IS the write that hands the picks over as well (see the
    // handler) — "add the day to the list" and "tick the list" are one gesture,
    // not two.
    // The MODE governs the bulk pair (user report: with pack sync AUTO the two
    // buttons should be disabled): AUTO means the PLAN owns this checklist, so
    // a manual bulk tick would fight the mode that just wrote it. The same rule
    // the rows above follow — AUTO rows render their pack button disabled with
    // this title.
    // NO BULK PAIR ON THE MEALS TAB (user request: remove "Mark all packed" /
    // "Mark all unpacked"). Packing a row is the gear checklist's own gesture,
    // made where the checklist is; the Meals tab states the plan, hands the rows
    // over, and ticks nothing. Shopping and Log keep their own pair below — that
    // one is about the list the tab is measuring, not about the pack.
    var bulk = null;
    // A tab whose own subject cannot be read at all (no library, no store) keeps
    // the pack's pair rather than offering a write it cannot count — the same
    // honest fallback the state line above makes.
    if (tab === 'shop' && shopCounts) {
      bulk = {
        fwdAttr: ' data-hnp-gf-bulk="buy"',
        backAttr: ' data-hnp-gf-bulk="unbuy"',
        fwdN: shopCounts.toBuy,
        backN: shopCounts.owned,
        fwdLabel: _t('panel.hydrationNutrition.footBuyAll', 'Mark all bought'),
        backLabel: _t('panel.hydrationNutrition.footPutBackAll', 'Put all back'),
        fwdTitle: _t('panel.hydrationNutrition.footBuyAllTitle', 'Mark all {n} items still to buy as bought')
          .replace('{n}', String(shopCounts.toBuy)),
        backTitle: _t('panel.hydrationNutrition.footPutBackAllTitle', 'Put all {n} owned items back on the list')
          .replace('{n}', String(shopCounts.owned)),
        empty: _t('panel.hydrationNutrition.footShopEmptyTitle', 'Nothing on the shopping list yet'),
      };
    } else if (tab === 'consume' && consumeCounts) {
      bulk = {
        fwdAttr: ' data-hnp-gf-bulk="consume"',
        backAttr: ' data-hnp-gf-bulk="unconsume"',
        fwdN: consumeCounts.remaining,
        backN: consumeCounts.logged,
        fwdLabel: _t('panel.hydrationNutrition.footConsumeAll', 'Mark all consumed'),
        backLabel: _t('panel.hydrationNutrition.footClearAll', 'Clear all'),
        fwdTitle: _t('panel.hydrationNutrition.footConsumeAllTitle', 'Mark all {n} items consumed today')
          .replace('{n}', String(consumeCounts.remaining)),
        backTitle: _t('panel.hydrationNutrition.footClearAllTitle', 'Un-log all {n} items logged today')
          .replace('{n}', String(consumeCounts.logged)),
        empty: _t('panel.hydrationNutrition.footDayEmptyTitle', 'Nothing to log today yet'),
      };
    }
    // The CTA follows the TAB (user request: "the green CTA confirm gear packed
    // could be adapted to that tab. in this case Confirm meals or something like
    // that"). It is the SAME action either way — it sets `packedComplete` and
    // unlocks Start Trip — so the Meals tab names both jobs it closes rather
    // than claiming to be a meals-only confirmation.
    // NO COUNTS IN THE CTA (user request: remove the duplication). The state
    // line above already states the pair on every tab, the two bulk buttons
    // carry the same numbers on their own faces, and `packed/total` in a third
    // place was the reason the strip read as the same fact four times. What the
    // gesture DOES travels in the tooltip instead of a sentence under it.
    // ── The CTA states the ACTIVE TAB's own confirmation ────────────────
    // MEALS AND THE PACK HAVE SEPARATE FLAGS (user request: "show the confirmed
    // state in the CTA per tab so Meals reads as confirmed independently of
    // gear"). One `confirmed` boolean served all three tabs, so the Meals tab
    // printed "Gear packed ✓" for a plan nobody had confirmed, and a plan that
    // was confirmed while the pack was not read as not confirmed at all.
    //
    // The plan's flag is the store's SERVINGS against the count recorded when
    // the CTA's own press confirmed it. Shopping's "I have it" ticks write the
    // `pantry` map (and a hand-added line the `extras` map) — neither is in this
    // sum, so stocking the list can never un-confirm the plan (user request).
    var planConfirmed = false;
    try {
      var planAt = cs ? Number(cs.mealsConfirmedCount) : NaN;
      if (isFinite(planAt)) {
        var planStore = _meals();
        var planSel = (planStore && typeof planStore.getSelection === 'function')
          ? (planStore.getSelection(_tripKey()) || {}) : {};
        var planServed = 0;
        for (var psid in planSel) {
          if (!Object.prototype.hasOwnProperty.call(planSel, psid)) continue;
          var psn = Number(planSel[psid]);
          if (psn > 0) planServed += psn;
        }
        planConfirmed = planAt === planServed;
      }
    } catch (_) { planConfirmed = false; }
    // MEALS ONLY on this tab (user request: "this should only confirm the Meals
    // & Hidratation. but not the gear. this button removes the review optional
    // warning"). The press used to run the pack's confirm too, which silently
    // marked the gear ready and stood the pre-departure gear review down — a
    // confirmation of work nobody had done. It now writes the plan's flag alone;
    // the pack keeps its own row and the Shopping/Log tabs keep their own press.
    //
    // The pair the user asked for on this tab is therefore two DIFFERENT
    // subjects, side by side: this CTA confirms the plan, and the 🎒 door beside
    // it (`Show Gear Pack`) opens the pack's own surface — the full edit modal,
    // because it routes through `globalShowPanel('gear-checklist')` without the
    // `noModal` flag that would demote it to the side companion.
    var tabConfirmed = tab === 'plan' ? planConfirmed : confirmed;
    var confirmTxt;
    if (tab === 'plan') {
      // The plan's confirm CLOSES this surface, so on a trip whose gear pack is
      // still unconfirmed it hands the reader to the checklist instead of
      // dropping them somewhere that still owes a review (user request: "it
      // should say Confirm hidratation & nnutrition and review gear pack … and
      // close the hidratation and nutrition full panel and open the gear pack
      // full panel"). Once the pack is confirmed the press simply confirms and
      // closes — there is nothing left to review.
      confirmTxt = planConfirmed
      // CONFIRMED is a STATE, and the press that follows it is the small
      // acknowledgement of a record that is already made (user request: "rename
      // this to just Ok"). The action already happened on the previous press,
      // so a second verb would promise a change that is not on offer.
        ? _t('panel.hydrationNutrition.confirmUpdate', 'Ok')
        : (!confirmed
            ? _t('panel.hydrationNutrition.mealsConfirmReview', 'Confirm & Review Gear Pack')
            : _t('panel.hydrationNutrition.mealsConfirm', 'Confirm hydration & nutrition'));
    } else {
      // ONE CTA, three tabs (user report: "the context footer works, but we
      // didn't update the [Confirm gear packed] button … it should be the same
      // as Confirm hydration & nutrition & review gear pack … same issue in the
      // logs tab"). The footer is the panel's single close-out, so its words do
      // not change with the tab that happens to be open: an unconfirmed pack
      // states the SAME two jobs here as it does on Meals.
      confirmTxt = confirmed
        ? _t('panel.hydrationNutrition.confirmUpdate', 'Ok')
        : _t('panel.hydrationNutrition.mealsConfirmReview', 'Confirm & Review Gear Pack');
    }
    // Each tab's title describes ITS press: the Meals tab records the plan (it
    // no longer touches the pack), the other two still mark the gear list.
    var confirmTitle = tab === 'plan'
      ? _t('panel.hydrationNutrition.mealsConfirmTitle', 'Records your meal and water plan as ready.')
      : _t('panel.hydrationNutrition.gearFootSub', 'Marks your gear list ready and unlocks Start Trip.');
    // ── The strip is CONTEXT-AWARE: its state line measures the ACTIVE TAB ──
    // (user request: "shall the footer also be context aware? I think it
    // should"). One shape on all three tabs — icon, a sentence with the counts,
    // and a bar that mirrors the sentence — so the strip reads as the SAME strip
    // telling you where the trip is, not as a pack widget with an unrelated line
    // bolted on. What the pack still owns on every tab is the action row: the
    // tick pair carries `packed`/`remaining` on its own faces, which is why the
    // state sentence is the only place those numbers are WRITTEN.
    var stateIco = '\uD83C\uDF92';
    var stateMain = statusTxt;
    var statePct = pct;
    if (tab === 'shop' && shopCounts) {
      // The SAME read the action row's badges wear — taken once, above — so the
      // sentence and the badges cannot state different counts.
      statePct = shopCounts.total > 0 ? Math.round((shopCounts.owned / shopCounts.total) * 100) : 0;
      stateIco = '🛒';
      stateMain = _t('panel.hydrationNutrition.gearFootBasket', '{owned} of {total} in the basket ({pct}%)')
        .replace('{owned}', String(shopCounts.owned))
        .replace('{total}', String(shopCounts.total))
        .replace('{pct}', String(statePct));
      // The "{toBuy} to buy · {owned} already owned" line is GONE (user
      // request: remove the duplication). It restated the sentence above in
      // the opposite direction — 0 of 6 in the basket IS 6 to buy — and the
      // second line is what made the strip read as four unrelated facts.
    } else if (tab === 'consume' && consumeCounts) {
      statePct = consumeCounts.total > 0 ? Math.round((consumeCounts.logged / consumeCounts.total) * 100) : 0;
      stateIco = '✅';
      stateMain = _t('panel.hydrationNutrition.footConsumeSummary', '{logged} of {total} logged today')
        .replace('{logged}', String(consumeCounts.logged))
        .replace('{total}', String(consumeCounts.total));
      // "{n} still to log" said the same thing as the sentence above (user
      // request: remove the duplication) — the bar and the count already
      // state the remainder.
    }
    // TWO lines, each with ONE job (user request: "add separation between line
    // if you need 2 and use the 2 lines correctly"). Line 1 answers "where is
    // this trip": the sync switch that changes what is counted (Meals tab
    // only), the sentence, and the bar that measures it. Line 2 answers "what
    // do I do about it": the two bulk ticks, the door into the checklist, and
    // the one green close-out. The divider is structural (the actions line
    // carries the rule), so the strip reads as one statement with a control row
    // under it instead of five equally-weighted statements stacked.
    //
    // The "Add to gear list" write is GONE (user request: "remove the Add to
    // gear list button as we already have the mark all packed"): two pack-wide
    // writes on one row read as the same action twice. The rows reach the
    // checklist through the sync switch (AUTO) and through each meal's own 🎒,
    // and the two buttons that remain are the tick pair they were confused
    // with.
    return '<footer class="hnp-gear-foot" aria-label="' + _esc(_t('panel.hydrationNutrition.gearFootLabel', 'Gear pack')) + '">'
      // TWO rows, two JOBS (user request: "improve the ui ux and separation of
      // this"). One row used to carry the meters, the bulk pair, the door and
      // the close-out, so they competed for the same width and a wrapped line
      // put a button between two bars. The MEASURE row now owns "how much of the
      // day do we have" alone; the ACTS row owns the controls, under a hairline,
      // with the green close-out holding the far end.
      + '<div class="hnp-gf-line hnp-gf-line--measure">'
        // The day's coverage lives HERE now (user request: "move the
        // hnp-coverage-block … into the hnp-gear-foot instead of hnp-gf-status and
        // hnp-gf-track"): the same calorie bar and water bar the card used to
        // carry, so the strip answers "how much of the day do we have?" with the
        // numbers rather than a pack sentence about rows. The pack sentence is
        // the fallback for a surface with no plan to measure (`_footCoverage` is
        // empty when the planner could not build one).
        + '<div class="hnp-gf-cov">'
          + (_footCoverage || '<span class="hnp-gf-status"><span class="hnp-gf-ico" aria-hidden="true">' + stateIco + '</span>' + _esc(stateMain) + '</span>')
        + '</div>'
        // ONE ROW, two columns (user request: "place the confirm button to the
        // right of the progress bars section (add a vertical separator) … we
        // should do the same with the show gear cta … in that way we can save
        // some height"): the measurement keeps the free width, the controls
        // ride its right behind a vertical rule — the same hairline the action
        // row used to carry, turned 90°, so the two jobs still read as two
        // without paying a second band of height for the separation.
        + '<div class="hnp-gf-acts">'
        // A ✓ for "all packed" and a ☐ for "all unpacked": the two glyphs the
        // rows themselves wear, so the bulk gesture is the drawn version of
        // ticking one box. WHICH two gestures those are is answered per tab in
        // `bulk` above: all packed on Meals, all bought on Shopping, all logged
        // on Log. Their badges are the only counts on this row — the
        // confirm deliberately carries none.
        + (bulk
          ? '<button type="button" class="hnp-gf-btn hnp-gf-btn--write"' + bulk.fwdAttr
            + (bulk.fwdN > 0 ? ' title="' + _esc(bulk.fwdTitle) + '"' : ' disabled aria-disabled="true" title="' + _esc(bulk.empty) + '"') + '>'
            + '<span class="hnp-gf-btn-ico" aria-hidden="true">' + _svgIcon('svgCheck', '\u2713') + '</span><span class="hnp-gf-btn-lbl">' + _esc(bulk.fwdLabel) + '</span>'
            + '<span class="hnp-gf-badge" aria-hidden="true">' + bulk.fwdN + '</span></button>'
          + '<button type="button" class="hnp-gf-btn hnp-gf-btn--reverse"' + bulk.backAttr
            + (bulk.backN > 0 ? ' title="' + _esc(bulk.backTitle) + '"' : ' disabled aria-disabled="true" title="' + _esc(bulk.empty) + '"') + '>'
            + '<span class="hnp-gf-btn-ico" aria-hidden="true">\u2610</span><span class="hnp-gf-btn-lbl">' + _esc(bulk.backLabel) + '</span>'
            + '<span class="hnp-gf-badge" aria-hidden="true">' + bulk.backN + '</span></button>'
          : '')
        + '<button type="button" class="hnp-gf-confirm' + (tabConfirmed ? ' is-done' : '') + '" data-hnp-gear-confirm aria-pressed="'
          + (tabConfirmed ? 'true' : 'false') + '" title="' + _esc(confirmTitle) + '">' + _esc(confirmTxt) + '</button>'
        + '</div>'
      + '</div>'
      + '</footer>';
  }

  /**
   * Paint the sheet's footer strip for the CURRENT tab.
   *
   * The strip is a sibling of the scrollable body, so it outlives every body
   * repaint — which is exactly why the panel writes its markup INTO it rather
   * than handing a string over at mount. Called after the first paint, after
   * every `refresh()` and on every tab change, so the three surfaces (Meals,
   * Shopping, Consumption) can never show another tab's actions.
   */
  function _paintSheetFoot() {
    if (!_sheetFootEl) return;
    try { _sheetFootEl.innerHTML = _gearFootHtml(); } catch (_) { return; /* chrome is best-effort */ }
    // The close-out button the FALLBACK renders lives in the strip, not in the
    // slot, so mount's `wireOpenFullBtn(slotEl, 'hnp-open-full')` cannot reach
    // it (it searches the slot). Wired here, after every paint, because the
    // paint replaces the element and its listeners with it.
    try {
      if (_S && typeof _S.wireOpenFullBtn === 'function') _S.wireOpenFullBtn(_sheetFootEl, 'hnp-open-full');
    } catch (_) { /* best-effort */ }
  }

  function _footHtml(slot, chosen, hasTrip) {
    // The footer is for the ONE forward action. "Clear this trip's meals" lives
    // at the bottom of the "On this trip" card, next to the picks it empties,
    // and the hero's ⋯ carries only non-destructive whole-surface actions — a
    // destructive reset does not belong under a primary CTA where a mis-tap
    // lands on it, nor behind a glyph in a banner.
    var h = '';
    if (!slot || !hasTrip) return h;
    // ONE OWNER OF THE ID. When the shell handed this panel a footer strip, the
    // strip is what carries the close-out (`_gearFootHtml` → `_closeFootHtml`),
    // so the body must not paint a second `#hnp-open-full` — the panel's wire and
    // the strip's delegated click both resolve by id.
    if (_sheetFootEl) return h;
    // The pack's own footer is NOT here: it is the panel's LAST child
    // (`_renderHtml` appends it after this), because it is pinned to the
    // bottom of the sheet and a pinned element followed by more content would
    // be a bar floating over the very controls it is meant to close.
    return h + _closeFootHtml();
  }

  /**
   * The panel's own close-out, as the SAME markup in both homes: the end of the
   * body (a host with no sheet strip) and the strip's fallback (a trip with no
   * pack bridge, or a pack whose plugin is off). One builder, so the two can
   * never say different things — and only one of them is ever painted, see
   * `_footHtml`'s `_sheetFootEl` guard.
   */
  function _closeFootHtml() {
    return '<div class="hnp-foot"><button type="button" class="panel-open-full-btn" id="hnp-open-full">' +
      '<span aria-hidden="true">⛶</span> ' + _esc(_t('panel.hydration.openFull', 'Open full planner')) + '</button>' +
      '<div class="hnp-footnote">' + _esc(_t('panel.hydrationNutrition.estimateNote', 'Estimate for planning, not a medical prescription. Drink to thirst, adjust for conditions, and carry an emergency reserve.')) + '</div></div>';
  }

  // ═══ Pack writes (canonical seams only) ══════════════════════════════════

  /**
   * The pack's published write seam.
   *
   * This panel is a CLASSIC include and cannot import GearPackCore, so
   * `window.gearPackChecklistProgress` — published by GearPackWidget — is the
   * only way in. It used to reach for `window.GearPackCore`, which NOTHING
   * publishes (that module is ESM): every pack read answered `undefined`, the
   * button re-painted unchanged and the toast the user expected never came
   * (user report: "Add to pack is not working"). Read AT CALL TIME, like the
   * other bridges here, because the shell's module block publishes it after
   * this include runs.
   */
  function _packBridge() {
    try {
      var b = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
      return (b && typeof b.addMealRow === 'function') ? b : null;
    } catch (_) { return null; }
  }

  function _packHasMeal(label) {
    var b = _packBridge();
    if (!b || typeof b.hasRow !== 'function') return false;
    try { if (b.hasRow(label) === true) return true; } catch (_) { return false; }
    // …AND BY BASE, BECAUSE THE NAME CLOSES WITH ITS AMOUNT. A row's label is
    // its amount ("Water Carry 0.6L", "Electrolyte Tabs x5"), so the checklist's
    // spelling of one family can differ from the row on screen by nothing more
    // than the figure — and the presence test then answered "not handed over"
    // for a row the bag was carrying, which made the journey rail say "Not
    // packed" over a fully ticked section (user report 2026-12-11: "I packed
    // this but here it says that is not packed").
    return _packHoldsBase(label);
  }

  /** The pack's spelling of this row's BASE — the row it carries for the item,
   *  whatever amount its name closes with. Null when the pack carries none. */
  function _packCarriedNameFor(label) {
    var b = _packBridge();
    if (!b || typeof b.carriedRowFor !== 'function') return '';
    var base = String(_rowBaseLabel({ name: String(label || '') }) || '').trim();
    if (!base || base === String(label || '')) return '';
    try {
      var carried = b.carriedRowFor(base, '');
      return (carried && carried.name) ? String(carried.name) : '';
    } catch (_) { return ''; }
  }

  function _packHoldsBase(label) {
    var b = _packBridge();
    if (!b || typeof b.hasRow !== 'function') return false;
    var carried = _packCarriedNameFor(label);
    if (!carried) return false;
    try { return b.hasRow(carried) === true; } catch (_) { return false; }
  }

  /** Is this row TICKED in the pack? Asked by name first, then by the spelling
   *  the pack actually carries for the row's base (see `_packHasMeal`). */
  function _packRowPacked(seam, label) {
    if (!seam || typeof seam.isPacked !== 'function') return false;
    try { if (seam.isPacked(label) === true) return true; } catch (_) { return false; }
    var carried = _packCarriedNameFor(label);
    if (!carried) return false;
    try { return seam.isPacked(carried) === true; } catch (_) { return false; }
  }

  /**
   * Does the pack state the PLAN as this row's author?
   *
   * Presence and authorship are different questions. A row can sit on the
   * checklist without the plan's authorship record: an older bulk writer stored
   * a bare placeholder (no `src: 'plan'`) and the sync then read the existing
   * entry as "already handed over", so the one write that stamps authorship
   * never ran again. The pack reads that orphan as the USER's — and drops an
   * unticked ghost from the list — while its checklist key keeps it in the
   * packed map, which is exactly a ghost only the debug could see and the plan
   * section could not (user report 2026-11-24: "Dense fruit cake" and "Muesli,
   * cold-soak" listed as stray ghosts instead of in the planner's section).
   */
  function _packPlanAuthored(label) {
    var b = _packBridge();
    // A bridge that cannot answer authorship is not evidence of an orphan:
    // leave the row alone rather than rewriting a list on a guess. The pack
    // publishes `isPlanRow`, so the repair still reaches the real surface.
    if (!b || typeof b.isPlanRow !== 'function') return true;
    try { return b.isPlanRow(label) === true; } catch (_) { return true; }
  }

  /**
   * The pack's pair for THIS panel's subject.
   *
   * `packableCount()` counts the pack's whole universe, so the pair is trimmed
   * to what THIS planner owns (`_packSubjectNames`): a strip that counted rows
   * the card does not draw promised rows the reader could not find (user report:
   * three visible elements, badges 1 and 3 — "here it still shows 1 extra").
   */
  /**
   * The labels THIS PLANNER owns in the checklist: the meals it picked and the
   * hydration & essentials rows it derived — never the user's own gear.
   *
   * ONE reader for two jobs: the strip's counts and the removal reconcile below,
   * so "what this card is about" cannot be two different lists.
   */
  /** Is this row name the ANIMALS' water? It rides inside the Water Carry, so it
   *  is never a checklist row of its own (user request 2026-12-11: "pet water
   *  shouldn't be an independent row anymore") and must not count as a pending
   *  row either — counting it made the journey rail say "Not packed" over a
   *  section whose one checkbox was ticked (user report 2026-12-11: "this is
   *  packed but here it says it is not"). The pack owns the family table; this
   *  is its exported answer, with a name guard for when it has not loaded. */
  function _isPetWaterRowName(name) {
    var n = String(name || '').trim();
    if (!n) return false;
    try {
      var fn = (typeof window !== 'undefined' && window.gearPackHydrationKeyForName)
        ? window.gearPackHydrationKeyForName : null;
      if (typeof fn === 'function') return fn(n) === 'petWater';
    } catch (_) { /* fall through to the name guard */ }
    return /^pet water\b/i.test(n) || /^agua para la mascota\b/i.test(n);
  }

  function _packSubjectNames() {
    var names = [];
    try {
      var M = _meals();
      var sel = M ? (M.getSelection(_tripKey()) || {}) : {};
      Object.keys(sel || {}).forEach(function (id) {
        if (!(Number(sel[id]) > 0)) return;
        var meal = _mealById(id);
        var label = meal ? _mealName(meal) : '';
        if (label && names.indexOf(label) === -1) names.push(label);
      });
    } catch (_) { /* no library → no meal labels */ }
    try {
      var rows = _carriedRowNames() || [];
      for (var i = 0; i < rows.length; i++) {
        var n = String(rows[i] || '');
        if (!n || _isPetWaterRowName(n)) continue;
        if (names.indexOf(n) === -1) names.push(n);
      }
    } catch (_) { /* no derived rows → the meals alone */ }
    return names;
  }

  function _packSubjectCounts(seam) {
    // The strip states THIS PANEL'S subject — the meals it picked and the
    // hydration & essentials rows it derived — never the whole checklist (user
    // report: "it is counting the gear check elements, where we just need to
    // show the meals and hydration & essentials"). The pack's own
    // `packableCount` answers for every row in the bag, so it is the wrong
    // reader here; `isPacked` is the one seam this needs.
    var out = { total: 0, remaining: 0 };
    var names = _packSubjectNames();
    out.total = names.length;
    for (var p = 0; p < names.length; p++) {
      if (!_packRowPacked(seam, names[p])) out.remaining++;
    }
    return out;
  }

  // The labels this planner has handed to the checklist. Kept so a meal the user
  // REMOVES can be taken back out through the pack's own remove seam without
  // ever touching a row of theirs (we only know about the names we wrote).
  var _syncedPackNames = [];

  // THE PLAN'S FOOD IS FILED UNDER COOK & HYDRATION > FOOD.
  //
  // A meal states no category of its own, so `addMealRow` used to hand the pack
  // a row with nothing to file it by and the pack fell back to its unclassified
  // bucket — a confirmed pack drew "Cheese, crackers & olives" under
  // Essentials · Accessory · Detail beside the water/tabs rows that HAD stated
  // their filing (user report 2026-11: "it should be under cook and hydration's
  // from your meal plan's section"). The taxonomy declares Food under Cook &
  // Hydration (GearTaxonomy's own test), and a hand-added ration files there, so
  // the planner states the same pair instead of leaving the pack to guess.
  var _PLAN_MEAL_CATEGORY = 'Cook & Hydration';
  var _PLAN_MEAL_SUB = 'Food';

  /**
   * Take back the rows this planner wrote for picks that are gone (user report:
   * "if user removes a meal it is still showing in the gear pack. we need to
   * auto sync when we add meals or remove them").
   *
   * It reconciles against `_packSubjectNames()`, so steppers that drop a meal to
   * zero, Reset and a re-fill all land here; a name that is still in the subject
   * (even at a new amount) is left alone, and a name this session never wrote is
   * not this panel's to remove.
   */
  /** Take back any Pet Water row an earlier build left on the checklist.
   *
   *  The plan's row for the animals' water is a LINE under the Water Carry now;
   *  the checklist row it used to be is the one that could never be ticked by
   *  itself. Removed through the bridge's own `removeMealRow` (the pack's single
   *  mutation) so its ghost, worn and used entries go with it.
   */
  function _sweepPetWaterChecklistRows(bridge) {
    if (!bridge || typeof bridge.hasRow !== 'function'
        || typeof bridge.removeMealRow !== 'function') return 0;
    var rows = [];
    try { rows = _adjustedDerivedRows() || []; } catch (_) { rows = []; }
    var removed = 0;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || row._hydKey !== 'petWater') continue;
      var name = String(row.name || '');
      if (!name) continue;
      try {
        if (bridge.hasRow(name) !== true) continue;
        bridge.removeMealRow(name);
        removed++;
      } catch (_) { /* one row must not abandon the rest */ }
    }
    return removed;
  }

  function _syncPackRemovals() {
    var bridge = _packBridge();
    if (!bridge || typeof bridge.removeMealRow !== 'function') return 0;
    var keep = _packSubjectNames();
    var stale = [];
    for (var i = 0; i < _syncedPackNames.length; i++) {
      var name = _syncedPackNames[i];
      if (!name || keep.indexOf(name) !== -1 || stale.indexOf(name) !== -1) continue;
      stale.push(name);
    }
    _syncedPackNames = keep.slice();
    if (!stale.length) return 0;
    var removed = 0;
    for (var j = 0; j < stale.length; j++) {
      try { bridge.removeMealRow(stale[j]); removed++; } catch (_) { /* not on the list */ }
    }
    return removed;
  }

  /**
   * Every meal picked for this trip belongs on the pack's checklist in AUTO
   * (user: "if AUTO we add them to the gear pack automatically as well").
   * Returns how many rows it added — a row already present is never rewritten,
   * because a servings change is `_syncPackWeight`'s job.
   *
   * `opts.packed` hands the rows over PACKED. The bulk "Mark all packed" press
   * passes it, because that gesture is the user saying the whole day goes in the
   * bag — a pick that is not on the list yet must not be left behind while the
   * press ticks the gear around it (user request: "same with this button").
   * The AUTO sync passes it too: AUTO means the PLAN owns this trip's checklist,
   * so the rows it states are packed as it states them (user report: "if pack
   * sync is auto. we should try to pack all the elements. but I still don't see
   * them packed"). MANUAL never reaches this function.
   */
  /**
   * The picks the bulk press would still put on the checklist.
   *
   * `_gearFootHtml` states the list that press writes, and that list is the
   * pack's own subject PLUS every picked meal that is not on it yet — or is on
   * it without the plan named as its author (see `_packPlanAuthored`). Counting
   * only the former made the strip's promise and its result disagree by exactly
   * those rows (user report: "mark all packed (3) … in the end it shows 4 packed
   * items"). A label the pack already attributes to the plan (any spelling the
   * pack normalizes) is not pending, and a pick that shares a label with another
   * is counted once.
   */
  function _packPendingMealLabels() {
    var bridge = _packBridge();
    if (!bridge || typeof bridge.hasRow !== 'function') return [];
    var M = _meals();
    if (!M) return [];
    var sel = {};
    try { sel = M.getSelection(_tripKey()) || {}; } catch (_) { return []; }
    var labels = [];
    Object.keys(sel).forEach(function (id) {
      if (!(Number(sel[id]) > 0)) return;
      var meal = _mealById(id);
      var label = meal ? _mealName(meal) : '';
      if (!label || labels.indexOf(label) !== -1) return;
      try {
        // A row the plan did not author is still pending a write: re-handing it
        // is what lets `addMealRow` repair the placeholder (see
        // `_packPlanAuthored`).
        if (bridge.hasRow(label) === true && _packPlanAuthored(label)) return;
      } catch (_) { return; }
      labels.push(label);
    });
    return labels;
  }

  /**
   * The CARRIED rows the plan asks for that the checklist does not have yet.
   *
   * `_bulkSubjectRows` is the exact list the "Carried with the pack" section
   * draws (the derived rows), so this can never count a row the card does not
   * show. User report:
   * "do we take into account the meals and the carried with the pack items? I'm
   * expecting in this case to be a total of 3" — one pick plus water and tabs
   * read "0 of 1", because the strip counted the checklist alone while its own
   * press handed three rows over.
   */
  function _packPendingRowLabels() {
    var bridge = _packBridge();
    if (!bridge || typeof bridge.hasRow !== 'function') return [];
    var rows = _bulkSubjectRows() || [];
    var labels = [];
    for (var i = 0; i < rows.length; i++) {
      // THE ANIMALS' WATER IS NOT A ROW TO HAND OVER (user report 2026-12-11:
      // "this is packed but here it says it is not"). Its litres ride in the
      // Water Carry, and the pack never receives it — so counting it as a
      // pending row made the journey rail say "Not packed" over a section whose
      // checkbox was ticked, forever.
      if (rows[i] && rows[i]._hydKey === 'petWater') continue;
      var name = String((rows[i] && rows[i].name) || '');
      if (!name || labels.indexOf(name) !== -1) continue;
      try {
        if (bridge.hasRow(name) === true) continue;
      } catch (_) { continue; }
      labels.push(name);
    }
    return labels;
  }

  /**
   * Hand every carried row the checklist lacks over to it — the rows' own
   * `addMealRow` write, one row at a time, so the bulk press and the row's 🎒
   * store the same facts (name, weight, category, sub). Unpacked, like the row
   * button: the press then runs the pack's bulk tick, which is what marks them
   * packed. Returns how many rows it added.
   */
  function _packAllPendingRows() {
    // ONE WAY (user instruction 2026-12-12: "it is never stored in the gear
    // checklist. it is 1 way ok?"). This pass used to walk its derived rows and
    // write each one into the checklist (`bridge.addMealRow`); the plan's own
    // section on the trip is the record, and the gear checklist READS it. So the
    // whole pass is the trip write, and it adds no checklist row.
    if (!_hasTrip()) return 0;
    try { _syncDerivedRowsToPack(); _planRowsHanded = true; } catch (_) { /* the trip is best-effort */ }
    return 0;
  }

  /**
   * The planner's ONE automatic sync: every meal picked for this trip and every
   * consumable row the plan derives is handed to the gear checklist, so the two
   * lists cannot disagree (user request: "we always sync automatically with the
   * gear pack (if available) … it is always in sync!").
   *
   * Presence only. The rows land UNPACKED, because packing is the checklist's
   * own gesture — the user's, made where the checklist is (user request: "the
   * only action the user can do is PACK them or unpack them … and pack and
   * unpack is done in the gear checklist") — and a row already on the list is
   * never re-ticked or rewritten here.
   *
   * There is no mode left to consult: the planner used to keep an AUTO/MANUAL
   * switch (`htfp_pack_mode`) that this surface read and wrote, and the two
   * lists drifted the moment the switch was MANUAL. The sync is unconditional
   * now, which is why this reads as a pass rather than as a branch.
   */
  function _syncPackNow() {
    try {
      // THE BRIDGE IS THE TEST, not `_packAvailable()`. That predicate answers
      // "does this panel DRAW the pack strip" — false on the dashboard and false
      // when the gear-manager flag is off — while the checklist can be right
      // beside the card in either case. Gating the sync on it meant the plan's
      // MEALS were never handed over there, while the water/electrolyte rows
      // still appeared (the pack derives those itself): a plan section that
      // showed the bottles and none of the food (user report 2026-11-22: "also
      // the meals are missing there"). `_packBridge()` fails closed on its own.
      // THE TRIP'S OWN RECORD IS WRITTEN EVEN WITH NO PACK HERE (user request
      // 2026-12-12: "when create a plan, make sure the hydratation and
      // nutrition plugin is writting the autofill data correctly to the trip. so
      // the gear checklist can read it"). `syncPlanMeals` needs a mounted gear
      // pack, and a plan created with none — the full planner, a fresh trip —
      // left the trip stating no plan at all, so the checklist had nothing to
      // read when it opened. The gate section is that record.
      try { _syncPlanMealsToPack(); } catch (_) { /* the trip is best-effort */ }
      if (!_packBridge()) return 0;
      var handed = 0;
      try { handed += _packAllPickedMeals(); } catch (_) { /* no bridge */ }
      try { handed += _packAllPendingRows(); } catch (_) { /* no bridge */ }
      // What this pass owns, so the removal reconcile knows which labels are
      // this planner's to take back. MERGED, not replaced: a pick the user just
      // dropped is still in the ledger, and a pass that runs on the same paint
      // must not erase the label before `_syncPackRemovals` reads it (that would
      // leave the dropped meal's row in the checklist forever). The reconcile
      // trims the ledger to what it kept once it has taken the stale names.
      try {
        var namesNow = _packSubjectNames();
        for (var nI = 0; nI < namesNow.length; nI++) {
          if (_syncedPackNames.indexOf(namesNow[nI]) === -1) _syncedPackNames.push(namesNow[nI]);
        }
      } catch (_) { /* names stay */ }
      return handed;
    } catch (_) { return 0; }
  }

  // Hand the plan's subject to the checklist whenever it is not there yet.
  // `mount` is also `refresh`, so this runs on every paint — which is what makes
  // a pick arriving AFTER the first paint reach the checklist. That is safe
  // because the pass is idempotent: every row is checked with `hasRow` before it
  // is written, so a paint with nothing pending writes nothing.
  //
  // There used to be a "once per trip" latch here, spent BEFORE the check. On a
  // fresh trip the first paint can happen with `_meals()` still null
  // (`_ensureBridges` is fire-and-forget), so the latch was spent on a pass that
  // could not see a single pick — and meals then never reached the checklist,
  // while the water/electrolyte rows did, because those are written by the
  // derived-row path (user report 2026-11: "meals are now not added when I
  // create a trip to the gear checklist … it does add the water and
  // electrolytes").
  function _syncPackOnce() {
    // Nothing can be handed over until the meal engine answers; returning here
    // (instead of remembering the trip) is what lets the repaint that follows
    // the load do the sync.
    if (!_meals()) return 0;
    // A paint with nothing left to do writes NOTHING: `mount` is also `refresh`,
    // and a strip that quietly rewrites an already-complete checklist on every
    // repaint is a side effect no reader asked for. Only a row still to hand
    // over, or a row the pack's sync left unticked, earns the pass.
    var needs = false;
    try {
      needs = (_packPendingMealLabels().length + _packPendingRowLabels().length) > 0;
    } catch (_) { needs = false; }
    if (!needs) {
      try {
        var seam = _gearSeam();
        var pc = (seam && typeof seam.packableCount === 'function') ? seam.packableCount() : null;
        needs = !!(pc && Number(pc.remaining) > 0);
      } catch (_) { needs = false; }
    }
    if (!needs) return 0;
    return _syncPackNow();
  }

  function _packAllPickedMeals() {
    // ONE WAY: a picked meal is a row of the trip's plan, never of the checklist
    // (user instruction 2026-12-12). `_syncPackNow` writes the trip's plan
    // section before it calls this pass, so the picks are already recorded.
    return 0;
  }

  /**
   * Take one meal back out of the Gear Pack — the other direction of the row's
   * 🎒 toggle. A row added by mistake should not need a trip to the pack's own
   * list to undo, and the write still goes through the owner's mutation
   * (`remove`), which also clears the row's worn/used/ghost entries.
   */
  function _removeFromPack(meal, opts) {
    var label = _mealName(meal);
    if (!label) return false;
    var silent = !!(opts && opts.silent);
    try {
      var bridge = _packBridge();
      if (!bridge || typeof bridge.removeMealRow !== 'function') {
        if (!silent && typeof window.globalShowToast === 'function') {
          window.globalShowToast('⚠️ ' + _t('panel.hydrationNutrition.packUnavailable', 'Gear pack is not available on this surface.'), 'error');
        }
        return false;
      }
      return !!bridge.removeMealRow(label);
    } catch (_) { return false; }
  }

  /**
   * Put one meal in the Gear Pack through the pack's own seam. The row weighs
   * the plan's servings × the meal's grams, so the planner and the pack agree
   * about the one number they share. The TICK is the caller's: AUTO (and a
   * servings change) only lists the row — a meal nobody has bought must not
   * count as packed — while the row's own 🎒 press says "this is in my bag"
   * and packs it (user request).
   */

  /**
   * Re-state the trip's plan after a meal's servings changed.
   *
   * The planner lists every meal it picks, so this weight write is the other
   * half of that promise: "Add to pack" used to record the row's weight once,
   * from servings × grams, and changing the servings afterwards left the pack
   * carrying the old number — the plan and the pack disagreed about the same
   * meal, which is the one thing a pack exists to get right. A row already on
   * the list is re-weighed; a row that is not is added, since the sync is
   * unconditional now (there is no MANUAL list for the planner to stay out of).
   */
  function _syncPackWeight(id) {
    // THE DASHBOARD IS A SIMULATOR (same rule as `_syncDerivedRowsToPack`, and
    // the same reason the dashboard hides every pack control): its picks live
    // under `MOCK_TRIP_KEY`, so a servings change here is a what-if. Writing the
    // row — with the simulated party's grams — into `td_gear_checklist` is one
    // more way a dashboard figure becomes a real trip's packing list.
    if (_dashboardSurface()) return;
    try {
      // NO PACK NEEDED (user instruction 2026-12-12: the checklist only READS
      // the trip). The write below is the trip's plan section, so a surface with
      // no gear pack still records the change.
      var meal = _mealById(id);
      if (!meal) return;
      var label = _mealName(meal);
      if (!label) return;
      var M = _meals();
      var servings = M ? Number(M.getSelection(_tripKey())[id] || 0) : 0;
      // Zero servings means it left the plan, not that it weighs nothing: the
      // pack row stays as the user last packed it.
      if (servings <= 0) return;
      // NO CHECKLIST ROW (user instruction 2026-12-12: one way). The servings
      // change is in the plan, so the trip's plan section is re-stated and the
      // gear checklist reads the new weight from it.
      void servings;
      void label;
      try { _writeTripGatePlan(); } catch (_) { /* the trip is best-effort */ }
    } catch (_) { /* no pack bridge → nothing to coordinate */ }
  }

  // ═══ Meal import ═══════════════════════════════════════════════════════════

  /**
   * CSV rows → meal payloads. Header names are matched case-insensitively and a
   * missing column simply means "not provided": the store's validator decides
   * whether what remains is a meal, so a hand-edited sheet is allowed to be
   * incomplete but never allowed to be invalid.
   */
  function _mealsFromCsv(text) {
    var rows = _parseCsv(text);
    if (rows.length < 2) return [];
    var header = rows[0].map(function (h) { return String(h).trim().toLowerCase().replace(/\s+/g, '_'); });
    function col() {
      for (var a = 0; a < arguments.length; a++) {
        var at = header.indexOf(arguments[a]);
        if (at !== -1) return at;
      }
      return -1;
    }
    var iName = col('name', 'nombre', 'meal', 'comida');
    var iNameEs = col('name_es', 'nombre_es');
    // The description and the traits ride along because the EXPORT writes them:
    // an exported meal that came back without its description, its tags or its
    // storage temperatures would be a lossy round trip nobody asked for.
    var iDesc = col('desc', 'description', 'descripcion', 'descripción');
    var iDescEs = col('desc_es', 'descripcion_es', 'descripción_es');
    var iTemps = col('temps', 'temperatures', 'temperaturas');
    var iTags = col('tags', 'etiquetas');
    var iSlot = col('slot', 'when', 'momento');
    var iKind = col('kind', 'type', 'tipo');
    var iKcal = col('kcal', 'calories', 'calorias');
    var iGrams = col('grams', 'weight', 'gramos');
    var iPortions = col('portions', 'servings', 'raciones');
    var iIcon = col('icon', 'icono');
    var iIng = col('ingredients', 'ingredientes');
    var iSteps = col('steps', 'method', 'pasos');
    // Notes are the LAST column the export appends; a hand-written sheet that
    // leaves them out still imports (the column simply is not there).
    var iNotes = col('notes', 'notas', 'note', 'nota');
    if (iName === -1) return [];
    var out = [];
    for (var i = 1; i < rows.length && out.length < 200; i++) {
      var r = rows[i];
      var name = String(r[iName] || '').trim();
      if (!name) continue;
      var slot = String(iSlot === -1 ? '' : r[iSlot] || '').trim().toLowerCase();
      if (['breakfast', 'trail', 'dinner'].indexOf(slot) === -1) slot = 'breakfast';
      var payload = {
        slot: slot,
        kind: String(iKind === -1 ? '' : r[iKind] || '').trim().toLowerCase() === 'hot' ? 'hot' : 'cold',
        kcal: iKcal === -1 ? NaN : Number(r[iKcal]),
        grams: iGrams === -1 ? NaN : Number(r[iGrams]),
        portions: iPortions === -1 ? 1 : Number(r[iPortions]),
        icon: iIcon === -1 ? '' : String(r[iIcon] || '').trim(),
        temps: iTemps === -1 ? [] : _csvLines(r[iTemps]),
        tags: iTags === -1 ? [] : _csvLines(r[iTags]),
        en: {
          name: name,
          desc: iDesc === -1 ? '' : String(r[iDesc] || '').trim(),
          ingredients: iIng === -1 ? [] : _csvLines(r[iIng]),
          steps: iSteps === -1 ? [] : _csvLines(r[iSteps]),
        },
      };
      var notesText = iNotes === -1 ? '' : String(r[iNotes] || '').trim();
      if (notesText) payload.notes = notesText;
      var nameEs = iNameEs === -1 ? '' : String(r[iNameEs] || '').trim();
      var descEs = iDescEs === -1 ? '' : String(r[iDescEs] || '').trim();
      if (nameEs || descEs) payload.es = { name: nameEs, desc: descEs };
      out.push(payload);
    }
    return out;
  }

  /**
   * The first cell of one CSV line, quotes honoured.
   *
   * A plain `split(',')` cuts "milk, 2 l" in half and a quoted cell keeps its
   * quotes, so a re-imported export would grow a line of stray characters each
   * round trip. The shopping list only needs the FIRST column (the item), which
   * is why this is not a full CSV parser.
   */
  function _firstCsvCell(line) {
    var s = String(line == null ? '' : line);
    if (s.charAt(0) !== '"') {
      var plain = s.indexOf(',');
      return plain === -1 ? s : s.slice(0, plain);
    }
    var out = '';
    for (var i = 1; i < s.length; i++) {
      var ch = s.charAt(i);
      if (ch === '"') {
        if (s.charAt(i + 1) === '"') { out += '"'; i++; continue; }
        break;
      }
      out += ch;
    }
    return out;
  }

  /**
   * Import a shopping list: plain lines, or the first column of a CSV.
   *
   * Every line lands in the store's `extras` map (`addExtra`), i.e. it becomes
   * an ordinary item on THIS trip's list — same row, same tick, same shelf —
   * and a line that names an ingredient a meal already asked for joins that
   * row instead of printing twice. The list's own copy/export write "☐ milk —
   * breakfast", so that shape is read back the same way it was written.
   */
  function _importShopList(input, refresh) {
    var file = input && input.files && input.files[0];
    if (!file) return;
    var toast = function (msg, kind) {
      if (typeof window.globalShowToast === 'function') window.globalShowToast(msg, kind || 'info');
    };
    input.value = '';
    if (file.size > 512 * 1024) {
      toast(_t('panel.hydrationNutrition.importTooBig', 'That file is too large (max 512 KB).'), 'warning');
      return;
    }
    if (typeof FileReader !== 'function') {
      toast(_t('panel.hydrationNutrition.importUnavailable', 'Import is unavailable on this screen.'), 'warning');
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || '').replace(/^\uFEFF/, '');
      var lines = text.split(/\r?\n/);
      var M = _meals();
      var tripKey = _tripKey();
      var added = 0;
      var seen = {};
      for (var i = 0; i < lines.length && i < 200; i++) {
        var cell = _firstCsvCell(lines[i]).replace(/^(☐|☑|[-*•])\s*/, '').trim();
        if (!cell) continue;
        // The export's own header, and the two columns this cannot represent.
        if (/^(item|name|ingredient)$/i.test(cell)) continue;
        // "milk — breakfast": the meal names the group, the item names the row.
        var parts = cell.split(/\s+[—–-]\s+/);
        var label = String(parts[0] || '').trim();
        if (!label || seen[label.toLowerCase()]) continue;
        seen[label.toLowerCase()] = true;
        var meal = parts.length > 1 ? String(parts.slice(1).join(' - ')).trim() : '';
        var key = '';
        try {
          key = (M && typeof M.addExtra === 'function') ? M.addExtra(tripKey, label, meal) : '';
        } catch (_) { key = ''; }
        if (key) added++;
      }
      if (typeof refresh === 'function') refresh();
      toast(added
        ? '✓ ' + _t('panel.hydrationNutrition.shopImportDone', 'Added {n} items to the list').replace('{n}', String(added))
        : _t('panel.hydrationNutrition.shopImportNone', 'No items could be read from that file.'),
        added ? 'success' : 'warning');
    };
    reader.readAsText(file);
  }

  /** Import meals from a file: the CSV the export button writes, or the JSON
   *  (`{ version, meals: [...] }` / an array) earlier versions exported — an
   *  existing backup keeps working. Every entry still goes through the store's
   *  own validator, so a malformed file adds nothing rather than poisoning the
   *  library. */
  function _importMeals(input, refresh) {
    var file = input && input.files && input.files[0];
    if (!file) return;
    var toast = function (msg, kind) {
      if (typeof window.globalShowToast === 'function') window.globalShowToast(msg, kind || 'info');
    };
    if (file.size > 512 * 1024) {
      toast(_t('panel.hydrationNutrition.importTooBig', 'That file is too large (max 512 KB).'), 'warning');
      input.value = '';
      return;
    }
    if (typeof FileReader !== 'function') {
      toast(_t('panel.hydrationNutrition.importUnavailable', 'Import is unavailable on this screen.'), 'warning');
      input.value = '';
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      // A spreadsheet export often starts with a BOM; left in place it makes a
      // JSON file look like CSV and hides the "name" header from the parser.
      var text = String(reader.result || '').replace(/^\uFEFF/, '');
      var isCsv = /\.csv$/i.test(String(file.name || '')) || !/^\s*[\[{]/.test(text);
      var list = null;
      if (isCsv) {
        list = _mealsFromCsv(text);
      } else {
        var parsed = null;
        try { parsed = JSON.parse(text); } catch (_) { parsed = null; }
        list = parsed && Array.isArray(parsed.meals) ? parsed.meals : (Array.isArray(parsed) ? parsed : null);
      }
      if (!list) {
        toast(_t('panel.hydrationNutrition.importBadFile', 'That file is not a meal export.'), 'warning');
        return;
      }
      var M = _meals();
      var added = 0;
      for (var i = 0; i < list.length && i < 200; i++) {
        try { if (M && typeof M.addMeal === 'function' && M.addMeal(list[i])) added++; } catch (_) { /* skip bad row */ }
      }
      if (typeof refresh === 'function') refresh();
      toast(added
        ? '✓ ' + _t('panel.hydrationNutrition.importDone', 'Imported {n} meals').replace('{n}', String(added))
        : _t('panel.hydrationNutrition.importNone', 'No meals could be imported from that file.'),
        added ? 'success' : 'warning');
    };
    reader.readAsText(file);
    input.value = '';
  }

  // ═══ Meal editor dialog (add / edit) ═════════════════════════════════════

  function _splitLines(text) {
    return String(text || '').split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
  }

  /**
   * The Add/Edit dialog. Deliberately the SHARED modal (AGENTS.md §5.3): the
   * panel does not ship a second dialog implementation, the shell owns focus
   * trap/escape/backdrop, and every value the user typed is escaped into the
   * form and validated again on submit. Writes go through the store's own
   * addMeal/updateMeal — the panel never touches `td_meal_library`.
   */
  function _openMealDialog(meal, refresh) {
    var isEdit = !!(meal && meal.id);
    var M = _meals();
    if (!M || typeof M.addMeal !== 'function') {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.hydrationNutrition.editorUnavailable', 'The meal library is still loading — try again in a moment.'), 'warning');
      }
      return;
    }
    if (typeof window.globalShowSharedModal !== 'function') {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast(_t('panel.hydrationNutrition.editorUnavailable', 'The meal library is still loading — try again in a moment.'), 'warning');
      }
      return;
    }
    var en = (meal && meal.en) || {};
    var nameVal = en.name || (meal && meal.name) || '';
    var kind = (meal && meal.kind) === 'hot' ? 'hot'
      : ((meal && meal.kind) === 'nocook' ? 'nocook' : 'cold');
    var slotVal = (meal && meal.slot) || 'breakfast';
    /**
     * Slot and kind as PILL PICKERS, built from real radio inputs.
     *
     * Three slots and two kinds are a choice, not a form field: a `<select>`
     * hides the alternatives behind a tap that opens a platform menu. Native
     * radios inside a named group keep the arrow-key behaviour, the form
     * submission and the screen-reader group announcement, which a row of
     * buttons with `aria-pressed` would all have to re-implement.
     */
    // Each pill carries its glyph: the three slots and two kinds are read at a
    // glance, and the icon column below is about the meal, not about WHEN.
    var SLOT_ICO = { breakfast: '🥣', trail: '🥾', dinner: '🍲' };
    // Three kinds, because "needs no stove" and "needs no cooking at all" are
    // different facts (user request: "there are some meals that don't need to be
    // cooked at all neither cold nor hot. i.e. trail mix + jerky").
    var KIND_ICO = { cold: '❄️', hot: '🔥', nocook: '🥜' };
    var slotPicks = ['breakfast', 'trail', 'dinner'].map(function (s) {
      return '<input type="radio" id="hnp-m-slot-' + s + '" name="hnp-m-slot" value="' + s + '"' +
        (slotVal === s ? ' checked' : '') + ' />' +
        '<label for="hnp-m-slot-' + s + '"><span class="hnp-pick-ico" aria-hidden="true">' +
          SLOT_ICO[s] + '</span>' + _esc(_slotName(s)) + '</label>';
    }).join('');
    var kindPicks = ['cold', 'hot', 'nocook'].map(function (k) {
      return '<input type="radio" id="hnp-m-kind-' + k + '" name="hnp-m-kind" value="' + k + '"' +
        (kind === k ? ' checked' : '') + ' />' +
        '<label for="hnp-m-kind-' + k + '"><span class="hnp-pick-ico" aria-hidden="true">' +
          KIND_ICO[k] + '</span>' +
          _esc(k === 'hot' ? _t('panel.hydrationNutrition.kindHot', 'Hot meal')
            : (k === 'nocook' ? _t('panel.hydrationNutrition.kindNocook', 'No-cook meal')
              : _t('panel.hydrationNutrition.kindCold', 'Cold-soak meal'))) +
        '</label>';
    }).join('');
    // A new meal starts on the glyph its row will show, so the grid has a
    // selected tile from the first paint instead of reading as "nothing chosen".
    var iconVal = (meal && meal.icon) || '🍽️';
    // The QUICK row: the glyphs that cover most meals at a glance, so the
    // common choice is one press and the dialog stays short.
    var ICON_PICKS = ['🍽️', '🥣', '🍫', '🌯', '🍜', '🥤'];
    // The WALL: everything else, behind one button (user request: "we need more
    // emoji here. what about a button that displayed a popover with many
    // icons? so the dialog is cleaner"). Grazing order — a meal, a snack, a
    // drink, the ingredients — so a reader scans a run rather than all 40.
    var iconTile = function (glyph, cls) {
      return '<button type="button" class="' + cls + '" data-hnp-icon-pick="' + _esc(glyph) + '"' +
        ' aria-pressed="' + (glyph === iconVal ? 'true' : 'false') + '"' +
        ' aria-label="' + _esc(_t('panel.hydrationNutrition.useIconAria', 'Use {icon} as the meal icon').replace('{icon}', glyph)) + '">' +
        _esc(glyph) + '</button>';
    };
    var ICON_WALL = [
      '🥗', '🍲', '🍛', '🍝', '🌮', '🫓', '🥘', '🍕', '🍔', '🌭',
      '🥪', '🥙', '🍳', '🥚', '🧆', '🍗', '🥩', '🐟', '🦐', '🧀',
      '🥑', '🍅', '🥕', '🥔', '🌽', '🫘', '🥦', '🍄', '🫑', '🧄',
      '🍎', '🍌', '🍊', '🍇', '🫐', '🥝', '🥭', '🍑', '🍐', '🍋',
      '🥜', '🌰', '🍯', '🍚', '🥖', '🍞', '🥯', '🧇', '🍪', '🍩',
      '☕', '🍵', '🧃', '🥛', '💧', '🧋', '🥃', '🍺'
    ];
    var kcalVal = meal && meal.kcal ? String(meal.kcal) : '';
    var gramsVal = meal && meal.grams ? String(meal.grams) : '';
    var waterMl = _mealWaterMl(meal);
    var waterVal = waterMl == null ? '' : String(waterMl);
    var portionsVal = String((meal && meal.portions) || 1);
    // The default copy opens with a literal "+"; computing it here keeps that
    // "+" out of the attribute expression (the attr-escaping gate splits a
    // concatenation on "+", quoted copy included) and it is escaped once, at
    // the attribute boundary.
    var bestForPlaceholderRaw = _t('panel.hydrationNutrition.fieldActivitiesPlaceholder', '+ Type an activity and press Enter');
    var bodyHtml = '<form class="hnp-form" id="hnp-meal-form" novalidate>' +
      // NO PREVIEW HEAD (user request 2026-11-20: remove `hnp-m-preview-head`).
      // It restated the icon, the name and the two numbers a few pixels above
      // the fields that hold them, so the dialog opened with its own summary
      // and the real work started below the fold.
      '<label class="hnp-field"><span>' + _esc(_t('panel.hydrationNutrition.fieldName', 'Meal name')) + '</span>' +
        '<input id="hnp-m-name" name="name" type="text" maxlength="80" autocomplete="off"' +
          ' placeholder="' + _esc(_t('panel.hydrationNutrition.fieldNameHint', 'e.g. Overnight oats & nut butter')) + '"' +
          ' value="' + _esc(nameVal) + '" /></label>' +
      '<div class="hnp-field-row">' +
        '<div class="hnp-field"><span id="hnp-m-slot-label">' + _esc(_t('panel.hydrationNutrition.fieldSlot', 'When')) + '</span>' +
          '<div class="hnp-pick" role="radiogroup" aria-labelledby="hnp-m-slot-label">' + slotPicks + '</div></div>' +
        '<div class="hnp-field"><span id="hnp-m-kind-label">' + _esc(_t('panel.hydrationNutrition.fieldKind', 'Type')) + '</span>' +
          '<div class="hnp-pick" role="radiogroup" aria-labelledby="hnp-m-kind-label">' + kindPicks + '</div></div>' +
      '</div>' +
      '<div class="hnp-field-row">' +
        '<label class="hnp-field"><span>' + _esc(_t('panel.hydrationNutrition.fieldKcal', 'Calories')) + '</span>' +
          '<span class="hnp-input-wrap">' +
            '<input id="hnp-m-kcal" type="number" min="1" max="10000" inputmode="numeric" value="' + _esc(kcalVal) + '" />' +
            '<span class="hnp-input-unit" aria-hidden="true">kcal</span></span></label>' +
        '<label class="hnp-field"><span>' + _esc(_t('panel.hydrationNutrition.fieldGrams', 'Weight')) + '</span>' +
          '<span class="hnp-input-wrap">' +
            '<input id="hnp-m-grams" type="number" min="1" max="5000" inputmode="numeric" value="' + _esc(gramsVal) + '" />' +
            '<span class="hnp-input-unit" aria-hidden="true">g</span></span></label>' +
      '</div>' +
      // WATER IS A PLAN FIGURE, not a recipe detail: it is what the bottles
      // carry. The value starts at the kind's default (hot 300, cold-soak 200,
      // no-cook 0 ml), so leaving it alone is a real answer.
      '<div class="hnp-field">' +
        '<label for="hnp-m-water">' + _esc(_t('panel.hydrationNutrition.fieldWater', 'Water for one serving')) + '</label>' +
        '<span class="hnp-input-wrap">' +
          '<input id="hnp-m-water" type="number" min="0" max="2000" inputmode="numeric" value="' + _esc(waterVal) + '" aria-describedby="hnp-m-water-hint" />' +
          '<span class="hnp-input-unit" aria-hidden="true">ml</span></span>' +
        '<div class="hnp-hint" id="hnp-m-water-hint">' + _esc(_t('panel.hydrationNutrition.fieldWaterHint', 'To cook or rehydrate ONE serving. Empty uses the type\u2019s default: 300 ml hot, 200 ml cold-soak, 0 for no-cook.')) + '</div>' +
      '</div>' +
      // OPTIONAL DEPTH IN ONE DISCLOSURE (user request 2026-11-20: "hide the
      // tags, icons, serving, and the recipe, all of those in a collapsible /
      // expandable component"). Servings, the suitability tags, the icon wall
      // and the recipe are all "this meal, in detail", so they share ONE
      // section instead of four blocks pushing the numbers down the dialog. It
      // opens by default when EDITING — an existing meal is why the dialog was
      // opened, and its details are what the reader came for.
      '<details class="hnp-recipe"' + (isEdit ? ' open' : '') + '>' +
        '<summary class="hnp-form-sec">' +
          '<span class="hnp-recipe-caret" aria-hidden="true">' + _hnpUiIcon('caretRight','▸') + '</span>' +
          '<span>' + _esc(_t('panel.hydrationNutrition.sectionMore', 'More details')) + '</span>' +
        '</summary>' +
        '<div class="hnp-recipe-body">' +
      // The weight above is ONE serving. A recipe that makes four portions must
      // say so here, or the pack carries four times what the number claims.
      '<div class="hnp-field"><label for="hnp-m-portions">' + _esc(_t('panel.hydrationNutrition.fieldPortions', 'Servings this recipe makes')) + '</label>' +
        '<input id="hnp-m-portions" type="number" min="1" max="50" inputmode="numeric" value="' + _esc(portionsVal) + '" aria-describedby="hnp-m-portions-hint" />' +
        '<div class="hnp-hint" id="hnp-m-portions-hint">' + _esc(_t('panel.hydrationNutrition.fieldPortionsHint', 'The weight above is for ONE of them.')) + '</div>' +
      '</div>' +
      // WHAT THIS MEAL SUITS — the same bubbles the gear editor uses: a chip per
      // entry, an inline input and one-tap suggestions. The list is `bestFor`:
      // the four ACTIVITIES (the vocabulary `MealPlanner.suitabilityFor` filters
      // autofill on, so a meal written for a run stops being offered on a ride)
      // plus any other tag the reader types (user request: "it should allow me
      // to have more tags, not just the activity tags"). The activity words are
      // the only closed vocabulary: `mealBestFor` ignores every other entry, so
      // a free tag is a label and can never exclude the meal from a trip.
      '<div class="hnp-field">' +
        '<span id="hnp-m-bestfor-label">' + _esc(_t('panel.hydrationNutrition.fieldActivities', 'Activities it suits')) + '</span>' +
        '<div class="hnp-bestfor" role="group" aria-labelledby="hnp-m-bestfor-label">' +
          '<div class="hnp-bestfor-chips" id="hnp-m-bestfor-display"></div>' +
          '<input type="text" class="hnp-bestfor-input" id="hnp-m-bestfor-input" autocomplete="off"' +
            ' maxlength="24" aria-describedby="hnp-m-bestfor-hint"' +
            ' placeholder="' + _esc(bestForPlaceholderRaw) + '" />' +
          '<div class="hnp-bestfor-suggest" id="hnp-m-bestfor-suggest">' +
            ['run', 'bike', 'hike', 'walk'].map(function (k) {
              return '<button type="button" class="hnp-bestfor-suggest-btn" data-hnp-bestfor-suggest="' + k + '"' +
                ' aria-pressed="false" aria-label="' +
                _esc(_t('panel.hydrationNutrition.addActivityAria', 'Add {activity}').replace('{activity}', _activityLabel(k))) + '">' +
                '+' + _esc(_activityLabel(k).toLowerCase()) + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +
        '<div class="hnp-hint" id="hnp-m-bestfor-hint">' +
          _esc(_t('panel.hydrationNutrition.fieldActivitiesHint', 'Leave it empty when the meal suits any trip.')) + '</div>' +
      '</div>' +
      // The optional section continues here: servings, tags, icon and recipe are
      // ONE disclosure. This used to be closed a second time here, which left
      // `.hnp-recipe-body` shut early AND one `</div>` too many in the form — a
      // stray close that terminated `.smc-body` in the browser and dropped the
      // dialog's footer OUTSIDE the card (user report 2026-11-20).
      '<div class="hnp-field"><span>' + _esc(_t('panel.hydrationNutrition.fieldIcon', 'Icon')) + '</span>' +
        // The CHOICE is two things: the six common glyphs, then a button that
        // opens the wall. Eight tiles in the form read as a wall of the same
        // thing at the same weight and pushed the numbers down the dialog; six
        // plus one disclosure keeps the row a row (user request).
        '<div class="hnp-icon-wrap">' +
        '<div class="hnp-icon-quick">' +
          ICON_PICKS.map(function (glyph) { return iconTile(glyph, 'hnp-icon-pick'); }).join('') +
          '<button type="button" class="hnp-icon-more" data-hnp-icon-open="1" aria-haspopup="true"' +
            ' aria-expanded="false" aria-controls="hnp-m-icon-pop">' +
            '<span aria-hidden="true">' + _hnpUiIcon('plus','＋') + '</span> ' + _esc(_t('panel.hydrationNutrition.fieldIconMore', 'More icons')) +
          '</button>' +
        '</div>' +
        '<div class="hnp-icon-pop" id="hnp-m-icon-pop" data-hnp-icon-pop="1" hidden>' +
          '<div class="hnp-icon-picks" role="group" aria-label="' +
            _esc(_t('panel.hydrationNutrition.fieldIconPick', 'Pick an icon')) + '">' +
            ICON_WALL.map(function (glyph) { return iconTile(glyph, 'hnp-icon-pick'); }).join('') +
          '</div>' +
        '</div>' +
        '</div>' +
        // Hidden, not a second field above the grid: the tiles ARE the choice.
        // It stays in the DOM so the preview and the submit read one value.
        '<input id="hnp-m-icon" type="hidden" value="' + _esc(iconVal) + '" />' +
      '</div>' +
      // The recipe keeps its own two fields INSIDE the shared disclosure above,
      // so the dialog has one optional section instead of two (user request:
      // remove the `Recipe · optional` disclosure line).
          '<label class="hnp-field"><span>' + _esc(_t('panel.hydrationNutrition.fieldIngredients', 'Ingredients — one per line')) + '</span>' +
            '<textarea id="hnp-m-ing" rows="3" placeholder="' +
              _esc(_t('panel.hydrationNutrition.fieldIngredientsHint', '60 g rolled oats\n2 tbsp nut butter')) + '">' +
              _esc((en.ingredients || []).join('\n')) + '</textarea></label>' +
          '<label class="hnp-field"><span>' + _esc(_t('panel.hydrationNutrition.fieldSteps', 'Method — one step per line')) + '</span>' +
            '<textarea id="hnp-m-steps" rows="3" placeholder="' +
              _esc(_t('panel.hydrationNutrition.fieldStepsHint', 'Mix the dry parts\nPortion into bags')) + '">' +
              _esc((en.steps || []).join('\n')) + '</textarea></label>' +
        '</div>' +
      '</details>' +
      '<div class="hnp-form-err" id="hnp-m-err" role="status" aria-live="polite"></div>' +
      '</form>';
    // THE ACTIONS ARE THE DIALOG'S FOOTER (user request 2026-11-20): pinned to
    // the bottom edge while the body scrolls, at the canonical control size —
    // inline under a long form they read as two small links. The submit button
    // lives OUTSIDE the <form> now, so it names it with `form="hnp-meal-form"`:
    // the platform's own association submits it, no second handler.
    var footerHtml = '<div class="hnp-form-acts">' +
      '<button type="button" class="hnp-btn hnp-btn--quiet" data-hnp-form-cancel="1">' +
        _esc(_t('panel.hydrationNutrition.cancel', 'Cancel')) + '</button>' +
      '<button type="submit" form="hnp-meal-form" class="hnp-btn hnp-btn--primary">' +
        _esc(isEdit ? _t('panel.hydrationNutrition.save', 'Save changes') : _t('panel.hydrationNutrition.create', 'Add meal')) + '</button>' +
    '</div>';

    var overlay = null;
    try {
      overlay = window.globalShowSharedModal({
        id: 'hnp-meal-dialog',
        icon: '🍽️',
        title: isEdit ? _t('panel.hydrationNutrition.editTitle', 'Edit meal') : _t('panel.hydrationNutrition.addTitle', 'New meal'),
        localMount: true,
        // A half-typed meal is worth keeping: backdrop clicks do not dismiss.
        noBackdropClose: true,
        bodyHtml: bodyHtml,
        footerHtml: footerHtml,
      });
    } catch (_) { overlay = null; }
    if (!overlay || typeof overlay.addEventListener !== 'function') return;
    var close = function () { try { window.globalCloseSharedModal('hnp-meal-dialog'); } catch (_) { /* already gone */ } };
    var val = function (id) { var el = overlay.querySelector('#' + id); return el ? String(el.value || '') : ''; };
    /**
     * The checked value of a radio group. Slot and kind are native radios (a
     * pill picker for a three-way choice), so they are read by NAME rather than
     * by the hidden input a button-based picker would have needed.
     */
    var choice = function (name, fallback) {
      var checked = overlay.querySelector('input[name="' + name + '"]:checked');
      return checked ? String(checked.value || '') : (fallback || '');
    };
    /**
     * Keep the icon tiles' pressed state in step with the hidden field — the
     * only mirroring left now that the preview head is gone (user request
     * 2026-11-20): every number it used to restate is in the field that owns it.
     */
    var paintPreview = function () {
      var icon = val('hnp-m-icon').trim() || '🍽️';
      var picks = overlay.querySelectorAll('[data-hnp-icon-pick]');
      for (var i = 0; i < picks.length; i++) {
        picks[i].setAttribute('aria-pressed', picks[i].getAttribute('data-hnp-icon-pick') === icon ? 'true' : 'false');
      }
    };
    overlay.addEventListener('input', paintPreview);
    overlay.addEventListener('change', paintPreview);
    /**
     * DIGITS ONLY in the two number fields. `type="number"` still accepts "e",
     * "+", "-" and "." (and silently reports an empty value for them), so a
     * half-typed exponent looked like an empty field and only failed at submit.
     * The keystroke is refused before it lands and a pasted value is stripped,
     * so what is visible is what will be saved.
     */
    ['hnp-m-kcal', 'hnp-m-grams'].forEach(function (id) {
      var field = overlay.querySelector('#' + id);
      if (!field || typeof field.addEventListener !== 'function') return;
      field.addEventListener('keydown', function (event) {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (event.key && event.key.length === 1 && !/[0-9]/.test(event.key)) event.preventDefault();
      });
      field.addEventListener('input', function () {
        var digits = String(field.value || '').replace(/[^0-9]/g, '');
        if (digits !== field.value) field.value = digits;
      });
    });
    // The icon popover: one button opens the wall, a pick closes it, Escape and
    // a press outside close it too. It is a disclosure (the button states
    // `aria-expanded`), never a second dialog on top of a dialog.
    var iconPop = overlay.querySelector('[data-hnp-icon-pop]');
    var iconOpenBtn = overlay.querySelector('[data-hnp-icon-open]');
    var setIconPop = function (open) {
      if (iconPop) iconPop.hidden = !open;
      if (iconOpenBtn) iconOpenBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    overlay.addEventListener('keydown', function (event) {
      if (event && event.key === 'Escape' && iconPop && !iconPop.hidden) {
        event.stopPropagation();
        setIconPop(false);
        if (iconOpenBtn && typeof iconOpenBtn.focus === 'function') iconOpenBtn.focus();
      }
    });
    // ── The suitability bubbles' state and paint ─────────────────────────
    // ONE owner for the list being edited: `bestFor` below. A chip, the inline
    // input and a suggestion are three gestures on the same array, and the
    // submit handler reads the array — never the DOM — so what is saved is what
    // the reader sees. A stored entry is seeded through the same normaliser the
    // input uses, so "Running" and run are one chip and nothing is dropped just
    // because it is not one of the four activities.
    var bestFor = [];
    (function seedBestFor() {
      var list = (meal && Array.isArray(meal.bestFor)) ? meal.bestFor : [];
      for (var bi = 0; bi < list.length; bi++) {
        var k = _mealTagKey(list[bi]);
        if (k && bestFor.indexOf(k) === -1) bestFor.push(k);
      }
    })();
    var paintBestFor = function () {
      var chipsEl = overlay.querySelector('#hnp-m-bestfor-display');
      if (chipsEl) {
        var chips = '';
        for (var i = 0; i < bestFor.length; i++) {
          var key = bestFor[i];
          chips += '<button type="button" class="hnp-bestfor-chip" data-hnp-bestfor-remove="' + key + '"'
            + ' aria-label="' + _esc(_t('panel.hydrationNutrition.removeActivityAria', 'Remove {activity}')
              .replace('{activity}', _activityLabel(key))) + '">' +
            _esc(_activityLabel(key)) + '<span aria-hidden="true"> ×</span></button>';
        }
        chipsEl.innerHTML = chips;
      }
      var suggestEl = overlay.querySelector('#hnp-m-bestfor-suggest');
      if (suggestEl) {
        var buttons = suggestEl.querySelectorAll('[data-hnp-bestfor-suggest]');
        for (var s = 0; s < buttons.length; s++) {
          var on = bestFor.indexOf(buttons[s].getAttribute('data-hnp-bestfor-suggest')) !== -1;
          buttons[s].setAttribute('aria-pressed', on ? 'true' : 'false');
        }
      }
    };
    // Any non-empty entry lands: an activity word folds into its kind, every
    // other tag is kept as the reader's own label. Only an empty entry is
    // refused, so the field never claims a tag that was not added.
    var addBestFor = function (raw) {
      var k = _mealTagKey(raw);
      if (!k) return false;
      if (bestFor.indexOf(k) === -1) bestFor.push(k);
      paintBestFor();
      return true;
    };
    paintBestFor();
    var bestForInput = overlay.querySelector('#hnp-m-bestfor-input');
    if (bestForInput && typeof bestForInput.addEventListener === 'function') {
      bestForInput.addEventListener('keydown', function (event) {
        if (!event || event.key !== 'Enter') return;
        // Enter is the chip gesture here, not the form's submit: the reader is
        // typing a tag, not finishing the meal.
        event.preventDefault();
        if (addBestFor(bestForInput.value)) {
          bestForInput.value = '';
          bestForInput.removeAttribute('aria-invalid');
        } else {
          // Nothing to add (an empty entry): the field says so instead of
          // pretending a tag landed.
          bestForInput.setAttribute('aria-invalid', 'true');
        }
      });
      bestForInput.addEventListener('input', function () {
        if (typeof bestForInput.removeAttribute === 'function') bestForInput.removeAttribute('aria-invalid');
      });
    }
    overlay.addEventListener('click', function (event) {
      var t = event.target;
      if (!t || typeof t.closest !== 'function') return;
      if (t.closest('[data-hnp-form-cancel]')) { close(); return; }
      var suggestPick = t.closest('[data-hnp-bestfor-suggest]');
      if (suggestPick) {
        var picked = suggestPick.getAttribute('data-hnp-bestfor-suggest');
        var at = bestFor.indexOf(picked);
        if (at === -1) bestFor.push(picked);
        else bestFor.splice(at, 1);
        paintBestFor();
        return;
      }
      var chipPick = t.closest('[data-hnp-bestfor-remove]');
      if (chipPick) {
        var chipKey = chipPick.getAttribute('data-hnp-bestfor-remove');
        var chipAt = bestFor.indexOf(chipKey);
        if (chipAt !== -1) bestFor.splice(chipAt, 1);
        paintBestFor();
        if (bestForInput && typeof bestForInput.focus === 'function') bestForInput.focus();
        return;
      }
      if (t.closest('[data-hnp-icon-open]')) {
        setIconPop(!!(iconPop && iconPop.hidden));
        return;
      }
      var pick = t.closest('[data-hnp-icon-pick]');
      if (pick) {
        var iconInput = overlay.querySelector('#hnp-m-icon');
        if (iconInput) iconInput.value = pick.getAttribute('data-hnp-icon-pick') || '';
        setIconPop(false);
        paintPreview();
        return;
      }
      // A press anywhere else in the dialog puts the wall away, so it never sits
      // over the field the reader moved on to.
      if (iconPop && !iconPop.hidden) setIconPop(false);
    });
    overlay.addEventListener('submit', function (event) {
      if (event && typeof event.preventDefault === 'function') event.preventDefault();
      var name = val('hnp-m-name').trim();
      var kcal = Math.round(Number(val('hnp-m-kcal')));
      var grams = Math.round(Number(val('hnp-m-grams')));
      var portions = Math.round(Number(val('hnp-m-portions')));
      var waterRaw = String(val('hnp-m-water') || '').trim();
      var waterMl = waterRaw === '' ? null : Math.round(Number(waterRaw));
      var err = overlay.querySelector('#hnp-m-err');
      var fail = function (msg, focusId) {
        if (err) err.textContent = msg;
        var f = overlay.querySelector('#' + focusId);
        if (f && typeof f.focus === 'function') f.focus();
      };
      if (!name) return fail(_t('panel.hydrationNutrition.errName', 'Give the meal a name.'), 'hnp-m-name');
      if (!isFinite(kcal) || kcal < 1 || kcal > 10000) return fail(_t('panel.hydrationNutrition.errKcal', 'Enter calories between 1 and 10000.'), 'hnp-m-kcal');
      if (!isFinite(grams) || grams < 1 || grams > 5000) return fail(_t('panel.hydrationNutrition.errGrams', 'Enter a weight between 1 and 5000 g.'), 'hnp-m-grams');
      if (waterRaw !== '' && (!isFinite(waterMl) || waterMl < 0 || waterMl > 2000)) return fail(_t('panel.hydrationNutrition.errWater', 'Enter water between 0 and 2000 ml, or leave it empty.'), 'hnp-m-water');
      if (!isFinite(portions) || portions < 1 || portions > 50) portions = 1;
      var patch = {
        slot: choice('hnp-m-slot', 'breakfast') || 'breakfast',
        kind: (function () {
          var picked = choice('hnp-m-kind', 'cold');
          return picked === 'hot' || picked === 'nocook' ? picked : 'cold';
        })(),
        kcal: kcal,
        grams: grams,
        portions: portions,
        // null clears the override back to the kind's default.
        waterMl: waterMl,
        icon: val('hnp-m-icon').trim(),
        bestFor: bestFor.slice(),
        en: { name: name, ingredients: _splitLines(val('hnp-m-ing')), steps: _splitLines(val('hnp-m-steps')) },
      };
      var saved = null;
      try {
        saved = isEdit ? M.updateMeal(meal.id, patch) : M.addMeal(patch);
      } catch (_) { saved = null; }
      if (!saved) {
        return fail(_t('panel.hydrationNutrition.errSave', 'Could not save this meal. Check the numbers and try again.'), 'hnp-m-name');
      }
      _selectedMealId = saved.id;
      close();
      if (typeof refresh === 'function') refresh();
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('✓ ' + _t('panel.hydrationNutrition.savedToast', 'Meal saved'), 'success');
      }
    });
    setTimeout(function () {
      var f = overlay.querySelector('#hnp-m-name');
      if (f && typeof f.focus === 'function') { try { f.focus(); } catch (_) { /* focus trap owns it */ } }
    }, 60);
  }

  /**
   * The reader-facing name of a `bestFor` entry.
   *
   * The four activities have a translated name; any other tag is the reader's
   * own word, title-cased for the chip and never translated (translating a tag
   * would invent a vocabulary the user did not choose).
   */
  function _activityLabel(kind) {
    if (kind === 'run') return _t('panel.hydrationNutrition.activityRun', 'Running');
    if (kind === 'bike') return _t('panel.hydrationNutrition.activityBike', 'Cycling');
    if (kind === 'hike') return _t('panel.hydrationNutrition.activityHike', 'Hiking');
    if (kind === 'walk') return _t('panel.hydrationNutrition.activityWalk', 'Walking');
    return String(kind == null ? '' : kind).split(' ').map(function (word) {
      return word ? word.charAt(0).toUpperCase() + word.slice(1) : '';
    }).join(' ');
  }

  /**
   * A typed or stored `bestFor` entry, as the key the meal keeps.
   *
   * An activity word collapses to its kind through the planner's OWN
   * `activityKind` ("trail running" → run, "gravel ride" → bike), so a typed
   * synonym filters autofill exactly like the suggestion chip does. Anything
   * else stays as the reader wrote it — lower-cased, single-spaced, bounded —
   * because it is a label (`vegan`, `kids`, `winter`) that only needs to be
   * stored and shown. The planner ignores it (see `MealPlanner.mealBestFor`),
   * so a custom tag can never be read as "this trip does not match".
   */
  function _mealTagKey(raw) {
    var text = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim().toLowerCase();
    if (!text) return '';
    if (text.length > 24) text = text.slice(0, 24).trim();
    var planner = _planner();
    var kind = '';
    try {
      kind = (planner && typeof planner.activityKind === 'function') ? planner.activityKind(text) : '';
    } catch (_) { kind = ''; }
    return kind || text;
  }

  // ═══ Mount / unmount ═════════════════════════════════════════════════════

  // ── Servings, changed from the GEAR CHECKLIST ──────────────────────────────
  //
  // The pack draws the row; the planner owns its amount. The row's stepper
  // announces a press (`td:plan-servings-step`, dispatched by the pack) and this
  // panel answers it: it resolves the meal by the row's NAME (the one string the
  // two lists share), moves the pick's serving count, and lets the existing
  // weight sync restate the row's grams and its × n. One writer for the amount —
  // the same store the card's own −/+ presses.
  var _planStepListener = null;

  function _planServingsStep(rowName, delta) {
    var label = String(rowName || '');
    var step = Number(delta) || 0;
    if (!label || !step) return false;
    // ── A MEAL the plan picked: its servings live in the planner's store ───
    var M = _meals();
    var id = null;
    if (M && typeof M.setSelectionCount === 'function') {
      // The checklist only carries rows this plan PUT there, so the picks are the
      // whole search space — no library walk, and no id from outside the trip.
      var sel = _chosenNow();
      Object.keys(sel || {}).forEach(function (mid) {
        if (id) return;
        var meal = _mealById(mid);
        if (meal && _mealName(meal) === label) id = mid;
      });
      if (id) {
        var cur = Math.max(0, Math.round(Number(sel[id]) || 0));
        var next = Math.max(0, cur + step);
        if (next === cur) return false;
        try { M.setSelectionCount(_tripKey(), id, next); } catch (_) { return false; }
        // Zero servings means the meal left the plan: its row goes with it, or the
        // checklist would keep a row the planner no longer asks for.
        if (next > 0) {
          _syncPackWeight(id);
        } else {
          var gone = _mealById(id);
          if (gone) _removeFromPack(gone, { silent: true });
        }
        return true;
      }
    }
    // ── A DERIVED row that states a COUNT (Electrolyte Tabs x2) ─────────────
    // The checklist row's stepper is the same press this card's own −/+ makes,
    // and the amount has one owner: `_packAdjust` through `_applyAdjustStep`,
    // which also renames the checklist row so the two surfaces cannot disagree
    // (user report: "I added a few electrolites but it doesn't show the
    // gp-qty-step" — the row had no stepper at all, so the only way to change
    // the count was to leave the checklist).
    var derivedRow = _derivedRowByName(label);
    if (derivedRow) {
      var dKey = _adjustKeyForRow(derivedRow);
      if (dKey && _applyAdjustStep(dKey, step)) { refresh(); return true; }
    }
    return false;
  }

  function mount(slotEl, props) {
    if (!slotEl) return false;
    // A caller may request a STAGE (`props.tab`), exactly like the shell asking
    // for a profile section: which surface this opens on is the caller's
    // decision. `_activeTab` is sticky for the session (`applyTab` sets it on
    // every press), so without this request a summarising row — the dashboard's
    // Hydration & Nutrition readiness row, which states the MEAL plan — landed
    // on whatever stage the last visit left behind (Shop or Log) instead of the
    // plan it describes. Unknown values fall back to the meal planner.
    if (props && typeof props.tab === 'string') {
      _activeTab = (props.tab === 'shop' || props.tab === 'consume') ? props.tab : 'plan';
    }
    // The plan's own amounts come back FIRST (see `_readAdjust`): a press made
    // where no checklist was listening belongs to the trip, not to the tab that
    // happened to make it. With a checklist present it is handed over at once,
    // so the pack cannot keep drawing the engine's figure over the user's.
    _packAdjust = _readAdjust();
    _planRowsHanded = false;
    // Only a trip with a stepped amount has anything to hand over: a plain mount
    // must not rewrite the checklist, and a store that holds nothing is not a
    // reason to repaint the pack.
    var stepped = Object.keys(_ADJUST_KEYS).some(function (k) { return _packAdjust[k] != null; });
    // A stepped amount is handed over; so is a plan that has moved on, or the
    // checklist would keep an older figure and this card would then report it as
    // a shortfall of the plan it just stopped matching. The drift path pushes the
    // PLAN's rows: there is no step to hand over, only a stale auto row.
    if (stepped && _packBridge()) {
      try { _syncDerivedRowsToPack(); _planRowsHanded = true; } catch (_) { /* the pack owns the write */ }
    } else if (_planDriftedFromPack() && _packBridge()) {
      try { _syncDerivedRowsToPack(_derivedPackRows()); _planRowsHanded = true; } catch (_) { /* the pack owns the write */ }
    }
    // ONE listener per panel, re-armed on every mount and released by unmount:
    // the gear checklist's servings stepper announces a press, this panel owns
    // the answer (see `_planServingsStep`).
    if (!_planStepListener) {
      _planStepListener = function (e) {
        var d = (e && e.detail) || {};
        try { _planServingsStep(d.name, d.delta); } catch (_) { /* a bad press changes nothing */ }
      };
      try { window.addEventListener('td:plan-servings-step', _planStepListener); } catch (_) {
        _planStepListener = null;
      }
    }
    // The strip is the shell's, so it survives this panel's body repaints; we
    // hold the element and repaint INTO it (never a string handed over once).
    // An EXPLICIT props object decides — `null` in it means "no strip on this
    // host". A bare `refresh()` (InspectorSlot.refreshActive with no props)
    // keeps the element it already has: dropping it would repaint a SECOND foot
    // at the end of the body while the strip still showed the first.
    if (props && typeof props === 'object') {
      // A strip the shell keeps but HIDES is not a footer host: painting the
      // confirm control into an invisible element deletes the foot from the
      // page (user report: "the planner panel footer is missing, so I cannot
      // confirm the meals"). Treat it as absent, so the panel's own
      // end-of-body foot renders instead of nothing.
      var _handedFoot = (props.footerEl && typeof props.footerEl === 'object') ? props.footerEl : null;
      if (_handedFoot && _handedFoot.hidden === true) _handedFoot = null;
      _sheetFootEl = _handedFoot;
    }
    // A mount on a node that is ALREADY wired must not stack a second set of
    // listeners: `refresh` below is this same function, and the shell calls it
    // on a live slot. Two delegated click handlers run every press twice — a
    // pack row's toggle then removes the row and immediately re-adds it, so the
    // button reads "In pack" before and after the press and the action looks
    // dead (user report: "when in packed it seems I cannot click again and undo
    // that action"). `unmount` is the documented teardown; this is the same
    // cleanup applied to a remount, so one slot always has one wiring.
    if (typeof slotEl.__hnpCleanup === 'function') {
      try { slotEl.__hnpCleanup(); } catch (_) { /* a stale wiring is still gone */ }
    }
    // Fire-and-forget: the first paint is honest ("Loading the meal planner…")
    // and the load's completion repaints through the store listener below.
    _ensureBridges();
    // First paint of a trip that now exists adopts what was built without it,
    // before the body is measured (the same step `refresh` runs).
    _adoptMockTrip((fn) => fn());
    // The plan's rows reach the checklist BEFORE the first paint: a fresh trip
    // used to open with the planner's picks and the pack's rows disagreeing
    // until the reader touched something. Once per trip — see `_syncPackOnce`.
    _syncPackOnce();
    // …and a pick that LEFT (removed, stepped to zero, reset) takes its row back
    // out on every paint, so the checklist never carries a meal this trip does
    // not (user report). Runs after the add pass, so a rename is not a removal.
    try { _syncPackRemovals(); } catch (_) { /* the pack owns the write */ }
    // Land on the meal this trip was last reading (per-trip, so switching trips
    // does not open some other trip's meal).
    if (!_selectedMealId) {
      var recalledMeal = _recallLastMeal(_tripKey());
      if (recalledMeal && _mealById(recalledMeal)) _selectedMealId = recalledMeal;
    }
    // A TRIP INCAPABLE OF ITS OWN MEALS CORRECTS THEM ON OPEN (user request
    // 2026-12-14: "ok do it"). The fill already refuses a cooking meal on a run
    // and places food that needs no pot, but it ran only on a press — so a trip
    // created with the old list kept 8 servings of noodle soup for ever. The
    // panel asks once, before it paints, and the paint then shows the food the
    // trip can actually eat. No trip (the dashboard simulation) is left alone,
    // and a trip whose meals all fit is never written to.
    try {
      var _healRes = _planResult();
      if (_healRes && _healRes.plan && _hasTrip() && _prepBlockedPicks(_healRes.plan)) {
        _autoFill(_healRes.plan);
        _invalidatePlanCache();
        _renderPlanResult = undefined;
        _renderMealMap = null;
      }
    } catch (_) { /* best effort: a heal that fails leaves the picks as they were */ }

    slotEl.innerHTML = '<div class="hnp" data-hnp="1" role="region" aria-label="' +
      _esc(_t('panel.hydrationNutrition.title', 'Hydration & Nutrition')) + '">'
      + '<div class="panel-data-status hnp-data-status hnp-data-status--condensed-only" role="status" aria-live="polite">'
      + _esc(_t('panel.hydrationNutrition.offlineReady', 'Hydration & nutrition plan available offline from this device'))
      + '</div>'
      + _bodyHtml(slotEl) + '</div>';
    // …and the sheet's strip, which is NOT in that markup (it is a sibling of
    // the scrollable body, so the shell owns the element and we own its content).
    _paintSheetFoot();
    // The panel no longer carries a door into the gear checklist (user request
    // 2026-12-12): the pack is a separate list, and the plan is a mirror here.
    _sheetHeadActionsEl = null;
    // Which surface this opens on is the CALLER'S decision, not the panel's
    // (AGENTS.md §4.4 — the shell owns chrome). The dashboard rail mounts it in
    // the right column, exactly like the Gear Closet (user request: "if we are
    // in the dashboard and click there, we open the right panel first"); the
    // Active Trip rail routes through `globalShowPanel`, whose branch passes
    // `{ fullscreen: true }` and opens the full planner. The footer's "Open
    // full planner" CTA is the way to widen from the column, and the shell's ⛶
    // shrinks it back — so this panel adds no wrapper class of its own. That
    // also keeps it honest in a pre-rendered/inline host with no sheet.

    var writing = false;

    /**
     * The open detail sub-panel for THIS panel, if any. The overlay is appended
     * to `#shell-inspector` by the shell, so it is found through the inspector's
     * own container rather than inside this panel's root.
     */
    function detailOverlay() {
      var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
      var host = (insp && insp.container) ? insp.container : null;
      if (!host || typeof host.querySelector !== 'function') return null;
      try { return host.querySelector('[data-subpanel="hnp-detail"]'); } catch (_) { return null; }
    }

    /**
     * Repaint the open detail pane from CURRENT state, so a pin, a delete or a
     * servings change is reflected wherever it was made (this list, the widget,
     * the full planner). Closes the pane when its meal is gone — a recipe for a
     * meal that no longer exists is worse than no pane.
     */
    function paintDetail() {
      var overlay = detailOverlay();
      if (!overlay) return;
      var meal = _selectedMealId ? _mealById(_selectedMealId) : null;
      if (!meal) {
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.closeSubPanel === 'function') {
            window.globalRightInspector.closeSubPanel();
          }
        } catch (_) { /* best-effort */ }
        return;
      }
      var body = overlay.querySelector('.insp-subpanel-body');
      // The overlay lives in `#shell-inspector`, outside the slot `refresh()`
      // restores focus in — so a keyboard user toggling ingredient lines, or
      // stepping through the guide, would lose their place on every repaint.
      // Carry the pressed control's own key across the swap.
      var focusAttr = null;
      var focusKey = null;
      try {
        var active = (typeof document !== 'undefined' && document) ? document.activeElement : null;
        var keys = ['data-hnp-ing-key', 'data-hnp-cook-step', 'data-hnp-cook-gather', 'data-hnp-detail-view',
          'data-hnp-cook-nav', 'data-hnp-cook-timer', 'data-hnp-cook-finish'];
        for (var fi = 0; active && active.getAttribute && fi < keys.length; fi++) {
          var fv = active.getAttribute(keys[fi]);
          if (fv !== null && fv !== undefined) { focusAttr = keys[fi]; focusKey = String(fv); break; }
        }
      } catch (_) { focusAttr = null; focusKey = null; }
      if (body) body.innerHTML = _detailHtml();
      if (focusAttr && body && typeof body.querySelector === 'function') {
        var again = body.querySelector('[' + focusAttr + '="' + focusKey.replace(/"/g, '\\"') + '"]');
        if (again && typeof again.focus === 'function') { try { again.focus(); } catch (_) { /* detached */ } }
      }
      var titleEl = overlay.querySelector('.insp-subpanel-title');
      if (titleEl) titleEl.textContent = _mealDisplayName(meal);
    }

    // The guide's controls repaint the PANE only (never the list behind it), and
    // every one of them goes through here so "which step am I on" is written in
    // exactly one place: read the current state, let the action mutate it, store
    // it, stop any clock (a new step is a new clock) and repaint.
    var _cookWithState = function (fn, skipPaint) {
      var meal = _selectedMealId ? _mealById(_selectedMealId) : null;
      if (!meal) return;
      var count = _cookStepsFor(_mealIngredients(meal), _mealMethod(meal)).length;
      if (!count) return;
      var state = _cookProgressFor(meal.id, count);
      var out = fn(state, meal) || {};
      _cookProgressSave(out.mealId || meal.id, out.state || state);
      _cookTimerStop();
      if (!skipPaint) paintDetail();
    };

    // Published for the countdown, which lives outside this closure: when the
    // clock runs out the pane has to be repainted (the button becomes "start
    // again"), and the timer must not reach into the shell to do it.
    _repaintDetail = paintDetail;

    /**
     * Show one panel IN PLACE: no repaint, so the reader keeps their scroll
     * position in the panel they are leaving, and the journey does not flash.
     * The stage marker is written HERE rather than left to the next repaint: the
     * rail is the navigation now, so a click that switched the panel but left
     * the old stage marked current would be a lie on screen.
     */
    var applyTab = function (name, focusBtn) {
      // A panel that is not in the DOM is not a destination: the Shop stage
      // steps aside when it has nothing to list, and switching to a missing
      // stage would hide every panel and leave the reader on a blank sheet.
      var buttons = (typeof slotEl.querySelectorAll === 'function') ? slotEl.querySelectorAll('[data-hnp-tab]') : [];
      var panels = (typeof slotEl.querySelectorAll === 'function') ? slotEl.querySelectorAll('[data-hnp-tabpanel]') : [];
      var wanted = (name === 'shop') ? 'shop' : (name === 'consume') ? 'consume' : 'plan';
      var hasPanel = false;
      for (var p = 0; p < panels.length; p++) {
        if (panels[p].getAttribute('data-hnp-tabpanel') === wanted) { hasPanel = true; break; }
      }
      _activeTab = hasPanel ? wanted : 'plan';
      for (var i = 0; i < buttons.length; i++) {
        var btn = buttons[i];
        var on = btn.getAttribute('data-hnp-tab') === _activeTab;
        // `aria-current="step"` ON the current stage and nothing on the others
        // (the attribute is removed, not set to "false", which is what the
        // value is for). The marker itself lives on the step's `<li>`, because
        // that is the element the rail tints.
        if (on) btn.setAttribute('aria-current', 'step');
        else if (typeof btn.removeAttribute === 'function') btn.removeAttribute('aria-current');
        var li = null;
        try { li = (btn.closest ? btn.closest('.hnp-jstep') : null) || btn.parentNode || null; } catch (_) { li = null; }
        if (li && li.classList) li.classList.toggle('is-current', on);
      }
      for (var j = 0; j < panels.length; j++) {
        panels[j].hidden = panels[j].getAttribute('data-hnp-tabpanel') !== _activeTab;
      }
      // The hero follows the TAB too: only the hero for the active tab shows.
      var heroes = (typeof slotEl.querySelectorAll === 'function') ? slotEl.querySelectorAll('[data-hnp-hero-tab]') : [];
      for (var h = 0; h < heroes.length; h++) {
        heroes[h].hidden = heroes[h].getAttribute('data-hnp-hero-tab') !== _activeTab;
      }
      // The footer follows the TAB, not the panel: Meals states the pack's
      // actions, Shopping its own totals, Consumption the day's progress.
      _paintSheetFoot();
      if (focusBtn && typeof focusBtn.focus === 'function') focusBtn.focus();
    };

    var refresh = function () {
      var root = slotEl.querySelector('[data-hnp]');
      if (!root) return;
      _renderPlanActive = true;
      _renderPlanResult = undefined;
      _renderMealMap = null;
      _invalidatePlanCache();
      try {
        // A trip that now exists adopts whatever was built in its absence, before
        // anything is measured or painted. Cheap after the first call: with an
        // empty source bucket the reader returns false and writes nothing.
        _adoptMockTrip(withStore);
        // A pick that left takes its row back out on every repaint; this is
        // cheap when the checklist already agrees, and refresh must not lose
        // it just because mount's one-time wiring and pack handover are skipped.
        try { _syncPackRemovals(); } catch (_) { /* the pack owns the write */ }
        var focused = (typeof document !== 'undefined' && document) ? document.activeElement : null;
        var focusKey = null;
        if (focused && slotEl.contains(focused) && focused.getAttribute) {
          var attrs = ['data-hnp-sel-key', 'data-hnp-add', 'data-hnp-inc', 'data-hnp-dec', 'data-hnp-own'];
          for (var i = 0; i < attrs.length; i++) {
            var v = focused.getAttribute(attrs[i]);
            if (v) { focusKey = '[' + attrs[i] + '="' + v.replace(/"/g, '\\"') + '"]'; break; }
          }
        }
        root.innerHTML = _bodyHtml(slotEl);
        // The strip is outside this body, so it is painted separately — a repaint
        // that skipped it would leave the previous tab's actions over this one.
        _paintSheetFoot();
        // The plan's search + source mode are re-applied by `_bodyHtml` itself
        // (`_slotsHtml` reads both), so a repaint keeps the list filtered under
        // the box that still shows the query — no second pass needed.
        if (focusKey) {
          var next = slotEl.querySelector(focusKey);
          if (next && typeof next.focus === 'function') next.focus();
        }
        // The pane is a second view of the same state; every list repaint keeps
        // it truthful (and closes it when its meal is gone).
        paintDetail();
      } finally {
        _renderPlanActive = false;
        _renderPlanResult = undefined;
        _renderMealMap = null;
      }
    };

    var _refreshTimer = null;
    var scheduleRefresh = function () {
      if (_refreshTimer) return;
      var run = function () {
        _refreshTimer = null;
        try { refresh(); } catch (_) { /* a failed repaint must not wedge the panel */ }
      };
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        _refreshTimer = window.requestAnimationFrame(run);
      } else {
        // No rAF (tests/vm): run immediately so sync event dispatchers see the repaint.
        run();
      }
    };
    var cancelScheduledRefresh = function () {
      if (!_refreshTimer) return;
      try {
        if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(_refreshTimer);
        } else {
          clearTimeout(_refreshTimer);
        }
      } catch (_) { try { clearTimeout(_refreshTimer); } catch (_) {} }
      _refreshTimer = null;
    };

    var withStore = function (fn) {
      writing = true;
      try { return fn(); } finally { writing = false; }
    };

    /**
     * Open one meal in the right inspector. The shell appends the overlay to
     * `#shell-inspector`, so this panel's delegated listener never sees its
     * buttons: the overlay gets ONE listener that runs the SAME `onClick` (there
     * is a single implementation of pin/duplicate/pack/add/edit/delete) and the
     * `refresh()` those actions already end with repaints this pane too.
     */
    var openMealDetail = function (mealId) {
      var meal = _mealById(mealId);
      if (!meal) return;
      _selectedMealId = mealId;
      _rememberLastMeal(_tripKey(), mealId);
      // Paints the list's selected state, and — when a pane is already open —
      // switches it to this meal, so switching rows never flickers the overlay.
      refresh();
      if (detailOverlay()) return;
      try {
        var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
        if (!insp || typeof insp.openSubPanel !== 'function') return;
        var overlay = insp.openSubPanel('hnp-detail', {
          title: _mealDisplayName(meal),
          icon: meal.icon || '🍽️',
          props: { html: _detailHtml() },
        });
        if (overlay && !overlay.__hnpDetailWired) {
          overlay.__hnpDetailWired = true;
          overlay.addEventListener('click', function (event) {
            var t = event.target;
            // The head ✕ / backdrop belong to InspectorSlot: it removes the
            // overlay itself, so nothing here may repaint a detached node.
            if (t && typeof t.closest === 'function' && t.closest('[data-subpanel-close]')) return;
            onClick(event);
          });
        }
      } catch (_) { /* no inspector on this surface → the row still selects */ }
    };

    // ANOTHER SURFACE'S DOOR TO THIS GUIDE (the compact card's On-trail dialog):
    // its 👣 lands on the same pane, the same steps and the same timers, because
    // it goes through this mount's own opener instead of a second copy of the
    // recipe reading. Published on the panel's existing global — one contract,
    // two doors — and replaced on each mount so it always targets a live pane.
    if (typeof window !== 'undefined' && window.HydrationAndNutritionTrackerPanel) {
      try {
        window.HydrationAndNutritionTrackerPanel.openMealGuide = function (name) {
          if (!name) return false;
          try {
            _detailView = 'cook';
            _openMealDetailByName(String(name));
            return true;
          } catch (_) { return false; }
        };
        // DOES this meal HAVE a step-by-step? A recommendation may only offer
        // the door when the guide exists (user request 2026-11-25), and the
        // panel is the owner of that answer — the compact card must not guess
        // from the item's type. Same meal lookup + step builder the pane uses.
        window.HydrationAndNutritionTrackerPanel.mealStepsFor = function (name) {
          if (!name) return 0;
          try {
            var meal = cookGuideMeal(String(name));
            if (!meal) return 0;
            return _cookStepsFor(_mealIngredients(meal), _mealMethod(meal)).length;
          } catch (_) { return 0; }
        };
      } catch (_) { /* a frozen global leaves the panel itself usable */ }
    }

    /** Open a meal's detail by display name (used from consumption list taps). */
    var _openMealDetailByName = function (name) {
      var M = _meals();
      if (!M || typeof M.listLibrary !== 'function') return;
      var lib = M.listLibrary() || [];
      for (var i = 0; i < lib.length; i++) {
        var m = lib[i];
        if (m && String(_mealDisplayName(m)) === name) {
          openMealDetail(m.id);
          return;
        }
      }
    };

    var onClick = function (event) {
      var target = event.target;
      if (!target || typeof target.closest !== 'function') return;
      var tripKey = _tripKey();

      // THE NUMBERS EXPLAIN THEMSELVES (developer only). The row only carries
      // the marker when the account is a developer, so this branch cannot be
      // reached by anyone else — it opens prose, never a write.
      if (target.closest('[data-hnp-dev-basis]')) {
        _openBasisDialog();
        return;
      }

      // SIDE DRAWER ACTIONS (sim). Collapse toggles the body in place; autohide
      // persists a preference and toggles classes; close hides the sim drawer and
      // reveals a small bring-back control.
      var drawerAction = target.closest('[data-td-side-drawer]');
      if (drawerAction) {
        var action = drawerAction.getAttribute ? drawerAction.getAttribute('data-td-side-drawer') : '';
        var closestOf = function (node, sel) {
          return (node && typeof node.closest === 'function') ? node.closest(sel) : null;
        };
        var simLayout = closestOf(drawerAction, '.hnp-sim-layout');
        var planLayout = simLayout ? null : closestOf(drawerAction, '.hnp-plan-layout');
        if (action === 'autohide' && simLayout) {
          _simAutoHide = _writePref('simAutohide', _simAutoHide ? 'off' : 'on') === 'on';
          if (drawerAction.classList && drawerAction.classList.toggle) drawerAction.classList.toggle('is-on', _simAutoHide);
          if (drawerAction.setAttribute) drawerAction.setAttribute('aria-pressed', _simAutoHide ? 'true' : 'false');
          if (simLayout.classList && simLayout.classList.toggle) simLayout.classList.toggle('td-side-drawer-layout--autohide', _simAutoHide && !_simFolded);
          return;
        }
        if (action === 'close' && simLayout) {
          _simClosed = _writePref('simClosed', 'closed') === 'closed';
          refresh();
          return;
        }
        if (action === 'reveal' && simLayout) {
          _simClosed = _writePref('simClosed', 'open') !== 'closed';
          _simFolded = _writePref('simFold', 'open') === 'closed';
          refresh();
          return;
        }
        if (action === 'collapse') {
          var folded;
          if (simLayout) {
            _simFolded = _writePref('simFold', _simFolded ? 'open' : 'closed') === 'closed';
            folded = _simFolded;
          } else {
            _planFolded = _writePref('planFold', _planFolded ? 'open' : 'closed') === 'closed';
            folded = _planFolded;
          }
          var layout = simLayout || planLayout;
          var drawer = closestOf(drawerAction, '.td-side-drawer');
          if (layout && layout.classList && typeof layout.classList.toggle === 'function') {
            layout.classList.toggle('td-side-drawer-layout--collapsed', folded);
            layout.classList.toggle('td-side-drawer-layout--open', !folded);
            if (simLayout) layout.classList.toggle('td-side-drawer-layout--autohide', _simAutoHide && !folded);
          }
          if (drawer && drawer.classList && typeof drawer.classList.toggle === 'function') {
            drawer.classList.toggle('td-side-drawer--collapsed', folded);
          }
          var drawerBody = (drawer && typeof drawer.querySelector === 'function')
            ? drawer.querySelector('.td-side-drawer__body') : null;
          if (drawerBody) {
            if (folded && typeof drawerBody.setAttribute === 'function') drawerBody.setAttribute('hidden', '');
            if (!folded && typeof drawerBody.removeAttribute === 'function') drawerBody.removeAttribute('hidden');
          }
          var collapseBtn = (drawer && typeof drawer.querySelector === 'function')
            ? drawer.querySelector('[data-td-side-drawer="collapse"]') : drawerAction;
          if (collapseBtn && typeof collapseBtn.setAttribute === 'function') {
            collapseBtn.setAttribute('aria-expanded', folded ? 'false' : 'true');
          }
          return;
        }
      }

      // THE PLAN'S SWITCHES. Buttons announce a click, not a change, so
      // they are answered HERE — the same delegated handler that owns the
      // fold, so the switch writes its preference and repaints only the lists.
      var sweetToggle = target.closest('[data-hnp-plan-sweet]');
      if (sweetToggle) { _setPlanToggle('sweet', slotEl); return; }
      var fitToggle = target.closest('[data-hnp-plan-fit-only]');
      if (fitToggle) { _setPlanToggle('fitOnly', slotEl); return; }
      var autoFillToggle = target.closest('[data-hnp-plan-autofill]');
      if (autoFillToggle) { _setPlanToggle('autoFillOnCreate', slotEl); return; }
      // Multi-day is the one switch the PLAN body cannot answer: the split lives
      // on the picks card, so the whole panel repaints (the search box and the
      // open menu survive it — refresh re-applies both).
      var multiDayToggle = target.closest('[data-hnp-plan-multiday]');
      if (multiDayToggle) { _setPlanToggle('multiDay', slotEl); refresh(); return; }
      // Resupply is the picks column's other card, likewise outside the plan
      // body, so it repaints the same way.
      var resupplyToggle = target.closest('[data-hnp-plan-resupply]');
      if (resupplyToggle) { _setPlanToggle('resupplyPlan', slotEl); refresh(); return; }

      // THE MODE WRAPPER IS A HIT TARGET (user report 2026-11-22: "I cannot
      // click on <label class=\"hnp-plan-mode-wrap\">"). A <label> around a
      // <select> focuses the control and stops there — the browser does not open
      // a dropdown from a label activation — so the icon, the status dot and the
      // 6/20px padding read as tappable and did nothing. The press is answered in
      // this delegated CLICK handler, which is a user gesture, so `showPicker()`
      // is allowed; `focus()` is the fallback that still puts the keyboard on the
      // control. A press ON the select is left to the browser, so the menu never
      // opens twice.
      // BOTH the source mode and the cooking mode are this same wrapper now, so
      // the press opens whichever select the wrapper holds.
      var modeWrap = target.closest('.hnp-plan-mode-wrap');
      if (modeWrap && !target.closest('select')) {
        var modeSel = (typeof modeWrap.querySelector === 'function')
          ? (modeWrap.querySelector('[data-hnp-plan-mode]')
            || modeWrap.querySelector('[data-hnp-plan-fuel]')
            || modeWrap.querySelector('select')) : null;
        if (modeSel) {
          try {
            if (typeof modeSel.showPicker === 'function') modeSel.showPicker();
            else if (typeof modeSel.focus === 'function') modeSel.focus();
          } catch (_) {
            try { if (typeof modeSel.focus === 'function') modeSel.focus(); } catch (_) { /* no focus either */ }
          }
        }
        return;
      }

      // THE RESUPPLY BLOCK'S SHORTCUT (user request 2026-11-22: "we need a short
      // cut to the preferences->hydratation->configuration"). The carry limits
      // ARE that configuration, and this block is their consequence: one press
      // opens the extension's own detail card, where the caps are set.
      if (target.closest('[data-htfp-hnp-config]')) {
        _openHnpPreferences();
        return;
      }

      // The same door from the plan's ⋯ row and from the resupply card's own
      // button. A menu row closes the menu it was chosen from first.
      if (target.closest('[data-hnp-resupply-options]')) {
        _closeMoreMenus();
        _openHnpPreferences();
        return;
      }

      // ── Batch selection: act on every ticked meal at once ────────────────
      // The DOM holds the selection (a checkbox is the user's answer), so these
      // read the rows at click time. Add is the ＋ action applied per row; Remove
      // zeroes the trip's servings, which is the SAME write the steppers use.
      // Select all / unselect all: one press covers every visible row, and a
      // press with everything already ticked clears them — the direction the
      // toggle's own label states (see `_syncPickBar`).
      if (target.closest('[data-hnp-pick-all]')) {
        var pickBoxes = slotEl.querySelectorAll('[data-hnp-pick]');
        var everyChecked = pickBoxes.length > 0;
        for (var pbi = 0; pbi < pickBoxes.length; pbi++) {
          if (!pickBoxes[pbi] || !pickBoxes[pbi].checked) { everyChecked = false; break; }
        }
        for (var pci = 0; pci < pickBoxes.length; pci++) {
          if (pickBoxes[pci]) pickBoxes[pci].checked = !everyChecked;
        }
        _syncPickBar(slotEl);
        return;
      }
      if (target.closest('[data-hnp-pick-clear]')) {
        var clearBoxes = slotEl.querySelectorAll('[data-hnp-pick]');
        for (var cbi = 0; cbi < clearBoxes.length; cbi++) {
          if (clearBoxes[cbi]) clearBoxes[cbi].checked = false;
        }
        _syncPickBar(slotEl);
        return;
      }
      if (target.closest('[data-hnp-pick-add]') || target.closest('[data-hnp-pick-remove]')) {
        var batchIds = _checkedPickIds(slotEl);
        var batchStore = _meals();
        if (!batchIds.length || !batchStore) return;
        var removing = !!target.closest('[data-hnp-pick-remove]');
        var chosenNow = {};
        try { chosenNow = batchStore.getSelection(tripKey) || {}; } catch (_) { chosenNow = {}; }
        withStore(function () {
          for (var bi = 0; bi < batchIds.length; bi++) {
            var next = removing
              ? 0
              : Math.min(99, Number(chosenNow[batchIds[bi]] || 0) + 1);
            batchStore.setSelectionCount(tripKey, batchIds[bi], next);
          }
        });
        for (var wi = 0; wi < batchIds.length; wi++) _syncPackWeight(batchIds[wi]);
        refresh();
        return;
      }

      // The DETAIL pane's ⋯ menu (pin / add stay visible, the rest fold away).
      // Its list lives in the shell's overlay, NOT in `slotEl`, so the toggle
      // resolves it from its own parent and the close-out below walks whichever
      // root the click landed in.
      var moreToggle = target.closest('[data-hnp-more-toggle]');
      if (moreToggle) {
        var moreWrap = moreToggle.parentNode;
        var moreList = (moreWrap && moreWrap.querySelector) ? moreWrap.querySelector('[data-hnp-more-list]') : null;
        if (moreList) {
          var moreOpen = !!moreList.hidden;
          moreList.hidden = !moreOpen;
          moreToggle.setAttribute('aria-expanded', moreOpen ? 'true' : 'false');
        }
        return;
      }
      if (typeof document !== 'undefined' && document.querySelectorAll) {
        var openMenus = document.querySelectorAll('[data-hnp-more-list]');
        for (var om = 0; om < openMenus.length; om++) {
          var wrapEl = openMenus[om].parentNode;
          if (wrapEl && typeof wrapEl.contains === 'function' && wrapEl.contains(target)) continue;
          openMenus[om].hidden = true;
          var wrapToggle = (wrapEl && wrapEl.querySelector) ? wrapEl.querySelector('[data-hnp-more-toggle]') : null;
          if (wrapToggle) wrapToggle.setAttribute('aria-expanded', 'false');
        }
      }
      // A deployed trip's plan is frozen; correcting the engine's numbers is
      // this ONE explicit act (see `_recalculatePlan`).
      if (target.closest('[data-hnp-recalc-plan]')) {
        _recalculatePlan(refresh);
        return;
      }

      // The packing shortcut: click the "X of your packed meals still need
      // ingredients" note to jump straight to the Shopping tab (user request).
      var shopWarn = target.closest('.hnp-chosen-warn[data-hnp-tab]');
      if (shopWarn && shopWarn.getAttribute('data-hnp-tab') === 'shop') {
        applyTab('shop', slotEl.querySelector('[data-hnp-tab="shop"]'));
        return;
      }

      // A stage of the journey (the rail is above every card and owns no card
      // state). The button that was pressed is the one that takes focus back,
      // which is what keeps the reader on the rail they were using.
      var tabBtn = target.closest('[data-hnp-tab]');
      if (tabBtn) {
        applyTab(tabBtn.getAttribute('data-hnp-tab'), tabBtn);
        return;
      }

      // Select a meal → its details in the RIGHT INSPECTOR (sub-panel), the
      // same doorway a gear item uses in the Gear Closet. Works for an idea
      // row, a picked row and a row in the user's own library, with or without
      // a trip.
      // The facts line is ALSO a door into the meal's detail pane (user
      // request: tapping the kcal/servings pill should open the same detail
      // view as the row's name button). It is a transparent button sitting on
      // top of the meta pills, and nothing in it is a second control now that
      // the pantry chip states its count instead of jumping to the Shopping tab.
      var metaOpen = target.closest ? target.closest('[data-hnp-meal-row-id]') : null;
      if (metaOpen) {
        openMealDetail(metaOpen.getAttribute('data-hnp-meal-row-id'));
        return;
      }
      var selectBtn = target.closest('[data-hnp-select]');
      if (selectBtn) {
        openMealDetail(selectBtn.getAttribute('data-hnp-select'));
        return;
      }
      if (target.closest('[data-hnp-add-meal]')) {
        _openMealDialog(null, refresh);
        return;
      }
      var editMealBtn = target.closest('[data-hnp-edit]');
      if (editMealBtn) {
        _openMealDialog(_mealById(editMealBtn.getAttribute('data-hnp-edit')), refresh);
        return;
      }
      var delMealBtn = target.closest('[data-hnp-del]');
      if (delMealBtn) {
        var delId = delMealBtn.getAttribute('data-hnp-del');
        var delMeal = _mealById(delId);
        if (!delMeal) return;
        var delName = _mealName(delMeal) || _t('panel.hydrationNutrition.untitledMeal', 'Untitled meal');
        var doDelete = function () {
          var store = _meals();
          var ok = false;
          try { ok = !!(store && typeof store.removeMeal === 'function' && store.removeMeal(delId)); } catch (_) { ok = false; }
          // The pack carries a ROW for this meal, and that row is named after it
          // (user request: "delete meals or change … we need to make sure it [is]
          // in sync with the gear checklist"). Deleting the meal leaves nothing
          // for the row to describe, so it leaves with it — the same single
          // removal seam the row's own 🎒 toggle uses.
          if (ok) { try { _removeFromPack(delMeal); } catch (_) { /* no pack → nothing to sync */ } }
          if (_selectedMealId === delId) _selectedMealId = null;
          refresh();
          if (ok && typeof window.globalShowToast === 'function') {
            window.globalShowToast('✓ ' + _t('panel.hydrationNutrition.deletedToast', 'Meal deleted'), 'success');
          }
        };
        // Destructive and irreversible → the shared danger dialog, never the
        // browser's native confirmation prompt (AGENTS.md §5.3).
        if (typeof window.globalShowConfirmDialogV2 === 'function') {
          window.globalShowConfirmDialogV2({
            title: _t('panel.hydrationNutrition.deleteTitle', 'Delete this meal?'),
            message: _t('panel.hydrationNutrition.deleteMessage', 'Remove “{name}” from your meals? Any trip picks of it are removed too.').replace('{name}', delName),
            confirmLabel: _t('panel.hydrationNutrition.del', 'Delete'),
            cancelLabel: _t('panel.hydrationNutrition.cancel', 'Cancel'),
            type: 'danger',
            onConfirm: doDelete,
          });
        } else {
          doDelete();
        }
        return;
      }
      // Favourite (pin) — the store owns the flag; favourites sort to the top
      // of their slot.
      var favBtn = target.closest('[data-hnp-fav]');
      if (favBtn) {
        _toggleFav(favBtn.getAttribute('data-hnp-fav'));
        refresh();
        return;
      }
      // ── The cook-along guide ──────────────────────────────────────────────
      // All of its controls live in the pane, so every one of them repaints the
      // PANE (never the list behind it) and reads its state back from the one
      // progress map — the guide is one document with one position in it.
      var viewBtn = target.closest('[data-hnp-detail-view]');
      if (viewBtn) {
        var nextDetailView = viewBtn.getAttribute('data-hnp-detail-view');
        _detailView = nextDetailView === 'cook' ? 'cook' : (nextDetailView === 'notes' ? 'notes' : 'view');
        paintDetail();
        return;
      }
      var cookStepDigits = target.closest('[data-hnp-cook-step]');
      if (cookStepDigits) {
        _cookWithState(function (state, meal) {
          state.at = Math.max(0, Math.round(Number(cookStepDigits.getAttribute('data-hnp-cook-step')) || 0));
          return { mealId: meal.id, state: state };
        });
        return;
      }
      var cookNav = target.closest('[data-hnp-cook-nav]');
      if (cookNav) {
        var dir = cookNav.getAttribute('data-hnp-cook-nav');
        _cookWithState(function (state, meal) {
          var count = _cookStepsFor(
            _mealIngredients(meal), _mealMethod(meal)).length;
          if (dir === 'next') {
            // "Next" IS how a step gets marked done: a guide is used by doing,
            // so the reader should not also have to tick something twice.
            state.done[state.at] = true;
            state.at = Math.min(count - 1, state.at + 1);
          } else {
            state.at = Math.max(0, state.at - 1);
          }
          return { mealId: meal.id, state: state };
        });
        return;
      }
      var gatherBtn = target.closest('[data-hnp-cook-gather]');
      if (gatherBtn) {
        var gKey = gatherBtn.getAttribute('data-hnp-cook-gather');
        _cookWithState(function (state, meal) {
          if (state.gather[gKey]) delete state.gather[gKey];
          else state.gather[gKey] = true;
          return { mealId: meal.id, state: state };
        });
        return;
      }
      var cookResetBtn = target.closest('[data-hnp-cook-reset]');
      if (cookResetBtn) {
        _cookWithState(function (state, meal) {
          state.at = 0;
          state.done = {};
          state.gather = {};
          return { mealId: meal.id, state: state };
        });
        return;
      }
      var cookTimerBtn = target.closest('[data-hnp-cook-timer]');
      if (cookTimerBtn) {
        var action = cookTimerBtn.getAttribute('data-hnp-cook-timer');
        var curMeal = _selectedMealId ? _mealById(_selectedMealId) : null;
        var step = _cookCurrentStep();
        var clock = (curMeal && step && step.timer)
          ? _cookTimerFor(curMeal.id, _cookCurrentIndex(curMeal), step.timer) : null;
        if (clock) {
          if (action === 'toggle') {
            clock.running = !clock.running;
            if (clock.running) {
              if (clock.left === 0) clock.left = clock.total;
              _cookTimerSchedule(clock);
              _announceCook(_t('panel.hydrationNutrition.cookTimerStarted', 'Timing this step — {t} on the clock.').replace('{t}', _fmtClock(clock.left)));
            } else {
              _announceCook(_t('panel.hydrationNutrition.cookTimerPaused', 'Timer paused at {t}.').replace('{t}', _fmtClock(clock.left)));
            }
          } else if (action === 'more') {
            // An extension is the user's, not the recipe's: `high` stays the
            // recipe's own upper bound so "time is up" can still quote it.
            clock.total += 120;
            clock.left += 120;
            _announceCook(_t('panel.hydrationNutrition.cookTimerMore', 'Two more minutes — {t} left.').replace('{t}', _fmtClock(clock.left)));
          } else {
            // Reset means "the recipe's time", not "the longest time this clock
            // has held" — an extension added a minute ago is something the "+"
            // button can add again, and a reset that silently kept it would make
            // the one control that promises a clean start the one that does not.
            clock.total = Math.max(1, Math.round(Number(step.timer.low) || clock.total));
            clock.left = clock.total;
            clock.running = false;
            _announceCook(_t('panel.hydrationNutrition.cookTimerReset', 'Timer back to {t}.').replace('{t}', _fmtClock(clock.left)));
          }
          paintDetail();
        }
        return;
      }
      var cookFinishBtn = target.closest('[data-hnp-cook-finish]');
      if (cookFinishBtn) {
        var finMeal = _mealById(cookFinishBtn.getAttribute('data-hnp-cook-finish'));
        if (finMeal) {
          var finName = _mealDisplayName(finMeal);
          // The guide stays ON the last step rather than jumping back to the
          // first: the button the reader just pressed becomes the way to undo
          // it, and a pane that snapped to step 1 would take that back.
          _cookWithState(function (state, m) {
            state.done[state.at] = true;
            return { mealId: m.id, state: state };
          }, true);
          var nowEaten = _consumeToggleItem(finName);
          if (typeof window.globalShowToast === 'function') {
            try {
              window.globalShowToast(nowEaten
                ? '✓ ' + _t('panel.hydrationNutrition.cookLoggedToast', '{name} logged as eaten today.').replace('{name}', finName)
                : _t('panel.hydrationNutrition.cookUnloggedToast', '{name} removed from today’s log.').replace('{name}', finName), 'success');
            } catch (_) { /* no toast on this surface */ }
          }
          // The list, the consumption card and its counts all read the log: this
          // is one of the few guide actions that changes state OUTSIDE the pane.
          refresh();
        }
        return;
      }
      var dupBtn = target.closest('[data-hnp-dup]');
      if (dupBtn) {
        var src = _mealById(dupBtn.getAttribute('data-hnp-dup'));
        var copy = _duplicateMeal(src);
        if (copy) {
          _selectedMealId = copy.id;
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('✓ ' + _t('panel.hydrationNutrition.duplicatedToast', 'Meal duplicated'), 'success');
          }
        }
        refresh();
        return;
      }
      // Adopt a bundled recommendation into the library. Same store call as
      // Duplicate, but the NAME is kept: this is the user saving a meal they
      // did not write, not copying one they did.
      var saveCopyBtn = target.closest('[data-hnp-save-copy]');
      if (saveCopyBtn) {
        var saveSrc = _mealById(saveCopyBtn.getAttribute('data-hnp-save-copy'));
        var savedCopy = _duplicateMeal(saveSrc, { asIs: true });
        if (savedCopy) {
          _selectedMealId = savedCopy.id;
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('✓ ' + _t('panel.hydrationNutrition.savedToMyMeals', 'Saved to My meals'), 'success');
          }
        }
        refresh();
        return;
      }
      // The source mode's own way out: when a mode hides every idea the plan
      // offers this button, so the empty state is never a dead end.
      if (target.closest('[data-hnp-mode-reset]')) {
        _setMode('blend', slotEl);
        return;
      }
      // The fit switch's own way out (a meal time holding only over-target
      // meals offers the tap instead of naming a switch above the list).
      if (target.closest('[data-hnp-fit-reset]')) {
        _setPlanToggle('fitOnly', slotEl);
        return;
      }
      // "Don't recommend this" — stored, so it survives the reload, and
      // reversible through the note that appears under the lists.
      var dismissBtn = target.closest('[data-hnp-dismiss]');
      if (dismissBtn) {
        var dismissStore = _meals();
        var dismissId = dismissBtn.getAttribute('data-hnp-dismiss');
        if (dismissStore && typeof dismissStore.setDismissed === 'function') {
          withStore(function () { dismissStore.setDismissed(dismissId, true); });
        }
        refresh();
        return;
      }
      if (target.closest('[data-hnp-restore-hidden]')) {
        var restoreStore = _meals();
        if (restoreStore && typeof restoreStore.restoreDismissed === 'function') {
          withStore(function () { restoreStore.restoreDismissed(); });
        }
        refresh();
        return;
      }
      // ── The shopping card's own controls ────────────────────────────────
      // How the list is ordered and laid out. Both are VIEW state: nothing here
      // writes a trip, a pick or a shelf.
      // The log's own view menu (group by, layout, copy, clear) — the shopping
      // list's shape, applied to the day's log.
      var logGroupBtn = target.closest('[data-hnp-log-groupby]');
      if (logGroupBtn) {
        var nextLogGroup = logGroupBtn.getAttribute('data-hnp-log-groupby') === 'day' ? 'day' : 'category';
        _closeMoreMenus();
        if (nextLogGroup !== _logGroupBy) { _logGroupBy = _writePref('logGroup', nextLogGroup); refresh(); }
        return;
      }
      // The List / Grid choice — ONE handler for the three menus (Meals, Log,
      // Shop), because it is ONE setting: a press on any tab lays all three out
      // that way and persists the choice (user request: "it applies to the 3
      // tabs"). Writing through `_writeViewMode` is what makes the choice
      // survive the panel closing.
      var viewBtn = target.closest('[data-hnp-view]');
      if (viewBtn) {
        var nextView = viewBtn.getAttribute('data-hnp-view') === 'grid' ? 'grid' : 'list';
        _closeMoreMenus();
        if (nextView !== _viewMode) { _writeViewMode(nextView); refresh(); }
        return;
      }
      if (target.closest('[data-hnp-log-copy]')) {
        _closeMoreMenus();
        var logCopyDate = _consumeDateIso();
        var logCopyStore = _consumeStore();
        var logCopyState = logCopyStore ? (logCopyStore.getConsumption(logCopyDate) || {}) : {};
        var logCopyBody = (_consumeItems(logCopyDate) || []).map(function (it) {
          return (logCopyState[it.name] === true ? '☑ ' : '☐ ') + it.name;
        }).join('\n');
        _copyText(logCopyBody).then(function (ok) {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(ok ? '✓ ' + _t('panel.hydrationNutrition.logCopied', 'Log copied')
              : _t('panel.hydrationNutrition.logCopyFailed', 'Could not copy the log.'), ok ? 'success' : 'warning');
          }
        });
        return;
      }
      if (target.closest('[data-hnp-log-reset]')) {
        _closeMoreMenus();
        var logResetStore = _consumeStore();
        var logResetDate = _consumeDateIso();
        if (logResetStore) {
          // `setConsumptionState` takes the WHOLE document (one date -> map, the
          // same shape `getConsumptionState` returns), so the day is emptied IN
          // that document rather than through a second argument the store does
          // not accept.
          var resetDoc = null;
          try {
            if (typeof logResetStore.getConsumptionState === 'function') resetDoc = logResetStore.getConsumptionState() || {};
          } catch (_) { resetDoc = null; }
          if (resetDoc && typeof logResetStore.setConsumptionState === 'function') {
            resetDoc[logResetDate] = {};
            try { logResetStore.setConsumptionState(resetDoc); } catch (_) { /* the store owns the write */ }
          } else if (typeof logResetStore.toggleConsumption === 'function') {
            var resetState = {};
            try { resetState = logResetStore.getConsumption(logResetDate) || {}; } catch (_) { resetState = {}; }
            for (var resetName in resetState) {
              if (!Object.prototype.hasOwnProperty.call(resetState, resetName)) continue;
              if (resetState[resetName] !== true) continue;
              try { logResetStore.toggleConsumption(logResetDate, resetName); } catch (_) { /* best-effort */ }
            }
          }
        }
        refresh();
        return;
      }
      var shopGroupBtn = target.closest('[data-hnp-shop-groupby]');
      if (shopGroupBtn) {
        var nextGrouping = shopGroupBtn.getAttribute('data-hnp-shop-groupby') === 'meal' ? 'meal' : 'aisle';
        _closeMoreMenus();
        if (nextGrouping !== _shopGroupBy) { _shopGroupBy = _writePref('shopGroup', nextGrouping); refresh(); }
        return;
      }
      // (The shopping menu's View pair is the SAME press the one handler above
      // reads: all three menus emit `data-hnp-view`.)
      if (target.closest('[data-hnp-shop-import]')) {
        _closeMoreMenus();
        var shopFile = slotEl.querySelector('[data-hnp-shop-file]');
        if (shopFile && typeof shopFile.click === 'function') shopFile.click();
        return;
      }

      // Shopping list bulk actions. All of them are list-level, so each one
      // dismisses the menu it was chosen from.
      if (target.closest('[data-hnp-copy-list]')) {
        _closeMoreMenus();
        var copyStore = _meals();
        var copyChosen = copyStore ? copyStore.getSelection(tripKey) : {};
        var copyPantry = copyStore ? copyStore.getPantry(tripKey) : {};
        // What is copied is the LIST, not the current view: a ticked line is
        // what the reader will find in the bag, so it is marked, not dropped.
        var copyItems = _shopItems(copyChosen);
        var copyBody = copyItems.map(function (it) {
          return (copyPantry[it.key] ? '☑ ' : '☐ ') + it.label + (it.meal ? ' — ' + it.meal : '');
        }).join('\n');
        _copyText(copyBody).then(function (ok) {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(ok ? '✓ ' + _t('panel.hydrationNutrition.copiedToast', 'Shopping list copied')
              : _t('panel.hydrationNutrition.copyFailed', 'Could not copy the list.'), ok ? 'success' : 'warning');
          }
        });
        return;
      }
      if (target.closest('[data-hnp-export-list]')) {
        _closeMoreMenus();
        var expStore = _meals();
        var expChosen = expStore ? expStore.getSelection(tripKey) : {};
        var expPantry = expStore ? expStore.getPantry(tripKey) : {};
        var rowsCsv = [['item', 'for meal', 'status']];
        _shopItems(expChosen).forEach(function (it) {
          // Two states, because the app has two: in the cupboard, or still to buy.
          rowsCsv.push([it.label, it.meal, expPantry[it.key] ? 'owned' : 'to buy']);
        });
        var csv = rowsCsv.map(function (r) {
          return r.map(function (cell) { return '"' + String(cell || '').replace(/"/g, '""') + '"'; }).join(',');
        }).join('\n');
        _downloadText('shopping-list.csv', csv, 'text/csv;charset=utf-8');
        return;
      }
      if (target.closest('[data-hnp-reset-shop]')) {
        _closeMoreMenus();
        var resetStore = _meals();
        if (!resetStore) return;
        var resetChosen = resetStore.getSelection(tripKey);
        // "Start the list over" means "I am doing this shop again": every item
        // goes back on the list, so the shelf is cleared for this trip's items.
        var resetPantry = resetStore.getPantry(tripKey) || {};
        withStore(function () {
          _shopItems(resetChosen).forEach(function (it) {
            if (resetPantry[it.key]) resetStore.setPantryItem(tripKey, it.key, false);
          });
        });
        refresh();
        return;
      }
      if (target.closest('[data-hnp-buy-all]')) {
        _closeMoreMenus();
        var allStore = _meals();
        if (!allStore) return;
        var allChosen = allStore.getSelection(tripKey);
        var allPantry = allStore.getPantry(tripKey) || {};
        // The rows are re-derived from the store, never carried in the
        // attribute: the list is derived state, and a list of keys in the
        // markup would be a second copy that can disagree with the card the
        // user is looking at. The count is taken BEFORE the write so the toast
        // can state what actually moved.
        var allMoved = 0;
        withStore(function () {
          _shopItems(allChosen).forEach(function (it) {
            if (!it || !it.key || allPantry[it.key]) return;
            // Bought everything on the list: that IS the shelf, not a second
            // "ticked" state beside it.
            if (allStore.setPantryItem(tripKey, it.key, true)) allMoved++;
          });
        });
        // The control sits in the "To buy" column now, above rows that vanish
        // when it runs: without a word of confirmation the whole list emptying
        // at once reads as a glitch (user request: the bulk action in the
        // column, where the rows it moves are).
        if (allMoved && typeof window.globalShowToast === 'function') {
          window.globalShowToast(_t('panel.hydrationNutrition.shopOwnAllToast', '{n} items moved to “I have it”.')
            .replace('{n}', String(allMoved)), 'success');
        }
        refresh();
        return;
      }
      // Library export — CSV, always (user request: "always export to csv"). The
      // store keeps the record; this writes the spreadsheet columns the importer
      // reads back, so an export is a backup the panel can actually restore.
      if (target.closest('[data-hnp-export-meals]')) {
        _closeMoreMenus();
        var libStore = _meals();
        var mine = libStore && typeof libStore.listUserMeals === 'function' ? libStore.listUserMeals() : [];
        if (!mine.length) {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('panel.hydrationNutrition.exportMealsEmpty', 'You have no meals of your own to export yet.'), 'warning');
          }
          return;
        }
        _downloadText('my-meals.csv', _mealsCsv(mine), 'text/csv;charset=utf-8');
        return;
      }
      // THIS trip's picks in the library's own shape, so the file the panel
      // writes is the file the panel reads: a trip's meals can be carried to
      // another trip (or another device) without dragging the whole library.
      if (target.closest('[data-hnp-export-trip-meals]')) {
        _closeMoreMenus();
        var tripExportStore = _meals();
        var tripPicks = tripExportStore ? (tripExportStore.getSelection(tripKey) || {}) : {};
        var tripIds = Object.keys(tripPicks);
        if (!tripIds.length) {
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_t('panel.hydrationNutrition.exportTripEmpty', 'This trip has no meals picked yet.'), 'warning');
          }
          return;
        }
        var tripMeals = [];
        for (var ti = 0; ti < tripIds.length; ti++) {
          var tripMeal = _mealById(tripIds[ti]);
          if (tripMeal) tripMeals.push(tripMeal);
        }
        _downloadText('this-trips-meals.csv', _mealsCsv(tripMeals), 'text/csv;charset=utf-8');
        return;
      }
      if (target.closest('[data-hnp-import-meals]')) {
        _closeMoreMenus();
        var fileInput = slotEl.querySelector('[data-hnp-meal-file]');
        if (fileInput && typeof fileInput.click === 'function') fileInput.click();
        return;
      }
      if (target.closest('[data-hnp-export-list-pdf]')) {
        _closeMoreMenus();
        var pdfStore = _meals();
        _printShopList(tripKey,
          pdfStore ? (pdfStore.getSelection(tripKey) || {}) : {},
          pdfStore ? (pdfStore.getPantry(tripKey) || {}) : {});
        return;
      }
      // The journey's Print stage: the whole trip on one sheet (meals +
      // recipes, the pack's verdict, the shopping split and every logged day).
      var tripReportBtn = target.closest ? target.closest('[data-hnp-trip-report]') : null;
      if (tripReportBtn) {
        // The Print stage's tick follows the act, not the intent: set it after
        // the sheet is asked for, then repaint the rail so the tick appears
        // without a second navigation.
        _printTripReport(tripKey);
        _journeyPrinted = true;
        _markPrintStageDone(tripReportBtn);
        return;
      }
      // The same sheet, plus the meals and consumables the trip carries and
      // whether each is packed — the page you take to the shop AND to the pack.
      if (target.closest('[data-hnp-export-trip-list-pdf]')) {
        _closeMoreMenus();
        var tripListStore = _meals();
        _printShopList(tripKey,
          tripListStore ? (tripListStore.getSelection(tripKey) || {}) : {},
          tripListStore ? (tripListStore.getPantry(tripKey) || {}) : {},
          { packed: true });
        return;
      }
      // ── Consumption: a row's own doors ─────────────────────────────────────
      // A meal row carries two: the recipe (›) and the step-by-step (👣). Each
      // sets the view it promises BEFORE opening, so the pane never lands on the
      // reading the user did not press (the view is remembered across meals).
      // The log row's 📝: the same pane, opened on its Notes reading.
      var notesTap = target.closest ? target.closest('[data-hnp-consume-notes]') : null;
      if (notesTap) {
        var notesMealName = notesTap.getAttribute('data-hnp-consume-notes');
        if (notesMealName) {
          _detailView = 'notes';
          _openMealDetailByName(notesMealName);
          return;
        }
      }
      var cookTap = target.closest('[data-hnp-consume-cook]');
      if (cookTap) {
        var cookMealName = cookTap.getAttribute('data-hnp-consume-cook');
        if (cookMealName) {
          _detailView = 'cook';
          _openMealDetailByName(cookMealName);
          return;
        }
      }
      var mealTap = target.closest('[data-hnp-consume-meal]');
      if (mealTap) {
        var mealName = mealTap.getAttribute('data-hnp-consume-meal');
        if (mealName) {
          _detailView = 'view';
          _openMealDetailByName(mealName);
          return;
        }
      }
      // A pack row has no recipe: its door is the gear pack, where the amount
      // the engine derived for this trip is the row the walker can adjust/pack.
      var packTap = target.closest('[data-hnp-consume-pack]');
      if (packTap) {
        try {
          if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function'
            && window.globalShowPanel('gear-checklist', { tool: true, opener: packTap })) return;
        } catch (_) { /* fall through to the toast */ }
        if (typeof window !== 'undefined' && typeof window.globalShowToast === 'function') {
          try {
            window.globalShowToast(_t('panel.hydrationNutrition.consumePackToast', 'Gear pack'),
              _t('panel.hydrationNutrition.consumePackToastSub', 'Open the Gear Pack from the sidebar to see this row.'));
          } catch (_) { /* no toast seam */ }
        }
        return;
      }
      // ── Consumption: the WHOLE DAY in one tap ────────────────────────────
      // The hero's Mark all / Clear all (user request: "we need a mark them
      // all"). Spans every category, so the four group boxes are a shortcut
      // for one category and this is the shortcut for the day. One write, one
      // announcement: the day map is composed and handed to the store's
      // `setConsumptionState`, so a 30-item day is a single persist rather than
      // thirty (each `toggleConsumption` writes + dispatches on its own).
      var dayAllBtn = target.closest('[data-hnp-consume-all-day]');
      if (dayAllBtn) {
        var dayAllDate = _consumeDateIso();
        var dayAllStore = _consumeStore();
        if (dayAllStore) {
          var dayAllGrouped = _consumeGroupedItems(dayAllDate);
          var dayAllItems = [];
          for (var dg in dayAllGrouped) {
            if (!Object.prototype.hasOwnProperty.call(dayAllGrouped, dg)) continue;
            var dgItems = dayAllGrouped[dg] || [];
            for (var dgi = 0; dgi < dgItems.length; dgi++) dayAllItems.push(dgItems[dgi]);
          }
          var dayAllState = dayAllStore.getConsumption(dayAllDate) || {};
          var dayAllDone = dayAllItems.length > 0;
          for (var dgn = 0; dgn < dayAllItems.length; dgn++) {
            if (!_consumeItemIsDone(dayAllState, dayAllItems[dgn])) dayAllDone = false;
          }
        var dayWant = !dayAllDone;
        // ONE writer for the whole day: this hero control and the foot's Log
        // pair both come through `_bulkDayConsumed`, so the two bulk gestures
        // cannot compose different maps (and a 30-item day stays ONE persist).
        _bulkDayConsumed(dayWant);
          // A tap that cannot be persisted must SAY so: a control that silently
          // does nothing is indistinguishable from a broken one.
          var dayAfter = dayAllStore.getConsumption(dayAllDate) || {};
          var dayLanded = dayAllItems.length > 0;
          for (var dcl = 0; dcl < dayAllItems.length; dcl++) {
            if (_consumeItemIsDone(dayAfter, dayAllItems[dcl]) !== dayWant) dayLanded = false;
          }
          if (!dayLanded && typeof window.globalShowToast === 'function') {
            try { window.globalShowToast(_t('panel.hydrationNutrition.consumeSaveFailed', 'Could not save the log — storage is unavailable in this browser.'), 'warning'); } catch (_) {}
          }
          refresh();
        }
        return;
      }
      // ── Consumption: a whole category in one tap ─────────────────────────
      // The ✓/↺ in a group's header marks every row in that group, or clears
      // them once the group is complete. It toggles only the rows that still
      // disagree with the target state, so a half-logged group gains its
      // missing rows rather than flipping the logged ones back off.
      var groupBtn = target.closest('[data-hnp-consume-all]');
      if (groupBtn) {
        var groupKey = groupBtn.getAttribute('data-hnp-consume-all');
        var groupDate = _consumeDateIso();
        var groupStore = _consumeStore();
        if (groupKey && groupStore) {
          var groupItems = _consumeGroupedItems(groupDate)[groupKey] || [];
          var groupState = groupStore.getConsumption(groupDate) || {};
          var groupDone = groupItems.length > 0;
          for (var gi = 0; gi < groupItems.length; gi++) {
            if (!_consumeItemIsDone(groupState, groupItems[gi])) groupDone = false;
          }
          var want = !groupDone;
          for (var gj = 0; gj < groupItems.length; gj++) {
            if (_consumeItemIsDone(groupState, groupItems[gj]) !== want) {
              var gName = String(groupItems[gj].name || '');
              var gQty = _consumeItemQty(groupItems[gj]);
              if (typeof groupStore.setConsumption === 'function') {
                groupStore.setConsumption(groupDate, gName, want);
                for (var guk = 1; guk <= gQty; guk++) groupStore.setConsumption(groupDate, gName + '::__u' + guk, false);
              } else {
                groupStore.toggleConsumption(groupDate, gName);
              }
            }
          }
          refresh();
        }
        return;
      }
      // ── Consumption toggles (on-trip phase) ──────────────────────────────
      // Each toggle writes the item's consumed boolean for the current day
      // through the HNP Consumption Store, which dispatches
      // `td:hnp-consumption-changed` so every surface re-reads.
      var consumeBtn = target.closest('[data-hnp-consume]');
      if (consumeBtn) {
        var attr = consumeBtn.getAttribute('data-hnp-consume');
        if (attr && attr.indexOf('item:') === 0) {
          var itemName = attr.slice('item:'.length);
          var dateISO = _consumeDateIso();
          var store = _consumeStore();
          if (store) {
            var wasOn = (store.getConsumption(dateISO) || {})[itemName] === true;
            store.toggleConsumption(dateISO, itemName);
            // Read back what actually landed: a blocked storage backend makes
            // `toggleConsumption` a no-op, and a checkbox that silently ignores
            // the tap is exactly what "the checkboxes aren't working" looks
            // like. The store is the truth; the tick is only its picture.
            var nowOn = (store.getConsumption(dateISO) || {})[itemName] === true;
            if (nowOn === wasOn && typeof window.globalShowToast === 'function') {
              try { window.globalShowToast(_t('panel.hydrationNutrition.consumeSaveFailed', 'Could not save the log — storage is unavailable in this browser.'), 'warning'); } catch (_) {}
            }
          }
          refresh();
        }
        if (attr && attr.indexOf('u:') === 0) {
          var rest = attr.slice(2);
          var p1 = rest.indexOf(':');
          var p2 = rest.indexOf(':', p1 + 1);
          var idx = parseInt(rest.slice(0, p1), 10);
          var qn = parseInt(rest.slice(p1 + 1, p2), 10);
          var itemNameU = rest.slice(p2 + 1);
          var dateISOU = _consumeDateIso();
          var storeU = _consumeStore();
          if (storeU && itemNameU && idx > 0 && qn > 1) {
            var dayState = storeU.getConsumption(dateISOU) || {};
            var legacyAll = dayState[itemNameU] === true;
            var wasDone = legacyAll || dayState[itemNameU + '::__u' + idx] === true;
            var nextDone = !wasDone;
            if (typeof storeU.setConsumption === 'function') {
              if (legacyAll) {
                for (var ei = 1; ei <= qn; ei++) storeU.setConsumption(dateISOU, itemNameU + '::__u' + ei, true);
                storeU.setConsumption(dateISOU, itemNameU, false);
              }
              storeU.setConsumption(dateISOU, itemNameU + '::__u' + idx, nextDone);
              var dayAfterU = storeU.getConsumption(dateISOU) || {};
              var allNow = true;
              for (var ai = 1; ai <= qn; ai++) { if (dayAfterU[itemNameU + '::__u' + ai] !== true) { allNow = false; break; } }
              storeU.setConsumption(dateISOU, itemNameU, allNow);
              if (allNow) { for (var ci = 1; ci <= qn; ci++) storeU.setConsumption(dateISOU, itemNameU + '::__u' + ci, false); }
            } else {
              storeU.toggleConsumption(dateISOU, itemNameU);
            }
          }
          refresh();
        }
        return;
      }
      // Date nav: prev / next day. Each day is independent in the store.
      // The meal row's 🛒 is a door into the shopping list it measures (user
      // request: "tapping here should open the shopping list tab").
      var openShopTap = target.closest ? target.closest('[data-hnp-open-shop]') : null;
      if (openShopTap) { applyTab('shop'); return; }
      var dateNavBtn = target.closest('[data-hnp-consume-date]');
      if (dateNavBtn) {
        var dir = dateNavBtn.getAttribute('data-hnp-consume-date');
        // A day ROW in the trip view names the date it opens, so one press
        // lands on that day instead of stepping to a neighbour.
        if (dir && /^\d{4}-\d{2}-\d{2}$/.test(dir)) {
          _consumeDate = dir;
          refresh();
          return;
        }
        var cur = _consumeDateIso();
        var d = new Date(cur + 'T00:00:00');
        if (dir === 'prev') d.setDate(d.getDate() - 1);
        else if (dir === 'next') d.setDate(d.getDate() + 1);
        else return;
        var y = d.getFullYear();
        var m = String(d.getMonth() + 1).padStart(2, '0');
        var day = String(d.getDate()).padStart(2, '0');
        _consumeDate = y + '-' + m + '-' + day;
        refresh();
        return;
      }
      // PDF export of the consumption log: per-day consumed vs not consumed.
      if (target.closest('[data-hnp-export-consumption-pdf]')) {
        _closeMoreMenus();
        _printConsumptionPdf(tripKey);
        return;
      }

      // The simulator's controls are TWO controls: a PILL opens the picker
      // that holds the choices, and an OPTION in that picker picks one. The
      // pill is a sibling of its picker, never inside it, so the two lookups
      // cannot both match the same click.
      var simPillBtn = target.closest('[data-hnp-pill]');
      if (simPillBtn) {
        _toggleSimPicker(slotEl, simPillBtn.getAttribute('data-hnp-pill'));
        return;
      }
      // A scenario input, not a trip edit. Re-derive in place; nothing is
      // written, so the card can be changed freely.
      var simBtn = target.closest('[data-hnp-sim]');
      if (simBtn) {
        var simKey = simBtn.getAttribute('data-hnp-sim');
        var simVal = String(simBtn.getAttribute('data-hnp-sim-value') || '');
        // Each pill writes ONE axis into the shared patch; the service merges
        // it, bounds it (1–7 days, 1–4 people) and announces the change, so
        // the compact card and every other reader follow this tap.
        if (simKey === 'days') _writeSim({ resupplyDays: Number(simVal) || 2 });
        // A people count CLEARS the pet: the options are alternatives, and a
        // pet left over from the animal case would keep adding water and food
        // the picker no longer shows.
        else if (simKey === 'people') _writeSim({ partySize: Number(simVal) || 1, petCount: 0 });
        else if (simKey === 'crew') _writeSim({ partySize: 1, petCount: 1 });
        else if (simKey === 'temp' && simVal) _writeSim({ temperature: simVal });
        else if (simKey === 'activity' && simVal) _writeSim({ activity: simVal });
        // Re-read the shared answer before painting: the patch is the truth, the
        // projection is only the label.
        _syncSim();
        // The picker is a dialog: taking an option dismisses it.
        _closeSimPickers(slotEl);
        refresh();
        return;
      }

      var planNow = _planResult();
      // Auto-fill reads the plan through the same `planNow` the slot controls
      // use, so it is dispatched AFTER the result is in hand.
      var autoFillBtn = target.closest('[data-hnp-autofill]');
      if (autoFillBtn && !autoFillBtn.disabled) {
        var filled = 0;
        withStore(function () { filled = _autoFill(planNow && planNow.plan); });
        // A fill WRITES the trip's picks, so the pack's rows follow it in the
        // same press: every pick is re-weighed, and under AUTO (the plan owns
        // the list) the meals it just added join the checklist too. Without
        // that, the card said "5 meals" while the gear list still carried the
        // two from before (user: "if the user clicks on autofill when in auto
        // mode, we need to make sure we unpack and pack the elements correctly.
        // so it is not out of sync, same if we click on reset").
        try {
          Object.keys(_chosenNow()).forEach(function (fillId) { _syncPackWeight(fillId); });
          _syncPackNow();
        } catch (_) { /* no pack on this surface → nothing to sync */ }
        // Filling the day is the plan taking over the trip, so the amounts go
        // back to its recommendation too (user request: "Auto-fill … should
        // reset the water, electrolites etc to the recommendation"): a tuned
        // Water Carry left over from a hand-made day is not this fill's answer.
        _packAdjust = { water: null, food: null, tabs: null, petWater: null, petFood: null };
        _writeAdjust();
        // A DISTINCT sound for a distinct act (user request): a fill writes the
        // trip's whole day, so it should not sound like a saved field.
        // `playSound` IS the master switch — a muted user hears nothing.
        if (filled > 0) {
          try {
            if (window.NotificationCenter && typeof window.NotificationCenter.playSound === 'function') {
              window.NotificationCenter.playSound('create');
            }
          } catch (_) { /* no audio in this host */ }
        }
        if (typeof window.globalShowToast === 'function') {
          if (filled > 0) {
            var toastWhere = _dashboardSurface() ? 'Sim' : '';
            window.globalShowToast('✓ ' + (filled === 1
              ? _t('panel.hydrationNutrition.autoFillOne' + toastWhere, 'Added 1 meal to this trip')
              : _t('panel.hydrationNutrition.autoFillMany' + toastWhere, 'Added {n} meals to this trip').replace('{n}', String(filled))), 'success');
          } else {
            // Nothing was added — and the count alone cannot say why. TWO
            // different states land here: every meal time is already filled,
            // or there was no candidate meal to place at all (an empty library,
            // or every idea hidden/blocked by the current mode). The second one
            // used to be told "every meal time already has a meal", which reads
            // as a completed day over an empty one (user report 2026-11: "I
            // click on autofill and there were no meals available").
            var anyIdea = true;
            try {
              var planSlots = (planNow && planNow.plan && planNow.plan.slots) || [];
              anyIdea = false;
              for (var psi = 0; psi < planSlots.length; psi++) {
                if ((((planSlots[psi] || {}).ideas) || []).length) { anyIdea = true; break; }
              }
            } catch (_) { anyIdea = true; }
            window.globalShowToast(anyIdea
              ? _t('panel.hydrationNutrition.autoFillNone', 'Every meal time already has its best option.')
              : _t('panel.hydrationNutrition.autoFillNoMeals', 'No meals to add yet — add a meal in the library and auto-fill will place it.'), 'info');
          }
        }
        refresh();
        return;
      }
      // Bulk picks: the slot's best option at the planner's own serving count.
      // "One more" row-by-row is a chore on a five-day trip; this is the same
      // write with a number instead of a 1.
      var addManyBtn = target.closest('[data-hnp-add-many]');
      if (addManyBtn) {
        var manyId = addManyBtn.getAttribute('data-hnp-add-many');
        var manyCount = Math.max(1, Math.round(Number(addManyBtn.getAttribute('data-hnp-count')) || 1));
        var manyStore = _meals();
        withStore(function () {
          manyStore.setSelectionCount(tripKey, manyId, Number(manyStore.getSelection(tripKey)[manyId] || 0) + manyCount);
        });
        _syncPackWeight(manyId);
        refresh();
        return;
      }
      // Multi-day: the pick row's total is one number, so the way to change
      // WHERE those servings land is the row's own split. Both controls write
      // through `setDayServings`, which keeps the trip total equal to the sum —
      // the shopping list, the pack rows and the coverage bar cannot disagree
      // with what the days say.
      var daysToggle = target.closest('[data-hnp-days-toggle]');
      if (daysToggle) {
        var daysToggleId = daysToggle.getAttribute('data-hnp-days-toggle');
        if (_openDaySplit[daysToggleId]) delete _openDaySplit[daysToggleId];
        else if (daysToggleId) _openDaySplit[daysToggleId] = true;
        refresh();
        return;
      }
      var dayStepBtn = target.closest('[data-hnp-day-inc], [data-hnp-day-dec]');
      if (dayStepBtn) {
        var dayStepId = dayStepBtn.getAttribute('data-hnp-day-inc') || dayStepBtn.getAttribute('data-hnp-day-dec');
        var dayStepDay = Math.max(0, Math.round(Number(dayStepBtn.getAttribute('data-hnp-day')) || 0));
        var dayStepDir = dayStepBtn.hasAttribute('data-hnp-day-inc') ? 1 : -1;
        var dayStepStore = _meals();
        var dayStepPlan = _planResult();
        var dayStepDays = Math.max(1, Number(dayStepPlan && dayStepPlan.plan && dayStepPlan.plan.days) || 1);
        if (dayStepId && dayStepStore && typeof dayStepStore.setDayServings === 'function') {
          withStore(function () {
            var counts = dayStepStore.getDayPlan(tripKey, dayStepDays)[dayStepId] || [];
            var next = Math.max(0, (Number(counts[dayStepDay]) || 0) + dayStepDir);
            dayStepStore.setDayServings(tripKey, dayStepId, dayStepDay, next, dayStepDays);
          });
          _syncPackWeight(dayStepId);
          // Stepping the LAST serving off the trip removes the meal, so its
          // checklist row goes with it — the same rule the row's own stepper
          // follows.
          try {
            if (!(Number(dayStepStore.getSelection(tripKey)[dayStepId]) > 0)) {
              var dayStepMeal = _mealById(dayStepId);
              if (dayStepMeal) _removeFromPack(dayStepMeal, { silent: true });
            }
          } catch (_) { /* no pack to sync */ }
          refresh();
        }
        return;
      }
      var addBtn = target.closest('[data-hnp-add]');
      if (addBtn) {
        var addId = addBtn.getAttribute('data-hnp-add');
        var addStore = _meals();
        var cur = addStore ? Number(addStore.getSelection(tripKey)[addId] || 0) : 0;
        withStore(function () { addStore.setSelectionCount(tripKey, addId, cur + 1); });
        _syncPackWeight(addId);
        refresh();
        return;
      }
      var incBtn = target.closest('[data-hnp-inc]');
      if (incBtn) {
        var incId = incBtn.getAttribute('data-hnp-inc');
        var incStore = _meals();
        withStore(function () { incStore.setSelectionCount(tripKey, incId, Number(incStore.getSelection(tripKey)[incId] || 0) + 1); });
        _syncPackWeight(incId);
        refresh();
        return;
      }
      var decBtn = target.closest('[data-hnp-dec]');
      if (decBtn) {
        var decId = decBtn.getAttribute('data-hnp-dec');
        var decStore = _meals();
        var decNext = 0;
        withStore(function () {
          decNext = Math.max(0, Number(decStore.getSelection(tripKey)[decId] || 0) - 1);
          decStore.setSelectionCount(tripKey, decId, decNext);
        });
        _syncPackWeight(decId);
        // Stepping a meal to ZERO removes it from the trip, so its checklist row
        // goes with it (user report: "if I remove this row I still see it in my
        // gear checklist"). Through the pack's own remove seam, which clears the
        // row's ghost/weight too — a meal the trip will not eat must not weigh.
        if (!decNext) {
          try { var decMeal = _mealById(decId); if (decMeal) _removeFromPack(decMeal, { silent: true }); } catch (_) { /* no pack */ }
        }
        refresh();
        return;
      }
      // "Adjust before adding" — the stepper holds the amount the user chose;
      // the checklist is written only by the Add button beside it (or by AUTO),
      // so a half-tuned figure never lands in the pack. Bounds match the
      // planner's: a row cannot be stepped below a positive amount, and the tabs
      // row is whole tabs.
      var adjBtn = target.closest ? target.closest('[data-hnp-adj][data-hnp-adj-dir]') : null;
      if (adjBtn) {
        var adjKey = adjBtn.getAttribute('data-hnp-adj');
        var adjDir = Number(adjBtn.getAttribute('data-hnp-adj-dir')) || 0;
        // ONE step implementation, shared with the checklist row's own stepper
        // (see `_applyAdjustStep`): the amount has two homes and they must agree.
        if (_applyAdjustStep(adjKey, adjDir)) refresh();
        return;
      }
      // The carry advisory's ONE control: open the route card, which OWNS
      // resupply tagging (`js/waypoint-checkins.mjs` is its store). Same
      // canonical opener the route widget's own expand control uses, with a
      // direct mount as the pre-load fallback — this panel must not become a
      // second place to tag stops.
      var resupplyBtn = target.closest ? target.closest('[data-hnp-resupply-route]') : null;
      if (resupplyBtn) {
        var openedRoute = false;
        try {
          if (typeof window.globalOpenWidgetFullPanel === 'function') {
            openedRoute = !!window.globalOpenWidgetFullPanel('TripRoute');
          }
        } catch (_) { openedRoute = false; }
        if (!openedRoute) {
          try {
            if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
              window.globalRightInspector.mountPanel('TripRouteFull');
            }
          } catch (_) { /* no route surface on this page */ }
        }
        return;
      }
      // Open the gear checklist this strip is a verdict about. Same destination
      // the full planner's CTA opens (`gear-checklist`), with the opener handed
      // over so the panel can put focus back where the press came from.
      var openPackBtn = target.closest ? target.closest('[data-hnp-open-pack]') : null;
      if (openPackBtn) {
        // The checklist is a PANEL on the Active Trip and a WIDGET on the
        // dashboard. `globalShowPanel('gear-checklist')` only resolves the
        // former, so on the dashboard it warned "panel not registered" and the
        // button did nothing (user report: "Open checklist doesn't seem to
        // work"). The deployed branch keeps its panel; the dashboard opens the
        // widget's Full variant, which is where the checklist lives there.
        var onActiveTrip = false;
        try { onActiveTrip = !!(window.globalShellMode && window.globalShellMode.currentMode === 'deployed'); } catch (_) {}
        if (!onActiveTrip) {
          try {
            if (typeof window.globalOpenWidgetFullPanel === 'function') {
              window.__atHeroToolOpener = openPackBtn;
              if (window.globalOpenWidgetFullPanel('GearPack', { surface: 'dashboard' })) return;
            }
          } catch (_) { /* fall through to the panel routes */ }
        }
        try {
          if (typeof window.globalShowPanel === 'function') {
            window.__atHeroToolOpener = openPackBtn;
            // NO `noModal` here, deliberately: on the Active Trip that flag is
            // what demotes the gear-checklist route to the side companion, and
            // this press must reach the FULL edit modal (user request: "it
            // should show the gear pack full modal").
            window.globalShowPanel('gear-checklist', { tool: true, opener: openPackBtn });
            return;
          }
        } catch (_) {}
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('gear-checklist');
            return;
          }
        } catch (_) {}
        try { if (typeof window.globalShowPanel === 'function') window.globalShowPanel('gear'); } catch (_) {}
        return;
      }
      // ── The gear foot (rendered on the Active Trip only) ────────────────
      // Three presses, three canonical seams, no write of this panel's own: the
      // bulk pair are the pack's `packAll` / `unpackAll` (the same writes the
      // gear weight card and the Edit Pack footer make, so the plan's own meal
      // rows travel with them), and the confirm is `globalFinishPacking` — the
      // one action the AT hero's CTA and the pack's Confirm call.
      // ── The foot's per-tab bulk pair (Shopping and Log tabs) ──────────────
      // The same two buttons, measuring the tab they are on (user request: "if
      // shopping list tab we could say mark all as bought etc. in Log mode we
      // could say mark all as consumed"). Two seams only, and both are the ones
      // the rows themselves write: the pantry flag a shopping row toggles, and
      // the day's log a Log row toggles. Rows already in the asked-for state are
      // skipped, so a press never rewrites what is already right.
      var gfBulkBtn = target.closest ? target.closest('[data-hnp-gf-bulk]') : null;
      if (gfBulkBtn) {
        if (gfBulkBtn.disabled) return;
        var gfWhat = gfBulkBtn.getAttribute('data-hnp-gf-bulk');
        var gfMoved = 0;
        var gfToast = '';
        if (gfWhat === 'buy' || gfWhat === 'unbuy') {
          gfMoved = _bulkShopOwned(gfWhat === 'buy');
          gfToast = gfWhat === 'buy'
            ? _t('panel.hydrationNutrition.shopOwnAllToast', '{n} items moved to “I have it”.')
            : _t('panel.hydrationNutrition.shopPutBackAllToast', '{n} item(s) back on the list.');
        } else if (gfWhat === 'consume' || gfWhat === 'unconsume') {
          gfMoved = _bulkDayConsumed(gfWhat === 'consume');
          gfToast = gfWhat === 'consume'
            ? _t('panel.hydrationNutrition.footConsumedToast', '{n} item(s) logged today.')
            : _t('panel.hydrationNutrition.footClearedToast', '{n} item(s) un-logged.');
        }
        // The press reports what it CHANGED: a bulk write that says nothing
        // reads exactly like a dead button.
        if (gfMoved && gfToast && typeof window.globalShowToast === 'function') {
          try { window.globalShowToast(gfToast.replace('{n}', String(gfMoved)), 'success'); } catch (_) { /* no toast seam */ }
        }
        refresh();
        return;
      }
      var gearConfirmBtn = target.closest ? target.closest('[data-hnp-gear-confirm]') : null;
      if (gearConfirmBtn) {
        // The pack is OPTIONAL: an empty one confirms exactly like a full one,
        // which is why this asks no "is anything packed" question first.
        //
        // MEALS ONLY on the Meals tab (user request: "this should only confirm
        // the Meals & Hidratation. but not the gear"): it writes the plan's own
        // flag through the view's seam and never sets `packedComplete`, so the
        // gear review the user has not done stays owed. Shopping and Log keep
        // the pack's confirm — that press is labelled for the gear.
        if ((_activeTab || 'plan') === 'plan') {
          // The pack's verdict is read BEFORE the plan is confirmed: this press is
          // the moment the reader learns whether a gear review is still owed, and
          // the hand-off below depends on that answer rather than on the repaint
          // that follows the write.
          var gearReviewed = false;
          try {
            var cSeam = _gearSeam();
            var cState = (cSeam && typeof cSeam.confirmState === 'function') ? cSeam.confirmState() : null;
            gearReviewed = !!(cState && cState.packedComplete === true);
          } catch (_) { gearReviewed = false; }
          if (typeof window.globalConfirmMeals === 'function') {
            try { window.globalConfirmMeals(); } catch (_) { /* the view owns the write */ }
          }
          // ONE gesture, two surfaces (user request: "if the gear pack is still
          // not confirmed … it should close the hidratation and nutrition full
          // panel and open the gear pack full panel. if gear pack was confirmed
          // … it should close the full panel"). The plan's confirm always ENDS
          // this surface; while the pack is unreviewed it lands the reader on
          // the checklist that review belongs to instead of dropping them back
          // with the errand still owed.
          // A SECOND press only UPDATES the record: the review hand-off belongs
          // to the first confirmation, and repeating it dropped a reader who had
          // already confirmed into a gear modal they had not asked for (user
          // request: "since the hydration was confirmed, we don't need to show
          // next the gear pack modal"). `aria-pressed` is the button's own
          // statement of the state before this press wrote the flag.
          var wasConfirmedBefore = false;
          try { wasConfirmedBefore = gearConfirmBtn.getAttribute('aria-pressed') === 'true'; } catch (_) { wasConfirmedBefore = false; }
          // CLOSE THIS SURFACE FIRST — before the hand-off, not instead of it.
          //
          // The hand-off used to RETURN here, before the close, so the planner
          // was never unmounted: it stayed mounted behind the gear checklist and
          // slid back into view the moment that panel was closed or the pack
          // confirmed (user report: "when I close the gear checklist panel or
          // confirm the gear pack it shows again the hydration and nutrition
          // planner"). One gesture, two halves — and the first half is "this
          // surface is done", which has to happen whichever branch the press
          // takes.
          //
          // `close()` animates the sheet away, but a planner mounted as a FULL
          // panel keeps its body until the slot is told to unmount — so both are
          // needed (user report: "this should close the meals panel too"). The
          // confirm has already written the plan, so nothing is lost by it.
          var closePlannerSurface = function () {
            // EVERY inspector instance, not just the shell's (user report: the
            // planner came back when the gear checklist was closed). The planner
            // can be hosted by the shell sheet OR by the Active Trip's side
            // column (`#at-canvas-inspector`), and `globalRightInspector` only
            // owns the first — so closing it left the planner mounted in the AT
            // column, which the gear sheet then covered and closing it revealed.
            var inspects = [];
            try {
              var w = (typeof window !== 'undefined') ? window : null;
              if (w && w.globalRightInspector) inspects.push(w.globalRightInspector);
              if (w && w.atRightInspector) inspects.push(w.atRightInspector);
              if (w) {
                for (var ik in w) {
                  if (!Object.prototype.hasOwnProperty.call(w, ik)) continue;
                  if (ik.toLowerCase().indexOf('inspector') === -1) continue;
                  var cand = null;
                  try { cand = w[ik]; } catch (_) { continue; }
                  if (!cand || typeof cand !== 'object' || typeof cand.close !== 'function') continue;
                  if (inspects.indexOf(cand) === -1) inspects.push(cand);
                }
              }
            } catch (_) { /* no window — nothing to close */ }
            for (var ii = 0; ii < inspects.length; ii++) {
              try { if (typeof inspects[ii].close === 'function') inspects[ii].close(); } catch (_) { /* guarded */ }
              try { if (typeof inspects[ii].unmountCurrent === 'function') inspects[ii].unmountCurrent(); } catch (_) { /* guarded */ }
            }
            // The DOM is the last word: a planner root still standing in any
            // shell container would be revealed by the next surface that
            // closes, so the transient sheets carrying it are dismissed and a
            // bare root (the AT side column) is removed itself.
            try {
              if (typeof document !== 'undefined' && document.querySelectorAll) {
                var roots = document.querySelectorAll('[data-hnp]');
                for (var ri = 0; ri < roots.length; ri++) {
                  var host = roots[ri].closest
                    ? roots[ri].closest('.rail-sheet-wrapper, .insp-subpanel-overlay, .shared-modal-overlay')
                    : null;
                  var target = host || roots[ri];
                  if (target && target.parentNode) target.parentNode.removeChild(target);
                }
              }
            } catch (_) { /* the shell owns the chrome */ }
          };
          closePlannerSurface();
          // …and only while the checklist is a surface this build offers: with the
          // Gear Manager off the hand-off would open a panel for a feature the
          // user disabled (user report 2026-11: "this CTA shouldn't take me to the
          // gear checklist full panel if that plugin is disabled"). The press
          // still confirms the plan and closes this sheet.
          if (!wasConfirmedBefore && !gearReviewed && _packAvailable()
            && typeof window.globalShowPanel === 'function') {
            try {
              if (window.globalShowPanel('gear-checklist', { tool: true })) return;
            } catch (_) { /* fall through to the plain close */ }
          }
          refresh();
          return;
        }
        if (typeof window.globalFinishPacking === 'function') {
          try { window.globalFinishPacking(); } catch (_) { /* the view owns the write */ }
        }
        refresh();
        return;
      }
      // ONE control for "I have this": the pantry. There is no separate bought
      // state to tick against, so the row toggle and the Put back pill are the
      // same write in two directions.
      // EVERY INGREDIENT of the meal in one press — the recipe's version of the
      // column-wide ✓/↺ (user request: "so a meal can be stocked in one press").
      // Direction is read from the shelf, not from a stale attribute: if every
      // line is already in the cupboard the press puts them back, otherwise it
      // stocks them. Each write is the one its own line makes.
      var ingAllBtn = target.closest ? target.closest('[data-hnp-ing-all]') : null;
      if (ingAllBtn) {
        var ingAllMeal = _mealById(ingAllBtn.getAttribute('data-hnp-ing-all'));
        var ingAllStore = _meals();
        if (ingAllMeal && ingAllStore && typeof ingAllStore.setPantryItem === 'function') {
          var ingAllLines = _mealIngredients(ingAllMeal) || [];
          var ingAllPantry = {};
          try { ingAllPantry = ingAllStore.getPantry(tripKey) || {}; } catch (_) { ingAllPantry = {}; }
          var ingKeyOf = function (line) {
            try { return ingAllStore.normalizeItemKey(line) || ''; } catch (_) { return String(line || '').toLowerCase(); }
          };
          var ingAllHave = ingAllLines.length > 0;
          for (var ian = 0; ian < ingAllLines.length; ian++) {
            var ianKey = ingKeyOf(ingAllLines[ian]);
            if (!ianKey || ingAllPantry[ianKey] !== true) { ingAllHave = false; break; }
          }
          var ingAllNext = !ingAllHave;
          withStore(function () {
            for (var iab = 0; iab < ingAllLines.length; iab++) {
              var iabKey = ingKeyOf(ingAllLines[iab]);
              if (iabKey) ingAllStore.setPantryItem(tripKey, iabKey, ingAllNext);
            }
          });
        }
        refresh();
        return;
      }
      var ingBtn = target.closest('[data-hnp-ing-key]');
      if (ingBtn) {
        var ingKey = ingBtn.getAttribute('data-hnp-ing-key');
        var ingOwned = ingBtn.getAttribute('aria-pressed') === 'true';
        var ingStore = _meals();
        if (ingStore && ingKey) {
          withStore(function () { ingStore.setPantryItem(tripKey, ingKey, !ingOwned); });
        }
        refresh();
        return;
      }
      var ownBtn = target.closest('[data-hnp-own]');
      if (ownBtn) {
        var ownKey = ownBtn.getAttribute('data-hnp-own');
        var isOwned = ownBtn.getAttribute('aria-pressed') === 'true';
        var ownStore = _meals();
        withStore(function () { ownStore.setPantryItem(tripKey, ownKey, !isOwned); });
        refresh();
        return;
      }
      // EVERY ROW OF ONE COLUMN in one press: ✓ on "To buy" owns everything
      // still on it, ↺ on "I have it" puts the owned half back. The shopping
      // list's answer to the Log tab's group toggle (user request), and it
      // writes the SAME pantry flag each row's own control writes.
      var colAllBtn = target.closest ? target.closest('[data-hnp-shop-col-all]') : null;
      if (colAllBtn) {
        // ONE writer for the whole column AND for the foot's Shopping pair
        // (`_bulkShopOwned`), so the two bulk gestures — the head above the rows
        // and the strip under them — cannot write different things. The comment
        // above is the contract it implements.
        _bulkShopOwned(colAllBtn.getAttribute('data-hnp-shop-col-all') === 'buy');
        refresh();
        return;
      }
      // A step that outlived its plan goes back to the plan's own figures
      // without Reset's emptying (see `_usePlanFigures`).
      var planFiguresBtn = target.closest('[data-hnp-plan-figures]');
      if (planFiguresBtn) {
        if (_usePlanFigures() && typeof window.globalShowToast === 'function') {
          window.globalShowToast('✓ ' + _t('panel.hydrationNutrition.planFiguresBack', 'Rows set back to the plan’s amounts'), 'success');
        }
        refresh();
        return;
      }
      var clearBtn = target.closest('[data-hnp-clear]');
      if (clearBtn) {
        var doClear = function () {
          var clearStore = _meals();
          // Read the rows this card owns BEFORE the picks go: which carried rows
          // the plan asks for depends on whether the meals already cover the
          // day's food, and a MEAL row is named after the meal the library is
          // about to forget.
          var clearRows = _hasTrip() ? _carriedRowNames() : [];
          // The meal rows belong to the same reset (user request: "it should
          // unpack all, reset any meals or water or pet food and water"): the
          // card put them on the checklist, so Reset leaves nothing of the card
          // behind — the water, the rations, the electrolytes and the animals'
          // rows come out with them.
          if (_hasTrip()) {
            var clearChosen = _chosenNow() || {};
            Object.keys(clearChosen).forEach(function (clearMealId) {
              if (!(Number(clearChosen[clearMealId]) > 0)) return;
              var clearMeal = _mealById(clearMealId);
              var clearLabel = clearMeal ? _mealName(clearMeal) : '';
              if (clearLabel && clearRows.indexOf(clearLabel) === -1) clearRows.push(clearLabel);
            });
          }
          withStore(function () { clearStore.clearTrip(tripKey); });
          // The amounts go back to the engine's recommendation with the picks, so
          // the first row the user reads after a reset is the plan's answer
          // rather than their old tweak. There is no sync mode to stand down any
          // more: the planner's rows are simply not there to sync.
          _packAdjust = { water: null, food: null, tabs: null, petWater: null, petFood: null };
        _writeAdjust();
          var clearBridge = _packBridge();
          // …and every row this card put on the checklist leaves with the trip
          // (user request: the reset covers the whole card — the meals AND what
          // the pack carried for them, which nothing else ever removed).
          if (clearBridge && typeof clearBridge.removeMealRow === 'function') {
            for (var ci = 0; ci < clearRows.length; ci++) {
              try { clearBridge.removeMealRow(clearRows[ci]); } catch (_) { /* that row is not on the list */ }
            }
          }
          // Emptying the trip is its own act with its own sound (user request):
          // the low, settled pair says "emptied", where the fill's bright rising
          // pair says "added". `playSound` IS the master switch — a muted user
          // hears nothing.
          try {
            if (window.NotificationCenter && typeof window.NotificationCenter.playSound === 'function') {
              window.NotificationCenter.playSound('discard');
            }
          } catch (_) { /* no audio in this host */ }
          refresh();
        };
        // Destructive and irreversible (it empties the trip's picks, its shelf
        // and its buy list) → the shared danger dialog, never the browser's
        // native confirmation prompt (AGENTS.md §5.3).
        if (typeof window.globalShowConfirmDialogV2 === 'function') {
          window.globalShowConfirmDialogV2({
            title: _t('panel.hydrationNutrition.clearTitle', 'Reset?'),
            message: _t('panel.hydrationNutrition.clearMessage', 'This clears the trip: no meals picked, no shopping list, and every row it put on your gear checklist — the meals, the water, the food, the electrolytes and the pet water and food — is taken back out. Your own meals stay in the library.'),
            confirmLabel: _t('panel.hydrationNutrition.clearTrip', 'Reset'),
            cancelLabel: _t('panel.hydrationNutrition.cancel', 'Cancel'),
            type: 'danger',
            onConfirm: doClear,
          });
        } else {
          doClear();
        }
        return;
      }
    };

    // Another surface (the widget, the full planner) changed the library or the
    // picks. Our OWN writes announce too, so `writing` suppresses the echo.
    var onMealsChanged = function () {
      if (writing) return;
      // A pick added, a serving stepped or a meal removed is a ROW of the gear
      // checklist: hand it over before the repaint, so the two surfaces never
      // state different plans (user instruction 2026-12-05).
      _syncPlanMealsToPack();
      scheduleRefresh();
    };
    var onGearChanged = function () { scheduleRefresh(); };
    // A PLAN INPUT MOVED, SO THE CHECKLIST'S ROW MOVES WITH IT (user report
    // 2026-12-09: "it is not updating when adding or removing food or water").
    // A duration, activity or resupply change moves the plan's water and food,
    // and `mount` hands a drifted plan over — but a panel that is ALREADY OPEN
    // only repainted: the card stated the new figure while the checklist kept
    // the one it was opened with. This is the mount's own guard, so it writes
    // nothing when the two already agree, and `_syncDerivedRowsToPack` fails
    // closed on a surface with no trip (the simulator never leaves the
    // dashboard).
    var _reconcilePlanToPack = function () {
      try {
        if (!_hasTrip() || !_planDriftedFromPack()) return;
        _syncDerivedRowsToPack(_derivedPackRows());
      } catch (_) { /* the pack owns the write */ }
    };
    // The shared dashboard scenario changed (this panel wrote it, or another
    // surface did): re-read the patch and repaint. The panel never dispatches
    // this event, which is what keeps the signal loop-free.
    var onScenarioChanged = function () { _syncSim(); _reconcilePlanToPack(); scheduleRefresh(); };
    // THE TRIP'S OWN INPUTS MOVE THE PLAN (user instruction 2026-12-05: the
    // checklist must autosync "when the user adds more water via resupply"). A
    // resupply stop is tagged on the route card, which only SAVES THE DRAFT — no
    // hydration event is involved — so the panel heard nothing and kept the plan
    // it mounted with. Same guard as a meal pick: this panel's own writes must
    // not repaint it.
    var onDraftChanged = function () {
      if (writing) return;
      _syncSim();
      // A resupply stop is tagged on the route card, which only saves the
      // draft — so this is the signal that carries the new plan into the pack
      // (the reconcile is idempotent, so our own gate write echoing back here
      // finds nothing drifted and writes nothing).
      _reconcilePlanToPack();
      scheduleRefresh();
    };

    // The HNP Consumption Store announced a write: every surface re-reads from
    // this one announcement rather than polling localStorage. A repaint is the
    // whole job — the store already persisted.
    var onConsumptionChanged = function () { scheduleRefresh(); };

    // Form controls announce on `change`/`input`, not click: serving counts,
    // the library search/slot filter and the import file input live here.
    var onChange = function (event) {
      var target = event && event.target;
      if (!target || typeof target.closest !== 'function') return;
      // A ticked row only changes the SELECTION bar (count + Remove availability).
      // Repainting the whole card here would steal focus from the checkbox the
      // user just pressed, so the state lives in the DOM until an action runs.
      if (target.closest('[data-hnp-pick]')) {
        _syncPickBar(slotEl);
        return;
      }

      var servings = target.closest('[data-hnp-servings]');
      if (servings) {
        var servingsId = servings.getAttribute('data-hnp-servings');
        var count = Math.max(0, Math.min(99, Math.round(Number(servings.value) || 0)));
        var servingsStore = _meals();
        if (servingsStore) {
          withStore(function () { servingsStore.setSelectionCount(_tripKey(), servingsId, count); });
        }
        _syncPackWeight(servingsId);
        // Typing 0 into the servings field is a removal, exactly like stepping
        // to zero: the checklist row leaves with the pick.
        if (!count) {
          try { var typedMeal = _mealById(servingsId); if (typedMeal) _removeFromPack(typedMeal, { silent: true }); } catch (_) { /* no pack */ }
        }
        return;
      }
      var fileEl = target.closest('[data-hnp-meal-file]');
      if (fileEl) { _importMeals(fileEl, refresh); return; }
      var shopListFile = target.closest('[data-hnp-shop-file]');
      if (shopListFile) _importShopList(shopListFile, refresh);
      // The cooking mode is a SELECT, so its choice answers `change` — the same
      // in-place repaint the source mode gets, with no button press to fake.
      var fuelSelect = target.closest('[data-hnp-plan-fuel]');
      if (fuelSelect) _setFuel(String(fuelSelect.value || 'any'), slotEl);
    };
    var onInput = function (event) {
      var target = event && event.target;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('[data-hnp-plan-search]')) {
        _planQuery = String(target.value || '');
        _applyPlanFilter(slotEl);
        return;
      }
      // The sort select has no live typing to protect, so a repaint is fine —
      // and it keeps the recommendation ("add best") tied to the ranking rather
      // than to the display order.
      var sortSelect = target.closest('[data-hnp-plan-sort]');
      if (sortSelect) {
        _planSort = _writePref('sort', String(sortSelect.value || 'fit'));
        refresh();
        return;
      }
      // The Plan's idea source. The toolbar lives OUTSIDE `[data-hnp-plan-body]`
      // (see _setMode), so only the lists are repainted and the select keeps its
      // focus and its own value.
      var planModeSelect = target.closest('[data-hnp-plan-mode]');
      if (planModeSelect) _setMode(planModeSelect.value, slotEl);
    };
    // The journey's stages are buttons, so nothing here has to move a selection
    // for them: Tab reaches each one in order and Enter/Space activates it. Only
    // the simulator's picker, which IS a dialog, is handled as a key contract.
    var onKey = function (event) {
      var target = event && event.target;
      if (!target || typeof target.closest !== 'function') return;
      if (event && event.key === 'Escape' && target.closest('[data-hnp-pill], .sim-popover-picker')) {
        _closeSimPickers(slotEl);
        return;
      }
      // The dev door is a `role="button"` div, so Enter and Space are its
      // activation — the keyboard contract native buttons get for free.
      if (event && (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar')
          && target.closest('[data-hnp-dev-basis]')) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        _openBasisDialog();
      }
    };
    slotEl.addEventListener('click', onClick);
    // The sheet's footer strip is OUTSIDE this slot, so the same delegated
    // handler is bound to it: one implementation of every press (pack All,
    // unpack All, add-to-pack, open-pack, confirm), two hosts.
    if (_sheetFootEl && typeof _sheetFootEl.addEventListener === 'function') {
      _sheetFootEl.addEventListener('click', onClick);
    }
    // The head is the door's new host; the same delegated handler answers it.
    if (_sheetHeadActionsEl && typeof _sheetHeadActionsEl.addEventListener === 'function') {
      _sheetHeadActionsEl.addEventListener('click', onClick);
    }
    slotEl.addEventListener('change', onChange);
    slotEl.addEventListener('input', onInput);
    slotEl.addEventListener('keydown', onKey);
    // Auto-hide: when enabled, the sim drawer collapses on pointer leave and
    // reopens on pointer enter (without stealing focus).
    var onSimOver = function (event) {
      if (!_simAutoHide || !_simFolded) return;
      var t = event && event.target;
      var layout = t && t.closest ? t.closest('.hnp-sim-layout') : null;
      if (!layout) return;
      _simFolded = _writePref('simFold', 'open') === 'closed';
      refresh();
    };
    var onSimOut = function (event) {
      if (!_simAutoHide || _simFolded) return;
      var t = event && event.target;
      var layout = t && t.closest ? t.closest('.hnp-sim-layout') : null;
      if (!layout) return;
      var rel = event && event.relatedTarget;
      if (rel && layout.contains && layout.contains(rel)) return;
      var active = (typeof document !== 'undefined' && document) ? document.activeElement : null;
      if (active && layout.contains && layout.contains(active)) return;
      _simFolded = _writePref('simFold', 'closed') === 'closed';
      refresh();
    };
    if (slotEl.__hnpSimOver) slotEl.removeEventListener('mouseover', slotEl.__hnpSimOver);
    if (slotEl.__hnpSimOut) slotEl.removeEventListener('mouseout', slotEl.__hnpSimOut);
    slotEl.__hnpSimOver = onSimOver;
    slotEl.__hnpSimOut = onSimOut;
    slotEl.addEventListener('mouseover', onSimOver);
    slotEl.addEventListener('mouseout', onSimOut);
    // The simulator's picker is dismissed like a dialog, and a click OUTSIDE
    // it is the other way to dismiss it. The panel's own click handler only
    // sees clicks inside the slot, so this one listens on the document.
    var onDocClick = function (event) {
      var docTarget = event && event.target;
      if (!docTarget || typeof docTarget.closest !== 'function') return;
      if (docTarget.closest('[data-hnp-pill]') || docTarget.closest('.sim-popover-picker')) return;
      _closeSimPickers(slotEl);
    };
    // A second mount without an unmount would leave the first listener behind,
    // so the slot's own listener is replaced rather than stacked.
    if (slotEl.__hnpDocClick && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('click', slotEl.__hnpDocClick);
    }
    slotEl.__hnpDocClick = onDocClick;
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('click', onDocClick);
    }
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
      // The service dispatches on `document` (its own seam); listen there, and
      // on `window` too for a host that re-targets the event. Both are probed —
      // a pre-rendered / vm host may have neither.
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('td:hydration-changed', onScenarioChanged);
      }
      window.addEventListener('td:hydration-changed', onScenarioChanged);
      // The HNP Consumption Store announces every write; every surface re-reads
      // from one announcement rather than polling localStorage.
      window.addEventListener('td:hnp-consumption-changed', onConsumptionChanged);
      window.addEventListener('at:draft_saved', onDraftChanged);
      window.addEventListener('td:trip-shape-changed', onDraftChanged);
      // A quick-add on another surface (the Nearby Trails widget's intake row)
      // writes the day's ONE intake log through JournalService. Its announcement
      // is what keeps this card's consumed rows honest while it is open — the
      // log itself was saved, but nothing here had asked to re-read it.
      window.addEventListener('td:intake-changed', onConsumptionChanged);
      if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        document.addEventListener('td:intake-changed', onConsumptionChanged);
      }
    }

    slotEl.__hnpCancelRefresh = cancelScheduledRefresh;
    slotEl.__hnpRefresh = refresh;
    slotEl.__hnpCleanup = function () {
      if (typeof slotEl.__hnpCancelRefresh === 'function') { try { slotEl.__hnpCancelRefresh(); } catch (_) {} }
      slotEl.__hnpCancelRefresh = null;
      slotEl.removeEventListener('click', onClick);
      if (_sheetFootEl && typeof _sheetFootEl.removeEventListener === 'function') {
        _sheetFootEl.removeEventListener('click', onClick);
      }
      if (_sheetHeadActionsEl && typeof _sheetHeadActionsEl.removeEventListener === 'function') {
        _sheetHeadActionsEl.removeEventListener('click', onClick);
      }
      _sheetHeadActionsEl = null;
      slotEl.removeEventListener('change', onChange);
      slotEl.removeEventListener('input', onInput);
      slotEl.removeEventListener('keydown', onKey);
      if (slotEl.__hnpSimOver) slotEl.removeEventListener('mouseover', slotEl.__hnpSimOver);
      if (slotEl.__hnpSimOut) slotEl.removeEventListener('mouseout', slotEl.__hnpSimOut);
      slotEl.__hnpSimOver = null;
      slotEl.__hnpSimOut = null;
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('click', onDocClick);
      }
      slotEl.__hnpDocClick = null;
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('td:meals-changed', onMealsChanged);
        window.removeEventListener('td:gear-closet-changed', onGearChanged);
        window.removeEventListener('td:hydration-changed', onScenarioChanged);
        window.removeEventListener('td:hnp-consumption-changed', onConsumptionChanged);
        window.removeEventListener('at:draft_saved', onDraftChanged);
        window.removeEventListener('td:trip-shape-changed', onDraftChanged);
        window.removeEventListener('td:intake-changed', onConsumptionChanged);
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('td:hydration-changed', onScenarioChanged);
          document.removeEventListener('td:intake-changed', onConsumptionChanged);
        }
      }
      slotEl.__hnpRefresh = null;
      slotEl.__hnpCleanup = null;
    };
    return true;
  }

  function unmount(slotEl) {
    if (slotEl && typeof slotEl.__hnpCancelRefresh === 'function') { try { slotEl.__hnpCancelRefresh(); } catch (_) {} slotEl.__hnpCancelRefresh = null; }
    // A selection belongs to this visit; a stale id would reopen a deleted
    // meal's pane on the next mount.
    _selectedMealId = null;
    // The checklist's servings stepper is a WINDOW listener: it must not outlive
    // the panel that answers it (a dead panel would swallow the press silently).
    if (_planStepListener) {
      try { window.removeEventListener('td:plan-servings-step', _planStepListener); } catch (_) {}
      _planStepListener = null;
    }
    // A countdown belongs to the pane that was showing it: the panel is going
    // away, so its clock goes with it (and the guide reopens at the step the
    // reader left, from the same stored map).
    _cookTimerStop();
    _repaintDetail = null;
    // The detail overlay lives on the shell, not in this panel's DOM, so
    // unmounting the list must take it with it: a recipe outliving the list it
    // came from would be a pane with nothing behind it.
    try {
      var insp = (typeof window !== 'undefined') ? window.globalRightInspector : null;
      var host = (insp && insp.container) ? insp.container : null;
      if (host && typeof host.querySelector === 'function' &&
          host.querySelector('[data-subpanel="hnp-detail"]') &&
          typeof insp.closeSubPanel === 'function') {
        insp.closeSubPanel();
      }
    } catch (_) { /* the shell may already have removed the overlay */ }
    // The strip belongs to the sheet, so it is emptied here as well: the shell
    // also clears it on the next mount, and neither pass can leave a live
    // button wired to a panel that is gone.
    if (_sheetFootEl && typeof _sheetFootEl === 'object') {
      try { _sheetFootEl.innerHTML = ''; } catch (_) { /* the shell may own it */ }
    }
    _sheetFootEl = null;
    _sheetHeadActionsEl = null;
    if (!slotEl) return;
    if (typeof slotEl.__hnpCleanup === 'function') slotEl.__hnpCleanup();
    slotEl.innerHTML = '';
  }

  /**
   * The trip's plan days as ISO dates, in order. The On-trail dialog aggregates
   * them so a multi-day trip states its whole-trip progress beside the day being
   * logged (user request 2026-11-18) — one day (today) when no dated trip exists.
   */
  function planDays() {
    var out = [];
    try {
      var d = _draft();
      var start = Date.parse((d && d.startDate) || '');
      var n = Math.max(1, Math.round(Number(d && d.durationDays) || 1));
      if (isFinite(start) && start > 0) {
        for (var i = 0; i < n && i < 60; i++) {
          var dt = new Date(start + i * 86400000);
          out.push(dt.getFullYear() + '-' + ('0' + (dt.getMonth() + 1)).slice(-2)
            + '-' + ('0' + dt.getDate()).slice(-2));
        }
      }
    } catch (_) { out = []; }
    if (!out.length) out = [_consumeDateIso()];
    return out;
  }

  var HydrationAndNutritionTrackerPanel = {
    id: 'hydration-and-nutrition',
    mount: mount,
    unmount: unmount,
    refresh: function (slotEl, props) {
      // A live slot repaints its body without re-running mount's one-time
      // wiring, bridges and pack handover. A caller asking for a stage or a
      // footer element still gets a full mount so those props take effect.
      var bare = !props || (typeof props === 'object' && props.tab === undefined && props.footerEl === undefined);
      if (bare && slotEl && typeof slotEl.__hnpRefresh === 'function'
          && typeof slotEl.querySelector === 'function' && slotEl.querySelector('[data-hnp]')) {
        try { slotEl.__hnpRefresh(); return true; } catch (_) { /* fall through to a full mount */ }
      }
      return mount(slotEl, props);
    },
    getContent: function () {
      // Same loader `mount` starts: a pre-rendered (inspector/modal fallback)
      // panel must not print a "loading" line that nothing is going to resolve.
      _ensureBridges();
      return '<div class="hnp">' + _bodyHtml(null) + '</div>';
    },
    // The guide embedded on another surface (the compact card's On-trail
    // dialog) — the same markup, steps and log as the pane above.
    mountCookGuide: mountCookGuide,
    cookGuideMeal: cookGuideMeal,
    // The trip's plan days, so the On-trail dialog can state whole-trip progress.
    planDays: planDays
  };

  if (typeof window !== 'undefined') {
    window.HydrationAndNutritionTrackerPanel = HydrationAndNutritionTrackerPanel;
    // The plan's stepped WATER amount, in litres — the figure this panel and the
    // pack print (user report 2026-11: the Trip Dialer companion's Water cell
    // read "0.7 L planned" — the engine's estimate — while this panel and the
    // checklist carried the "1.0 L" the person had stepped to). A surface that
    // states the plan's water reads it HERE instead of re-deriving it from the
    // estimate and disagreeing with the planner. Null when nobody has stepped
    // it, so the caller can fall back to the estimate deliberately.
    // The rows the consumption card groups — water carries, the trip's picked
    // meals, electrolytes — WITH the category each one is filed under. The
    // On-trail dialog renders this list instead of deriving a second one, so the
    // dialog and the panel can never disagree about what today contains.
    HydrationAndNutritionTrackerPanel.itemsFor = function itemsFor(dateISO) {
      try {
        var date = String(dateISO || '') || _consumeDateIso();
        var list = _consumeItems(date) || [];
        var out = [];
        for (var i = 0; i < list.length; i++) {
          var it = list[i];
          if (!it || !it.name) continue;
          // The serving's energy travels with the row (user request 2026-12-02:
          // on trail the card must state how many KCAL are still available, and
          // only the planner knows a meal's kcal). A pack row carries no figure
          // of its own → 0, so a caller can tell "unknown" from "zero".
          var kcalPer = 0;
          if (it.isMeal && it.id) {
            try {
              var mealRec = _mealById(it.id);
              if (mealRec) kcalPer = Math.round(Number(mealRec.kcal) || 0);
            } catch (_) { kcalPer = 0; }
          }
          out.push({
            name: String(it.name),
            icon: String(it.icon || ''),
            isMeal: !!it.isMeal,
            kcal: kcalPer,
            // The row's own unit count (servings picked, or a count its name
            // states). Carried through so the on-trail log can take a meal one
            // serving at a time instead of all or nothing.
            qty: (Number(it.qty) > 0) ? Number(it.qty) : 1,
            category: _consumeCategoryOf(it)
          });
        }
        return out;
      } catch (_) { return []; }
    };
    // The rows this planner asks the pack for, at the figures the person stepped
    // to (`_packAdjust`, hydrated from `td_hnp_plan_adjust`). The pack's plan
    // section reads its amounts from HERE so the two surfaces state one number:
    // a checklist spelling the planner did not just write is a leftover from an
    // older plan, not a step (user report 2026-11-22: the pack drew "Water Carry
    // 0.3L" under a plan of 0.9 L).
    HydrationAndNutritionTrackerPanel.packAdjustedRows = function packAdjustedRows() {
      try {
        // THE BRIDGE RUNS OUTSIDE A PAINT (the Gear Pack asks on mount), so the
        // per-paint cache can still hold ANOTHER surface's plan — the dashboard
        // simulator's rows read on a resumed trip until the planner repainted
        // (user report 2026-12-15: "out of sync again! only if I open the meal
        // planner I see it synched"). Drop it and derive for the surface that
        // asks now.
        _invalidatePlanCache();
        var rows = _adjustedDerivedRows();
        if (!rows || !rows.length) return rows;
        // A SIMULATOR ROW IS MARKED (`_sandboxRow`, the same mark the meal
        // rows carry) so a trip surface can refuse a what-if as its own plan
        // (AGENTS.md §8). The dashboard card mirrors its own scenario; a gear
        // pack on a trip never adopts it.
        if (!_hasTrip()) {
          var marked = [];
          for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            if (!r || typeof r !== 'object') { marked.push(r); continue; }
            var copy = {};
            for (var k in r) {
              if (Object.prototype.hasOwnProperty.call(r, k)) copy[k] = r[k];
            }
            copy._sandboxRow = true;
            marked.push(copy);
          }
          return marked;
        }
        return rows;
      } catch (_) { return null; }
    };
    // The plan's water CARRY in litres — the figure the water rows and the pack
    // are built from, stated even on a surface that cannot derive the rows
    // themselves. The on-trail dialog asks it for the day's supply, so a surface
    // where this panel refuses a plan states the pack's litres instead of a
    // "0 L left" nobody measured (user report 2026-12-04: "why does it say 0L
    // left? when we have 1.2L packed?").
    /**
     * THE DAY'S WATER NEED, in litres (user request 2026-12-12: the water card
     * should read "3 available / 4.26 L planned"). The carry is what the bag
     * holds; the need is what the walk and the meals ask for, and the two differ
     * whenever the plan says the walker will find water on the way.
     */
    HydrationAndNutritionTrackerPanel.planWaterNeedL = function planWaterNeedL() {
      try {
        var calc = _scenarioBridge();
        if (!calc) return null;
        var splitFn = (typeof calc.waterCarrySplit === 'function')
          ? calc.waterCarrySplit
          : (typeof window !== 'undefined' && window.HydrationScenarioCalculator
            && typeof window.HydrationScenarioCalculator.waterCarrySplit === 'function'
              ? window.HydrationScenarioCalculator.waterCarrySplit : null);
        if (!splitFn) return null;
        var plan = (typeof calc.tripPlanResult === 'function')
          ? calc.tripPlanResult(null, null, { cookWaterL: _cookWaterL() }) : null;
        if (!plan && typeof calc.frozenTripResult === 'function') plan = calc.frozenTripResult();
        var split = splitFn(plan || {});
        // `waterCarrySplit` answers `needL` (its documented shape); reading
        // `split.need` returned NaN, so this resolver always said "no plan" and
        // the on-trail card fell back to "3 / 3 L" — the bag against itself —
        // while the planner stated "3.0 / 4.9 L" for the same trip (user report
        // 2026-12-14: "doesn't really match").
        var need = Number(split && (split.needL != null ? split.needL : split.need));
        if (isFinite(need) && need > 0) return Math.round(need * 100) / 100;
      } catch (_) { /* no plan → no figure */ }
      return null;
    };

    HydrationAndNutritionTrackerPanel.planWaterCarryL = function planWaterCarryL() {
      // THE PLAN'S OWN CARRY, from the ONE split that states it (user report
      // 2026-12-13: the hydration card said "1,4 L of 1,4 L in pack" while the
      // fuel tile said 1.1 L for the same trip). `waterCarrySplit().packL` is
      // what the tile and the planner read; SUMMING every water row counted the
      // meals' water and the animals' bottle again, because those are shares of
      // the carry, not bottles beside it.
      try {
        var calc0 = _scenarioBridge();
        var splitFn0 = (calc0 && typeof calc0.waterCarrySplit === 'function')
          ? calc0.waterCarrySplit
          : ((typeof window !== 'undefined' && window.HydrationScenarioCalculator
              && typeof window.HydrationScenarioCalculator.waterCarrySplit === 'function')
            ? window.HydrationScenarioCalculator.waterCarrySplit : null);
        if (splitFn0) {
          var plan0 = (calc0 && typeof calc0.tripPlanResult === 'function')
            ? calc0.tripPlanResult(null, null, { cookWaterL: _cookWaterL() }) : null;
          if (!plan0 && calc0 && typeof calc0.frozenTripResult === 'function') plan0 = calc0.frozenTripResult();
          var split0 = splitFn0(plan0 || {});
          var bagL0 = Number(split0 && split0.packL);
          if (isFinite(bagL0) && bagL0 > 0) return Math.round(bagL0 * 100) / 100;
        }
      } catch (_) { /* no plan → the rows answer */ }
      try {
        var rows = _adjustedDerivedRows() || [];
        var sum = 0;
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i];
          if (!row || !row.name) continue;
          if (_consumeCategoryOf({ name: String(row.name), isMeal: !!row.isMeal }) !== 'water') continue;
          sum += _itemWaterLiters(row.name);
        }
        if (sum > 0) return Math.round(sum * 100) / 100;
      } catch (_) { /* fall through to the plan's own figure */ }
      try {
        var calc = _scenarioBridge();
        if (!calc) return null;
        // `tripPlanResult` is the shared precedence (frozen plan, else the
        // engine on the trip draft): one reader, never a second calculation.
        var plan = (typeof calc.tripPlanResult === 'function') ? calc.tripPlanResult(null, null, { cookWaterL: _cookWaterL() }) : null;
        if (!plan && typeof calc.frozenTripResult === 'function') plan = calc.frozenTripResult();
        var carry = Number(plan && plan.waterCarryL);
        if (isFinite(carry) && carry > 0) return Math.round(carry * 100) / 100;
      } catch (_) { /* no plan → no figure */ }
      // LAST RESORT: the PACK's own water row. A surface can have a checked
      // Water Carry row and no derivable plan, and the card then said
      // "0,00 L of 0,00 L in pack" over it (user report 2026-12-04). The
      // pack owns what is packed, so its published bridge answers.
      try {
        var bridge = _packBridge();
        if (bridge && typeof bridge.carriedWaterL === 'function') {
          var packL = Number(bridge.carriedWaterL());
          if (isFinite(packL) && packL > 0) return Math.round(packL * 100) / 100;
        }
      } catch (_) { /* no pack → no figure */ }
      return null;
    };
    // …AND THE COOK WATER THE MEALS ASK FOR (user request 2026-12-08: "we don't
    // mention if we need water for cooking and how much we would need"). The
    // supply card states how much is in the pack; this is how much of it is
    // spoken for, so drinking water and cooking water are not one figure. `0` is
    // a real answer (nothing to cook), so it is stated; `null` means no meal
    // picks could be read, and then the card says nothing at all.
    HydrationAndNutritionTrackerPanel.planCookWaterL = function planCookWaterL() {
      var known = _cookWaterKnownL();
      return known == null ? null : Math.round(known * 100) / 100;
    };
    HydrationAndNutritionTrackerPanel.packWaterL = function packWaterL() {
      try {
        var stepped = Number(_packAdjust.water);
        if (isFinite(stepped) && stepped > 0) return stepped;
        var stored = Number(_readAdjust().water);
        if (isFinite(stored) && stored > 0) return stored;
      } catch (_) { /* no plan → no figure */ }
      return null;
    };
    // The SHAREABLE export behind the journey's Print stage: the Trip Summary
    // prints the same sheet by calling this, so there is one report renderer
    // rather than a copy that drifts (owner: this panel; removal target: none —
    // it is the summary's documented door).
    window.hnpPrintTripReport = function hnpPrintTripReport(tripKey) {
      try { _printTripReport(tripKey || _tripKey()); return true; } catch (_) { return false; }
    };
    // The PAYLOAD behind that sheet, so the composed trip PDF can print the same
    // content without a second gatherer (a property of the existing global, not
    // a new one: one contract, two halves — print it, or hand it to the document
    // owner). Returns plain data; nothing here renders HTML.
    window.hnpPrintTripReport.payload = function hnpTripReportPayload(tripKey) {
      try { return _tripReportPayload(tripKey || undefined); } catch (_) { return null; }
    };
    // Auto-fill seam for the Trip Designer: after a trip is created or edited,
    // the designer calls this to auto-fill the meal plan's picks from the plan's
    // recommendations. Derives the plan through the panel's own derive path and
    // writes the chosen picks through the meal library store for the given trip
    // key. Returns the number of meals added (0 when nothing could be filled).
    window.hnpAutoFillApply = function hnpAutoFillApply(tripKey) {
      try {
        if (!tripKey) return 0;
        // The PLUGIN gates the fill (user request: auto-fill a new trip only
        // while Hydration & Nutrition is on). No seam on the page = nothing to
        // ask, so the fill proceeds (Node suites, partial boots).
        try {
          if (typeof window.globalIsPluginEnabled === 'function'
              && !window.globalIsPluginEnabled('hydrationNutrition')) return 0;
        } catch (_) { /* seam threw → treat as enabled */ }
        // Respect the "Apply autofill when creating the trip" toggle — read NOW,
        // not from this module's load-time snapshot (see `_autoFillOnCreateNow`).
        if (!_autoFillOnCreateNow()) return 0;
        // ONCE PER CREATED TRIP (user direction 2026-12-04: "it is ONLY when we
        // create the trip. not when we resume it! we only apply it once"). The
        // designer calls this after a save that is not an edit, so resuming a
        // trip through the designer re-ran the fill over picks the user had
        // already made. The trip's own identity is recorded on the first run.
        var _fillId = _autofillAppliedId();
        if (_fillId && _readAutofillApplied() === _fillId) return 0;
        var M = _meals();
        var P = _planner();
        if (!M || !P || typeof P.deriveMealPlan !== 'function') return 0;
        // The CALLER knows the DRAFT (the designer passes its own storage key);
        // the STORE owns "which bucket does this surface read". Writing the picks
        // under the draft key put them in a bucket nothing reads — the fill ran, 
        // reported meals, and the panel stayed empty (user request: applying the
        // panel's own auto-fill on trip create). Ask the panel's ONE key reader.
        var key = _tripKey() || tripKey;
        // A NEW TRIP IS NOT FILLED FROM THE PREVIOUS TRIP'S NUMBERS. The plan
        // cache is scoped to one PAINT (`_paintToken`), and this seam runs from
        // the designer, not from a paint: at create time the cache still held
        // the scenario of whichever trip was on screen last, so the fill read
        // that trip's hours, people and calories and wrote one meal of it into
        // the new one (user report 2026-12-11: "the autofill … seem to be stuck
        // with the data from the previous trip … only added 240 g of meals").
        // The token moves before the read, so the fill derives the trip that
        // was just created.
        _paintToken++;
        _invalidatePlanCache();
        var scen = _scenario();
        var days = (scen && scen.tripDays) || 1;
        // The PEOPLE'S share — see the note in `_planResult` (a menu is human
        // food; the animals' kibble is its own pack row).
        var calories = (scen && Number(scen.humanCalories) > 0)
          ? Number(scen.humanCalories)
          : (scen && scen.totalCalories);
        var lib = M.listLibrary();
        var chosen = M.getSelection(key);
        var draft = _draft();
        var plan;
        try {
          plan = P.deriveMealPlan({
            totalCalories: calories,
            humanCalories: scen && scen.humanCalories,
            protein: scen && scen.protein,
            tripDays: days,
            library: lib,
            chosen: chosen,
            hotAvailable: _hotAvailable(),
            tempKey: undefined,
            activity: _tripActivityInput(draft),
            // Same order as the plan call above: the scenario's moving hours
            // first, the draft's fields after it. Deriving from the draft alone
            // leaves `durationHours` undefined on a days-only draft, and an
            // unknown length is what let a quick trip's fill pick night-before
            // prep and four servings of one thing.
            durationHours: (scen && Number(scen.activeHours))
              || (draft && (Number(draft.durationHours) || Number(draft.hours) || Number(draft.totalHours))),
            limit: Math.max(1, lib.length),
            // The trip-create fill picks from the SAME ranking, sweet switch
            // included, or the first meal a new trip gets would ignore it.
            sweet: _sweet
          });
          if (!plan) return 0;
          plan = _withOwnMeals(plan, lib);
        } catch (_) { return 0; }
        // A PLAN WITH NO PER-DAY TARGET CANNOT BE FILLED, only guessed at: the
        // fill places one idea per meal time and stops, because there is no
        // deficit to top up against — which is exactly one meal for a day that
        // needs five. Nothing is written and the trip is NOT marked filled, so
        // the next save (or the panel, once the trip's targets resolve) still
        // fills it properly.
        if (!(Number(plan.kcalPerDay) > 0)) return 0;
        var _added = _autoFill(plan, key);
        // Marked even when nothing could be added: the fill RAN for this trip at
        // creation, and a later save must not try again over the user's picks.
        if (_fillId) _markAutofillApplied(_fillId);
        return _added;
      } catch (_) { return 0; }
    };
  }
})();
