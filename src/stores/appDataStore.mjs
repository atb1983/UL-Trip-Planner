/**
 * appDataStore.mjs — Shared preload store (Step 1 of data_driven_inversion_plan.md).
 * ================================================================================
 *
 * Minimal initial version: favourites only. Extended in later steps to cover
 * trips, gear library, forecast, and profile (see proposal/data_driven_inversion_plan.md).
 *
 * SINGLETON — one dashboard = one entry screen = one store.
 * No `import` statements — GAS include-pipeline inlines this file, not bundled.
 * Access via `window.appDataStore` (set at the bottom of this file).
 *
 * Pattern mirrors src/panels/FavouritesPanel.mjs (top-level var, window attachment).
 */

var appDataStore = (function () {
  'use strict';

  // ── Private state ────────────────────────────────────────────────────────
  var _favourites = null;   // null = not loaded yet; [] = loaded (empty or populated)
  var _loadPromise = null;  // in-flight promise so concurrent await-ers share one load
  var _crewMembers = null;  // full crew array cache (Phase 3 full-array sync); null = not loaded
  var _subscribers = [];        // legacy unkeyed subscribers (fire on ANY notify)
  var _keyedSubscribers = {};   // key → [callback] (fire on notify(key) only)

  // ── Helpers ──────────────────────────────────────────────────────────────

  /**
   * Announce a data change (reactive badge system — keyed store).
   * Fires the legacy unkeyed subscribers on ANY notify (backwards compat)
   * and the key-specific subscribers for `key`. Consumers that only care
   * about one domain use subscribe('favourites', fn); consumers that want
   * every change keep using subscribe(fn).
   *
   * @param {string} [key] - optional domain key ('favourites' | 'gear' | ...)
   */
  function notify(key) {
    for (var i = 0; i < _subscribers.length; i++) {
      try { _subscribers[i](); } catch (_) { /* subscriber throw shouldn't tank others */ }
    }
    if (key && _keyedSubscribers[key]) {
      var list = _keyedSubscribers[key].slice();
      for (var j = 0; j < list.length; j++) {
        try { list[j](); } catch (_) { /* subscriber throw shouldn't tank others */ }
      }
    }
  }

  function _readLocalStorageFallback() {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem('td_favourite_places');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch (_) { /* defensive */ }
    return [];
  }

  // ── Public API ───────────────────────────────────────────────────────────

  /**
   * Preload favourites from the canonical repository (async), with a
   * localStorage fallback if the repo isn't available. Idempotent:
   * subsequent calls no-op if data is already loaded OR a load is in-flight.
   * Returns a Promise that resolves when the load completes (or fails).
   *
   * Call this once at boot — before globalMountShell() — so data is warm
   * before the dashboard paints.
   *
   * @returns {Promise<void>}
   */
  async function _fetchFavouritePlaces() {
    try {
      // Primary: FavoritePlacesRepository singleton (P5.x canonical).
      // getAll() is async (MongoDB-backed); we await it properly instead of
      // calling it synchronously (which always fell through to localStorage).
      var repo = null;
      if (typeof window !== 'undefined') {
        repo = window.FavoritePlacesRepository;
      }
      if (repo && typeof repo.getAll === 'function') {
        var all = await repo.getAll();
        return Array.isArray(all) ? all : [];
      }
      return _readLocalStorageFallback();
    } catch (e) {
      console.warn('[appDataStore] favorites read failed, falling back to localStorage:', e && e.message ? e.message : e);
      return _readLocalStorageFallback();
    }
  }

  async function preloadAppData() {
    if (_favourites !== null) return;       // already loaded
    if (_loadPromise) return _loadPromise;  // load in-flight — return shared promise so concurrent await-ers resolve together

    _loadPromise = (async function () {
      _favourites = await _fetchFavouritePlaces();
      notify('favourites');
    })();

    // Clear the in-flight reference on settle so a subsequent refresh() can re-load.
    _loadPromise = _loadPromise.then(function () { _loadPromise = null; }, function () { _loadPromise = null; });
    return _loadPromise;
  }

  /**
   * Re-fetch favourites from the server and swap them in.
   *
   * Unlike the old implementation this does NOT null the cache first: every
   * reader (the panel, the dashboard card, the rail badge) calls
   * getFavourites() synchronously, and a null cache makes that getter kick a
   * SECOND load and paint [] until the answer lands — a blank flash in the
   * middle of a background revalidation the user never asked for. The current
   * list stays on screen until the new one is ready.
   *
   * Shares the in-flight promise, so a boot preload, the domain-sync boot pass
   * and a panel save all collapse into one request.
   *
   * @returns {Promise<void>}
   */
  async function refresh() {
    if (_loadPromise) return _loadPromise;
    _loadPromise = (async function () {
      _favourites = await _fetchFavouritePlaces();
      notify('favourites');
    })();
    _loadPromise = _loadPromise.then(function () { _loadPromise = null; }, function () { _loadPromise = null; });
    return _loadPromise;
  }

  /**
   * Returns the cached favourites array. If data hasn't been loaded yet,
   * kicks off an async preload (fire-and-forget) and returns []. The next
   * mount after the preload completes will pick up the real data via the
   * subscribe → refresh path.
   *
   * @returns {Array<object>}
   */
  function getFavourites() {
    if (_favourites === null) {
      // Kick off async load (don't await — synchronous getter must return
      // immediately for the HTML builder). Subscribers will fire refresh
      // when the load completes.
      preloadAppData();
      return [];
    }
    return _favourites;
  }

  /**
   * Register a callback invoked after preloadAppData() completes or
   * refresh() is called. Overloaded (reactive badge system):
   *
   *   subscribe(fn)          — legacy: fires on ANY notify (backwards compat)
   *   subscribe(key, fn)     — keyed:  fires only on notify(key)
   *
   * Typical subscriber: a panel/widget that refreshes when the data it
   * reads changes. Returns an unsubscribe function so the consumer can
   * clean up on unmount.
   *
   * @param {string|Function} keyOrFn - domain key, or legacy callback
   * @param {Function} [fn] - keyed callback (required when key is a string)
   * @returns {Function} unsubscribe — call to remove this subscriber
   */
  function subscribe(keyOrFn, fn) {
    // Legacy unkeyed signature: subscribe(fn).
    if (typeof keyOrFn === 'function') {
      _subscribers.push(keyOrFn);
      return function unsubscribe() {
        var idx = _subscribers.indexOf(keyOrFn);
        if (idx !== -1) _subscribers.splice(idx, 1);
      };
    }
    // Keyed signature: subscribe('favourites', fn).
    if (typeof keyOrFn !== 'string' || typeof fn !== 'function') return function () {};
    if (!_keyedSubscribers[keyOrFn]) _keyedSubscribers[keyOrFn] = [];
    _keyedSubscribers[keyOrFn].push(fn);
    return function unsubscribe() {
      var list = _keyedSubscribers[keyOrFn];
      if (!list) return;
      var idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    };
  }

  /**
   * One-time heal: normalize tags on cached gear items AT LOAD (user
   * request) — legacy items already saved with duplicated / ';'-joined /
   * category-label tags show the old blob everywhere until edited. This
   * cleans them without opening the edit dialog.
   *
   * Kept in lockstep with the gear dialog's save-path normalization
   * (GearEditDialog.html _normalizeGearTags + the category-label drop) and
   * the server's normalizeTags (server/rpc/gear-items.js):
   *   - Flattens array elements AND strings that still carry ';'/','-joined
   *     values (the sheet mirror writes ';'-joined; CSV imports use ',').
   *   - Trims, lowercases, drops empty/'-' entries, dedupes.
   *   - Drops the tag identical to the item's own category label (the old
   *     GearRepository read path auto-pushed the category into tags — it is
   *     its own first-class field, so the duplicate is redundant).
   *
   * Dirty-detecting: mutates items in place and returns true only when an
   * item actually changed, so the caller persists once for existing data
   * (effectively a one-time migration) and clean loads never rewrite
   * storage — while still self-healing any future raw-write path.
   *
   * @param {Array<object>} items  gear items (mutated in place)
   * @returns {boolean} true when at least one item's tags changed
   */
  function healGearTags(items) {
    if (!Array.isArray(items)) return false;
    var changed = false;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || !item.tags) continue;
      var tags = item.tags;
      var parts = [];
      var pushPart = function (t) {
        var s = String(t == null ? '' : t);
        if (s.indexOf(';') !== -1 || s.indexOf(',') !== -1) {
          s.split(/[;,]/).forEach(function (p) { parts.push(p); });
        } else {
          parts.push(s);
        }
      };
      if (Array.isArray(tags)) {
        tags.forEach(pushPart);
      } else if (typeof tags === 'string' && tags.trim()) {
        pushPart(tags);
      }
      var seen = {};
      var out = [];
      parts.forEach(function (t) {
        var clean = String(t == null ? '' : t).trim().toLowerCase();
        if (!clean || clean === '-' || seen[clean]) return;
        seen[clean] = true;
        out.push(clean);
      });
      // Legacy auto-push pollution: a tag identical to the item's own
      // category label is redundant (category is its own field) — same rule
      // as the dialog's save heal.
      var catTag = String(item.category || '').trim().toLowerCase();
      if (catTag) {
        out = out.filter(function (t) { return t !== catTag; });
      }
      if (JSON.stringify(tags) !== JSON.stringify(out)) {
        item.tags = out;
        changed = true;
      }
    }
    return changed;
  }

  /** Persist the gear cache to both storage keys (canonical + legacy
   *  fallback stay in sync — mirrors GearClosetPanel's mutation pattern). */
  function _persistGearCache(items) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
// PR-SEP-6d (audit D7): through the ONE writer. Every hand-written copy of
// `td_gear_closet` + `trip_dialed_master_gear_cache` is a second owner of two
// keys that must stay in lockstep - which is how a confirmed delete came
// back (67 deleted, 53 on the next open). The store is preferred; the raw
// pair remains only as a load-order fallback, so a caller that runs before
// it still persists rather than dropping the write.
//
// SILENT, and only ever called from the read path: this persists the healed
// list the read is about to return, so the caller already has it and no
// surface is showing anything older. Announcing from here re-mounted every
// gear listener from inside a read - mount → gear count → getGearList →
// persist → announce → mount - and booted into `InternalError: too much
// recursion` (user report 2026-12-06). A read canonicalizes storage; it does
// not announce a change it did not make.
      var store = window.gearClosetStore;
      if (store && typeof store.write === 'function') { store.write(items, { silent: true }); return; }
      window.localStorage.setItem('td_gear_closet', JSON.stringify(items));
      window.localStorage.setItem('trip_dialed_master_gear_cache', JSON.stringify(items));
    } catch (_) { /* best-effort — never break the read */ }
  }

  function getGearList() {
    try {
      if (typeof window !== 'undefined') {
        if (Array.isArray(window.cachedGearItems)) {
          // Heal the in-memory cache too (a dirty array may have been set
          // by another seam before the persisted cache was healed).
          var healedMem = healGearTags(window.cachedGearItems);
          // …and the renamed subcategory value, in the same pass.
          if (healGearSubcategories(window.cachedGearItems)) healedMem = true;
          if (healGearActivities(window.cachedGearItems)) healedMem = true;
          // …and a category/subcategory pair that disagrees about which
          // category the row belongs in.
          if (healGearCategories(window.cachedGearItems)) healedMem = true;
          // …and a row that says "nothing more specific" but whose NAME names
          // a group (e.g. a windbreaker stored as Other).
          if (healUnfiledGearCategories(window.cachedGearItems)) healedMem = true;
          // …and a row a description keyword filed as a backpack (a T-shirt, a
          // tick card) — the import bug's stored rows.
          if (healTextRefiledGear(window.cachedGearItems)) healedMem = true;
          // …and a starter-gear row that was seeded before its catalog layer
          // had a subcategory mapping (Backpack).
          if (healSampleGearSubcategories(window.cachedGearItems)) healedMem = true;
          // …and the bands of the app's OWN seeded starter gear, which follow
          // the catalog when the catalog's ratings change.
          if (healSampleGearBands(window.cachedGearItems)) healedMem = true;
          if (healedMem) {
            _persistGearCache(window.cachedGearItems);
          }
          return window.cachedGearItems;
        }
        var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
        if (raw) {
          var p = JSON.parse(raw);
          if (Array.isArray(p)) {
            // One-time heal on load: normalize legacy tags — and the renamed
            // subcategory value ('Camp Layer' → 'Static') — then persist back
            // ONLY when something changed (dirty-detection — clean loads
            // never rewrite storage).
            var healedStored = healGearTags(p);
            if (healGearSubcategories(p)) healedStored = true;
          if (healGearActivities(p)) healedStored = true;
            if (healGearCategories(p)) healedStored = true;
            if (healUnfiledGearCategories(p)) healedStored = true;
            if (healTextRefiledGear(p)) healedStored = true;
            if (healSampleGearSubcategories(p)) healedStored = true;
            if (healSampleGearBands(p)) healedStored = true;
            if (healedStored) {
              _persistGearCache(p);
            }
            window.cachedGearItems = p;
            return p;
          }
        }
      }
    } catch (_) {}
    return [];
  }

  /**
   * Heal renamed subcategory VALUES in the stored gear list — the one-pass
   * migration for the 'Camp Layer' → 'Static' rename
   * (GearTaxonomy.SUBCATEGORY_ALIASES owns the alias table).
   *
   * The value is user data: every item saved before the rename carries
   * `subcategory: 'Clothing 🧥>Camp Layer'`, in the local closet and in the
   * server's gear rows. This rewrites the local copy in one pass and persists
   * it back (the server's rows are migrated by
   * scripts/migrate-gear-vocabulary.mjs, and its read path normalizes
   * until then).
   *
   * Shape-preserving: an array stays an array, a ';'-joined string stays a
   * string, and a value the taxonomy does not own is left untouched.
   * Dirty-detecting like `healGearTags`, so clean loads never rewrite storage.
   *
   * @param {Array<object>} items  gear items (mutated in place)
   * @returns {boolean} true when at least one item's subcategory changed
   */
  function healGearSubcategories(items) {
    if (!Array.isArray(items)) return false;
    var tax = null;
    try { tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { tax = null; }
    if (!tax || typeof tax.normalizeSubcategoryValue !== 'function') return false;
    var changed = false;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      if (item.subcategory != null) {
        // The Head/Neck split runs BEFORE normalization, and the order is the
        // rule: 'Clothing 🧥>Accessories' is a retired bucket that normalizes
        // into Head, so normalizing first would make a Buff stored in that
        // bucket read as Head and the name split below would never see the
        // value it is meant to move. The NAME answers first (a hat is Head, a
        // buff is Neck); only rows the name cannot answer fall through to the
        // scoped retirement (Head). Only rows still in the GENERAL bucket move,
        // and only in Clothing — a deliberate Head/Neck filing is never
        // second-guessed.
        if (typeof tax.accessorySubForName === 'function'
          && typeof tax.retargetSubcategoryValue === 'function') {
          var accSub = tax.accessorySubForName(item.name || item.item || '');
          if (accSub) {
            var tokens = Array.isArray(item.subcategory)
              ? item.subcategory : String(item.subcategory).split(';');
            var allGeneral = tokens.length > 0 && tokens.every(function (tok) {
              var parts = String(tok).split('>');
              return (parts[parts.length - 1] || '').trim().toLowerCase() === 'accessories';
            });
            var catKey = tax.normalizeCategory(item.category);
            if (allGeneral && catKey === 'Clothing') {
              var moved = tax.retargetSubcategoryValue(item.subcategory, accSub);
              if (JSON.stringify(item.subcategory) !== JSON.stringify(moved)) {
                item.subcategory = moved;
                changed = true;
              }
            }
          }
        }
        var before = item.subcategory;
        var after = tax.normalizeSubcategoryValue(before);
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          item.subcategory = after;
          changed = true;
        }
      }
      // Backpack-as-gear: the second half of the same vocabulary pass. A
      // backpack was stored as `Essentials 🧭>Pack` and displayed as its own
      // Backpack category, so the stored value and the shown category said two
      // things; it is a category now (GearTaxonomy.BACKPACK). Relocating needs
      // the taxonomy's own rule — `isBackpackSubcategory` is anchored so a
      // 'Dog Pack' and a 'Pack Liner' are not stolen — and the relocated item
      // drops the sub token, because 'Pack' under a Backpack category is the
      // inconsistency this removes.
      // The rule is the taxonomy's own resolution — the explicit isBackpack
      // flag, a standalone Backpack category, or the 'Pack' sub token — so the
      // heal and every read seam agree about which items are backpacks.
      if (tax.BACKPACK && typeof tax.resolveCategory === 'function'
        && tax.resolveCategory(item) === tax.BACKPACK.key
        && item.category !== tax.BACKPACK.storageId) {
        item.category = tax.BACKPACK.storageId;
        // 'Pack' under a Backpack category is the redundancy being removed;
        // any OTHER token on the item (a mis-stored legacy pair) is kept, so the
        // pass never discards a subcategory it did not come to relocate.
        if (typeof tax.isBackpackSubcategory === 'function' && tax.isBackpackSubcategory(item.subcategory)) {
          item.subcategory = '';
        }
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Heal the stored ACTIVITY vocabulary — the one-pass migration for tags the
   * app does not offer as activities.
   *
   * `bestForActivity` is user data: every row saved before the vocabulary
   * closed, or imported from a file that wrote 'camping'/'climbing', carries a
   * token no chip can render. `GearTaxonomy.normalizeActivityValue` is the ONE
   * normalizer (the closet and the optimizer already drop the token on screen,
   * so leaving it stored is what kept growing it back). Shape-preserving and
   * dirty-detecting, like `healGearSubcategories`: a clean load never rewrites.
   *
   * @param {Array<object>} items  gear items (mutated in place)
   * @returns {boolean} true when at least one item's activity changed
   */
  function healGearActivities(items) {
    if (!Array.isArray(items)) return false;
    var tax = null;
    try { tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { tax = null; }
    if (!tax || typeof tax.normalizeActivityValue !== 'function') return false;
    var changed = false;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || item.bestForActivity == null) continue;
      var before = item.bestForActivity;
      var after = tax.normalizeActivityValue(before);
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        item.bestForActivity = after;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Heal a gear item whose stored CATEGORY disagrees with its stored
   * SUBCATEGORY — the one-pass migration for the mispairing
   * `GearTaxonomy.resolveCategory` reads through
   * (user report: "in the gear checklist some elements aren't shown in their
   * right sections … after ankle liner socks the rest are still showing under
   * clothing … i.e. sunscreen").
   *
   * The rows at issue are stored as `Clothing 🧥 > Sun Protection`: a very
   * ordinary thing to file beside the socks while adding gear, and the gear
   * edit dialog falls back to the FIRST main category — Clothing — for any
   * create with an empty or invalid prefill. The pack groups from
   * `resolveCategory`, so the row rendered under Essentials with its section,
   * while the Gear Closet (`_computeGroups` → `_catLabel(item.category)`) and
   * the Gear Optimizer (`_catKeyFor`, a hand-rolled string match) still filed
   * it under Clothing. One row, three answers — so this rewrites the STORED
   * pair, not the read, and every surface agrees because they all read the
   * same field again.
   *
   * The rule is the taxonomy's (`correctedCategoryPair` — the write side of
   * `resolveCategory`, sharing its ambiguity guard), never a copy of it, so the
   * heal and every read seam cannot disagree about which items are mispaired.
   * Dirty-detecting like `healGearTags`/`healGearSubcategories`, so a clean
   * load never rewrites storage and a second pass is a no-op.
   *
   * The server's own gear rows keep their stored value until an item is next
   * saved (the browser heals on every read of the fetched cache); a
   * server-side migration is the optional complement, not a prerequisite —
   * every surface normalizes on read either way.
   *
   * @param {Array<object>} items  gear items (mutated in place)
   * @returns {boolean} true when at least one item's pair was rewritten
   */
  function healGearCategories(items) {
    if (!Array.isArray(items)) return false;
    var tax = null;
    try { tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { tax = null; }
    if (!tax || typeof tax.correctedCategoryPair !== 'function') return false;
    var changed = false;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item) continue;
      var pair = tax.correctedCategoryPair(item);
      if (!pair) continue;
      item.category = pair.category;
      if (item.subcategory != null) item.subcategory = pair.subcategory;
      changed = true;
    }
    return changed;
  }

  /**
   * File a row that says "nothing more specific" under the group its own NAME
   * names (user report 2026-11-24: "Dark Blue Kiprun Wind 900 UL Windbreaker
   * running jacket … Category Other — this could be detected as clothing→
   * shell").
   *
   * `Other` with no subcategory is the taxonomy's catch-all: the gear dialog's
   * create fallback, an imported row whose file named no group, and the pack's
   * missing-item rows all write it. Nothing on the read path ever revisits
   * that answer, so a row whose own words name a group sat in Other forever
   * while the Auto-Fill detector already answered Clothing › Shell for the very
   * same name. This rewrites the STORED pair once, so the closet, the pack and
   * the edit dialog all agree instead of one surface guessing.
   *
   * Deliberately narrow, in three ways:
   *   • only the catch-all `Other` — a row filed under any real group is the
   *     user's filing, not ours to overrule;
   *   • only with NOTHING more specific stored — a `Other › Electronics` row is
   *     a deliberate subcategory and is left alone;
   *   • only when the name's own words answer a group; a name that names
   *     nothing (or whose answer is Other, e.g. a shoe cover) never moves.
   * The mapping is the taxonomy's (`GearTaxonomy.classifyItemName`, the same
   * ordered table the import path uses), never a copy of it.
   * Dirty-detecting like the other heals: a clean load never rewrites storage
   * and a second pass is a no-op.
   *
   * @param {Array<object>} items  gear items (mutated in place)
   * @returns {boolean} true when at least one item was re-filed
   */
  function healUnfiledGearCategories(items) {
    if (!Array.isArray(items)) return false;
    var tax = null;
    try { tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { tax = null; }
    if (!tax || typeof tax.classifyItemName !== 'function' || typeof tax.normalizeCategory !== 'function') return false;
    var changed = false;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || !item.name) continue;
      if (tax.normalizeCategory(item.category) !== 'Other') continue;
      var sub = item.subcategory;
      var bare = (sub == null)
        || (Array.isArray(sub) ? sub.length === 0 : String(sub).trim() === '');
      if (!bare) continue;
      var pair = tax.classifyItemName(item.name);
      if (!pair || !pair.category) continue;
      item.category = pair.category;
      // Only write a subcategory the name actually names — a bare '' would
      // invent a field the row never carried.
      if (pair.subcategory) item.subcategory = pair.subcategory;
      changed = true;
    }
    return changed;
  }

  /**
   * Heal rows the OLD importer refiled from a description keyword (user reports
   * 2026-12-06: a Kiprun trail running T-SHIRT and a "Tick card" both imported
   * as Backpack › Pack with a derived comfort weight — that category is the
   * pack's CARRY role, so a shirt stood in for the trip's backpack — and a pair
   * of running tights imported as Shelter › Stakes because its notes mentioned
   * "an elastic belt with a cord").
   *
   * The RULE lives with the classifier that caused it
   * (`globalGearDetection.repairTextRefiledRows`): the row is refiled only when
   * its own NAME classes into another canonical category AND the stored one is
   * what the row's notes reproduce — so a real pack, a liner, a cover and a row
   * whose notes agree with its name are all left alone. This function is the
   * ONE-PASS, PERSISTING half: the import path now classifies from the name, and
   * rows already stored keep their bad category until something rewrites them.
   *
   * Dirty-detecting like its siblings: a clean load never rewrites storage and
   * a second pass is a no-op. Fail-open without the detector bridge.
   *
   * @param {Array<object>} items  gear items (mutated in place)
   * @returns {boolean} true when at least one row was refiled
   */
  function healTextRefiledGear(items) {
    if (!Array.isArray(items) || !items.length) return false;
    var det = null;
    try { det = (typeof window !== 'undefined' && window.globalGearDetection) ? window.globalGearDetection : null; } catch (_) { det = null; }
    if (!det || typeof det.repairTextRefiledRows !== 'function') return false;
    try { return det.repairTextRefiledRows(items) === true; } catch (_) { return false; }
  }

  /**
   * Heal the temperature / activity BANDS of the app's own seeded gear — the
   * starter closet written by `globalGenerateSampleGear` — against the canonical
   * catalog row of the same name (user report: "the best for temperatures are
   * very unrealistic … some normal down jacket that is best for <0°C · 0–2°C,
   * but also the UL down jacket version that is good at the same values").
   *
   * A seeded item's `bestForTemp`/`bestForActivity` are a COPY of a catalog row,
   * so retuning the catalog (a lighter UL garment now covers a warmer, narrower
   * window) leaves every already-seeded closet claiming the old bands — the
   * closet chips, the pack's detail popover and the advice all read the stored
   * copy. This refreshes that copy in one pass, and ONLY for items tagged
   * `sample`: user-owned gear is never touched, because its bands are the user's
   * own judgement rather than the catalog's.
   *
   * The mapping is the engine's (`GearKit.catalogRouteFor` + `catalogBandsFor`,
   * the same pair the seeder uses), so the heal and `globalGenerateSampleGear`
   * cannot disagree about what a row means. Dirty-detecting like the other
   * heals: a clean load never rewrites storage and a second pass is a no-op, and
   * an item with no catalog twin is left byte-identical.
   *
   * The server's own copies keep their stored bands until an item is next saved
   * (the browser heals on every read of the fetched cache) — the same contract
   * as `healGearSubcategories`/`healGearCategories`.
   *
   * @param {Array<object>} items  gear items (mutated in place)
   * @returns {boolean} true when at least one item's bands changed
   */
  function healSampleGearBands(items) {
    if (!Array.isArray(items)) return false;
    var kit = null;
    try { kit = (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null; } catch (_) { kit = null; }
    if (!kit || typeof kit.catalogRouteFor !== 'function' || typeof kit.catalogBandsFor !== 'function') return false;
    var changed = false;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || !item.name) continue;
      var tags = Array.isArray(item.tags) ? item.tags : String(item.tags == null ? '' : item.tags).split(/[;,]/);
      var isSample = false;
      for (var t = 0; t < tags.length; t++) {
        if (String(tags[t]).trim() === 'sample') { isSample = true; break; }
      }
      if (!isSample) continue;
      var route = kit.catalogRouteFor(item.name);
      if (!route) continue;
      var bands = kit.catalogBandsFor(route.catKey, route.row);
      if (item.bestForTemp !== bands.bestForTemp) {
        item.bestForTemp = bands.bestForTemp;
        changed = true;
      }
      if (item.bestForActivity !== bands.bestForActivity) {
        item.bestForActivity = bands.bestForActivity;
        changed = true;
      }
    }
    return changed;
  }

  /**
   * File an UNFILED starter-gear row under the subcategory its catalog layer
   * owns — the one-pass migration for a closet seeded while the seeder's
   * layer→sub map was missing that category (user report: "the backpack items
   * aren't shown under the correct subcategory").
   *
   * The Backpack category had no entry in the seeder's map, so all four
   * generated packs were written with `subcategory: []`; the closet groups on
   * that field, so it drew a duplicate "Backpack" sub-group and the category
   * icon instead of Pack / Pack Liner / Waterproof Cover with their own icons.
   * Re-importing would duplicate the rows, so the fix reaches an existing
   * closet here instead.
   *
   * Deliberately narrow: only `sample`-tagged rows, only a MISSING or EMPTY
   * subcategory, and only when the stored category agrees with the catalog's
   * own storage id (a row the user has since filed somewhere else is theirs,
   * not ours). Both the mapping and the row lookup are GearKit's — the same
   * `sampleSubcategoryFor` the seeder calls, so the two cannot drift.
   * Dirty-detecting, so a clean load never rewrites storage.
   *
   * @param {Array<object>} items  gear items (mutated in place)
   * @returns {boolean} true when at least one item gained a subcategory
   */
  function healSampleGearSubcategories(items) {
    if (!Array.isArray(items)) return false;
    var kit = null;
    var tax = null;
    try {
      kit = (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null;
      tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
    } catch (_) { kit = null; tax = null; }
    if (!kit || !tax) return false;
    if (typeof kit.catalogRouteFor !== 'function' || typeof kit.sampleSubcategoryFor !== 'function') return false;
    if (typeof tax.storageId !== 'function') return false;
    var changed = false;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || !item.name) continue;
      var tags = Array.isArray(item.tags) ? item.tags : String(item.tags == null ? '' : item.tags).split(/[;,]/);
      var isSample = false;
      for (var t = 0; t < tags.length; t++) {
        if (String(tags[t]).trim() === 'sample') { isSample = true; break; }
      }
      if (!isSample) continue;
      var sub = item.subcategory;
      var isEmpty = sub == null || sub === '' || (Array.isArray(sub) && sub.length === 0);
      if (!isEmpty) continue;
      var route = kit.catalogRouteFor(item.name);
      if (!route) continue;
      var subName = kit.sampleSubcategoryFor(route.catKey, route.row && route.row.layer);
      if (!subName) continue;
      var storageCat = tax.storageId(route.catKey);
      // A row the user re-filed under another category is not ours to file.
      if (item.category && item.category !== storageCat) continue;
      var token = storageCat + '>' + subName;
      // Shape-preserving, like `healGearSubcategories`: a '' stays a string,
      // an empty array stays an array.
      item.subcategory = (typeof sub === 'string') ? token : [token];
      changed = true;
    }
    return changed;
  }

  /**
   * Collapse duplicate "self" entries in a crew array. ModalsController
   * seeds crew_explorers_list with the logged-in user under a real per-user
   * id, while CrewPanel also inserts the same person as the placeholder
   * memberId '__self__' (Trip Leader). Both are active explorers, so count
   * consumers (TripDialer readiness, Active-Trip pack weight, Briefing crew
   * count) would see "2 members" for a solo user — including after the
   * adventure crew plugin is disabled, since the stale __self__ entry
   * persists in localStorage. Mirrors the trip designer's renderer rule:
   * same normalized name → keep the real entry, drop the placeholder.
   *
   * @param {Array<object>} members
   * @returns {Array<object>} deduped array (input order preserved)
   */
  function _dedupeCrewSelf(members) {
    if (!Array.isArray(members) || members.length < 2) return members;
    var isPlaceholder = function (m) {
      return !!m && (m.id === 'explorer_0' || m.memberId === 'explorer_0' ||
                     m.id === '__self__' || m.memberId === '__self__');
    };
    var realByName = {};  // name → first real entry (wins over placeholders)
    var keepIdx = {};     // name → index of the single entry to keep
    var keepIsPh = {};    // name → true when the kept entry is a placeholder
    var drop = {};        // index → true for entries to remove
    for (var di = 0; di < members.length; di++) {
      var dm = members[di];
      if (!dm) continue;
      var dnm = String(dm.name || '').trim().toLowerCase();
      if (!dnm) continue;
      var isPh = isPlaceholder(dm);
      if (isPh) {
        if (realByName[dnm] || keepIsPh[dnm]) { drop[di] = true; continue; }
        keepIdx[dnm] = di;
        keepIsPh[dnm] = true;
        continue;
      }
      // Real entry: wins over any placeholder with the same name.
      if (realByName[dnm]) { drop[di] = true; continue; }
      if (keepIsPh[dnm]) drop[keepIdx[dnm]] = true; // replace the placeholder
      realByName[dnm] = dm;
      keepIdx[dnm] = di;
      keepIsPh[dnm] = false;
    }
    var out = [];
    for (var oi = 0; oi < members.length; oi++) {
      if (!drop[oi]) out.push(members[oi]);
    }
    return out;
  }

  /**
   * Full crew member array (Phase 3 full-array sync — reactive badge
   * system). Lazy-loads the same localStorage lists the Crew panel writes
   * (`crew_explorers_list` + `crew_partners_list`) and caches them.
   * Producers swap the fresh in-memory array in via setCrewMembers() BEFORE
   * notify('crew'), so subscribers re-reading here never see a stale cache.
   * Self-duplicate entries (CrewPanel's '__self__' + ModalsController's
   * real per-user seed) are collapsed — see _dedupeCrewSelf.
   *
   * @returns {Array<object>}
   */
  function getCrewMembers() {
    if (Array.isArray(_crewMembers)) return _crewMembers;
    var list = [];
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var rawExp = window.localStorage.getItem('crew_explorers_list');
        if (rawExp) { var e = JSON.parse(rawExp); if (Array.isArray(e)) list = list.concat(e); }
        var rawPrt = window.localStorage.getItem('crew_partners_list');
        if (rawPrt) { var p = JSON.parse(rawPrt); if (Array.isArray(p)) list = list.concat(p); }
      }
    } catch (_) { /* localStorage may be unavailable */ }
    _crewMembers = _dedupeCrewSelf(list);
    return _crewMembers;
  }

  /**
   * Swap the cached crew array (the array-swap half of the notify pattern).
   * Producers call this with their fresh list BEFORE notify('crew') so
   * subscribers that re-read getCrewMembers() see current data. Defensive:
   * non-array input empties the cache. Self-duplicate entries are collapsed
   * the same way as the persisted-load path (see _dedupeCrewSelf).
   *
   * @param {Array<object>} members
   * @returns {Array<object>} the stored array
   */
  function setCrewMembers(members) {
    _crewMembers = _dedupeCrewSelf(Array.isArray(members) ? members : []);
    return _crewMembers;
  }

  /**
   * Crew member count (Phase 3 — reactive badge system).
   * Delegates to the full-array bucket so the count always reflects the
   * latest swapped-in crew list. Note: before the Crew panel has pushed,
   * this reads the persisted explorer/partner lists; after a push it
   * reflects the panel's in-memory list (which may include the self
   * member) — the same number the rail badge receives via the
   * `crew:changed` bus payload, so the two stay in lockstep.
   *
   * @returns {number}
   */
  function getCrewCount() {
    var members = getCrewMembers();
    return Array.isArray(members) ? members.length : 0;
  }

  /**
   * Gear item count (Phase 3 — reactive badge system).
   * Length of the cached gear list (see getGearList). Count-only getter
   * so keyed 'gear' subscribers have a single source of truth.
   *
   * @returns {number}
   */
  function getGearCount() {
    try {
      var list = getGearList();
      return Array.isArray(list) ? list.length : 0;
    } catch (_) { /* defensive */ }
    return 0;
  }

  // ── Domain sync: revalidate server-owned domains per SESSION ────────────
  //
  // Hydration used to be MOUNT-driven: a reload painted the device mirror and
  // nothing asked the server until the owning panel opened, so a change made in
  // the mobile app or on another computer stayed invisible until then (user
  // report 2026-11: gear closet; same shape wherever a panel is the only
  // caller of a list RPC). Favourites had a boot preload; the rest did not.
  //
  // Every server-owned domain registers ONE hydrate function here. The registry
  // runs them at boot and again when the tab becomes visible / the browser
  // comes back online / the window regains focus, with a per-domain floor so a
  // focus storm cannot become a request storm. Hydration goes through the
  // OWNING store's refresh (gearClosetStore.refresh, PlannedTrips.refresh, this
  // store's refresh), which keeps that domain's mutation guards, tombstones and
  // announcements in charge — this module never writes a domain's data.
  //
  // A domain may declare a `revisionKey` (gear, favourites, plannedTrips,
  // crew, savedRoutes). Foreground passes read the server's per-domain
  // revisions first and hydrate only domains whose counter moved; boot still
  // hydrates everything (a fresh page has no trustworthy baseline). A failed
  // revision read falls back to hydrating all — correctness before traffic.
  //
  // Local-only domains do NOT belong here: discovery places
  // (`td_discovery_places`) have no server list to re-read.
  // The server's revision names and this registry's ids differ for the
  // multi-word domains, and the cross-tab signal speaks the SERVER's names
  // (`server/rpc/sync-revisions.js`). One map, so a change announced by a
  // mutation in another tab lands on the hydrate that owns it.
  var CROSS_TAB_DOMAINS = {
    gear: 'gear',
    favourites: 'favourites',
    plannedTrips: 'planned-trips',
    crew: 'crew',
    savedRoutes: 'saved-routes'
  };
  var _domains = {};
  var _domainRevisions = {}; // domain id → revision actually hydrated
  var _syncStarted = false;
  var _lastFocusRun = 0;
  var FOREGROUND_MIN_INTERVAL_MS = 5 * 60 * 1000;
  var FOCUS_DEBOUNCE_MS = 30 * 1000;

  /**
   * Register a server-owned domain for session revalidation.
   * @param {{id: string, hydrate: Function, minIntervalMs?: number, revisionKey?: string}} domain
   * @returns {boolean} true when the domain was accepted
   */
  function registerDomain(domain) {
    if (!domain || !domain.id || typeof domain.hydrate !== 'function') return false;
    _domains[domain.id] = {
      hydrate: domain.hydrate,
      revisionKey: typeof domain.revisionKey === 'string' ? domain.revisionKey : '',
      minIntervalMs: Number(domain.minIntervalMs) > 0 ? Number(domain.minIntervalMs) : FOREGROUND_MIN_INTERVAL_MS,
      lastAttempt: 0,
      inflight: null
    };
    // Module scripts (`planned-trips`, `saved-routes-sync`) evaluate AFTER the
    // classic boot block that calls startDomainSync(), so their registration
    // is late. A started registry still owes them their boot pass — otherwise
    // they would only hydrate on the first foreground trigger.
    if (_syncStarted) refreshDomain(domain.id, 'boot');
    return true;
  }

  /**
   * The server's per-domain mutation counters, or null when the transport is
   * not there yet / the call failed. Null means "hydrate everything": a stale
   * mirror is worse than an extra request.
   */
  function _fetchRevisions() {
    var api = (typeof window !== 'undefined' && window.API) || null;
    if (!api || typeof api.rpc !== 'function') return Promise.resolve(null);
    try {
      return Promise.resolve(api.rpc('getSyncRevisions')).then(
        function (result) {
          return result && typeof result === 'object' && !Array.isArray(result) ? result : null;
        },
        function () { return null; }
      );
    } catch (_) { return Promise.resolve(null); }
  }

  /** True when this domain has no recorded revision or the server's moved. */
  function _revisionChanged(id, revisions) {
    var d = _domains[id];
    if (!d || !d.revisionKey) return true;
    if (!Object.prototype.hasOwnProperty.call(revisions, d.revisionKey)) return true;
    return _domainRevisions[id] !== revisions[d.revisionKey];
  }

  function _isOnline() {
    try { return typeof navigator === 'undefined' || navigator.onLine !== false; } catch (_) { return true; }
  }

  /**
   * Revalidate ONE domain. Boot ignores the floor (it runs once per page); the
   * foreground triggers respect it. A hydrate failure is contained to its own
   * domain and never rejects the batch — being offline must not break the app.
   */
  function refreshDomain(id, reason) {
    var d = _domains[id];
    if (!d) return Promise.resolve(false);
    // `cross-tab` bypasses the floor like `boot` does: the change has already
    // happened elsewhere, so waiting out a foreground interval would keep this
    // tab's mirror wrong for minutes.
    if (reason !== 'boot' && reason !== 'cross-tab' && Date.now() - d.lastAttempt < d.minIntervalMs) return Promise.resolve(false);
    if (d.inflight) return d.inflight;
    if (!_isOnline()) return Promise.resolve(false);
    d.lastAttempt = Date.now();
    d.inflight = Promise.resolve()
      .then(function () { return d.hydrate(); })
      .then(function (result) { d.inflight = null; return result; }, function () { d.inflight = null; return false; });
    return d.inflight;
  }

  /**
   * Revalidate the registered domains (boot / foreground / online).
   * Boot hydrates all and records the revisions it saw; every later pass asks
   * for revisions first and skips the domains that did not move.
   */
  function refreshDomains(reason) {
    var ids = Object.keys(_domains);
    if (!ids.length) return Promise.resolve([]);
    var hasRevisions = ids.some(function (id) { return !!_domains[id].revisionKey; });
    if (!hasRevisions) {
      return Promise.all(ids.map(function (id) { return refreshDomain(id, reason); }));
    }

    return _fetchRevisions().then(function (revisions) {
      var runIds = [];
      var runs = [];
      ids.forEach(function (id) {
        if (reason !== 'boot' && revisions && !_revisionChanged(id, revisions)) return;
        runIds.push(id);
        runs.push(refreshDomain(id, reason));
      });
      return Promise.all(runs).then(function (results) {
        if (!revisions) return results;
        results.forEach(function (result, index) {
          var id = runIds[index];
          var d = _domains[id];
          // Only a hydrate that actually ran and did not fail counts as a
          // baseline — otherwise the next foreground pass would skip the
          // domain whose refresh failed.
          if (!d || !d.revisionKey || result === false) return;
          if (Object.prototype.hasOwnProperty.call(revisions, d.revisionKey)) {
            _domainRevisions[id] = revisions[d.revisionKey];
          }
        });
        return results;
      });
    });
  }

  /**
   * Start the session-level revalidation triggers. Idempotent; safe to call
   * before authentication has resolved — the device copy is already painted and
   * each domain's hydrate is best-effort.
   */
  function startDomainSync() {
    if (_syncStarted) return;
    _syncStarted = true;
    // Boot pass: fills the mirror gap left by ANOTHER device before the user
    // opens anything. Deliberately not awaited by the mount path.
    refreshDomains('boot');
    try {
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
          if (typeof document.visibilityState === 'string' && document.visibilityState !== 'visible') return;
          refreshDomains('foreground');
        });
      }
      if (typeof window !== 'undefined' && window.addEventListener) {
        // Another tab wrote to the account: refresh ONLY the domain it named,
        // through the same registered hydrate a foreground pass uses (so the
        // owning store's tombstones, epoch and announcements stay in charge).
        window.addEventListener('td:domain-changed', function (event) {
          var detail = event && event.detail;
          var domain = detail && detail.domain;
          if (!domain) return;
          var id = CROSS_TAB_DOMAINS[domain] || domain;
          if (!_domains[id]) return;
          refreshDomain(id, 'cross-tab');
        });
        window.addEventListener('online', function () { refreshDomains('online'); });
        window.addEventListener('focus', function () {
          // Returning to the tab fires focus constantly (every click between
          // windows), so debounce the fan-out; visibilitychange/online still
          // carry the important transitions.
          if (Date.now() - _lastFocusRun < FOCUS_DEBOUNCE_MS) return;
          _lastFocusRun = Date.now();
          refreshDomains('foreground');
        });
      }
    } catch (_) { /* the boot pass already ran; listeners are progressive */ }
  }

  // Favourites is this store's own domain, registered here so the boot pass has
  // at least one real revalidation even before the other stores load.
  registerDomain({ id: 'favourites', hydrate: refresh });

  // ── Frozen API ───────────────────────────────────────────────────────────

  return {
    preloadAppData: preloadAppData,
    registerDomain: registerDomain,
    refreshDomain: refreshDomain,
    refreshDomains: refreshDomains,
    startDomainSync: startDomainSync,
    getFavourites: getFavourites,
    getGearList: getGearList,
    healGearTags: healGearTags,
    healGearSubcategories: healGearSubcategories,
    healGearCategories: healGearCategories,
    healUnfiledGearCategories: healUnfiledGearCategories,
    healTextRefiledGear: healTextRefiledGear,
    healSampleGearBands: healSampleGearBands,
    healSampleGearSubcategories: healSampleGearSubcategories,
    getCrewMembers: getCrewMembers,
    setCrewMembers: setCrewMembers,
    getCrewCount: getCrewCount,
    getGearCount: getGearCount,
    subscribe: subscribe,
    notify: notify,
    refresh: refresh
  };
})();

if (typeof window !== 'undefined') {
  window.appDataStore = appDataStore;
}
