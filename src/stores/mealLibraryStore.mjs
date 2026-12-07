/**
 * mealLibraryStore.mjs — the ONE owner of the meal library and of what the user
 * has picked for a trip.
 * =============================================================================
 * Persistence, and nothing else: the library the user edits, the favourites, and
 * the per-trip selection. The numbers (targets, ranking) belong to
 * `MealPlanner.mjs`; the words belong to `MealCatalog.mjs` for bundled meals and
 * to the user for their own.
 *
 * WHY ONE OWNER (AGENTS.md §4.3)
 * ------------------------------
 * Four surfaces will want to read this — the planner panel, the compact card, a
 * future shopping list, the pack's "from your meals" rows — and a second reader
 * that writes its own key is how the app ends up with two libraries that disagree
 * about what the user has saved. Every read and every write in the app goes
 * through the functions below.
 *
 * THE KEY
 * -------
 * `td_meal_library` (namespace `td_`, declared as app-owned user data in
 * `js/trip-dialed-storage.mjs`, so `resetOwned()` clears it with the rest of the
 * user's data — a sign-out must not leave another account's recipes behind).
 * One key for all three concerns, because they are one document: the library is
 * only meaningful next to what the user picked from it.
 *
 *   {
 *     version: 1,
 *     meals:    [ { id:'u_…', slot, kind, kcal, grams, temps, tags, bestFor, icon,
 *                  en:{name,desc,ingredients[],steps[]}, es:{…} } ],   // the user's own
 *     favorites: { [mealId]: true },                                     // bundled + user
 *     dismissed: { [mealId]: true },                                     // bundled, "don't offer this"
 *     selection: { [tripKey]: { [mealId]: count } },                     // per trip
 *     pantry:    { [tripKey]: { [itemKey]: true } },                     // what the user has
 *     extras:    { [tripKey]: { [itemKey]: {label, meal} } }             // items they added
 *   }
 *
 * DISMISSED IS A PREFERENCE, NOT A DELETION
 * -----------------------------------------
 * The user cannot delete a bundled meal (it ships with the app), but "stop
 * offering me this" is a real answer to a recommendation they will never eat.
 * It is stored as a GLOBAL id map like `favorites`, not per trip: not eating
 * peanut noodles is a fact about the person, not about one weekend. The meals
 * themselves stay in the bundled catalogue, so the dismissal is reversible by
 * clearing one entry — the panel offers exactly that, because a one-way door
 * would be a worse answer than no control at all.
 *
 * THE PANTRY IS PER TRIP, AND IT IS THE ONLY "HAVE IT" STATE
 * ---------------------------------------------------------
 * Whether the user already has oats in the cupboard is a fact about a TRIP's
 * list, not about the app: the same meal on a different trip is a different
 * shopping decision, and a global "got it" would silently empty the next list.
 * The map is keyed by the same `mealTripKey`, so it travels (and is cleared)
 * with the trip it describes.
 *
 * "Still to buy" is the absence of an entry — storing it would double the
 * document to record a default, and an item added to the list since the user
 * last looked is exactly an item with no entry.
 *
 * There is no second `shopping` map. It used to hold `'got'` marks beside this
 * one, so "I bought it" and "I have it" were two answers to one question and
 * the list could say "everything bought" while the pantry said "nothing here".
 * A purchase is ownership: ticking a row off writes THIS map. Documents written
 * before that change are migrated on read — every `'got'` mark becomes a pantry
 * entry, and the `shopping` field is dropped by the next write.
 *
 * Item keys are NORMALISED (`normalizeItemKey`): the list is built from the
 * chosen meals' ingredient lines, and the same ingredient written "Olive oil" by
 * one meal and "olive oil" by another is one thing to buy. Raw string keys are
 * how the same item ends up as two rows with independent checkboxes.
 *
 * MIGRATION
 * ---------
 * Version 1 is the first shape. A stored document with a lower/unknown version,
 * or with a field of the wrong type, is read as empty rather than thrown away:
 * the user's recipes are not worth crashing a panel over, and a future shape can
 * add fields without a migration step as long as it defaults them.
 *
 * THE SELECTION IS PER TRIP, NOT PER APP
 * --------------------------------------
 * "I am bringing the oats on THIS trip" is a statement about a trip, and the
 * library outlives it. It is keyed by `mealTripKey` — the draft's stable
 * identity (route/trip id when there is one, else origin + destination + start
 * date). A trip the user re-plans keeps its selection as long as its identity is
 * unchanged; a genuinely different trip starts empty rather than inheriting
 * someone else's breakfast.
 */

import { BUNDLED_MEALS, MEAL_SLOTS, MEAL_KINDS } from '../services/MealCatalog.mjs';
import { deriveShoppingItems, countToBuy } from '../services/MealShoppingList.mjs';
import { mealText } from '../services/MealPlanner.mjs';

// The derived weight band, re-exported for the surfaces that cannot import the
// catalog themselves (the panel is a CLASSIC include and reads this store as
// `window.MealLibrary`). ONE owner for the thresholds: `MealCatalog.mjs`.
export { weightBand } from '../services/MealCatalog.mjs';

export const MEAL_LIBRARY_KEY = 'td_meal_library';
export const MEAL_LIBRARY_VERSION = 1;

const MAX_USER_MEALS = 200;
const MAX_TEXT = 160;
const MAX_LIST = 24;
// Activities plus the reader's own tags. Four is the activity vocabulary; the
// rest is headroom for labels like `vegan` or `winter`.
const MAX_BESTFOR = 12;

function _store() {
  try {
    return (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null;
  } catch (_) { return null; }
}

function _str(value, max) {
  var s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  var limit = max || MAX_TEXT;
  return s.length > limit ? s.slice(0, limit) : s;
}

function _num(value, min, max) {
  var n = Number(value);
  if (!isFinite(n)) return null;
  if (n < min) n = min;
  if (n > max) n = max;
  return n;
}

/**
 * A POSITIVE finite number, or null.
 *
 * `_num` clamps, which is right for a bound but wrong for a required value: a
 * meal with `kcal: 0` would be clamped UP to 1 kcal and accepted, so a meal that
 * can never match a target would sit in the library as a 1 kcal row. Required
 * numbers are therefore rejected first and clamped second.
 */
function _positive(value, min, max) {
  var n = Number(value);
  if (!isFinite(n) || n <= 0) return null;
  return _num(n, min, max);
}

function _strList(value) {
  if (!Array.isArray(value)) return [];
  var out = [];
  for (var i = 0; i < value.length && out.length < MAX_LIST; i++) {
    var s = _str(value[i]);
    if (s) out.push(s);
  }
  return out;
}

/**
 * Coerce ANYTHING into a valid meal entry, or null when it cannot be one.
 *
 * A meal with no kcal cannot be matched against a target and a meal in an
 * unknown slot can never be suggested, so both are rejected rather than carried
 * as junk that surfaces as an unrankable row.
 */
export function normalizeMeal(raw, idPrefix) {
  if (!raw || typeof raw !== 'object') return null;
  var slot = MEAL_SLOTS.indexOf(raw.slot) !== -1 ? raw.slot : null;
  if (!slot) return null;
  var kind = MEAL_KINDS.indexOf(raw.kind) !== -1 ? raw.kind : 'cold';
  var kcal = _positive(raw.kcal, 1, 10000);
  var grams = _positive(raw.grams, 1, 5000);
  if (kcal == null || grams == null) return null;
  var id = _str(raw.id, 64) || ((idPrefix || 'u_') + 'meal' + Date.now() + Math.floor(Math.random() * 1000));
  function side(locale) {
    var s = (raw[locale] && typeof raw[locale] === 'object') ? raw[locale] : {};
    return {
      name: _str(s.name, 80),
      desc: _str(s.desc, MAX_TEXT),
      ingredients: _strList(s.ingredients),
      steps: _strList(s.steps),
    };
  }
  var en = side('en');
  if (!en.name) en.name = _str(raw.name, 80) || 'Untitled meal';
  // Water ONE serving takes to cook or rehydrate, in millilitres. OPTIONAL on
  // purpose: absent means "use the kind's own default" (`MealPlanner`), so an
  // empty field must clear the override rather than pin the meal at 0.
  var rawWater = raw.waterMl;
  var waterNum = rawWater == null || rawWater === '' ? NaN : Number(rawWater);
  var waterMl = (isFinite(waterNum) && waterNum >= 0) ? Math.min(2000, Math.round(waterNum)) : undefined;
  return {
    id: id,
    slot: slot,
    kind: kind,
    kcal: Math.round(kcal),
    grams: Math.round(grams),
    // How many servings the ingredient list MAKES (default 1). `grams` is one
    // serving, so a four-bite batch says 4 here and keeps an honest per-portion
    // weight — the field exists because the carried weight depends on it.
    portions: Math.round(_positive(raw.portions, 1, 50) || 1),
    // undefined = no override (JSON drops it), 0 = an explicit dry meal.
    waterMl: waterMl,
    temps: _strList(raw.temps).slice(0, 8),
    tags: _strList(raw.tags).slice(0, 8),
    // What the meal suits: the four activity kinds the planner reads, plus any
    // other tag the reader typed. The activity words are a closed vocabulary
    // (`MealPlanner.mealBestFor` filters to them, so `running` is no claim); a
    // free tag is a label that is kept and shown and never used to exclude the
    // meal from a trip. Both have to SURVIVE an edit: `updateMeal`
    // re-normalizes the whole document, so a field not listed here is silently
    // dropped the first time the user changes a serving of their own recipe.
    bestFor: _strList(raw.bestFor)
      .map(function (k) { return String(k || '').toLowerCase(); })
      .filter(function (k, i, list) { return !!k && list.indexOf(k) === i; })
      .slice(0, MAX_BESTFOR),
    icon: _str(raw.icon, 8),
    en: en,
    es: side('es'),
    userOwned: !!raw.userOwned,
  };
}

function emptyState() {
  return { version: MEAL_LIBRARY_VERSION, meals: [], favorites: {}, dismissed: {}, selection: {}, pantry: {}, extras: {}, days: {} };
}

/**
 * How `total` servings spread over `days`: an even split, earliest days taking
 * the remainder. The fallback every read uses when the user has not assigned a
 * day yet, so an existing trip total is a real day plan immediately instead of
 * "everything on day 1" or a rewrite of stored data just for looking.
 */
function evenSplit(total, days) {
  var n = Math.max(0, Math.round(Number(total) || 0));
  var d = Math.max(1, Math.min(60, Math.round(Number(days) || 1)));
  var base = Math.floor(n / d);
  var rem = n % d;
  var out = [];
  for (var i = 0; i < d; i++) out.push(base + (i < rem ? 1 : 0));
  return out;
}

function sumOf(arr) {
  var s = 0;
  for (var i = 0; i < arr.length; i++) s += Math.max(0, Math.round(Number(arr[i]) || 0));
  return s;
}

/**
 * One ingredient line as a stable key: lower-cased, punctuation and extra
 * spaces collapsed. "2–3 tbsp olive oil" and "Olive oil" must land on the same
 * row, so the key is the line's own words normalised — the caller passes the
 * DISPLAY line, this returns the key it is stored under.
 */
export function normalizeItemKey(text) {
  return _str(text, 120)
    .toLowerCase()
    .replace(/[^a-z0-9\u00e1\u00e9\u00ed\u00f3\u00fa\u00f1\u00fc%]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * THE SIMULATOR STARTS EMPTY — every page load, always.
 *
 * User instruction 2026-11-30: "if dashboard simulator start this empty.
 * always! never remember the live simulator meals". `DASHBOARD_TRIP_KEY` is a
 * sandbox with the lifecycle of one visit: its picks, its shelf and its added
 * lines answer "what would this scenario look like", and they are not a record
 * the next visit should inherit. Persisting them made the dashboard open on the
 * previous session's meal list — the store remembered a scenario the user had
 * already left.
 *
 * Dropped from the DOCUMENT (not just hidden) the FIRST time it is read while
 * the surface states the dashboard, which is once per page load: re-reads during
 * the same session keep whatever the user picks (a repaint must never eat a
 * pick), and a reload is a new simulator with nothing in it. Only an EXPLICIT
 * dashboard mode purges (`isDashboardSurface`), so a trip-less panel, the
 * Active Trip and every Node suite keep the bucket semantics they had, and a
 * surface that merely fails to state a mode cannot wipe anything.
 *
 * The read still returns the EMPTY state even if the write fails: "starts
 * empty" is the contract, losing the cleanup is only cosmetic.
 */
var _simSandboxPurged = false;
var _SIM_BUCKET_FIELDS = ['selection', 'pantry', 'extras', 'days'];
function _dropSimSandbox(state) {
  var changed = false;
  for (var i = 0; i < _SIM_BUCKET_FIELDS.length; i++) {
    var field = state[_SIM_BUCKET_FIELDS[i]];
    if (!field || typeof field !== 'object') continue;
    if (!Object.prototype.hasOwnProperty.call(field, DASHBOARD_TRIP_KEY)) continue;
    delete field[DASHBOARD_TRIP_KEY];
    changed = true;
  }
  return changed;
}

/**
 * THE SIMULATOR'S BUCKET IS NEVER WRITTEN DOWN.
 *
 * User instruction 2026-11-30: "do not store anywhere any of those elements if
 * dashboard live simulator". The sandbox's picks, shelf, hand-added lines and
 * day split are a question being asked in the moment — not a record — so they
 * live in THIS MODULE'S MEMORY for the length of the page and reach the stored
 * document only as an absence:
 *
 *   `_simMemoryFrom(state)` (before every write) — take the bucket out of the
 *   state and keep it in memory. The document is written without it, so a reload
 *   is a new simulator with nothing in it.
 *
 *   `_simMemoryInto(state)` (after every read) — put the in-memory bucket back,
 *   so every reader (panel, compact card, full widget, rail badge) sees the
 *   picks the user just made on this page, and the store's OWN read/write cycle
 *   (read → edit → write) is lossless.
 *
 * A read only ever overlays `DASHBOARD_TRIP_KEY`, and a write only ever strips
 * it: no other bucket can be created, moved or lost by this rule. Historical
 * documents that still carry the bucket are cleaned by `_dropSimSandbox`.
 */
var _simMemory = null;
function _simMem() {
  if (!_simMemory) _simMemory = { selection: {}, pantry: {}, extras: {}, days: {} };
  return _simMemory;
}
function _simMemoryFrom(state) {
  var mem = _simMem();
  for (var i = 0; i < _SIM_BUCKET_FIELDS.length; i++) {
    var name = _SIM_BUCKET_FIELDS[i];
    var field = state[name];
    if (field && typeof field === 'object' && Object.prototype.hasOwnProperty.call(field, DASHBOARD_TRIP_KEY)) {
      mem[name][DASHBOARD_TRIP_KEY] = field[DASHBOARD_TRIP_KEY];
      delete field[DASHBOARD_TRIP_KEY];
    } else {
      // The state is the authority (a reset removed it): the memory follows.
      delete mem[name][DASHBOARD_TRIP_KEY];
    }
  }
}
function _simMemoryInto(state) {
  var mem = _simMem();
  for (var i = 0; i < _SIM_BUCKET_FIELDS.length; i++) {
    var name = _SIM_BUCKET_FIELDS[i];
    var held = mem[name][DASHBOARD_TRIP_KEY];
    if (held === undefined) continue;
    if (!state[name] || typeof state[name] !== 'object') state[name] = {};
    state[name][DASHBOARD_TRIP_KEY] = held;
  }
}

function readState() {
  var raw = null;
  var store = _store();
  if (!store) return emptyState();
  try { raw = store.getItem(MEAL_LIBRARY_KEY); } catch (_) { raw = null; }
  if (!raw) return emptyState();
  var parsed = null;
  try { parsed = JSON.parse(raw); } catch (_) { return emptyState(); }
  if (!parsed || typeof parsed !== 'object') return emptyState();
  var state = emptyState();
  var meals = Array.isArray(parsed.meals) ? parsed.meals : [];
  for (var i = 0; i < meals.length && state.meals.length < MAX_USER_MEALS; i++) {
    var meal = normalizeMeal(meals[i], 'u_');
    if (meal) { meal.userOwned = true; state.meals.push(meal); }
  }
  if (parsed.favorites && typeof parsed.favorites === 'object') {
    for (var fid in parsed.favorites) {
      if (Object.prototype.hasOwnProperty.call(parsed.favorites, fid) && parsed.favorites[fid]) {
        state.favorites[_str(fid, 64)] = true;
      }
    }
  }
  // Additive, like `days`: a document written before this field existed simply
  // has no dismissals, and every read treats that as "nothing hidden".
  if (parsed.dismissed && typeof parsed.dismissed === 'object') {
    for (var did in parsed.dismissed) {
      if (Object.prototype.hasOwnProperty.call(parsed.dismissed, did) && parsed.dismissed[did]) {
        state.dismissed[_str(did, 64)] = true;
      }
    }
  }
  // The per-trip shelf. "Still to buy" is the absence of an entry (see the
  // header), so an unknown value is DROPPED rather than coerced.
  if (parsed.pantry && typeof parsed.pantry === 'object') {
    for (var ptrip in parsed.pantry) {
      if (!Object.prototype.hasOwnProperty.call(parsed.pantry, ptrip)) continue;
      var owned = parsed.pantry[ptrip];
      if (!owned || typeof owned !== 'object') continue;
      var shelf = {};
      var anyOwned = false;
      for (var pkey in owned) {
        if (!Object.prototype.hasOwnProperty.call(owned, pkey) || !owned[pkey]) continue;
        var pk = normalizeItemKey(pkey);
        if (pk) { shelf[pk] = true; anyOwned = true; }
      }
      if (anyOwned) state.pantry[_str(ptrip, 96)] = shelf;
    }
  }
  // Shopping lines the user added themselves (an imported list, batteries,
  // sun cream): the ONE part of a trip's list that is not derived from a meal.
  // Additive — a document written before this field existed simply has none.
  if (parsed.extras && typeof parsed.extras === 'object') {
    for (var xtrip in parsed.extras) {
      if (!Object.prototype.hasOwnProperty.call(parsed.extras, xtrip)) continue;
      var bucket = parsed.extras[xtrip];
      if (!bucket || typeof bucket !== 'object') continue;
      var keep = {};
      var anyExtra = false;
      for (var xkey in bucket) {
        if (!Object.prototype.hasOwnProperty.call(bucket, xkey)) continue;
        var rec = bucket[xkey];
        var label = _str(rec && rec.label ? rec.label : '', 120) || _str(xkey, 120);
        var itemKey = normalizeItemKey(label) || normalizeItemKey(xkey);
        if (!itemKey) continue;
        keep[itemKey] = { label: label, meal: _str(rec && rec.meal ? rec.meal : '', 80) };
        anyExtra = true;
      }
      if (anyExtra) state.extras[_str(xtrip, 96)] = keep;
    }
  }
  // MIGRATION: a document written before "bought is ownership" carries a
  // `shopping` map whose 'got' marks were the app's second "have it" state.
  // Every one of them means the user has that item — fold it into the shelf,
  // so their ticks survive the change instead of vanishing with the field. The
  // field itself is not copied into `state`, so the next write drops it.
  if (parsed.shopping && typeof parsed.shopping === 'object') {
    for (var strip in parsed.shopping) {
      if (!Object.prototype.hasOwnProperty.call(parsed.shopping, strip)) continue;
      var list = parsed.shopping[strip];
      if (!list || typeof list !== 'object') continue;
      var migrateTrip = _str(strip, 96);
      if (!migrateTrip) continue;
      for (var skey in list) {
        if (!Object.prototype.hasOwnProperty.call(list, skey)) continue;
        if (list[skey] !== 'got') continue;
        var sk = normalizeItemKey(skey);
        if (!sk) continue;
        if (!state.pantry[migrateTrip]) state.pantry[migrateTrip] = {};
        state.pantry[migrateTrip][sk] = true;
      }
    }
  }
  if (parsed.selection && typeof parsed.selection === 'object') {
    for (var trip in parsed.selection) {
      if (!Object.prototype.hasOwnProperty.call(parsed.selection, trip)) continue;
      var pick = parsed.selection[trip];
      if (!pick || typeof pick !== 'object') continue;
      var bucket = {};
      var any = false;
      for (var mid in pick) {
        if (!Object.prototype.hasOwnProperty.call(pick, mid)) continue;
        var n = Math.round(Number(pick[mid]) || 0);
        if (n > 0) { bucket[_str(mid, 64)] = Math.min(n, 99); any = true; }
      }
      if (any) state.selection[_str(trip, 96)] = bucket;
    }
  }
  // Day assignments, additive: a document written before this field existed
  // simply has no split and every read falls back to `evenSplit`. Malformed
  // entries are dropped rather than coerced — a torn array must not become a
  // day plan nobody typed.
  if (parsed.days && typeof parsed.days === 'object') {
    for (var dtrip in parsed.days) {
      if (!Object.prototype.hasOwnProperty.call(parsed.days, dtrip)) continue;
      var split = parsed.days[dtrip];
      if (!split || typeof split !== 'object') continue;
      var byTrip = {};
      var anySplit = false;
      for (var dmid in split) {
        if (!Object.prototype.hasOwnProperty.call(split, dmid)) continue;
        if (!Array.isArray(split[dmid])) continue;
        var arr = split[dmid].slice(0, 60).map(function (v) {
          return Math.max(0, Math.min(99, Math.round(Number(v) || 0)));
        });
        if (!sumOf(arr)) continue;
        byTrip[_str(dmid, 64)] = arr;
        anySplit = true;
      }
      if (anySplit) state.days[_str(dtrip, 96)] = byTrip;
    }
  }
  // See `_dropSimSandbox`: one purge per page load, on the first read that knows
  // it is the simulator.
  if (!_simSandboxPurged) {
    try {
      if (isDashboardSurface()) {
        _simSandboxPurged = true;
        if (_dropSimSandbox(state)) writeState(state);
      }
    } catch (_) { /* a read must never throw over housekeeping */ }
  }
  // …and the sandbox the user is dialling right now lives only in memory.
  _simMemoryInto(state);
  return state;
}

/** The single write. Everything else in this module goes through it. */
function writeState(state) {
  var store = _store();
  // The simulator's bucket is never part of the document (see `_simMemoryFrom`).
  _simMemoryFrom(state);
  if (!store) return false;
  try {
    store.setItem(MEAL_LIBRARY_KEY, JSON.stringify({
      version: MEAL_LIBRARY_VERSION,
      meals: state.meals || [],
      favorites: state.favorites || {},
      dismissed: state.dismissed || {},
      selection: state.selection || {},
      pantry: state.pantry || {},
      extras: state.extras || {},
      days: state.days || {},
    }));
    return true;
  } catch (_) { return false; }
}

/** Tell the surfaces that read it. Same event shape as the gear/hydration seams. */
function notify(detail) {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
      window.dispatchEvent(new window.CustomEvent('td:meals-changed', { detail: detail || {} }));
    }
  } catch (_) { /* best-effort */ }
}

/**
 * The trip this selection belongs to.
 *
 * A real id when the draft carries one, else a fingerprint of where and when.
 * Deliberately NOT the whole draft: editing an activity must not detach a trip's
 * meal picks, and two different trips must not share one.
 */
export function mealTripKey(draft) {
  var d = draft && typeof draft === 'object' ? draft : {};
  var id = _str(d.tripId, 64) || _str(d.routeId, 64);
  if (id) return 'id:' + id;
  var parts = [
    _str(d.origin, 64),
    _str(d.destination, 64),
    _str(d.startDate, 24)
  ].join('|');
  return parts === '||' ? 'draft:current' : 'fp:' + parts;
}

/**
 * Does this draft describe a trip the user actually CREATED, with the dates the
 * planner needs to size a plan?
 *
 * ONE predicate, because the answer decides which meal bucket a surface reads.
 * The panel asked it with its own copy and the widgets had no copy at all, so a
 * second surface could name a different bucket for the same trip — a meal list
 * that looks empty on the dashboard and full in the planner.
 *
 * Two things are required and each is a different failure:
 *   - a DATE, because that is what the designer calls a planned trip (and what
 *     sizes the plan's day count);
 *   - the CREATED marker (`tdDraftIsCreated`, stamped by the Create Trip
 *     writer), because a prefill hand-off or a form the user merely looked at
 *     is not a trip the user owns.
 *
 * Without the marker seam (partial boot, Node suites) the date test alone
 * decides — the same degradation the panel has always had.
 */
export function hasSurfaceTrip(draft) {
  var d = draft && typeof draft === 'object' ? draft : {};
  // THE CREATE-TRIP GATE OWNS THE RULE (`src/stores/tripGate.mjs`, published as
  // `window.TripGate` by the stores module block): the marker and the date,
  // asked in ONE place so the meal buckets, the hydration panel and the gear
  // pack cannot answer "is there a trip?" differently. Read through the window
  // bridge rather than an import because this module must stay dependency-free:
  // widget suites INLINE its source (imports stripped) and bind the names they
  // need by hand, so a static import is a name nothing binds.
  var gate = (typeof window !== 'undefined') ? window.TripGate : null;
  if (gate && typeof gate.hasTrip === 'function') {
    try { return !!gate.hasTrip(d); } catch (_) { /* gate threw → the local rule decides */ }
  }
  // The degradation this function has always had, kept for a boot that has not
  // published the gate yet: the marker if there is one, then the date.
  try {
    if (typeof window !== 'undefined' && typeof window.tdDraftIsCreated === 'function') {
      if (!window.tdDraftIsCreated(d)) return false;
    }
  } catch (_) { /* seam threw → the date test decides */ }
  return !!(d.startDate || d.endDate);
}

/**
 * The SIMULATOR's bucket — the dashboard's sandbox, and nobody else's.
 *
 * The dashboard is where scenarios are explored; the Active Trip is the trip
 * that is running. Both used to write `draft:current` when no trip existed, and
 * the first created trip ADOPTS that bucket (`adoptTrip`), so a meal picked in
 * the simulator turned up in the user's real trip the moment they created one
 * (user report: "if adding meals in the dashboard mode, I see them in the
 * active trip mode as well"). A separate key is what makes the two answers two
 * answers rather than one bucket read by two surfaces.
 *
 * Deliberately NOT migrated from `draft:current`: that bucket is also the
 * pre-trip plan a user builds on the panel, and moving it here would push a
 * real plan into the sandbox — the same mixing, in the other direction. The
 * sandbox starts empty instead; the legacy picks stay where their own surfaces
 * already read them.
 */
export const DASHBOARD_TRIP_KEY = 'sim:current';

/**
 * Is the surface asking the DASHBOARD (the simulator)?
 *
 * ONE test, read by the bucket rule below, so every caller of
 * `surfaceTripKey` — the panel, the compact card, the full widget, the plan
 * brief and the rail badge — agrees without each carrying its own mode check.
 * Only an EXPLICIT dashboard mode counts: a surface that states no mode (a
 * panel mounted outside the shell, a Node suite) keeps the trip semantics,
 * because "which trip am I planning for" is not a question a missing global
 * may answer.
 */
export function isDashboardSurface() {
  try {
    return !!(typeof window !== 'undefined' && window.globalShellMode
      && window.globalShellMode.currentMode === 'dashboard');
  } catch (_) { return false; }
}

/**
 * The key THIS surface's meal state lives under.
 *
 * Three answers, in this order:
 *   - the DASHBOARD is the simulator → its own bucket (`DASHBOARD_TRIP_KEY`);
 *   - a created trip keeps its own identity (`mealTripKey`);
 *   - anything else is the ONE trip-less bucket every real surface shares,
 *     which is also the bucket a created trip adopts its work out of. Never
 *     the draft's fingerprint for a draft the user has not created: typing a
 *     destination would move the picks they were just making.
 */
export function surfaceTripKey(draft) {
  if (isDashboardSurface()) return DASHBOARD_TRIP_KEY;
  var d = draft && typeof draft === 'object' ? draft : {};
  return hasSurfaceTrip(d) ? mealTripKey(d) : 'draft:current';
}

/** Everything rankable: the bundled library plus the user's own meals. */
export function listLibrary() {
  var state = readState();
  return BUNDLED_MEALS.concat(state.meals);
}

export function listUserMeals() {
  return readState().meals;
}

/** Add one of the user's own meals. Returns the stored entry, or null. */
export function addMeal(raw) {
  var state = readState();
  if (state.meals.length >= MAX_USER_MEALS) return null;
  var meal = normalizeMeal(raw, 'u_');
  if (!meal) return null;
  meal.userOwned = true;
  state.meals.push(meal);
  if (!writeState(state)) return null;
  notify({ action: 'add', id: meal.id });
  return meal;
}

/** Patch a USER meal. A bundled entry is not editable here — it ships with the app. */
export function updateMeal(id, patch) {
  var state = readState();
  for (var i = 0; i < state.meals.length; i++) {
    if (state.meals[i].id !== id) continue;
    var merged = normalizeMeal(Object.assign({}, state.meals[i], patch || {}, { id: id }), 'u_');
    if (!merged) return null;
    merged.userOwned = true;
    state.meals[i] = merged;
    if (!writeState(state)) return null;
    notify({ action: 'update', id: id });
    return merged;
  }
  return null;
}

/** Delete a USER meal, and every trip's pick of it (a pick of a meal that no
 *  longer exists is a number that would render as a phantom row). */
export function removeMeal(id) {
  var state = readState();
  var before = state.meals.length;
  state.meals = state.meals.filter(function (m) { return m.id !== id; });
  if (state.meals.length === before) return false;
  delete state.favorites[id];
  Object.keys(state.selection).forEach(function (trip) {
    delete state.selection[trip][id];
    if (!Object.keys(state.selection[trip]).length) delete state.selection[trip];
    if (state.days[trip]) {
      delete state.days[trip][id];
      if (!Object.keys(state.days[trip]).length) delete state.days[trip];
    }
  });
  if (!writeState(state)) return false;
  notify({ action: 'remove', id: id });
  return true;
}

/**
 * Delete every meal the user wrote, and nothing else.
 *
 * "Delete all" is a real neighbour of "delete this one": a user who imported a
 * spreadsheet of 40 meals and does not like them should not have to tap 40 menus.
 * It is deliberately NOT `resetLibrary`, which also drops the favourites, the
 * trip's picks, its pantry and its shopping list — those are not meals, and a
 * control labelled "all my meals" must not take them.
 *
 * Picks and day splits that pointed at a deleted meal are pruned with it (the
 * same contract as `removeMeal`), so a trip cannot keep a serving of a recipe
 * that no longer exists.
 *
 * @returns {number} how many meals were removed
 */
export function removeAllUserMeals() {
  var state = readState();
  if (!state.meals.length) return 0;
  var removed = {};
  var count = 0;
  for (var i = 0; i < state.meals.length; i++) {
    var id = state.meals[i] && state.meals[i].id;
    if (!id) continue;
    removed[id] = true;
    count++;
  }
  if (!count) return 0;
  state.meals = [];
  Object.keys(removed).forEach(function (id) {
    delete state.favorites[id];
    delete state.dismissed[id];
    Object.keys(state.selection).forEach(function (trip) {
      delete state.selection[trip][id];
      if (!Object.keys(state.selection[trip]).length) delete state.selection[trip];
      if (state.days[trip]) {
        delete state.days[trip][id];
        if (!Object.keys(state.days[trip]).length) delete state.days[trip];
      }
    });
  });
  if (!writeState(state)) return 0;
  notify({ action: 'remove-all', count: count });
  return count;
}

export function toggleFavorite(id) {
  var state = readState();
  var key = _str(id, 64);
  if (!key) return false;
  if (state.favorites[key]) delete state.favorites[key];
  else state.favorites[key] = true;
  if (!writeState(state)) return false;
  notify({ action: 'favorite', id: key });
  return !!state.favorites[key];
}

export function isFavorite(id) {
  return !!readState().favorites[id];
}

export function favorites() {
  return readState().favorites;
}

/**
 * Hide (or restore) a bundled recommendation.
 *
 * Only meaningful for the bundled catalogue: the user's own meals are theirs to
 * edit or delete, and a "don't recommend" on one would be a second, quieter
 * delete that leaves a row in the library saying it will never appear. The
 * caller (the row menu) only offers it on `!meal.userOwned`, and this refuses
 * the rest so a stray call cannot shadow a user's own recipe.
 *
 * @returns {boolean|null} the new state, or null when the id is not bundled
 */
export function setDismissed(id, on) {
  var key = _str(id, 64);
  if (!key) return null;
  var bundled = false;
  for (var i = 0; i < BUNDLED_MEALS.length; i++) {
    if (BUNDLED_MEALS[i] && BUNDLED_MEALS[i].id === key) { bundled = true; break; }
  }
  if (!bundled) return null;
  var state = readState();
  if (on) state.dismissed[key] = true;
  else delete state.dismissed[key];
  if (!writeState(state)) return null;
  notify({ action: on ? 'dismiss' : 'restore', id: key });
  return !!on;
}

export function isDismissed(id) {
  return !!readState().dismissed[id];
}

/** The ids the user has asked not to be offered. Never null. */
export function dismissed() {
  return readState().dismissed;
}

/** Restore every hidden recommendation at once (the "Show" action). */
export function restoreDismissed() {
  var state = readState();
  var ids = Object.keys(state.dismissed);
  if (!ids.length) return 0;
  state.dismissed = {};
  if (!writeState(state)) return 0;
  notify({ action: 'restore-all', count: ids.length });
  return ids.length;
}

/**
 * Which trips carry a meal, and how many servings each. Read-only view over the
 * same `selection` map the panel writes through setSelectionCount — the meal's
 * details pane states "used in N trips" without a second index to go stale.
 * @returns {Array<{trip: string, count: number}>}
 */
export function tripsUsingMeal(mealId) {
  var id = _str(mealId, 64);
  if (!id) return [];
  var sel = readState().selection || {};
  var out = [];
  Object.keys(sel).forEach(function (trip) {
    var n = Number(sel[trip] && sel[trip][id]) || 0;
    if (n > 0) out.push({ trip: trip, count: n });
  });
  return out;
}

/**
 * Move a trip-less surface's work into the first real trip.
 *
 * The panel lets a user plan before a trip exists (the scenario IS the trip
 * input), so picks, day splits, a pantry and a shopping list can all be built
 * under the `draft:current` bucket. The moment the trip is created that work
 * belongs to it — leaving it behind would turn every action taken in the no-trip
 * state into a rehearsal.
 *
 * Fails closed in three ways, because a migration that guesses is worse than one
 * that does nothing: an unknown or identical key pair is refused, empty source
 * buckets write nothing, and a target that ALREADY owns meals is never merged
 * into or overwritten (a real trip's own choices are not the mock's to change).
 *
 * The SIMULATOR's bucket is never a party to this move, in either direction:
 * the dashboard's picks belong to a what-if, never to a backpack (user
 * instruction 2026-11-30: "make sure that data is NEVER carried to a created
 * trip"). That is refused HERE, at the one owner, not only in the panel's
 * caller — a second surface calling `adoptTrip` must not be able to resurrect
 * the leak the separate bucket exists to prevent.
 *
 * @returns {boolean} whether anything moved
 */
export function adoptTrip(fromKey, toKey) {
  var from = _str(fromKey, 96);
  var to = _str(toKey, 96);
  if (!from || !to || from === to) return false;
  // A simulation is not a rehearsal: its bucket is neither adopted INTO a trip
  // nor used as a destination for a trip's own work.
  if (from === DASHBOARD_TRIP_KEY || to === DASHBOARD_TRIP_KEY) return false;
  var state = readState();
  var sel = state.selection[from] || {};
  var owned = Object.keys(sel).length > 0 || !!state.days[from] ||
    !!state.pantry[from] || !!state.extras[from];
  if (!owned) return false;
  if (Object.keys(state.selection[to] || {}).length) return false;
  if (sel && Object.keys(sel).length) state.selection[to] = sel;
  if (state.days[from]) state.days[to] = state.days[from];
  if (state.pantry[from]) state.pantry[to] = state.pantry[from];
  if (state.extras[from]) state.extras[to] = state.extras[from];
  delete state.selection[from];
  delete state.days[from];
  delete state.pantry[from];
  delete state.extras[from];
  if (!writeState(state)) return false;
  notify({ action: 'adopt', from: from, to: to });
  return true;
}

/**
 * Carry a trip's work across a change of its IDENTITY.
 *
 * `mealTripKey` identifies a draft with no id by where and when it goes —
 * origin, destination, start — so EDITING A TRIP'S START TIME renamed the trip
 * and left every pick under the old name (user report 2026-12-03: "if we change
 * the time of start (we edit a trip) the meals disappear!"). The identity is
 * derived from the draft, so the only write that knows BOTH names is the one
 * that changes it; this is that seam, and the panel, the card and the pack then
 * read one bucket again without knowing a rename happened.
 *
 * It moves rather than copies (`adoptTrip`: no empty source, no occupied target,
 * never the simulator's bucket), and it only carries when the PLACE is
 * unchanged — origin and destination the same. A trip that now goes somewhere
 * else is a different trip, and its predecessor's picks stay its own.
 *
 * ONE EXCEPTION, and it is a migration rather than a rule: a trip that GAINED AN
 * ID. Picks were filed under the fingerprint (`fp:origin|destination|startDate`)
 * before trips had ids, so the first edit after that change hands this seam a
 * fingerprint source and an `id:` target for the SAME trip — which the place
 * check cannot compare, because an id has no place in it (user request
 * 2026-12-05: "migrate legacy buckets"). The caller passes the draft that was on
 * disk before the edit, so the trip is not in question; the move is the trip
 * ADOPTING the bucket it already had. Without it every legacy trip would keep
 * the shared fingerprint bucket — the collision ids were added to end.
 *
 * @returns {boolean} whether anything moved
 */
export function carryTripIdentity(prevDraft, nextDraft) {
  var prev = prevDraft && typeof prevDraft === 'object' ? prevDraft : null;
  var next = nextDraft && typeof nextDraft === 'object' ? nextDraft : null;
  if (!prev || !next) return false;
  var from = mealTripKey(prev);
  var to = mealTripKey(next);
  if (!from || !to || from === to) return false;
  if (from === DASHBOARD_TRIP_KEY || to === DASHBOARD_TRIP_KEY) return false;
  var place = function (k) {
    return String(k || '').replace(/^fp:/, '').split('|').slice(0, 2).join('|');
  };
  var gainedId = /^fp:/.test(from) && /^id:/.test(to);
  if (!gainedId && place(from) !== place(to)) return false;
  return adoptTrip(from, to);
}

/**
 * Drop the meal work still filed under a FINGERPRINT bucket.
 *
 * `fp:origin|destination|startDate` is the same name for two trips started from
 * the same place on the same day, which is why trips carry an id now. A
 * fingerprint bucket that is NOT the current trip's can only be read by a trip
 * that will never be edited (and so never migrate — see `carryTripIdentity`), so
 * the create that proves the id is live drops them (user request 2026-12-05:
 * "clean orphan buckets").
 *
 * The CURRENT trip's bucket is always kept, whatever its shape, and the two
 * non-trip buckets (`draft:current`, the simulator's) are not fingerprints.
 * Nothing that starts with `id:` is ever touched.
 *
 * Refuses unless the draft is a CREATED trip: a scratch draft has no identity to
 * judge another bucket against.
 *
 * @returns {number} how many buckets were removed
 */
export function pruneLegacyBuckets(draft) {
  var d = (draft && typeof draft === 'object') ? draft : null;
  if (!d || d.created !== true) return 0;
  var keep = mealTripKey(d);
  var ownPlace = String(d.origin || '') + '|' + String(d.destination || '');
  var state = readState();
  // Has this trip's own bucket (the id one) got its picks? Only then is the
  // fingerprint of the SAME place a leftover rather than the trip's work.
  var idOwns = Object.keys(state.selection[keep] || {}).length > 0
    || !!state.days[keep] || !!state.pantry[keep] || !!state.extras[keep];
  var removed = 0;
  var names = ['selection', 'days', 'pantry', 'extras'];
  for (var n = 0; n < names.length; n++) {
    var map = state[names[n]];
    if (!map || typeof map !== 'object') continue;
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!/^fp:/.test(k) || k === keep) continue;
      // The trip's own unmigrated bucket stays until the move has happened — a
      // refused carry must not become a deletion.
      if (k.replace(/^fp:/, '').split('|').slice(0, 2).join('|') === ownPlace && !idOwns) continue;
      delete map[k];
      removed += 1;
    }
  }
  if (!removed) return 0;
  return writeState(state) ? removed : 0;
}

/** What this trip is bringing: `{ [mealId]: count }`. Never null. */
export function getSelection(tripKey) {
  var state = readState();
  var bucket = state.selection[_str(tripKey, 96)];
  return bucket && typeof bucket === 'object' ? bucket : {};
}

/**
 * How this trip's servings are spread over its days: `{ [mealId]: [n, n, …] }`,
 * each array exactly `dayCount` long.
 *
 * A stored split wins; a trip with none DERIVES one with `evenSplit`, so a
 * selection made before day plans existed opens as a day plan without the store
 * being rewritten behind the user's back. Changing the trip's length pads or
 * folds the stored arrays, keeping the sum equal to the trip total.
 *
 * @param {string} tripKey
 * @param {number} dayCount — the plan's day count (the trip's, not the store's)
 * @returns {Object<string, number[]>}
 */
export function getDayPlan(tripKey, dayCount) {
  var state = readState();
  var trip = _str(tripKey, 96);
  var days = Math.max(1, Math.min(60, Math.round(Number(dayCount) || 1)));
  var sel = state.selection[trip] || {};
  var stored = state.days[trip] || {};
  var out = {};
  Object.keys(sel).forEach(function (id) {
    var total = Number(sel[id]) || 0;
    if (total <= 0) return;
    var src = Array.isArray(stored[id]) ? stored[id] : null;
    if (!src) { out[id] = evenSplit(total, days); return; }
    var arr = [];
    for (var i = 0; i < days; i++) arr.push(Math.max(0, Math.round(Number(src[i]) || 0)));
    if (sumOf(arr) !== total) {
      // A torn plan (hand-edited storage, or a meal the old total no longer
      // counts) is re-derived rather than patched: the trip total is the fact.
      out[id] = evenSplit(total, days);
    } else {
      out[id] = arr;
    }
  });
  return out;
}

/**
 * Set one DAY's servings of a meal. The trip total is then the sum of the days,
 * so the shopping list, the pack and the coverage bar never disagree with the
 * day view — there is one quantity, shown two ways.
 *
 * @param {string} tripKey
 * @param {string} mealId
 * @param {number} dayIndex — 0-based
 * @param {number} count — servings on that day
 * @param {number} dayCount — the plan's day count, for seeding the other days
 */
export function setDayServings(tripKey, mealId, dayIndex, count, dayCount) {
  var state = readState();
  var trip = _str(tripKey, 96);
  var id = _str(mealId, 64);
  if (!trip || !id) return false;
  var days = Math.max(1, Math.min(60, Math.round(Number(dayCount) || 1)));
  var idx = Math.max(0, Math.min(days - 1, Math.round(Number(dayIndex) || 0)));
  var n = Math.max(0, Math.min(99, Math.round(Number(count) || 0)));
  if (!state.selection[trip]) state.selection[trip] = {};
  var total = Number(state.selection[trip][id]) || 0;
  var stored = (state.days[trip] && state.days[trip][id]) || null;
  var arr = [];
  var base = stored && sumOf(stored) === total ? stored : evenSplit(total, days);
  for (var i = 0; i < days; i++) arr.push(Math.max(0, Math.round(Number(base[i]) || 0)));
  arr[idx] = n;
  var sum = sumOf(arr);
  if (sum === 0) {
    delete state.selection[trip][id];
    if (state.days[trip]) delete state.days[trip][id];
  } else {
    state.selection[trip][id] = sum;
    if (!state.days[trip]) state.days[trip] = {};
    state.days[trip][id] = arr;
  }
  if (!Object.keys(state.selection[trip]).length) delete state.selection[trip];
  if (state.days[trip] && !Object.keys(state.days[trip]).length) delete state.days[trip];
  if (!writeState(state)) return false;
  notify({ action: 'select-day', trip: trip, id: id, day: idx, count: n });
  return true;
}

/** Set (or clear, at count 0) how many servings of a meal this trip carries. */
export function setSelectionCount(tripKey, mealId, count) {
  var state = readState();
  var trip = _str(tripKey, 96);
  var id = _str(mealId, 64);
  if (!trip || !id) return false;
  var n = Math.max(0, Math.min(99, Math.round(Number(count) || 0)));
  if (!state.selection[trip]) state.selection[trip] = {};
  // An assigned plan is kept in step with the total it is made of: the delta
  // lands on the LAST day (positive) or is taken off the last days that have
  // servings (negative). Re-splitting evenly would silently undo the user's
  // own arrangement every time they touched the trip total.
  var plan = state.days[trip] && state.days[trip][id];
  if (Array.isArray(plan) && plan.length) {
    var delta = n - sumOf(plan);
    if (delta > 0) {
      plan[plan.length - 1] = Math.min(99, (Number(plan[plan.length - 1]) || 0) + delta);
    } else if (delta < 0) {
      var take = -delta;
      for (var i = plan.length - 1; i >= 0 && take > 0; i--) {
        var have = Math.max(0, Number(plan[i]) || 0);
        var cut = Math.min(have, take);
        plan[i] = have - cut;
        take -= cut;
      }
    }
  }
  if (n === 0) {
    delete state.selection[trip][id];
    if (state.days[trip]) delete state.days[trip][id];
  } else {
    state.selection[trip][id] = n;
  }
  if (!Object.keys(state.selection[trip]).length) delete state.selection[trip];
  if (state.days[trip] && !Object.keys(state.days[trip]).length) delete state.days[trip];
  if (!writeState(state)) return false;
  notify({ action: 'select', trip: trip, id: id, count: n });
  return true;
}

export function clearSelection(tripKey) {
  var state = readState();
  var trip = _str(tripKey, 96);
  if (!state.selection[trip]) return false;
  delete state.selection[trip];
  if (state.days[trip]) delete state.days[trip];
  if (!writeState(state)) return false;
  notify({ action: 'clear', trip: trip });
  return true;
}

/** The trip's "I own this" shelf: `{ [itemKey]: true }`. Never null. */
export function getPantry(tripKey) {
  var shelf = readState().pantry[_str(tripKey, 96)];
  return shelf && typeof shelf === 'object' ? shelf : {};
}

/**
 * Mark an ingredient line as owned (or give it back to the list).
 *
 * This IS the shopping list's checkbox: the list is the items this map does not
 * name, so putting one in the cupboard takes it off the list, and putting it
 * back returns it there. There is no parallel "bought" mark — a purchase is
 * ownership, and two states for one fact is how the list and the shelf came to
 * disagree.
 */
export function setPantryItem(tripKey, item, owned) {
  var state = readState();
  var trip = _str(tripKey, 96);
  var key = normalizeItemKey(item);
  if (!trip || !key) return false;
  if (owned) {
    if (!state.pantry[trip]) state.pantry[trip] = {};
    state.pantry[trip][key] = true;
  } else if (state.pantry[trip]) {
    delete state.pantry[trip][key];
    if (!Object.keys(state.pantry[trip]).length) delete state.pantry[trip];
  }
  if (!writeState(state)) return false;
  notify({ action: 'pantry', trip: trip, item: key, owned: !!owned });
  return true;
}

/**
 * The items this trip's list carries that no meal named: added by hand or
 * imported. `{ [itemKey]: { label, meal } }` — never null.
 */
export function getExtras(tripKey) {
  var bucket = readState().extras[_str(tripKey, 96)];
  return bucket && typeof bucket === 'object' ? bucket : {};
}

/**
 * Add one line to the trip's list. The key is the normalised label, so the same
 * item added twice (or added by hand and imported) is one row, and a line that
 * matches a meal ingredient joins THAT row.
 *
 * @returns {string} the item key, or '' when the label is unusable
 */
export function addExtra(tripKey, label, meal) {
  var state = readState();
  var trip = _str(tripKey, 96);
  var text = _str(label, 120);
  var key = normalizeItemKey(text);
  if (!trip || !text || !key) return '';
  if (!state.extras[trip]) state.extras[trip] = {};
  state.extras[trip][key] = { label: text, meal: _str(meal, 80) };
  if (!writeState(state)) return '';
  notify({ action: 'extras', trip: trip, item: key, added: true });
  return key;
}

/** Remove one added line (the list's own "forget this", not a purchase). */
export function removeExtra(tripKey, key) {
  var state = readState();
  var trip = _str(tripKey, 96);
  var item = normalizeItemKey(key);
  if (!trip || !item || !state.extras[trip] || !state.extras[trip][item]) return false;
  delete state.extras[trip][item];
  if (!Object.keys(state.extras[trip]).length) delete state.extras[trip];
  if (!writeState(state)) return false;
  notify({ action: 'extras', trip: trip, item: item, added: false });
  return true;
}

/**
 * Forget everything this trip owns — its picks, its shelf and its added lines.
 * One call, because they are one decision ("start this trip's food over").
 */
export function clearTrip(tripKey) {
  var state = readState();
  var trip = _str(tripKey, 96);
  if (!trip) return false;
  var changed = false;
  if (state.selection[trip]) { delete state.selection[trip]; changed = true; }
  if (state.pantry[trip]) { delete state.pantry[trip]; changed = true; }
  if (state.extras[trip]) { delete state.extras[trip]; changed = true; }
  if (!changed) return false;
  if (!writeState(state)) return false;
  notify({ action: 'clear', trip: trip });
  return true;
}

/** Test/sandbox seam: drop the whole document. */
export function resetLibrary() {
  var store = _store();
  if (!store) return false;
  try { store.removeItem(MEAL_LIBRARY_KEY); } catch (_) { return false; }
  notify({ action: 'reset' });
  return true;
}

/**
 * What this trip's picks still need to BUY — the store's own read-only
 * projection over the ONE derivation in `MealShoppingList.mjs`.
 *
 * The shopping list is derived, never stored; only the two user decisions are
 * persisted (owned → `getPantry`, hand-added → `getExtras`). Those live HERE,
 * so a surface outside the panel (today the Trip Dialer's "still to buy" nudge)
 * must ask this store rather than re-reading `td_meal_library` and re-deriving
 * the list: two derivations would be two answers to "how many do I still
 * need", which is the disagreement the shared service exists to prevent.
 *
 * Returns `{ key, total, owned, toBuy, items }`. Empty `key` (no trip) or a
 * store that cannot be read yields zeros — a caller must treat that as "we
 * could not look", never as "you have everything".
 */
export function shoppingToBuy(draft) {
  var out = { key: '', total: 0, owned: 0, toBuy: 0, items: [] };
  var key = '';
  try { key = surfaceTripKey(draft) || ''; } catch (_) { key = ''; }
  out.key = key;
  if (!key) return out;

  var lib = [];
  try { lib = listLibrary() || []; } catch (_) { lib = []; }
  var byId = {};
  for (var i = 0; i < lib.length; i++) {
    if (lib[i] && lib[i].id) byId[lib[i].id] = lib[i];
  }
  var chosen = {};
  try { chosen = getSelection(key) || {}; } catch (_) { chosen = {}; }
  var pantry = {};
  try { pantry = getPantry(key) || {}; } catch (_) { pantry = {}; }
  var extras = {};
  try { extras = getExtras(key) || {}; } catch (_) { extras = {}; }

  // The ingredient lines are bilingual on the meal, so the list is built in the
  // reader's locale — the same rule the panel and the full widget use.
  var locale = 'en';
  try {
    var loc = (typeof window !== 'undefined' && window.localStorage)
      ? window.localStorage.getItem('td_locale') : null;
    locale = loc === 'es' ? 'es' : 'en';
  } catch (_) { locale = 'en'; }

  var items = [];
  try {
    items = deriveShoppingItems({
      chosen: chosen,
      extras: extras,
      mealById: function (id) { return byId[id] || null; },
      ingredientLines: function (m) { return mealText(m, locale, 'ingredients') || []; },
      mealName: function (m) { return mealText(m, locale, 'name') || ''; },
      normalizeItemKey: normalizeItemKey,
    }) || [];
  } catch (_) { items = []; }

  var counts = { total: items.length, toBuy: items.length, owned: 0 };
  try { counts = countToBuy(items, pantry) || counts; } catch (_) { /* all to buy */ }
  out.items = items;
  out.total = Math.max(0, Math.round(Number(counts.total) || items.length));
  out.toBuy = Math.max(0, Math.round(Number(counts.toBuy) || 0));
  out.owned = Math.max(0, Math.round(Number(counts.owned) || 0));
  return out;
}

export default {
  DASHBOARD_TRIP_KEY,
  MEAL_LIBRARY_KEY,
  MEAL_LIBRARY_VERSION,
  addExtra,
  addMeal,
  adoptTrip,
  clearSelection,
  clearTrip,
  dismissed,
  favorites,
  getDayPlan,
  getExtras,
  getPantry,
  getSelection,
  isDashboardSurface,
  isDismissed,
  isFavorite,
  listLibrary,
  listUserMeals,
  mealTripKey,
  normalizeItemKey,
  normalizeMeal,
  removeAllUserMeals,
  removeExtra,
  removeMeal,
  resetLibrary,
  restoreDismissed,
  setDayServings,
  setDismissed,
  setPantryItem,
  setSelectionCount,
  shoppingToBuy,
  toggleFavorite,
  tripsUsingMeal,
  updateMeal,
};