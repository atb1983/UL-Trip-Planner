/**
 * GearPackCore.mjs — Gear Pack pure logic + data access + closet-drift.
 * =============================================================================
 * Extracted from GearPackWidget.mjs (decomposition). Contains everything the
 * pack needs that does NOT depend on the widget mount/event layer: HTML
 * escaping + URL guards, trip-draft + checklist + ghost + weight-override
 * persistence, the canonical checklist mutation transitions, the closet-drift
 * snapshot checker, layer/category
 * classification (via the window.GearTaxonomy / window.GearKit bridges),
 * weather context, MUST/AUTO tagging and the mandatory-gap scan.
 *
 * This module is a real ESM module mirrored to /js/widgets/GearPackCore.mjs.
 * It attaches NO window globals; GearPackWidget.mjs imports these functions.
 * Test sandboxes inject the stripped source so the same names resolve.
 */

'use strict';


  // ── Helpers ──────────────────────────────────────────────────────────

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Only allow http/https product URLs (no javascript: / data: schemes).
  function _safeUrl(value) {
    var url = String(value || '').trim();
    if (/^https?:\/\//i.test(url)) return url;
    // Allow stored photo data URLs (common for gear item images) but never
    // non-image data payloads or scriptable schemes.
    if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(url)) return url;
    return '';
  }

  // Render real gear tags as dh-tag chips, falling back to the subcategory
  // caption when the item has no tags. Handles array and comma-separated
  // string tag shapes (GearRepository stores a joined cell).
  function _tagChips(item, fallback) {
    var tags = (item && item.tags) || [];
    if (typeof tags === 'string') {
      tags = tags.split(/[,;]/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    if (!Array.isArray(tags)) tags = [];
    if (!tags.length) return '<span class="dh-tag">' + _esc(fallback) + '</span>';
    var out = '';
    for (var ti = 0; ti < tags.length && ti < 4; ti++) {
      out += '<span class="dh-tag">' + _esc(tags[ti]) + '</span>';
    }
    return out;
  }

  function _fmtWt(g) {
    // Shared weight formatter (GearKit — same as the Gear Optimizer).
    var gk = _gk();
    return gk ? gk.fmtWt(g) : '--';
  }

  // ── Shared gear-item detail popover ──────────────────────────────────
  // The row-hover dialog is the SAME dialog the Gear Optimizer shows on cell
  // hover (user request: "make this shareable"). The body markup + styles
  // come from src/components/GearItemDetail.mjs (window.GearItemDetail,
  // included in the shell module block before this widget). This wrapper
  // degrades to a minimal fallback if the shared module is absent (test
  // sandboxes without the include) — the fallback is a close + actions only,
  // never a second full markup source.
  function _detailPopover(o) {
    if (typeof window !== 'undefined' && window.GearItemDetail && typeof window.GearItemDetail.render === 'function') {
      return window.GearItemDetail.render(o);
    }
    // Tier badges in their own row BELOW the head/photo (user request) — the
    // shared GearItemDetail.render moved them out of the title; this no-
    // GearItemDetail fallback keeps the same layout (no photo here, so the
    // badges sit right under the header).
    var head = '<div class="dh-head"><div class="dt">' + _esc(o.name || '') + '</div>' + (o.closeHtml || '') + '</div>';
    var badges = o.badgeHtml ? '<div class="dh-badges">' + o.badgeHtml + '</div>' : '';
    var meta = o.metaHtml ? '<div class="dh-meta dm gp-dp-meta">' + o.metaHtml + '</div>' : '';
    // The caller's pack facts block is already wrapped (`_packSpecHtml`), so the
    // fallback and the shared renderer place the same markup in the same spot.
    var spec = o.specHtml || '';
    var actions = o.actionsHtml ? '<div class="dla gp-dp-actions">' + o.actionsHtml + '</div>' : '';
    return head + badges + meta + spec + actions;
  }

  // ── Data access ──────────────────────────────────────────────────────

  // The draft is read by several row/plan helpers in one paint, so cache the
  // parsed object by its raw text. Callers get a shallow copy: one caller
  // editing the draft must not change the cached read for the next one.
  var _draftCacheRaw = null;
  var _draftCacheVal = null;
  function _readDraft() {
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_shell_designer_draft');
      if (!raw) { _draftCacheRaw = null; _draftCacheVal = null; return null; }
      if (raw === _draftCacheRaw && _draftCacheVal) return Object.assign({}, _draftCacheVal);
      var p = JSON.parse(raw);
      if (p && p.origin) {
        _draftCacheRaw = raw;
        _draftCacheVal = p;
        return Object.assign({}, p);
      }
    } catch (_) {}
    return null;
  }

  // UX audit Rec 4: read the active-trip confirmation state
  // (td_active_trip_confirm_state — same key ActiveTripView uses) so the
  // confirm bar only shows in pre-deploy and hides once confirmed.
  /**
   * Does the checklist hold at least one ticked row? The boot reconcile asks it
   * to tell a RESTARTED pack (rows ticked, plan re-derived — re-stamp, the
   * 2026-11-20 rule) from a pack nobody ever packed (0 ticked, so the stored
   * confirmation belongs to another trip or another pack).
   */
  function _bootPackHoldsSomethingPacked() {
    try {
      var raw = _gearGet('td_gear_checklist');
      var doc = raw ? JSON.parse(raw) : null;
      if (!doc || typeof doc !== 'object') return false;
      for (var k in doc) {
        if (Object.prototype.hasOwnProperty.call(doc, k) && doc[k]) return true;
      }
    } catch (_) { return false; }
    return false;
  }

  function _readConfirmState() {
    try {
      // SURFACE-RESOLVED (see SIMULATOR_GEAR_KEYS): the dashboard reads its own
      // confirmation, the trip reads the Active Trip's.
      var raw = _gearGet('td_active_trip_confirm_state');
      if (raw) { var p = JSON.parse(raw); if (p && typeof p === 'object') return p; }
    } catch (_) {}
    return { weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' };
  }

  // ── WHICH pack a surface owns: the simulator's or the trip's ─────────
  //
  // The dashboard is the SIMULATOR — a place to explore a scenario, not a view
  // of the trip already under way. The pack keys did not follow that rule: one
  // `td_gear_checklist` held both, so packing from the dashboard put rows in
  // the real trip's gear pack and the trip then showed gear its user never
  // packed for it (user report: "if adding meals in the dashboard mode, I see
  // them in the active trip mode as well" — the same rule the meal store
  // states in `mealLibraryStore.surfaceTripKey`).
  //
  // The split is by KEY, not by row: the simulator writes its own documents
  // (`td_gear_sim_*`), the trip keeps the canonical ones, and every read/write
  // below resolves through these helpers — so no surface can show one pack's
  // rows beside another pack's count.
  //
  // WHICH keys are per-surface: every one that is a decision about ONE pack —
  // the checklist, the used / worn split, the ghost (packed-but-not-in-closet)
  // map, the plan-authorship rows, the undo snapshot, the picks a pack was built
  // from (`td_gear_pack_picks`, see PACK_PICKS_KEY), and the AUTO/MANUAL sync
  // mode the planner's chip flips (which is what puts the plan's derived rows
  // on the list). Deliberately NOT split: `td_gear_pack_weight_overrides` (the
  // user's own numbers for their own gear), `td_gear_pack_strategy` (the
  // device's mode preference) and the two saved-template keys — none of those
  // is a statement about one pack.
  //
  // No migration: the trip's documents stay exactly where they are, and the
  // sandbox starts empty. Moving the existing checklist into `td_gear_sim_*`
  // would push a real pack into the sandbox — the same mixing, the other way.
  var SIMULATOR_GEAR_KEYS = {
    td_gear_checklist: 'td_gear_sim_checklist',
    td_gear_used_state: 'td_gear_sim_used_state',
    td_gear_worn_state: 'td_gear_sim_worn_state',
    td_gear_packed_missing: 'td_gear_sim_packed_missing',
    td_gear_plan_rows: 'td_gear_sim_plan_rows',
    td_gear_pack_snapshot: 'td_gear_sim_pack_snapshot',
    td_gear_pack_excluded: 'td_gear_sim_pack_excluded',
    td_gear_pack_excluded_basis: 'td_gear_sim_pack_excluded_basis',
    td_gear_pack_picks: 'td_gear_sim_pack_picks',
    htfp_pack_mode: 'td_gear_sim_pack_mode',
    // The pack's CONFIRMATION is a statement about one pack too: the dashboard
    // confirming its own sandbox must not confirm the trip's (user report
    // 2026-12-12: the Edit Pack footer asked to confirm the gear checklist
    // again after the press, because the simulator refused to write it at all).
    td_active_trip_confirm_state: 'td_gear_sim_confirm_state'
  };

  /**
   * Is the surface asking the DASHBOARD (the simulator)?
   *
   * Only an EXPLICIT dashboard mode counts. A surface that states no mode (a
   * widget mounted outside the shell, a Node suite) keeps the TRIP's semantics,
   * because "which pack am I packing" is not a question a missing global may
   * answer.
   */
  function gearPackIsSimulatorSurface() {
    try {
      return !!(typeof window !== 'undefined' && window.globalShellMode
        && window.globalShellMode.currentMode === 'dashboard');
    } catch (_) { return false; }
  }

  /**
   * The storage key `name` lives under on `surface`.
   *
   * `surface` is 'trip' | 'simulator' | undefined. Undefined asks the shell
   * (the normal case). 'trip' exists for the lifecycle writes that are about
   * the TRIP's pack whatever mode is on screen: a fresh trip resets that pack
   * even when the user creates the trip from the dashboard.
   *
   * A key that is not per-surface resolves to itself, so device-wide settings
   * need no branch of their own.
   */
  function gearPackStorageKey(name, surface) {
    var k = String(name || '');
    if (!Object.prototype.hasOwnProperty.call(SIMULATOR_GEAR_KEYS, k)) return k;
    var sim = surface === 'simulator' ? true
      : surface === 'trip' ? false
        : gearPackIsSimulatorSurface();
    return sim ? SIMULATOR_GEAR_KEYS[k] : k;
  }

  // The ONE place this module touches localStorage for a pack key. Reading the
  // key literal anywhere else is how a second copy of the surface rule appears.
  /**
   * Read a gear store value.
   *
   * THE GATE IS THE TRIP'S OWN COPY OF THE LIST, so a missing local key is not
   * an empty pack: a trip opened on a device that never wrote `td_gear_checklist`
   * (a new device, cleared storage, a draft restored from the server) still
   * states the list its gear section carries. The fallback is READ-ONLY — a
   * write still goes through `_gearSet`, which publishes the section — so this
   * cannot become a second place to edit the checklist.
   */
  // One synchronous paint reads the same pack key several times (progress,
  // render, side cards). Cache those raw reads for the paint's duration; any
  // write clears the cache so a later read in the same paint sees the write.
  var _gearReadDepth = 0;
  var _gearReadCache = null;
  var _gearMemo = null;
  // Per-paint identity caches for the classifiers (`_layer`, `_catOfItem`,
  // owned-slot facts). One mount asks the same questions about the same 500
  // closet rows thousands of times; the string-key caches still rebuilt a key
  // string on every call. WeakMap lookups are per object and die with the
  // paint (or on any write, through `_gearReadClear`).
  var _paintWeak = null;
  // Owned-item index: one record per closet item per mount. A pack write
  // clears the read cache (`_gearReadClear`) but must NOT discard this index —
  // category/layer/mode/axes depend on the item and the taxonomy, not on what
  // was ticked.
  var _ownedFactsWeak = null;
  function _weakPerPaint(kind) {
    if (!_paintWeak || typeof WeakMap !== 'function') return null;
    if (!_paintWeak[kind]) _paintWeak[kind] = new WeakMap();
    return _paintWeak[kind];
  }
  function gearPackWithReadCache(fn) {
    if (typeof fn !== 'function') return undefined;
    if (_gearReadDepth > 0) return fn();
    _gearReadDepth = 1;
    _gearReadCache = {};
    _gearMemo = {};
    _paintWeak = {};
    _ownedFactsWeak = (typeof WeakMap === 'function') ? new WeakMap() : null;
    try { return fn(); } finally { _gearReadDepth = 0; _gearReadCache = null; _gearMemo = null; _paintWeak = null; _ownedFactsWeak = null; }
  }
  function _gearReadClear() {
    if (_gearReadCache) _gearReadCache = {};
    // A derived value (progress, plan rows) is only valid for the reads that
    // answered it; any pack write clears the paint memo with the raw cache.
    if (_gearMemo) _gearMemo = {};
    if (_paintWeak) _paintWeak = {};
  }
  // Per-paint memo for derived work: one answer per key inside the active
  // `gearPackWithReadCache` scope. Outside a paint it computes every time.
  function gearPackMemo(key, fn) {
    if (!_gearMemo || typeof fn !== 'function') return fn();
    if (Object.prototype.hasOwnProperty.call(_gearMemo, key)) return _gearMemo[key];
    var value = fn();
    _gearMemo[key] = value;
    return value;
  }
  function _gearGet(name, surface) {
    var raw = null;
    var key = null;
    var remember = function (v) {
      if (_gearReadCache && !_checklistBatch && key) _gearReadCache[key] = v;
      return v;
    };
    try {
      key = gearPackStorageKey(name, surface);
      // Inside a batch, a write is pending in memory until the batch ends.
      // Reads must see that value at once, the same as a storage write would.
      if (_checklistBatch && _checklistBatch.pending &&
          Object.prototype.hasOwnProperty.call(_checklistBatch.pending, key)) {
        var pending = _checklistBatch.pending[key];
        return pending.value === null ? null : pending.value;
      }
      if (_gearReadCache && !_checklistBatch &&
          Object.prototype.hasOwnProperty.call(_gearReadCache, key)) {
        return _gearReadCache[key];
      }
      var ls = window.localStorage;
      raw = ls ? ls.getItem(key) : null;
    } catch (_) { raw = null; }
    if (raw) return remember(raw);
    if (name !== 'td_gear_checklist' || surface === 'sim') return remember(raw);
    try {
      if (typeof window === 'undefined') return remember(raw);
      var G = (typeof window !== 'undefined') ? window.TripGate : null;
      if (!G || typeof G.readGateSection !== 'function') return remember(raw);
      var draft = null;
      try { if (window.draftTripData && typeof window.draftTripData === 'object') draft = window.draftTripData; } catch (_) { draft = null; }
      if (!draft) {
        try {
          var draftKey = (typeof window.tdDraftKey === 'function') ? window.tdDraftKey() : 'td_shell_designer_draft';
          var stored = window.localStorage ? window.localStorage.getItem(draftKey) : null;
          draft = stored ? JSON.parse(stored) : null;
        } catch (_) { draft = null; }
      }
      var gear = draft ? G.readGateSection(draft, 'gear') : null;
      if (!gear || !Array.isArray(gear.rows) || !gear.rows.length) return remember(raw);
      var map = {};
      for (var i = 0; i < gear.rows.length; i++) {
        var row = gear.rows[i];
        if (!row || !row.name) continue;
        map[row.name] = {
          weight: row.weight || 0,
          category: row.category || '',
          sub: row.sub || '',
          packed: row.packed === true,
        };
      }
      return remember(Object.keys(map).length ? JSON.stringify(map) : raw);
    } catch (_) { return remember(raw); }
  }

  // THE TRIP GATE'S GEAR SECTION IS WRITTEN HERE, at the ONE seam every
  // checklist write goes through (AGENTS.md §8). It is a SNAPSHOT of the list
  // for readers that must not reach into the pack — an export, an archived trip,
  // another plugin — never a second place to edit it: a surface that wants a row
  // packed still asks this module, which then republishes.
  function _publishGearGate(value, surface) {
    try {
      if (surface === 'sim') return; // the dashboard sandbox is not the trip
      var G = (typeof window !== 'undefined') ? window.TripGate : null;
      if (!G || typeof G.writeGateSection !== 'function') return;
      var state = null;
      try { state = (typeof value === 'string') ? JSON.parse(value) : value; } catch (_) { state = null; }
      if (!state || typeof state !== 'object') return;
      var rows = [];
      var keys = Object.keys(state);
      for (var i = 0; i < keys.length && rows.length < 500; i++) {
        var name = String(keys[i] || '').trim();
        if (!name) continue;
        var entry = state[keys[i]];
        if (entry === false || entry === null || entry === undefined) continue;
        if (entry === true) { rows.push({ name: name, weight: 0, packed: true }); continue; }
        if (typeof entry !== 'object') continue;
        rows.push({
          name: name,
          weight: entry.weight != null ? entry.weight : (entry.grams != null ? entry.grams : 0),
          category: entry.category || '',
          sub: entry.sub || '',
          packed: entry.packed === true,
          countsAs: entry.countsAs || '',
        });
      }
      if (rows.length) G.writeGateSection('gear', { rows: rows, count: rows.length });
    } catch (_) { /* best-effort — the checklist is the critical path */ }
  }

  function _gearSet(name, value, surface) {
    try {
      var key = gearPackStorageKey(name, surface);
      // Auxiliary pack keys join the active batch. `_writeChecklist` owns the
      // checklist key and its gate publish; every other key is flushed once at
      // the end of the batch instead of once per mutation.
      if (_checklistBatch && name !== 'td_gear_checklist') {
        _checklistBatch.pending = _checklistBatch.pending || {};
        _checklistBatch.pending[key] = { name: name, value: value, surface: surface };
        return;
      }
      var ls = window.localStorage;
      var rawValue = typeof value === 'string' ? value : JSON.stringify(value);
      if (ls) ls.setItem(key, rawValue);
      _gearReadClear();
      if (name === 'td_gear_checklist') {
        _publishGearGate(value, surface);
        _gearReadClear();
      }
    } catch (_) {}
  }

  function _gearRemove(name, surface) {
    try {
      var key = gearPackStorageKey(name, surface);
      if (_checklistBatch) {
        _checklistBatch.pending = _checklistBatch.pending || {};
        _checklistBatch.pending[key] = { name: name, value: null, surface: surface, remove: true };
        return;
      }
      var ls = window.localStorage;
      if (ls) ls.removeItem(key);
      _gearReadClear();
    } catch (_) {}
  }

  // ── THE PACK BELONGS TO THE TRIP THAT PACKED IT ───────────────────────────
  //
  // User instruction 2026-11-22: "everything saved during an active trip should
  // have its own sandbox and should be associated to that trip", and creating a
  // new trip "should remove any stored checklist". The create path does empty
  // the checklist, but nothing RECORDED which trip the stored rows were packed
  // for — so any path that missed that reset (a restored tab, a server copy, a
  // build that wrote the key before the reset ran) reloaded the previous trip's
  // ticks into the new one. This stamp is that record: written BESIDE the
  // checklist on every write, never inside it (the checklist's shape is
  // load-bearing for every reader), and compared on read.
  var CHECKLIST_TRIP_KEY = 'td_gear_checklist_trip';

  // The stamp's fields, in order, and what each one is allowed to decide.
  //
  // `createdAt` IS the identity: creating a trip makes a new draft document, so
  // two different creation times prove two different trips.
  //
  // `savedAt` is deliberately ABSENT. It is a last-WRITE time — the draft is
  // saved whenever the user (or the server copy hydrating on mount) writes it
  // — so hashing it meant the act of saving a trip threw away the checklist
  // packed FOR that trip, and the console filled with "ignored a checklist
  // packed for another trip" for a trip that never changed.
  //
  // `startDate` is kept for stamps that carry no creation time; it is not an
  // identity field either, because rescheduling a trip must not orphan its
  // pack (a mismatch it can prove is checked against `createdAt` first).
  function _activeTripStamp() {
    try {
      var d = _readDraft() || {};
      // THE CREATE-TRIP GATE OWNS THE STAMP (`src/stores/tripGate.mjs`): the
      // pack is one of several plugins persisting trip-owned bytes, and a
      // private copy of the identity rule is how two plugins come to disagree
      // about which trip the same draft is. The format is unchanged, so stamps
      // already in the wild keep matching their trip.
      if (typeof window !== 'undefined' && window.TripGate
          && typeof window.TripGate.tripStampOf === 'function') {
        return String(window.TripGate.tripStampOf(d) || '');
      }
      var bits = [d.createdAt, d.startDate, d.origin, d.destination];
      var s = bits.filter(function (b) { return typeof b === 'string' && b; }).join('|');
      return s || '';
    } catch (_) { return ''; }
  }

  function _storedChecklistStamp() {
    try { return String(_gearGet(CHECKLIST_TRIP_KEY, 'trip') || ''); } catch (_) { return ''; }
  }

  /**
   * Were the stored ticks packed for a DIFFERENT trip?
   *
   * No stamp (a checklist this build never wrote) or no trip details (a harness,
   * a pre-boot mount) means "cannot say", and the rows are used exactly as they
   * always were — the check only ever refuses an answer it can prove is another
   * trip's.
   */
  // A creation time is the only field that PROVES which document a stamp came
  // from: `createdAt` is written once, when the trip is created. Full ISO with
  // seconds is what tells it apart from `startDate` (`YYYY-MM-DDTHH:MM`, which
  // moves when the trip is rescheduled).
  var _CREATION_TIME_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

  /**
   * Were the stored ticks packed for a DIFFERENT trip?
   *
   * Compared on the creation time, not on the stamp string: the build that
   * wrote the stamps now in the wild hashed `savedAt` too, so its stamps have a
   * different shape (createdAt|savedAt|startDate|origin|destination) and must
   * keep reading as the trip they belong to. Only a difference we can ATTRIBUTE
   * refuses the rows; an unanswerable question must not throw the user's ticks
   * away.
   */
  function _checklistForeignToTrip() {
    var stored = _storedChecklistStamp();
    var mine = _activeTripStamp();
    if (!stored || !mine || stored === mine) return false;
    // The comparison itself is the gate's too (same rule, same "cannot say"
    // answer); the local copy below stays as the pre-boot fallback.
    if (typeof window !== 'undefined' && window.TripGate
        && typeof window.TripGate.isForeignStamp === 'function') {
      try { return window.TripGate.isForeignStamp(stored, mine); } catch (_) { /* fall through */ }
    }
    var aCreated = _CREATION_TIME_RE.test(stored.split('|')[0] || '') ? stored.split('|')[0] : '';
    var bCreated = _CREATION_TIME_RE.test(mine.split('|')[0] || '') ? mine.split('|')[0] : '';
    if (aCreated && bCreated) return aCreated !== bCreated;
    // A stamp whose first field is not a creation time cannot be told apart
    // from one that starts at a save, so this is "cannot say" — and the rows
    // are used, exactly as they were before the stamp existed.
    return false;
  }

  // One warning per distinct pair of stamps per page: `_getPackedState` runs
  // dozens of times per mount, and the SAME ignored checklist used to warn on
  // every one of those reads (seven identical lines for a single mount).
  var _foreignChecklistWarned = '';
  function _logForeignChecklist() {
    try {
      var key = _storedChecklistStamp() + ' > ' + _activeTripStamp();
      if (key === _foreignChecklistWarned) return;
      _foreignChecklistWarned = key;
      var lg = (typeof globalThis !== 'undefined') ? globalThis._Logger : null;
      if (lg && typeof lg.warn === 'function') {
        lg.warn('[gearPack] ignored a checklist packed for another trip: '
          + _storedChecklistStamp() + ' (this trip is ' + _activeTripStamp() + ')');
      }
    } catch (_) {}
  }

  // ── Hydration planner ↔ Gear Pack sync mode ─────────────────────────
  // The meal planner's "Pack sync" chip (`hnp-pack-chip`, the HNP panel) decides
  // whether the plan's derived rows are part of the pack list. (The hydration
  // card used to carry a second chip; that block is gone, so this is the ONE
  // control for the key.)
  //   AUTO   (default) — the plan owns them: Water Carry / Food Rations /
  //                      Electrolyte Tabs are checklist entries kept in sync
  //                      with the plan's amounts.
  //   MANUAL           — the USER owns the list: the rows enter it only when
  //                      they press an add action, so nothing may inject them
  //                      automatically.
  // The KEY is owned here, beside the pack state it gates, because BOTH sides
  // read it: the planner writes it from its chip, the Gear Pack asks it when
  // deciding whether to render a derived row. A private copy of the literal in
  // either widget is how the two surfaces would come to disagree about the
  // same list.
  var HYDRATION_PACK_MODE_KEY = 'htfp_pack_mode';
  // The conditions a CONFIRMED pack was planned against. Trip-scoped, written
  // only while the pack is unconfirmed, and the basis the recommendation reads
  // once it is (see gearPackRecommendationLock).

  // Per-surface: AUTO means "the plan keeps THIS pack in step", so the
  // simulator's chip must not put the plan's rows on the trip's list (nor the
  // trip's choice on the simulator's).
  function _readHydrationPackMode() {
    try {
      var m = _gearGet(HYDRATION_PACK_MODE_KEY);
      if (m === 'MANUAL' || m === 'AUTO') return m;
    } catch (_) {}
    return 'AUTO';
  }

  function _writeHydrationPackMode(mode, surface) {
    _gearSet(HYDRATION_PACK_MODE_KEY, mode === 'MANUAL' ? 'MANUAL' : 'AUTO', surface);
  }

  // The plan's own gear list (MissionPlanner / the server's last-mission
  // cache). The checklist is the source of PACKED truth; the universe it is
  // counted against is `_gearUniverse` below (see gearPackChecklistProgress).
  function _planGearItems() {
    // No Hydration & Nutrition → no plan, so the plan's rows are not the
    // trip's items either. A switched-off plugin may not leave its Water Carry
    // / Food Rations rows in the denominator while the list draws 18 rows and
    // the badge says "of 20" (user report 2026-11-13).
    if (!_isCookHydrationPluginEnabled()) return [];
    try {
      if (typeof window !== 'undefined' && window.lastApiResult &&
          Array.isArray(window.lastApiResult.totalList)) {
        return window.lastApiResult.totalList;
      }
    } catch (_) {}
    return [];
  }

  // ── The gear universe: ONE definition of "the trip's items" ────────────
  //
  // Every surface that counts the pack answers from THIS list, so the badge,
  // the Pack All / Unpack All counters, the category card's distribution and
  // the rendered rows cannot describe different collections. Its PRIMARY
  // source is the subject the list's own mount published — literally the rows
  // it drew — because that set is the output of the render's decision chain
  // (the narrowed auto list, the one-pick-per-layer strategy projection, the
  // gap-fill scan, the hydration pack-mode and category filters) and nothing
  // here can recompute it.
  //
  // History, kept because the reason is not obvious, and because it is a
  // record of BOTH directions this number has been reported wrong in:
  //   * First it counted the CHECKLIST alone, and a 12-item trip read "1/67"
  //     because `lastApiResult` was the whole closet (user report). So the
  //     checklist is the source of PACKED truth and is always unioned in.
  //   * Then it counted plan ∪ the WHOLE owned closet, because the badge read
  //     only the recommended items while the list showed the closet rows the
  //     user had ticked. That was true of the list as it stood THEN; once the
  //     auto modes were narrowed to the user's own rows plus the engine's
  //     picks, the union became the list's INPUT rather than its contents — and
  //     the badge went back to describing a collection nobody could see (user:
  //     "89 are the elements in my gear closet, but in my gear checklist I
  //     didn't add that many … the gear checklist is different than the gear
  //     closet").
  // The lesson both reports share: the number must be the rows on screen. That
  // is what the published subject is (`_setRenderedSubjectRows`), and the
  // plan ∪ closet union survives only as the answer for a surface that asks
  // before any pack list has rendered.
  //
  // Ghosts stay in every mode: a ghost is a checklist row with no closet twin,
  // so it IS part of the user's list. The published extras are unioned in too —
  // they are a subset of the published subject, so they dedupe away, and they
  // remain the whole story for a caller that has extras but no subject yet.
  function _gearUniverse(opts) {
    opts = opts || {};
    var plan = opts.planItems || _planGearItems();
    var ghosts = opts.ghosts || _getGhostPackedReadOnly() || {};
    var closet = opts.closetItems || _getOwnedClosetItems();
    var out = [];
    var seen = {};
    // The published subject and the published extras are drawn rows, so a
    // plan-own row reaches this list even when the band that draws it is
    // hidden. With the plugin off those rows are NOT part of the pack: the
    // universe has to agree with the rows on screen, which is the whole reason
    // it exists (user report 2026-11-13: "we say 0 of 20 but there are only 18
    // elements in the gear checklist").
    var planRowsAllowed = _isCookHydrationPluginEnabled();
    var push = function (name, source) {
      var key = _normGearName(name);
      if (!key || seen[key]) return;
      if (!planRowsAllowed && (gearPackIsPlanRow(key) || gearPackIsHydrationPlanName(key))) return;
      seen[key] = true;
      out.push({ key: key, name: name, source: source });
    };
    var i, it;
    // ── A MANUAL pack is the user's OWN list, and nothing else ──────────
    // The plan and the whole owned closet are an AUTO pack's subject: a
    // recommended item is the trip's own answer for that layer, backed by a
    // closet twin. They are NOT a manual pack's, whose rows are exactly what
    // the user added to the checklist. Unioning them in leaked three ways,
    // all reported from the Gear Checklist modal ("it is showing me the gear
    // closet counters and categories. we can only take into account the items
    // added manually to the gear checklist"):
    //   1. "Pack All" with no names marked EVERY closet item packed;
    //   2. the progress count read "2/12" over a three-row list;
    //   3. the Category Distribution card described the closet, not the pack —
    //      an EMPTY checklist still rendered "12 items" across all 7 categories.
    // The same rule is already stated for hydration in `gearPackPlanSyncState`
    // ("MANUAL hands the list to the user, so PRESENCE in the checklist is the
    // answer"); this extends it to the pack's own universe. Ghosts stay in
    // every mode: a ghost is a checklist row with no closet twin, so it IS
    // part of the user's list. `_getPackedState` is read through the canonical
    // seam, never the raw key.
    //
    // The recommendations are AUTO-only for the same reason the whole
    // auto branch is: the Gear Optimizer's manual mode shows no suggestion
    // chips, and the pack must not invent them there either (pinned in the
    // widget suite).
    var manual = _gearMode() === 'manual';
    var drawnKeys = {};
    var checklist = opts.checklist || _getPackedState() || {};
    if (manual) {
      for (var mk in checklist) {
        if (Object.prototype.hasOwnProperty.call(checklist, mk)) push(mk, 'checklist');
      }
    } else if (_drawnSubjectPublished) {
      // The drawn names, so the ghost loop below can tell a row the list draws
      // from a ghost it has outlived.
      for (i = 0; i < _drawnSubjectCache.length; i++) {
        var dit = _drawnSubjectCache[i] || {};
        var dkey = _normGearName(dit._name || dit.name || dit.item);
        if (dkey) drawnKeys[dkey] = true;
      }
      // The rows the LIST actually drew, published by its mount. The plan and
      // the owned closet below are that list's INPUT: the auto modes narrow
      // them to the user's own rows plus the engine's picks, so counting the
      // input is how the badge came to describe the closet beside a list that
      // no longer showed it (user report: "89 are the elements in my gear
      // closet, but in my gear checklist I didn't add that many … the gear
      // checklist is different than the gear closet"). See
      // `_setRenderedSubjectRows` for why this is published and not re-derived.
      //
      // The gap-fill recommendations and the derived hydration rows are already
      // IN the published subject — the mount publishes the whole drawn list, not
      // only the part the pack's own data knows — so this branch adds no second
      // scan for them.
      for (i = 0; i < _drawnSubjectCache.length; i++) {
        it = _drawnSubjectCache[i] || {};
        push(it._name || it.name || it.item, 'drawn');
      }
    } else {
      // NO pack list has drawn yet — a rail badge painted during shell
      // bootstrap, or a harness that loads this module without a mount. The plan
      // unioned with the owned closet is the list such a pack would start from
      // and is the best answer available; it must never be a vacant zero.
      //
      // Plan first: a recommended item is the trip's own answer for that layer
      // and wins the canonical name over a same-item closet row.
      for (i = 0; i < plan.length; i++) {
        it = plan[i] || {};
        push(it.name || it.item || it._name, 'plan');
      }
      for (i = 0; i < (closet || []).length; i++) {
        it = closet[i] || {};
        push(it.name || it.item || it._name, 'closet');
      }
    }
    // …and the DERIVED rows (Water Carry / Electrolyte Tabs, plus the animals'
    // rows), which are the same kind of thing: rows the list renders and the
    // user ticks, computed by the mount from HydrationScenario.
    var extra = _renderedExtraRows();
    for (i = 0; i < extra.length; i++) push(extra[i], 'rendered');
    for (var g in ghosts) {
      if (!Object.prototype.hasOwnProperty.call(ghosts, g) || !ghosts[g]) continue;
      // A PLAN GHOST THE LIST DOES NOT DRAW IS NOT IN THE PACK. The planner
      // writes its rows into the ghost map so they can be DRAWN; when the list
      // stops drawing one (the plan changed, or the row never made the list),
      // the ghost outlives it — and since a plan row is deliberately never
      // counted packed from the map alone, it sat in the denominator forever:
      // "22 of 24 items packed: Dried fruit & salted nuts, Muesli, cold-soak"
      // over a pack whose every row was ticked and which had no row left to
      // tick (user report 2026-11-20: "but here I supposedly packed
      // everything"). The number has to be the rows on screen, so with a
      // published subject a plan ghost outside it does not count. A user's OWN
      // ghost (an item with no closet twin) is unaffected: that row is theirs
      // and the pack draws it.
      if (_drawnSubjectPublished && !drawnKeys[_normGearName(g)]
          && (gearPackIsPlanRow(g) || gearPackIsHydrationPlanName(g))) continue;
      // …AND THE PLACEHOLDER THE LIST REFUSES TO PAINT. `_mergeGhostRows` skips
      // a ghost whose checklist entry is explicitly unticked (the user said
      // "not in the bag"), so the map holds an entry with no row anywhere:
      // counting it left the badge naming rows nobody could find, un-tickable
      // for ever (user report 2026-11-21: "2 gear items in the pack universe
      // have no row in the Edit Pack list"). The merger's own rule is the test,
      // so the count and the list can only agree.
      if (_drawnSubjectPublished && !gearPackIsPlanRow(g)
          && _untickedKeySet()[_normGearName(g)] === true) continue;
      push(g, 'ghost');
    }
    return out;
  }

  // The rows the LIST drew that the pack's own data does not know about,
  // PUBLISHED by the widget mount: the NOT-IN-CLOSET gap-fill recommendations
  // and the HydrationScenario-derived rows (Water Carry / Food Rations /
  // Electrolyte Tabs).
  //
  // Published, never re-derived here — and that is the whole point. Both sets
  // are the result of a decision chain that lives in the render (the mandatory
  // scan over the NARROWED auto list, the one-pick-per-layer strategy
  // projection, the drop-every-row-already-visible pass, the hydration
  // pack-mode and category filters), so any recomputation in Core is a second
  // answer that has to be kept in step by hand — which is exactly the drift
  // this fixes. Measured on a 3-item closet: the list drew 28 rows (6 owned +
  // 22 gap-fill, three of them the derived hydration rows) while the count read
  // 15, and a naive "re-run the scan here" read 29 because the scan's own
  // `Flat Tarp` twin of `Groundsheet` is a row the render's strategy
  // projection deliberately drops. The widget is the list's owner; it hands
  // over the names it placed, and every reader of the count (the pack itself,
  // the shell chrome, the category cards, the Active Trip view) states the
  // same denominator as the rows on screen.
  var _renderedExtraCache = [];
  /* …AND WHAT EACH ONE IS, not only what it is called. The count needs the
     names; a BULK PACK needs the row. A published row has no closet twin by
     construction (that is what makes it published), so the checklist entry
     alone cannot re-render it — `packAll` has to register the same ghost the
     row's own checkbox writes, and a ghost built from a bare name resolves its
     category through the canonical-seed path (Essentials) instead of the layer
     the recommendation was actually painted with. The list's owner already
     hands over the row object; this keeps the three facts the payload needs.
     A bare NAME is still accepted — the count's own callers pass strings — and
     `_renderedExtraRows()` still answers with names. */
  var _renderedExtraMeta = {};
  function _setRenderedExtraRows(rows) {
    var out = [], meta = {};
    for (var i = 0; i < (rows || []).length; i++) {
      var row = rows[i] || {};
      var n = row.name || row._name || row;
      if (typeof n !== 'string' || !n || out.indexOf(n) !== -1) continue;
      out.push(n);
      if (typeof row === 'object') {
        var m = {};
        var layerCls = (row._layer && row._layer.cls) || row.layer || '';
        if (layerCls && LAYERS[layerCls]) m.layer = layerCls;
        // WHAT IT COUNTS AS, when the row states it. The HydrationScenario rows
        // carry `weightType: 'consumable'` and the gap-fill recommendations
        // carry theirs; without this a surface outside this widget sees a
        // consumable row it cannot classify, and files its grams as In Bag.
        if (row.weightType) m.weightType = String(row.weightType);
        // A PLAN-derived row (HydrationScenario's Water Carry / Food Rations /
        // Electrolyte Tabs) is re-derived on every render — only its TICK is
        // user-owned — so it must NEVER be registered as a ghost (see
        // `registerGhost`): a placeholder for it is a second rendering of a row
        // the list already draws. The flag travels with the published row
        // because this is the one seam where Core learns what the list drew.
        if (row._derivedHydration) m.derived = true;
        var sub = row.subcategory || row.subCategory || row.sub || '';
        if (sub) m.sub = sub;
        if (row._must === true) m.must = true;
        if (row._badge === _recTierValue('OPTIONAL') && row._must !== true) m.rec = true;
        // The category the row was PAINTED under — without it a ghost falls to
        // `_ghostCategory`'s canonical-seed path and files every bulk-packed
        // placeholder under Clothing (the tent, the headlamp, the bivy), the
        // exact symptom the one-payload builder exists to kill. The row's own
        // field wins; otherwise resolve it the SAME way the list does, so the
        // published row and a bare row object both answer with the painted
        // category instead of a literal.
        var explicitCat = row._displayCategory || row.category || row.cat || '';
        var cat = explicitCat;
        if (!cat) { try { cat = _catOfItem(row); } catch (_) { cat = ''; } }
        // `'Other'` is DROPPED only when it was DERIVED. `_catOfItem` answers
        // 'Other' both for "this row really is Other" (`SUGGEST['Other']` — the
        // multi-tool, the pack liner) and for "I could not classify it", and
        // dropping the first one filed a packed Other placeholder under
        // Clothing (user report: the Multi-tool row is painted under Other and
        // lands in the Clothing section the moment it is packed). A category
        // the row STATES is never ambiguous, so it always travels.
        if (cat && (cat !== 'Other' || explicitCat)) m.category = cat;
        try { var w = gearRowWeight(row); if (w > 0) m.weight = w; } catch (_) {}
        var nm = _normGearName(n);
        if (nm) meta[nm] = m;
      }
    }
    _renderedExtraCache = out;
    _renderedExtraMeta = meta;
    // READ REPAIR: a ghost an OLDER writer left in storage for a name this list
    // re-derives from the plan is a duplicate waiting to render — the derived
    // row IS the row, and `_mergeGhostRows`'s twin check can never see it
    // because the derived rows join the list AFTER the merge runs (user report:
    // Pack All left Water Carry / Electrolyte Tabs / Food Rations rendered
    // twice, once as the derived row and once as a NOT-IN-CLOSET placeholder).
    // Publication is the moment Core learns which published rows are derived,
    // so the contradicting stored entry is dropped here. Write-once in
    // practice: after the first prune the map is clean and this is a no-op
    // scan. No announcement — the entry being removed never belonged to any
    // surface, and announcing would re-enter the render that found it.
    var staleDerived = [];
    for (var sd in meta) {
      if (Object.prototype.hasOwnProperty.call(meta, sd) && meta[sd] && meta[sd].derived) staleDerived.push(sd);
    }
    if (staleDerived.length) {
      var gMap = _getGhostPacked() || {};
      var gDropped = false;
      for (var gRaw in gMap) {
        if (!Object.prototype.hasOwnProperty.call(gMap, gRaw)) continue;
        var gKey = _normGearName(gRaw);
        if (gKey && staleDerived.indexOf(gKey) !== -1) {
          delete gMap[gRaw];
          gDropped = true;
        }
      }
      if (gDropped) _setGhostPacked(gMap);
    }
  }
  function _renderedExtraRows() { return _renderedExtraCache; }

  /* ── The rows the LIST drew: the pack's ONE subject ─────────────────────
   *
   * `_gearUniverse` answers "what is this pack" — it is the denominator of the
   * badge, of the category distribution and of the no-names Pack All — so it
   * must name the rows the list DRAWS and nothing else.
   *
   * It used to be the plan unioned with the WHOLE owned closet, which was true
   * of the list before the auto modes narrowed it. Once the widget's mount
   * kept only the user's own rows and the engine's picks, the badge went on
   * counting the closet beside a list that no longer showed it — the exact
   * split this seam closes (user report: "89 are the elements in my gear closet,
   * but in my gear checklist I didn't add that many … the gear checklist is
   * different than the gear closet").
   *
   * So the subject is PUBLISHED by the mount, for the same reason and through
   * the same channel as the extra rows above: the drawn set is the output of
   * the render's own decision chain (the mandatory scan over the NARROWED auto
   * list, the one-pick-per-layer strategy projection, the hydration pack-mode
   * and category filters), so recomputing it here would be a second answer kept
   * in step by hand.
   *
   * Published or not is a DISTINCT fact from empty: a list that legitimately
   * drew no rows must state zero, while a surface that asks before any pack
   * list has rendered (a rail badge painted during shell bootstrap) still gets
   * the plan ∪ closet union rather than a vacant zero.
   */
  var _drawnSubjectCache = [];
  var _drawnSubjectPublished = false;
  function _setRenderedSubjectRows(rows) {
    var out = [];
    var seen = {};
    for (var i = 0; i < (rows || []).length; i++) {
      var row = rows[i];
      if (!row) continue;
      var n = (typeof row === 'string') ? row : (row._name || row.name || row.item);
      if (typeof n !== 'string' || !n) continue;
      var key = _normGearName(n);
      if (!key || seen[key]) continue;
      seen[key] = true;
      // The ROW OBJECT is kept, not only its name: a surface that LISTS or
      // EXPORTS the pack needs the category and the weight the publisher
      // already resolved — the same reason `gearPackPublishedExtraRows()`
      // exists beside the names-only cache above.
      out.push((typeof row === 'object') ? row : { name: n });
    }
    _drawnSubjectCache = out;
    _drawnSubjectPublished = true;
  }
  function gearPackDrawnSubjectRows() { return _drawnSubjectCache; }
  /* The subject as a normalized-name SET for callers that FILTER — or `null`
   * when no pack list has drawn yet, so the caller can keep its own list
   * instead of narrowing it to nothing. An EMPTY object is a real answer: the
   * list drew no rows, and a caller that filters to it should filter to zero. */
  function gearPackDrawnSubjectSet() {
    if (!_drawnSubjectPublished) return null;
    var set = {};
    for (var i = 0; i < _drawnSubjectCache.length; i++) {
      var row = _drawnSubjectCache[i] || {};
      var k = _normGearName(row._name || row.name || row.item || '');
      if (k) set[k] = true;
    }
    return set;
  }

  /* The SAME published rows, as ROWS.
   *
   * `_renderedExtraRows()` answers with names, which is all `_gearUniverse` (and
   * therefore the counts) needs. A surface that has to PAINT those rows needs the
   * facts the widget published with them — the category they were painted under,
   * their weight, their layer — and re-deriving any of that here would be the
   * second answer to a decision chain that lives in the render (the same reason
   * the names are published rather than re-scanned).
   *
   * This is what a surface outside the Gear Pack widget needs to list the rows
   * that exist ONLY on the checklist: the HydrationScenario-derived ones (Water
   * Carry / Food Rations / Electrolyte Tabs) and the gap-fill recommendations.
   * They are counted by the pack's own universe, so a surface that lists from
   * the closet alone shows fewer rows than the count above it claims.
   */
  function gearPackPublishedExtraRows() {
    var out = [];
    for (var i = 0; i < _renderedExtraCache.length; i++) {
      var name = _renderedExtraCache[i];
      var key = _normGearName(name);
      if (!name || !key) continue;
      var meta = _renderedExtraMeta[key] || {};
      out.push({
        name: name,
        category: meta.category || '',
        weight: Number(meta.weight) || 0,
        weightType: meta.weightType || '',
        layer: meta.layer || '',
        sub: meta.sub || '',
        must: meta.must === true,
        rec: meta.rec === true,
        _published: true
      });
    }
    return out;
  }

  /** The PACKED rows among the published extras, minus names the caller
   *  already holds — the seam every weight/summary surface assembles from.
   *
   *  The published extras are the rows the LIST drew that the pack's own data
   *  does not know about: the NOT-IN-CLOSET gap-fill recommendations (which,
   *  packed, also exist as GHOSTS) and the plan-derived rows (Water Carry /
   *  Food Rations / Electrolyte Tabs, which — since Pack All stopped ghosting
   *  them, a ghost rendered them twice — exist ONLY as this publication plus
   *  their checklist entry). A surface that builds its list from
   *  plan ∪ closet ∪ ghosts therefore described every packed row EXCEPT the
   *  derived ones: their grams silently left the Weight Breakdown, the Pack
   *  Weight summaries and the Category Distribution the moment they were
   *  ticked (user report: "I packed those elements, they are consumables, but
   *  the Weight Breakdown is not showing that or counting them, nor the
   *  summary") — while the progress count beside them, which reads the same
   *  publication, went on counting them.
   *
   *  `existing` is the caller's row list as-is; its names are normalized
   *  HERE (the caller's spelling may differ from Core's), so a row the caller
   *  already carries — most often the ghost twin of a packed gap-fill
   *  recommendation — wins and nothing is counted twice. Only PACKED rows are
   *  returned: an unpicked gap-fill row is advice, not weight, and every
   *  caller either filters on packed or must not claim its grams.
   *
   *  Empty is the honest answer when no pack list has rendered yet — the
   *  publication is the mount's (see `_setRenderedExtraRows`), so a surface
   *  that mounts before any pack list simply reports what its own sources
   *  hold rather than re-deriving the plan rows. */
  function gearPackPackedExtraRows(existing) {
    var out = [];
    var seen = {};
    for (var i = 0; i < (existing || []).length; i++) {
      var it = existing[i];
      if (!it || typeof it !== 'object') continue;
      var ik = _normGearName(it.name || it.item || it._name || '');
      if (ik) seen[ik] = true;
    }
    var packedSet = _packedKeySet(_getPackedState() || {});
    var rows = gearPackPublishedExtraRows();
    for (var j = 0; j < rows.length; j++) {
      var r = rows[j] || {};
      var rk = _normGearName(r.name || '');
      if (!rk || seen[rk]) continue;
      if (!_packedKeyHas(packedSet, r.name)) continue;
      seen[rk] = true;
      out.push(r);
    }
    return out;
  }

  // ═══ Ghost payload ═══════════════════════════════════════════════════
  // A ghost is the ONLY record of a packed NOT-IN-CLOSET row: the
  // recommendation object the user clicked is discarded the moment the row is
  // ticked, so every fact the row must still render afterwards has to be
  // written here, at pack time, or it is gone.
  //
  // FOUR writers used to build this payload independently (`add`, `toggle`,
  // `set`, `packAll`) and three of them disagreed with the fourth. Every
  // symptom the user reported is one of those disagreements:
  //
  //   • `cat` fell back to the bare literal 'Clothing'. A seed with no `sub`
  //     beside it cannot be reclassified — `GearTaxonomy.resolveCategory`
  //     moves a row by its SUBCATEGORY segments, and with none there is
  //     nothing to move it by, so it returns the seed verbatim. Measured on
  //     the built app: all 25 packed placeholders rendered "🧥 Clothing",
  //     including the tent, the cook pot, the headlamp and the sunscreen.
  //   • `sub` was dropped outright by all three of those writers, which is what
  //     disabled the reclassification in the first place.
  //   • `weightType` was written by two writers and not the other two, so a
  //     bulk Pack All reset every Worn/Consumable row to Carry. And the
  //     omission failed SILENTLY rather than loudly: the fallback
  //     `_countsAs(name, undefined)` answers 'carry' for any name with no
  //     stored entry, so the ghost looked valid and was wrong.
  //
  // One builder, so the four can never disagree again.

  /** The category the shared GearKit SUGGEST catalogue files `name` under — the
   *  row's ORIGIN, and the one table above this widget that states it outright.
   *  Exact name, or catalog name as a prefix (the pack's rows like 'Rain Pants
   *  / Shorts' are catalog picks). '' when the catalogue does not list it. */
  function _catalogCategory(name) {
    var gkS = _gk();
    if (!gkS || !gkS.SUGGEST || !name) return '';
    // A row imported under the reader's language ('Botines para perro') is the
    // SAME catalogue row as 'Dog Booties'; resolving through GearKit's
    // both-spellings lookup keeps its origin category (prefix picks included).
    if (typeof gkS.catalogEntryForName === 'function') {
      var hit = gkS.catalogEntryForName(name, { prefix: true });
      if (hit && hit.catKey) return hit.catKey;
    }
    var nm = String(name);
    for (var c in gkS.SUGGEST) {
      if (!Object.prototype.hasOwnProperty.call(gkS.SUGGEST, c)) continue;
      var list = gkS.SUGGEST[c] || [];
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (e && e.name && (e.name === nm || nm.indexOf(e.name) === 0)) return c;
      }
    }
    return '';
  }

  /** The canonical subcategory to store. An explicit one (quick add) wins;
   *  otherwise the layer's, from `LAYER_CLS_SUB` — the same map the pack
   *  buckets rows into, so the ghost files under the section its recommendation
   *  row was painted in. Absent both, the row has no sub and claims none.
   *
   *  A LAYER CLASS is not a subcategory, though, and `_ghostSub` can only see
   *  the class: whether the token it returns is one the row's CATEGORY actually
   *  declares is a different question, asked at the one place the two are paired
   *  (`_ghostSubOwnedBy`, used by `_mergeGhostRows`). */
  function _ghostSub(opts) {
    var o = opts || {};
    // The ghost keeps the BARE token: the plan entry and the ghost `sub` are two
    // shapes by contract (the row's `subcategory` is the `Category>Sub` pair the
    // caption readers split, the ghost's `sub` is the token the summary buckets
    // by — see `_ghostSubOwnedBy`), so the composition belongs to the entry that
    // stores a pair, not here.
    if (o.sub) return _subBare(o.sub);
    var layerCls = o.layer || (o.item && o.item._layer && o.item._layer.cls) || '';
    return LAYER_CLS_SUB[layerCls] || '';
  }

  /** The BARE subcategory of a stored token: the tail of `Category>Sub`.
   *
   *  Storage writes PAIRS (`'Clothing>Shell'`) because every reader splits on
   *  `>` (`_subCaption`) and the closet stores them that way; callers however
   *  speak in the taxonomy's own vocabulary (`tx.subs(cat)` answers bare
   *  tokens). This is the one place the two are reconciled, so no caller has to
   *  know which shape the other uses. */
  function _subBare(sub) {
    var raw = Array.isArray(sub) ? sub.join(';') : String(sub == null ? '' : sub);
    var segments = raw.split(';');
    for (var i = 0; i < segments.length; i++) {
      var seg = String(segments[i]).trim();
      if (!seg) continue;
      var bits = seg.split('>');
      var tail = String(bits[bits.length - 1]).trim();
      if (tail) return tail;
    }
    return '';
  }

  /** The STORED shape of a sub: `Category>Sub`, never a bare token.
   *
   *  Two writers disagreed about this and both were wrong in their own way: the
   *  pack-advice starter press passed the BARE sub (`'Shell'`), which no reader
   *  can caption (they all require a `>`), so every row it added was filed by a
   *  name-derived layer — "UL Windbreaker", a Clothing › Shell item, captioned
   *  Accessory · Detail (user report: "it added it with the wrong subcategory …
   *  it does it with any element"); the dark-window lamp press passed the PAIR
   *  (`'Essentials>Headlamp'`), which the ghost path then prefixed AGAIN. One
   *  entry point, one shape, applied where the write receives it. */
  function _subFull(cat, sub) {
    var bare = _subBare(sub);
    if (!bare) return '';
    var key = cat ? _catKey(cat) : '';
    return key ? key + '>' + bare : bare;
  }

  /** Is `sub` a subcategory the CATEGORY actually declares?
   *
   *  The ghost store keeps a sub because the ROW needs one to bucket and caption
   *  by, and for the kit categories the layer-class token happens to be the real
   *  subcategory ('filter' → 'Filter' under Cook & Hydration). For the OTHER
   *  category it is not: `Other` declares NO subcategories at all, so
   *  `LAYER_CLS_SUB.other` ('Other') and `LAYER_CLS_SUB.accessory`
   *  ('Accessories') are layer CLASSES wearing a subcategory's name. Composing
   *  one into a `Category>Sub` pair invented a sub no other surface would have
   *  produced, and the row then captioned that bare token ('Other') where an
   *  owned row of the same role captions the ROLE ('Other · Kit' — see
   *  `LAYERS.other`) — the ghost disagreeing with its own owned twin.
   *
   *  The taxonomy is the one owner of each category's subcategory list, so it is
   *  asked rather than a copy kept here. A legacy/unknown category declares
   *  nothing (and has no enum entry), so nothing is claimed for it either; and a
   *  harness with no taxonomy at all keeps the previous behaviour rather than
   *  silently dropping every sub. */
  function _ghostSubOwnedBy(cat, sub) {
    var tx = _tax();
    if (!tx || typeof tx.subs !== 'function') return !!sub;
    // The BARE token is what the taxonomy declares, so a `Category>Sub` pair is
    // compared by its tail — the shape `_subFull` now stores everywhere.
    var want = _subBare(sub).toLowerCase();
    if (!want) return false;
    var list = [];
    try { list = tx.subs(cat) || []; } catch (_) { return true; }
    for (var i = 0; i < list.length; i++) {
      if (String(list[i]).trim().toLowerCase() === want) return true;
    }
    return false;
  }

  /** Did the caller (or the row itself) STATE a category? 'Other' is a real
   *  canonical category as well as the resolver's "could not classify" answer,
   *  so the two are only separable at the seam that received the field. */
  function _ghostStatesCategory(o) {
    var opt = o || {};
    if (opt.category) return true;
    var it = opt.item;
    return !!(it && (it._displayCategory || it.category));
  }

  /** The category to STORE on a ghost. Never a bare literal — always resolved.
   *
   * The reclassification path is `resolveCategory`'s own contract, not a second
   * category table kept here: a CANONICAL seed plus the row's real sub answers
   * correctly in both directions — `Clothing > Sun Protection` moves to
   * Essentials, `Clothing > Active Layer` stays exactly where it is — so one
   * seed replaces a per-writer guess that was wrong for most of the tree. */
  function _ghostCategory(opts, sub) {
    var o = opts || {};
    var name = o.name || '';
    // 1. The row's OWN object — the recommendation the user was looking at.
    var direct = '';
    if (o.item) { try { direct = _catOfItem(o.item); } catch (_) { direct = ''; } }
    if (!direct && o.category) {
      try { direct = _catOfItem({ name: name, category: o.category, subcategory: o.sub || undefined }); } catch (_) { direct = ''; }
    }
    // `direct === 'Other'` means "unclassified" ONLY when nothing stated a
    // category. A row that SAYS it is Other (the catalog's own Other
    // recommendations — the multi-tool, the pack liner) is a classified row,
    // and treating it as unknown sent it through the Clothing seed below.
    if (direct && (direct !== 'Other' || _ghostStatesCategory(o))) return direct;
    // 2. The canonical-seed path. Only reached when the row itself carries no
    //    usable category — a NOT-IN-CLOSET recommendation usually does not,
    //    because it came from the engine's SUGGEST catalogue and has no closet
    //    record to inherit one from.
    if (sub) {
      try { return _catOfItem({ name: name, category: 'Clothing', subcategory: 'Clothing>' + sub }); } catch (_) {}
    }
    // A PLAN ROW IS NEVER "UNCLASSIFIED" (user report 2026-11-22: after a
    // restart the plan's three meal rows appeared under Essentials with made-up
    // weights — the Hydration & Nutrition plan drives those rows, and a ghost
    // written without the category it was drawn with fell to the line below).
    // The plan's own section is the filing; the placeholder borrows it instead
    // of inventing a home in Essentials.
    if (o.src === 'plan') return 'Cook & Hydration';
    return direct || 'Essentials';
  }

  /** The Counts-As to STORE on a ghost: what the row was PAINTING with.
   *
   * `_rowCountsAs` is the same resolver the row itself renders through, so a
   * ghost inherits the reader's own answer instead of a re-derivation that could
   * disagree with it — and it consults the STORED worn map first, so an explicit
   * choice the reader already made always wins over the layer heuristic.
   * `hasClosetMatch: false` is not an assumption: a ghost IS the not-in-closet
   * case, so that is exactly the fallback the row used. */
  function _ghostWeightType(opts, sub) {
    var o = opts || {};
    if (o.countsAs) return String(o.countsAs);
    var layerCls = o.layer || (o.item && o.item._layer && o.item._layer.cls) || '';
    try {
      return _rowCountsAs(o.name || '', o.item || { name: o.name || '', subcategory: sub || undefined },
        { hasClosetMatch: false, layerCls: layerCls }) || 'carry';
    } catch (_) { return 'carry'; }
  }

  /** The payload every ghost writer stores. ONE definition, four call sites.
   *
   * `wt` is deliberately NOT here: `add` resolves weight through `_ghostWeight`
   * (which treats a zero-weight placeholder specially) while the other three use
   * a `_typicalWeight` fallback. That difference is documented at each call site
   * and is not what this builder unifies, so folding it in would change a weight
   * rule nobody asked about. */
  function _ghostPayload(opts) {
    var o = opts || {};
    var sub = _ghostSub(o);
    return {
      cat: _ghostCategory(o, sub),
      sub: sub || undefined,
      layer: o.layer || undefined,
      must: o.must ? true : undefined,
      rec: o.rec ? true : undefined,
      // THE TIER the recommendation row carried, in the engine's own word
      // ('recommended' / 'optional'). `must` and `rec` are the two EXTREMES this
      // payload already stored; the PICK itself fell between them — a row the
      // engine chose for the layer is neither required nor an alternative, so
      // packing it stored neither flag and the ✨ was gone the moment the row
      // reloaded from its ghost (user report 2026-11-28: "why this is added as a
      // recommendation but the badge is missing? is it really a recommendation
      // or not?"). Stored as the WORD, so no reader can invent a third
      // vocabulary for the same badge.
      tier: o.tier ? String(o.tier) : undefined,
      weightType: _ghostWeightType(o, sub),
      // The glyph the row was DRAWN with on the surface that wrote it (a plan
      // meal's emoji). A meal is not in the closet, so without it the checklist
      // fell back to the category glyph — every meal row read 🍳 beside the
      // meal's own 🥣/🍜 in the planner. Stored WITH the ghost so the two
      // surfaces show the same picture across reloads.
      icon: o.icon || undefined,
      // WHERE the placeholder came from, when the writer knows. A meal the
      // Hydration & Nutrition plan put on the checklist is a placeholder like
      // any other (it is not in the closet), but "NOT IN CLOSET" is the wrong
      // sentence for it: the reader never added it by hand and cannot find it in
      // their closet, because a PLAN added it (user request). The marker lives
      // on the ghost entry, so the row says who added it across reloads; a
      // writer that does not know leaves it absent, and the row keeps the
      // previous vocabulary.
      src: o.src || undefined
    };
  }

  /** The row EVERY surface builds for a packed placeholder.
 *
 *  A ghost is a row the pack built and threw away: the recommendation object the
 *  user clicked is discarded the moment the row is ticked, so every fact the row
 *  must still render is read back out of the ghost store. Four surfaces did that
 *  read with their own object literal, and they disagreed — two of them omitted
 *  `weightType`, so a placeholder the user had explicitly packed as WORN or
 *  CONSUMABLE was rebuilt with no type and counted as CARRY, in the Weight
 *  Breakdown's bars and in the Pack Weight Summary's stats (user report: the
 *  breakdown cannot show worn ghost items even when marked as such, nor the
 *  consumables).
 *
 *  It is deliberately the FULL fact set. A field a reader can classify on belongs
 *  in here, not in a caller's literal — that is the whole defect this removes.
 *  `weightType` also reads the legacy `markedAsWeightType` spelling, because the
 *  same reader accepts both and a placeholder written by an older writer must
 *  not land back in carry.
 *
 *  `_mergeGhostRows` below builds the PACK's row (packed, tiered, bucketed);
 *  this is the plain one every other surface gets, and the two agree because
 *  both read this store through the helpers here. */
function _ghostRow(name, entry) {
  var gd = entry || {};
  return {
    name: String(name == null ? '' : name),
    item: String(name == null ? '' : name),
    _name: String(name == null ? '' : name),
    category: gd.cat || undefined,
    weight: _ghostWeight(gd, name),
    weightType: (gd.weightType || gd.markedAsWeightType) || undefined,
    // The plan that added this placeholder (see `_ghostPayload`), so a reader
    // can name its author instead of reporting the closet gap only.
    _planSource: gd.src === 'plan' ? true : undefined,
    // The TIER the recommendation row carried (see `_ghostPayload`): this plain
    // rebuild used to drop both it and `must`, so every OTHER surface that reads
    // a ghost back — the Packed Items Summary, the weight cards — listed a
    // packed recommendation bare while the checklist beside it still carried its
    // badge. Same fact set, both readers.
    _must: gd.must ? true : undefined,
    _badge: gd.tier || (gd.rec ? _recTierValue('OPTIONAL') : undefined),
    // Its own glyph, so every surface that rebuilds the row from the ghost shows
    // the meal's emoji rather than the category's (see `_itemVisual`).
    icon: gd.icon || undefined,
    _ghost: true
  };
}

// Merge ghost-packed rows back into a list, IN PLACE (the caller's array is
  // mutated, which is the contract the widget's render has always relied on).
  //
  // A recommendation the user packed without first creating it in the closet
  // has no closet twin, so it survives only as a ghost name. Merging it back
  // is what makes it render as a real packed row after a reload, AND what
  // satisfies the missing-detection so its "still need" row disappears.
  //
  // This lived inline in the widget, which is fine for the list and wrong for
  // everything else: the pack's own universe counts the same trip, and a scan
  // that does not know about ghosts reports a row the widget has already
  // resolved — so the two answer about different collections. One seam, both
  // readers. The badge word comes from the engine's own tier table.
  function _mergeGhostRows(allItems) {
    var list = allItems || [];
    var ghosts = _getGhostPacked();
    // A ghost the checklist EXPLICITLY says is unticked is not drawn as a
    // packed row. The map means "packed and not in your closet", so a leftover
    // entry used to paint the row ticked on its own — the visible half of the
    // same staleness `gearPackChecklistProgress` guards against on the count,
    // and the two halves must agree or the list shows a tick the number
    // beside it does not count.
    var checklistUnpacked = _untickedKeySet();
    for (var gk in ghosts) {
      if (!Object.prototype.hasOwnProperty.call(ghosts, gk) || !ghosts[gk]) continue;
      // A LIST PLACEHOLDER IS DRAWN UNTICKED, NOT HIDDEN. An autofill writes the
      // rows of its list that the closet cannot answer as placeholders — with
      // the checklist explicitly `false` — because a row with no closet record
      // and no placeholder is a row the pack cannot draw at all (user report
      // 2026-12-02: "I apply autofill and only this is added (3 rows)" against a
      // sheet promising 19). The tick is read from the checklist (the renderer's
      // `ghostCkStated`), so keeping the row cannot paint it packed; the marker
      // `list` is what tells a LIST row apart from a stale packed ghost, whose
      // untick still drops it from the list.
      // …but a PLAN row is drawn whether or not it is ticked: unticking it is
      // the user saying "not in the bag yet", and dropping the row would leave
      // no checkbox to tick again (user request: plan rows must be packable and
      // unpackable BY HAND). Its tick comes from the checklist (see the
      // renderer), never from the placeholder's presence.
      var gUnpacked = checklistUnpacked[_normGearName(gk)] === true;
      if (gUnpacked && !_planOwnedRow(gk, ghosts[gk])
          && !(ghosts[gk] && ghosts[gk].list === true)) continue;
      var dup = false;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && (list[i].name || list[i].item || '') === gk) { dup = true; break; }
      }
      if (dup) continue;
      var gd = ghosts[gk] || {};
      // ── READ REPAIR ──────────────────────────────────────────────────
      // Every ghost already sitting in a user's localStorage was written by one
      // of the four pre-builder writers, so it can carry the hardcoded 'Clothing'
      // seed, no `sub` at all, and no `weightType` — the exact stored form that
      // renders 🧥 Clothing and 🎒 Carry for a row the user had already read as
      // Worn under its real category. Repairing only at WRITE time would leave
      // every affected row wrong until it was individually unpacked and
      // repacked, so the fix has to reach them here.
      //
      // It is a REPAIR, not a re-write: a stored `cat` is only re-derived when a
      // `sub` is available to re-derive it from (the sub is what the derivation
      // is based on), and a stored `weightType` always wins. A ghost with neither
      // a sub nor a usable category keeps what it had.
      var gSub = _ghostSub({ sub: gd.sub, layer: gd.layer });
      var gCat = gd.cat || '';
      if (gSub) gCat = _ghostCategory({ name: gk, category: (gCat && gCat !== 'Clothing') ? gCat : '', sub: gSub }, gSub);
      // A placeholder's category is a DERIVATION, never a user's filing: the
      // row exists because the recommendation was packed and is not in the
      // closet. The shared GearKit SUGGEST table STATES the category that
      // recommendation belongs to — `SUGGEST['Other']` holds the multi-tool and
      // the pack liner — so it is authoritative for the placeholder, whatever an
      // older writer stored.
      //
      // The gate below used to be `gCat === 'Clothing'` (the legacy seed), which
      // left a ghost stored under the CLASSIFIER's guess stuck there forever: the
      // Multi-tool was written as Essentials>Repair by the import/detector rules,
      // so packing it showed an "Other · Kit" row jumping to Essentials · Repair
      // (user report: "this changes to essentials category when packing why???!!").
      // A name the catalogue knows now takes the catalogue's category; a name it
      // does not know (`Rain Shell`) keeps what it had. The sub is re-checked
      // against the winning category below, so a stale `Repair` is dropped rather
      // than captioned under Other.
      var gOrigin = _catalogCategory(gk);
      if (gOrigin && gOrigin !== gCat) gCat = gOrigin;
      if (!gCat) gCat = 'Essentials';
      // A FABRICATED SUB MUST BE ONE THE CATEGORY OWNS. See `_ghostSubOwnedBy`:
      // a layer-class token that is nobody's subcategory (the Other category
      // declares none) must not be composed into a `Category>Sub` pair, or the
      // ghost captions that token while an owned row of the same role captions
      // its layer label. Dropping it leaves the row with NO sub, which is
      // exactly the state an owned row with no subcategory is in — so the two
      // resolve their caption the same way, through `_subCaption(...) ||
      // _layer(...).label`. A REAL sub is kept, so every kit ghost still buckets
      // and captions under the subcategory its recommendation row was painted
      // in (`gSub` stays the weight-type derivation's input either way).
      var gSubKept = gSub && _ghostSubOwnedBy(gCat, gSub) ? gSub : '';
      var gWeightType = gd.weightType || gd.markedAsWeightType
        || _ghostWeightType({ name: gk, layer: gd.layer }, gSub);
      _insertAtCategoryStart(list, {
        name: gk, item: gk, category: gCat,
        // Re-attach the chip-prefill subcategory so the ghost keeps bucketing
        // under the same sub across reloads. Paired with the category it is what
        // lets `resolveCategory` file the row correctly; a category without this
        // half is the state that rendered everything as Clothing.
        subcategory: gSubKept ? gCat + '>' + gSubKept : undefined,
        // THE ghost weight rule, not a raw field read. `(gd && Number(gd.wt)) || 0`
        // made a placeholder written without a `wt` read 0 g here and the engine's
        // estimate elsewhere (_ghostRow / _ghostWeight), so the same NOT-IN-CLOSET
        // row weighed two different amounts depending on which path merged it.
        weight: _ghostWeight(gd, gk, gSubKept), _name: gk, _ghost: true, packed: !gUnpacked,
        // The glyph the row was drawn with, so the packed row keeps the meal's
        // own emoji instead of the category fallback.
        icon: (gd && gd.icon) || undefined,
        // The Counts-As travels WITH the ghost. Without it a packed NOT-IN-CLOSET
        // row is unconditionally 🎒 Carry: the reader picked Worn or Consumed on
        // the recommendation row, packing promoted the row to a ghost, and the
        // type went with the recommendation — measured, a ghost seeded with
        // `weightType: 'worn'` or `'consumable'` rendered Carry.
        weightType: gWeightType,
        // Re-attach the missing row's essential flag (persisted on
        // ghost-pack) so the ghost keeps the MUST badge next to NOT IN
        // CLOSET across reloads, and its layer so the row strips + buckets
        // exactly like its recommendation row did.
        _must: (gd && gd.must) ? true : undefined,
        // Same for the tier: a RECOMMENDED (not essential) ghost keeps its
        // badge across reloads. `tier` is the persisted word (a packed PICK, the
        // case `rec` could never express — it only ever meant "optional");
        // `rec` stays as the fallback for ghosts written before it existed, and
        // a ghost with neither simply carries no tier, its previous rendering.
        _badge: (gd && (gd.tier || (gd.rec ? _recTierValue('OPTIONAL') : undefined))) || undefined,
        // Same provenance the plain `_ghostRow` carries: the packed row and the
        // surfaces that rebuild it must agree about who added it.
        _planSource: (gd && gd.src === 'plan') ? true : undefined,
        _layer: (gd && gd.layer && LAYERS[gd.layer]) || null
      }, gCat);
    }
    // THE TIER THE PICK RECORD HOLDS, on EVERY row this list hands out.
    // `td_gear_pack_picks` says which tier a row was applied from, and the
    // renderer paints the ✨ or the Optional chip from it — so a row whose
    // record lives here must carry it, or the card states a tier the record
    // contradicts (the rendered row of an owned pick read "Optional" while the
    // list had answered the slot with the user's own gear).
    for (var pr = 0; pr < list.length; pr++) {
      var prRow = list[pr];
      if (!prRow) continue;
      var prName = prRow.name || prRow.item || '';
      if (!prName) continue;
      var prTier = nodeTierFor(prName);
      if (prTier) {
        prRow._recPick = true;
        prRow._recTier = prTier;
      }
    }
    return list;
  }

  // One read of the pick record, so the three row builders cannot disagree
  // about which tier a row was applied from.
  function nodeTierFor(name) {
    try { return String(gearPackPickTier(name) || ''); } catch (_) { return ''; }
  }

  // Checklist progress: packed / TOTAL of the gear universe.
  //
  // `packed` is answered by the CHECKLIST (a ticked row writes TRUE, an added
  // but unpicked row writes FALSE) with the plan's own `packed` flag and the
  // ghost map as fallbacks — a generated pack reads its real size before the
  // first tick.
  // The packed-state ANSWER, keyed by normalized name, for any surface that
  // needs a per-item flag rather than just the pair (a row that must paint
  // itself checked, a weight that accumulates only over packed rows).
  //
  // This exists because two consumers were each re-deriving "is this item
  // packed?" from raw localStorage with their own normalization, while the
  // COUNT came from `gearPackChecklistProgress`. Those are two statements of one
  // fact, so a surface could report `16/16 · 100%` while every one of its rows
  // read unpacked — which is how the Active Trip gear pane ended up claiming
  // "0 g · No dead weight" and offering no dead-weight control on a fully packed
  // trip (the toggle is injected only into rows whose checkbox is checked).
  //
  // The rules are exactly `gearPackChecklistProgress`'s, in one place:
  //   • checklist wins (normalized, via _packedKeySet);
  //   • the planner's own `packed` flag also counts;
  //   • a ghost counts unless the checklist says the user unticked that row.
  // Anything that needs a packed flag asks HERE rather than reopening the key
  // space; a new rule belongs in both calls above or in neither.
  function gearPackPackedKeySet(opts) {
    opts = opts || {};
    var map = opts.checklist || _getPackedState() || {};
    var plan = opts.planItems || _planGearItems();
    var ghosts = opts.ghosts || _getGhostPackedReadOnly() || {};
    var packedKeys = _packedKeySet(map);
    var out = {};
    var k;
    for (k in packedKeys) {
      if (Object.prototype.hasOwnProperty.call(packedKeys, k)) out[k] = true;
    }
    for (var pi = 0; pi < plan.length; pi++) {
      var pit = plan[pi] || {};
      var pKey = _normGearName(pit.name || pit.item || pit._name);
      if (pKey && pit.packed === true) out[pKey] = true;
    }
    var explicitlyUnpacked = _untickedKeySet(map);
    for (k in ghosts) {
      if (!Object.prototype.hasOwnProperty.call(ghosts, k)) continue;
      var gKey = _normGearName(k);
      if (gKey && explicitlyUnpacked[gKey] !== true) out[gKey] = true;
    }
    return out;
  }

  function gearPackChecklistProgress(opts) {
    opts = opts || {};
    if (!opts.checklist && !opts.planItems && !opts.ghosts && !opts.universe && !opts.closetItems) {
      return gearPackMemo('checklistProgress', function () {
        return _gearPackChecklistProgressCompute({});
      });
    }
    return _gearPackChecklistProgressCompute(opts);
  }
  function _gearPackChecklistProgressCompute(opts) {
    opts = opts || {};
    var map = opts.checklist || _getPackedState() || {};
    var plan = opts.planItems || _planGearItems();
    var ghosts = opts.ghosts || _getGhostPackedReadOnly() || {};
    // Normalized lookups, NOT `map[key]`: the checklist is keyed by the
    // item's own name ("Tent") while the universe is keyed by the normalized
    // name ("tent"), so a direct read silently answered "not packed" for a
    // fully packed trip. Both seams below are the canonical normalizers.
    var packedKeys = _packedKeySet(map);
    var presentKeys = _checklistPresentSet(map);
    var planPacked = {};
    for (var pi = 0; pi < plan.length; pi++) {
      var pit = plan[pi] || {};
      var pKey = _normGearName(pit.name || pit.item || pit._name);
      if (pKey && pit.packed === true) planPacked[pKey] = true;
    }
    // Rows the user has EXPLICITLY unticked. A tick writes `false`, so this is the
    // user ANSWERING a question the ghost map had already answered for them.
    // It gates the ghost fallback ONLY: the plan's own `packed` flag is an
    // authoritative statement from the planner (`_setPlanPacked` keeps it in
    // step with every mutation) and outranks the checklist, so this must not
    // demote it — see the "packed wins from either side" contract.
    var explicitlyUnpacked = _untickedKeySet(map);
    var universe = opts.universe || _gearUniverse({ planItems: plan, ghosts: ghosts, closetItems: opts.closetItems });
    // THE RETIRED ANIMALS' WATER ROW IS NOT COUNTED (user request 2026-12-11:
    // "pet water shouldn't be an independent row anymore"). Its litres are part
    // of the Water Carry, so a checklist written by an earlier build keeps a
    // "Pet Water 0.1L" key that nothing can tick and every count carries — the
    // pack read 28 rows and one permanent "not packed". The writer refuses new
    // ones; this is the same rule for the ones already stored, so the count,
    // the ticks and the list of what is left all agree without waiting for a
    // sweep to run on the surface that happens to be open.
    if (universe && universe.length) {
      universe = universe.filter(function (e) { return !_retiredPetWaterName(e && (e.name || e.key)); });
    }
    // The rows the list actually drew, when a mount has published them. A
    // checklist entry outside this set has no row to tick; see the plan-row
    // rule in the leftovers loop below.
    var drawnSubjectSet = gearPackDrawnSubjectSet() || {};
    var packed = 0;
    // The rows a press would still have to tick, named from the SAME universe
    // and the SAME rules as the counts beside them. Surfaces that name what is
    // left (the Trip Dialer's gear card) used to scan the raw checklist for
    // their own names, which cannot see the plan-drawn rows — so the card said
    // "1 of 1 left to pack: Headlamp" beside a pack holding more (user report:
    // "this is not detecting the items added to the gear checklist"). One scan,
    // one answer.
    var unpackedNames = [];
    // THE PLAN IS NOT A ROW OF THE PACK AT ALL (user request 2026-12-12: "the
    // hydration and nutrition row is not packed … it doesn't count as the
    // total … is counting it too, it shouldn't"). The band is a read-only
    // mirror of the planner card, so neither its own key nor its lines enter
    // this fraction: 34 packed out of 34 rows, never 34 of 35. This is what the
    // footer's fraction, the rail's badge, Unpack All's count and the
    // confirmation all read.
    // THE PLAN'S OWN LIST, by normalized name, so a row the plan states is
    // recognised whatever record happens to remember it.
    var _planMirrorKeys = {};
    try {
      var _pmr = gearPackPlanMirrorRows() || [];
      for (var _pmi = 0; _pmi < _pmr.length; _pmi++) {
        var _pmn = _normGearName((_pmr[_pmi] && _pmr[_pmi].name) || '');
        if (_pmn) _planMirrorKeys[_pmn] = true;
      }
    } catch (_) { _planMirrorKeys = {}; }
    // A plan line is the band's sentinel or a name the plan mirror states — and
    // it is NOT a row of this pack (user report 2026-12-12: the four meals of
    // "34 of 38" were the plan's own rows).
    var _isPlanLineKey = function (name) {
      var nm = String(name || '');
      if (!nm) return false;
      var nk2 = _normGearName(nm);
      if (nk2 && _planMirrorKeys[nk2] === true) return true;
      try { return _isPlanSectionKey(nm) === true; } catch (_) { return false; }
    };
    // …unless it is the READER'S OWN closet row wearing that name: that is their
    // gear, and it counts. Build the closet key set once per progress scan; the
    // old per-plan-row loop re-read the closet for every name.
    var _ownClosetKeys = null;
    var _isOwnClosetRow = function (name) {
      try {
        var want = _normGearName(name);
        if (!want) return false;
        if (!_ownClosetKeys) {
          _ownClosetKeys = {};
          var own = _getAllClosetItems() || [];
          for (var oi = 0; oi < own.length; oi++) {
            var on = _normGearName(own[oi] && (own[oi].name || own[oi].item));
            if (on) _ownClosetKeys[on] = true;
          }
        }
        return _ownClosetKeys[want] === true;
      } catch (_) { /* no closet -> not the reader's */ }
      return false;
    };
    var _progressClosetByKey = null;
    var _planRowsSkipped = 0;
    for (var u = 0; u < universe.length; u++) {
      var e = universe[u];
      if (_isPlanLineKey(e.name || e.key) && !_isOwnClosetRow(e.name || e.key)) {
        _planRowsSkipped++;
        continue;
      }
      if (packedKeys[e.key] === true || planPacked[e.key] === true) { packed++; continue; }
      // A ghost counts as packed — that is what the map means — UNLESS the
      // checklist says the user unticked that row. This heals the residue of
      // the unpack bug (an `unpackAll` that cleared the checklist but left the
      // ghost map behind) for anyone who already hit it, instead of waiting for
      // them to pack and unpack the row once more. Same rule in
      // `_mergeGhostRows`, which paints the row itself.
      // …except a PLAN's own row. Its ghost exists so the row can be DRAWN (the
      // plan writes it, no closet record backs it), not because the user packed
      // it — counting it here ticked the footer for rows whose checkbox was
      // unticked (user request: "do not auto mark as packed automatically those
      // hydration & nutrition items"). Plan rows are packed from the checklist
      // alone, exactly as their row renders.
      if (e.source === 'ghost' && explicitlyUnpacked[e.key] !== true
          && !gearPackIsPlanRow(e.name || e.key)) { packed++; continue; }
      unpackedNames.push(String(e.name || e.key));
    }
    var total = universe.length - _planRowsSkipped;
    // Checklist entries the universe no longer lists (a removed recommendation,
    // a stale ghost) still count as the trip's own rows — they are in the
    // checklist the user ticks, so dropping them would make a packed row
    // invisible to its own count.
    for (var k in presentKeys) {
      if (!Object.prototype.hasOwnProperty.call(presentKeys, k)) continue;
      if (!_universeHas(universe, k)) {
        // A PLAN row outlives the plan's surface. With Hydration & Nutrition
        // switched off the pack no longer draws the planner's rows, so a
        // leftover checklist entry for one of them must not keep it in the
        // denominator — the Edit Pack stage read "18 of 20 packed" over an
        // 18-row list (user report: "if hydration and meals is disabled, the
        // gear checklist is counting the 2 elements that are not shown").
        if (!_isCookHydrationPluginEnabled()
            && (gearPackIsPlanRow(k) || gearPackIsHydrationPlanName(k))) continue;
        // …AND A PLAN ROW THE PLAN NO LONGER DRAWS. The planner's rows carry
        // their AMOUNT in the name ("Water Carry 0.9L"), so a new amount leaves
        // the previous twin in the checklist with no row to tick: after Pack
        // all the card read every row ticked on screen beside a "30/34 packed"
        // pill, the four strays being plan rows from the old amount (user
        // report 2026-11-22). The DRAWN subject is the test — the same rule the
        // ghost loop above applies — and a PACKED twin still counts, because
        // that row is real and only the list stopped drawing it.
        if (_drawnSubjectPublished && packedKeys[k] !== true
            && !drawnSubjectSet[k]
            && (gearPackIsPlanRow(k) || gearPackIsHydrationPlanName(k))) continue;
        // THE SECTION'S OWN KEY IS NOT A ROW, and neither is a mirrored line:
        // the section is counted once above, from its own key.
        if (k === GEAR_PACK_PLAN_SECTION
            || _normGearName(k) === _normGearName(GEAR_PACK_PLAN_SECTION)) continue;
        if (_isPlanLineKey(k) && !_isOwnClosetRow(k)) continue;
        // …and the trip-shape gate, on the same rule the LIST draws with. A
        // day trip hides Sleep and Shelter, so a leftover checklist entry for
        // either is a row no list will ever render: counting it left the badge
        // reading "24 of 27 packed" over a 24-row pack that could never reach
        // 27 (user report 2026-11-20: "why 24 or 27?"). A row the gate hides
        // cannot be ticked, so it is not part of this trip's pack.
        if (!_progressClosetByKey) _progressClosetByKey = _closetByKey();
        var rowCat = _checklistRowCategory(k, _progressClosetByKey);
        if (rowCat && !_isCategoryAllowed(rowCat, _readDraft())) continue;
        universe.push({ key: k, name: k, source: 'checklist' });
        total++;
        if (packedKeys[k] === true) packed++;
        // The checklist's OWN spelling, not the normalized key, so a name this
        // bridge hands a surface reads like the row it stands for.
        else unpackedNames.push(String(_checklistKeyFor(map, k) || k));
      }
    }
    return {
      packed: packed,
      total: total,
      pct: total > 0 ? Math.round((packed / total) * 100) : 0,
      unpacked: unpackedNames
    };
  }

  // The category a checklist-only row belongs to, read from the two records
  // that can still name it once its row is no longer drawn: the closet (by
  // normalized key) and the ghost map (which stores the category the row was
  // written with). Empty when neither knows the item.
  function _checklistRowCategory(key, closetByKey) {
    try {
      var it = (closetByKey || _closetByKey())[key];
      if (it) return _catOfItem(it);
    } catch (_) {}
    try {
      var ghosts = _getGhostPackedReadOnly() || {};
      for (var g in ghosts) {
        if (!Object.prototype.hasOwnProperty.call(ghosts, g)) continue;
        if (_normGearName(g) === key && ghosts[g] && ghosts[g].cat) return String(ghosts[g].cat);
      }
    } catch (_) {}
    return '';
  }

  function _universeHas(universe, key) {
    for (var i = 0; i < universe.length; i++) {
      if (universe[i].key === key) return true;
    }
    return false;
  }

  // The same universe as a normalized-name SET, for callers that filter
  // (the category card's distribution). Exported so that surface cannot keep
  // a private second copy of the rule.
  function gearPackChecklistUniverseSet(opts) {
    var set = {};
    var u = _gearUniverse(opts || {});
    for (var i = 0; i < u.length; i++) set[u[i].key] = true;
    return set;
  }

  // "Is the plan's hydration & nutrition in the pack?" — ONE verdict for every
  // surface that asks. The planner's Gear Pack sync bar and the compact Active
  // Trip hydration card both state this, and both are making a claim about the
  // SAME checklist map, so neither may compute it privately (a private copy is
  // how one surface says "added" while the pack list shows nothing).
  //
  // `rows` is the caller's own deriveHydrationRows(result, t) output: the row
  // NAMES are the checklist keys, so a caller that derives its own names would
  // be tracking a different set than the pack renders.
  //
  // AUTO owns the rows — the pack renders them by virtue of the mode, whether
  // or not the checklist has been written yet — so there they count as in the
  // pack. MANUAL hands the list to the user, so PRESENCE in the checklist is
  // the answer: `!== undefined`, because the planner's "Add to gear checklist"
  // writes added rows as UNPACKED (false) and packed (true) is a later,
  // separate fact.
  function gearPackPlanSyncState(rows, opts) {
    opts = opts || {};
    var map = opts.checklist || _getPackedState() || {};
    var names = [];
    for (var i = 0; i < (rows || []).length; i++) {
      var n = rows[i] && rows[i].name;
      if (n) names.push(n);
    }
    var mode = _readHydrationPackMode();
    // NORMALISED, through the same two readers the pack itself draws its ticks
    // with. A checklist is keyed by whatever spelling a row was packed under,
    // and the plan's names CARRY THEIR AMOUNT ("Water Carry 3.3L"): stepping
    // the amount leaves the previous spelling behind, so the raw key space can
    // hold both "Water Carry 3.3 L": true and "Water Carry 3.3L": false for
    // ONE row. Read raw, the pill counted the stale `false` and announced "3 of
    // 4 packed" over a list whose four rows all drew a tick (user report
    // 2026-11-22) — a green pack presented as amber. Presence stays `!==
    // undefined` (a row written UNPACKED is on the list) and packed stays
    // `=== true`, which is exactly what _checklistPresentSet/_packedKeySet
    // filter for.
    var presentKeys = _checklistPresentSet(map);
    var packedKeys = _packedKeySet(map);
    var present = 0, packedCount = 0;
    for (var j = 0; j < names.length; j++) {
      var rowKey = _normGearName(names[j]);
      if (!rowKey) continue;
      // …AND THE ROW'S OWN SYNC KEY (user report 2026-12-03: the Active Trip's
      // hydration card read "0 of 2 packed" beside plan rows the Gear Pack drew
      // ticked). The checklist stores a plan row under `hyd:water` / `hyd:…`,
      // and the pack's OWN rows tick on that key — this verdict only knew the
      // name, so it called a packed row unpacked. Same key first, name second,
      // and `_normGearName` keeps the colon out of the way on both sides.
      var hydKey = '';
      try { hydKey = (rows[j] && rows[j]._hydKey) ? _normGearName('hyd:' + String(rows[j]._hydKey)) : ''; } catch (_) { hydKey = ''; }
      if (presentKeys[rowKey] || (hydKey && presentKeys[hydKey])) present++;
      if (packedKeys[rowKey] || (hydKey && packedKeys[hydKey])) packedCount++;
    }
    var total = names.length;
    // `total > 0` first: with nothing derived there is nothing to be in the
    // pack, and a vacuous `true` here is how a surface would announce "in your
    // gear pack" over an empty plan.
    var added = total > 0 && (mode === 'AUTO' || present === total);
    return {
      mode: mode,
      names: names,
      total: total,
      present: present,
      packed: packedCount,
      added: added,
      partial: !added && present > 0
    };
  }

  // Best-effort persistence fallback when globalFinishPacking isn't wired
  // yet (isolated context / early boot) — mirrors ActiveTripView's
  // atSaveConfirmState. Manual merge (ES5-style module, no Object.assign).
  // The CONFIRMATION is the trip's (`td_active_trip_confirm_state` is the Active
  // Trip's deploy state machine, not a pack key). A sandbox pack change is not a
  // decision about the trip's pack, so the simulator may neither clear nor set
  // that flag — otherwise exploring a scenario would un-confirm a pack the user
  // had already confirmed for the trip they are about to walk.
  /**
   * Is the trip's gear pack FROZEN?
   *
   * A confirmed pack is the user's answer about the gear they packed, so no
   * AUTOMATIC reconcile may edit it afterwards: not the closet drift purge, not
   * the ghost clear, not the out-of-shape plan-row drop (user report 2026-11-21:
   * "if we confirmed the gear pack, don't change the gear checklist with new
   * recommendations. we need to freeze it. unless the user makes changes
   * manually"). A restart re-derived the plan, three rows fell out of shape and
   * the confirmed 32/32 came back as 29/32.
   *
   * Manual edits still land: they go through `gearPackChecklistMutation` /
   * `_writeChecklist`, which never consult this. "Frozen" means the app stops
   * editing the pack behind the user's back, not that the user cannot.
   */
  /**
   * The phase the PACK belongs to, from the stored state the Active Trip's own
   * machine writes: 'pre-deploy' while the trip is still being planned,
   * 'active' once it has started, 'complete' once it is over.
   *
   * `tripState` answers for itself (an explicit 'pre-deploy' is not outvoted by
   * a stale stamp from an earlier trip); the two stamps are the rescue for a
   * confirm state written before that key existed — the same order the Active
   * Trip and the pack widget read them. Read raw, because `_readConfirmState`
   * injects a `pre-deploy` default that would make the stamps unreachable.
   */
  function _tripPhaseForPack() {
    var cs = null;
    try {
      var raw = (typeof window !== 'undefined' && window.localStorage)
        ? window.localStorage.getItem('td_active_trip_confirm_state') : null;
      if (raw) cs = JSON.parse(raw);
    } catch (_) { cs = null; }
    if (cs && typeof cs === 'object' && cs.tripState) {
      var st = String(cs.tripState);
      if (st === 'active' || st === 'deployed' || st === 'live') return 'active';
      if (st === 'complete' || st === 'completed' || st === 'finished') return 'complete';
      // A STORED 'pre-deploy' IS A CACHE, NOT A FACT, SO IT DOES NOT WIN.
      // The confirm document is written while the trip is being PLANNED and is
      // re-stamped to 'active' by the Active Trip's own loader
      // (`atLoadConfirmState`) when it resumes. This read happens before that
      // reconciliation, so trusting the cached spelling answered "still being
      // planned" for a trip already under way: the mount repairs and the
      // closet-drift check then ran on a bag being carried and PURGED packed
      // rows whose closet lookup came back empty (a closet still syncing looks
      // exactly like a deleted item), with the toast to match — the repeated
      // "when I resumed the trip the gear checklist changed" report
      // (2026-12-07). The deploy stamp is written at deploy and removed by the
      // teardown, so it is the durable statement; fall through and let it
      // answer, exactly as `atLoadConfirmState` does.
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        if (window.localStorage.getItem('mission_completed_at')) return 'complete';
        if (window.localStorage.getItem('mission_deployed_at')) return 'active';
        // The lock mirror is the second stamp the Active Trip's loader accepts
        // for a started trip; the two readers must agree on what "running" is.
        if (window.localStorage.getItem('is_mission_locked') === 'true') return 'active';
      }
    } catch (_) { /* no stamps → the pack is still being planned */ }
    return 'pre-deploy';
  }

  function _gearPackFrozen() {
    try {
      if (!_confirmationIsTripOwned()) return false;
      var cs = _readConfirmState();
      if (cs && cs.packedComplete === true) return true;
      // A STARTED (OR FINISHED) TRIP IS FROZEN TOO. The confirmation used to be
      // the only freeze, so a trip started without it — or one whose
      // confirmation a row mutation had just re-opened — re-ran the mount-time
      // repairs on every resume, purged rows through the checklist mutation
      // seam (which forces the confirmation open), and then let the closet-drift
      // check announce the result (user report 2026-12-04: "why do I get a toast
      // when we resume the trip saying that my gear checklist has changed? that
      // should never happen"). A pack on a running trip is the bag being
      // carried: no automatic pass may edit it or report on it. Manual edits
      // still work, and the pack-vs-closet review stays a deliberate action.
      return _tripPhaseForPack() !== 'pre-deploy';
    } catch (_) {
      try {
        var cs2 = _readConfirmState();
        return !!(cs2 && cs2.packedComplete === true);
      } catch (__) { return false; }
    }
  }

  function _confirmationIsTripOwned() {
    // Both surfaces now own a confirmation of their own (`SIMULATOR_GEAR_KEYS`
    // splits the key), so a pack surface always has one to read and write.
    return true;
  }

  function _persistConfirm(update) {
    if (!_confirmationIsTripOwned()) return;
    try {
      var cur = _readConfirmState();
      var next = {};
      for (var k in cur) { if (cur.hasOwnProperty(k)) next[k] = cur[k]; }
      for (var uk in (update || {})) { if (update.hasOwnProperty(uk)) next[uk] = update[uk]; }
      // A CONFIRMATION BELONGS TO THE PACK IT WAS GIVEN FOR. Recording the
      // checklist signature at confirm time is what lets a restart tell a
      // hydration re-write of the SAME pack from a real change: without it the
      // boot re-read cleared packedComplete and the confirmed pack came back
      // unconfirmed (user report 2026-11).
      if (next.packedComplete === true && !next.packedChecklistSig) {
        next.packedChecklistSig = _gearTripChecklistSignature();
      }
      if (next.packedComplete === false) delete next.packedChecklistSig;
      window.localStorage.setItem(gearPackStorageKey('td_active_trip_confirm_state'), JSON.stringify(next));
      // Announce the write on the SAME channel the Active Trip view's own
      // confirm actions use (atSaveConfirmState). The briefing checklist
      // re-renders from this event, so the pack's Confirm bar — and a pack
      // edit that re-opens the review (packedComplete reset above) — updates
      // it in place instead of waiting for a remount (user request 2026-11:
      // "verify the gear pack's Confirm bar actually updates the briefing
      // checklist live"). This is the pack's ONE confirm writer, so both the
      // widget and the weight card's fallback go through it.
      try {
        if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function'
            && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new window.CustomEvent('at:confirm-state-changed'));
        }
      } catch (_) {}
    } catch (_) {}
  }

  // ── The pack's list has ONE change channel ──────────────────────────────
  //
  // Four surfaces caption the same list: the canvas, the Edit Pack footer's
  // progress card, the weight card and the pack-advice card. Until this seam
  // existed they were synchronised by WHERE a change happened to be noticed —
  // each writer re-mounted the canvas and the canvas re-mounted everyone — so
  // a write that did not repaint the canvas (the advice card's own actions) or
  // a change with no write at all (a strategy switch rewrites the MODE and
  // writes nothing) left the companions captioning the previous list (user
  // report: switch manual → "Show Recommendations" and the footer still read
  // "No items in your checklist yet", all three bulk actions disabled, badge 0).
  //
  // So the channel is raised where the list is actually DECIDED, which is two
  // places and only two: `_writeChecklist` (every write — the mutation seam, the
  // one-shot Undo's restore, a reset, and any other surface's write) and
  // `_setGearMode` (a mode that really changed). Both sit below the widget and
  // below the advice card, so no surface has to remember to announce anything.
  //
  // It is a SUBSCRIBER LIST rather than a document event on purpose: the
  // audience is in this module graph, `td:gear-closet-changed` already carries
  // the pack↔closet two-way signal for the Hydration planner (a different
  // meaning, not a second thing to guess at), and a module-scoped channel is
  // exercisable in a plain test sandbox with no `CustomEvent` fake standing in
  // for the real thing.
  var _packListSubs = [];
  var _packListPending = false;
  var _packListReasons = [];
  // The state the last delivery announced. A mount's own prune/sync passes can
  // write the checklist and put it back exactly as it found it, and every write
  // used to fan out to every live surface — which re-mounted the surface that
  // wrote, whose mount wrote again. That echo is the Gear Checklist freeze
  // (2026-11: 20–30 s stall on modal open/close). Announce only when the list
  // the surfaces caption actually differs from the last announced one.
  var _packListDeliveredSignature = null;
  // A counter for "the list has moved", bumped by every announcement. A surface
  // that repaints immediately after its OWN write records the generation it
  // painted (the widget keeps it on the slot), and the deferred fan-out skips
  // it: one action is one full render, not a render by the writer plus a second
  // by the delivery (measured on the pack's own Pack all: two paints per press).
  var _packListGeneration = 0;
  function gearPackListGeneration() { return _packListGeneration; }

  /** Subscribe to the list-change channel. Returns an unsubscribe function. */
  function onPackListChanged(fn) {
    if (typeof fn !== 'function') return function () {};
    _packListSubs.push(fn);
    var live = true;
    return function () {
      if (!live) return;
      live = false;
      var at = _packListSubs.indexOf(fn);
      if (at !== -1) _packListSubs.splice(at, 1);
    };
  }

  function _packListStateSignature() {
    var keys = [
      'td_gear_checklist',
      'td_gear_worn_state',
      'td_gear_used_state',
      'td_gear_packed_missing',
      'td_gear_plan_rows',
      'td_gear_pack_weight_overrides',
      'td_gear_pack_strategy',
      'td_gear_pack_excluded',
      'td_gear_pack_picks',
      'htfp_pack_mode'
    ];
    var parts = [];
    var hasValue = false;
    for (var i = 0; i < keys.length; i++) {
      var raw = _gearGet(keys[i]);
      if (raw != null) hasValue = true;
      parts.push(keys[i] + '=' + (raw == null ? '' : raw));
    }
    return { value: parts.join('\u0001'), hasValue: hasValue };
  }

  function _packListDeliver() {
    _packListPending = false;
    var reasons = _packListReasons.slice();
    _packListReasons = [];
    var signature = _packListStateSignature();
    if (signature.hasValue && signature.value === _packListDeliveredSignature) return;
    // This delivery now describes the list every surface is about to show: a
    // second announcement over the SAME state has nothing left to say, and
    // re-mounting for it was what kept the pack refreshing itself (the echo the
    // comment above `_packListDeliveredSignature` describes).
    _packListDeliveredSignature = signature.value;
    if (signature.hasValue) _packListDeliveredSignature = signature.value;
    // Snapshot + iterate by index: a subscriber that unsubscribes (or
    // subscribes) during delivery must not shift the list under the loop.
    var subs = _packListSubs.slice();
    for (var i = 0; i < subs.length; i++) {
      try { subs[i]({ reasons: reasons }); } catch (_) {}
    }
  }

  function _emitPackListChanged(reason) {
    var why = String(reason || 'change');
    _packListGeneration += 1;
    if (_packListReasons.indexOf(why) === -1) _packListReasons.push(why);
    if (_packListPending) return;
    _packListPending = true;
    // DEFERRED, and coalesced — both are load-bearing:
    //
    // Deferred because every writer repaints its OWN surface synchronously
    // right after the write, and the companions caption what that surface
    // PAINTED — the modal footer counts the rendered rows, not the stored map.
    // Announcing synchronously would have every companion re-read the previous
    // list, i.e. the same staleness class this seam was built to remove, one
    // tick earlier.
    //
    // Coalesced because one user action is several writes: the advice card's
    // "add every suggestion" is one `gearPackChecklistMutation('add')` per
    // item, and N deliveries would mount the weight card N times.
    var run = function () { _packListDeliver(); };
    try {
      if (typeof queueMicrotask === 'function') queueMicrotask(run);
      else if (typeof Promise === 'function') Promise.resolve().then(run);
      else setTimeout(run, 0);
    } catch (_) { run(); }
  }

  /** Run `fn` with the checklist writes coalesced: every mutation inside still
   *  edits the live map, but storage is written once and the two change signals
   *  fire once, after `fn` returns. Nested calls join the outer batch. */
  function gearPackChecklistBatch(fn) {
    var outer = _checklistBatch;
    var mine = { state: null, surface: null, pending: {} };
    _checklistBatch = mine;
    var out;
    try {
      out = typeof fn === 'function' ? fn() : undefined;
    } finally {
      _checklistBatch = outer;
      var state = mine.state;
      var pending = mine.pending;
      if (outer) {
        // A nested batch hands its last state and pending writes to the owner.
        if (state) outer.state = state;
        if (mine.surface) outer.surface = mine.surface;
        outer.pending = outer.pending || {};
        for (var pk in pending) {
          if (Object.prototype.hasOwnProperty.call(pending, pk)) outer.pending[pk] = pending[pk];
        }
      } else {
        // Auxiliary maps first: the final checklist write announces the change
        // and its listeners must read the finished ghost, pick, used and
        // snapshot documents. Each key is written once, no matter how many
        // rows the action changed.
        for (var wk in pending) {
          if (!Object.prototype.hasOwnProperty.call(pending, wk)) continue;
          var write = pending[wk];
          try {
            if (write.remove) _gearRemove(write.name, write.surface);
            else _gearSet(write.name, write.value, write.surface);
          } catch (_) { /* one bad value must not drop the rest of the batch */ }
        }
        if (state) _writeChecklist(state, mine.surface);
      }
    }
    return out;
  }

  // Persist the live checklist AND invalidate the gear confirmation. Every
  // pack mutation funnels through here, so any change after "Gear checklist
  // confirmed" forces a re-confirmation (user request): clearing
  // packedComplete brings the widget's confirm bar back and re-enables the
  // AT gear-step CTA / stepper badge. Accepts an object or a raw JSON string.
  // A BULK WRITE IS ONE WRITE (user report 2026-12-11: "packing and unpacking
  // takes too long"). Every checklist write persists, invalidates the
  // confirmation, re-hydrates the Active Trip chrome and fires TWO events — so a
  // section that packs six rows did that six times, and the pack (a 30 KB+ card
  // with a detail card per row) re-rendered on each announcement. Inside a
  // `gearPackChecklistBatch` the writes collapse to the LAST state and the whole
  // fan-out happens once, after the caller's loop.
  var _checklistBatch = null;
  function _writeChecklist(state, surface, skipInvalidate) {
    if (_checklistBatch) {
      try {
        _checklistBatch.state = (typeof state === 'string') ? JSON.parse(state) : state;
      } catch (_) { /* an unreadable state leaves the last good one */ }
      if (surface) _checklistBatch.surface = surface;
      return;
    }
    // Pass the object through: `_gearSet` stringifies for storage once and
    // hands the same object to the gate publish (no second JSON.parse).
    _gearSet('td_gear_checklist', state, surface);
    // The rows now belong to THIS trip (see `_checklistForeignToTrip`). Written
    // with the same surface the checklist was written with, so the dashboard's
    // sandbox stamps its own document and a trip never adopts it.
    var stamp = _activeTripStamp();
    if (stamp) _gearSet(CHECKLIST_TRIP_KEY, stamp, surface);
    // The list the confirmation is measured against is now this one: a write IS
    // a change (invalidated below), so its own `td:gear-closet-changed`
    // announcement must not read as a second one (see the baseline below).
    _gearMarkChecklistReconciled();
    if (!skipInvalidate) _invalidateGearConfirmation();
    // User request: the Active Trip footer gear-confirm CTA (X/N) must track
    // the live checklist even BEFORE the gear step is confirmed. The
    // invalidation above only re-syncs the AT chrome when a confirmation was
    // already set, so plain pack/unpack left the CTA stale. Re-hydrate the
    // deploy row here on EVERY checklist mutation (lightweight: deploy row
    // only, no pack re-mount — the caller re-mounts its own surface).
    try {
      var _c = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('shell-canvas') : null;
      if (_c && typeof window.atHydrateDeployBtn === 'function') {
        try { window.atHydrateDeployBtn(_c); } catch (_) {}
      }
      if (_c && typeof window.atHydrateHeroTools === 'function') {
        try { window.atHydrateHeroTools(_c); } catch (_) {}
      }
    } catch (_) {}
    // TWO-WAY (pack → planner): announce the mutation on the canonical
    // td:gear-closet-changed signal (same one TripDialer's Pack All fires) so
    // the Hydration & Nutrition planner's pack-sync strip re-reads the
    // checklist live — packing/unpacking a row here updates the planner's
    // packed-status without a refresh. Guarded for sandboxes without
    // CustomEvent/dispatchEvent. Callers that also announce (Pack All) get
    // a harmless duplicate — listeners are idempotent re-reads.
    try {
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function' &&
          typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('td:gear-closet-changed'));
      }
    } catch (_) {}
    // The list itself is now different — announce it on the pack's own channel
    // (see `_emitPackListChanged`), so every surface captioning it can re-read.
    _emitPackListChanged('write');
  }

  // ── The confirmation is about the CHECKLIST, not about the closet ────────
  //
  // Every surface that changes the closet announces `td:gear-closet-changed`.
  // (A READ no longer does: `appDataStore`'s cache heal persists through a
  // silent write, and an identical write is not a change at all — that loop
  // froze the boot, see `gearClosetStore.write`.) But a genuine closet change
  // is still not a pack change. Binding the invalidation to the announcement
  // ALONE therefore answered "did the closet change?" as if it were "did the
  // pack change?": a user who
  // confirmed the pack and then restarted the app (or went Dashboard → Active
  // Trip, which re-mounts the closet panel) came back to "Confirm gear packed
  // (19/19)" over the very list they had confirmed (user report 2026-11).
  //
  // So an announcement is a PROMPT TO LOOK, not a verdict. The trip's checklist
  // that the confirmation was last reconciled with is remembered, and only a
  // checklist that actually differs re-opens the confirmation. `_writeChecklist`
  // keeps its DIRECT invalidation (a write is a change by construction) and
  // re-baselines, so its own announcement is not counted twice.
  //
  // Scoped to the TRIP on purpose: `td_active_trip_confirm_state` is the Active
  // Trip's deploy state, so the baseline is the canonical checklist whatever
  // surface (the dashboard's simulator included) happens to be mounted.
  var _gearConfirmedChecklist = null;
  function _gearTripChecklistSignature() {
    // SEMANTIC signature: the PACKED ROWS, sorted. A raw JSON string made a
    // re-serialized or re-ordered checklist look like a changed pack, so the
    // boot re-read invalidated a confirmation nobody had touched (user report
    // 2026-11: confirmed pack came back unconfirmed after a restart).
    //
    // It covers the GHOST map too (`td_gear_packed_missing`): a row packed but
    // not in the closet is still a packed row, and adopting one into the
    // closet is a pack change that must reopen the confirmation.
    var parts = [];
    try {
      var raw = _gearGet('td_gear_checklist') || '';
      var map = raw ? ((typeof raw === 'string') ? JSON.parse(raw) : raw) : null;
      if (map && typeof map === 'object') {
        for (var k in map) {
          if (map.hasOwnProperty(k) && map[k]) parts.push('c:' + String(k));
        }
      }
    } catch (_) { /* an unreadable checklist is no rows */ }
    try {
      var rawG = _gearGet('td_gear_packed_missing') || '';
      var ghosts = rawG ? ((typeof rawG === 'string') ? JSON.parse(rawG) : rawG) : null;
      if (ghosts && typeof ghosts === 'object') {
        for (var g in ghosts) {
          if (ghosts.hasOwnProperty(g)) parts.push('g:' + String(g));
        }
      }
    } catch (_) { /* an unreadable ghost map is no rows */ }
    parts.sort();
    return parts.join('\u0001');
  }
  function _gearMarkChecklistReconciled() {
    _gearConfirmedChecklist = _gearTripChecklistSignature();
  }
  // Seeded at load: the checklist already on the device is the one any
  // confirmation in it was given for, so the boot re-read has nothing to clear.
  _gearMarkChecklistReconciled();
  // BOOT RECONCILE — a page load is not an edit.
  //
  // The checklist a restart finds is the one restored from storage (plus the
  // rows the plan re-derives for it), and it is restored BEFORE the user
  // touches anything. If that pack no longer matches the signature the
  // confirmation recorded, the confirmation is still the user's answer about
  // the pack they packed: adopt the restored pack and re-stamp, instead of
  // letting the first write of the session revoke it. This is the report
  // "I confirmed the pack but when I restarted it tells me that I need to
  // confirm again" (2026-11-20), and the older migration below is the same
  // rule for a confirmation written before signatures existed.
  //
  // A real EDIT still re-opens the review: `_writeChecklist` invalidates
  // directly (its baseline is the list it just wrote) and the mutation seam
  // forces it, so only the boot window is protected here.
  try {
    var _bootConfirm = _readConfirmState();
    if (_bootConfirm && _bootConfirm.packedComplete === true) {
      var _bootSig = _gearTripChecklistSignature();
      if (!_bootConfirm.packedChecklistSig) {
        // Legacy: a confirmation written before signatures existed covered the
        // pack it was given for, so stamp it once and keep it.
        _persistConfirm({ packedComplete: true, packedChecklistSig: _bootSig });
      } else if (_bootPackHoldsSomethingPacked()) {
        // A RESTART IS NOT AN EDIT (2026-11-20): the restored pack re-derived
        // its plan rows, so its signature can differ from the one recorded
        // without the user touching anything. Adopt it.
        _persistConfirm({ packedComplete: true, packedChecklistSig: _bootSig });
      } else {
        // A DIFFERENT PACK IS NOT A CONFIRMED PACK (user report 2026-12-14: the
        // gear card read "Gear pack confirmed · 0 / 21 items packed" for a pack
        // nobody signed off). With nothing ticked there is no restored pack to
        // adopt — the stored confirmation belongs to another trip's bag — so the
        // review re-opens instead of the card claiming a signature nobody gave.
        _persistConfirm({ packedComplete: false });
      }
    }
  } catch (_) { /* storage unavailable — nothing to reconcile */ }

  /**
   * Has the TRIP's checklist changed since the confirmation was last reconciled
   * with it? Records the answer as it returns, so one change is reported once
   * however many surfaces announce it.
   */
  function gearPackChecklistChangedSinceConfirm() {
    var now = _gearTripChecklistSignature();
    if (_gearConfirmedChecklist === now) return false;
    _gearConfirmedChecklist = now;
    return true;
  }

  /**
   * Do two pack signatures differ ONLY in the rows a PLAN wrote?
   *
   * Starting a trip freezes its plan and the pack re-derives its plan rows from
   * that frozen copy ("/Water Carry 2.7L" → "Water Carry 3.3L", a meal at
   * another serving count). That rewrite is the APP keeping its own promise, not
   * the walker changing their bag — and it used to revoke a confirmation given
   * moments earlier (user report 2026-11-22: "this was happening after I started
   * the trip. the gear checklist shows that I need to confirm the pack again,
   * when I did it"). Everything the user packed is still packed, so the
   * confirmation is adopted onto the new statement instead of being dropped.
   *
   * Anything else — a closet row ticked or unticked, a ghost adopted, a plan row
   * the user ADDED by hand — is the pack, and still re-opens the review.
   */
  function _gearOnlyPlanRowsChanged(prevSig, nextSig) {
    try {
      if (String(prevSig || '') === String(nextSig || '')) return false;
      var keepUserRows = function (sig) {
        var parts = String(sig || '').split('\u0001');
        var out = [];
        for (var i = 0; i < parts.length; i++) {
          var p = parts[i];
          if (!p) continue;
          var name = p.slice(2);
          var isPlan = false;
          try {
            isPlan = gearPackIsPlanRow(name) === true || gearPackIsHydrationPlanName(name) === true;
          } catch (_) { isPlan = false; }
          if (!isPlan) out.push(p);
        }
        out.sort();
        return out.join('\u0001');
      };
      return keepUserRows(prevSig) === keepUserRows(nextSig);
    } catch (_) { return false; }
  }

  function _invalidateGearConfirmation(force) {
    if (!_confirmationIsTripOwned()) return;
    try {
      var cs = _readConfirmState();
      if (!cs || !cs.packedComplete) return;
      // Same pack as the one confirmed? Then nothing to revoke — this is the
      // boot re-read (or a re-serialization) announcing, not an edit. Only a
      // confirmation that recorded no signature (legacy) falls through, so a
      // build before this rule still behaves as it did.
      if (!force && cs.packedChecklistSig && cs.packedChecklistSig === _gearTripChecklistSignature()) return;
      // …and a change only the PLAN made (a freeze re-deriving its own rows) is
      // adopted, not revoked: the user's pack is untouched (see
      // `_gearOnlyPlanRowsChanged`).
      if (!force && cs.packedChecklistSig
          && _gearOnlyPlanRowsChanged(cs.packedChecklistSig, _gearTripChecklistSignature())) {
        _persistConfirm({ packedComplete: true, packedChecklistSig: _gearTripChecklistSignature() });
        return;
      }
      _persistConfirm({ packedComplete: false });
      // Re-sync the Active Trip chrome (stepper badge, deploy-row confirm
      // CTA) so the invalidation is visible immediately. Guarded for
      // non-AT / early-boot contexts where the canvas isn't mounted yet.
      // Prefer the narrow chrome passes: `globalUpdateTripUI` also remounts
      // the Gear Pack slot and re-hydrates every card, which turned one pack
      // edit into a whole-screen repaint. Fall back to it when the narrow
      // seams are absent (older host / tests).
      if (typeof window !== 'undefined') {
        var c = (typeof document !== 'undefined' && document.getElementById) ? document.getElementById('shell-canvas') : null;
        if (c) {
          var synced = false;
          try {
            if (typeof window.atHydrateStepper === 'function') { window.atHydrateStepper(c); synced = true; }
            if (typeof window.atHydrateDeployBtn === 'function') { window.atHydrateDeployBtn(c); synced = true; }
            if (typeof window.atHydrateHeroTools === 'function') { window.atHydrateHeroTools(c); synced = true; }
            if (typeof window.atApplyStepWidgetLayout === 'function') { window.atApplyStepWidgetLayout(c); synced = true; }
          } catch (_) { synced = false; }
          if (!synced && typeof window.globalUpdateTripUI === 'function') {
            try { window.globalUpdateTripUI(c); } catch (_) {}
          }
        }
      }
    } catch (_) {}
  }

  // ── A confirmed pack is FROZEN ──────────────────────────────────────────
  //
  // The recommendations are weather-driven: a forecast that refreshes while the
  // user is away re-plans the trip, so returning to it re-suggests rows the
  // user already packed (or excludes rows they confirmed) without anything
  // having changed on their side. That is the pack quietly disagreeing with the
  // person who confirmed it (user request 2026-11-18: "if the gear pack is
  // confirmed … lock the gear recommendations regardless of the change of
  // conditions").
  //
  // So the LAST conditions the pack was rendered with while the pack was still
  // unconfirmed are recorded here, and a confirmed pack reads THOSE instead of
  // the live forecast. Recording on render (not on the confirm press) is
  // deliberate: the confirmation has more than one writer (this module, the
  // Active Trip's `globalFinishPacking`), and what the user confirmed is what
  // was on screen when they pressed — whichever path wrote the flag.
  //
  // The record is released by the SAME rule that releases the confirmation: a
  // pack change reopens the review (see `_invalidateGearConfirmation`), so the
  // next render records fresh conditions and the trip plans live again.
  var REC_LOCK_KEY = 'td_gear_rec_locked';
  // The trip's ONE release valve for that freeze: an explicit "show me new
  // ideas" press. One-shot, so the next render plans live and re-records the
  // conditions it then planned against.
  var REC_BYPASS_KEY = 'td_gear_rec_bypass';

  /** The conditions a confirmed pack was planned against: frozen, or none. */
  /**
   * The conditions this trip's pack was last rendered against — confirmed or
   * NOT. `gearPackRecommendationLock` answers "may the app edit a confirmed
   * pack" (it requires the gear confirmation); this one answers "what was this
   * pack built for", which a STARTED trip needs too: the forecast refreshing
   * mid-trip must not re-suggest rows the user is already carrying (user report
   * 2026-11-22: a refresh replaced the confirmed-looking list with beanie,
   * five-finger socks and a dog fleece). The record is written on every unlocked
   * render (`gearPackRememberRecommendationInputs`) and this reader is how a
   * started trip reads it back.
   */
  function gearPackRecordedRecommendationInputs() {
    try {
      var raw = _gearGet(REC_LOCK_KEY, 'trip');
      var parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== 'object') return null;
      if (!parsed.wx || typeof parsed.wx !== 'object') return null;
      return {
        strategy: (typeof parsed.strategy === 'string') ? parsed.strategy : '',
        wx: parsed.wx
      };
    } catch (_) { return null; }
  }

  /**
   * "Show me new ideas" — the press that releases this trip's frozen basis, so
   * the next render re-plans for today's conditions (user request 2026-11-22:
   * "the first suggestion should be the last trip's conditions. but if the user
   * clicks on new ideas ignore this ok?"). The pack is the only writer of its
   * own keys; the designer asks through the bridge.
   */
  function gearPackRequestNewRecommendations() {
    try { _gearSet(REC_BYPASS_KEY, JSON.stringify({ at: Date.now() }), 'trip'); return true; } catch (_) { return false; }
  }

  /** One-shot: was a re-plan asked for? Clears the flag as it answers, so a
   *  single press releases a single render. */
  function gearPackTakeRecommendationBypass() {
    try {
      var raw = _gearGet(REC_BYPASS_KEY, 'trip');
      if (raw == null || raw === '') return false;
      _gearRemove(REC_BYPASS_KEY, 'trip');
      return true;
    } catch (_) { return false; }
  }

  function gearPackRecommendationLock() {
    var cs = null;
    try { cs = _readConfirmState(); } catch (_) { cs = null; }
    if (!cs || cs.packedComplete !== true) return { locked: false };
    var rec = null;
    try {
      var raw = _gearGet(REC_LOCK_KEY, 'trip');
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') rec = parsed;
    } catch (_) { rec = null; }
    // A pack confirmed by a build that had no record: still LOCKED (the plan
    // rows must not be rewritten) — it just has no frozen conditions to read.
    return {
      locked: true,
      strategy: (rec && typeof rec.strategy === 'string') ? rec.strategy : '',
      wx: (rec && rec.wx && typeof rec.wx === 'object') ? rec.wx : null
    };
  }

  /**
   * The recommendation rows a CONFIRMED pack may still draw.
   *
   * A confirmed pack is the bag the user packed, so the engine's live opinion
   * is not part of it. A restart (or a forecast refresh) re-planned the trip and
   * put three new ✨ rows beside a pack that had just been signed off — the
   * count moved from 30/30 to 30/33 and the review the user had already
   * answered asked again (user report 2026-11-23: "if gear is confirmed, don't
   * show me new recommendations about my gear pack unless the user unpacks").
   *
   * Any real pack change releases the confirmation (`_invalidateGearConfirmation`),
   * so this is exactly "the user has not unpacked anything": they keep the list
   * they confirmed, and unpacking a row brings the suggestions back.
   *
   * @param {Array} rows — the gap-fill recommendations the render would add
   * @param {{ allowNew?: boolean }} [opts] — `allowNew` is the ONE press that
   *   may re-plan a confirmed pack (the "New ideas" / bypass press). Every
   *   other caller leaves it unset, so the freeze holds.
   * @returns {Array} the rows to draw: all of them while unconfirmed, none once
   *   the pack is confirmed (the confirmed rows already hold their checklist
   *   entries, so dropping the suggestions cannot hide anything the user packed)
   */
  function gearPackVisibleRecommendations(rows, opts) {
    var list = Array.isArray(rows) ? rows : [];
    if (opts && opts.allowNew === true) return list;
    try {
      if (!gearPackRecommendationLock().locked) return list;
      return [];
    } catch (_) { return list; }
  }

  /** Record the conditions the pack is being rendered against, while unlocked.
   *
   *  `opts.freezeOnce` is the RUNNING-TRIP rule (user request 2026-11-23:
   *  "changing when I restart the app and resume the trip … we need to freeze
   *  this"). The record used to be rewritten on every unlocked render, so a
   *  forecast refresh — or simply reopening the app — re-planned a trip the user
   *  had already set off on. A started trip records its basis the first time it
   *  is seen and reads that record from then on; only a new trip (which clears
   *  the record) or the explicit "New ideas" press releases it. */
  function gearPackRememberRecommendationInputs(wxCtx, strategy, opts) {
    try {
      if (!_confirmationIsTripOwned()) return;
      if (gearPackRecommendationLock().locked) return;
      if (!wxCtx || typeof wxCtx !== 'object') return;
      if (opts && opts.freezeOnce === true && gearPackRecordedRecommendationInputs()) return;
      // Bounded to the readings the recommendation and its advisory read, all
      // primitives: a stored copy of the whole context would carry live
      // service objects that mean nothing on the next boot.
      var keys = ['dayTemp', 'nightTemp', 'wind', 'precip', 'sky', 'tempHigh', 'tempLow',
        'rain', 'windKmh', 'uvi', 'activeLow', 'activeHigh', 'activeLowMeta',
        'activeLowAir', 'activeLowFeel', 'rawTempLow', 'rawTempHigh',
        'providerFeelLow', 'providerFeelHigh', 'selectedFeelLow', 'selectedFeelHigh',
        'weatherFeelMode', 'precipMm', 'snowMm', 'hasLive', 'tripTempKnown'];
      var wx = {};
      for (var i = 0; i < keys.length; i++) {
        var v = wxCtx[keys[i]];
        if (v === undefined) continue;
        if (v === null || typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') wx[keys[i]] = v;
      }
      _gearSet(REC_LOCK_KEY, JSON.stringify({
        strategy: String(strategy || ''),
        wx: wx
      }), 'trip');
    } catch (_) { /* storage unavailable — live conditions stand */ }
  }

  function _isPluginEnabled(id) {
    try {
      if (typeof window !== 'undefined') {
        if (typeof window.globalIsPluginEnabled === 'function') {
          return !!window.globalIsPluginEnabled(id);
        }
        if (window.localStorage) {
          var val = window.localStorage.getItem('plugin_' + id);
          if (val === 'false') return false;
          if (val === 'true') return true;
        }
      }
    } catch (_) {}
    return true;
  }

  // The PETS on this trip — `[{ id, name, icon }]` — plus whether the ROSTER
  // holds any pet at all, which is a different question and is what the
  // companion pill needs (see `_companionPill`).
  //
  // The Companion gate and the estimate answer the same question ("is the dog
  // coming?") from the same two inputs: the crew roster and `draft.crew` — the
  // Trip Designer's per-trip id CSV, which the Briefing crew cell, the Trip
  // Dialer companion card and the Trip Summary chip already honour. Reading
  // only the roster is what put a Companion block, and a "pack the dog's bowl"
  // recommendation, into the pack of a solo trip whose owner had left the dog
  // at home (user report) while the estimate had already excluded it.
  //
  // Read HERE rather than imported from the scenario service
  // (`resolveTripParticipants`, which owns the same rule for the numbers) on
  // purpose: this module has no imports, and every harness and gate that loads
  // it — GearPackCore.tests, the widget suites, audit-gear-parity,
  // audit-gear-vocab-drift — evaluates it as a STRIPPED source with only the
  // GearKit / GearTaxonomy bridges present. A hard import throws there, and
  // because this call sits inside a try/catch it would fail QUIETLY as "no
  // pet", silently dropping Companion gear from those sweeps instead of
  // failing loudly. Both readers are pinned to the same behaviour by tests on
  // both sides (GearPackWidget.tests: "pet on the roster but not in the trip
  // crew → Companion hidden"; HydrationScenario.tests: the same roster + draft).
  //
  // No `crew` statement → the whole roster, which is the app's historical
  // answer; `crew === 'solo'` → nobody (a trip MODE, not a member id).
  function _readPartnerRoster() {
    var raw = null;
    try { raw = window.localStorage && window.localStorage.getItem('crew_partners_list'); } catch (_) { raw = null; }
    var partners = null;
    try { partners = raw ? JSON.parse(raw) : null; } catch (_) { partners = null; }
    return Array.isArray(partners) ? partners : [];
  }

  function _tripPartyPets(draft) {
    var crew = '';
    try { crew = String((draft && draft.crew) || '').trim(); } catch (_) { crew = ''; }
    var soloMode = crew.toLowerCase() === 'solo';
    var ids = null;
    if (crew && !soloMode) {
      ids = crew.split(',').map(function (id) { return id.trim(); }).filter(Boolean);
    }
    var out = [];
    var partners = _readPartnerRoster();
    for (var i = 0; i < partners.length; i++) {
      var p = partners[i];
      if (!p || typeof p !== 'object') continue;
      if (p.isActive === false) continue;
      var id = String(p.memberId || p.name || '');
      if (!id) continue;
      if (soloMode) continue;
      if (ids && ids.indexOf(id) === -1) continue;
      out.push({ id: id, name: String(p.name || ''), icon: p.emoji || '🐕' });
    }
    return out;
  }

  function _hasCompanionPet(draft) {
    try {
      var rawDraft = null;
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          var storedDraft = window.localStorage.getItem('td_shell_designer_draft');
          if (storedDraft) {
            var parsed = JSON.parse(storedDraft);
            if (parsed && typeof parsed === 'object') rawDraft = parsed;
          }
        } catch (_) { rawDraft = null; }
      }
      // An EXPLICIT statement is a yes-answer and outranks any inference, in
      // either draft (`dogComing` / `hasDog` / `petCount` are legacy fields but
      // real ones — the trip designer has not always written `crew`).
      var stated = [draft, rawDraft];
      for (var si = 0; si < stated.length; si++) {
        var d = stated[si];
        if (!d) continue;
        if (d.dogComing === true || d.hasDog === true || d.companionPet === true || d.hasPet === true) return true;
        if (Number(d.petCount) > 0 || Number(d.pets) > 0) return true;
        if (d.crew === 'dog' || d.crew === 'pet' || d.crew === 'pets') return true;
      }
      if (typeof window !== 'undefined') {
        if (window.lastApiResult && (window.lastApiResult.dogComing === true || Number(window.lastApiResult.petCount) > 0)) {
          return true;
        }
        if (typeof document !== 'undefined') {
          var dogCb = document.getElementById('dog-coming');
          if (dogCb && dogCb.checked) return true;
        }
      }
      // Otherwise: the pets actually on this trip (see _tripPartyPets).
      return _tripPartyPets(draft || rawDraft).length > 0;
    } catch (_) {}
    return false;
  }

  // ── THE trip-shape decision ────────────────────────────────────────────
  // There is ONE answer to "what shape is this trip", and every surface that
  // needs it asks here. It used to be two independent booleans — _isOvernightTrip
  // and _isQuickTrip — each re-deriving its own answer from the same draft with
  // its own spelling list, which is how the pack contradicted ITSELF: a draft
  // carrying an overnight marker next to a short length (`nights: 1` with
  // `durationHours: 6`, or the designer's fractional overnight `durationDays`
  // read as a 4-hour quick) answered overnight=true AND quick=true at once.
  // The strip then printed "⚡ Quick Trip ≤ 6 h" from the second while the
  // checklist packed Shelter and Cook from the first (user report: "this is a
  // quick trip, no overnight - why is it showing me the shelter, and cook
  // items?").
  //
  // A trip cannot be both, so they are no longer two booleans: quick is derived
  // only when the trip is NOT overnight, and overnight wins because the shape
  // travels WITH the trip while a stored length (fractional days, or hours) is
  // the wrong vocabulary for it. That is the same reasoning
  // TripSummaryChips.formatDurationType already documents for the duration
  // chip - the identical "Quick Trip" mistake, already fixed there.

  // The trip's shape SPELLINGS, read from the one owner every surface shares
  // (TripSummaryChips.resolveDurationSource: "the one rule every surface and
  // the weather timeline share"). It recognises `durationSource`, the
  // app-wide `tripType` / `duration` / `isOvernight` / `stayOvernight` /
  // `overnight` aliases, and infers an overnight from a sub-day plan that ends
  // in the morning. The inline fallback below carries the same spellings for
  // a sandbox that has not loaded the component; it is the SAME rule, so the
  // two cannot disagree about a spelling.
  function _shapeSpelling(values) {
    try {
      var tsc = (typeof window !== 'undefined') ? window.TripSummaryChips : null;
      if (tsc && typeof tsc.resolveDurationSource === 'function') {
        return tsc.resolveDurationSource(values) || '';
      }
    } catch (_) {}
    try {
      if (!values || typeof values !== 'object') return '';
      if (values.durationSource === 'overnight' || values.tripType === 'overnight'
          || values.duration === 'overnight' || values.isOvernight === true
          || values.stayOvernight === true || values.overnight === true) {
        return 'overnight';
      }
      if (values.durationSource) return values.durationSource;
    } catch (_) {}
    return '';
  }

  // A LENGTH that unambiguously crosses a night. Separate from the spellings
  // on purpose: a multi-day trip carries no overnight marker at all, and
  // dropping this signal would silently strip Shelter and Sleep from every
  // 2-day plan.
  function _lengthIsOvernight(o) {
    try {
      if (!o) return false;
      if (Number(o.nights) > 0) return true;
      if (Number(o.durationDays) > 1) return true;
      if (Number(o.durationHours) >= 18) return true;
      if (typeof o.duration === 'number' && o.duration > 1) return true;
    } catch (_) {}
    return false;
  }

  // A "quick trip" is a few hours — short enough that overnight categories
  // (Sleep, Shelter) are out of scope. Read from the ONE decision, so it can
  // never be true for a trip the engine plans as a night out.
  function _isQuickTrip(draft) {
    return _tripShapeFacts(draft).quick;
  }

  function _lengthIsQuick(o) {
    try {
      if (!o) return false;
      if (o.duration === 'quick' || o.tripType === 'quick' || o.session === 'quick') return true;
      var hs = [Number(o.durationHours), Number(o.durationDays) * 24, Number(o.durationMinutes) / 60]
        .filter(function (h) { return !isNaN(h) && h > 0; });
      if (!hs.length) return false;
      return Math.min.apply(null, hs) <= 6;
    } catch (_) {}
    return false;
  }

  // The sources the shape is read from. A SUPPLIED TRIP IS THE ANSWER — the
  // stored designer draft is only consulted when no draft was handed over,
  // because then it is the only statement of a trip there is.
  //
  // The live API result used to ride beside the passed draft, and whichever
  // source said "overnight" first won. That is how a finished night out decided
  // the shape of the next day hike: `window.lastApiResult` is a rendered RESULT
  // (the pack's item list and the last trip's parameters), never a record of
  // what THIS trip is, so a stale one recommended the pet's sleeping pad on a
  // walk with no night in it. Results are gone from this decision entirely.
  function _shapeSources(draft) {
    var out = [];
    try { if (draft && typeof draft === 'object') out.push(draft); } catch (_) {}
    if (out.length) return out;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var rawDraft = window.localStorage.getItem('td_shell_designer_draft');
        if (rawDraft) {
          var p = JSON.parse(rawDraft);
          if (p && typeof p === 'object') out.push(p);
        }
      }
    } catch (_) {}
    return out;
  }

  // THE decision. Returns { shape, overnight, quick } - the shape the engine
  // plans against, plus the two booleans the copy reads, all from one pass so
  // they cannot describe different trips.
  //
  // PRECEDENCE: a trip's own LENGTH wins over a leftover marker (user request:
  // "Quick wins"). A draft that still carries an overnight marker next to a
  // short length (at most 6h) is a quick trip with a stale field, not a night
  // out, and the strip is the visible statement of the trip - the pack may not
  // contradict it. The two length rules themselves are disjoint (at least 18h
  // is never at most 6h), so this only ever decides the marker-vs-length case;
  // a real multi-day or multi-night plan is untouched.
  var _shapeFactsCacheKey = '';
  var _shapeFactsCacheVal = null;
  function _tripShapeFacts(draft) {
    var sources = _shapeSources(draft);
    // The shape answer is asked of every category × every row × every pass in
    // one render, and each ask used to re-derive it (including the dark-window
    // sun check). Cache the last answer on the fields that decide it — the
    // shape vocabulary, the length fields, the start clock and the sun window —
    // so a single render computes it once and a real draft/forecast edit still
    // recomputes.
    var _dkWx = _darkWeatherPayload();
    var _dkDay = (_dkWx && Array.isArray(_dkWx.days) && _dkWx.days.length) ? _dkWx.days[0] : null;
    var _dkCur = (_dkWx && _dkWx.current && typeof _dkWx.current === 'object') ? _dkWx.current : null;
    var _shapeKey = '';
    try {
      for (var _ski = 0; _ski < sources.length; _ski++) {
        var _sks = sources[_ski] || {};
        _shapeKey += [_sks.durationSource, _sks.tripType, _sks.duration, _sks.isOvernight,
          _sks.stayOvernight, _sks.overnight, _sks.nights, _sks.durationDays,
          _sks.durationHours, _sks.durationMinutes, _sks.startDate, _sks.session].join('~') + '|';
      }
      _shapeKey += [
        _dkWx && _dkWx.sunriseMin, _dkWx && _dkWx.sunrise, _dkWx && _dkWx.sunriseRaw,
        _dkWx && _dkWx.sunsetMin, _dkWx && _dkWx.sunset, _dkWx && _dkWx.sunsetRaw,
        _dkCur && _dkCur.sunrise, _dkCur && _dkCur.sunriseRaw,
        _dkCur && _dkCur.sunset, _dkCur && _dkCur.sunsetRaw,
        _dkDay && _dkDay.sunrise, _dkDay && _dkDay.sunriseRaw,
        _dkDay && _dkDay.sunset, _dkDay && _dkDay.sunsetRaw
      ].join('~');
    } catch (_) { _shapeKey = ''; }
    if (_shapeFactsCacheVal && _shapeKey && _shapeKey === _shapeFactsCacheKey) {
      return {
        shape: _shapeFactsCacheVal.shape,
        overnight: _shapeFactsCacheVal.overnight,
        quick: _shapeFactsCacheVal.quick,
        known: _shapeFactsCacheVal.known
      };
    }
    var quick = false;
    for (var j = 0; j < sources.length; j++) {
      if (_lengthIsQuick(sources[j])) { quick = true; break; }
    }
    var overnight = false;
    if (!quick) {
      for (var i = 0; i < sources.length; i++) {
        var s = sources[i];
        if (_shapeSpelling(s) === 'overnight' || _lengthIsOvernight(s)) { overnight = true; break; }
      }
    }
    // `shape` alone cannot answer "is this a DAY trip?" — it answers 'day' for
    // a 6-hour hike AND for no trip at all, because `overnight` and `quick` are
    // both simply false. The strip now states the negative shape out loud, so
    // it needs to tell those apart: `known` is true when a source carries ANY
    // usable length or shape marker. The test is deliberately NOT
    // "quick or overnight" — an ordinary 8-hour day trip is neither, and it is
    // precisely the case the strip now has to be able to speak about. Without
    // a length or a marker there is nothing to be not-overnight *relative to*,
    // so the strip must stay silent rather than invent the fact.
    var known = false;
    for (var kn = 0; kn < sources.length && !known; kn++) {
      var ks = sources[kn] || {};
      var ksp = _shapeSpelling(ks);
      if (ksp === 'overnight' || ksp === 'quick') { known = true; break; }
      var kNights = Number(ks.nights);
      var kDays = Number(ks.durationDays);
      var kHours = Number(ks.durationHours);
      var kMins = Number(ks.durationMinutes);
      var kNum = typeof ks.duration === 'number' ? Number(ks.duration) : NaN;
      if (!isNaN(kNights) && kNights > 0) known = true;
      else if (!isNaN(kDays) && kDays > 0) known = true;
      else if (!isNaN(kHours) && kHours > 0) known = true;
      else if (!isNaN(kMins) && kMins > 0) known = true;
      else if (!isNaN(kNum) && kNum > 0) known = true;
    }
    var shape = quick ? 'day' : (overnight ? 'overnight' : 'day');
    // A DAY TRIP THAT RUNS INTO THE DARK keeps its day plan and adds the one
    // item the clock asks for. The shape table trims the headlamp from every
    // day plan on the premise that a day trip is home before dark; a trip that
    // leaves at 04:30 or finishes after sunset is the exception that premise
    // cannot see (user request: "if the trip starts or finished (or overnight)
    // trip we need to include a headlamp as a recommendation"). Asked through
    // GearKit's ONE dark-window rule — the same one the day's advice card and
    // the optimizer's note read — from this trip's own draft and the shared
    // "now" forecast. A clock or sun time we cannot read stays the plain day
    // plan, because a missing reading is not a negative reading.
    if (shape === 'day') {
      var dark = _tripDarkWindow(sources[0] || null);
      if (dark && dark.dark === true) shape = 'day-dark';
    }
    var _shapeFacts = { shape: shape, overnight: overnight, quick: quick, known: known };
    if (_shapeKey) {
      _shapeFactsCacheKey = _shapeKey;
      _shapeFactsCacheVal = _shapeFacts;
    }
    return {
      shape: _shapeFacts.shape,
      overnight: _shapeFacts.overnight,
      quick: _shapeFacts.quick,
      known: _shapeFacts.known
    };
  }

  // The forecast payload the dark window is measured on: the shared "now"
  // weather seam the app publishes (the SAME object `readTripDarkWindow`
  // reads). The pack's own `_getWeather` context carries the temperatures and
  // not the day's sun times, so asking it would answer "unknown" for every
  // trip and no lamp would ever be recommended.
  function _darkWeatherPayload() {
    try {
      return (typeof window !== 'undefined' && window.__tdLastWeatherData)
        ? window.__tdLastWeatherData : null;
    } catch (_) { return null; }
  }

  // Does THIS pack's trip start or finish in the dark? ONE rule, in GearKit
  // (`tripDarkWindow`), fed the draft being planned rather than the stored one.
  // Anything unreadable — no clock, no duration, no sun times — answers null.
  function _tripDarkWindow(draft) {
    try {
      var gk = _gk();
      if (!gk || typeof gk.tripDarkWindow !== 'function') return null;
      return gk.tripDarkWindow(draft || null, _darkWeatherPayload());
    } catch (_) { return null; }
  }

  function _isOvernightTrip(draft) {
    return _tripShapeFacts(draft).overnight;
  }

  // The plugin's REAL id (fixtures/plugin-surfaces.json5). Asking for the two
  // legacy dashboard cards it replaced — 'nutrition' and 'hydration' — matched
  // no catalogue entry, and `globalIsPluginEnabled` answers FALSE for an id it
  // does not know: every caller of this gate read "off" on every boot, even
  // with the plugin switched on. That is how a switched-off plugin's rows kept
  // reaching the pack count, and why the guard work below had never fired
  // (user report 2026-11-13: "we are still counting those hydration and
  // nutrition rows even if that plugin is disabled").
  function _isCookHydrationPluginEnabled() {
    return _isPluginEnabled('hydrationNutrition');
  }

  function _isCategoryAllowed(cat, draft) {
    // Companion gating (user request): the gear pack shows the Companion
    // category ONLY when the Adventure Team plugin (adventureTeam — the
    // "adventure crew") is enabled AND a pet is actually ON THIS TRIP
    // (_hasCompanionPet: an explicit draft statement, the #dog-coming
    // checkbox / lastApiResult, or — the normal case — the trip's party as
    // the scenario service resolves it, which narrows the crew roster by the
    // draft's "Who" list). A dog on the roster who is not on the trip does
    // not qualify, which is what a solo hike needed: the pack was growing a
    // Companion block, and a "pack the dog's bowl" recommendation, for an
    // animal that was never coming. No pet in the party → hidden.
    if (cat === 'Companion') {
      if (!_isPluginEnabled('adventureTeam')) return false;
      if (!_hasCompanionPet(draft)) return false;
    }
    // Cook & Hydration IS the Hydration & Nutrition plugin's category — its
    // water, filter, bottle, stove and food rows are the plan's own gear, so
    // with the plugin switched off the category goes with it (user request
    // 2026-11-13: "make the hydration and nutrition plugin's related elements
    // completely hidden from the active trip if that plugin is disabled").
    if (cat === 'Cook & Hydration' && !_isCookHydrationPluginEnabled()) return false;
    // TRIP-SHAPE gating, read from the ENGINE's own verdict rather than a
    // hand-written list here. `GearKit.categoryInShape` is the single answer
    // to "does this category belong to this trip at all" — the same verdict
    // `strategyPlan` reports as `inShape` — and its day policy excludes Sleep
    // AND Shelter while its overnight policy excludes neither.
    //
    // This used to hard-code `Sleep` only, so SHELTER stayed unconditioned: a
    // quick trip correctly hid the Sleep section and then rendered a full ⛺
    // Shelter section anyway, straight under a strip that said "⚡ Quick Trip
    // ≤ 6 h" (user report: "this is a quick trip, no overnight - why is it
    // showing me the shelter?"). The strip is the visible statement of the
    // trip, and the sections under it may not contradict it. Going through the
    // owner also means a future shape-policy row takes effect here with no
    // second edit.
    var gk = _gk();
    if (gk && typeof gk.categoryInShape === 'function') {
      if (!gk.categoryInShape(cat, _tripShape(draft))) return false;
    } else if (cat === 'Sleep' && !_isOvernightTrip(draft)) {
      // Degraded no-engine path: the day policy's two whole-category
      // exclusions, restated. Best-effort only — the engine is the owner.
      return false;
    } else if (cat === 'Shelter' && !_isOvernightTrip(draft)) {
      return false;
    }
    return true;
  }

  // Normalized name for dedup — strips emoji/punctuation so a planned item
  // ('Puffy Jacket 🧥') and its closet twin ('Puffy Jacket') count as one.
  // The ONE normalizer (src/services/gearNameKey.mjs, audit D8 / PR-SEP-1). Three
  // private copies of this judgement existed and disagreed on any name with a
  // separator — the closet answered "sea to summit", this one "seatosummit" — so
  // two surfaces could return opposite answers to "do I already own this?".
  //
  // The rule is THIS function's, not the other way round: `td_gear_checklist` is
  // keyed by the name an item was packed under, so this output is load-bearing
  // for every user's stored packed state and cannot change. The seam exists so
  // the closet can join it rather than so this can be rewritten.
  //
  // Delegates when the module is loaded, and otherwise keeps the identical rule
  // inline — a pre-boot caller must get the same key, not a different one.
  function _normGearName(n) {
    try {
      var seam = (typeof window !== 'undefined') ? window.GearNameKey : null;
      if (seam && typeof seam.normGearName === 'function') return seam.normGearName(n);
    } catch (_) {}
    return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  /** The canonical key with ACCENTS FOLDED — the matching twin of `_normGearName`.
   *
   *  `_normGearName` strips every non-ASCII character, so it does not fold the
   *  accent away, it DELETES the letter: 'Pantalón' → 'pantaln' while 'Pantalon'
   *  → 'pantalon'. The same garment spelled with and without its accent was two
   *  keys, so `_packedKeyHas(packedKeys, 'Pantalon aislante ultraligero')`
   *  answered "not packed" for the row the checklist had ticked as
   *  'Pantalón aislante ultraligero' — a Spanish checklist (the reader's own
   *  language) reading its own tick as absent, and a duplicate guard that could
   *  not see the accented twin.
   *
   *  It is a SECOND function, not a change to the first: `_normGearName`'s output
   *  is frozen because normalized keys are PERSISTED (`td_gear_plan_rows`, ghost
   *  entries) and re-keying them would orphan every user's stored rows. The
   *  indexes below therefore keep the exact key and ADD the folded twin, and the
   *  readers ask exact FIRST, folded second — additive, so no stored key stops
   *  matching and no direct `map[_normGearName(…)]` reader changes meaning. */
  function _foldGearName(n) {
    var raw = String(n == null ? '' : n);
    try { raw = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (_) { /* no normalize */ }
    return _normGearName(raw);
  }

  // Canonical "is this item packed?" query. The checklist is keyed by whatever
  // name the item was packed under, which can differ from the same item's name
  // on another surface by case, punctuation or a trailing emoji
  // ('Puffy Jacket 🧥' packed vs 'Puffy Jacket' listed). A raw
  // `packed[name] === true` lookup then reports a packed item as UNPACKED on
  // the weight surfaces while the checklist row shows ticked.
  //
  // Build the normalized index once per render (_packedKeySet) and ask through
  // _packedKeyHas — never reopen the raw key space at a new call site.
  function _packedKeySet(packedMap) {
    var set = {};
    var map = packedMap || {};
    for (var k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      if (map[k] !== true) continue;
      var key = _normGearName(k);
      if (key) set[key] = true;
      var fk = _foldGearName(k);
      if (fk && fk !== key) set[fk] = true;
    }
    return set;
  }

  function _packedKeyHas(packedKeys, name) {
    var key = _normGearName(name);
    if (!key || !packedKeys) return false;
    if (packedKeys[key] === true) return true;
    var folded = _foldGearName(name);
    return !!folded && packedKeys[folded] === true;
  }

  // The USED/UNUSED decisions, re-keyed through the same normaliser the write
  // path uses — the normalised twin of _packedKeySet. `_toggleUsedState` stores
  // the decision under the CHECKLIST's spelling ('Puffy Jacket 🧥'); a reader
  // that asks `used[name]` with the row's display name ('Puffy Jacket') gets
  // `undefined`, and `undefined === false` is false, so a row the user marked
  // unused is counted as not-dead: the Dead Weight tile read 0 g while the row
  // beside it said unused. Build the index once per render and ask through
  // _usedKeyValue — never reopen the raw key space at a new call site.
  //
  // Only BOOLEAN values enter the index. `false` is the only value that means
  // "carried and not used"; anything else (a legacy string, a nested object) is
  // not a decision and must read as undecided rather than as dead weight.
  function _usedKeyMap(usedState) {
    var map = usedState || {};
    var out = {};
    for (var k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      var key = _normGearName(k);
      if (!key) continue;
      if (typeof map[k] !== 'boolean') continue;
      out[key] = map[k];
      var fk = _foldGearName(k);
      if (fk && fk !== key) out[fk] = map[k];
    }
    return out;
  }

  function _usedKeyValue(usedMap, name) {
    var key = _normGearName(name);
    if (!key || !usedMap) return undefined;
    if (Object.prototype.hasOwnProperty.call(usedMap, key)) return usedMap[key];
    var folded = _foldGearName(name);
    return (folded && Object.prototype.hasOwnProperty.call(usedMap, folded)) ? usedMap[folded] : undefined;
  }

  // The checklist KEY a RECOMMENDATION row packs under — ONE rule for the row's
  // own checkbox, the group header's Pack all button and its counter. A row the
  // user already OWNS packs the REAL closet item (the mount promotes it into the
  // owned list, so a ghost under the catalog name would pack a phantom); a row
  // the user does not own packs under its recommendation name as a placeholder.
  // Reading the recommendation's name for an owned match is how the counter and
  // the button disagreed with the row beside them.
  function _recChecklistName(row) {
    if (!row) return '';
    var m = row._closetMatch;
    return String((m && (m.name || m.item)) || row._name || row.name || row.item || '');
  }

  // Return the checklist's existing key for a name, or the display name when
  // the item is not present yet. Checklist writes must use this instead of
  // writing a second raw spelling (case/punctuation/emoji variants) beside
  // the canonical row.
  function _checklistKeyFor(map, name) {
    var wanted = _normGearName(name);
    if (!wanted) return name || '';
    var wantedFold = _foldGearName(name);
    var candidate = map || {};
    for (var k in candidate) {
      if (!Object.prototype.hasOwnProperty.call(candidate, k)) continue;
      // ACCENT-EXACT FIRST, then the folded twin: the stored key is returned so
      // the write keeps the user's own spelling.
      if (_normGearName(k) === wanted) return k;
    }
    for (var k2 in candidate) {
      if (!Object.prototype.hasOwnProperty.call(candidate, k2)) continue;
      if (wantedFold && _foldGearName(k2) === wantedFold) return k2;
    }
    return name || '';
  }

  // PRESENCE in the checklist, ticked or not — the normalized twin of
  // _packedKeySet. A checklist entry is an item the user ADDED to the pack, and
  // `false` only means it is not in the bag yet; the manual pack list is "the
  // user's own list", so a row they added and then UNTICKED stays on it (user
  // report: "gear checklist should be able to show added items but unpacked —
  // right now we are removing elements when I unpack them"). Same rule the
  // planner's sync bar already reads (gearPackPlanSyncState: `!== undefined`).
  function _checklistPresentSet(packedMap) {
    var set = {};
    var map = packedMap || {};
    for (var k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      var key = _normGearName(k);
      if (key) set[key] = true;
      var fk = _foldGearName(k);
      if (fk && fk !== key) set[fk] = true;
    }
    return set;
  }

  // The `false` entries of the live checklist, normalized — the OTHER half of
  // `_packedKeySet` (`true` = in the bag). A dedicated reader because "the user
  // unticked this row" and "this row was never mentioned" are different facts,
  // and only the first one may override a ghost's claim to be packed (a ghost
  // is a fallback for a row the checklist is silent about, not a licence to
  // contradict it).
  function _untickedKeySet(map) {
    var out = {};
    var m = map;
    if (m === undefined) {
      m = {};
      try {
        var raw = _gearGet('td_gear_checklist');
        if (raw !== null && raw !== undefined) m = JSON.parse(raw);
      } catch (_) { m = {}; }
    }
    // A legacy ARRAY-shaped checklist states nothing about any row, so it
    // unticks nothing.
    if (!m || typeof m !== 'object' || Array.isArray(m)) return out;
    for (var k in m) {
      if (Object.prototype.hasOwnProperty.call(m, k) && m[k] === false) {
        var key = _normGearName(k);
        if (key) out[key] = true;
        var fk = _foldGearName(k);
        if (fk && fk !== key) out[fk] = true;
      }
    }
    return out;
  }

  // The pack's item list = planned trip gear UNION the owned closet (when a
  // plan exists), deduped by normalized name. Before this, an existing plan
  // (lastApiResult.totalList) took over entirely — and MissionPlanner strips
  // overnight-only gear from day-trip plans — so a day trip showed only the
  // plan's clothing and your owned tent/pad/cook kit never appeared (user
  // report: "I still don't see more main categories"). With no plan the
  // closet is the list, as before.
  // A DERIVED ROW'S BASE — its name without the amount the plan bakes in
  // ("Water Carry 1.0L" -> "watercarry", "Electrolyte Tabs x2" ->
  // "electrolytetabs"). Only an amount-suffixed name answers one; a user's own
  // "Water Carry Bottle" is their gear and gets ''.
  function _planBaseKeyOf(raw) {
    var nm = String(raw || '');
    var stripped = nm.replace(/(?:\sx\d+|\s\d+(?:\.\d+)?(?:L|kg))$/, '');
    if (stripped === nm) return '';
    return _normGearName(stripped);
  }

  /**
   * ONE ENTRY PER AMOUNT-BEARING BASE in the trip's own gear list.
   *
   * A derived row's amount is baked into its NAME and the plan list is an
   * ARRAY, so every step appended its new spelling beside the old one:
   * "Water Carry 0.4L", "Water Carry 0.7L" and "Water Carry 1.0L" lived in
   * `totalList` together. The checklist map is keyed by name and was collapsed,
   * so the list drew ONE row while the exported pack — which reads this array —
   * printed all three (user report: the gear checklist PDF repeated Water Carry
   * for every amount ever stepped).
   *
   * The LAST spelling of a base wins (a plan states amounts in order, so the
   * newest statement is the current one) and the earlier ones are dropped.
   * Idempotent, so every read may run it.
   */
  function gearPackCollapsePlanSpellings(rows) {
    var list = Array.isArray(rows) ? rows : _planGearItems();
    if (!Array.isArray(list) || list.length < 2) return 0;
    var lastIdx = {};
    for (var i = 0; i < list.length; i++) {
      var base = _planBaseKeyOf(list[i] && (list[i].name || list[i].item || list[i]._name));
      if (base) lastIdx[base] = i;
    }
    // A BASE WHOSE AMOUNT IS ONE HAS NO SUFFIX: the plan writes "Electrolyte
    // Tabs" at a single tab and only states " x2" above one, so stepping DOWN
    // from two tabs leaves a bare name beside the suffixed one. A bare name that
    // equals a base the list already stated is that base's newest statement, not
    // a different row. Only bare names matching a KNOWN base take part, so an
    // ordinary row is never touched.
    for (var m = 0; m < list.length; m++) {
      var bareRow = list[m];
      if (!bareRow) continue;
      var bareName = String(bareRow.name || bareRow.item || bareRow._name || '');
      if (!bareName || _planBaseKeyOf(bareName)) continue;
      var bareKey = _normGearName(bareName);
      if (!bareKey || lastIdx[bareKey] === undefined) continue;
      lastIdx[bareKey] = m;
    }
    var removed = 0;
    for (var j = list.length - 1; j >= 0; j--) {
      var row = list[j];
      if (!row) continue;
      var b = _planBaseKeyOf(row.name || row.item || row._name);
      if (!b || lastIdx[b] === j) continue;
      list.splice(j, 1);
      removed++;
    }
    return removed;
  }

  /* A PLAN ROW STATES THE TRIP; THE CLOSET ROW IS THE ITEM.
   *
   * `_getGearItems()` unions the trip plan with the closet and keeps the PLAN
   * row when both hold the same name — the plan row is the one the trip is
   * shaped around, so its weight and its place in the list must win. But the
   * plan only states what the trip needs; it stores none of the things the
   * USER decided about the item, because those live in the closet: the photo,
   * the brand, the notes, and a backpack's own capacity and comfort load.
   *
   * So every surface that drew such a row showed the category glyph instead of
   * the photo the user had just saved (user report 2026-12-13: "I updated the
   * image but it is not saved or is not updated"), and the pack advisory could
   * not see the pack's stated 5 kg comfort load, so a 17 kg load was called
   * "Nearly full — 96% of capacity used" instead of "over comfort load".
   *
   * The two lists are merged HERE, at the one place that builds the union, so
   * the checklist row, the advisory, the detail popover and the export all read
   * the same item. The row's own answer always wins — only a field the plan
   * row does not state is filled from the closet — and the plan's array is
   * never mutated: a gap is copied onto a shallow clone of the row.
   */
  var GP_ROW_FILL_FROM_OWNED = ['brand', 'description', 'url', 'tags', 'emoji', 'icon',
    'isBackpack', 'capacityL', 'comfortWeightG', 'packZone',
    'category', 'subcategory', 'markedAsWeightType', 'weightType', 'unit'];
  function _mergeOwnedGearFields(row, owned) {
    if (!row || !owned) return row;
    var out = row;
    var copy = null;
    function fill(key, val) {
      if (val == null || val === '') return;
      if (out[key] != null && out[key] !== '') return;
      if (!copy) { copy = {}; for (var k in row) copy[k] = row[k]; out = copy; }
      out[key] = val;
    }
    // The photo is the closet's own field, and the visual resolvers read any of
    // the four spellings — so one spelling filled here is enough.
    var photo = owned.imgUrl || owned.imageUrl || owned.photo || owned.image || '';
    if (photo && !(row.imgUrl || row.imageUrl || row.photo || row.image)) fill('imgUrl', photo);
    for (var i = 0; i < GP_ROW_FILL_FROM_OWNED.length; i++) {
      fill(GP_ROW_FILL_FROM_OWNED[i], owned[GP_ROW_FILL_FROM_OWNED[i]]);
    }
    return out;
  }

  function _getGearItems() {
    if (typeof window === 'undefined') return [];
    var tripItems = [];
    try {
      if (window.lastApiResult && Array.isArray(window.lastApiResult.totalList)) {
        // THE LIST ITSELF is repaired before it is read (see
        // `gearPackCollapsePlanSpellings`). Every surface — the checklist, the
        // weight cards and the export PDF — reads this projection, so the stale
        // amounts an earlier step appended leave all of them at once.
        try { gearPackCollapsePlanSpellings(window.lastApiResult.totalList); } catch (_) {}
        if (window.lastApiResult.totalList.length > 0) {
          tripItems = window.lastApiResult.totalList.slice();
        }
      }
    } catch (_) {}

    var closet = _getOwnedClosetItems();
    // The owned record for each name, resolved once: a plan row states the
    // trip, and every field the trip does not state is the user's own (see
    // `_mergeOwnedGearFields`).
    var ownedByKey = {};
    for (var oi = 0; oi < closet.length; oi++) {
      var ownKey = _normGearName(closet[oi] && (closet[oi].name || closet[oi].item));
      if (ownKey && !ownedByKey[ownKey]) ownedByKey[ownKey] = closet[oi];
    }
    var out = [];
    var seen = {};
    for (var i = 0; i < tripItems.length; i++) {
      var item = tripItems[i] || {};
      var itemName = item.name || item.item || item._name || '';
      var itemKey = _normGearName(itemName);
      if (!itemKey || seen[itemKey]) continue;
      seen[itemKey] = true;
      out.push(ownedByKey[itemKey] ? _mergeOwnedGearFields(item, ownedByKey[itemKey]) : item);
    }
    for (var ci = 0; ci < closet.length; ci++) {
      var key = _normGearName(closet[ci].name || closet[ci].item);
      if (!key || seen[key]) continue;
      seen[key] = true;
      out.push(closet[ci]);
    }
    return out;
  }

  // Ghost-packed items: recommendations the user packed DIRECTLY without
  // creating them in the closet first ("allow me to pack not-in-closet items"
  // — done for speed so the user isn't stuck). Persisted as a name → {cat,wt}
  // map so the row survives reloads (the weight widget warns about these).
  // Same raw-keyed cache as `_getPackedState` above: the ghost map is read on
  // every paint and every plan pass, and its raw text is its version.
  var _ghostCacheRaw = null;
  var _ghostCacheVal = null;
  // Read-only view for per-paint readers (no clone per call). Mutating callers
  // still get a copy from `_getGhostPacked()`.
  function _getGhostPackedReadOnly() {
    try {
      var raw = _gearGet('td_gear_packed_missing');
      if (raw) {
        if (raw === _ghostCacheRaw && _ghostCacheVal) return _ghostCacheVal;
        var g = JSON.parse(raw);
        if (g && typeof g === 'object') {
          _ghostCacheRaw = raw;
          _ghostCacheVal = g;
          return g;
        }
      }
    } catch (_) {}
    return {};
  }
  function _getGhostPacked() {
    return Object.assign({}, _getGhostPackedReadOnly());
  }
  // The grams a packed PLACEHOLDER counts as.
  //
  // A ghost row records the weight the packer knew at pack time, and three of
  // the four writers had a `_typicalWeight(...)` fallback for when they did not
  // — but the quick-add path wrote a bare `Number(opts.weight) || 0`. A 0-weight
  // row is not a cosmetic problem for a DISTRIBUTION card: total weight lands
  // on 0, so every row's share rounds to 0% and the bar falls into its neutral
  // zero-weight placeholder (user report: Cook & Hydration 3 / Essentials 4 /
  // Other 1, every row 0g 0%, one flat segment). A pack of placeholders is still
  // a pack, and it has a real weight.
  //
  // A persisted ghost keeps its name and subcategory and nothing else, so the
  // layer is resolved from the NAME through the same classifier the owned rows
  // go through, and the gear ENGINE answers the estimate — so a placeholder and
  // the real item it stands in for cannot disagree. This is also what makes an
  // ALREADY-PERSISTED zero recover with no migration: the readers ask this
  // seam, they do not trust the stored number blindly.
  //
  // `sub` is the SUBCATEGORY, and it is not optional in practice: plenty of gear
  // is classified by its sub alone ('Clothing > Static' is an insulation layer;
  // a name like 'R1 Hoody' says nothing), so a caller that knows the
  // subcategory must pass it or the row silently drops to the `accessory`
  // default. Measured on the served app: dropping it put a 350 g insulated
  // layer at 60 g. The ghost payload's own `sub` is the fallback, so the two
  // existing call sites keep working unchanged.
  function _ghostWeight(entry, name, sub) {
    var own = Number(entry && entry.wt);
    if (own > 0) return own;
    var subcategory = sub || (entry && entry.sub) || '';
    return _typicalWeight({
      name: name,
      subcategory: subcategory,
      _layer: _layer({ name: name, subcategory: subcategory })
    });
  }

  // The grams ONE packed row counts as — an OWNED closet item, not only a
  // placeholder.
  //
  // `_ghostWeight` fixed the placeholder half of this and the Category
  // Distribution card was STILL all 0g: the rows the user actually packed are
  // owned closet items, and their read was a bare `Number(item.weight) || 0`.
  // A closet item carries a `weight` only once the user has entered one, so an
  // untouched pack is a pack of weightless rows — which on a card whose total
  // IS the denominator produces the same degenerate result the placeholder fix
  // was meant to end: every share 0%, the bar a flat neutral placeholder.
  //
  // A recorded weight always wins; only a weightless row falls back to the
  // estimate for its name. This is deliberately scoped to the DISTRIBUTION
  // card, which states RELATIVE shares — a share needs a weight to share. The
  // Weight Breakdown card is a measurement surface and keeps its strict read:
  // substituting an estimate there would have it claim a total weight the user
  // never entered.
  function gearRowWeight(item) {
    if (!item) return 0;
    var own = Number(item.weight);
    if (own > 0) return own;
    // THE ENGINE OWNS ESTIMATION (user request: "estimations should be done by
    // the gear engine — a recommendation should state the estimated weight").
    // GearKit carries a per-item weight for every catalog suggestion, so the
    // estimate asked of the engine IS the number a recommendation row shows.
    // This module's own layer table is GONE, so there is no second opinion
    // left to disagree with it — and a weightless row and a placeholder row
    // now go through the identical seam rather than two orderings of the same
    // question.
    return _ghostWeight(null, item.name || item.item || '', item.subcategory || item.subCategory || item.sub_category);
  }

  function _setGhostPacked(map, surface) {
    _gearSet('td_gear_packed_missing', JSON.stringify(map), surface);
  }

  // Drop the ghost map. It means "PACKED and not in the closet" — per-TRIP pack
  // state, not closet data — and nothing in the tree removed it, so a ghost
  // packed on trip 1 was still merged into trip 2's rows
  // (`_mergeGhostRows` re-renders every ghost entry as `packed: true`, and the
  // Gear Category card unions the ghost keys into its packed set). That is the
  // reported "Gear Pack showed items as already packed on a brand-new trip"
  // coming back through a second key after the checklist itself was reset.
  //
  // Exposed as a seam rather than a raw `removeItem` at each call site so the
  // "these are the trip-scoped pack keys" statement has ONE owner: the two
  // fresh-trip resets (the Active Trip's and the designer's) both call it, and
  // the storage-ownership gate keeps the key named in this one file.
  function _clearGhostPacked(surface) {
    _gearRemove('td_gear_packed_missing', surface);
  }

  // ── Rows a PLAN wrote on the checklist ────────────────────────────────────
  //
  // The ghost map above records "PACKED and not in the closet", so a plan row
  // the user has NOT ticked leaves no trace of who added it — measured, an
  // unpacked "Water Carry 2.8L" from the planner was indistinguishable from the
  // user's own checklist entry, and the gear checklist offered Remove for it.
  // Removing it there desynced the two lists (the planner kept asking for a row
  // the checklist no longer had, and AUTO re-added it on the next sync), which is
  // the defect the read-only rule exists for (user request: "elements from the
  // meal planner should be readonly in the gear checklist so we avoid any
  // issues?" — and, when offered, "add a small owner key").
  //
  // ONE key, normalized names, owned by this module like every other pack key:
  //   `gearPackChecklistMutation('add', { src: 'plan' })` records the row, a
  //   `remove` forgets it, and both trip resets drop the list with the rest of
  //   the trip's pack state.
  //
  // MIGRATION: a checklist written before this key existed has no authorship
  // record. The only plan rows such a checklist can PROVE are the packed
  // placeholders (`src: 'plan'` on the ghost entry), so the first read seeds the
  // list from them — an unpacked legacy row stays the user's, which is the
  // honest answer when nothing recorded otherwise. An explicitly stored empty
  // list is left alone: presence of the key, not its contents, decides.
  // Each entry is EITHER a name (the original shape) or `{ n, i, q }` — a name
  // plus the glyph the row was written with and, when the plan stated one, how
  // many servings the row stands for ("Trail mix & jerky" × 2 is ONE row). The
  // key's meaning is unchanged ("the rows a plan wrote"); the object form only
  // adds optional facts, and the reader accepts every shape so a checklist
  // written before them keeps working.
  function _planRowEntryName(entry) {
    if (entry && typeof entry === 'object') return _normGearName(entry.n != null ? entry.n : entry.name);
    return _normGearName(entry);
  }

  function _readPlanRowsRaw() {
    try {
      var raw = _gearGet('td_gear_plan_rows');
      if (raw == null) return null;
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.map(_planRowEntryName).filter(Boolean) : [];
    } catch (_) { return []; }
  }

  /** name → emoji, read from the same list (never a second key). */
  function _readPlanRowIcons() {
    var out = {};
    try {
      var raw = _gearGet('td_gear_plan_rows');
      if (raw == null) return out;
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return out;
      for (var i = 0; i < arr.length; i++) {
        var e = arr[i];
        if (!e || typeof e !== 'object' || !e.i) continue;
        var n = _planRowEntryName(e);
        if (n) out[n] = String(e.i);
      }
    } catch (_) { /* unreadable list → no icons */ }
    return out;
  }

  /** name → the READABLE spelling the plan wrote, read from the same list (never
   *  a second key).
   *
   *  The list is keyed by the normalized name on purpose (every writer and
   *  reader matches on it), so the display spelling has to travel beside it: a
   *  reader that falls back to this record — the gear checklist opened before
   *  the planner has published its plan section — printed the KEY, and four
   *  meals read "noodlesoupmisostyle" (user report 2026-12-13: "the meals got
   *  the wrong… name if I open the gear checklist before the hydratation
   *  planner"). `n` stays the key; `d` is what a surface prints. */
  function _readPlanRowDisps() {
    var out = {};
    try {
      var raw = _gearGet('td_gear_plan_rows');
      if (raw == null) return out;
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return out;
      for (var i = 0; i < arr.length; i++) {
        var e = arr[i];
        if (!e || typeof e !== 'object' || !e.d) continue;
        var n = _planRowEntryName(e);
        if (n) out[n] = String(e.d);
      }
    } catch (_) { /* unreadable list → no display names */ }
    return out;
  }

  /** name → servings the plan stated, read from the same list (never a key).
   *  A meal picked three times is ONE checklist row whose weight is three
   *  servings; the count is what tells the reader that, so it lives beside the
   *  name in the plan's own authorship record.
   */
  function _readPlanRowQtys() {
    var out = {};
    try {
      var raw = _gearGet('td_gear_plan_rows');
      if (raw == null) return out;
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return out;
      for (var i = 0; i < arr.length; i++) {
        var e = arr[i];
        if (!e || typeof e !== 'object') continue;
        var q = Math.round(Number(e.q) || 0);
        if (!(q > 1)) continue;
        var n = _planRowEntryName(e);
        if (n) out[n] = q;
      }
    } catch (_) { /* unreadable list → no counts */ }
    return out;
  }

  /** name → the part a plan row PICKS UP on the way (`{ g, u }`), read from the
   *  same list (never a second key). A capped Water Carry row states the litres
   *  the bag holds and the amount gathered at the next stop; the checklist is
   *  where the bag is packed, so that second figure has to travel with it
   *  (user request 2026-12-09: "show the gathered part on the checklist row").
   */
  function _readPlanRowGathers() {
    var out = {};
    try {
      var raw = _gearGet('td_gear_plan_rows');
      if (raw == null) return out;
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return out;
      for (var i = 0; i < arr.length; i++) {
        var e = arr[i];
        if (!e || typeof e !== 'object' || !e.g) continue;
        var n = _planRowEntryName(e);
        if (n) out[n] = { g: String(e.g), u: String(e.u || 'L') };
      }
    } catch (_) { /* unreadable list → no gathers */ }
    return out;
  }

  function _setPlanRows(names, surface) {
    try {
      var list = [];
      var icons = _readPlanRowIcons();
      var disps = _readPlanRowDisps();
      var qtys = _readPlanRowQtys();
      var gathers = _readPlanRowGathers();
      for (var i = 0; i < (names || []).length; i++) {
        var raw = String(names[i] == null ? '' : names[i]).trim();
        var n = _normGearName(raw);
        if (!n || list.indexOf(n) !== -1) continue;
        list.push(n);
        // A readable name passed in IS the row's name: keep the spelling beside
        // the key, or the next reader prints the key.
        if (raw && raw !== n) disps[n] = raw;
      }
      // Icons and counts travel with the names they belong to, and a name that
      // left the list takes both with it — the map is never a second, wider
      // list.
      var payload = list.map(function (n) {
        var e = (icons[n] || disps[n]) ? { n: n } : n;
        if (typeof e === 'object') {
          if (icons[n]) e.i = icons[n];
          // The readable spelling survives every rewrite of this list, so a
          // surface that has only this record still states a NAME.
          if (disps[n]) e.d = disps[n];
        }
        if (qtys[n] > 1) {
          if (typeof e === 'string') e = { n: n };
          e.q = qtys[n];
        }
        if (gathers[n] && gathers[n].g) {
          if (typeof e === 'string') e = { n: n };
          e.g = gathers[n].g;
          e.u = gathers[n].u;
        }
        return e;
      });
      _gearSet('td_gear_plan_rows', JSON.stringify(payload), surface);
    } catch (_) {}
  }

  function _getPlanRows() {
    var stored = _readPlanRowsRaw();
    if (stored) return stored;
    // Absent key → seed from the ghosts a plan packed, then persist the seed so
    // the migration runs once.
    var seeded = [];
    try {
      var ghosts = _getGhostPacked() || {};
      for (var key in ghosts) {
        if (!Object.prototype.hasOwnProperty.call(ghosts, key)) continue;
        var gd = ghosts[key] || {};
        if (gd.src !== 'plan') continue;
        // THE GHOST'S OWN SPELLING, not its key: `_setPlanRows` normalizes the
        // name for the key and keeps the readable form beside it, so a seeded
        // record still prints "Noodle soup, miso style" rather than
        // "noodlesoupmisostyle" — the report that opening the gear checklist
        // before the planner left the band showing keys (2026-12-13).
        var n = _normGearName(key);
        if (n) seeded.push(String(key));
      }
    } catch (_) { seeded = []; }
    _setPlanRows(seeded);
    // The list reads back normalized; a caller matches on those keys.
    return _readPlanRowsRaw() || seeded.map(_normGearName).filter(Boolean);
  }

  /**
   * REMEMBER ROWS THE PLAN WROTE THAT NO OTHER WRITER RECORDED.
   *
   * The planner's MEALS are written straight into the checklist (and as
   * `src:'plan'` ghosts), but nothing put them in `td_gear_plan_rows` — the
   * record every reader asks "did the plan write this" — so four meals counted
   * as four gear rows beside a band stating "1 row from the plan", and the
   * Active Trip's own row list showed them one by one inside the group they
   * belong to (user report 2026-12-11: "it is not grouping the hydration and
   * nutrition elements, and it is counting the [meals] as individual").
   *
   * The caller is the surface that DRAWS the plan (it already holds the meal
   * names for this mount); this is the ONE writer for its authorship record,
   * additive only — a name already recorded is left alone, and nothing is ever
   * removed here.
   */
  function gearPackRememberPlanRows(names) {
    var added = 0;
    try {
      var list = _getPlanRows().slice();
      var seen = {};
      for (var i = 0; i < list.length; i++) seen[list[i]] = true;
      for (var j = 0; j < (names || []).length; j++) {
        var n = _normGearName(names[j]);
        if (!n || seen[n]) continue;
        seen[n] = true;
        list.push(n);
        added++;
      }
      if (added > 0) _setPlanRows(list);
    } catch (_) { return 0; }
    return added;
  }

  /** Every row a plan wrote, by normalized name (a copy; callers must not
   *  mutate it). The list a surface needs when the QUESTION is "does the plan
   *  already account for this on the checklist" — e.g. the pack's aggregate
   *  Food Rations row stands down once the plan's own MEAL rows carry the food. */
  function gearPackPlanRowNames() {
    return _getPlanRows().slice();
  }

  /** THE PLAN MIRROR — the rows the plan states for this trip, in the plan's own
   *  spelling and amounts.
   *
   *  It lives in `td_gear_plan_rows`, the key that already records authorship,
   *  as optional extra fields on the same entries (`d` display name, `w` grams,
   *  `c` category, `s` sub), so every existing reader keeps working and a
   *  checklist written before the mirror existed needs no migration.
   *
   *  The ONE-ROW model (user request 2026-12-11) draws the plan from this list:
   *  the checklist holds one "Hydration & Nutrition" row the user packs and the
   *  plan's own rows as a read-only mirror. Writing the mirror is additive while
   *  the per-item rows are retired, so a checkout mid-migration keeps both.
   */
  /**
   * Write the plan mirror — the ONE list the checklist band draws.
   *
   * `scope` says WHICH part of the plan this call states, and it is what keeps
   * the two writers from erasing each other: the planner card hands over its
   * meals (`'meals'`) and its water/tabs rows (`'hydration'`) from two different
   * seams, and each used to REPLACE the whole list. A step on the water row thus
   * deleted every meal from the band (user report 2026-12-12: "even the meals
   * rows are missing after packing"). A scoped write keeps the rows it does not
   * state; `'plan'` (the default) states the whole list.
   */
  function gearPackSetPlanMirror(rows, scope) {
    try {
      var entries = [];
      var seen = {};
      var list = Array.isArray(rows) ? rows : [];
      for (var i = 0; i < list.length; i++) {
        var r = list[i] || {};
        var display = String(r.name != null ? r.name : (r._name || r.item || '')).trim();
        var n = _normGearName(display);
        if (!n || seen[n]) continue;
        seen[n] = true;
        var e = { n: n, d: display };
        var grams = Math.round(Number(r.grams != null ? r.grams : r.weight) || 0);
        if (grams > 0) e.w = grams;
        if (r.category) e.c = String(r.category);
        if (r.sub) e.s = String(r.sub);
        if (r.icon) e.i = String(r.icon);
        var qty = Math.round(Number(r.qty != null ? r.qty : r.servings) || 0);
        if (qty > 1) e.q = qty;
        if (r.gather) { e.g = String(r.gather); e.u = String(r.gatherUnit || 'L'); }
        entries.push(e);
      }
      // KEEP WHAT THIS CALL DOES NOT STATE (see `scope` above): a hydration
      // write leaves the meals alone, and a meals write leaves the water alone.
      if (scope === 'meals' || scope === 'hydration') {
        var previous = [];
        try { previous = gearPackPlanMirrorRows() || []; } catch (_) { previous = []; }
        for (var p = 0; p < previous.length; p++) {
          var pr = previous[p] || {};
          var pn = _normGearName(pr.name);
          if (!pn || seen[pn]) continue;
          var pIsHyd = false;
          try { pIsHyd = !!gearPackHydrationKeyForName(pr.name); } catch (_) { pIsHyd = false; }
          if (scope === 'meals' ? pIsHyd : !pIsHyd) {
            seen[pn] = true;
            var keep = { n: pn, d: String(pr.name) };
            if (Number(pr.grams) > 0) keep.w = Math.round(Number(pr.grams));
            if (pr.category) keep.c = String(pr.category);
            if (pr.sub) keep.s = String(pr.sub);
            if (pr.icon) keep.i = String(pr.icon);
            if (Number(pr.qty) > 1) keep.q = Math.round(Number(pr.qty));
            if (pr.gather) { keep.g = String(pr.gather); keep.u = String(pr.gatherUnit || 'L'); }
            entries.push(keep);
          }
        }
      }
      // A CALL THAT STATES NOTHING LEAVES THE STORE ALONE (user report
      // 2026-12-12): a mount with no plan yet wrote `[]` over the fallback list,
      // so the next paint had no rows to mirror even though the trip had a plan
      // before it. Silence is not a deletion.
      if (!entries.length && !(Array.isArray(rows) && rows.length)) return 0;
      _gearSet('td_gear_plan_rows', JSON.stringify(entries));
      return entries.length;
    } catch (_) { return 0; }
  }

  /** The rows `gearPackSetPlanMirror` recorded, as the plan states them. Reads
   *  every stored shape (a bare name, an `{n,i,q}` entry from an earlier build, a
   *  full mirror entry) so a checklist written before the mirror renders. */
  function gearPackPlanMirrorRows() {
    // ONE WAY: THE TRIP'S PLAN IS READ, NOT A COPY (user instruction 2026-12-12:
    // "the gear checklist only reads from the hydration and nutrition on this
    // trip's list ... it is never stored in the gear checklist. it is 1 way ok?
    // make sure we always read so we stay in synched if the hydration and
    // nutrition changes (i.e. we add more water, or we resupply)").
    //
    // The trip's own plan section is the ONLY source for a real trip. The local
    // mirror store is kept only as a simulator-surface fallback (dashboard
    // sandbox). Never fall back to stored mirror rows on a trip surface:
    // stale/simulator-derived copies must not appear when resuming a trip before
    // H&N publishes the trip gate plan.
    var fromTrip = _planGateMirrorRows();
    if (fromTrip.length) return fromTrip;
    var simSurface = false;
    try { simSurface = !!gearPackIsSimulatorSurface(); } catch (_) { simSurface = false; }
    if (!simSurface) return [];
    var out = [];
    try {
      var raw = _gearGet('td_gear_plan_rows');
      if (raw == null) return out;
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return out;
      for (var i = 0; i < arr.length; i++) {
        var e = arr[i];
        if (e == null) continue;
        if (typeof e === 'string') {
          if (e) out.push({ name: e, grams: 0, category: '', sub: '', icon: '', qty: 0, gather: '', gatherUnit: 'L' });
          continue;
        }
        if (typeof e !== 'object') continue;
        var name = String(e.d || e.n || e.name || '').trim();
        if (!name) continue;
        out.push({
          name: name,
          grams: Math.round(Number(e.w) || 0),
          category: String(e.c || ''),
          sub: String(e.s || ''),
          icon: String(e.i || ''),
          qty: Math.round(Number(e.q) || 0),
          gather: String(e.g || ''),
          gatherUnit: String(e.u || 'L')
        });
      }
    } catch (_) { /* unreadable list → no mirror */ }
    return out;
  }

  /** The trip's own plan section, as the mirror's rows (`[]` with no trip, on
   *  the simulator, or for a trip saved before the gate existed). */
  function _planGateMirrorRows() {
    try {
      if (typeof window === 'undefined') return [];
      try { if (gearPackIsSimulatorSurface()) return []; } catch (_) { /* unknown surface */ }
      var G = window.TripGate || null;
      if (!G || typeof G.readGateSection !== 'function') return [];
      var draft = null;
      try { if (window.draftTripData && typeof window.draftTripData === 'object') draft = window.draftTripData; } catch (_) { draft = null; }
      if (!draft) {
        try {
          var key = (typeof window.tdDraftKey === 'function') ? window.tdDraftKey() : 'td_shell_designer_draft';
          var stored = window.localStorage ? window.localStorage.getItem(key) : null;
          draft = stored ? JSON.parse(stored) : null;
        } catch (_) { draft = null; }
      }
      var plan = draft ? G.readGateSection(draft, 'plan') : null;
      if (!plan || typeof plan !== 'object') return [];
      var rows = [];
      var meals = Array.isArray(plan.meals) ? plan.meals : [];
      for (var m = 0; m < meals.length; m++) {
        var meal = meals[m] || {};
        if (!meal.name) continue;
        rows.push({
          name: String(meal.name),
          grams: Math.round(Number(meal.grams) || 0),
          category: 'Cook & Hydration',
          sub: 'Food',
          icon: String(meal.icon || ''),
          qty: Math.max(0, Math.round(Number(meal.servings) || 0)),
          gather: '',
          gatherUnit: 'L'
        });
      }
      var hyd = Array.isArray(plan.hydration) ? plan.hydration : [];
      for (var h = 0; h < hyd.length; h++) {
        var row = hyd[h] || {};
        if (!row.name) continue;
        rows.push({
          name: String(row.name),
          grams: Math.round(Number(row.grams) || 0),
          category: '',
          sub: '',
          icon: '',
          qty: 0,
          gather: '',
          gatherUnit: 'L'
        });
      }
      return rows;
    } catch (_) { return []; }
  }

  /** The PLAN'S retired animals'-water row ("Pet Water 0.1L"), by normalized
   *  name: base plus an amount. A closet item of the reader's that merely starts
   *  with those words ("Pet Water Bottle") carries no digits and stays. */
  function _retiredPetWaterName(name) {
    var n = _normGearName(name || '');
    if (!n) return false;
    return /^petwater\d/.test(n) || /^aguaparalamascota\d/.test(n);
  }

  /** Is this checklist row one a PLAN wrote? (name is normalized here) */
  function gearPackIsPlanRow(name) {
    var n = _normGearName(name);
    if (!n) return false;
    return _getPlanRows().indexOf(n) !== -1;
  }

  // THE HYDRATION PLAN'S ROW FAMILIES, by normalized BASE.
  //
  // `gearPackIsPlanRow` is the precise answer — "the plan recorded writing
  // this" — but it depends on `td_gear_plan_rows`, and a row written by an
  // earlier build (or by a surface that wrote `td_gear_checklist` directly) is
  // NOT in that list. Those rows are exactly the ones that could not recognise
  // themselves when Hydration & Nutrition was switched off: the pack stopped
  // drawing them, and the stage caption still counted them (user report
  // 2026-11-13: "16 of 18 packed" over a 16-row pack, the two extra being the
  // planner's rows). The amount CLOSES the name ("Water Carry 0.7L",
  // "Electrolyte Tabs x2"), so a base-prefix match is the honest test — and
  // `_normGearName` already removed the spaces and punctuation those names
  // differ by.
  // `food rations` is the fourth family: the row's name carries its amount too,
  // so a re-plan leaves "Food Rations 0.10kg" behind with no row to draw — the
  // last stray in a pack whose every on-screen row was ticked (user report
  // 2026-11-22: "30/34 packed" beside a fully ticked 30-row list).
  // The meals' water is its own family (`Cook & soak water 0.4L`): the plan
  // states it beside the drinking carry, and a row nothing recognised was the
  // one plan row the pack could not count, dedupe or file (user report
  // 2026-12-07: "add an extra line with the water that is for food").
  // THE ORDER IS THE PLANNER CARD'S ORDER (user request 2026-12-08: "order this
  // rows in the same order as we have it in the hydration and nutrition on
  // this trip card"). This table is what ranks a plan row inside the pack's
  // plan band (`gearPackPlanSectionOrder`), so it has to read exactly as
  // `deriveHydrationRows` pushes its rows: the people's water, the meals'
  // water, the tabs, then the animals' water and food. It used to put the
  // animals' rows before Cook & Hydration's, and the band listed Pet Water /
  // Pet Food above Water Carry for a card that states the opposite.
  var HYDRATION_PLAN_BASES = ['water carry', 'cook soak water', 'pet water', 'electrolyte tabs', 'pet food', 'food rations'];
  // The same families in the language a row was STORED in. A checklist row is a
  // NAME in `td_gear_checklist`, so the plan's row written while the app was in
  // Spanish reads 'Agua para llevar 0.3L'. Comparing only the English constants
  // answered "not a plan row" for it, which made a PACKED plan leftover look
  // like the user's own gear — the reconcile may never collapse the user's rows,
  // so every amount change left the old spelling beside the new one (user report
  // 2026-11-28: 'Agua para llevar 0.2L' and '0.3L' listed as two rows, count
  // 26/27). Identity here is LANGUAGE-NEUTRAL on purpose: the labels join the
  // constants, they do not replace them.
  // Index-aligned with HYDRATION_PLAN_BASES: same families, same order, and
  // the Spanish spelling each was STORED under.
  var HYDRATION_PLAN_BASE_LABELS = [
    ['widget.gearPack.waterCarry', 'Water Carry'],
    ['widget.gearPack.cookWater', 'Cook & soak water'],
    ['widget.gearPack.petWater', 'Pet Water'],
    ['widget.gearPack.electrolyteTabs', 'Electrolyte Tabs'],
    ['widget.gearPack.petFood', 'Pet Food'],
    ['widget.gearPack.foodRations', 'Food Rations']
  ];
  function _hydPlanBaseAt(i) {
    var def = HYDRATION_PLAN_BASE_LABELS[i] || [];
    var loc = def[0] ? String(_t(def[0], def[1]) || '') : '';
    return [String(HYDRATION_PLAN_BASES[i] || ''), loc];
  }
  function _hydPlanBaseIndex(name) {
    var n = _normGearName(name);
    if (!n) return -1;
    for (var i = 0; i < HYDRATION_PLAN_BASES.length; i++) {
      var pair = _hydPlanBaseAt(i);
      for (var j = 0; j < pair.length; j++) {
        var base = _normGearName(pair[j]);
        if (base && n.indexOf(base) === 0) return i;
      }
    }
    return -1;
  }
  function gearPackIsHydrationPlanName(name) {
    return _hydPlanBaseIndex(name) !== -1;
  }

  /**
   * The hydration key a row NAME belongs to — "water" | "electrolytes" |
   * "petWater" | "petFood" | "food" — or '' when the name is no plan family.
   *
   * A derived row carries `_hydKey`; a row READ BACK from `td_gear_checklist`
   * does not — its amount lives in its NAME ("Electrolyte Tabs x16"). The
   * render needs the identity for two things it used to guess from the marker
   * alone: the family glyph (💧/🧂/🐕/🦴/🍎 instead of the category 🍳) and which
   * block of the plan band the row is filed under (meals vs hydration & 
   * essentials). Both answer from the SAME table the band's own order uses, so
   * a name cannot be recognised as one family and drawn as another.
   */
  function gearPackHydrationKeyForName(name) {
    var idx = _hydPlanBaseIndex(name);
    if (idx === -1) return '';
    // Index-aligned with HYDRATION_PLAN_BASES — reordered with it, so a family's
    // key never drifts from the family it was matched to.
    return ['water', 'cookWater', 'petWater', 'electrolytes', 'petFood', 'food'][idx] || '';
  }

  // ── THE WATER'S SHARES ARE LINES, NOT ITEMS ─────────────────────────────
  //
  // One bag holds the person's water, the meals' water and the animals'
  // bottles. The checklist states the last two as lines UNDER the Water Carry
  // row, and every other surface folds them the same way (the Packed Items
  // Summary, the Load Map, the Dead Weight review). They are still ITEMS in
  // the pack's model, though, so the progress pair counted them: a trip read
  // "43 of 44" over a list whose 44th line could never be ticked by itself, and
  // the Active Trip's pack debug named "Pet Water 0.4L" as a row that was not
  // packed while its litres were already inside the Water Carry above it (user
  // report 2026-12-11: "pet water 0.4l here it is a ghost row. it shouldn't be
  // as it is included in the water carry. don't try to create an independent
  // row").
  //
  // The RULE IS THE ONE THE RENDER USES: fold only when the row that carries
  // them is in this list AND states at least what its shares do. An anchor
  // smaller than its shares is a plan that disagrees with itself, and dropping
  // the shares there would delete litres from the bag instead of stating them.
  function gearPackStripWaterShareRows(rows, opts) {
    opts = opts || {};
    var list = Array.isArray(rows) ? rows : [];
    var weightOf = function (row) {
      var v = row && (row.weight != null ? row.weight : (row.wt != null ? row.wt : row.grams));
      return Number(v) || 0;
    };
    var keyOf = function (row) {
      var nm = row && (row._name || row.name || row.item);
      if (!nm) return '';
      try { return gearPackHydrationKeyForName(nm) || ''; } catch (_) { return ''; }
    };
    var packedKeys = {};
    try { packedKeys = _packedKeySet(opts.checklist || _getPackedState() || {}); } catch (_) { packedKeys = {}; }
    var anchorName = '';
    var anchorG = 0;
    var shareG = 0;
    for (var i = 0; i < list.length; i++) {
      var k = keyOf(list[i]);
      if (k === 'water') {
        var g = weightOf(list[i]);
        if (g > anchorG) { anchorG = g; anchorName = String(list[i]._name || list[i].name || list[i].item || ''); }
      } else if (k === 'cookWater' || k === 'petWater') shareG += weightOf(list[i]);
    }
    // THE CARRY MUST BE IN THE BAG: the render states the shares under a PACKED
    // Water Carry, and an unpacked one still lists them as their own rows (there
    // is no row on screen to state them under). The subject follows the picture.
    if (!anchorG || anchorG < shareG || !anchorName) return list.slice();
    if (!_packedKeyHas(packedKeys, anchorName)) return list.slice();
    var kept = [];
    for (var j = 0; j < list.length; j++) {
      var jk = keyOf(list[j]);
      if (jk === 'cookWater' || jk === 'petWater') continue;
      kept.push(list[j]);
    }
    return kept;
  }

  // ── THE PLAN'S SECTION: one key, one name, one glyph, one predicate ───────
  //
  // Three surfaces give the Hydration & Nutrition plan its own section, last in
  // their list: the checklist (`GearPackRender` `_planSectionHtml`), the Dead
  // Weight review (`GearPackEditModal`) and the Packed Items Summary (this
  // module's `_packSummarySectionsHtml` caller). Each arrived there on its own —
  // its own "is this row the plan's?" test and its own section name — so one
  // pack could be filed three ways and a fix landed on one surface at a time
  // (user request 2026-11-23: "one shared grouping"). Storage is this module's,
  // so the answer is too: a surface asks these constants and this predicate
  // instead of growing a fourth opinion.
  var GEAR_PACK_PLAN_SECTION = '__hydnp';
  var GEAR_PACK_PLAN_SECTION_LABEL_KEY = 'widget.gearpack.planSectionTitle';
  var GEAR_PACK_PLAN_SECTION_LABEL = 'Hydration & Nutrition Planner';
  // The planner card's own fork-and-glass glyph at 1em, so a section head and a
  // row badge can both take it straight.
  var GEAR_PACK_PLAN_ICON_SVG = '<svg class="ul-ico-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M8 3v6a2 2 0 0 0 4 0V3"></path><path d="M10 9v12"></path><path d="M17 3v18"></path><path d="M17 3c1.6 2 1.6 5 0 7"></path></svg>';

  /**
   * Does this row belong to the Hydration & Nutrition plan's section?
   *
   * Takes the row OBJECT (a pack row, a ghost, a summary row's item) or its name.
   * Three answers, OR'd, because each catches rows the others miss:
   *   - the row's own marks — a derived hydration row, a row the plan stamped
   *     (`_planSource`), and the `auto` badge, which only plan rows carry;
   *   - `_planOwnedRow` — the plan recorded writing it, or its packed placeholder
   *     says so (`ghost.src === 'plan'`);
   *   - the hydration name families, which recognise a row an OLDER build wrote
   *     and never registered ("Water Carry 0.7L", "Electrolyte Tabs x2", …).
   * A row nobody claims is the user's, and it stays in its gear category.
   */
  /**
   * The order the CHECKLIST's plan section paints these rows in.
   *
   * The plan's own two blocks: the MEALS first (whatever the plan wrote that is
   * not one of the hydration families), then the hydration rows in the ENGINE's
   * row order — Water Carry, Electrolyte Tabs, Pet Water, Pet Food, Food Rations.
   * A surface that mirrors the plan asks this instead of re-deriving an order
   * from the taxonomy: sorted by subcategory, the pets' water landed above the
   * people's and the meal last, so the dead-weight list read in a different
   * sequence from the checklist it reviews (user request 2026-11-23: "respect the
   * order shown in the gear checklist"). 0 is a meal; 1..N are the families.
   */
  /**
   * IS THE PLAN'S SECTION IN THE BAG? One section, one answer.
   *
   * The checklist stores the plan's lines as a MIRROR of the Hydration &
   * Nutrition card (read-only rows), and the section is the only thing anyone
   * packs (user instruction 2026-12-11: "the hydratation and nutrition section
   * is the whole ROW the whole thing is counted as 1 … we show the subrows for
   * informative purposes only"). Per-row ticks are therefore not the answer to
   * "is this in the bag" — they are one press' residue, and a press that missed
   * one row (a name whose amount spelling moved) drew a half-struck section
   * beside a counter that had counted the same rows separately.
   *
   * The section's own key is `GEAR_PACK_PLAN_SECTION` in the checklist (`true` =
   * packed). A checklist written before this rule has no section key and ticked
   * the rows one by one; any packed plan row then reads as section-packed, so a
   * trip that was already packed stays packed, and the next press writes the one
   * key. Nothing here reads the row's own tick as "unpacked" — only the
   * section's key can say that.
   */
  function gearPackPlanSectionPacked(opts) {
    var map = (opts && opts.checklist) || _getPackedState() || {};
    var key = '';
    try { key = _checklistKeyFor(map, GEAR_PACK_PLAN_SECTION) || GEAR_PACK_PLAN_SECTION; } catch (_) { key = GEAR_PACK_PLAN_SECTION; }
    if (key && Object.prototype.hasOwnProperty.call(map, key)) return map[key] === true;
    // …WHICHEVER SPELLING THE WRITE CHOSE. A mutation keys a row through
    // `_checklistKeyFor`, which stores the NORMALIZED name, so the section's key
    // can arrive as `hydnp` even though the sentinel is `__hydnp`. Asked by
    // normalization, the answer is the same and the key never becomes a row.
    var want = _normGearName(GEAR_PACK_PLAN_SECTION);
    for (var sk in map) {
      if (!Object.prototype.hasOwnProperty.call(map, sk)) continue;
      if (_normGearName(sk) !== want) continue;
      return map[sk] === true;
    }
    // Legacy: no section key — the rows' own ticks are all there is.
    for (var k in map) {
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      if (map[k] !== true) continue;
      if (_isPlanSectionKey(k)) return true;
    }
    return false;
  }

  /**
   * Pack or unpack the plan's SECTION — the one write its checkbox makes.
   *
   * The section is not a gear row: `gearPackChecklistMutation('set', …)` names
   * rows it can resolve, so a sentinel passed there is silently dropped (measured:
   * the press wrote nothing and the band stayed unpacked). This writes the key
   * through the checklist's OWN writer, so the confirmation is invalidated and
   * the batch's single announcement still stands.
   */
  function gearPackSetPlanSectionPacked(packedValue, opts) {
    try {
      var map = _getPackedState() || {};
      var want = _normGearName(GEAR_PACK_PLAN_SECTION);
      var key = '';
      for (var k in map) {
        if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
        if (_normGearName(k) === want) { key = k; break; }
      }
      if (!key) key = GEAR_PACK_PLAN_SECTION;
      map[key] = packedValue === true;
      _writeChecklist(map, (opts && opts.surface) || undefined);
      return true;
    } catch (_) { return false; }
  }

  /** A checklist key that names one of the plan's mirrored lines (or the section). */
  function _isPlanSectionKey(name) {
    var raw = String(name == null ? '' : name);
    if (!raw) return false;
    // The section's OWN key is not a line (see `gearPackPlanSectionPacked`).
    if (raw === GEAR_PACK_PLAN_SECTION || _normGearName(raw) === _normGearName(GEAR_PACK_PLAN_SECTION)) return false;
    if (/^(hyd|meal):/.test(raw)) return true;
    try { if (gearPackIsPlanRow(raw) === true || gearPackIsHydrationPlanName(raw) === true) return true; }
    catch (_) { /* the ghost record below still answers */ }
    // A MEAL THE PLAN PACKED IS A LINE OF THIS SECTION TOO. The planner's meals
    // are not in the hydration name families and are not in `td_gear_plan_rows`
    // (the planner wrote them straight into the checklist), so the two answers
    // above miss them — and the section then counted four meals as four gear
    // rows beside the band that drew them as "1 row from the plan" (user report
    // 2026-12-11: "I packed this, it should count as 1 row but here counts
    // more"). Their authorship IS recorded: the pack writes them as `src:'plan'`
    // ghosts.
    try {
      var ghosts = _getGhostPacked() || {};
      var want = _normGearName(raw);
      for (var gk in ghosts) {
        if (!Object.prototype.hasOwnProperty.call(ghosts, gk)) continue;
        if (!ghosts[gk] || ghosts[gk].src !== 'plan') continue;
        if (_normGearName(gk) === want) return true;
      }
    } catch (_) { /* no ghost record → not a plan line */ }
    return false;
  }

  function gearPackPlanSectionOrder(row) {
    var name = (row && typeof row === 'object')
      ? String(row._name || row.name || row.item || '')
      : String(row == null ? '' : row);
    var idx = _hydPlanBaseIndex(name);
    return idx === -1 ? 0 : idx + 1;
  }

  function gearPackIsPlanSectionRow(row) {
    var name = '';
    if (row && typeof row === 'object') {
      if (row._derivedHydration === true || row._planSource === true || row._badge === 'auto') return true;
      name = String(row._name || row.name || row.item || '');
    } else {
      name = String(row == null ? '' : row);
    }
    // …AND THE PUBLISHED ANSWER COUNTS TOO. The progress bridge is where a host
    // that cannot import this module reads "did the plan write this row" (the
    // Edit Pack modal, the rail), and a harness stubs it — so the section
    // predicate asks that same door rather than reading storage behind it. All
    // three answers are OR'd: the ghost-authored rows only `_planOwnedRow`
    // knows and the unregistered old spellings only the name families know are
    // rows the bridge alone would miss.
    var bridged = false;
    try {
      var bridge = (typeof window !== 'undefined') ? window.gearPackChecklistProgress : null;
      if (name && bridge && typeof bridge.isPlanRow === 'function') bridged = bridge.isPlanRow(name) === true;
    } catch (_) { /* no bridge → this module's own records below */ }
    return bridged || _planOwnedRow(name) || gearPackIsHydrationPlanName(name);
  }

  // ── SIMULATOR LEFTOVERS IN THE STORED CHECKLIST ───────────────────────────
  //
  // A plan row's name CARRIES its amount ("Water Carry 0.7L"), so a row written
  // from the dashboard's what-if stayed in the trip's stored checklist as its own
  // key long after the plan stopped drawing that amount. The read-path guards
  // stop such a figure being DERIVED; this removes the leftovers themselves and
  // NAMES them, so the audit is sayable instead of silent (user request
  // 2026-11-22: "audit and prune stored checklist keys that came from the
  // simulator, with a log of what is removed").
  var SIM_PRUNE_ENVELOPE = [
    { re: /^water carry\s+([\d.]+)\s*l/i, max: 12 },
    { re: /^pet water\s+([\d.]+)\s*l/i, max: 8 },
    { re: /^electrolyte tabs\s+x\s*(\d+)/i, max: 30 },
    { re: /^pet food\s+([\d.]+)\s*kg/i, max: 5 },
    { re: /^food rations\s+([\d.]+)\s*kg/i, max: 5 }
  ];

  /** Is this stored row's amount beyond anything one trip can carry? */
  function gearPackSimulatedRow(name) {
    var s = String(name || '').trim();
    for (var i = 0; i < SIM_PRUNE_ENVELOPE.length; i++) {
      var m = SIM_PRUNE_ENVELOPE[i].re.exec(s);
      if (m && Number(m[1]) > SIM_PRUNE_ENVELOPE[i].max) return true;
    }
    return false;
  }

  /**
   * Remove simulator-sized rows from the TRIP's stored checklist, once, and say
   * what went. Returns the removed names (empty when there was nothing to do).
   *
   * Deliberately only the TRIP's document: the dashboard's own pack is a
   * sandbox, and pruning it would be editing the scenario the user is exploring.
   */
  function gearPackPruneSimulatedRows() {
    var removed = [];
    // The TRIP's document by name, never `_getPackedState()`: that resolves
    // through the surface rule, and on the dashboard it would read the sandbox
    // and then write the pruned result into the trip.
    var state = null;
    try {
      var raw = _gearGet('td_gear_checklist', 'trip');
      state = raw ? JSON.parse(raw) : null;
    } catch (_) { state = null; }
    if (!state || typeof state !== 'object' || Array.isArray(state)) return removed;
    var keys = Object.keys(state);
    if (!keys.length) return removed;
    var next = null;
    for (var i = 0; i < keys.length; i++) {
      if (!gearPackSimulatedRow(keys[i])) continue;
      if (!next) {
        next = {};
        for (var j = 0; j < keys.length; j++) next[keys[j]] = state[keys[j]];
      }
      delete next[keys[i]];
      removed.push(keys[i]);
    }
    if (!removed.length) return removed;
    try { _writeChecklist(next, 'trip'); } catch (_) { /* the log below still names them */ }
    try {
      var lg = (typeof globalThis !== 'undefined') ? globalThis._Logger : null;
      if (lg && typeof lg.warn === 'function') {
        lg.warn('[gearPack] pruned ' + removed.length
          + ' simulator-sized checklist row(s): ' + removed.join(' | '));
      }
    } catch (_) {}
    return removed;
  }

  /** Does a PLAN own this row? The authorship list first, the row's own
   *  placeholder second.
   *
   *  `gearPackIsPlanRow` reads ONE key (`td_gear_plan_rows`), and the writers
   *  that create a plan placeholder did not all record the row in it: the bulk
   *  writers and the row's own checkbox take the provenance from `ghostMeta` /
   *  `opts.src` and store it on the ghost, so a meal packed by "Pack all"
   *  stated its author on the placeholder and nowhere else. Every reader that
   *  asked the LIST then treated the row as the user's — and the untick guard
   *  deletes a non-plan ghost, so "Unpack all" in the plan section DELETED the
   *  meal from the pack while the planner still listed it (user report
   *  2026-11-22: "if I unpack all the meal is gone. but we still have it in the
   *  hydration and nutrition"). The placeholder states who wrote it, so a plan
   *  row is one when EITHER answer says so: no migration, and a ghost an older
   *  build wrote keeps working. */
  function _planOwnedRow(name, ghostEntry) {
    if (gearPackIsPlanRow(name)) return true;
    var g = ghostEntry;
    if (g === undefined) {
      try {
        var ghosts = _getGhostPacked() || {};
        g = ghosts[_checklistKeyFor(ghosts, name)] || null;
      } catch (_) { g = null; }
    }
    return !!(g && typeof g === 'object' && g.src === 'plan');
  }

  /** Is this row a PLACEHOLDER the applied LIST owns (not a plan row)?
   *
   *  A list placeholder is written by `listApply` for a pick the closet cannot
   *  answer. It is DRAWN from its ghost and its tick is the checklist's, so an
   *  untick must keep the placeholder — deleting it removes the row and the
   *  checkbox needed to put it back. `list` is the marker that tells it apart
   *  from a ghost a pack press wrote, whose untick does drop it. */
  function _isListPlaceholder(name, ghosts) {
    try {
      var map = ghosts || _getGhostPacked() || {};
      var g = map[_checklistKeyFor(map, name)];
      return !!(g && typeof g === 'object' && g.list === true);
    } catch (_) { return false; }
  }

  /** Remember that a plan wrote this row (called only by the mutation below).
   *  `icon` is the glyph the writing surface drew the row with (a meal's emoji)
   *  and `qty` the servings it stands for (the pack's rows are ONE per pick, so
   *  "two of these" is a count, not a second row). Both are kept beside the name
   *  so the checklist can draw the same picture and the same amount. */
  function _rememberPlanRow(name, icon, qty, gather, gatherUnit) {
    var n = _normGearName(name);
    if (!n) return;
    var list = _getPlanRows();
    var had = list.indexOf(n) !== -1;
    if (!had) list.push(n);
    var wantIcon = icon ? String(icon) : '';
    var wantQty = Math.round(Number(qty) || 0);
    var icons = _readPlanRowIcons();
    var disps = _readPlanRowDisps();
    var qtys = _readPlanRowQtys();
    var gathers = _readPlanRowGathers();
    var iconChanged = !!wantIcon && icons[n] !== wantIcon;
    // The spelling the caller wrote IS the name a reader prints; `n` is only the
    // key that matches it. Recorded whenever the two differ.
    var wantDisp = String(name || '').trim();
    var dispChanged = !!wantDisp && wantDisp !== n && disps[n] !== wantDisp;
    if (dispChanged) disps[n] = wantDisp;
    var qtyChanged = wantQty > 1 ? qtys[n] !== wantQty : !!qtys[n];
    // `gather === undefined` says "this writer has nothing to say about the
    // gathered part" (a ghost write, a bulk ping) and leaves what is recorded;
    // `''` CLEARS it, which is what a plan that no longer overflows sends.
    var gatherStated = gather !== undefined;
    var wantGather = gatherStated && gather != null && String(gather) !== '' ? String(gather) : '';
    var wantUnit = wantGather ? (String(gatherUnit || 'L') === 'kg' ? 'kg' : 'L') : '';
    var gatherChanged = gatherStated && (wantGather
      ? !(gathers[n] && gathers[n].g === wantGather && gathers[n].u === wantUnit)
      : !!gathers[n]);
    if (iconChanged) icons[n] = wantIcon;
    if (wantQty > 1) qtys[n] = wantQty;
    else if (qtys[n]) delete qtys[n];
    if (wantGather) gathers[n] = { g: wantGather, u: wantUnit };
    else if (gatherStated && gathers[n]) delete gathers[n];
    if (iconChanged || qtyChanged || gatherChanged || dispChanged) {
      // Written BEFORE the list so `_setPlanRows`' merge picks it up; the two
      // writes are one list, never a separate icon/count key.
      var payload = list.map(function (k) {
        var e = (icons[k] || disps[k]) ? { n: k } : k;
        if (typeof e === 'object') {
          if (icons[k]) e.i = icons[k];
          if (disps[k]) e.d = disps[k];
        }
        if (qtys[k] > 1) {
          if (typeof e === 'string') e = { n: k };
          e.q = qtys[k];
        }
        if (gathers[k] && gathers[k].g) {
          if (typeof e === 'string') e = { n: k };
          e.g = gathers[k].g;
          e.u = gathers[k].u;
        }
        return e;
      });
      try { _gearSet('td_gear_plan_rows', JSON.stringify(payload)); } catch (_) {}
      return;
    }
    if (had) return;                          // nothing new to write
    _setPlanRows(list);
  }

  /** The glyph a plan wrote for this row, or '' when it recorded none. */
  function gearPackPlanRowIcon(name) {
    var n = _normGearName(name);
    if (!n) return '';
    var icons = _readPlanRowIcons();
    return icons[n] || '';
  }

  /** The servings a plan wrote for this row, or 0 when it stated none (or one).
   *  ONE is the default and prints nothing: a single serving is what a row
   *  already looks like, so the count only appears when it says something. */
  function gearPackPlanRowQty(name) {
    var n = _normGearName(name);
    if (!n) return 0;
    var qtys = _readPlanRowQtys();
    if (Number(qtys[n]) > 1) return Math.round(qtys[n]);
    // A plan row with no recorded count IS one serving — that is what its weight
    // already states, and it is the base its stepper moves up from. A row no
    // plan wrote answers 0: there is no amount to state or change.
    return _getPlanRows().indexOf(n) !== -1 ? 1 : 0;
  }

  /** The part this plan row PICKS UP on the way (`{ g, u }`), or null when it
   *  gathers nothing. A capped row states what the bag holds and what the next
   *  stop supplies; this is that second figure, kept beside the name. */
  function gearPackPlanRowGather(name) {
    var n = _normGearName(name);
    if (!n) return null;
    var gathers = _readPlanRowGathers();
    var g = gathers[n];
    return (g && g.g) ? { g: g.g, u: g.u || 'L' } : null;
  }

  /** Forget it again — the row left the checklist, or the trip did. */
  function _forgetPlanRow(name) {
    var n = _normGearName(name);
    if (!n) return;
    var list = _getPlanRows();
    var at = list.indexOf(n);
    if (at === -1) return;
    list.splice(at, 1);
    _setPlanRows(list);
  }

  // EVERY trip-scoped pack key, not just the ghost map. The bridge that calls
  // this is named `clearTripScoped`, and until now it cleared the ghost map
  // alone while its own comment — and both fresh-trip call sites — claimed it
  // owned "the trip-scoped pack keys". Worn state is the key that made that a
  // real defect: it is a per-trip packing decision, so a new trip inherited the
  // previous trip's worn-vs-carried split, which feeds the BPW / worn-weight
  // maths.
  //
  // Deliberately NOT here: `td_gear_pack_weight_overrides` (the user's OWN
  // numbers for their OWN gear — durable by design, so a new trip keeps them)
  // and `td_gear_pack_strategy` (the device's mode preference, engine doc
  // §16.8). Neither is a decision about one trip.
  //
  // It clears the TRIP's pack explicitly (`'trip'`) by default — lifecycle
  // resets (fresh trip, dashboard create) must not touch the sandbox. A
  // user-facing reset passes the current surface so the checklist they see is
  // the one that clears.
  function _clearTripScopedPackState(surface, opts) {
    var scope = surface === 'simulator' ? 'simulator' : 'trip';
    _clearGhostPacked(scope);
    // The plan's authorship list is trip-scoped for the same reason the ghost
    // map is: the rows it names belong to the trip that packed them.
    // …EXCEPT when the caller is keeping the plan's rows (user instruction
    // 2026-11-30: "leave alone as this is sync with the hydration nutrition,
    // only unpack it if reset … do not remove items here"): the section those
    // rows live in is the PLAN's, so the record of who wrote them outlives a
    // checklist clear — only their ticks go with the empty checklist.
    if (!(opts && opts.keepPlanRows)) _setPlanRows([], scope);
    // The frozen recommendation conditions belong to the trip that confirmed
    // them: a new trip plans live from its own forecast.
    _gearRemove(REC_LOCK_KEY, scope);
    // The rows removed from THIS trip go with it: a new trip's list is the
    // engine's own again (`PACK_EXCLUDED_KEY` above).
    try { _gearRemove(PACK_EXCLUDED_KEY, scope); _packExcludedCache = { raw: null, value: null }; } catch (_) {}
    // The picks this pack was built from go with it: a new trip's list is the
    // engine's own again, so no row may keep a ✨ it earned on the last one.
    _clearPackPicks(scope);
    _writeGearMap('td_gear_worn_state', {}, scope);
    // The Undo SNAPSHOT is trip-scoped too: it lives in one device-local key
    // (`td_gear_pack_snapshot`), so without this it survived the trip that wrote
    // it and the advice card offered to "undo the last pack change" for a pack
    // that no longer existed. A new trip starts with nothing to undo.
    try {
      var snap = _readPackSnapshot();
      if (snap && snap.preApply) {
        delete snap.preApply;
        _writePackSnapshot(snap);
      }
    } catch (_) {}
  }

  // A FRESH trip's pack reset, as ONE call, so "what a new trip must not inherit"
  // has a single author. The checklist is written EMPTY rather than removed —
  // key PRESENCE is what `_getPackedState` reads (an absent key falls back to the
  // plan snapshot), and routing through `_writeChecklist` also invalidates a
  // stale gear confirmation. The used-state audit and the trip-scoped keys go
  // with it. Deliberately NOT touched: `td_gear_pack_weight_overrides` (the
  // user's own numbers for their own gear) and `td_gear_pack_strategy` (the
  // device's mode).
  //
  // Both fresh-trip resets used to name these keys themselves — the designer's
  // (`js/views/trip-designer/wiring.mjs`) and the Active Trip's — which is how
  // the same rule came to have two authors and how the WORN SPLIT slipped
  // through both of them for good.
  // Defaults to the TRIP's pack (`'trip'`) so lifecycle resets (fresh trip,
  // dashboard create) never touch the sandbox. User-facing reset passes the
  // current surface so the checklist they see is the one that clears.
  function _resetTripPack(surface, opts) {
    var scope = surface === 'simulator' ? 'simulator' : 'trip';
    // THE PLAN'S ROWS ARE UNPACKED, NOT DELETED (user instruction 2026-11-30:
    // "leave alone as this is sync with the hydration nutrition, only unpack it
    // if reset … do not remove items here"). Writing `{}` dropped their checklist
    // entries too, and the planner's MANUAL pack-sync renders a derived row only
    // while it is IN the checklist — so the press emptied the Hydration &
    // Nutrition section along with the gear (user report 2026-12-01: "we are
    // missing the hydration and nutrition section"). Their names are kept at
    // `false`: present on the list, unpacked, still the plan's.
    var nextChecklist = {};
    if (opts && opts.keepPlanRows) {
      try {
        var prevChecklist = _getPackedState() || {};
        for (var pk in prevChecklist) {
          if (!Object.prototype.hasOwnProperty.call(prevChecklist, pk)) continue;
          if (gearPackIsPlanRow(pk) || gearPackIsHydrationPlanName(pk)) nextChecklist[pk] = false;
        }
      } catch (_) { nextChecklist = {}; }
    }
    _writeChecklist(nextChecklist, scope);
    _gearRemove('td_gear_used_state', scope);
    // An EMPTY checklist belongs to no trip yet: clearing the stamp is what lets
    // the next trip stamp it as its own instead of inheriting this one's id.
    _gearRemove(CHECKLIST_TRIP_KEY, scope);
    // THE PLAN'S SECTION IS NOT THIS PRESS'S TO REMOVE (user instruction
    // 2026-11-30, over the Hydration & Nutrition block: "leave alone as this is
    // sync with the hydration nutrition, only unpack it if reset but that is, do
    // not remove items here"). The checklist write above UNPACKS the plan's
    // rows; `keepPlanRows` keeps the plan owning them, and the plan's sync mode
    // is deliberately untouched — AUTO is what puts those rows on the list, and
    // flipping it to MANUAL would remove the section instead of unpacking it.
    _clearTripScopedPackState(scope, { keepPlanRows: !!(opts && opts.keepPlanRows) });
  }

  // Weight overrides from the inline weight picker — name → grams. Applied
  // on every mount (mirrors the ghost map) so in-place weight edits survive
  // re-mounts without mutating the closet/trip source of truth.
  var _weightOverridesCacheRaw = null;
  var _weightOverridesCacheVal = null;
  // Read-only view for per-row readers: no clone per call. Callers that edit
  // the map still go through `_getWeightOverrides()`, which returns a copy.
  function _getWeightOverridesReadOnly() {
    try {
      var raw = _gearGet('td_gear_pack_weight_overrides');
      if (!raw) { _weightOverridesCacheRaw = null; _weightOverridesCacheVal = null; return {}; }
      if (raw === _weightOverridesCacheRaw && _weightOverridesCacheVal) return _weightOverridesCacheVal;
      var w = JSON.parse(raw);
      if (w && typeof w === 'object' && !Array.isArray(w)) {
        _weightOverridesCacheRaw = raw;
        _weightOverridesCacheVal = w;
        return w;
      }
    } catch (_) {}
    return {};
  }
  function _getWeightOverrides() {
    return Object.assign({}, _getWeightOverridesReadOnly());
  }
  function gearPackWeightOverridesMap() {
    return _getWeightOverridesReadOnly();
  }
  function _setWeightOverrides(map) {
    try { _gearSet('td_gear_pack_weight_overrides', JSON.stringify(map || {})); } catch (_) {}
  }

  // ── Rows the user REMOVED from this trip's list ──────────────────────────
  //
  // `td_gear_pack_excluded` — JSON `{ [name]: true }` (keys are raw names, read
  // through `_normGearName`).
  //   Why it exists: the pack's list is RE-DERIVED on every paint from the
  //   checklist plus the engine's picks over the closet, so a ❌ Remove that
  //   only cleared the checklist was invisible for a row the engine re-picked
  //   (user report 2026-11-30: "I cannot remove the item from the gear
  //   checklist", a ✨ daypack that stayed after every press).
  //   Owner: `gearPackChecklistMutation('remove')` — the pack's one Remove
  //   press. Writes are undone by adding or packing the same row again.
  //   Readers: the pack's row filter and its recommendation list.
  //   Trip-scoped: `_clearTripScopedPackState` drops it, so a new trip starts
  //   with nothing removed. Migration: none — the key did not exist before this
  //   build, and an absent key means "nothing removed". Retiring the feature =
  //   delete the key (a stale one only hides rows the user removed).
  var PACK_EXCLUDED_KEY = 'td_gear_pack_excluded';
  var _packExcludedCache = { raw: null, value: null };

  // Read-only map for per-row filters (no clone per call).
  function _getPackExcludedReadOnly() {
    try {
      var raw = _gearGet(PACK_EXCLUDED_KEY);
      if (_packExcludedCache.raw === raw && _packExcludedCache.value) {
        return _packExcludedCache.value;
      }
      var out = {};
      var data = raw ? JSON.parse(raw) : null;
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        for (var k in data) {
          if (!Object.prototype.hasOwnProperty.call(data, k)) continue;
          if (data[k]) out[k] = true;
        }
      }
      _packExcludedCache = { raw: raw, value: out };
      return out;
    } catch (_) { return {}; }
  }
  function _getPackExcluded() {
    return Object.assign({}, _getPackExcludedReadOnly());
  }
  // One read-only seam for surfaces that only ask "is this row excluded?".
  function gearPackExclusionMap() {
    return _getPackExcludedReadOnly();
  }

  function _setPackExcluded(map) {
    var out = {};
    for (var k in (map || {})) {
      if (Object.prototype.hasOwnProperty.call(map, k) && map[k]) out[k] = true;
    }
    _gearSet(PACK_EXCLUDED_KEY, JSON.stringify(out));
    _packExcludedCache = { raw: JSON.stringify(out), value: out };
  }

  /** The map key a SECTION exclusion is stored under. A gear name normalizes
   *  to letters and digits only (`_normGearName`), so the `@` prefix cannot be
   *  the key of any real row. */
  var PACK_EXCLUDED_SECTION_PREFIX = '@sec:';

  /** Mark this row as NOT part of this trip (the Remove press).
   *
   *  `opts.section` also removes the row's SECTION (category + subcategory): the
   *  user took that subcategory off this trip, so the gap scan must not refill
   *  it with another row of its own picking (user direction 2026-12-15: "when I
   *  remove an item of the gear checklist and the subcategory is mandatory, the
   *  system autofills it automatically, it shouldn't be the case, we only apply
   *  autofill manually or when we create a trip"). The section record follows the
   *  same life as the row record: an Autofill press, Undo, adding the row back, a
   *  new trip or a re-planned list clears it. */
  function _excludePackRow(name, opts) {
    var key = _normGearName(name);
    var sec = (opts && opts.section) ? String(opts.section) : '';
    if (!key && !sec) return false;
    var map = _getPackExcluded();
    var changed = false;
    if (key && map[key] !== true) { map[key] = true; changed = true; }
    if (sec && map[PACK_EXCLUDED_SECTION_PREFIX + sec] !== true) {
      map[PACK_EXCLUDED_SECTION_PREFIX + sec] = true;
      changed = true;
    }
    if (!changed) return false;
    _setPackExcluded(map);
    return true;
  }

  /** The row is on the list again (added, packed or restored by Undo). */
  function _includePackRow(name, opts) {
    var key = _normGearName(name);
    var sec = (opts && opts.section) ? String(opts.section) : '';
    if (!key && !sec) return false;
    var map = _getPackExcluded();
    var changed = false;
    if (key && map[key] === true) { delete map[key]; changed = true; }
    if (sec && map[PACK_EXCLUDED_SECTION_PREFIX + sec] === true) {
      delete map[PACK_EXCLUDED_SECTION_PREFIX + sec];
      changed = true;
    }
    if (!changed) return false;
    _setPackExcluded(map);
    return true;
  }

  // ── A ROW IS REMOVED FROM A PACK, NOT FROM THE ENGINE ────────────────────
  //
  // `PACK_EXCLUDED_KEY` is a statement about ONE row on ONE list: the user
  // pressed ✕ on it. It used to be applied with no record of what "this list"
  // was, so a veto outlived the closet and the forecast that produced the row —
  // and the pack could only ever re-derive the rows that had never been removed.
  // With a closet emptied since, that left four suggestions beside an autofill
  // sheet offering nineteen (user report 2026-12-01: "when I have 0 items in the
  // gear closet, the gear engine is not adding the right recommendations not in
  // closet items it adds just 4 items").
  //
  // The record therefore carries the BASIS it was made under — the closet
  // coverage and the conditions the recommendation reads. A different closet or
  // a different forecast is a different plan, and the removals go with the plan
  // they were made on. Nothing is lost for the user's CURRENT conditions: while
  // the basis matches, every removed row stays removed.
  var PACK_EXCLUDED_BASIS_KEY = 'td_gear_pack_excluded_basis';

  /** A small, stable signature — the basis is compared, never read. */
  function _packExclusionBasisSig(parts) {
    var text = '';
    var list = Array.isArray(parts) ? parts : [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      text += (v === null || v === undefined ? '' : String(v)) + '~';
    }
    var h = 5381;
    for (var c = 0; c < text.length; c++) h = ((h * 33) ^ text.charCodeAt(c)) | 0;
    return (h >>> 0).toString(36) + '-' + text.length.toString(36);
  }

  /**
   * Drop the removal record when the pack has re-planned.
   *
   * @param {Array|string} basis — the inputs the recommendation was drawn from
   *   (closet coverage + conditions). A signature, so a caller can pass the raw
   *   parts; core owns the hashing so both pack surfaces agree.
   * @returns {boolean} true when a record was dropped
   */
  function gearPackSyncPackExclusions(basis) {
    var sig = _packExclusionBasisSig(Array.isArray(basis) ? basis : [basis]);
    var map = _getPackExcluded();
    var hasRows = false;
    for (var k in map) {
      if (Object.prototype.hasOwnProperty.call(map, k) && map[k]) { hasRows = true; break; }
    }
    var was = '';
    try { was = String(_gearGet(PACK_EXCLUDED_BASIS_KEY) || ''); } catch (_) { was = ''; }
    if (!hasRows) {
      // Nothing removed → the record states the basis of the NEXT removal.
      try { _gearSet(PACK_EXCLUDED_BASIS_KEY, sig); } catch (_) {}
      return false;
    }
    // An empty `was` is a record written before the basis existed (or by another
    // build): it cannot be matched to any conditions, and honouring it is what
    // held a stale list together across closets.
    if (was && was === sig) return false;
    gearPackClearPackExclusions();
    try { _gearSet(PACK_EXCLUDED_BASIS_KEY, sig); } catch (_) {}
    return true;
  }

  /** Forget every removed row (a list decision, or a re-plan). */
  function gearPackClearPackExclusions() {
    var had = false;
    try { had = Object.keys(_getPackExcluded()).length > 0; } catch (_) { had = false; }
    try { _gearRemove(PACK_EXCLUDED_KEY); } catch (_) {}
    _packExcludedCache = { raw: null, value: null };
    return had;
  }

  // ── Weight override → closet sync (user review: "weight override never
  // promotes to closet") ────────────────────────────────────────────────
  // When the user confirms a pack weight override, the closet item still
  // carries its old weight — the two silently diverge. Offer (ONE time per
  // item per session) to push the override into the closet through the same
  // editGearItemServer RPC the Gear Edit dialog uses, so the pack weight and
  // the closet stay in sync.

  // ── Closet-drift alert (returning to an Active Trip) ─────────────────
  // While a trip is active the user may edit the gear closet (change a
  // weight, add a lighter alternative, or finally add a ghost-packed item).
  // The next Active Trip mount surfaces that as toasts. Baseline snapshot
  // `td_gear_pack_snapshot` records, at capture time, every packed item's
  // closet weight + layer and the lightest closet alternative per layer;
  // the check compares the CURRENT closet and refreshes the baseline, so a
  // given change toasts exactly once.
  var GP_SNAPSHOT_KEY = 'td_gear_pack_snapshot';

  var _packSnapshotCacheRaw = null;
  var _packSnapshotCacheVal = null;
  function _copyPackSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return snap;
    var out = Object.assign({}, snap);
    var maps = ['items', 'layers', 'alts', 'owned'];
    for (var i = 0; i < maps.length; i++) {
      var k = maps[i];
      if (snap[k] && typeof snap[k] === 'object') out[k] = Object.assign({}, snap[k]);
    }
    return out;
  }
  function _readPackSnapshot() {
    try {
      var raw = _gearGet(GP_SNAPSHOT_KEY);
      if (!raw) { _packSnapshotCacheRaw = null; _packSnapshotCacheVal = null; return null; }
      if (raw === _packSnapshotCacheRaw && _packSnapshotCacheVal) return _copyPackSnapshot(_packSnapshotCacheVal);
      var snap = JSON.parse(raw);
      if (snap && typeof snap === 'object' && snap.items) {
        _packSnapshotCacheRaw = raw;
        _packSnapshotCacheVal = snap;
        return _copyPackSnapshot(snap);
      }
    } catch (_) {}
    return null;
  }

  function _writePackSnapshot(snap) {
    _gearSet(GP_SNAPSHOT_KEY, JSON.stringify(snap));
  }

  function _closetByName() {
    var owned = _getOwnedClosetItems();
    var byName = {};
    for (var i = 0; i < owned.length; i++) {
      var o = owned[i];
      var on = (o && (o.name || o.item)) || '';
      if (!on) continue;
      // Duplicate names collide: a seeded starter row and the user's real item
      // can both be called "Tent". LAST-WINS made the closet's ARRAY ORDER the
      // tiebreak, so a sample could shadow the real gear in every weight,
      // drift and ghost lookup. Real gear wins; a sample only fills a name
      // nothing real owns (same rule as `GearKit.pickLayerItem`).
      if (byName[on] && !_isSampleClosetItem(byName[on]) && _isSampleClosetItem(o)) continue;
      byName[on] = o;
    }
    return byName;
  }

  /**
   * The closet indexed by the SAME normalised key the checklist writes.
   *
   * `_closetByName` is keyed by the closet's own spelling. The checklist is
   * keyed by whatever row the user packed, and that can differ by case,
   * punctuation or a trailing emoji ('Puffy Jacket 🧥' packed vs 'Puffy Jacket'
   * in the closet) — so every drift lookup that went `byName[checklistKey]`
   * found nothing. The consequences were all silent: a weight edit on a
   * decorated row never toasted, a ghost whose item had since been added to the
   * closet was never cleared (it kept rendering NOT-IN-CLOSET forever), and the
   * "lighter alternative" scan could not exclude the packed item (its exclusion
   * set is keyed the same way), so it could offer a row as its own replacement.
   *
   * First spelling wins, matching `_checklistKeyFor`: one closet item, one
   * object, whichever key asks.
   */
  function _closetByKey() {
    var owned = _getOwnedClosetItems();
    var byKey = {};
    for (var i = 0; i < owned.length; i++) {
      var o = owned[i];
      var k = _normGearName((o && (o.name || o.item)) || '');
      if (!k) continue;
      // First spelling wins, EXCEPT that a real item replaces a sample already
      // holding the key: otherwise two spellings of one name resolve by array
      // order, and a seeded starter row can shadow the gear the user owns.
      if (!byKey[k] || (_isSampleClosetItem(byKey[k]) && !_isSampleClosetItem(o))) byKey[k] = o;
    }
    return byKey;
  }

  // One closet lookup for both spellings. A caller that already holds both
  // indexes gets the exact-match answer first and the normalised one as the
  // fallback, so nothing that resolves today changes its answer.
  function _closetItemFor(byName, byKey, name) {
    if (!name) return null;
    if (byName && Object.prototype.hasOwnProperty.call(byName, name)) return byName[name];
    var key = _normGearName(name);
    if (!key || !byKey) return null;
    return byKey[key] || null;
  }

  // Lightest owned item satisfying a layer (the engine's notion of the best
  // candidate for that requirement), excluding already-packed names.
  function _bestAltForLayer(owned, layerCls, excludeNames) {
    var best = null;
    for (var i = 0; i < owned.length; i++) {
      var o = owned[i];
      var on = (o && (o.name || o.item)) || '';
      // Normalised, like every other name comparison in this module: the
      // exclusion set is built from the CHECKLIST's keys, so a raw
      // `excludeNames[closetName]` missed a decorated entry and the packed item
      // could be offered as the lighter alternative to itself.
      if (!on || (excludeNames && (excludeNames[on] || _packedKeyHas(excludeNames, on)))) continue;
      if (!_satisfiesLayer(o, layerCls)) continue;
      var w = Number(o.weight || 0);
      if (w <= 0) continue;
      // Real gear beats a seeded starter row WHATEVER it weighs: a 300 g sample
      // daypack is not a lighter version of the 1.1 kg pack the user owns, so
      // sample weight may only rank within the sample set. Without this the
      // "lighter alternative" scan, the drift fit check and the advice card's
      // starter row could all name a sample over the user's own gear (the same
      // shadowing the recommendation match ranking already fixes).
      var sample = _isSampleClosetItem(o);
      var bestSample = best ? !!best.sample : false;
      if (!best || (bestSample && !sample) || (sample === bestSample && w < best.wt)) {
        best = { name: on, wt: w, sample: sample };
      }
    }
    return best;
  }

  // Set of currently packed item names (used to exclude packed items from
  // the "lightest alternative" scan).
  // The exclusion set the "lightest alternative" scan tests against, in the
  // checklist's OWN normalised shape (`_packedKeySet`). Keyed raw, a decorated
  // checklist entry did not match the closet spelling of the same item, so the
  // scan could name an already-packed row as the lighter alternative to itself.
  function _packedNameSet() {
    return _packedKeySet(_getPackedState());
  }

  function _capturePackSnapshot() {
    var packed = _getPackedState();
    var owned = _getOwnedClosetItems();
    var byName = _closetByName();
    var byKey = _closetByKey();
    var exclude = _packedNameSet();
    var items = {}, layers = {}, alts = {}, layerSeen = {};
    // `owned` records WHICH packed rows had a closet item at capture time. It
    // is the only evidence that can tell "the user packed their own item and
    // then deleted it from the closet" apart from "the user packed a
    // placeholder that was never in the closet" — and only the first is a
    // deletion casualty (see `gearPackPurgeRemovedClosetItems`).
    // OWNERSHIP IS RECORDED FOR EVERY CHECKLIST ROW, ticked or not: the purge
    // drops an owned row when its closet item goes, and a row the user added but
    // has not packed yet is deleted just as often as a packed one.
    var ownedNames = {};
    var allKeys = Object.keys(packed);
    for (var ai = 0; ai < allKeys.length; ai++) {
      if (_closetItemFor(byName, byKey, allKeys[ai])) ownedNames[allKeys[ai]] = true;
    }
    for (var pn in packed) {
      if (!Object.prototype.hasOwnProperty.call(packed, pn) || !packed[pn]) continue;
      var ow = _closetItemFor(byName, byKey, pn);
      var lyr = ow ? (_layer(ow).cls || '') : '';
      items[pn] = ow ? Number(ow.weight || 0) : 0;
      layers[pn] = lyr;
      if (lyr && !layerSeen[lyr]) {
        layerSeen[lyr] = true;
        var alt = _bestAltForLayer(owned, lyr, exclude);
        alts[lyr] = alt ? { name: alt.name, wt: alt.wt } : null;
      }
    }
    // PR-GP-2: the pre-APPLY checklist rides the SAME key (the spec's
    // recommended option (a)) and is CARRIED FORWARD here, so an Undo offered
    // by an apply stays valid across the re-mounts that apply itself causes.
    // `_capturePackSnapshot` runs on every mutation, so writing the pre-apply
    // map here instead would make Undo a coin flip.
    var prev = _readPackSnapshot();
    var out = { v: 1, ts: Date.now(), items: items, layers: layers, alts: alts, owned: ownedNames };
    if (prev && prev.preApply) out.preApply = prev.preApply;
    _writePackSnapshot(out);
  }

  // ── The pre-apply checklist (PR-GP-2's Undo) ──────────────────────────────
  // Engine doc §16.6: Apply "is revertible" and the restore path must be pinned
  // by a test before the control ships. The snapshot was a DRIFT BASELINE
  // (`items`/`layers`/`alts`) — it cannot restore a checklist — so the pre-apply
  // MAP is what makes "Undo last apply" honest, and it lives on the same key so
  // there is still one snapshot, not two.
  //
  // Both PRESENT and ABSENT entries are recorded, not just the ticked ones:
  // Apply adds rows as `false`, so restoring only the `true` entries would drop
  // every row the user had deliberately added-and-unticked.
  function _setPackPreApply() {
    try {
      var snap = _readPackSnapshot() || { v: 1, items: {}, layers: {}, alts: {} };
      var packed = _getPackedState() || {};
      var pre = {};
      for (var k in packed) {
        if (Object.prototype.hasOwnProperty.call(packed, k)) pre[k] = packed[k] === true;
      }
      snap.preApply = { ts: Date.now(), checklist: pre };
      _writePackSnapshot(snap);
      return true;
    } catch (_) { return false; }
  }
  /**
   * Is there a PACK CHANGE to undo?
   *
   * The card asks this to decide whether to offer its Undo at all, so it answers
   * the question the control asks — not "does a snapshot object exist". Presence
   * was the whole bug (user report: the Undo block shows with nothing to undo):
   * a snapshot equal to the current checklist restores the very same map, so the
   * button promises a recovery that does not exist, and because the snapshot
   * lives in one device-local key it also outlives the trip that wrote it.
   *
   * The comparison runs through the checklist's OWN normalization
   * (`_packedKeySet`), so a spelling or emoji variant of the same item is not
   * mistaken for a difference — the same rule every other packed-name comparison
   * in this module uses.
   */
  function _hasPackPreApply() {
    try {
      var snap = _readPackSnapshot();
      if (!snap || !snap.preApply || !snap.preApply.checklist
        || typeof snap.preApply.checklist !== 'object') return false;
      var pre = _packedKeySet(snap.preApply.checklist);
      var now = _packedKeySet(_getPackedState() || {});
      var keys = {};
      var k;
      for (k in pre) if (Object.prototype.hasOwnProperty.call(pre, k)) keys[k] = 1;
      for (k in now) if (Object.prototype.hasOwnProperty.call(now, k)) keys[k] = 1;
      for (k in keys) {
        if (!Object.prototype.hasOwnProperty.call(keys, k)) continue;
        if (!!pre[k] !== !!now[k]) return true;
      }
      return false;
    } catch (_) { return false; }
  }
  function _restorePackPreApply() {
    try {
      var snap = _readPackSnapshot();
      if (!snap || !snap.preApply || !snap.preApply.checklist) return null;
      var pre = snap.preApply.checklist;
      // Restore through the ONE writer, so the gear confirmation is
      // invalidated and the change is announced exactly like any other pack
      // change. A restore is a pack change like any other.
      _writeChecklist(pre);
      // One-shot: a second Undo must not replay the same map, or a later
      // apply's Undo would restore a STALE checklist.
      delete snap.preApply;
      _writePackSnapshot(snap);
      return pre;
    } catch (_) { return null; }
  }

  // Returns { weight:[{name,oldWt,newWt}], fit:[{layer,layerLabel,alt,
  // altWt,packed,packedWt}], ghosts:[name] }. Refreshes the baseline after
  // the check so each change toasts exactly once.
  // ── A packed row whose closet item was DELETED ───────────────────────────
  // The ghost map means "packed, not in the closet", and step 3 of the drift
  // check clears a ghost once its item LANDS in the closet. The opposite move
  // had no rule at all: pack a closet item, then delete it there, and its row
  // stayed in the checklist forever — rendered as a packed placeholder that no
  // longer stands for anything the user owns, which is the reported "the
  // deleted item still shows in the gear checklist".
  //
  // OWNERSHIP is what makes the rule safe. Only a row the snapshot recorded as
  // OWNED can be a casualty of a closet deletion; a placeholder the user typed
  // themselves was never in the closet, so it is never touched — auto-deleting
  // that would be deleting the user's own row on a guess.
  //
  // Returns the names it dropped, so the drift surface can say what happened.
  function gearPackPurgeRemovedClosetItems() {
    var removed = [];
    try {
      var snap = _readPackSnapshot();
      if (!snap || !snap.items) return removed;
      // A COLD CLOSET IS NOT AN EMPTY ONE (same rule as
      // `gearPackCheckClosetDrift`). The closet arrives from the server; while
      // it is still empty, every snapshot-owned row would look like a deleted
      // item and this purge would edit the checklist on a resume where the user
      // changed nothing. An explicit delete uses `gearPackDropClosetItem`.
      if (!_getOwnedClosetItems().length) return removed;
      var packed = _getPackedState() || {};
      var byName = _closetByName();
      var byKey = _closetByKey();
      var snapOwned = snap.owned || null;
      var snapLayers = snap.layers || {};
      for (var pn in packed) {
        if (!Object.prototype.hasOwnProperty.call(packed, pn)) continue;
        // TICKED OR NOT — a deletion does not care whether the row was in the
        // bag. The old rule skipped every unticked row, so deleting a closet
        // item the user had put on the list but had not packed yet left its row
        // in the checklist forever (user report 2026-12-13: "if I remove this
        // item the gear checklist needs to be updated and remove it as well").
        // `snap.owned` is what keeps that safe: only a row the baseline recorded
        // AS a closet item can be a casualty of a closet deletion.
        // A snapshot written before `owned` existed answers from the evidence
        // it does carry: a closet item always recorded a layer, and a
        // placeholder never did.
        var wasOwned = snapOwned
          ? !!snapOwned[pn]
          : (!!snapLayers[pn] || Number(snap.items[pn] || 0) > 0);
        if (!wasOwned) continue;
        if (_closetItemFor(byName, byKey, pn)) continue;
        removed.push(pn);
      }
      if (removed.length) _dropPackedRows(removed);
    } catch (_) { return []; }
    return removed;
  }

  /**
   * The closet item `name` was DELETED — take its checklist row with it.
   *
   * The purge above compares the closet against a baseline, so it needs a
   * closet it can trust. A delete handler cannot wait for that: it has just
   * removed one item and knows exactly which name. This drops the rows for THAT
   * name and nothing else, through the same one writer the purge uses, so a
   * surface that deletes an item never leaves its row behind (user report
   * 2026-12-13: "if I remove this item the gear checklist needs to be updated
   * and remove it as well").
   *
   * Matching is by normalised name, like every other row comparison here, so a
   * decorated checklist key ('Puffy Jacket 🧥') still resolves to the item the
   * closet called 'Puffy Jacket'.
   *
   * @returns {string[]} the checklist keys it dropped (empty when the item was
   *   not on the list, which is the normal case for an unlisted closet item)
   */
  function gearPackDropClosetItem(name) {
    var dropped = [];
    try {
      var want = _normGearName(name);
      if (!want) return dropped;
      var state = _getPackedState() || {};
      var keys = Object.keys(state);
      for (var i = 0; i < keys.length; i++) {
        if (_normGearName(keys[i]) === want) dropped.push(keys[i]);
      }
      if (dropped.length) _dropPackedRows(dropped);
    } catch (_) { return []; }
    return dropped;
  }

  // One writer for "forget these packed rows": the checklist, the ghost map
  // (which `_mergeGhostRows` re-renders as packed on every paint) and the
  // drift baseline, all in one place — a row left in ANY of them comes back.
  // The used/counts-as maps are deliberately untouched: their keys are only
  // read for rows that exist, so a stale entry there is inert, and rewriting
  // them here would announce a dead-weight change that did not happen.
  function _dropPackedRows(names) {
    var keys = {};
    for (var i = 0; i < names.length; i++) {
      var k = _normGearName(names[i]);
      if (k) keys[k] = true;
    }
    var _purgeMap = function (map) {
      var out = {}, dropped = 0;
      for (var n in map) {
        if (!Object.prototype.hasOwnProperty.call(map, n)) continue;
        if (keys[_normGearName(n)]) { dropped++; continue; }
        out[n] = map[n];
      }
      return { map: out, dropped: dropped };
    };
    var packed = _purgeMap(_getPackedState() || {});
    if (packed.dropped) _writeChecklist(packed.map);
    var ghosts = _purgeMap(_getGhostPacked());
    if (ghosts.dropped) _setGhostPacked(ghosts.map);
    try {
      var snap = _readPackSnapshot();
      if (snap) {
        snap.items = _purgeMap(snap.items || {}).map;
        snap.layers = _purgeMap(snap.layers || {}).map;
        if (snap.owned) snap.owned = _purgeMap(snap.owned).map;
        _writePackSnapshot(snap);
      }
    } catch (_) { /* the next capture re-baselines anyway */ }
    // THE ROW'S SOURCE GOES WITH ITS TICK. `_getGearItems` unions the trip's
    // plan list with the closet, so dropping only the checklist left the
    // deleted item in the list: the row kept rendering (unpacked, at its old
    // weight) and its detail card still claimed "In your closet" — the
    // reported "the deleted item still shows". The list is the LIVE result
    // every surface reads, not a copy, so it is spliced in place.
    try {
      var planList = _planGearItems();
      for (var pi = planList.length - 1; pi >= 0; pi--) {
        var pIt = planList[pi] || {};
        if (keys[_normGearName(pIt.name || pIt.item || pIt._name || '')]) planList.splice(pi, 1);
      }
      // The plan-time packed snapshot is the other statement of the same fact:
      // left behind, it keeps counting a name whose row no longer exists.
      var packedSnap = (typeof window !== 'undefined' && window.lastApiResult)
        ? window.lastApiResult.packedItems : null;
      if (packedSnap && typeof packedSnap === 'object') {
        for (var bi in packedSnap) {
          if (Object.prototype.hasOwnProperty.call(packedSnap, bi) && keys[_normGearName(bi)]) {
            delete packedSnap[bi];
          }
        }
      }
    } catch (_) { /* a bare harness has no plan list to repair */ }
    return keys;
  }

  function gearPackCheckClosetDrift() {
    var drift = { weight: [], fit: [], ghosts: [], removed: [] };
    // A confirmed pack is frozen: this check PURGES rows and CLEARS ghosts, and
    // every difference it finds is announced ("20 more items changed — review
    // the Gear Pack"). Neither may happen to a pack the user has signed off.
    // The baseline is still refreshed, so nothing floods the day the pack is
    // unfrozen by a manual edit.
    if (_gearPackFrozen()) {
      try { _capturePackSnapshot(); } catch (_) { /* no snapshot, no baseline */ }
      return drift;
    }
    try {
      var snap = _readPackSnapshot();
      var packed = _getPackedState();
      var owned = _getOwnedClosetItems();
      var byName = _closetByName();
      var byKey = _closetByKey();
      var exclude = _packedNameSet();

      // A COLD CLOSET IS NOT AN EMPTY ONE. The closet reaches this device from
      // the server; while it is still empty, step 0 below reads "the user
      // deleted everything" and PURGES packed rows — silently editing the
      // checklist, and toasting one removal per row. That is the resume-time
      // "the gear checklist has changed" report: nothing was deleted, the closet
      // simply had not arrived yet. Nothing may be removed on evidence that is
      // not yet a reading, and the baseline is left alone too (capturing an empty
      // closet would erase the weights the next real check compares against).
      if (!owned.length && Object.keys(packed).length) {
        return drift;
      }

      // 0) Rows whose closet item was DELETED since the baseline. FIRST, so
      //    nothing below iterates a row that no longer stands for anything.
      drift.removed = gearPackPurgeRemovedClosetItems();

      if (snap && snap.items) {
        // 1) Weight edits on packed items (closet weight != packed-at weight).
        for (var pn in packed) {
          if (!Object.prototype.hasOwnProperty.call(packed, pn) || !packed[pn]) continue;
          if (!Object.prototype.hasOwnProperty.call(snap.items, pn)) continue;
          var cur = _closetItemFor(byName, byKey, pn);
          if (!cur) continue;
          var oldWt = Number(snap.items[pn] || 0);
          var newWt = Number(cur.weight || 0);
          if (oldWt > 0 && newWt > 0 && oldWt !== newWt) {
            drift.weight.push({ name: pn, oldWt: oldWt, newWt: newWt });
          }
        }
        // 2) Better (lighter) closet fit per packed layer — fires when the
        //    lightest alternative changed vs the baseline (new lighter item
        //    added, or the alternative's weight edited) AND it's lighter
        //    than the item currently packed for that layer.
        var snapAlts = snap.alts || {};
        for (var lc in snapAlts) {
          if (!Object.prototype.hasOwnProperty.call(snapAlts, lc)) continue;
          var before = snapAlts[lc];
          var best = _bestAltForLayer(owned, lc, exclude);
          if (!best) continue;
          var changed = !before || !before.name || before.name !== best.name || before.wt !== best.wt;
          if (!changed) continue;
          var packedName = '';
          var packedWt = 0;
          var snapLayers = snap.layers || {};
          for (var pn2 in snapLayers) {
            if (!Object.prototype.hasOwnProperty.call(snapLayers, pn2)) continue;
            if (snapLayers[pn2] === lc && packed[pn2]) { packedName = pn2; break; }
          }
          if (packedName) {
            var pw = _closetItemFor(byName, byKey, packedName);
            packedWt = pw ? Number(pw.weight || 0) : 0;
          }
          if (packedWt > 0 && best.wt < packedWt) {
            drift.fit.push({
              layer: lc,
              layerLabel: (LAYERS[lc] && LAYERS[lc].label) || lc,
              alt: best.name,
              altWt: best.wt,
              packed: packedName,
              packedWt: packedWt
            });
          }
        }
      }

      // 3) Ghost-packed items the user has since added to the closet.
      var ghosts = _getGhostPacked();
      for (var gn in ghosts) {
        if (Object.prototype.hasOwnProperty.call(ghosts, gn) && _closetItemFor(byName, byKey, gn)) drift.ghosts.push(gn);
      }
      if (drift.ghosts.length) {
        var remaining = {};
        for (var gn2 in ghosts) {
          if (Object.prototype.hasOwnProperty.call(ghosts, gn2) && !_closetItemFor(byName, byKey, gn2)) remaining[gn2] = ghosts[gn2];
        }
        _setGhostPacked(remaining);
      }
    } catch (_) {
      return { weight: [], fit: [], ghosts: [], removed: [] };
    }
    // Always refresh the baseline (first visit seeds it silently; later
    // visits re-baseline after surfacing any drift).
    _capturePackSnapshot();
    return drift;
  }

  // "Nice toast" surfacing: per-drift toasts (capped at 3) + a summary
  // toast when more changes remain.
  function gearPackSurfaceDriftToasts(drift) {
    if (!drift || typeof window.globalShowToast !== 'function') return;
    var w = drift.weight || [], f = drift.fit || [], g = drift.ghosts || [];
    var r = drift.removed || [];
    var total = w.length + f.length + g.length + r.length;
    if (!total) return;
    var shown = 0;
    for (var ri = 0; ri < r.length && shown < 3; ri++, shown++) {
      window.globalShowToast(_t('widget.gearpack.toast.removedFromPack', '🗑️ Removed from the pack'), {
        message: r[ri] + ' was deleted from your gear closet, so its packed row was removed too.',
        variant: 'info'
      });
    }
    for (var wi = 0; wi < w.length && shown < 3; wi++, shown++) {
      window.globalShowToast(_t('widget.gearpack.toast.weightUpdated', '⚖️ Weight updated'), {
        message: w[wi].name + ' now weighs ' + _fmtWt(w[wi].newWt) + ' in your closet (was ' + _fmtWt(w[wi].oldWt) + ')',
        variant: 'info'
      });
    }
    for (var fi = 0; fi < f.length && shown < 3; fi++, shown++) {
      window.globalShowToast(_t('widget.gearpack.toast.betterFit', '🎐 Better fit found'), {
        message: f[fi].alt + ' (' + _fmtWt(f[fi].altWt) + ') is a lighter ' + f[fi].layerLabel +
          ' than ' + f[fi].packed + ' (' + _fmtWt(f[fi].packedWt) + ')',
        variant: 'success'
      });
    }
    for (var gi = 0; gi < g.length && shown < 3; gi++, shown++) {
      window.globalShowToast(_t('widget.gearpack.toast.nowInCloset', '🎐 Now in your closet'), {
        message: _t('widget.gearpack.toast.nowInClosetMsg', '{name} was packed for speed and is now in your gear closet.').replace('{name}', String(g[gi] || '')),
        variant: 'success'
      });
    }
    if (total > shown) {
      var rest = total - shown;
      window.globalShowToast(_t('widget.gearpack.toast.closetChanged', '🧪 Gear closet changed'), {
        message: rest === 1 ? _t('widget.gearpack.toast.closetChangedOne', '1 more item changed — review the Gear Pack.')
          : _t('widget.gearpack.toast.closetChangedMany', '{count} more items changed — review the Gear Pack.').replace('{count}', String(rest)),
        variant: 'info'
      });
    }
  }

  // PARSED READS CACHED BY THEIR RAW STRING (user request 2026-11-22): a mount
  // reads the checklist and the ghost map dozens of times (grouping, captions,
  // progress, pack-all, the governance passes) and each read re-parsed the same
  // JSON. The raw text IS the version: every writer replaces it, which is the
  // only thing that can change the parse, so one entry per key is enough for a
  // mount and cannot go stale. A copy leaves each caller its own map to read,
  // so no surface can mutate the cached one by accident.
  var _packedStateRaw = null;
  var _packedStateVal = null;
  function _getPackedState() {
    // INSIDE A BATCH the live map is the pending one: each mutation in the loop
    // reads it, edits its key and hands it back, so six ticks accumulate instead
    // of six reads of the same unwritten storage each overwriting the other.
    if (_checklistBatch && _checklistBatch.state) return _checklistBatch.state;
    // Authoritative packed state is the LIVE checklist (td_gear_checklist) —
    // the checkbox toggles write here. The key's PRESENCE wins even when it
    // is '{}' (Clear packed), so a cleared checklist can't be resurrected by
    // the plan-time snapshot below. Checking it FIRST fixes the shadowing
    // bug where MissionPlanner's lastApiResult.packedItems (an array, even
    // when empty — always truthy) hid the user's real checklist, so toggles
    // never persisted across reloads (user report: can't pack items).
    try {
      var raw = _gearGet('td_gear_checklist');
      // A checklist another trip packed answers NOTHING here (2026-11-22): the
      // stored rows are not this trip's, whatever path left them behind.
      if (raw !== null && raw !== undefined && _checklistForeignToTrip()) {
        _logForeignChecklist();
        return {};
      }
      if (raw !== null && raw !== undefined) {
        if (raw === _packedStateRaw && _packedStateVal) return Object.assign({}, _packedStateVal);
        var packedLive = JSON.parse(raw);
        // Heal legacy ARRAY-shaped checklists (written by the old toggle when
        // it stringified a raw array — JSON.stringify drops string-keyed
        // props, so the new entry never persisted). Normalize to {name:true}
        // so renders + toggles behave; the next toggle writes a proper object.
        if (Array.isArray(packedLive)) {
          var packedLiveMap = {};
          for (var pli = 0; pli < packedLive.length; pli++) {
            if (packedLive[pli]) packedLiveMap[packedLive[pli]] = true;
          }
          // Heal IN PLACE: persist the normalized map so the legacy array
          // stops round-tripping through every reader (each of which healed
          // it slightly differently — e.g. ActiveTripView's stepper counted
          // the array's length as "unpacked"). Direct localStorage write on
          // purpose: _writeChecklist would invalidate the gear confirmation
          // as a side effect of a READ. One write, then the shape is
          // canonical for every consumer.
          _gearSet('td_gear_checklist', JSON.stringify(packedLiveMap));
          return packedLiveMap;
        }
        if (packedLive && typeof packedLive === 'object') {
          _packedStateRaw = raw;
          _packedStateVal = packedLive;
          return packedLive;
        }
      }
    } catch (_) {}
    // Plan-time snapshot fallback (MissionPlanner output) — only consulted
    // when the user has never touched the checklist in this context.
    try {
      if (window.lastApiResult && typeof window.lastApiResult.getPackedItems === 'function') {
        var packedFnResult = window.lastApiResult.getPackedItems();
        if (packedFnResult && typeof packedFnResult === 'object') return packedFnResult;
      }
    } catch (_) {}
    try {
      if (window.lastApiResult && window.lastApiResult.packedItems) {
        var packedList = window.lastApiResult.packedItems;
        if (Array.isArray(packedList)) {
          // Normalize array-of-names to { name: true } so toggles and render
          // treat it uniformly (mutating a raw array never serialized the
          // new key into JSON).
          var packedLookup = {};
          for (var pki = 0; pki < packedList.length; pki++) {
            if (packedList[pki]) packedLookup[packedList[pki]] = true;
          }
          return packedLookup;
        }
        if (packedList && typeof packedList === 'object') return packedList;
      }
    } catch (_) {}
    return {};
  }

  // ── Weather context ──────────────────────────────────────────────────

  // Calendar days the trip forecast should cover (0 = unknown → use every
  // day the payload returns). Overnight spans start day + next morning;
  // otherwise ceil(durationDays) / nights+1 / durationHours.
  function _tripForecastDayCount(draft) {
    if (!draft) return 0;
    if (draft.durationSource === 'overnight' || draft.tripType === 'overnight') return 2;
    var nights = Math.round(Number(draft.nights) || 0);
    if (nights > 0) return nights + 1;
    var days = Number(draft.durationDays) || 0;
    if (days > 0) return Math.max(1, Math.ceil(days));
    var hrs = Number(draft.durationHours) || 0;
    if (hrs > 0) return Math.max(1, Math.ceil(hrs / 24));
    return 0;
  }

  // Day-row low. Real WeatherService shape: actualLow + cold.slot; legacy
  // payloads: low/min/tempMin. Null when the row states no low (never invent).
  function _dayLowC(day) {
    if (!day || typeof day !== 'object') return null;
    if (typeof day.actualLow === 'number' && isFinite(day.actualLow)) return day.actualLow;
    if (day.cold && typeof day.cold.temp === 'number' && isFinite(day.cold.temp)) return day.cold.temp;
    var n = (day.low != null) ? Number(day.low) : (day.min != null ? Number(day.min) : (day.tempMin != null ? Number(day.tempMin) : NaN));
    return isFinite(n) ? n : null;
  }

  // Day-row high. Real shape: actualHigh + peak.slot; legacy: high/max/tempMax.
  function _dayHighC(day) {
    if (!day || typeof day !== 'object') return null;
    if (typeof day.actualHigh === 'number' && isFinite(day.actualHigh)) return day.actualHigh;
    if (day.peak && typeof day.peak.temp === 'number' && isFinite(day.peak.temp)) return day.peak.temp;
    var n = (day.high != null) ? Number(day.high) : (day.max != null ? Number(day.max) : (day.tempMax != null ? Number(day.tempMax) : NaN));
    return isFinite(n) ? n : null;
  }

  // The seasonally-aware reading the WEATHER PIPELINE attached to a slot
  // (WeatherService._attachEffectiveTemps → js/effective-temperature.mjs).
  // null when the payload carried none, which is what keeps every fixture and
  // every provider that cannot compute it on the raw-temperature behaviour.
  function _slotEffectiveC(slot) {
    if (!slot || typeof slot !== 'object') return null;
    var v = Number(slot.effectiveC);
    return isFinite(v) ? v : null;
  }

  function _slotProviderFeelC(slot) {
    if (!slot || typeof slot !== 'object') return null;
    var v = null;
    if (typeof slot.feel === 'number' && isFinite(slot.feel)) v = slot.feel;
    else if (typeof slot.feelsC === 'number' && isFinite(slot.feelsC)) v = slot.feelsC;
    else if (typeof slot.feelsLike === 'number' && isFinite(slot.feelsLike)) v = slot.feelsLike;
    else if (typeof slot.feels_like === 'number' && isFinite(slot.feels_like)) v = slot.feels_like;
    else if (slot.main && typeof slot.main.feels_like === 'number' && isFinite(slot.main.feels_like)) v = slot.main.feels_like;
    else if (typeof slot.apparentTemperature === 'number' && isFinite(slot.apparentTemperature)) v = slot.apparentTemperature;
    else if (typeof slot.feel === 'string') {
      var m = slot.feel.match(/-?\d+(?:[.,]\d+)?/);
      if (m) { var n = parseFloat(m[0].replace(',', '.')); if (isFinite(n)) v = n; }
    }
    return (v != null && isFinite(v)) ? v : null;
  }

  function _dayFeelExtreme(day, wantLow, reader) {
    if (!day || typeof day !== 'object' || typeof reader !== 'function') return null;
    var slots = wantLow ? [day.cold, day.start, day.peak] : [day.peak, day.start, day.cold];
    if (Array.isArray(day.hourly)) {
      for (var hi = 0; hi < day.hourly.length; hi++) {
        if (day.hourly[hi] && day.hourly[hi].slot) slots.push(day.hourly[hi].slot);
      }
    }
    var out = null;
    for (var i = 0; i < slots.length; i++) {
      var v = reader(slots[i]);
      if (v != null && (out == null || (wantLow ? v < out : v > out))) out = v;
    }
    return out;
  }

  function _weatherFeelModeCtx() {
    try {
      if (typeof window !== 'undefined' && typeof window.getWeatherFeelMode === 'function') {
        return window.getWeatherFeelMode() === 'openweather' ? 'openweather' : 'tripdialer';
      }
    } catch (_) {}
    return 'tripdialer';
  }

  // The gear band is sized for the WORST air the trip is expected to feel, so
  // the effective reading WIDENS the raw band — never narrows it. A windy, damp
  // dawn therefore adds the insulation the raw low alone would have missed,
  // while a sunny afternoon cannot remove the cold-weather kit the raw low
  // already justified. Slots without `effectiveC` contribute nothing, so this
  // is a no-op for payloads that predate the engine.
  // Effective-only extreme for a day (null when no slot states one). The
  // raw-union wrappers below use it, and so does the Conditions card: the
  // "active" figure is what the band is sized on, so it is reported beside
  // the air reading rather than re-derived by the render.
  function _slotAirC(slot) {
    if (!slot || typeof slot !== 'object') return null;
    var v = (typeof slot.temp === 'number' && isFinite(slot.temp)) ? slot.temp : null;
    if (v == null && slot.main && typeof slot.main.temp === 'number' && isFinite(slot.main.temp)) v = slot.main.temp;
    if (v == null && typeof slot.tempC === 'number' && isFinite(slot.tempC)) v = slot.tempC;
    return v;
  }

  function _dayEffectiveExtremeInfo(day, wantLow) {
    if (!day || typeof day !== 'object') return null;
    var slots = wantLow ? [day.cold, day.start, day.peak] : [day.peak, day.start, day.cold];
    if (Array.isArray(day.hourly)) {
      for (var hi = 0; hi < day.hourly.length; hi++) {
        if (day.hourly[hi] && day.hourly[hi].slot) slots.push(day.hourly[hi].slot);
      }
    }
    var best = null;
    for (var i = 0; i < slots.length; i++) {
      var v = _slotEffectiveC(slots[i]);
      if (v == null) continue;
      if (best == null || (wantLow ? v < best.eff : v > best.eff)) {
        best = {
          eff: v,
          meta: (slots[i].effectiveMeta && typeof slots[i].effectiveMeta === 'object') ? slots[i].effectiveMeta : null,
          air: _slotAirC(slots[i]),
          feel: _slotProviderFeelC(slots[i])
        };
      }
    }
    return best;
  }

  function _dayEffectiveExtreme(day, wantLow) {
    var info = _dayEffectiveExtremeInfo(day, wantLow);
    return info ? info.eff : null;
  }

  function _dayEffectiveLowC(day) {
    var raw = _dayLowC(day);
    var eff = _dayEffectiveExtreme(day, true);
    if (eff == null) return raw;
    return raw == null ? eff : Math.min(raw, eff);
  }

  function _dayEffectiveHighC(day) {
    var raw = _dayHighC(day);
    var eff = _dayEffectiveExtreme(day, false);
    if (eff == null) return raw;
    return raw == null ? eff : Math.max(raw, eff);
  }

  // Origin strings the weather bridge may have been keyed under. The AT
  // prime uses originName||origin; a trip label ("Waypoint 1") and its
  // place ("Madrid") are different cache keys — asking only draft.origin
  // leaves a cold slot while the hero already has the payload.
  function _wxCandidates(draft) {
    var out = [];
    function push(s) {
      if (s == null || s === '') return;
      s = String(s);
      if (out.indexOf(s) === -1) out.push(s);
    }
    if (draft) {
      push(draft.origin);
      push(draft.originName);
      if (typeof draft.originLat === 'number' && isFinite(draft.originLat) &&
          typeof draft.originLon === 'number' && isFinite(draft.originLon)) {
        push(draft.originLat + ',' + draft.originLon);
      }
    }
    if (!out.length) out.push('Mock City');
    return out;
  }

  // The actionable lead-time horizon, single-sourced from the trip envelope's
  // own constant (it owns the rule; see TD_ENV_ACTIONABLE_LEAD_DAYS). The 5 is
  // the documented fallback for a host where that module is not loaded, and it
  // must never become a second, independently-chosen number.
  function _actionableLeadDays() {
    try {
      if (typeof window !== 'undefined'
          && typeof window.tdTripEnvelopeActionableLeadDays === 'function') {
        var v = window.tdTripEnvelopeActionableLeadDays();
        if (typeof v === 'number' && isFinite(v) && v >= 0) return v;
      }
    } catch (_) { /* fall through to the documented default */ }
    return 5;
  }

  // Whole days from NOW to trip day `di`, or null when the trip has no usable
  // start date — a reading that cannot be dated is never filtered on a guess.
  function _leadDaysForTripDay(draft, di) {
    if (!draft) return null;
    var startMs = Date.parse(draft.startDate || '');
    if (!isFinite(startMs)) return null;
    var dayMs = startMs + (Number(di) || 0) * 86400000;
    return Math.max(0, Math.floor((dayMs - Date.now()) / 86400000));
  }

  // Day rows + min/max over the trip window. Shared by the bridge payload
  // and the env-preview seam so both answers use one projection.
  //
  // Rows past the actionable lead time are SKIPPED: a day-12 reading is a
  // WATCH item, and letting it into this band is how one far-off cold night
  // silently rewrote the packing list. It stays visible on the Conditions
  // card's own advisory list; it just does not choose the gear.
  // `precipMm` / `snowMm` join the probability and the wind: an amount chooses
  // gear the chance cannot. A 20% chance of 12 mm/3h is a waterproof-shell trip
  // that a percent-only band scored as "might drizzle"; a 2 mm snow block asks
  // for traction whatever the percentage said.
  var HAZARD_KEYS = ['rain', 'wind', 'uvi', 'precipMm', 'snowMm'];
// The three named slots of a day row, beside `hourly`. They carry the day's
// start / peak / cold readings, so a payload with no hourly rows still widens.
var HAZARD_MARKER_SLOTS = ['peak', 'cold', 'start'];

  // THE TRIP'S OWN HOURS, for a plan that fits inside one day.
  //
  // The band is sized for the air the trip is EXPECTED TO FEEL, and a walk of a
  // few hours does not feel the dawn it never sees. This scan read whole day
  // rows (`day.cold` is the pre-dawn low, `day.peak` the afternoon), so a
  // 15:42 → 18:06 outing whose own hours sat at 14 °C was packed for a 4 °C
  // dawn, and its strip announced "COLDEST REAL FEEL 6°C" while the Conditions
  // card beside it — which has always clamped to the window's hours — stated
  // 13 °C (user report 2026-12-13: "the trip says that the worst temp is 13 here
  // shows a different value").
  //
  // The end is the shared `tdTripEndDate`, not start + durationDays, for the
  // same reason every other surface reads it: one plan, one end. A day-long or
  // longer plan keeps the day-band read — there the whole day IS the trip.
  function _subDayTripWindow(draft) {
    if (!draft) return null;
    // The window's arithmetic is WeatherHazards' — its `tripWindowFromDraft`
    // already owns the hours-vs-days rule (a sub-day trip is authored in
    // `durationHours`, and a whole-day `durationDays` placeholder must not
    // widen it). This reads that rather than carrying a second copy.
    var wh = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
    var canon = null;
    if (wh && typeof wh.tripWindowFromDraft === 'function') {
      try { canon = wh.tripWindowFromDraft(draft); } catch (_) { canon = null; }
    }
    var startMs = (canon && isFinite(canon.startMs)) ? canon.startMs : Date.parse(draft.startDate || draft.start || '');
    if (!isFinite(startMs) || startMs <= 0) return null;
    var endMs = null;
    try {
      if (typeof globalThis !== 'undefined' && typeof globalThis.tdTripEndDate === 'function') {
        var end = globalThis.tdTripEndDate(draft);
        if (end && typeof end.getTime === 'function' && isFinite(end.getTime())) endMs = end.getTime();
      }
    } catch (_) { endMs = null; }
    if (endMs == null && canon && isFinite(canon.endMs)) endMs = canon.endMs;
    if (endMs == null) {
      var hrs = Number(draft.durationHours) || 0;
      if (!(hrs > 0)) return null;
      endMs = startMs + hrs * 3600e3;
    }
    var span = endMs - startMs;
    if (!(span > 0) || span >= 86400000) return null;
    return { startMs: startMs, endMs: endMs };
  }

  // The day key a slot's bare clock time resolves against. A row that dates
  // itself is read by its own date; a row that does not is the draft's start
  // plus its index, which is the premise an undated payload is read on.
  function _scanDayKey(day, draft, idx) {
    var key = null;
    if (day && typeof day.dateKey === 'string' && day.dateKey) key = day.dateKey.slice(0, 10);
    if (!key && day && typeof day.dt === 'number' && isFinite(day.dt)) {
      var d = new Date(day.dt * 1000);
      if (!isNaN(d.getTime())) {
        key = d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1)
          + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate();
      }
    }
    if (!key) {
      var startMs = Date.parse((draft && (draft.startDate || draft.start)) || '');
      if (isFinite(startMs)) {
        var s = new Date(startMs + (Number(idx) || 0) * 86400000);
        key = s.getFullYear() + '-' + (s.getMonth() < 9 ? '0' : '') + (s.getMonth() + 1)
          + '-' + (s.getDate() < 10 ? '0' : '') + s.getDate();
      }
    }
    return key;
  }

  // Fold ONE hourly slot into a band accumulator, on the same three readings the
  // day rows carry: air, the effective (Trip Dialer Real Feel) value, and the
  // provider's feels-like. The union of air and effective is used exactly as
  // `_dayEffectiveLowC`/`HighC` do it, so a slot and a day are priced alike.
  function _scanFoldSlot(acc, slot) {
    if (!slot || typeof slot !== 'object') return;
    var air = _slotAirC(slot);
    var eff = _slotEffectiveC(slot);
    var feel = _slotProviderFeelC(slot);
    var lowCand = null, highCand = null;
    if (air != null && eff != null) { lowCand = Math.min(air, eff); highCand = Math.max(air, eff); }
    else if (air != null) { lowCand = air; highCand = air; }
    else if (eff != null) { lowCand = eff; highCand = eff; }
    if (lowCand != null) {
      if (acc.lo == null || lowCand < acc.lo) acc.lo = lowCand;
      if (acc.hi == null || highCand > acc.hi) acc.hi = highCand;
    }
    if (air != null) {
      if (acc.rawLo == null || air < acc.rawLo) acc.rawLo = air;
      if (acc.rawHi == null || air > acc.rawHi) acc.rawHi = air;
    }
    if (eff != null) {
      if (acc.effLo == null || eff < acc.effLo) {
        acc.effLo = eff;
        acc.effLoMeta = (slot.effectiveMeta && typeof slot.effectiveMeta === 'object') ? slot.effectiveMeta : null;
        acc.effLoAir = air;
        acc.effLoFeel = feel;
      }
      if (acc.effHi == null || eff > acc.effHi) acc.effHi = eff;
    }
    if (feel != null) {
      if (acc.providerFeelLo == null || feel < acc.providerFeelLo) acc.providerFeelLo = feel;
      if (acc.providerFeelHi == null || feel > acc.providerFeelHi) acc.providerFeelHi = feel;
    }
  }

  function _scanTripTemps(dayArr, draft) {
    var lo = null, hi = null, effLo = null, effHi = null, providerFeelLo = null, providerFeelHi = null;
    var rawLo = null, rawHi = null, effLoMeta = null, effLoAir = null, effLoFeel = null;
    if (!Array.isArray(dayArr) || dayArr.length === 0) {
      return { lo: lo, hi: hi, effLo: effLo, effHi: effHi, providerFeelLo: providerFeelLo, providerFeelHi: providerFeelHi, rawLo: rawLo, rawHi: rawHi, effLoMeta: effLoMeta, effLoAir: effLoAir, effLoFeel: effLoFeel };
    }
    var nDays = _tripForecastDayCount(draft);
    var limit = nDays > 0 ? Math.min(nDays, dayArr.length) : dayArr.length;
    var leadCap = _actionableLeadDays();
    // A PLAN THAT FITS INSIDE ONE DAY IS READ FROM ITS OWN HOURS (see
    // `_subDayTripWindow`): the day rows state what the WHOLE day did, which on
    // a three-hour walk is mostly a trip that is not happening. Read from the
    // hourly rows, and skipped when the payload carries none — a day row is
    // then the only reading there is, and ignoring it would blank the band
    // rather than widen it.
    var win = _subDayTripWindow(draft);
    if (win) {
      var wh = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
      if (wh && typeof wh.filterHourlySlotsInWindow === 'function') {
        var acc = { lo: null, hi: null, rawLo: null, rawHi: null, effLo: null, effHi: null,
                    providerFeelLo: null, providerFeelHi: null,
                    effLoMeta: null, effLoAir: null, effLoFeel: null };
        var slotsSeen = 0;
        for (var wi = 0; wi < limit; wi++) {
          var wLead = _leadDaysForTripDay(draft, wi);
          if (wLead != null && wLead > leadCap) continue;
          var wDay = dayArr[wi];
          if (!wDay || !Array.isArray(wDay.hourly) || !wDay.hourly.length) continue;
          var wKey = _scanDayKey(wDay, draft, wi);
          var inWin = [];
          try { inWin = wh.filterHourlySlotsInWindow(wDay.hourly, win, wKey) || []; } catch (_) { inWin = []; }
          for (var si = 0; si < inWin.length; si++) {
            _scanFoldSlot(acc, (inWin[si] && inWin[si].slot) ? inWin[si].slot : inWin[si]);
            slotsSeen++;
          }
        }
        if (slotsSeen > 0) return acc;
      }
    }
    for (var di = 0; di < limit; di++) {
      var lead = _leadDaysForTripDay(draft, di);
      if (lead != null && lead > leadCap) continue;
      var day = dayArr[di];
      var dl = _dayEffectiveLowC(day);
      var dh = _dayEffectiveHighC(day);
      if (dl != null && (lo == null || dl < lo)) lo = dl;
      if (dh != null && (hi == null || dh > hi)) hi = dh;
      var drl = _dayLowC(day);
      var drh = _dayHighC(day);
      if (drl != null && (rawLo == null || drl < rawLo)) rawLo = drl;
      if (drh != null && (rawHi == null || drh > rawHi)) rawHi = drh;
      // The effective-only extremes are carried alongside the union: the band
      // has already folded them in, and the card states them separately.
      var eli = _dayEffectiveExtremeInfo(day, true);
      var ehi = _dayEffectiveExtremeInfo(day, false);
      if (eli && eli.eff != null && (effLo == null || eli.eff < effLo)) {
        effLo = eli.eff;
        effLoMeta = eli.meta || null;
        effLoAir = (typeof eli.air === 'number' && isFinite(eli.air)) ? eli.air : null;
        effLoFeel = (typeof eli.feel === 'number' && isFinite(eli.feel)) ? eli.feel : null;
      }
      if (ehi && ehi.eff != null && (effHi == null || ehi.eff > effHi)) effHi = ehi.eff;
      var pfl = _dayFeelExtreme(day, true, _slotProviderFeelC);
      var pfh = _dayFeelExtreme(day, false, _slotProviderFeelC);
      if (pfl != null && (providerFeelLo == null || pfl < providerFeelLo)) providerFeelLo = pfl;
      if (pfh != null && (providerFeelHi == null || pfh > providerFeelHi)) providerFeelHi = pfh;
    }
    return { lo: lo, hi: hi, effLo: effLo, effHi: effHi, providerFeelLo: providerFeelLo, providerFeelHi: providerFeelHi, rawLo: rawLo, rawHi: rawHi, effLoMeta: effLoMeta, effLoAir: effLoAir, effLoFeel: effLoFeel };
  }

  // The WORST rain / wind / UV over the same trip window `_scanTripTemps`
  // reads, and by the same two rules (the trip's own day count, and the
  // actionable lead-time cap).
  //
  // This is the sibling of the temperature scan, not a new question: a trip is
  // packed for its worst hour, which is exactly why the band takes min/max.
  // Rain and wind were read from `current` alone, so a trip that was dry at
  // departure and pouring at 14:00 packed as a dry one — no Rainy trigger, no
  // wet override in the requirement ladder, no shell — while the Active Trip's
  // own conditions card was announcing "Heavy rain - up to 100% - 14:00"
  // (user report). UV joins them for the same reason and from the same slots: a
  // cloudy 23 °C downpour must not wear "… UV · Sun protection" beside its own
  // Rainy pill, while a sunny hour inside a wet trip still states both.
  //
  // WIDENING, never averaging and never replacing: each slot contributes a MAX,
  // so a wetter or windier LIVE reading is never lost to a calmer day row, and
  // a day row that states nothing leaves `current` in charge. `null` means the
  // payload stated nothing — never a fabricated 0, which is what lets the badge
  // fall back to its temperature proxy instead of reading a measurement that
  // was never taken.
  //
  // Slots read per day row, in the real WeatherService shape: `peak`, `cold`,
  // `start` and each `hourly[i].slot`.
  function _scanTripHazard(dayArr, draft) {
    var out = { rain: null, wind: null, uvi: null, precipMm: null, snowMm: null };
    if (!Array.isArray(dayArr) || dayArr.length === 0) return out;
    var nDays = _tripForecastDayCount(draft);
    var limit = nDays > 0 ? Math.min(nDays, dayArr.length) : dayArr.length;
    var leadCap = _actionableLeadDays();
    function widen(slot, key) {
      if (!slot || typeof slot !== 'object') return;
      var v = slot[key];
      if (typeof v !== 'number' || !isFinite(v)) return;
      if (out[key] == null || v > out[key]) out[key] = v;
    }
    for (var di = 0; di < limit; di++) {
      var lead = _leadDaysForTripDay(draft, di);
      if (lead != null && lead > leadCap) continue;
      var day = dayArr[di];
      if (!day || typeof day !== 'object') continue;
      for (var k = 0; k < HAZARD_KEYS.length; k++) widen(day[HAZARD_KEYS[k]], HAZARD_KEYS[k]);
      for (var ms = 0; ms < HAZARD_MARKER_SLOTS.length; ms++) {
        var mark = day[HAZARD_MARKER_SLOTS[ms]];
        for (var k1 = 0; k1 < HAZARD_KEYS.length; k1++) widen(mark, HAZARD_KEYS[k1]);
      }
      if (Array.isArray(day.hourly)) {
        for (var hi2 = 0; hi2 < day.hourly.length; hi2++) {
          var slot = day.hourly[hi2] && day.hourly[hi2].slot ? day.hourly[hi2].slot : day.hourly[hi2];
          for (var k2 = 0; k2 < HAZARD_KEYS.length; k2++) widen(slot, HAZARD_KEYS[k2]);
        }
      }
    }
    return out;
  }

  // Trip-wide band from the trip WEATHER ENVELOPE (window.__tdTripEnvelope) —
  // the WHOLE ROUTE's actionable days, not the place the card happens to be
  // pointed at. The pack used to take its band from one place (the bridge's
  // origin payload, or whatever the shown location's day rows covered), so a
  // multi-location trip was packed as if it all happened wherever the card was
  // looking. Returns null when no envelope has run (no route, offline, cold
  // boot), leaving the previous sources in charge.
  function _envelopeTripBand() {
    try {
      if (typeof window === 'undefined') return null;
      var env = window.__tdTripEnvelope;
      if (!env || typeof env !== 'object') return null;
      var a = env.actionable;
      if (!a || typeof a !== 'object') return null;
      var lo = (typeof a.lo === 'number' && isFinite(a.lo)) ? a.lo : null;
      var hi = (typeof a.hi === 'number' && isFinite(a.hi)) ? a.hi : null;
      if (lo == null && hi == null) return null;
      return { lo: lo, hi: hi, days: a.days || 0 };
    } catch (_) { return null; }
  }

  // The route-wide hazards from the same `actionable` tier `_envelopeTripBand`
  // reads: the trip's own near days across EVERY stop, not one place's rows.
  //
  // `actionable` is the only half that may choose gear. The envelope's
  // top-level `wind`/`rainHi` deliberately include the 'watch' tier — the far
  // days that stay visible as advisories — and reading those here would put
  // precisely the far-day storm back into the band that the lead-time cap was
  // added to keep out of it.
  //
  // UV has NO envelope source: the aggregate's per-entry reading folds wind,
  // rain and humidity out of each day row, so `actionable` states no `uvi`.
  // `uvi` is left null rather than inferred from cloud cover or a temperature —
  // the same "null means stated nothing" rule the day-row scan follows.
  function _envelopeTripHazard() {
    var out = { rain: null, wind: null, uvi: null, precipMm: null };
    try {
      if (typeof window === 'undefined') return out;
      var env = window.__tdTripEnvelope;
      if (!env || typeof env !== 'object') return out;
      var a = env.actionable;
      // A normals-only envelope (past the forecast horizon) and a fully
      // checked-in route carry no `actionable` half; they state no near-day
      // hazard, and saying so is better than widening from climate normals.
      if (!a || typeof a !== 'object') return out;
      if (typeof a.rain === 'number' && isFinite(a.rain)) out.rain = a.rain;
      if (typeof a.wind === 'number' && isFinite(a.wind)) out.wind = a.wind;
      // The route's worst AMOUNT per 3h block, on the same actionable tier.
      // Absent on envelopes published before the field existed.
      if (typeof a.precipMm === 'number' && isFinite(a.precipMm)) out.precipMm = a.precipMm;
    } catch (_) { /* leave every key null */ }
    return out;
  }

  // Widen the context's hazards by MAX, re-deriving each display string from the
  // widened NUMBER so the string/number pair can never disagree. Either side's
  // `null` means "stated nothing" and loses; a null is never read as a 0.
  function _widenCtxHazard(ctx, haz) {
    if (!haz) return;
    if (haz.rain != null && (ctx.rain == null || haz.rain > ctx.rain)) {
      ctx.rain = haz.rain;
      ctx.precip = ctx.rain + '%';
    }
    if (haz.wind != null && (ctx.windKmh == null || haz.wind > ctx.windKmh)) {
      ctx.windKmh = haz.wind;
      ctx.wind = ctx.windKmh + ' km/h';
    }
    if (haz.uvi != null && (ctx.uvi == null || haz.uvi > ctx.uvi)) ctx.uvi = haz.uvi;
    // Amount per 3h block, widened by MAX like the rest: the pack is built for
    // the wettest hour the trip is forecast to have, whatever its chance.
    if (haz.precipMm != null && (ctx.precipMm == null || haz.precipMm > ctx.precipMm)) {
      ctx.precipMm = haz.precipMm;
    }
    if (haz.snowMm != null && (ctx.snowMm == null || haz.snowMm > ctx.snowMm)) {
      ctx.snowMm = haz.snowMm;
    }
  }

  // Real (never demo) env-preview payload — the seam the designer/AT publish
  // after a forecast lands. Shape is flat (temp/wind/days), not {current}.
  function _envPreviewPayload() {
    try {
      if (typeof window === 'undefined') return null;
      var seam = window.__tdLastWeatherData;
      if (!seam || typeof seam !== 'object') return null;
      if (seam.isDemo === true || seam.demo === true) return null;
      if (typeof seam.temp !== 'number' && !Array.isArray(seam.days)) return null;
      return {
        current: {
          temp: typeof seam.temp === 'number' ? seam.temp : null,
          wind: typeof seam.wind === 'number' ? seam.wind : null,
          rain: typeof seam.rain === 'number' ? seam.rain : null,
          condition: seam.condition || null
        },
        days: Array.isArray(seam.days) ? seam.days : [],
        icon: seam.condition || null
      };
    } catch (_) { return null; }
  }

  function _getWeather(draft) {
    // `wind` is the DISPLAY string ('24 km/h'); `windKmh` is the same reading
    // as a NUMBER so the strategy plan can resolve a wind token from it. The
    // display form was all this context carried, so a genuinely windy trip
    // reached GearKit as rain-only and never selected wind protection.
    var ctx = { dayTemp: '--', nightTemp: '--', wind: '--', precip: '--', sky: '⛅',
                tempHigh: null, tempLow: null, rain: null, windKmh: null, uvi: null,
                // Effective-only extremes (Trip Dialer Real Feel min/max when available)
                activeLow: null, activeHigh: null,
                activeLowMeta: null, activeLowAir: null, activeLowFeel: null,
                rawTempLow: null, rawTempHigh: null,
                // Provider feels-like extremes (OpenWeather / provider feels-like)
                providerFeelLow: null, providerFeelHigh: null,
                // Selected feel extremes according to weather feel mode (tripdialer/openweather)
                selectedFeelLow: null, selectedFeelHigh: null,
                weatherFeelMode: _weatherFeelModeCtx(),
                // Precipitation AMOUNT (mm per 3h block) and its snow half. null
                // means no slot in the trip window stated one — never 0 mm.
                precipMm: null, snowMm: null,
                hasLive: false, tripTempKnown: false };
    var liveSlot = null;
    var w = null;
    var lo = null, hi = null;

    try {
      var ws = (typeof window !== 'undefined' && (window.__tdWeatherService || window.WeatherInteractor || (typeof window.WeatherService === 'function' ? new window.WeatherService(new window.MockWeatherProvider()) : null))) || null;
      if (ws && typeof ws.getWeatherData === 'function') {
        var src = (draft && draft.forecastSource) || 'live';
        var origins = _wxCandidates(draft);
        for (var oi = 0; oi < origins.length; oi++) {
          var cand = ws.getWeatherData(origins[oi], false, src);
          if (!cand || !cand.current) continue;
          w = cand;
          var scan0 = _scanTripTemps(
            (Array.isArray(cand.days) && cand.days.length) ? cand.days
              : (Array.isArray(cand.daily) ? cand.daily : []),
            draft);
          if (scan0.lo != null || scan0.hi != null) {
            lo = scan0.lo; hi = scan0.hi;
            ctx.activeLow = scan0.effLo; ctx.activeHigh = scan0.effHi;
            ctx.providerFeelLow = scan0.providerFeelLo; ctx.providerFeelHigh = scan0.providerFeelHi;
            ctx.rawTempLow = scan0.rawLo; ctx.rawTempHigh = scan0.rawHi;
            ctx.activeLowMeta = scan0.effLoMeta || null;
            ctx.activeLowAir = (typeof scan0.effLoAir === 'number' && isFinite(scan0.effLoAir)) ? scan0.effLoAir : null;
            ctx.activeLowFeel = (typeof scan0.effLoFeel === 'number' && isFinite(scan0.effLoFeel)) ? scan0.effLoFeel : ((typeof scan0.providerFeelLo === 'number' && isFinite(scan0.providerFeelLo)) ? scan0.providerFeelLo : null);
            break;
          }
        }
      }
    } catch (_) {}

    // Trip-wide band from the trip ENVELOPE first: it reads the whole route at
    // each point's own ETA day, and its `actionable` half already excludes the
    // far days. Unioned with the place-based sources below rather than
    // replacing them — either side may be the one that saw the cold night, and
    // the band only ever widens here.
    var envBand = _envelopeTripBand();
    if (envBand) {
      if (envBand.lo != null && (lo == null || envBand.lo < lo)) lo = envBand.lo;
      if (envBand.hi != null && (hi == null || envBand.hi > hi)) hi = envBand.hi;
    }

    // Env-preview fallback: bridge cold/null for this origin key, or the
    // slot answered current-without-day-lows — the designer/AT seam may
    // already hold the same trip's real days[] (publishEnvPreviewWeather).
    if (lo == null || hi == null) {
      try {
        var seamWx = _envPreviewPayload();
        if (seamWx) {
          if (!w) w = seamWx;
          var scanS = _scanTripTemps(seamWx.days, draft);
          if (lo == null) lo = scanS.lo;
          if (hi == null) hi = scanS.hi;
          if (ctx.activeLow == null) ctx.activeLow = scanS.effLo;
          if (ctx.activeHigh == null) ctx.activeHigh = scanS.effHi;
          if (ctx.providerFeelLow == null) ctx.providerFeelLow = scanS.providerFeelLo;
          if (ctx.providerFeelHigh == null) ctx.providerFeelHigh = scanS.providerFeelHi;
          if (ctx.rawTempLow == null) ctx.rawTempLow = scanS.rawLo;
          if (ctx.rawTempHigh == null) ctx.rawTempHigh = scanS.rawHi;
          if (ctx.activeLowMeta == null && scanS.effLoMeta) ctx.activeLowMeta = scanS.effLoMeta;
          if (ctx.activeLowAir == null && typeof scanS.effLoAir === 'number' && isFinite(scanS.effLoAir)) ctx.activeLowAir = scanS.effLoAir;
          if (ctx.activeLowFeel == null) ctx.activeLowFeel = (typeof scanS.effLoFeel === 'number' && isFinite(scanS.effLoFeel)) ? scanS.effLoFeel : scanS.providerFeelLo;
        }
      } catch (_) {}
    }

    if (w && w.current) {
      ctx.hasLive = true;
      liveSlot = w.current;
      var c = w.current;
      if (typeof c.wind === 'number') {
        ctx.wind = c.wind + ' km/h';
        if (isFinite(c.wind)) ctx.windKmh = c.wind;
      }
      if (typeof c.rain === 'number') { ctx.rain = c.rain; ctx.precip = c.rain + '%'; }
      if (typeof c.precipMm === 'number' && isFinite(c.precipMm)) ctx.precipMm = c.precipMm;
      if (typeof c.snowMm === 'number' && isFinite(c.snowMm)) ctx.snowMm = c.snowMm;
      // UV rides the same trip-window rule as rain and wind (see
      // `_scanTripHazard`); a payload that states none leaves it NULL, which is
      // what lets the trigger badge fall back to its temperature proxy instead
      // of reading a fabricated 0 as a measurement.
      if (typeof c.uvi === 'number' && isFinite(c.uvi)) ctx.uvi = c.uvi;
      if (w.icon) ctx.sky = w.icon;
      if (w.condition) ctx.sky = w.condition;

      // Trip min/max across the trip window. Real payloads carry `days`
      // (actualLow/actualHigh + cold/peak), not `daily[0].low`; a live
      // `current` has temp but no day low — reading only those left
      // Dawn Low as '(--)' for every live forecast. day-0-only was also
      // wrong: the pack wants the WHOLE trip's coldest / warmest day.
      if (lo == null && hi == null) {
        var scanW = _scanTripTemps(
          (Array.isArray(w.days) && w.days.length) ? w.days
            : (Array.isArray(w.daily) ? w.daily : []),
          draft);
        lo = scanW.lo;
        hi = scanW.hi;
        ctx.activeLow = scanW.effLo;
        ctx.activeHigh = scanW.effHi;
        ctx.providerFeelLow = scanW.providerFeelLo;
        ctx.providerFeelHigh = scanW.providerFeelHi;
        ctx.rawTempLow = scanW.rawLo; ctx.rawTempHigh = scanW.rawHi;
        ctx.activeLowMeta = scanW.effLoMeta || null;
        ctx.activeLowAir = (typeof scanW.effLoAir === 'number' && isFinite(scanW.effLoAir)) ? scanW.effLoAir : null;
        ctx.activeLowFeel = (typeof scanW.effLoFeel === 'number' && isFinite(scanW.effLoFeel)) ? scanW.effLoFeel : scanW.providerFeelLo;
      } else if (ctx.activeLow == null || ctx.activeHigh == null || ctx.providerFeelLow == null || ctx.providerFeelHigh == null || ctx.rawTempLow == null || ctx.rawTempHigh == null || ctx.activeLowMeta == null) {
        var scanW2 = _scanTripTemps(
          (Array.isArray(w.days) && w.days.length) ? w.days
            : (Array.isArray(w.daily) ? w.daily : []),
          draft);
        if (ctx.activeLow == null) ctx.activeLow = scanW2.effLo;
        if (ctx.activeHigh == null) ctx.activeHigh = scanW2.effHi;
        if (ctx.providerFeelLow == null) ctx.providerFeelLow = scanW2.providerFeelLo;
        if (ctx.providerFeelHigh == null) ctx.providerFeelHigh = scanW2.providerFeelHi;
        if (ctx.rawTempLow == null) ctx.rawTempLow = scanW2.rawLo;
        if (ctx.rawTempHigh == null) ctx.rawTempHigh = scanW2.rawHi;
        if (ctx.activeLowMeta == null && scanW2.effLoMeta) ctx.activeLowMeta = scanW2.effLoMeta;
        if (ctx.activeLowAir == null && typeof scanW2.effLoAir === 'number' && isFinite(scanW2.effLoAir)) ctx.activeLowAir = scanW2.effLoAir;
        if (ctx.activeLowFeel == null) ctx.activeLowFeel = (typeof scanW2.effLoFeel === 'number' && isFinite(scanW2.effLoFeel)) ? scanW2.effLoFeel : scanW2.providerFeelLo;
      }
      // …and rain / wind / UV widen over the SAME window, by the SAME day
      // count and lead-time cap. Written as MAX so a wetter or windier live
      // instant is never lost to a calmer day row, and the display strings are
      // re-derived from the widened NUMBERS so the pair can never disagree.
      var hazW = _scanTripHazard(
        (Array.isArray(w.days) && w.days.length) ? w.days
          : (Array.isArray(w.daily) ? w.daily : []),
        draft);
      _widenCtxHazard(ctx, hazW);
      // No early return: a live payload with no low still lets the draft
      // fill the missing side (and wind/rain/sky the live slot omitted).
    }

    // The trip band reaches the context OUTSIDE the live-slot branch: the
    // envelope is a band source in its own right now, and a cold bridge used to
    // discard a band that had already been measured (the trip read as the
    // draft's intensity defaults, 5–15°C, while its own route days were known).
    // A live `current` is not a requirement for knowing the trip's range.
    if (lo != null) { ctx.tempLow = lo; ctx.nightTemp = Math.round(lo) + '°C'; }
    if (hi != null) { ctx.tempHigh = hi; ctx.dayTemp = Math.round(hi) + '°C'; }

    // …and the envelope's ROUTE-WIDE hazards widen the context on the same
    // terms, which is the other half of "the band is the trip's, not this
    // place's". The temperature union above widened the band's TEMPERATURES from
    // the envelope while its rain, wind and UV still came from whichever single
    // place the bridge answered — so a four-day route whose third stop was
    // getting 100% rain and 60 km/h wind packed a shell-less list and no Rainy
    // trigger, with the Conditions card two panels over naming the storm.
    //
    // Applied HERE, after the live slot, deliberately: the live instant has to
    // take part in the max rather than overwrite the route's worst hour, which
    // is the same ordering reason the live slot reads `current` first and the
    // day-row scan after it.
    _widenCtxHazard(ctx, _envelopeTripHazard());

    if (draft) {
      var intensity = draft.intensity || 'mod';
      if (ctx.tempHigh == null) {
        var dHigh = draft.tempHigh != null && draft.tempHigh !== '' ? parseFloat(draft.tempHigh) : NaN;
        if (!isFinite(dHigh)) dHigh = ctx.hasLive ? null : (intensity === 'low' ? 21 : intensity === 'high' ? 10 : 15);
        ctx.tempHigh = dHigh;
        if (dHigh != null) ctx.dayTemp = Math.round(dHigh) + '°C';
      }
      if (ctx.tempLow == null) {
        var dLow = draft.tempLow != null && draft.tempLow !== '' ? parseFloat(draft.tempLow) : NaN;
        if (!isFinite(dLow)) dLow = ctx.hasLive ? null : (intensity === 'low' ? 10 : intensity === 'high' ? 0 : 5);
        ctx.tempLow = dLow;
        if (dLow != null) ctx.nightTemp = Math.round(dLow) + '°C';
      }
      if (ctx.wind === '--' && draft.windMax) {
        ctx.wind = draft.windMax + ' km/h';
        var dWind = parseFloat(draft.windMax);
        if (isFinite(dWind)) ctx.windKmh = dWind;
      }
      if (ctx.rain == null) {
        var dRain = draft.precipChance != null && draft.precipChance !== '' ? parseFloat(draft.precipChance) : 0;
        ctx.rain = isFinite(dRain) ? dRain : 0;
        ctx.precip = ctx.rain + '%';
      }
      if (draft.weatherCondition && ctx.sky === '⛅') ctx.sky = draft.weatherCondition;
    }

    // Absolute last resort: the live current slot when neither day rows nor
    // the draft stated a side. current.temp is NOW (not the trip peak) and
    // tempMin/tempMax are OWM's instantaneous band — only reached when the
    // stronger sources are silent, never preferred over a day's actualLow.
    if (ctx.hasLive && liveSlot) {
      if (ctx.tempLow == null) {
        var lo2 = (typeof liveSlot.lo === 'number' && isFinite(liveSlot.lo)) ? liveSlot.lo
          : (typeof liveSlot.tempMin === 'number' && isFinite(liveSlot.tempMin) ? liveSlot.tempMin : null);
        if (lo2 != null) { ctx.tempLow = lo2; ctx.nightTemp = Math.round(lo2) + '°C'; }
      }
      if (ctx.tempHigh == null && typeof liveSlot.temp === 'number' && isFinite(liveSlot.temp)) {
        ctx.tempHigh = liveSlot.temp;
        ctx.dayTemp = Math.round(liveSlot.temp) + '°C';
      }
      var _lsEff = _slotEffectiveC(liveSlot);
      var _lsPf = _slotProviderFeelC(liveSlot);
      var _lsAir = _slotAirC(liveSlot);
      if (_lsAir != null) {
        if (ctx.rawTempLow == null || _lsAir < ctx.rawTempLow) ctx.rawTempLow = _lsAir;
        if (ctx.rawTempHigh == null || _lsAir > ctx.rawTempHigh) ctx.rawTempHigh = _lsAir;
      }
      if (_lsEff != null) {
        if (ctx.activeLow == null || _lsEff < ctx.activeLow) {
          ctx.activeLow = _lsEff;
          ctx.activeLowMeta = (liveSlot.effectiveMeta && typeof liveSlot.effectiveMeta === 'object') ? liveSlot.effectiveMeta : ctx.activeLowMeta;
          ctx.activeLowAir = (_lsAir != null ? _lsAir : ctx.activeLowAir);
          ctx.activeLowFeel = (_lsPf != null ? _lsPf : ctx.activeLowFeel);
        }
        if (ctx.activeHigh == null || _lsEff > ctx.activeHigh) ctx.activeHigh = _lsEff;
      }
      if (_lsPf != null) {
        if (ctx.providerFeelLow == null || _lsPf < ctx.providerFeelLow) ctx.providerFeelLow = _lsPf;
        if (ctx.providerFeelHigh == null || _lsPf > ctx.providerFeelHigh) ctx.providerFeelHigh = _lsPf;
      }
      if (ctx.activeLowFeel == null && _lsPf != null) ctx.activeLowFeel = _lsPf;
    }

    // Selected feel extremes follow weather feel mode so UI and gear
    // recommendations use the same "min feel" value the user chose.
    ctx.selectedFeelLow = (ctx.weatherFeelMode === 'openweather') ? ctx.providerFeelLow : ctx.activeLow;
    ctx.selectedFeelHigh = (ctx.weatherFeelMode === 'openweather') ? ctx.providerFeelHigh : ctx.activeHigh;
    // Fallbacks keep behavior sensible when one source is unavailable.
    if (ctx.selectedFeelLow == null) ctx.selectedFeelLow = (ctx.weatherFeelMode === 'openweather') ? ctx.activeLow : ctx.providerFeelLow;
    if (ctx.selectedFeelHigh == null) ctx.selectedFeelHigh = (ctx.weatherFeelMode === 'openweather') ? ctx.activeHigh : ctx.providerFeelHigh;

    // Gear checklist engine uses selected feel temp for recommendations/display context.
    if (ctx.selectedFeelLow != null && isFinite(Number(ctx.selectedFeelLow))) {
      ctx.tempLow = Number(ctx.selectedFeelLow);
      ctx.nightTemp = Math.round(ctx.tempLow) + '°C';
      ctx.tripTempKnown = true;
    }
    if (ctx.selectedFeelHigh != null && isFinite(Number(ctx.selectedFeelHigh))) {
      ctx.tempHigh = Number(ctx.selectedFeelHigh);
      ctx.dayTemp = Math.round(ctx.tempHigh) + '°C';
      ctx.tripTempKnown = true;
    }

    if (ctx.tempLow != null || ctx.tempHigh != null) ctx.tripTempKnown = true;
    return ctx;
  }

  // ── Recommendation tier — engine-owned, never a name guess ───────────
  // ONE question, one answer: what does the TRIP's plan ask of this item?
  // The Gear Optimizer's cells and this checklist are both projections of
  // GearKit's `strategyPlan`, so the tier (REQUIRED vs RECOMMENDED) and the
  // trigger behind it come from that single plan. The name-token heuristics
  // this replaced ('puffy' at ≤0°C is essential, 'shell' when it might rain,
  // 'microspikes' below 2°C, …) were a second, unreviewable recommendation
  // engine: they badged items the plan never asked for and stayed silent on
  // items it did (user report: the checklist auto-added rows that carried no
  // RECOMMENDED flag at all).
  var _tripPlanCache = null;
  // `_strategyModeDelta` needs the plan for a DIFFERENT mode than the one the
  // rows are built from, so the memo is keyed by mode too (the cache key below
  // already carries it). It is a bounded map rather than a single slot because
  // a one-slot memo would let the advisory's "what would recommended weigh?"
  // lookup evict the active plan, and every row badge after it would recompute.
  var _tripPlanCacheByKey = Object.create(null);
  var _TRIP_PLAN_CACHE_MAX = 8;

  // The pack's stored strategy mode ('balanced' is the legacy spelling of
  // 'recommended'), read through its own key.
  // PR-GP-3: an ABSENT key now means `manual`, not `recommended`. Manual is the
  // honest first-run state - the only mode that makes no claim about the trip,
  // needs no forecast (and is already FORCED when there is none), and is the
  // mode whose empty state the card already explains and offers a next step for.
  // A user who never chose a mode was landing on a list the engine assembled
  // from a forecast they had not looked at yet, with no record that they chose it.
  //
  // NO MIGRATION: the key is not renamed, no stored value's meaning changes and
  // nothing is rewritten. Only the meaning of an ABSENT key changes, and an
  // absent key is not user data - a user who has ever picked a mode is
  // unaffected on every device. The legacy `'balanced'` spelling still resolves
  // to `'recommended'`, because a STORED value is a choice whatever its spelling.

  // ── Manual-mode packing template (PR-C) ─────────────────────────────────
  // One owner for the two template keys, same rule as the rest of the pack's
  // persistence: no surface reads or writes `td_gear_pack_template` or
  // `td_gear_pack_template_autoload` directly. The template is a saved MANUAL
  // checklist (names only) that can auto-load the next time the user enters
  // manual mode. Names only, never packed state — a fresh trip packs fresh.
  var GP_TEMPLATE_KEY = 'td_gear_pack_template';
  var GP_TEMPLATE_AUTOLOAD_KEY = 'td_gear_pack_template_autoload';

  // Return the saved template as an array of checklist names, or [] when there
  // is none / it is malformed. Stored as a JSON array of item names (the same
  // identifiers written by _checklistKeyFor), so a reload can re-create each
  // row through the owner seam without re-deriving a spelling.
  function _readGearPackTemplate() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(GP_TEMPLATE_KEY);
      if (raw === null || raw === undefined || raw === '') return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(function (n) { return typeof n === 'string' && n.length > 0; });
    } catch (_) { return []; }
  }

  // Persist the current manual checklist as the saved template (names only).
  // The input is the checklist map the pack already owns; the saved value is
  // the ordered list of present keys, not their packed state.
  function _writeGearPackTemplate(checklistMap) {
    var names = _templateNamesFromChecklist(checklistMap);
    try { if (window.localStorage) window.localStorage.setItem(GP_TEMPLATE_KEY, JSON.stringify(names)); } catch (_) {}
  }

  // The ordered list of present checklist keys (normalized spelling as stored),
  // used by both the Save Template write and the autoload reader.
  function _templateNamesFromChecklist(checklistMap) {
    var out = [];
    var map = checklistMap || {};
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
      var norm = _normGearName(k);
      if (!norm) continue;
      out.push(k);
    }
    return out;
  }

  // Read the "load this template next time I enter manual" flag. Absent or
  // unrecognised means yes (the default the plan specifies).
  function _readGearPackTemplateAutoload() {
    try {
      var v = window.localStorage && window.localStorage.getItem(GP_TEMPLATE_AUTOLOAD_KEY);
      return v === '0' ? false : true;
    } catch (_) { return true; }
  }

  // Write the autoload preference. Only '0' and '1' are persisted; anything
  // else is ignored rather than normalised into a third state.
  function _writeGearPackTemplateAutoload(on) {
    var v = on === true || on === '1' ? '1' : (on === false || on === '0' ? '0' : null);
    if (v === null) return;
    try { if (window.localStorage) window.localStorage.setItem(GP_TEMPLATE_AUTOLOAD_KEY, v); } catch (_) {}
  }

  // Apply a saved template into the live checklist through the owner seam. Each
  // name is written with _checklistKeyFor so the pack keeps one spelling per
  // item; a name that already exists is left untouched (presence, not overwriting
  // the user's current tick state). Returns the number of names that became new
  // checklist entries.
  function _applyGearPackTemplate(checklistMap) {
    var template = _readGearPackTemplate();
    if (!template.length) return 0;
    var added = 0;
    for (var i = 0; i < template.length; i++) {
      var name = template[i];
      if (!name) continue;
      var key = _checklistKeyFor(checklistMap, name);
      if (!key) continue;
      if (Object.prototype.hasOwnProperty.call(checklistMap, key)) continue;
      checklistMap[key] = false;
      added++;
    }
    return added;
  }

  // Reading validates too. The write path already refused an unknown strategy;
  // the READ returned it verbatim, so a stale or hand-edited value ("ultra",
  // an old "balanced" twin, a stray boolean) flowed into `strategyPlan`, where
  // an unrecognised mode silently resolves to RECOMMENDED — i.e. a MANUAL pack
  // flipped itself to AUTO on the next mount and started rewriting rows.
  function _gearMode() {
    // ABSENT means the DEFAULT mode, and the default is RECOMMENDED (user
    // request: "show recommendations by default"): a first visit lands on the
    // trip's suggested list instead of an empty manual checklist. An unknown
    // stored value falls back to that same default rather than to a mode the
    // user never chose.
    var mode = 'recommended';
    try {
      var stored = (window.localStorage && window.localStorage.getItem('td_gear_pack_strategy')) || mode;
      var alias = stored === 'balanced' ? 'recommended' : stored;
      mode = (alias === 'manual' || alias === 'recommended' || alias === 'ultralight') ? alias : 'recommended';
    } catch (_) {}
    return mode;
  }

  // The ONLY writer of the mode key. The pack widget used to write it raw,
  // which made it the last non-owner WRITE on the pack (audit:gear-storage-
  // ownership), and the key's vocabulary plus the legacy spelling belong here
  // for the same reason the read above does: one owner decides what a stored
  // value means. An unrecognized value is ignored rather than written through,
  // so a typo cannot persist a fourth mode the engine has never heard of.
  function _setGearMode(mode, opts) {
    var m = String(mode || '').trim().toLowerCase();
    if (m === 'balanced') m = 'recommended';
    if (m !== 'manual' && m !== 'recommended' && m !== 'ultralight') return _gearMode();
    var before = _gearMode();
    try { if (window.localStorage) window.localStorage.setItem('td_gear_pack_strategy', m); } catch (_) {}
    // A mode is half of what the list IS: the strategies decide which rows the
    // pack shows, and this seam is the ONLY writer of the key. A write of the
    // value already stored changes nothing, so it announces nothing — a
    // re-render that re-writes the same mode must not refresh every companion.
    if (m !== before) {
      // A MODE SWITCH UNPACKS THE PACK (user request: "when switching modes we
      // need to unpack all. otherwise we run into some issues"). The modes list
      // DIFFERENT rows, so a tick that survived the switch describes a row the
      // new list may not carry: the footer then counts packed gear the list no
      // longer shows, the dead-weight audit reviews rows the new trip never
      // packed, and the confirmation gate can be reached from a stale set. The
      // mode owns the list, so the bag starts empty against it — through the
      // pack's own Unpack All seam (which also clears the ghost map and the
      // used-state audit, the other two statements of packed-ness).
      // Re-writing the SAME mode is excluded by the guard above: a re-render
      // that re-states the current mode must not wipe the user's ticks.
      // `keepPlanRows`: a strategy switch unpacks the bag, it does not delete
      // the meals the Hydration & Nutrition plan put on the list (user report:
      // the cheese meal vanished on switching to Ultralight).
      // …EXCEPT WHEN THE PRESS THAT CHOSE THE MODE IS AN AUTOFILL (user
      // direction 2026-12-01: "leave all the non recommended items as they are,
      // do not touch them, those are user's rows"). Applying a list writes the
      // rows it names and leaves every other row — and every tick — alone, so it
      // passes `keepTicks`. The chip's own switch keeps the documented rule.
      if (!(opts && opts.keepTicks === true)) {
        try { gearPackChecklistMutation('unpackAll', { keepPlanRows: true }); } catch (_) {}
      }
      _emitPackListChanged('mode');
    }
    return m;
  }

  // A night out is the shape that adds the static layer, the sleep roles and
  // the carry layer; anything else is the day plan. The pack's own trip
  // (draft, live result or stored designer draft) is the source, and both the
  // plan below and the degraded no-engine fallbacks read THIS function.
  function _tripShape(draft) {
    return _tripShapeFacts(draft || _readDraft()).shape;
  }

  // Does the trip's meal plan include a meal that has to be COOKED? Read from
  // the hydration/nutrition domain's bridge — `mealPlanBrief` answers it from
  // the PICKS (a hot meal the user chose), which is the only version of the
  // question the gear plan may act on: an offer the planner ranked is not a
  // meal in the pack. `false` when the bridge or the meal list is absent, so a
  // checkout without the plugin plans exactly what it planned before.
  function _tripCooks(draft) {
    try {
      var hsc = (typeof window !== 'undefined') ? window.HydrationScenarioCalculator : null;
      if (!hsc || typeof hsc.mealCooks !== 'function') return false;
      return hsc.mealCooks(draft || _readDraft()) === true;
    } catch (_) { return false; }
  }

  // The trip's engine plan, built once per distinct condition set and reused
  // by every consumer in a render. Keyed on everything that can change the
  // plan (temps, rain, wind, activity, shape, mode), so a re-render with the
  // same trip reuses it and a changed forecast recomputes. The missing-row
  // scan and the row badges both read THIS — a badge cannot come from a
  // different plan than the row it sits on.
  function _tripPlan(wxCtx, draft, modeOverride) {
    var gk = _gk();
    if (!gk || typeof gk.strategyPlan !== 'function') return null;
    var tempLow = (wxCtx && wxCtx.tempLow != null) ? wxCtx.tempLow : null;
    var tempHigh = (wxCtx && wxCtx.tempHigh != null) ? wxCtx.tempHigh : null;
    var rain = (wxCtx && wxCtx.rain != null) ? wxCtx.rain : 0;
    var wind = (wxCtx && wxCtx.windKmh != null) ? wxCtx.windKmh : null;
    // Amount, for the engine's own amount tier (drizzle / rain / heavy) — the
    // "how hard" half the percent-only band could not carry.
    var precipMm = (wxCtx && wxCtx.precipMm != null) ? wxCtx.precipMm : null;
    var snowMm = (wxCtx && wxCtx.snowMm != null) ? wxCtx.snowMm : null;
    // The trip's WORST UV index, from the same weather context the pack's UV
    // badge is drawn from. The engine asks for it (the sun-gated `Sunglasses`
    // catalog row reads a stated UV index), so it is handed through here rather
    // than re-derived there — one reading, one strip, one gear answer. `null`
    // when the forecast states no UV index: no reading, no sunglasses row,
    // rather than a guess from the temperature.
    var uvi = (wxCtx && wxCtx.uvi != null) ? wxCtx.uvi : null;
    // Unspecified trip activity ('any') defaults the SUGGEST lookup to the
    // foot family (hiking) — the catalog cannot mix cycling + trail picks on
    // a generic trip (the pre-shared behaviour).
    var act = _tripActivityKey();
    if (!act || act === 'any') act = 'hiking';
    var shape = _tripShape(draft);
    var mode = modeOverride || _gearMode();
    // Does this trip COOK? The engine's own answer to "why is the kitchen here"
    // — and the fact that outranks Ultralight's no-cook substitution (that mode
    // drops the stove, the fuel and the pot on the premise that the trip soaks
    // instead). The fact belongs to the meal plan, so it is read from the one
    // seam that states it (`HydrationScenarioCalculator.mealCooks` → the shared
    // `mealPlanBrief`, the same picks-based answer the planner's doorway prints),
    // not re-derived here. Absent bridge/no picks = `false`, which is every
    // existing plan.
    var hotMeals = _tripCooks(draft);
    var key = [tempLow, tempHigh, rain, wind, act, shape, mode, uvi, precipMm, snowMm, hotMeals ? 'hot' : ''].join('|');
    if (_tripPlanCache && _tripPlanCache.key === key) return _tripPlanCache.plan;
    if (_tripPlanCacheByKey[key]) return _tripPlanCacheByKey[key];
    // The card's FEEL pill prints the selected feel rounded to whole degrees
    // (`Math.round`, see _getWeather). The plan must use that same displayed
    // number for its band: a 4.5 °C real feel reads as 5 °C on the card, yet
    // the raw value fell in the 1–4 °C band and the checklist built the colder
    // list while the Gear Optimizer's 5–8 °C row showed the 5 °C one (user
    // report 2026-12-15). Only the BAND reads the rounded value; the raw low
    // still drives the weather rules.
    var bandTemp = null;
    if (tempLow != null && isFinite(Number(tempLow))) bandTemp = Math.round(Number(tempLow));
    else if (tempHigh != null && isFinite(Number(tempHigh))) bandTemp = Math.round(Number(tempHigh));
    var bandKey = (bandTemp != null && typeof gk.bandForTemp === 'function')
      ? gk.bandForTemp(bandTemp) : null;
    var plan = gk.strategyPlan(mode, {
      tempLow: tempLow,
      tempHigh: tempHigh,
      tempKey: bandKey != null ? bandKey : undefined,
      activity: act,
      hotMeals: hotMeals,
      // The UV index rides the structured forecast as well as its own field:
      // the ladder reads `opts.uvi`, and the SUGGEST catalog reads the raw
      // forecast object (that is where `normWeather`/`weatherSeverity` compare
      // the forecast's own numbers), so both spellings are the same reading.
      weather: { rainPercent: rain, windKmh: wind, uvi: uvi, precipMm: precipMm, snowMm: snowMm },
      uvi: uvi,
      shape: shape
    });
    _tripPlanCache = { key: key, plan: plan };
    var keys = Object.keys(_tripPlanCacheByKey);
    if (keys.length >= _TRIP_PLAN_CACHE_MAX) delete _tripPlanCacheByKey[keys[0]];
    _tripPlanCacheByKey[key] = plan;
    return plan;
  }

  /** The CHECKLIST's fit verdict for one row, from the engine's own axes.
   *
   *  The optimizer paints two different statements on a pick: `reuse` (the
   *  item is temperature-compatible but rated for ANOTHER activity) and the
   *  amber ⚠ (it fails an axis of this trip's band × activity pair). The
   *  checklist rows carried neither, so the same item read as plain gear
   *  there. This resolves both from `GearKit.matchAxes` against the trip's
   *  plan — the plan built by `_tripPlan`, so the checklist and the optimizer
   *  cannot disagree about the trip's band or activity.
   *
   *  Returns null when the row matches (no badge), or
   *  `{ reuse, risk: true, axes: 'activity'|'temp'|'both' }`.
   */
  function gearPackRowFit(item, wxCtx, draft) {
    if (!item) return null;
    var gk = _gk();
    if (!gk || typeof gk.matchAxes !== 'function') return null;
    if (!wxCtx) { try { wxCtx = _getWeather(); } catch (_) { wxCtx = null; } }
    var plan = _tripPlan(wxCtx, draft);
    if (!plan || !plan.bandKey || !plan.actKey) return null;
    var ax = null;
    try { ax = gk.matchAxes(item, plan.bandKey, plan.actKey); } catch (_) { return null; }
    if (!ax || ax.covers) return null;
    var axes = (!ax.temp && !ax.act) ? 'both' : (!ax.act ? 'activity' : 'temp');
    // `reuse` is the optimizer's temperature-compatible / wrong-activity case;
    // a wrong BAND is a pure warning, because the item is not a stand-in.
    return { reuse: !!(ax.temp && !ax.act), risk: true, axes: axes, bandKey: plan.bandKey, actKey: plan.actKey };
  }

  // ── "What does the OTHER mode actually change?" ────────────────────────
  //
  // The ultralight strategy is chosen on faith: the segment says "Ultralight"
  // and the pack simply becomes lighter, with nothing stating HOW much or
  // WHICH items moved. So a user who picked it cannot tell a 500 g kitchen
  // swap from a 40 g one, and cannot tell at all whether the trip needed any
  // of it.
  //
  // This is that statement, and it is the ENGINE's own answer rather than a
  // second opinion: both plans are built by the same `strategyPlan` call with
  // the same trip inputs, and only the mode differs, so the two can only
  // differ where the engine says the mode matters. That is the whole
  // guarantee — a hand-rolled "ultralight saves the stove" heuristic would be
  // free to disagree with the rows underneath it on the first catalog change.
  //
  // Measured on the catalog: a 2–9 °C night with no rain drops the stove, the
  // winter fuel and the cook pot, and swaps in a soak container — 540 g out,
  // 40 g in. A mild DAY trip drops nothing at all, because the day policy
  // carries no kitchen to trim; that is reported as "no change" rather than as
  // a 0 g saving, which would read as a broken control.
  function _strategyModeDelta(mode, wxCtx, draft) {
    var m = String(mode || '').toLowerCase().trim();
    // Only the one direction is meaningful: it is the ULTRALIGHT plan that is
    // the trimmed one, so "the delta" has no referent from any other mode.
    if (m !== 'ultralight') return null;
    // Self-sufficient on purpose: the advisory that renders this has no
    // weather context of its own (it is handed the row list and the packed
    // map), so a null here would silently degrade both plans to a default
    // 18 °C band and report a delta for a trip nobody is on.
    if (!wxCtx) { try { wxCtx = _getWeather(); } catch (_) {} }
    if (!draft) { try { draft = _readDraft(); } catch (_) {} }
    var from = 'recommended';
    var planUltra = _tripPlan(wxCtx, draft, m);
    var planRec = _tripPlan(wxCtx, draft, from);
    if (!planUltra || !planRec || !planUltra.categories || !planRec.categories) return null;

    // The PICK per (category, layer), across the categories this trip's SHAPE
    // plans at all. `inShape` is the engine's own verdict (a day trip has no
    // Sleep and no Shelter plan), so both sides are cut on the same rule.
    //
    // One pick per layer is what makes the trade a trade: a category's
    // `suggestions` array lists every CANDIDATE for its layers, so projecting
    // them all reported "Switching to Ultralight would add 540 g — adds UL
    // Softshell 320 g, UL Rain Shell 220 g" (user report: "why is it
    // suggesting to add 2 elements for the same sub category than furthermore
    // it would add more weight?"). Ultralight keeps the un-scoped Softshell as
    // its fallback AND is offered the two lighter UL shells, and every one of
    // them was counted.
    //
    // The collapse MUST be the engine's own ranking, not a filter: a plain
    // "first per layer" strip was tried and reverted, because it also erased
    // the windbreaker a hot day's Recommended list declines and the delta
    // stopped naming it. `suggestSelections().pick()` is the ranking that
    // already decides what a suggestion list turns into — lightest in
    // `ultralight`, the `recommended: true` row (else lightest) otherwise —
    // so using it here keeps the delta and the checklist answering the same
    // way, and every row the delta names is a row that would really be
    // carried.
    // ONE PICK RULE: the delta names the same row the checklist and the
    // optimizer draw for the group (`_pickFromGroup` → `GearKit.pickLayerItem`).
    // The private copy this replaced could name a different member of a layer
    // than the one the pack actually wrote after the mode switch.
    var pickOfLayer = function (group, mode) {
      return _pickFromGroup(group, mode);
    };
    var picksOf = function (plan, mode) {
      var out = {};
      var byLayer = {};
      var layerOrder = [];
      var cats = plan.categories;
      for (var k in cats) {
        if (!Object.prototype.hasOwnProperty.call(cats, k)) continue;
        var c = cats[k];
        if (!c || c.inShape === false) continue;
        var sugg = c.suggestions || [];
        for (var i = 0; i < sugg.length; i++) {
          var s = sugg[i];
          if (!s) continue;
          var nm0 = String(s.name || '');
          if (!nm0) continue;
          var lk = k + '::' + (s.layer || nm0);
          if (!byLayer[lk]) { byLayer[lk] = []; layerOrder.push(lk); }
          byLayer[lk].push(s);
        }
      }
      for (var li = 0; li < layerOrder.length; li++) {
        var pick = pickOfLayer(byLayer[layerOrder[li]], mode);
        if (!pick) continue;
        var nm = String(pick.name || '');
        if (!nm || out[nm]) continue;
        out[nm] = { name: nm, cat: String(layerOrder[li]).split('::')[0], wt: _parseGrams(pick.wt), layer: pick.layer || '' };
      }
      return out;
    };
    var a = picksOf(planRec, from);
    var b = picksOf(planUltra, m);
    var dropped = [];
    var added = [];
    var dwG = 0;
    var name;
    for (name in a) {
      if (!Object.prototype.hasOwnProperty.call(a, name) || b[name]) continue;
      dropped.push(a[name]);
      dwG -= a[name].wt;
    }
    for (name in b) {
      if (!Object.prototype.hasOwnProperty.call(b, name) || a[name]) continue;
      added.push(b[name]);
      dwG += b[name].wt;
    }
    return {
      from: from,
      to: m,
      dropped: dropped,
      added: added,
      dwG: dwG,
      nFrom: Object.keys(a).length,
      nTo: Object.keys(b).length,
      // `swap` is the pack-relative half of the same trade, and it is what a
      // write can act on. `dropped`/`added` above name CATALOG rows — the
      // entries the other mode offers and this one does not — and a checklist
      // holds YOUR rows, so sending those names to the writer removed nothing
      // and added nothing whenever the pack did not happen to carry the exact
      // catalog spelling. The press then did nothing at all under a card that
      // said "This replaces your checklist — 1 item would be dropped" (user
      // report: "the replace button doesn't work").
      //
      // The swap answers the same trade in the pack's own terms, and stays
      // SCOPED to the layers that trade moves — it is a swap, not a rebuild of
      // the whole list: `dropped` is the packed row each dropped catalog layer
      // would replace, and `added` is an added pick nothing they carry already
      // covers. Purely additive: a reader that only wants the trade reads what
      // it read before.
      swap: _packSwapFromTrade(dropped, added, wxCtx, draft),
      // "No change" is a real answer — a day trip in mild weather has no
      // kitchen to trim, so the honest report is that the two modes agree
      // here, not a zero-weight saving dressed as a result.
      identical: dropped.length === 0 && added.length === 0
    };
  }

  // ── "What would the OTHER mode weigh?" ─────────────────────────────────
  //
  // The strategy menu asks the user to choose between three lists and says
  // nothing about what the choice COSTS (user request: "is it possible to
  // include the weight (carry + consumables) if the user selects
  // Recommendations or Ultralight? so the user can compare at a glance if the
  // user would save some weight"). Without a figure, "Ultralight" is a promise
  // and "Recommendations" is its opposite, with no way to see whether the
  // difference is 60 g or 900 g.
  //
  // Both halves come from the ENGINE, never from a heuristic: the carried mass
  // is the sum of that mode's own PICKS, and the consumables are
  // `GearKit.consumableLoad` for the same trip — the food + water figures the
  // pack's plan rows already carry, and the one part that deliberately does
  // NOT move with the mode.
  //
  // A pick is the entry the engine flags `recommended: true`. That distinction
  // is the whole measurement: a category's `suggestions` array lists every
  // CANDIDATE for its layers (Softshell, UL Softshell AND Rain Shell all appear
  // under Clothing), so summing the array counted alternatives the pack never
  // carries — measured on a 2–9 °C rainy overnight it reported Ultralight as
  // 270 g HEAVIER than Recommended, which is precisely backwards.
  //
  // `manual` is absent on purpose: "your pack" has no planned mass, and a
  // 0 kg row would read as "this trip weighs nothing" rather than "not
  // planned yet".
  /* THE LIST ITSELF, AS ROWS — the picks, not only their total.
   *
   * One row per (category, layer): the engine's own cardinality
   * (`suggestSelections().pick()`), which is the count the Autofill sheet
   * quotes. `_strategyModePlanWeights` sums these rows for the weight line, and
   * the Autofill press WRITES these rows into the pack, so the number on the
   * button, the weight beside it and the rows the press adds cannot disagree
   * (user report 2026-12-01: the sheet promised "Add 19 ultralight gear rows"
   * and the press added nothing).
   *
   * `layerCls` is the layer's CSS class — what a ghost payload stores as
   * `layer` — and `tier` is the word a packed row's ✨ is read from.
   */
  /* THE SLOT'S ANSWER IS THE SIMULATOR'S ANSWER.
   *
   * The Gear Optimizer's live simulator answers a role with the user's OWN item
   * first — `hits`, the closet rows its band and activity admit — and reaches
   * for the catalogue only when the closet has nothing. The Gear Pack read
   * `strategyPlan().categories[c].suggestions`, which is the CATALOGUE. So the
   * pack listed "Down Jacket" for the role the simulator filled with the
   * user's own puffy: one trip, two answers, two projections of one plan
   * (user report 2026-12-01: "why is it showing something different than in
   * the gear optimizer live simulator … that is the root issue").
   *
   * The rule is the ENGINE's own three calls, the same ones the simulator's
   * cells make: `_satisfiesLayer` says the owned item does the layer's job,
   * `GearKit.matchForBandActivity` says this band and activity admit it, and
   * `GearKit.pickLayerItem` ranks the candidates. A second answer here would
   * be the very drift this function exists to prevent.
   */
  // IS THIS THE USER'S OWN COPY OF A ROW THIS MODE'S LIST ANSWERS?
  // `strategies` gates a CATALOGUE row to one strategy (`UL Insulated Pants`
  // is `strategies: ['ultralight']`), so that row is not this mode's answer —
  // and neither is the user's own copy of it. The closet lookup used to ignore
  // the gate, which is how a press of "Apply recommendations" wrote the
  // ultralight list: the bottom slot's pick was answered by the user's
  // `UL Insulated Pants` because they own it (user direction 2026-12-01:
  // "apply recommendations autofill should trigger the recommendations
  // (normal ones). but don't add the ultralight recommendations! that is a
  // different autofill→ultralight option"). A row with no gate belongs to
  // every mode; a name the catalogue does not know (the user's own naming, or
  // a row an import wrote) is not gated either.
  function _ownsMode(item, mode) {
    var nm = item && (item.name || item.item);
    if (!nm) return true;
    var gk = _gk();
    if (!gk || typeof gk.catalogEntryForName !== 'function') return true;
    var hit = null;
    try { hit = gk.catalogEntryForName(String(nm)); } catch (_) { hit = null; }
    // The lookup answers `{ catKey, entry }`, because a name can be shared by
    // two categories — the CATALOGUE row is the `entry` inside it.
    var entry = hit && (hit.entry || hit);
    var gate = entry && entry.strategies;
    if (!Array.isArray(gate) || !gate.length) return true;
    var want = String(mode == null ? '' : mode).trim().toLowerCase() || 'recommended';
    for (var gi = 0; gi < gate.length; gi++) {
      if (String(gate[gi]).trim().toLowerCase() === want) return true;
    }
    return false;
  }

  // One index record per closet item per paint (cleared by a gear write):
  // category, layer, engine layer role, mode ownership, match axes and the
  // cached `_satisfiesLayer` answers. A slot scan over a 500-item closet used
  // to re-run every classifier and catalogue lookup for each slot; now each
  // question is answered once per item per paint.
  function _ownedItemFacts(it) {
    var obj = (it && typeof it === 'object') ? it : null;
    var wm = obj ? _ownedFactsWeak : null;
    if (wm) {
      try { var hit = wm.get(obj); if (hit) return hit; } catch (_) {}
    }
    var catKey = _catKey(_catOfItem(it));
    var lyr = null;
    try { lyr = _layer(it); } catch (_) { lyr = null; }
    var layerKey = '';
    try {
      var gk = _gk();
      if (gk && typeof gk.layerFor === 'function') layerKey = String(gk.layerFor(it, catKey) || '').trim().toLowerCase();
    } catch (_) { layerKey = ''; }
    var nm = ((it.name || it.item || '') + ' ' + (it.category || '')).toLowerCase();
    var accRole = '';
    try {
      var _taxObj = _tax();
      if (_taxObj && typeof _taxObj.accessorySubForName === 'function') {
        accRole = String(_taxObj.accessorySubForName(nm) || '');
      }
    } catch (_) { accRole = ''; }
    var out = {
      catKey: catKey,
      layer: lyr,
      layerCls: (lyr && lyr.cls) || '',
      layerKey: layerKey,
      nm: nm,
      accRole: accRole,
      accessorySub: undefined,
      modeOwned: {},
      matchAxes: {},
      satisfies: {},
      activityMatch: {},
      bandReach: {},
      bandActivity: {}
    };
    if (wm && obj) {
      try { wm.set(obj, out); } catch (_) {}
    }
    return out;
  }
  function _itemModeOwned(facts, it, mode) {
    var m = String(mode == null ? '' : mode).trim().toLowerCase() || 'recommended';
    if (Object.prototype.hasOwnProperty.call(facts.modeOwned, m)) return facts.modeOwned[m];
    var ok = true;
    try { ok = _ownsMode(it, mode); } catch (_) { ok = true; }
    facts.modeOwned[m] = ok;
    return ok;
  }
  function _itemMatchAxes(facts, it, bandKey, actKey) {
    var gk = _gk();
    if (!gk || typeof gk.matchAxes !== 'function') return null;
    var key = String(bandKey == null ? '' : bandKey) + '|' + String(actKey == null ? '' : actKey);
    if (Object.prototype.hasOwnProperty.call(facts.matchAxes, key)) return facts.matchAxes[key];
    var ax = null;
    try { ax = gk.matchAxes(it, bandKey, actKey); } catch (_) { ax = null; }
    facts.matchAxes[key] = ax;
    return ax;
  }
  function _itemMatchForActivity(facts, it, actKey) {
    var gk = _gk();
    if (!gk || typeof gk.matchForActivity !== 'function') return true;
    var key = String(actKey == null ? '' : actKey);
    if (Object.prototype.hasOwnProperty.call(facts.activityMatch, key)) return facts.activityMatch[key];
    var ok = true;
    try { ok = gk.matchForActivity(it, actKey); } catch (_) { ok = false; }
    facts.activityMatch[key] = ok;
    return ok;
  }
  function _itemWithinBandReach(facts, it, bandKey) {
    var gk = _gk();
    if (!gk || typeof gk.withinBandReach !== 'function') return true;
    var key = String(bandKey == null ? '' : bandKey);
    if (Object.prototype.hasOwnProperty.call(facts.bandReach, key)) return facts.bandReach[key];
    var ok = true;
    try { ok = gk.withinBandReach(it, bandKey); } catch (_) { ok = true; }
    facts.bandReach[key] = ok;
    return ok;
  }
  function _itemMatchForBandActivity(facts, it, bandKey, actKey) {
    var gk = _gk();
    if (!gk || typeof gk.matchForBandActivity !== 'function') return true;
    var key = String(bandKey == null ? '' : bandKey) + '|' + String(actKey == null ? '' : actKey);
    if (Object.prototype.hasOwnProperty.call(facts.bandActivity, key)) return facts.bandActivity[key];
    var ok = true;
    try { ok = gk.matchForBandActivity(it, bandKey, actKey); } catch (_) { ok = false; }
    facts.bandActivity[key] = ok;
    return ok;
  }
  function _itemAccessorySub(facts, it) {
    if (facts.accessorySub !== undefined) return facts.accessorySub;
    var sub = '';
    try { sub = _accessorySubForName(it) || ''; } catch (_) { sub = ''; }
    facts.accessorySub = sub;
    return sub;
  }
  function _ownedRowForSlot(category, slotCls, plan, mode, slotLayer, slotRequired, accSub, loadG) {
    var gk = _gk();
    if (!gk || typeof gk.matchAxes !== 'function') return null;
    var items = [];
    try { items = _getOwnedClosetItems() || []; } catch (_) { return null; }
    if (!items.length) return null;
    var wantedCat = _catKey(category);
    var hits = [];
    var reuse = [];
    var cands = [];
    var _slotLayerKey = String(slotLayer || '').trim().toLowerCase();
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      // The ENGINE's layer classifier answers the slot too (`GearKit.layerFor`,
      // the same mapping the Optimizer's matrix uses): the pack's older name
      // test missed roles such as `poles`, so the owned Ultralight Carbon
      // Trekking Poles never answered the poles slot and Apply wrote the
      // catalogue row instead (user report 2026-12-23).
      var _itFact = _ownedItemFacts(it);
      var _itLayerKey = _itFact.layerKey;
      var _itCatKey = _itFact.catKey;
      var _engineMatch = !!(_slotLayerKey && _itLayerKey && _slotLayerKey === _itLayerKey);
      // Other has distinct roles (electronics, hygiene, other): the old broad
      // `_satisfiesLayer('other')` let any Other row answer any Other slot, so
      // one pick stood in for all three. Trust the engine's role when it
      // answers.
      if (wantedCat === 'Other' && _slotLayerKey && _itLayerKey && !_engineMatch) continue;
      if (!_engineMatch && !_itemSatisfiesLayer(_itFact, it, slotCls, plan.bandKey, category)) continue;
      // THE SECTION IS PART OF THE SLOT (user report 2026-12-06: "neck too" —
      // no Neck section in the trip). `_satisfiesLayer(it, 'accessory')` admits
      // ANY accessory, so the Neck slot took the beanie the Head slot had just
      // answered with, found it already used up, and dropped the row — the
      // optimizer's 1–4 °C row named both the beanie and the buff while the
      // pack carried only the beanie. A Head slot admits headwear, a Neck slot
      // neckwear, nothing else (the same narrower gate the missing-row
      // promotion already applies).
      if (accSub && slotCls === 'accessory' && _itemAccessorySub(_itFact, it) !== accSub) continue;
      // …AND IT MUST BE A ROW THIS MODE'S LIST CAN ANSWER AT ALL (see
      // `_ownsMode`): the user's copy of an ultralight-only row does not
      // stand in for the recommended pick.
      if (!_itemModeOwned(_itFact, it, mode)) continue;
      // A pack and a phone are filed wherever the user put them —
      // `_satisfiesLayer` already carries those two category exceptions.
      if (slotCls !== 'carry' && slotCls !== 'phone'
          && _itCatKey !== wantedCat) continue;
      cands.push(it);
      var ax = _itemMatchAxes(_itFact, it, plan.bandKey, plan.actKey);
      if (ax && ax.covers) { hits.push(it); continue; }
      // THE DASHED CHIP IS A ROW TOO. The simulator answers a REQUIRED layer
      // with the user's own item rated for the SAME band and another activity —
      // its reuse pick, drawn dashed with the ⚠️ — and only falls through to
      // the catalogue when the closet has neither. The pack stopped at the
      // in-band hit, so the same slot came out as the catalogue buy while the
      // simulator named the gear the user owns (user direction 2026-12-01:
      // "match reuse, live simulator and real, having the same conditions
      // should match what gear items are added, always!").
      if (slotRequired && ax && ax.temp && !ax.act) reuse.push(it);
    }
    // THE ONE OWNED-SLOT RULE (`GearKit.ownedSlotAnswer`) — the same answer
    // the Gear Optimizer's matrix reads. Direct hits (including an any-temp
    // wildcard) win outright; a required layer without a hit takes the
    // canonical reuse, preferring a band-matched wrong-activity item only when
    // a canonical reuse already exists; footwear refuses a warm-rated off-band
    // stretch. The pack no longer keeps its own copy of these rules.
    var answer = null;
    if (typeof gk.ownedSlotAnswer === 'function') {
      answer = gk.ownedSlotAnswer(cands, {
        tempKey: plan.bandKey, actKey: plan.actKey, mode: mode,
        required: !!slotRequired, layer: slotCls
      });
      if (!answer || !answer.item) return null;
      hits = [answer.item];
      reuse = answer.reuse ? [answer.item] : [];
    }
    var pool = hits.length ? hits : reuse;
    if (!pool.length) return null;
    // A PACK ANSWERS THE CARRY ROLE ONLY IF IT HOLDS THE TRIP (see
    // `_tripCarryLoadG`). Among the packs that do, the engine's own ranking
    // still decides. When NONE of the reader's packs does, the CLOSET has no
    // answer for the role and the catalogue's sized pick is the trip's pack (a
    // not-in-closet row the card already knows how to draw) — the same rule
    // every other slot follows, instead of keeping a pack that cannot carry the
    // trip and then red-flagging it in the advisory (user direction 2026-12-10:
    // "recommend a pack that fits").
    if (slotCls === 'carry' && loadG != null) {
      var fits = [];
      for (var fi = 0; fi < pool.length; fi++) {
        if (_packHoldsTrip(pool[fi], loadG)) fits.push(pool[fi]);
      }
      if (!fits.length) return null;
      pool = fits;
    }
    if (answer && answer.item) {
      return { item: pool[0] || answer.item, reuse: !!answer.reuse };
    }
    var picked = null;
    if (typeof gk.pickLayerItem === 'function') picked = gk.pickLayerItem(pool, mode);
    return { item: picked || pool[0], reuse: hits.length === 0 };
  }

  /* THE PLAN'S SLOT GROUPS — one entry per (category, layer[, acc section]) —
   * and the pick for one group. Extracted because TWO questions read them now:
   * the list the autofill writes (`strategyPickRows`) and the LOAD a pack has to
   * carry (`_tripCarryLoadG`). Grouping or ranking the plan differently in the
   * two would let a pack be judged against a trip other than the one it is
   * recommended for.
   *
   * HEAD AND NECK ARE SEPARATE GROUPS, not one `acc` bucket: the pick is made
   * PER GROUP, so a shared bucket chose one accessory and dropped the other — a
   * 5–8 °C trip got the beanie and no buff (user direction 2026-12-02, which
   * asks for both). */
  function _planPickGroups(plan) {
    var byLayer = {};
    var order = [];
    var catOf = {};
    var cats = (plan && plan.categories) || {};
    for (var k in cats) {
      if (!Object.prototype.hasOwnProperty.call(cats, k)) continue;
      var c = cats[k];
      if (!c || c.inShape === false) continue;
      var sugg = c.suggestions || [];
      for (var i = 0; i < sugg.length; i++) {
        var s = sugg[i];
        if (!s) continue;
        var nm = String(s.name || '');
        if (!nm) continue;
        var lk = k + '::' + (s.layer || nm);
        if (s.layer === 'acc') {
          var lSub = _accessorySubForName(s);
          if (lSub) lk += ':' + lSub;
        }
        if (!byLayer[lk]) { byLayer[lk] = []; order.push(lk); catOf[lk] = k; }
        byLayer[lk].push(s);
      }
    }
    return { order: order, byLayer: byLayer, catOf: catOf };
  }

  /* The pick for one slot group is the ENGINE's (`GearKit.pickLayerItem`), not
   * a fourth copy of the ranking. It is what the checklist, the matrix and this
   * list must agree on, so a mode's stated saving is the saving its rows
   * deliver. */
  function _pickFromGroup(group, mode) {
    var gkPick = _gk();
    if (gkPick && typeof gkPick.pickLayerItem === 'function') {
      return gkPick.pickLayerItem(group, mode);
    }
    var best = null;
    for (var gi = 0; gi < group.length; gi++) {
      if (!best || _parseGrams(group[gi].wt) < _parseGrams(best.wt)) best = group[gi];
    }
    return best;
  }

  /* WHAT THE PACK HAS TO HOLD (user report 2026-12-10: the engine badged an
   * 8 L / 2 kg pack ✨ Recommended for a trip carrying 3.66 kg and then the
   * advisory said it was over its comfort load).
   *
   * The carry answer was chosen from what the closet HOLDS, never from what the
   * trip weighs: an owned pack satisfied the `carry` layer however small it was,
   * so the engine recommended a pack that cannot carry the trip and the advisory
   * red-flagged its own recommendation. A pack is judged here against EVERYTHING
   * it must hold — the plan's gear plus the hydration & nutrition the trip eats
   * and drinks (`GearKit.consumableLoad`, the same model the strategy menu's
   * total is built from) — because water and food ride in the bag too.
   *
   * Absent measurement = no claim: a pack that states no comfort load and no
   * capacity keeps the old answer rather than being trusted or rejected on a
   * number nobody has. `null` also answers "unknown trip" (no plan). */
  var _tripCarryLoadCache = {};
  var _tripCarryLoadCacheN = 0;
  function _tripCarryLoadG(mode, plan, wxCtx, draft) {
    if (!plan || !plan.categories) return null;
    var m = String(mode || '').toLowerCase().trim() || 'recommended';
    var gk = _gk();
    var facts = null;
    try { facts = _tripShapeFacts(draft); } catch (_) { facts = null; }
    var days = null;
    try { days = _tripForecastDayCount(draft) || null; } catch (_) { days = null; }
    // The CREW rides in the key because it decides whether Companion gear is on
    // the trip at all (`_isCategoryAllowed`), and that changes the load.
    var crew = '';
    try { crew = String((draft && draft.crew) || ''); } catch (_) { crew = ''; }
    var ck = [plan.bandKey || plan.band || '', plan.actKey || '',
      (facts && facts.shape) || '', days == null ? '' : days, m, crew].join('|');
    if (Object.prototype.hasOwnProperty.call(_tripCarryLoadCache, ck)) return _tripCarryLoadCache[ck];
    var groups = _planPickGroups(plan);
    var gearG = 0;
    for (var i = 0; i < groups.order.length; i++) {
      var key = groups.order[i];
      var first = (groups.byLayer[key] || [])[0] || {};
      // A CATEGORY THIS TRIP DOES NOT CARRY WEIGHS NOTHING. The same gate the
      // list itself applies (`_isCategoryAllowed` — Companion gear without a pet
      // on the trip, the shape-excluded categories), so a load is not inflated by
      // rows the autofill would refuse to write.
      try {
        if (!_isCategoryAllowed(groups.catOf[key], draft)) continue;
      } catch (_) { /* an unreadable draft keeps the catalogue's answer */ }
      var cls = ((SUG_LAYER_MAP[first.layer] || {}).cls) || '';
      // The pack is what CARRIES this load, not part of it: its own weight is
      // added for the pack being judged (`_packHoldsTrip`), so the candidate's
      // size is not compared against a load that assumed a different pack.
      if (cls === 'carry') continue;
      var pick = _pickFromGroup(groups.byLayer[key], m);
      if (!pick) continue;
      gearG += _parseGrams(pick.wt);
    }
    var consumG = 0;
    try {
      if (gk && typeof gk.consumableLoad === 'function') {
        var load = gk.consumableLoad({
          tempKey: plan.bandKey || plan.band || '',
          shape: (facts && facts.shape) || '',
          days: days
        });
        if (load && isFinite(load.totalG)) consumG = load.totalG;
      }
    } catch (_) { consumG = 0; }
    var total = gearG + consumG;
    var out = total > 0 ? Math.round(total) : null;
    if (_tripCarryLoadCacheN >= 40) { _tripCarryLoadCache = {}; _tripCarryLoadCacheN = 0; }
    _tripCarryLoadCache[ck] = out;
    _tripCarryLoadCacheN++;
    return out;
  }

  /* What a pack STATES it carries well — its comfort load, and nothing else.
   *
   * NOT its volume: litres are space, not a weight limit, and the advisory's
   * red "Over comfort load" verdict is gated on this same stated figure. Deriving
   * a limit from capacity (the 100 g/L base-weight convention) judged every
   * 20–25 L daypack too small for a normal day trip and stripped the ✨ off packs
   * whose maker gave no figure at all — a claim the app cannot back. No stated
   * comfort load means no judgement, exactly like the advisory. */
  function _packLoadG(pack) {
    if (!pack) return null;
    var stated = Number(pack.comfortWeightG);
    if (pack.comfortWeightG != null && pack.comfortWeightG !== '' && isFinite(stated) && stated > 0) return Math.round(stated);
    return null;
  }

  /* …AND ITS OWN WEIGHT IS PART OF WHAT IT CARRIES. */
  function _packHoldsTrip(pack, loadG) {
    if (loadG == null || !(loadG > 0)) return true;
    var cap = _packLoadG(pack);
    if (cap == null) return true;
    var own = _parseGrams(pack && (pack.wt != null ? pack.wt : pack.weight));
    return cap >= loadG + own;
  }

  function strategyPickRows(mode, wxCtx, draft) {
    // The caller that only has a mode (the Autofill press) reads the same
    // conditions the sheet it was pressed in read — a pick made from a null
    // forecast would be a different list from the one the button counted.
    if (!draft) { try { draft = _readDraft(); } catch (_) {} }
    // …AND THE WEATHER IS RESOLVED WITH THAT DRAFT. `_getWeather()` alone
    // returned a context whose `tripTempKnown` is false (the trip's design
    // temps live on the draft), so `_tripPlan` fell back to its default band:
    // a 6 °C trip's press planned the 12–15 °C list — Sun Hoody and Sun Hat —
    // while the card's gap scan, which does pass the draft, asked for the
    // beanie and the buff (user direction 2026-12-02: head and neck gear
    // through 5–8 °C).
    if (!wxCtx) { try { wxCtx = _getWeather(draft); } catch (_) { try { wxCtx = _getWeather(); } catch (_) {} } }
    var plan = _tripPlan(wxCtx, draft, mode);
    if (!plan || !plan.categories) return null;
    // ONE pick per (category, layer) — the cardinality the engine's own
    // `suggestSelections().pick()` applies, because a category's `suggestions`
    // array lists every CANDIDATE for its layers (Softshell, UL Softshell AND
    // Rain Shell all appear under Clothing). Summing the array counted
    // alternatives the pack never carries, and measured Ultralight 270 g
    // HEAVIER than Recommended on a 2–9 °C rainy overnight — precisely
    // backwards.
    //
    // The per-mode rule is the engine's: `ultralight` takes the LIGHTEST entry
    // in the layer, every other mode takes the `recommended: true` entry
    // (falling back to the lightest when a layer flags none). Re-deriving that
    // ranking here would be a second opinion the checklist could contradict.
    var groups = _planPickGroups(plan);
    var byLayer = groups.byLayer;
    var layerOrder = groups.order;
    var layerCat = groups.catOf;
    var pickFor = function (group) { return _pickFromGroup(group, mode); };
    // What this trip's pack has to hold, resolved ONCE for the slot pass below.
    var carryLoadG = null;
    try { carryLoadG = _tripCarryLoadG(mode, plan, wxCtx, draft); } catch (_) { carryLoadG = null; }
    var seen = {};
    var rows = [];
    // ONE LIST ANSWERS A SLOT ONCE — the SLOT is the layer class the pack draws
    // a row for, not the engine's finer (category, layer) key.
    //
    // The engine splits one worn slot into several layer names — `active` and
    // `wind` both render under "Active Layer", `bottom` and `bottomUL` under
    // "Bottoms" — so keying the dedupe on `k + '::' + layer` still returned
    // TWO picks for one slot whenever the closet offered both (Merino Base Layer
    // + Windshirt, Insulated Pants + UL Insulated Pants, Trail Running Shoes +
    // UL Storm Boots), and the autofill press wrote both (user report
    // 2026-12-01, against an EMPTY checklist: "in the live simulator it is
    // correct … still happening").
    //
    // The engine ranks the alternatives within a layer class, so the FIRST pick
    // for a slot is the one the simulator draws and the rest are the candidates
    // it weighed. Keeping them all is what made the sheet's count, the drawn
    // rows and the rows the press wrote three different numbers.
    var seenSlot = {};
    for (var li = 0; li < layerOrder.length; li++) {
      var layerKey = layerOrder[li];
      var pick = pickFor(byLayer[layerKey]);
      if (!pick) continue;
      var pnm = String(pick.name || '');
      if (!pnm || seen[pnm]) continue;
      var pLayerCls = ((SUG_LAYER_MAP[pick.layer] || {}).cls) || '';
      /* THE SLOT IS A ROW, AND A ROW LIVES IN A CATEGORY (user report
         2026-12-10: "still not adding here the bottoms subcategory item" — Sleep
         listed a Top, a Bag, a Pad and an Accessory but Bottoms stayed an empty
         "✚ Bottoms" chip). Keyed on the layer CLASS alone, `bottom` is ONE slot
         for the whole pack while two categories draw it: Clothing › Bottoms and
         Sleep › Bottoms. The Clothing row claimed it first, so the pack dropped
         the required Sleep bottom (the ladder asks for sleep `top` AND `bottom`
         through 4 °C) and the night's legs went unpacked. Class-based dedupe is
         what answers one slot ONCE inside a category (`active` + `wind` are the
         one Active Layer row) — it was never a licence to merge two groups. */
      var pSlotCat = String(layerCat[layerKey] || '');
      var pSlot = pSlotCat + '::' + (pLayerCls || String(pick.layer || ''));
      // HEAD AND NECK ARE TWO ROLES, not one `acc` slot. The pack files them
      // under Clothing › Head and Clothing › Neck, and the catalogue names one
      // item for each at the cold bands — so a single slot answered the layer
      // once and dropped the other row: a 5–8 °C trip listed the beanie with no
      // buff beside it, while the gap scan drew both (user direction
      // 2026-12-02: "recommend neck and head gear items for under 5-8º degrees
      // (including that range too)"). The slot is the SECTION when the row names
      // one, exactly as `selectStrategyItems` already keys accessories.
      if (pLayerCls === 'acc' || pLayerCls === 'accessory') {
        var pAccSub = _accessorySubForName(pick);
        if (pAccSub) pSlot = pSlotCat + '::' + pLayerCls + ':' + pAccSub;
      }
      if (seenSlot[pSlot]) continue;
      // …AND THE ANSWER IS THE SIMULATOR'S: the user's own item for this slot
      // — in band first, then the simulator's off-activity reuse for a required
      // layer — else the catalogue row. See `_ownedRowForSlot`.
      var slotCatKey = layerCat[layerKey] || '';
      var slotReq = false;
      try {
        var slotPlan = plan.categories[slotCatKey] || null;
        // The plan's `required` is the requirement SPEC (`{ req, anyOf, … }`),
        // not a bare list — reading it as an array silently answered "not
        // required" for every layer, so no reuse could ever be admitted.
        var slotReqList = slotPlan ? slotPlan.required : null;
        if (slotReqList && !Array.isArray(slotReqList)) slotReqList = slotReqList.req || [];
        slotReq = Array.isArray(slotReqList) && slotReqList.indexOf(pick.layer) !== -1;
      } catch (_) { slotReq = false; }
      var ownedRow = _ownedRowForSlot(slotCatKey, pLayerCls, plan, mode, pick.layer, slotReq, pAccSub || '', carryLoadG);
      var ownedIt = ownedRow ? ownedRow.item : null;
      var ownedName = ownedIt ? String(ownedIt.name || ownedIt.item || '') : '';
      if (ownedName && seen[ownedName]) continue;
      seenSlot[pSlot] = true;
      seen[ownedName || pnm] = true;
      var rowWt = _parseGrams(pick.wt);
      if (ownedIt) {
        var ownedWt = ownedIt.wt != null ? ownedIt.wt : ownedIt.weight;
        if (ownedWt != null && ownedWt !== '') rowWt = _parseGrams(ownedWt);
      }
      rows.push({
        name: ownedName || pnm,
        // The category the pick was suggested under, which is the row's home.
        cat: layerCat[layerKey] || '',
        // The SLOT's layer, even when the user's own row answers it: the item
        // is doing this layer's job, so the ghost it writes belongs here.
        layer: pick.layer || '',
        layerCls: pLayerCls,
        wt: rowWt,
        // The slot is the LIST's slot, not the catalogue's: whether this trip
        // requires the role is the plan's answer, so an owned answer keeps the
        // same requirement statement the catalogue answer would have had.
        must: pick.must === true || pick.required === true,
        // The ✨ vocabulary (`_wearsRecMark`), not a third word: a pick the
        // engine flags as the recommendation keeps RECOMMENDED, and one it
        // chose only for being the lightest is the list's OPTIONAL tier.
        tier: (ownedIt || pick.recommended === true) ? 'recommended' : 'optional',
        // The simulator's reuse is a pick that may underperform, so the row is
        // marked: the ⚠️ the card paints is read from this (`gearPackRowFit`
        // re-derives the axes from the item the row names).
        reuse: !!(ownedRow && ownedRow.reuse),
        owned: !!ownedIt
      });
    }
    // OWNED GEAR OUTSIDE THE CATALOGUE PLAN — the Optimizer's simulated pack
    // walks every owned row of every in-shape category (one per category+layer)
    // while this list used to read only the plan's suggestion slots, so the
    // Optimizer packed Companion, cookware, kit and Other rows Apply never
    // added (user report 2026-12-23: "same conditions, same activity, same
    // strategy … you are not respecting the 1 source of truth"). Mirror the
    // Optimizer: group owned items by the engine's layer classifier and add the
    // one owned answer for each slot the plan did not already answer.
    var ownedAll = [];
    try { ownedAll = _getOwnedClosetItems() || []; } catch (_) { ownedAll = []; }
    var checklistOnTrip = {};
    try {
      var rawCl = _gearGet('td_gear_checklist');
      var clMap = rawCl ? (typeof rawCl === 'string' ? JSON.parse(rawCl) : rawCl) : {};
      for (var clk in clMap) {
        if (Object.prototype.hasOwnProperty.call(clMap, clk)) checklistOnTrip[_normGearName(clk)] = true;
      }
    } catch (_) { checklistOnTrip = {}; }
    var gkOwned = _gk();
    var ownedBySlot = {};
    for (var oi = 0; oi < ownedAll.length; oi++) {
      var oit = ownedAll[oi];
      if (!oit) continue;
      var ocat = _catKey(_catOfItem(oit));
      var oplanCat = plan.categories[ocat] || null;
      if (!oplanCat || oplanCat.inShape === false) continue;
      if (!_isCategoryAllowed(ocat, draft)) continue;
      if (!_ownsMode(oit, mode)) continue;
      var olayer = '';
      try { if (gkOwned && typeof gkOwned.layerFor === 'function') olayer = gkOwned.layerFor(oit, ocat); } catch (_) { olayer = ''; }
      if (!olayer) continue;
      var olayerKey = String(olayer).trim().toLowerCase();
      // Backpack only answers its own roles (the pack, the liner, the cover):
      // a belt or pouch filed Backpack>Other is an optional card row, not a
      // recommendation the autofill should add.
      if (ocat === 'Backpack' && olayerKey !== 'carry' && olayerKey !== 'liner' && olayerKey !== 'cover') continue;
      var osub = (ocat === 'Clothing' && olayerKey === 'acc') ? (_accessorySubForName(oit) || 'Head') : '';
      var okey = ocat + '::' + olayerKey + (osub ? ':' + osub : '');
      if (!ownedBySlot[okey]) ownedBySlot[okey] = { cat: ocat, layer: olayerKey, sub: osub, items: [] };
      ownedBySlot[okey].items.push(oit);
    }
    var answeredOwnedSlot = {};
    for (var ar = 0; ar < rows.length; ar++) {
      var arow = rows[ar];
      if (!arow) continue;
      var acat = _catKey(arow.cat);
      var al = String(arow.layer || '').trim().toLowerCase();
      if (!al) continue;
      var asub = (acat === 'Clothing' && al === 'acc') ? (_accessorySubForName({ name: arow.name }) || 'Head') : '';
      answeredOwnedSlot[acat + '::' + al + (asub ? ':' + asub : '')] = true;
    }
    var ownedSlotKeys = Object.keys(ownedBySlot);
    for (var sk = 0; sk < ownedSlotKeys.length; sk++) {
      var skey = ownedSlotKeys[sk];
      var oslot = ownedBySlot[skey];
      if (answeredOwnedSlot[skey]) continue;
      var oslotDup = false;
      for (var osr = 0; osr < rows.length; osr++) {
        var orow = rows[osr];
        if (!orow) continue;
        if (_catKey(orow.cat) !== oslot.cat) continue;
        if (String(orow.layer || '').trim().toLowerCase() !== oslot.layer) continue;
        if (oslot.sub && _accessorySubForName({ name: orow.name }) !== oslot.sub) continue;
        oslotDup = true; break;
      }
      if (oslotDup) continue;
      var ocands = oslot.items;
      if (oslot.layer === 'carry' && carryLoadG != null) {
        var ofits = [];
        for (var ofi = 0; ofi < ocands.length; ofi++) {
          if (_packHoldsTrip(ocands[ofi], carryLoadG)) ofits.push(ocands[ofi]);
        }
        if (ofits.length) ocands = ofits;
      }
      var oreqList = [];
      var ospec = oplanCat ? oplanCat.required : null;
      if (Array.isArray(ospec)) {
        for (var ori = 0; ori < ospec.length; ori++) oreqList.push(String(ospec[ori] || '').trim().toLowerCase());
      } else if (ospec) {
        var oreqArr = ospec.req || [];
        for (var orj = 0; orj < oreqArr.length; orj++) oreqList.push(String(oreqArr[orj] || '').trim().toLowerCase());
        var oany = ospec.anyOf || [];
        for (var org = 0; org < oany.length; org++) {
          var ogrp = oany[org] || [];
          for (var ork = 0; ork < ogrp.length; ork++) oreqList.push(String(ogrp[ork] || '').trim().toLowerCase());
        }
      }
      var orequired = oreqList.indexOf(oslot.layer) !== -1;
      var oans = null;
      try {
        if (gkOwned && typeof gkOwned.ownedSlotAnswer === 'function') {
          oans = gkOwned.ownedSlotAnswer(ocands, {
            tempKey: plan.bandKey, actKey: plan.actKey, mode: mode,
            required: orequired, layer: oslot.layer
          });
        }
      } catch (_) { oans = null; }
      if (!oans || !oans.item) continue;
      var opick = oans.item;
      var oname = String(opick.name || opick.item || '');
      if (!oname || seen[oname]) continue;
      if (checklistOnTrip[_normGearName(oname)]) continue;
      seen[oname] = true;
      seenSlot[oslot.cat + '::' + oslot.layer] = true;
      var ocls = '';
      try {
        var osp = SUG_LAYER_MAP[oslot.layer];
        if (osp) ocls = osp.cls;
      } catch (_) { ocls = ''; }
      if (!ocls) { try { ocls = _layer(opick).cls || ''; } catch (_) { ocls = ''; } }
      var owt = opick.wt != null ? opick.wt : opick.weight;
      rows.push({
        name: oname,
        cat: oslot.cat,
        layer: oslot.layer,
        layerCls: ocls,
        wt: _parseGrams(owt),
        must: orequired,
        tier: 'recommended',
        reuse: !!oans.reuse,
        owned: true
      });
    }
    // EVERY ACCESSORY SECTION THE CATALOGUE NAMES FOR THIS TRIP GETS ITS ROW
    // (user report 2026-12-14: "still having issues, the NECK item is not
    // added" — a running 0–8 °C trip's list carried two hats and no buff).
    // `_planPickGroups` splits the accessory layer by filing section and
    // `_ownedRowForSlot` narrows an owned answer to the section it belongs to,
    // but the slot dedupe above answers a slot ONCE: when the head row lands
    // first, the neck section's row can go with it and nothing puts it back.
    // This pass reads the sections the catalogue names and restores any that
    // has no row, so a Head row never stands in for a Neck answer.
    var accWanted = [];
    for (var wi = 0; wi < layerOrder.length; wi++) {
      var wGroup = byLayer[layerOrder[wi]] || [];
      for (var wj = 0; wj < wGroup.length; wj++) {
        var wSug = wGroup[wj];
        if (!wSug || wSug.layer !== 'acc') continue;
        var wSec = _accessorySubForName(wSug);
        if (!wSec) continue;
        var wKnown = false;
        for (var wk = 0; wk < accWanted.length; wk++) {
          if (accWanted[wk].sec === wSec) { wKnown = true; break; }
        }
        if (!wKnown) accWanted.push({ sec: wSec, sug: wSug, cat: layerCat[layerOrder[wi]] || '' });
      }
    }
    for (var wa = 0; wa < accWanted.length; wa++) {
      var want = accWanted[wa];
      var wAnswered = false;
      for (var wr = 0; wr < rows.length; wr++) {
        if (!rows[wr] || rows[wr].layerCls !== 'accessory') continue;
        if (_accessorySubForName({ name: rows[wr].name }) === want.sec) { wAnswered = true; break; }
      }
      if (wAnswered) continue;
      if (seen[want.sug.name]) continue;
      var wPick = pickFor([want.sug]) || want.sug;
      seen[want.sug.name] = true;
      rows.push({
        name: wPick.name,
        cat: want.cat,
        layer: wPick.layer || 'acc',
        layerCls: 'accessory',
        wt: _parseGrams(wPick.wt),
        must: wPick.must === true || wPick.required === true,
        tier: wPick.recommended === true ? 'recommended' : 'optional',
        reuse: false,
        owned: false
      });
    }
    return rows;
  }

  function _strategyModePlanWeights(mode, wxCtx, draft, consumG) {
    var rows = strategyPickRows(mode, wxCtx, draft);
    if (!rows) return null;
    var carryG = 0;
    for (var i = 0; i < rows.length; i++) carryG += rows[i].wt;
    return {
      mode: mode,
      carryG: carryG,
      consumG: Number(consumG) || 0,
      totalG: carryG + (Number(consumG) || 0),
      items: rows.length
    };
  }

  /**
   * WHERE THE PACK CAN BE LIGHTER WITHOUT LOSING A JOB — the advice card's
   * swap list, and the half of "advice" the card was missing entirely.
   *
   * The card only ever offered what the trip was MISSING. On a checklist the
   * plan had already filled that list is empty, so the card's answer to a
   * 4-item pack was "pack them all" — advice that arrives after the decision it
   * was supposed to inform (user report: "it seems to wait for me to pack stuff
   * before giving me advice … in manual mode it is not suggesting anything").
   *
   * A swap is a fact about the pack the user HOLDS: for each row, is there an
   * item in the closet that does the same layer's job at a meaningfully lower
   * weight? The layer decision is the module's own (`_layer` + `_satisfiesLayer`),
   * the alternative scan is `_bestAltForLayer` (the same one the pack's lighter-
   * pick hint uses), and the exclusion set is every name already packed — so the
   * scan can never propose the item itself, nor one that is already in the pack.
   *
   * `minSave` keeps the list worth reading: a 3 g "swap" is noise, and a card
   * that lists it teaches the user to ignore the card.
   *
   * @param {{minSave?: number}} [opts]
   * @returns {Array<{name, wt, to, toWt, savesG, cat, layer}>} heaviest saving first.
   */
  function gearPackLighterSwaps(opts) {
    var out = [];
    var minSave = Number(opts && opts.minSave) || 50;
    // ── FIT, per swap ─────────────────────────────────────────────────────
    // A swap is decided on LAYER and WEIGHT, so the lighter item can be rated
    // for another band or another activity: "lighter, but not best for the
    // temperature / your activity" is a fact the saving alone leaves out (user
    // request: "add a warning if the elements shown may not fit the trip or if
    // they are risky"). The verdict is not a second opinion — it is the engine's
    // own band × activity pair (`_tripPlan`) reduced by `GearKit.matchAxes`, the
    // same call `gearPackRowFit` badges checklist rows with. `null` when either
    // side is unavailable: no measurement, no claim.
    var fitPlan = null;
    var fitGk = _gk();
    try {
      if (fitGk && typeof fitGk.matchAxes === 'function') {
        var fitWx = null;
        try { fitWx = _getWeather(); } catch (_) { fitWx = null; }
        var fitDraft = null;
        try { fitDraft = _readDraft(); } catch (_) { fitDraft = null; }
        fitPlan = _tripPlan(fitWx, fitDraft);
        if (!fitPlan || !fitPlan.bandKey || !fitPlan.actKey) fitPlan = null;
      }
    } catch (_) { fitPlan = null; }
    try {
      var owned = _getOwnedClosetItems() || [];
      // A packed checklist key is NORMALIZED, not a display name: "fleecegridjacket"
      // and "dogcollapsiblebowl" are what `_normGearName` makes of them (user
      // report: the Lighter-swaps rows read "fleecegridjacket"). The swap card
      // prints `name`, so the synthetic row below is given the OWNED item's own
      // spelling when the closet can vouch for it, and keeps the raw key in
      // `_name` for every weight/key read.
      var ownedByNorm = {};
      for (var _on = 0; _on < owned.length; _on++) {
        var _onName = owned[_on] && (owned[_on].name || owned[_on].item);
        if (_onName) ownedByNorm[_normGearName(_onName)] = _onName;
      }
      var packed = _getPackedState() || {};
      var present = _checklistPresentSet(packed);
      var rows = [];
      try { rows = _planGearItems() || []; } catch (_) { rows = []; }
      rows = rows.slice();
      var names = Object.keys(present || {});
      for (var j = 0; j < names.length; j++) {
        var already = false;
        var norm = _normGearName(names[j]);
        for (var p = 0; p < rows.length; p++) {
          var rn = rows[p] && (rows[p].name || rows[p]._name || rows[p].item) || '';
          if (rn && _normGearName(rn) === norm) { already = true; break; }
        }
        if (!already) {
          // A packed row the plan does not list is still a REAL item: the closet
          // knows its category, sub and weight, and the swap scan needs all
          // three to decide what does the same job. Omitting them left the row
          // classifiable only by its name, which is how a footwear row ended up
          // in the generic `accessory` bucket.
          var _ownedMatch = null;
          for (var _om = 0; _om < owned.length; _om++) {
            var _omName = owned[_om] && (owned[_om].name || owned[_om].item);
            if (_omName && _normGearName(_omName) === norm) { _ownedMatch = owned[_om]; break; }
          }
          rows.push({
            name: (_ownedMatch && (_ownedMatch.name || _ownedMatch.item)) || names[j],
            _name: names[j],
            category: (_ownedMatch && (_ownedMatch.category || _ownedMatch.categoryType)) || '',
            subcategory: (_ownedMatch && (_ownedMatch.subcategory || _ownedMatch.subCategory || _ownedMatch.layer)) || '',
            weight: _ownedMatch ? _ownedMatch.weight : undefined,
          });
        }
      }
      // ── THE ROWS THE LIST IS SHOWING, not only the ones already handled ────
      // (user request: "do not wait for the user to pack for showing those swap
      // suggestions. as soon as it is in the gear checklist we could make
      // suggestions … so the user doesn't take in and off elements"). The
      // published subject is the LIST's own output, so a row the render drew is
      // advised while the user is still deciding — the only moment advice can
      // change anything. `_planGearItems` alone was not enough: it is the
      // engine's LAST RESULT and is empty on a fresh trip, which is how the card
      // came to answer only after the first tick.
      var drawnRows = [];
      try { drawnRows = gearPackDrawnSubjectRows() || []; } catch (_) { drawnRows = []; }
      // WHAT THE LIST DREW IS ON THE LIST. A drawn row IS a checklist row — the
      // widget publishes the rows it painted — so it counts as present for the
      // swap-source guard below even when the stored map has not been read yet.
      // A GAP-FILL ROW IS DRAWN BUT NOT ON THE CHECKLIST (user report
      // 2026-12-14: the card offered to swap "Daypack 20–25 L" while the
      // checklist held a different backpack). The widget tags those rows
      // `_gapFill`; they count in the pack's subject, never as a swap source.
      var drawnNames = {};
      for (var drN = 0; drN < drawnRows.length; drN++) {
        if (drawnRows[drN] && drawnRows[drN]._gapFill) continue;
        var drnName = drawnRows[drN] && (drawnRows[drN]._name || drawnRows[drN].name || drawnRows[drN].item);
        if (drnName) drawnNames[_normGearName(drnName)] = true;
      }
      for (var drI = 0; drI < drawnRows.length; drI++) {
        var dr = drawnRows[drI];
        if (!dr || dr._gapFill) continue;
        var drName = dr._name || dr.name || dr.item || '';
        if (!drName) continue;
        // A PLAN row is an AMOUNT, not a gear choice: the meal planner owns its
        // quantity and the row offers no Swap for the same reason, so adding one
        // here would be advice the list itself refuses to take.
        if (gearPackIsPlanRow(drName)) continue;
        var drAlready = false;
        for (var da = 0; da < rows.length; da++) {
          var daName = rows[da] && (rows[da].name || rows[da]._name || rows[da].item) || '';
          if (daName && _normGearName(daName) === _normGearName(drName)) { drAlready = true; break; }
        }
        if (!drAlready) rows.push(dr);
      }
      // PACKED and PRESENT are different questions, and a swap states both: a
      // row the user ADDED but has not ticked is advice they can still act on,
      // and the write below preserves the tick rather than packing for them.
      var packedKeys = _packedKeySet(packed);
      var exclude = {};
      for (var pk in packedKeys) {
        if (Object.prototype.hasOwnProperty.call(packedKeys, pk)) exclude[pk] = true;
      }
      for (var x = 0; x < names.length; x++) exclude[names[x]] = true;
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        if (!row) continue;
        var name = row.name || row._name || row.item || '';
        if (!name) continue;
        // A CONSUMABLE IS NOT A SWAP (user report: "very bad gear item swap …
        // trying to change water for a dog collapsible bowl"). A plan row's
        // weight is an AMOUNT the planner owns ("Pet Water 0.1L", a meal's
        // servings), so the lighter item that covers its layer is not a lighter
        // version of it — swapping the water for a bowl saves 65 g and loses the
        // water. Gear choices only.
        var swapCountsAs = '';
        try { swapCountsAs = String(_rowCountsAs(row) || ''); } catch (_) { swapCountsAs = ''; }
        if (swapCountsAs === 'consumable') continue;
        if (String(row.weightType || '').toLowerCase() === 'consumable') continue;
        // …and a row the plan WROTE is never a swap source, whatever its weight
        // type says: the planner owns that row and the list itself offers it no
        // Swap action.
        try { if (gearPackIsPlanRow(name)) continue; } catch (_) {}
        // THE ROW HAS TO BE ON THE LIST (user report 2026-12-13: "if that element
        // is not even in my gear checklist we shouldn't suggest to swap some
        // item (a swap for B) if A wasn't even added in the gear checklist").
        // The scan reads the ENGINE's last result, which names every row the
        // trip asks for — added or not — so it offered to replace a Bike Multitool
        // nobody had put on the list, and to swap a bag for a toothbrush. A swap
        // is advice about a row the reader PUT THERE: the alternative replaces a
        // slot, and a slot that was never on the list is not there to replace.
        // A row the list DREW is on the list (the widget publishes what it
        // painted), so it is a source even before the stored map is read.
        if (!_packedKeyHas(present, name) && !drawnNames[_normGearName(name)]) continue;
        var layer = null;
        try { layer = row._layer && row._layer.cls ? row._layer : _layer(row); } catch (_) { layer = null; }
        var cls = layer && layer.cls;
        if (!cls) continue;
        var wt = Number(gearRowWeight ? gearRowWeight(row) : 0) || Number(row.wt || row.weight || 0) || 0;
        if (!(wt > 0)) continue;
        var alt = _bestAltForLayer(owned, cls, exclude);
        if (!alt || !(Number(alt.wt) > 0)) continue;
        // SAME JOB, OR IT IS NOT A SWAP (user report: the card offered "UL Trail
        // Runners → Cycling Beanie" — footwear for a hat). `_satisfiesLayer`
        // answers "could this cover that requirement at all", which is the right
        // question for a MISSING-slot hint and the wrong one here: its generic
        // `accessory` fallback lets any unclassified item satisfy any
        // unclassified row. A swap keeps the ROLE, so the alternative must
        // resolve to the same layer class, the same canonical category, and the
        // same sub-caption when both carry one.
        var altRow = null;
        for (var ao = 0; ao < owned.length; ao++) {
          var aoName = owned[ao] && (owned[ao].name || owned[ao].item);
          if (aoName && _normGearName(aoName) === _normGearName(alt.name)) { altRow = owned[ao]; break; }
        }
        if (!altRow) continue;
        var altLayer = null;
        try { altLayer = _layer(altRow); } catch (_) { altLayer = null; }
        if (!altLayer || altLayer.cls !== cls) continue;
        // …and the two items' OWN FIELDS have to agree as well. `cls` above is
        // read from the ROW, and a row may carry a preset `_layer` that came
        // with the plan or a packet — a preset is a claim, not the item's
        // statement. Recomputing both sides from the fields a reader can see
        // (name, category, subcategory) is what makes "this is wrong for sure"
        // impossible: a Clothing>Active Layer top and a Clothing>Gloves pick
        // can never pass, whatever the preset said (user report 2026-12-13).
        try {
          var freshRowLayer = _layer({
            name: name,
            category: row._displayCategory || row.category || '',
            subcategory: row.subcategory || row.subCategory || row.sub_category || ''
          });
          var freshAltLayer = _layer({
            name: altRow.name || altRow.item || '',
            category: altRow.category || altRow._displayCategory || '',
            subcategory: altRow.subcategory || altRow.subCategory || altRow.sub_category || ''
          });
          if (freshRowLayer && freshAltLayer && freshRowLayer.cls && freshAltLayer.cls
            && freshRowLayer.cls !== freshAltLayer.cls) continue;
        } catch (_) { /* unclassifiable fields never invent a pair */ }
        var rowCat = _catKey(row._displayCategory || row.category || '');
        var altCat = _catKey(altRow.category || altRow._displayCategory || altRow.categoryType || '');
        if (String(rowCat) !== String(altCat)) continue;
        // …and the ROLE's subcategory, read through the fallback above so a
        // bare or missing sub can no longer make two different roles compare
        // as equal (see `_swapRoleSub`).
        var rowSubKey = _swapRoleSub(row, cls);
        var altSubKey = _swapRoleSub(altRow, altLayer.cls);
        if (rowSubKey && altSubKey && rowSubKey !== altSubKey) continue;
        // Nothing in common justifies the pair: both sitting in the same
        // "Other" fallback is not a shared job.
        if (!rowSubKey && !altSubKey && (!rowCat || String(rowCat) === 'Other')) continue;
        var save = wt - Number(alt.wt);
        if (save < minSave) continue;
        // WHAT THE SAVING COSTS, on each axis of this trip. A warning is only
        // raised for an axis the ROW IT DISPLACES already passed: a row that
        // fails the band has no fit to trade, so replacing it is "same fit, less
        // weight" and blaming the band on the swap would be a false report.
        var risk = null;
        if (fitPlan) {
          var axTo = null;
          var axFrom = null;
          try {
            axTo = fitGk.matchAxes(altRow, fitPlan.bandKey, fitPlan.actKey);
            // The DISPLACED side is read from its CLOSET record, not from the
            // checklist row: a plan/drawn row carries the name and weight but
            // not `bestForTemp`/`bestForActivity`, so `matchAxes` on it sees
            // 'any' and claims the row fits every band — which made an already
            // off-band parka look like it had fit to lose. The row is the
            // fallback only where no closet record exists.
            var srcRow = null;
            for (var so = 0; so < owned.length; so++) {
              var soName = owned[so] && (owned[so].name || owned[so].item);
              if (soName && _normGearName(soName) === _normGearName(name)) { srcRow = owned[so]; break; }
            }
            axFrom = fitGk.matchAxes(srcRow || row, fitPlan.bandKey, fitPlan.actKey);
          } catch (_) { axTo = null; axFrom = null; }
          var offTemp = !!(axTo && axFrom && !axTo.temp && axFrom.temp);
          var offAct = !!(axTo && axFrom && !axTo.act && axFrom.act);
          if (offTemp || offAct) {
            risk = {
              temp: offTemp,
              act: offAct,
              // The two readings the sentence needs, from the same owners the
              // rest of the module labels a band with.
              tripTemp: _tempRangeLabel([fitPlan.bandKey]),
              itemTemp: _tempRangeLabel(_itemTempKeys(altRow)),
              actKey: String(fitPlan.actKey || '')
            };
          }
        }
        out.push({
          name: name, wt: wt, to: alt.name, toWt: Number(alt.wt), savesG: save,
          cat: row._displayCategory || row.category || '', layer: cls,
          // Is this row ON the checklist, and is it TICKED? The write keeps
          // both, so a suggestion about a row the user has not packed cannot
          // pack its replacement behind their back.
          present: !!_packedKeyHas(present, name),
          packed: !!_packedKeyHas(packedKeys, name),
          // {temp, act, tripTemp, itemTemp, actKey} when the lighter pick is
          // off this trip's band or activity, otherwise null.
          risk: risk
        });
      }
    } catch (_) { return []; }
    // ONE ANSWER PER TARGET. Two rows cannot both become the same item, so the
    // pair that saves the most keeps the slot: listing both proposed a pair of
    // swaps that could not both happen.
    var byTarget = {};
    var kept = [];
    for (var ki = 0; ki < out.length; ki++) {
      var cand = out[ki];
      var tKey = _normGearName(cand.to);
      if (!tKey) continue;
      if (byTarget[tKey] === undefined) {
        byTarget[tKey] = kept.length;
        kept.push(cand);
        continue;
      }
      if (cand.savesG > kept[byTarget[tKey]].savesG) kept[byTarget[tKey]] = cand;
    }
    out = kept;
    out.sort(function (a, b) { return b.savesG - a.savesG; });
    return out;
  }

  /**
   * Carry + consumables per engine mode, for the strategy menu.
   * Returns `{ recommended: {carryG, consumG, totalG, items, days}, ultralight: {...} }`
   * or null when the engine is unavailable (no GearKit include).
   */
  function _strategyModeWeights(wxCtx, draft) {
    var gk = _gk();
    if (!gk || typeof gk.strategyPlan !== 'function') return null;
    if (!wxCtx) { try { wxCtx = _getWeather(); } catch (_) {} }
    if (!draft) { try { draft = _readDraft(); } catch (_) {} }
    // One plan per mode, then one consumable load for both: food and water are
    // a function of the TRIP (length, band), not of the list strategy.
    var recPlan = _tripPlan(wxCtx, draft, 'recommended');
    var consumG = 0;
    var days = null;
    try {
      if (recPlan && typeof gk.consumableLoad === 'function') {
        var facts = _tripShapeFacts(draft);
        // Trip LENGTH in days, from the same calendar count the forecast is
        // read over (nights + 1); `consumableLoad` floors it per shape, so an
        // unknown 0 still yields the model's own minimum rather than no food.
        days = _tripForecastDayCount(draft) || null;
        var load = gk.consumableLoad({
          tempKey: recPlan.bandKey || recPlan.band || '',
          shape: facts.shape,
          days: days
        });
        if (load && isFinite(load.totalG)) consumG = load.totalG;
      }
    } catch (_) { consumG = 0; }
    var rec = _strategyModePlanWeights('recommended', wxCtx, draft, consumG);
    var ultra = _strategyModePlanWeights('ultralight', wxCtx, draft, consumG);
    if (!rec && !ultra) return null;
    if (rec) rec.days = days;
    if (ultra) ultra.days = days;
    return { recommended: rec, ultralight: ultra };
  }

  /* The same trade, in the pack's own rows.
   *
   * Scoped to the layers the trade moves, and matched by LAYER rather than by
   * name: the dropped catalog pick ("Packable Windbreaker") names a SLOT, and
   * the row that fills that slot in this pack is whatever the user packed
   * ("Rain Shell"). Matching by name is how the write ended up removing nothing.
   *
   * Only PACKED rows count — an unticked row is not in the bag, so a swap cannot
   * drop it — and the ghosts are merged in first, so a placeholder answers its
   * slot too.
   */
  function _packSwapFromTrade(droppedPicks, addedPicks, wxCtx, draft) {
    var out = { dropped: [], added: [] };
    var gkR = _gk();
    var planR = _tripPlan(wxCtx, draft, 'ultralight');
    var bandKey = (planR && (planR.bandKey || planR.band)) || '';
    var rank = (gkR && gkR.TEMP_IDX && gkR.TEMP_IDX[bandKey] != null) ? gkR.TEMP_IDX[bandKey] : null;
    var rows = [];
    try { rows = _mergeGhostRows(_getGearItems()) || []; } catch (_) { rows = []; }
    var packedNames = _packedNameSet();
    // WHAT THE PACK CAN HOLD. The mode's list is built from the CLOSET
    // (`selectStrategyItems` over the owned rows), so a catalog pick the user
    // does not own is not something switching modes puts in the bag — the
    // checklist keeps its own row. Offering it as a swap was the reported
    // defect: the card said "Trail Pants -> UL Storm Pants" and offered to
    // "update my checklist to Ultralight", but that UL row is not in the
    // closet and the Ultralight list this press writes never carries it. A
    // replacement of a slot the pack ALREADY fills is therefore advice only
    // when the incoming pick is owned; an UNCOVERED role may still be filled
    // from the catalog, which is exactly what the missing-row advice does.
    var ownedNames = {};
    try {
      var ownedList = _getOwnedClosetItems() || [];
      for (var ownI = 0; ownI < ownedList.length; ownI++) {
        var ownName = ownedList[ownI] && (ownedList[ownI].name || ownedList[ownI].item);
        if (ownName) ownedNames[_normGearName(ownName)] = true;
      }
    } catch (_) { ownedNames = {}; }
    var isOwned = function (name) {
      var key = name ? _normGearName(name) : '';
      return !!key && ownedNames[key] === true;
    };
    var clsOf = function (pick) {
      return ((SUG_LAYER_MAP[(pick || {}).layer] || {}).cls) || '';
    };
    var packedRows = [];
    for (var ri = 0; ri < rows.length; ri++) {
      var r = rows[ri];
      if (!r) continue;
      var rn = r.name || r.item || r._name || '';
      // The set is normalised (`_packedNameSet`), so the question goes through
      // the same normalised query every other packed check uses — a raw
      // `packedNames[rowName]` read missed a decorated pair and the trade then
      // offered nothing to swap.
      if (rn && _packedKeyHas(packedNames, rn)) packedRows.push(r);
    }
    var own = function (map, key) { return Object.prototype.hasOwnProperty.call(map, key); };
    var nameOf = function (row) {
      return row ? String(row.name || row.item || row._name || '') : '';
    };
    // ── "Which packed row fills this slot?" ──────────────────────────────
    // A slot is the engine's LAYER, and the pack's own classifier decides
    // whether a row fills it — with the category guard `_satisfiesLayer`
    // already applies. The raw class comparison this used to do had no guard,
    // so a Clothing `static` (insulation) pick was "answered" by a Sleep DOWN
    // QUILT that happens to classify as insulation: Ultralight trims the fleece
    // layer and the card offered to drop the user's quilt (measured). `carry`
    // and `phone` keep their documented exception — a backpack / phone answers
    // its role wherever the user filed it.
    var rowFillsSlot = function (row, cls, cat) {
      if (!row || !cls) return false;
      if ((_layer(row).cls || '') === cls) {
        if (cat != null && cls !== 'carry' && cls !== 'phone') {
          if (_catKey(cat) !== _catKey(_catOfItem(row))) return false;
        }
        return true;
      }
      try { return _satisfiesLayer(row, cls, rank, cat); } catch (_) { return false; }
    };
    // ONE row answers a slot, and it is the HEAVIEST that does: the row a
    // "lighter pack" wants gone. Dropping every row in the slot emptied a layer
    // the user had packed twice (two shells → no shell), which is a bulk write
    // destroying gear the trade never named.
    var occupantOf = function (cls, cat) {
      var best = null;
      for (var oi = 0; oi < packedRows.length; oi++) {
        if (!rowFillsSlot(packedRows[oi], cls, cat)) continue;
        if (best && gearRowWeight(packedRows[oi]) <= gearRowWeight(best)) continue;
        best = packedRows[oi];
      }
      return best;
    };
    // The slots the trade MOVES: one per layer it drops, one per layer it adds.
    // A layer in BOTH lists is a REPLACEMENT, and that is the engine's headline
    // trade — one pick in a layer for a lighter pick in the SAME layer (Rain
    // Shell → Light Rain Shell, canister stove → cold soak). Reading "this pack
    // already fills that layer" as "nothing to do" made that whole class of
    // swap invisible: the press changed nothing, the card still said "Replace
    // my checklist", and on a stove→soak trade it removed the stove and added
    // nothing (user report: the adviser is not there yet, "especially the
    // swapping elements").
    var slotDrop = {};
    var slotAdd = {};
    var si, sCls;
    for (si = 0; si < (droppedPicks || []).length; si++) {
      sCls = clsOf(droppedPicks[si]);
      if (sCls && !slotDrop[sCls]) slotDrop[sCls] = droppedPicks[si];
    }
    for (si = 0; si < (addedPicks || []).length; si++) {
      sCls = clsOf(addedPicks[si]);
      if (sCls && !slotAdd[sCls]) slotAdd[sCls] = addedPicks[si];
    }
    var slotKeys = [];
    for (sCls in slotDrop) { if (own(slotDrop, sCls)) slotKeys.push(sCls); }
    for (sCls in slotAdd) { if (own(slotAdd, sCls) && !slotDrop[sCls]) slotKeys.push(sCls); }
    // A pick the pack's classifier cannot place in a slot is not paired — it is
    // handled at the end, by name.
    var placed = {};
    for (si = 0; si < slotKeys.length; si++) {
      var slot = slotKeys[si];
      var outgoing = slotDrop[slot] || null;
      var incoming = slotAdd[slot] || null;
      var row = occupantOf(slot, (incoming || outgoing || {}).cat);
      var rowName = nameOf(row);
      var rowKey = rowName ? _normGearName(rowName) : '';
      // The pack already carries the incoming pick under its own name: this
      // slot IS what the mode would pack, so neither half of the pair is
      // written — a swap that replaces a row with itself is churn.
      if (rowKey && incoming && rowKey === _normGearName(incoming.name)) {
        placed[rowKey] = true;
        if (incoming.name) placed[_normGearName(incoming.name)] = true;
        continue;
      }
      // A REPLACEMENT THIS PACK CANNOT HOLD is not a swap: the pack already
      // fills the slot with its own row, and an unowned catalog pick would not
      // reach the list the mode builds. Skip BOTH halves — a drop with no
      // replacement would state a removal the switch does not perform.
      if (row && incoming && incoming.name && !isOwned(incoming.name)) {
        placed[rowKey] = true;
        continue;
      }
      // A REPLACEMENT MUST BE LIGHTER THAN THE ROW IT REPLACES. Ultralight's
      // plan can pick a storm-grade row for a layer the pack ALREADY fills with
      // something lighter (a 130 g pair of shorts, a 230 g pair of trail
      // runners): proposing the 150 g storm pants / 300 g storm boots adds
      // weight to a "lighter" mode and over gear the user already chose (user
      // report: "why here we are suggesting ul storm pants or ul storm boots?
      // first, those are heavier than what I have"). A heavier pick is not an
      // upgrade for THIS pack, so neither half of the pair is written and the
      // slot stays as the user has it. Equal weight is left to the trade — the
      // card has a legitimate same-weight swap.
      if (row && incoming && _parseGrams(incoming.wt) > gearRowWeight(row)) {
        placed[rowKey] = true;
        if (incoming.name) placed[_normGearName(incoming.name)] = true;
        continue;
      }
      // An ADD-only slot the pack already answers needs nothing: the trade adds
      // a layer Recommended never offered, and the user's own row covers it.
      if (row && outgoing) {
        out.dropped.push({
          name: rowName,
          cat: _catOfItem(row),
          wt: gearRowWeight(row),
          // The catalog row whose slot this row fills — so a surface can say
          // "replaces <that>" instead of pretending the pack carried it.
          replaces: outgoing ? String(outgoing.name || '') : '',
          // …and the pick this slot moves TO, when the trade replaces rather than
          // empties it. Read by the advice card's "swapped for <name>" note.
          to: incoming ? String(incoming.name || '') : ''
        });
        if (rowKey) placed[rowKey] = true;
      }
      if (!incoming || !incoming.name) continue;
      placed[_normGearName(incoming.name)] = true;
      out.added.push({
        name: incoming.name,
        cat: incoming.cat,
        // Grams, from the one parser — the catalog states weights as display
        // strings ("150 g"), and the writer stores a NUMBER.
        wt: _parseGrams(incoming.wt)
      });
    }
    for (si = 0; si < (addedPicks || []).length; si++) {
      var loose = addedPicks[si] || {};
      var looseKey = loose.name ? _normGearName(loose.name) : '';
      if (!looseKey || placed[looseKey]) continue;
      var carried = false;
      for (var li = 0; li < packedRows.length; li++) {
        if (_normGearName(nameOf(packedRows[li])) === looseKey) { carried = true; break; }
      }
      if (carried) { placed[looseKey] = true; continue; }
      // The same hold rule for a pick that paired with no slot: an unowned
      // catalog row dropped onto a role the pack already fills is the false
      // swap this gate exists for.
      var looseCls = clsOf(loose);
      var looseOccupant = looseCls ? occupantOf(looseCls, loose.cat) : null;
      if (looseCls && !isOwned(loose.name) && looseOccupant) {
        placed[looseKey] = true;
        continue;
      }
      // The same weight rule for a pick that paired with no slot: a catalog
      // addition heavier than the row the pack already carries in its layer is
      // not an improvement, whatever the plan says.
      if (looseOccupant && _parseGrams(loose.wt) > gearRowWeight(looseOccupant)) {
        placed[looseKey] = true;
        continue;
      }
      placed[looseKey] = true;
      out.added.push({ name: loose.name, cat: loose.cat, wt: _parseGrams(loose.wt) });
    }
    return out;
  }

  // The catalog's `wt` is a display string ("150 g", "1.2 kg"), so a plan-to-
  // plan weight delta has to read the number back out of it. Returns 0 for
  // anything unparseable rather than NaN, which would poison the whole sum.
  function _parseGrams(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var m = /^\s*(\d+(?:\.\d+)?)\s*(kg|g)?/i.exec(String(v == null ? '' : v));
    if (!m) return 0;
    var n = Number(m[1]);
    if (!isFinite(n)) return 0;
    return String(m[2] || '').toLowerCase() === 'kg' ? n * 1000 : n;
  }

  // The pack's layer class → the engine's layer KEY. Two classes carry a
  // pack-local name for an engine role: `insulation` IS Clothing's `static`
  // layer, and `accessory` IS `acc` (Sleep's own accessories are classified
  // by their subcategory). The engine's requirement spec speaks only its own
  // keys, so every requirement lookup goes through this mapping.
  function _engineLayerKey(cls) {
    if (cls === 'insulation') return 'static';
    if (cls === 'accessory') return 'acc';
    if (cls === 'other') return 'Other';
    return cls;
  }

  // The plan's catalog entry for one layer of one category, or null. These
  // entries are the engine's own band × activity × shape × weather projection
  // — the SAME ones the optimizer's suggestion chips render.
  function _catPick(suggestions, layerKey) {
    if (!suggestions || !suggestions.length) return null;
    for (var i = 0; i < suggestions.length; i++) {
      var e = suggestions[i];
      if (e && e.layer === layerKey) return e;
    }
    return null;
  }

  // REQUIRED vs RECOMMENDED, from the engine:
  //   • the catalog entry that names the layer decides for the item it names
  //     (`must` = the essentials list; the SAME flag the optimizer's
  //     suggestion chips paint);
  //   • a layer the catalog does not name falls back to WHY it was required:
  //     the base/temperature ladder is essential, while the weather and
  //     night-out triggers are the plan's suggestions ('shape' is the layer a
  //     night out adds "just in case").
  // The engine's two tier words, read from the engine itself so no surface
  // holds its own copy of the vocabulary.
  function _recTierValue(which) {
    var gk = _gk();
    if (gk && gk.TIER && gk.TIER[which]) return gk.TIER[which];
    return which === 'OPTIONAL' ? 'optional' : 'recommended';
  }

  // How good a catalogue row is as THE answer for its ROLE, used when two
  // categories offer the same role (see the kit block's `kitWinners`).
  //
  // `must` first: the requirement ladder's own severity — two dog entries can
  // match one warm band, and the essential one is the answer. The catalogue's
  // `recommended` flag second: it is the engine's "this is the definitive pick"
  // mark (the same one the optimizer's chip paints), so the flagged row wins
  // over an unflagged alternative. Everything else ties, and the FIRST category
  // in plan order keeps the row — insertion order is the catalogue's own.
  function _kitRoleScore(sug) {
    if (!sug) return -1;
    return (sug.must ? 2 : 0) + (sug.recommended === true ? 1 : 0);
  }

  function _recTier(spec, layerKey, pick) {
    // ONE vocabulary, owned by GearKit: 'recommended' | 'optional'. A present
    // pick carries `recommended: true` only when it is the definitive answer
    // for this band, so a pick without the flag IS the engine's suggestion for
    // that layer (the same flag the optimizer's chip for that entry paints).
    var REC = _recTierValue('RECOMMENDED');
    var OPT = _recTierValue('OPTIONAL');
    /* A layer the MODE demotes is optional whatever the catalogue row says.
       This check moved ABOVE the `pick` test, and the order is the point: the
       catalogue's `recommended` flag answers "is this the definitive pick for
       this band", and reading it as a severity let a mode's demotion be
       overruled by a flag that knows nothing about modes — an Ultralight plan
       demoted the phone to optional and the row still painted MUST. The
       engine's tier projection outranks the flag, and it only speaks for a
       layer the mode actually demoted, so every other row is unaffected. */
    if (spec && Array.isArray(spec.optional) && spec.optional.indexOf(layerKey) !== -1) return OPT;
    if (pick) return pick.recommended === true ? REC : OPT;
    // No catalog entry: the layer's own TIER from the requirement table —
    // recommended for the base kit, the temperature ladder and the weather,
    // optional for the shape-triggered layers. The table is the engine's, so
    // this fallback cannot invent a severity either.
    if (spec && spec.req && spec.req.indexOf(layerKey) !== -1) {
      return (spec.tiers && spec.tiers[layerKey] === OPT) ? OPT : REC;
    }
    return REC;
  }

  // MUST / RECOMMENDED tier for an item the user already owns.
  function _tagItem(item, wxCtx) {
    var tags = (item && item.tags) || [];
    if (!Array.isArray(tags) && typeof tags === 'string') tags = tags.split(',').map(function (s) { return s.trim().toLowerCase(); });

    // Ghost-packed items (a NOT-IN-CLOSET recommendation packed directly,
    // never created in the closet) are NOT recommendations — they're
    // placeholders. They carry no bestForTemp/Activity, so the best-for
    // matcher would treat that as 'any' and flip them to the yellow
    // RECOMMENDED badge the moment they're packed (user: "if something is
    // not in closet and we pack it, don't change the badge to recommended").
    // The row keeps its purple NOT-IN-CLOSET badge instead (see render).
    if (item && item._ghost) return null;

    // Respect pre-existing tags from gear data (the user's own marking wins
    // over any recommendation). The user's STORED tag strings are data and are
    // still matched verbatim — a closet row marked `must-pack` keeps meaning
    // the same thing. What changed is the WORD this function returns: the two
    // engine tiers, not the retired 'must'/'auto' pair. Returning the old words
    // here made every comparison in the render miss, which is the same class of
    // bug as a second vocabulary.
    if (tags.indexOf('must-pack') >= 0 || tags.indexOf('must') >= 0) return _recTierValue('RECOMMENDED');
    if (tags.indexOf('auto-recommend') >= 0 || tags.indexOf('auto') >= 0) return _recTierValue('OPTIONAL');

    // The engine's own answer needs real trip context — live weather or a
    // designed draft — never the bare defaults: a badge is a statement about
    // THIS trip.
    var gk = _gk();
    if (!gk || typeof gk.matchForBandActivity !== 'function') return null;
    if (!wxCtx || !wxCtx.tripTempKnown) return null;
    var plan = _tripPlan(wxCtx, null);
    if (!plan || !plan.categories) return null;
    // An item that does not fit the trip's band × activity is inventory, not
    // a recommendation. This is the SAME matcher that places items in the
    // optimizer's rows, and the band is the trip's COLDEST temp (the plan's
    // own rule: gear is chosen for the worst night, not the afternoon peak).
    if (!gk.matchForBandActivity(item, plan.bandKey, plan.actKey)) return null;
    var catKey = _catOfItem(item);
    var catPlan = plan.categories[catKey];
    var cls = _engineLayerKey(_layer(item).cls);
    // A PACK THAT CANNOT HOLD THE TRIP IS NOT THE TRIP'S PACK (user report
    // 2026-12-10: an 8 L / 2 kg pack wore ✨ Recommended on a trip carrying
    // 3.66 kg, and the advisory directly below it called the same pack over its
    // comfort load). The pack is the one row the trip's WHOLE load rides in, so
    // the badge is the answer to "does this hold what we're packing?" — gear
    // plus the hydration & nutrition plan — not merely "may this be worn now?".
    // A fit the reader can still pack by hand: the row stays, it just stops
    // claiming to be the recommendation.
    if (cls === 'carry') {
      var carryLoadG = null;
      try { carryLoadG = _tripCarryLoadG(_gearMode(), plan, wxCtx, _readDraft()); } catch (_) { carryLoadG = null; }
      if (!_packHoldsTrip(item, carryLoadG)) {
        item._pick = false;
        return null;
      }
    }
    // THE TRIP'S SHAPE HAS THE LAST WORD, and it is asked here because a badge
    // is advice FOR THIS TRIP. "Fits the band" is not the whole question: the
    // shape decides which CATEGORIES a trip has at all (`inShape` — a day trip
    // has no Sleep or Shelter plan) and which ROLES a category keeps
    // (`shapeTrimmedLayers` — a day trip drops the pet's bed, the stove and the
    // headlamp). An owned row for a role the trip does not carry is INVENTORY:
    // it stays in the list, it just stops claiming to be recommended (user
    // report: "this is still showing as recommendation even if it's not an
    // overnight trip!" — a Dog Sleeping Pad carried ✨ on a day hike, because
    // `dog-sleep` is not in the day ladder so the row fell through to the
    // "out of the plan → OPTIONAL" branch below, and both engine tiers draw the
    // same ✨ badge).
    if (catPlan && catPlan.inShape === false) return null;
    var shapeTrim = (typeof gk.shapeTrimmedLayers === 'function')
      ? (gk.shapeTrimmedLayers(plan.shapeKey, catKey) || []) : [];
    if (shapeTrim.length && shapeTrim.indexOf(cls) !== -1) return null;
    // A category the engine has no plan for (the pack's own Backpack rail, a
    // legacy 'Footwear' / 'Carry' group) still recommends its gear through
    // the matcher alone — it has no requirement ladder to answer to, so the
    // fit that got us here is the whole statement.
    if (!catPlan) {
      // No plan for this category: the band × activity matcher alone got here,
      // so this row FITS but is not the engine's chosen item → no pick mark.
      item._pick = false;
      return _recTierValue('OPTIONAL');
    }
    var spec = catPlan.required || { req: [], reasons: {} };
    var pick = _catPick(catPlan.suggestions, cls);
    // In the trip's plan → the engine's tier (a required layer answers with
    // the catalog pick's own must/rec flag, the night-out layer as the
    // recommendation it is). Out of the plan → the matcher alone decided, so
    // it is a recommendation, never a requirement.
    // This answers "does this item FIT the band × activity", and nothing more:
    // it sees one item, so it cannot say which of six owned shells is the one
    // to take. Choosing the pick is a SET question and is answered by the
    // pack's shared `selectStrategyItems` projection (see GearPackWidget's
    // auto-list pass), which is the same policy the Gear Optimizer applies.
    // IS THIS ROW THE ENGINE'S PICK for the layer? This is a different question
    // from the TIER: a just-in-case layer is OPTIONAL however good its item is,
    // so severity alone cannot tell the pick from a compatible alternative. The
    // catalogue names one item per layer (`pick`), and this row is the pick when
    // its name matches it — or when the catalogue names none, which leaves this
    // row as the only answer the layer has. `_pick` travels with the item, so
    // the render can reserve its ✨ mark for the pick (user: "✨ still appears on
    // a compatible alternative you added yourself … I added a not fit for this
    // trip item so it shouldn't show that emoji at all").
    if (spec.req.indexOf(cls) !== -1 || pick) {
      // THE PICK, not merely "the layer is in the plan". Being in the plan was
      // enough while every row that reached here had earned it, but the band ×
      // activity matcher admits an item rated `any` into EVERY band — so a Down
      // Jacket the reader added by hand, carrying no temperature rating at all,
      // was marked as the engine's pick the moment the pack switched to
      // Recommendations (user: "I added this manually … it is not recommended,
      // which is what I expect. but if I switch to Recommendations mode it adds
      // that recommendation badge somehow").
      //
      // Two things make a row the pick:
      //   • it IS the catalogue's named item for the layer, or
      //   • it carries a REAL temperature rating (a rating that matches this
      //     band is evidence the engine's own matcher can stand behind).
      // `any` is not evidence — it is the absence of a rating.
      var pickName = (pick && (pick.name || pick.item)) || '';
      var rowName = item.name || item.item || item._name || '';
      var nameMatches = !!pickName && _normGearName(pickName) === _normGearName(rowName);
      // THE CATALOGUE NAMES ONE SPELLING; THE READER'S ROW CARRIES ANOTHER.
      // `_pick` answered on an exact name comparison, so every catalogue row the
      // reader met in their own language stopped being recognised as the pick:
      // a Spanish pack holding "Botella plegable", "Mochila de día 20–25 L",
      // "Filtro de agua", "Kit de reparación / cinta", "Protector solar" or
      // "Herramienta multiusos" showed those rows WITHOUT the ✨ while the four
      // flagged entries (Mapa, Móvil, Botiquín, Frontal) kept it — the engine had
      // added all of them (user report 2026-11-29: "those items were added by the
      // gear checklist recommendation engine but the recommended badge is
      // missing"). A localized row is not a different item, so ask the
      // catalogue's own alias index — the SAME lookup that already gives the row
      // its weight and bands under both spellings — instead of comparing two
      // languages word by word.
      if (pickName && !nameMatches && typeof gk.catalogEntryForName === 'function') {
        try {
          var _aliasHit = gk.catalogEntryForName(rowName, { prefix: true });
          if (_aliasHit && _aliasHit.entry && _aliasHit.entry.name) {
            nameMatches = _normGearName(_aliasHit.entry.name) === _normGearName(pickName);
          }
        } catch (_) { /* keep the exact comparison */ }
      }
      var tempTok = String(item.bestForTemp || item.temp || '').trim().toLowerCase();
      var realTemp = !!tempTok && tempTok !== 'any' && tempTok !== 'all' && tempTok !== '*';
      item._pick = nameMatches || realTemp;
      return _recTier(spec, cls, pick);
    }
    item._pick = false;
    return _recTierValue('OPTIONAL');
  }

  // Human reason for a MUST badge — the item-details popover copy for WHY an
  // item is essential (user: "if an item is a must we need to add to the item
  // details the reason"). Missing rows carry their own rich _reason; this
  // fills the gap for OWNED + GHOST rows the engine tiers as MUST. The
  // branches below describe the TRIP condition (freezing low, extreme cold)
  // that made the row required — the tier itself is the engine's.
  function _mustReason(item, wxCtx) {
    var name = ((item && (item.name || item.item || item._name)) || '').toLowerCase();
    var cat = ((item && item.category) || '').toLowerCase();
    var tempLow = (wxCtx && wxCtx.tempLow != null) ? Number(wxCtx.tempLow) : NaN;
    if (!isNaN(tempLow)) {
      if (tempLow <= 0) {
        if (name.indexOf('glove') >= 0 || name.indexOf('mitten') >= 0) {
          return 'Required for freezing temps \u00B7 Hand frostbite protection';
        }
        if (name.indexOf('sleeping bag') >= 0) {
          return 'Required for freezing temps \u00B7 Rated bag for sub-zero nights';
        }
        if (name.indexOf('puffy') >= 0 || name.indexOf('down') >= 0 || name.indexOf('insulated') >= 0 ||
            name.indexOf('quilt') >= 0 || name.indexOf('20') >= 0) {
          return 'Required for freezing temps \u00B7 Insulation required';
        }
        if (cat.indexOf('sleep') >= 0 && (name.indexOf('bag') >= 0 || name.indexOf('quilt') >= 0)) {
          return 'Required for freezing temps \u00B7 Sleep insulation for sub-zero nights';
        }
      }
      if (tempLow <= -5 && (name.indexOf('base layer') >= 0 || name.indexOf('merino') >= 0 ||
          name.indexOf('thermal') >= 0 || name.indexOf('fleece') >= 0)) {
        return 'Required for extreme cold \u00B7 Thermal base layer';
      }
    }
    return 'Required for this trip \u00B7 Mandatory gear';
  }

  // ── Item thumbnail mapping ──────────────────────────────────────────

  // Order matters: `_thumb` returns the FIRST key contained in the lowercased
  // name, so a compound name has to be claimed before the single word inside
  // it can steal the glyph. The compound block below is therefore first —
  // without it 'Trail Sandals' matched 'trail' (→ 🥾) and 'Pack Liner' matched
  // 'pack' (→ 🎒), and both read as the wrong kind of object.
  var THUMBS = {
    // Compound names first: a generic keyword inside one must not steal the
    // glyph. These are also the default-catalog names, so the seeded closet
    // reads as the object it is instead of the category fallback.
    'running belt': '🎒', 'trash bag liner': '🧳',
    'dog bootie': '🐾', 'dog blanket': '🛌', 'dog pack': '🐕',
    'repair kit': '🧰', 'windshirt': '🧥', 'wind shell': '🧥',
    'trail sandal': '🩴', 'sandal': '🩴', 'flip flop': '🩴',
    'trail pants': '👖', 'running short': '🩳', 'liner short': '🩳',
    'rain shell': '🧥',
    'liner sock': '🧦', 'camp bootie': '🧦', 'pack liner': '🧳',
    'sleep mask': '🎧', 'ear plug': '🎧', 'earplug': '🎧',
    'neck gaiter': '🧣', 'sun hat': '🧢', 'tent footprint': '📐',
    'sun hoody': '👕', 'shirt': '👕', 'base layer': '👕', 'merino': '👕',
    'puffy': '🧥', 'jacket': '🧥', 'insulated': '🧥', 'down': '🧥', 'fleece': '🧥',
    'shell': '🧥', 'rain': '🧥', 'hardshell': '🧥',
    'pants': '👖', 'hiking pants': '👖', 'bottom': '👖', 'leggings': '👖', 'shorts': '🩳',
    'microspikes': '🧊', 'crampons': '🧊',
    'socks': '🧦', 'merino socks': '🧦',
    'shoes': '🥾', 'boots': '🥾', 'trail': '🥾',
    'gloves': '🧤', 'mittens': '🧤',
    'hat': '🧢', 'beanie': '🧢', 'buff': '🧢',
    'sleeping pad': '🛌', 'neoair': '🛌', 'xlite': '🛌', 'xtherm': '🛌',
    'quilt': '🛌', 'sleeping bag': '🛌', 'aegismax': '🛌',
    'tent': '⛺', 'shelter': '⛺', 'tarptent': '⛺', 'tarp': '⛺', 'bivy': '⛺',
    'stake': '📍', 'groundhog': '📍', 'groundsheet': '📐', 'polycro': '📐',
    'stove': '🔥', 'pot': '🍳', 'cook': '🍳',
    'water filter': '💧', 'sawyer': '💧', 'hydration': '💧',
    'pack': '🎒', 'backpack': '🎒',
    'headlamp': '🔦', 'first aid': '🩹', 'knife': '🔪', 'trekking pole': '🥢',
    'pillow': '🛏️', 'sunglasses': '🕶️', 'battery': '🔋', 'food': '🍫',
    // ── Leftovers: reached only by a name no key above claimed ─────────
    // The pack keeps the whole closet's vocabulary here instead of letting a
    // dozen categories collapse onto one fallback glyph, so an item typed by
    // hand ('Toothbrush', 'Stakes', 'Leash') still reads as itself.
    'tee': '👕', 'jersey': '🚴', 'tights': '👖', 'softshell': '🧥',
    'trainer': '👟', 'runner': '👟', 'bootie': '🧦', 'clog': '🥾',
    'gaiter': '🧣', 'balaclava': '🧣', 'visor': '🧢', 'cap': '🧢',
    'compass': '🧭', 'map': '🗺️', 'gps': '🛰️', 'beacon': '📡',
    'phone': '📱', 'camera': '📷', 'charger': '🔌', 'solar': '🔌', 'power bank': '🔋',
    'sunscreen': '🧴', 'bottle': '🥤', 'flask': '🥤', 'soap': '🧼',
    'blanket': '🛌',
    'towel': '🧻', 'toothbrush': '🪥', 'bug spray': '🧴', 'insect': '🦟',
    'bowl': '🥣', 'spork': '🥄', 'mug': '☕', 'cup': '☕', 'lighter': '🔥',
    'matches': '🔥', 'fuel': '⛽', 'gas': '⛽', 'canister': '⛽', 'filter': '💧',
    'bladder': '💧', 'tape': '🩹', 'repair': '🩹', 'tool': '🧰',
    'rope': '🪢', 'cord': '🪢', 'carabiner': '🔗', 'harness': '🪢', 'helmet': '⛑️',
    'whistle': '📣', 'notebook': '📓', 'journal': '📓', 'pencil': '✏️',
    'umbrella': '☂️', 'treat': '🦴', 'leash': '🦮', 'dog': '🐾',
  };

  function _thumb(item) {
    var name = ((item && (item.name || item.item)) || '').toLowerCase();
    for (var k in THUMBS) { if (name.indexOf(k) >= 0) return THUMBS[k]; }
    var cat = ((item && item.category) || '').toLowerCase();
    if (cat.indexOf('backpack') >= 0) return '🎒';
    if (cat.indexOf('clothing') >= 0) return '👕';
    if (cat.indexOf('companion') >= 0 || cat.indexOf('dog') >= 0) return '🐕';
    if (cat.indexOf('sleep') >= 0) return '🛌';
    if (cat.indexOf('shelter') >= 0) return '⛺';
    if (cat.indexOf('cook') >= 0 || cat.indexOf('nutrition') >= 0) return '🍳';
    if (cat.indexOf('essentials') >= 0) return '🧭';
    return '📦';
  }

  // ── THE item's real visual (photo / emoji / icon), not the category's ──
  //
  // `_thumb` answers "what glyph represents this KIND of thing" — it matches
  // the NAME against a keyword table and falls back to the category. That is
  // the right answer for a row with no identity of its own, and the WRONG one
  // for an item the user actually owns: two backpacks in one closet both read
  // 🎒, so the quick-add results and their popovers were showing the category
  // where the item's own picture belongs (user report).
  //
  // The resolution order is the one the Gear Optimizer's `_itemVisual` already
  // established and that `panel-content.tests.js` pins for it: a real photo
  // first, then the item's own emoji, then an explicit `icon`, and only then the
  // name/category thumb. The `icon` slot sits ABOVE `_thumb` on purpose: a
  // per-item field the user (or an import) set is more specific than a keyword
  // match on the name, and `_thumb` never returns nothing — put it first and an
  // explicit icon could never be reached. Declared ONCE here because this is the
  // pack's owner and both the row and the popover have to agree — they used to
  // be two separate call sites of the weaker helper.
  //
  // The photo URL goes through `_safeUrl` (http/https only), so a stored
  // `javascript:` or `data:` value cannot become an `<img src>` on this path.
  // `alt` stays empty: the visual is decorative here and the name is rendered
  // as text right beside it, so announcing it twice would double the row.
  // The plan row's own glyph, by engine key (`HydrationScenario` writes
  // `_hydKey`). ONE table: the checklist render imports this rather than
  // carrying a copy, so a row's picture cannot differ between the tab that
  // paints it and the popover that describes it.
  function _derivedHydrationGlyph(hydKey) {
    // The meals' water is water (same bottle, same glyph); it is a separate
    // ROW because it is a separate figure, not a different supply.
    return { water: '💧', cookWater: '💧', food: '🍎', electrolytes: '🧂', petWater: '🐕', petFood: '🦴' }[String(hydKey || '')] || '';
  }

  /* IS THIS NAME ONE THE HYDRATION & NUTRITION PLAN DERIVES?
   *
   * `HydrationScenario` names its rows after the amount they carry ("Water
   * Carry 0.4L", "Electrolyte Tabs x2"), and those rows have no closet twin by
   * construction — the plan calculates them; the user does not buy them. So the
   * closet tagger cannot tag them, and "not in your closet" is the wrong
   * explanation: nobody adds drinking water to a gear closet. Matched against
   * the SAME base names the generator uses (the same `_t` keys) and only with
   * the amount suffix it appends — "Water Carry Bottle" is a real item someone
   * owns, and it is not this.
   */
  function _isDerivedHydrationName(name) {
    var n = String(name || '').trim().toLowerCase();
    if (!n) return false;
    var amount = /^[\d.]+\s*(l|kg)$/;
    var bases = [
      [_t('widget.gearPack.waterCarry', 'Water Carry'), amount],
      [_t('widget.gearPack.petWater', 'Pet Water'), amount],
      [_t('widget.gearPack.petFood', 'Pet Food'), amount],
      [_t('widget.gearPack.electrolyteTabs', 'Electrolyte Tabs'), /^x\s*\d+$/]
    ];
    for (var i = 0; i < bases.length; i++) {
      var base = String(bases[i][0] || '').trim().toLowerCase();
      if (!base) continue;
      if (n === base) return true;
      if (n.indexOf(base + ' ') !== 0) continue;
      if (bases[i][1].test(n.slice(base.length + 1).trim())) return true;
    }
    return false;
  }

  /* PHOTOS THAT FAILED ARE NOT REQUESTED AGAIN (user report 2026-12-13: the
   * console filled with OpaqueResponseBlocking and NS_ERROR_DOM_NETWORK_ERR for
   * the same Vinted and Naturehike photo on every repaint — a shop CDN that
   * refuses a hotlink answers every request the same way). The swap to the
   * glyph already worked; this stops the request from being made at all.
   * A PAGE-LOAD memory, never storage: a CDN that answers again tomorrow must
   * be allowed to, and a blocked host is not a fact about the user's gear.
   */
  var _brokenPhotoUrls = null;
  function _photoUrlKey(url) {
    return String(url == null ? '' : url).trim();
  }
  function _isBrokenPhoto(url) {
    var k = _photoUrlKey(url);
    return !!(k && _brokenPhotoUrls && _brokenPhotoUrls[k] === true);
  }
  function _rememberBrokenPhoto(url) {
    var k = _photoUrlKey(url);
    if (!k) return;
    if (!_brokenPhotoUrls) _brokenPhotoUrls = {};
    _brokenPhotoUrls[k] = true;
    // Bounded: a page that loads a thousand thumbnails must not grow a set of
    // every one of them. Old entries are the ones to lose — the row re-tests
    // its photo on the next mount anyway.
    var keys = Object.keys(_brokenPhotoUrls);
    if (keys.length > 200) {
      for (var i = 0; i < keys.length - 200; i++) delete _brokenPhotoUrls[keys[i]];
    }
  }

  function _itemVisual(item, catKey, opts) {
    opts = opts || {};
    var it = item || {};
    var cls = opts.cls || 'gp-item-visual';
    var photo = _safeUrl(it.photo || it.photoUrl || it.imgUrl || it.imageUrl || it.image || it.thumbUrl || it.thumbnail);
    // `opts.icon` is a CALLER-SUPPLIED glyph, ranked above the item's own fields:
    // it exists for a row whose picture lives in another surface's record (a
    // plan meal's emoji is the meal library's, not the pack's), and it is still
    // below a real photo so an owned item keeps its picture.
    // A PLAN-DERIVED hydration row has no item record of its own — nothing the
    // user owns — so it has no emoji to read, and it fell through to the
    // CATEGORY glyph: the pack drew 🍳 (Cook & Hydration) on the row the
    // planner draws as 💧 (user report: "not showing the correct icon"). The
    // engine KEY states which of the plan's rows this is, so the glyph is
    // resolved from it here — ABOVE `_thumb`'s keyword guess, because an
    // explicit key is more specific than a name match — and every surface that
    // paints this row (checklist row, dead-weight row, detail popover) reads
    // this one function.
    var derivedIco = it._derivedHydration ? (_derivedHydrationGlyph(it._hydKey) || '') : '';
    var fallback = _esc(opts.icon || it.emoji || it.icon || derivedIco || _thumb(it) || _catIcon(catKey) || '📦');
    if (photo && !_isBrokenPhoto(photo)) {
      return '<img class="' + _esc(cls) + '" src="' + _esc(photo) + '"'
        + ' data-visual-fallback="' + fallback + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />';
    }
    // A photo this page already failed to load draws its glyph directly: the
    // request would be refused again, so it would only add console noise.
    return fallback;
  }

  // ── Layer strip color ───────────────────────────────────────────────

  // The Clothing static role's CAPTION comes from the engine itself
  // (GearKit.layerLabel('static') → LAYER_LABELS.static), so the checklist
  // row caption and the Gear Optimizer's matrix header cannot drift into two
  // names for one layer (user report: the pack said "Camp Layer", the
  // optimizer "Static/Carry"). The taxonomy subcategory a row STORES is the
  // same word now ('Static', GP_LAYER_SUB) — the old 'Camp Layer' value is
  // understood by GearTaxonomy.SUBCATEGORY_ALIASES and migrated on load.
  function _staticLayerLabel() {
    var gk = _gk();
    if (gk && typeof gk.layerLabel === 'function') {
      var lbl = gk.layerLabel('static');
      if (lbl) return lbl;
    }
    return 'Static';
  }

  var LAYERS = {
    active:       { cls: 'active',      label: 'Active layer · Baselayer',        color: '#fdba74' },
    // Caption from the engine (see _staticLayerLabel); _layer() maps the
    // 'Static' subcategory (and the pre-rename 'Camp Layer') onto this entry.
    insulation:   { cls: 'insulation',  label: _staticLayerLabel(),              color: '#fca5a5' },
    shell:        { cls: 'shell',       label: 'Shell layer · Weather protection', color: '#93c5fd' },
    bottom:       { cls: 'bottom',      label: 'Bottom layer · Legs',             color: '#6ee7b7' },
    socks:        { cls: 'socks',       label: 'Socks · Feet',                    color: '#c4b5fd' },
    shoes:        { cls: 'shoes',       label: 'Footwear · Traction',             color: '#fcd34d' },
    gloves:       { cls: 'gloves',      label: 'Gloves · Hands',                  color: '#fda4af' },
    pad:          { cls: 'pad',         label: 'Sleep pad · Insulation',          color: '#67e8f9' },
    bag:          { cls: 'bag',         label: 'Sleeping bag · Warmth',           color: '#fdba74' },
    tent:         { cls: 'tent',        label: 'Shelter · Tent',                  color: '#d8b4fe' },
    accessory:    { cls: 'accessory',   label: 'Accessory · Detail',              color: '#7dd3fc' },
    carry:        { cls: 'carry',       label: 'Pack · Carry system',             color: '#86efac' },
    // Kit-category layers (Companion / Sleep extras / Shelter / Cook &
    // Hydration / Essentials / Other) — the SAME layer keys the optimizer's
    // matrix columns + kit checklists use, so the pack's recommendation rows
    // bucket into the canonical subcategory sections and render like real
    // pack rows (same SUGGEST catalog = one source of truth).
    dog:          { cls: 'dog',         label: 'Dog gear · Companion',            color: '#52d399' },
    'dog-sleep':  { cls: 'dog-sleep',   label: 'Dog sleep · Companion',           color: '#52d399' },
    top:          { cls: 'top',         label: 'Sleep top · Warmth',              color: '#fdba74' },
    tarp:         { cls: 'tarp',        label: 'Shelter · Tarp',                  color: '#d8b4fe' },
    bivy:         { cls: 'bivy',        label: 'Shelter · Bivy',                  color: '#d8b4fe' },
    ground:       { cls: 'ground',      label: 'Shelter · Groundsheet',           color: '#d8b4fe' },
    stakes:       { cls: 'stakes',      label: 'Shelter · Stakes',                color: '#d8b4fe' },
    stove:        { cls: 'stove',       label: 'Cook · Stove',                    color: '#f472b6' },
    'winter-fuel': { cls: 'winter-fuel', label: 'Cook · Winter fuel',              color: '#f472b6' },
    cookware:     { cls: 'cookware',    label: 'Cook · Cookware',                 color: '#f472b6' },
    filter:       { cls: 'filter',      label: 'Cook · Filter',                   color: '#f472b6' },
    bottle:       { cls: 'bottle',      label: 'Cook · Bottle',                   color: '#f472b6' },
    food:         { cls: 'food',        label: 'Cook · Food',                     color: '#f472b6' },
    nav:          { cls: 'nav',         label: 'Essentials · Navigation',         color: '#f59e0b' },
    // Trekking poles: the Essentials role a HIKE asks for (GearKit's activity
    // ladder). Without its own entry the catalog row fell to the generic
    // Accessory caption and bucket.
    poles:        { cls: 'poles',       label: 'Essentials · Poles',              color: '#fbbf24' },
    // The caption follows the taxonomy sub, which is 'Mobile' (user request:
    // "add a mobile sub category"); the class and its role stay `phone`.
    phone:       { cls: 'phone',       label: 'Essentials · Mobile',            color: '#fbbf24' },
    first:        { cls: 'first',       label: 'Essentials · First aid',          color: '#f59e0b' },
    light:        { cls: 'light',       label: 'Essentials · Headlamp',           color: '#f59e0b' },
    repair:       { cls: 'repair',      label: 'Essentials · Repair',             color: '#f59e0b' },
    sun:          { cls: 'sun',         label: 'Essentials · Sun protection',     color: '#f59e0b' },
    // Eyewear has no role of its own: sunglasses and goggles are Clothing
    // accessories and answer that requirement's row.
    // Its own Essentials role (the ladder requires it under heavy precipitation
    // — see GearKit.requiredLayersForBand): a liner row that fell to the generic
    // `accessory` fallback was captionless beside the shell it exists to back up.
    // The pack's waterproofing lives under the Backpack category now (user
    // request: Pack / Pack Liner / Waterproof Cover), so the captions name the
    // pack rather than Essentials.
    liner:        { cls: 'liner',       label: 'Backpack · Pack liner',           color: '#2dd4bf' },
    cover:        { cls: 'cover',       label: 'Backpack · Waterproof cover',    color: '#2dd4bf' },
    other:        { cls: 'other',       label: 'Other · Kit',                     color: '#94a3b8' }
  };

  // MEMOISED (performance audit 2026-11-22): the rules below are a chain of
  // regex tests, and the pack asks this several times for the same row on one
  // paint (strip, caption, sub bucket, popover) — and a single pack/unpack press
  // re-renders the list. The answer is a pure function of the fields in the key
  // plus the two bridges' presence; an edit changes a field and therefore the
  // key. Bounded, because names are user text.
  var _layerCache = {};
  var _layerCacheN = 0;
  function _layer(item) {
    if (!item) return LAYERS.accessory;
    var _wm = (typeof item === 'object') ? _weakPerPaint('layer') : null;
    if (_wm) {
      try { var _wHit = _wm.get(item); if (_wHit) return _wHit; } catch (_) {}
    }
    var ck = '';
    try {
      ck = (_gk() ? 'G' : '-') + (_tax() ? 'T' : '-') + '\u0001'
        + String(item.name || item.item || item._name || '') + '\u0001'
        + String(item.category || '') + '\u0001'
        + String(item.categoryType || '') + '\u0001'
        + String(item.subcategory || item.subCategory || item.sub_category || item.layer || '') + '\u0001'
        + String(item.weightType || item.markedAsWeightType || '') + '\u0001'
        + (item.isBackpack === true ? '1' : '0') + '\u0001'
        + String((item._layer && item._layer.cls) || '');
    } catch (_) { ck = ''; }
    if (ck && Object.prototype.hasOwnProperty.call(_layerCache, ck)) return _layerCache[ck];
    var out = _layerCompute(item);
    if (ck) {
      if (_layerCacheN >= 1000) { _layerCache = {}; _layerCacheN = 0; }
      _layerCache[ck] = out; _layerCacheN++;
    }
    if (_wm) {
      try { _wm.set(item, out); } catch (_) {}
    }
    return out;
  }

  function _layerCompute(item) {
    if (!item) return LAYERS.accessory;
    // `_name` too: the pack's OWN rows (the mandatory/gap-fill scan) carry
    // `_name`, and a name rule that only read `name`/`item` never saw them —
    // which is why the waterproof cover and the liner classified as generic
    // accessories on the rows the pack itself builds.
    var rawName = String(item.name || item.item || item._name || '').toLowerCase();
    // Fuel classification precedes the legacy `Stove` subcategory so an old
    // persisted `Stove / Winter Gas Mix` row becomes a separate fuel role
    // without a closet migration or a second cooker recommendation.
    if (/winter gas|isobutane|white gas|four[ -]season fuel|fuel mix/.test(rawName)) return LAYERS['winter-fuel'];
    var sub = String(item.subcategory || item.subCategory || item.sub_category || item.layer || '').toLowerCase().trim();
    // The STORED subcategory is 'Category>Sub' ('Cook & Hydration 🍳>Food',
    // 'Sleep 🛌>Top'). Resolve the SUB half before matching keywords: the
    // category half is not a role, and matching it made every kitchen item
    // `cookware` ('Cook…') and the sleep tee / sleep mask a `bag` ('Sleep…') —
    // one wrong class then collapsed three kitchen rows into one pick during
    // the recommended-list pass, so the two the selector dropped came back as
    // "not packed" recommendation rows of items the user already owned (user
    // report). The engine's canonical classifier, `GearKit.layerFor`, strips
    // the same prefix; keep the two in step (pinned by the drift test in
    // GearPackCore.tests.js).
    var _gt = sub.lastIndexOf('>');
    if (_gt >= 0) sub = sub.slice(_gt + 1).trim();
    if (sub.indexOf('winter fuel') >= 0) return LAYERS['winter-fuel'];
    // PERSONAL ELECTRONICS ARE NOT PHONES (user report 2026-11-22: "White
    // Bluetooh Earphones" — filed Other, tagged electronics — captioned
    // "Essentials · Mobile" because 'earphones' contains 'phone'). The
    // taxonomy's own classifier files headphones/earbuds under Other >
    // Electronics, so this reads the same words and answers the same pair; the
    // phone rule below stays for actual phones.
    if (/\b(?:earphones?|earbuds?|headphones?|headsets?|speakers?)\b/.test(rawName)) return LAYERS.other;
    // The PHONE is its OWN role — the same role the engine's classifier names
    // (`GearKit.LAYER_CLASSIFIER.Essentials.phone`) — not a generic accessory.
    // Without this an owned "iPhone"/"Mobile Phone" fell all the way to the
    // `accessory` fallback and wore the caption "Accessory · Detail", a filing
    // the closet never uses for a phone (user report: it should read the phone
    // role). NAME-first and placed BEFORE the `accessor` subcategory rule
    // below: a phone filed under an Accessories sub must not keep the wrong
    // caption. Keywords mirror the engine's own list so the two stay in step.
    // …in the reader's language too. The list was English-only, so a closet row
    // called "Teléfono móvil" ("móvil" carries an accent, so the bare
    // `indexOf('mobile')` missed it as well) fell through to the accessory
    // fallback: the coverage scan could not see the phone it was looking at and
    // still asked for one. Measured on the hero's debug list — "Mobile Phone"
    // named as not packed beside a ticked "Teléfono móvil" (user report
    // 2026-11-29: "but we do have").
    // A PHONE'S ACCESSORIES ARE NOT THE PHONE (user report 2026-12-10). The
    // phone rule below matches the WORD, so a "Bike Mobile Holder Clip", a
    // "Phone Case" and a "Phone Charger" all read as the phone role and one
    // 70 g holder covered the trip's Mobile requirement. The predicate is the
    // ENGINE's (`GearKit.isPhoneAccessoryName`) — the drift sweep pins the two
    // classifiers, and a second word list here is how they stop agreeing.
    var phoneAccessory = false;
    try {
      var _gkPhone = _gk();
      phoneAccessory = !!(_gkPhone && typeof _gkPhone.isPhoneAccessoryName === 'function'
        && _gkPhone.isPhoneAccessoryName(rawName));
    } catch (_) { phoneAccessory = false; }
    if (phoneAccessory) return LAYERS.other;
    if (/\b(?:phone|smartphone|cell ?phone|iphone|mobile|tel[eé]fonos?|celulares?|m[oó]vil(?:es)?)\b/.test(rawName)) return LAYERS.phone;
    // Eyewear has no role of its own: sunglasses, goggles and "eye protection"
    // are CLOTHING accessories, so they answer the Accessories requirement. The
    // rule still runs NAME-first (like the phone) because the taxonomy files a
    // `Clothing 🧥 > Sun Protection` row under Essentials, and the `sun` sub rule
    // below would otherwise read sunglasses as the SUNSCREEN role — the pack
    // would stop asking for sunscreen the moment the user owned a pair
    // (user request: recommend sunglasses as sun protection).
    if (rawName.indexOf('sunglass') >= 0 || rawName.indexOf('eye protection') >= 0 ||
        rawName.indexOf('goggles') >= 0) return LAYERS.accessory;
    // The pack liner, name-first (the engine's own Essentials role): it backs up
    // the shell under heavy rain, and without this it classified as a generic
    // Accessory and lost the caption the shell row wears.
    // The cover is the OUTSIDE half of the pack's waterproofing, matched before
    // the liner so "Pack Cover" cannot be read as a liner.
    if (rawName.indexOf('pack cover') >= 0 || rawName.indexOf('rain cover') >= 0 ||
        rawName.indexOf('waterproof cover') >= 0) return LAYERS.cover;
    if (rawName.indexOf('pack liner') >= 0 || rawName.indexOf('liner bag') >= 0) return LAYERS.liner;
    // The canonical SUBCATEGORY names the role even when the item's own name
    // does not ('Trash Bag Liner'). This must run BEFORE the generic pack token
    // below: that rule reads 'Pack Liner' as CARRY, which made a liner the
    // trip's one carry item and filtered the actual backpack out of the list
    // (user report: the Backpack group showed only the liner/cover suggestions,
    // not the pack the user owns).
    if (sub.indexOf('pack liner') >= 0 || sub.indexOf('liner bag') >= 0) return LAYERS.liner;
    if (sub.indexOf('waterproof cover') >= 0 || sub.indexOf('pack cover') >= 0 || sub.indexOf('rain cover') >= 0) return LAYERS.cover;
    // The OTHER role: a row that STATES the canonical Other category is that
    // category's row — the multi-tool, the pack liner — and wears its layer
    // ('Other · Kit'), never the generic `accessory` fallback. `LAYERS.other`,
    // `LAYER_CLS_SUB.other` and `SUG_LAYER_MAP.Other` all existed; this is the
    // `_layer` rule that makes them REACHABLE, so a packed Other row stops
    // captioning 'Accessory · Detail' beside a popover whose own category badge
    // already reads '📦 Other' (user report: the Multi-tool row).
    //
    // `_statedCategory` is the seam, not a bare `category === 'Other'`: it is
    // the ONE reader that separates a row that really IS Other from one that
    // merely could not be classified (its own comment covers the difference),
    // and it re-resolves through the taxonomy, so a row filed Other whose sub
    // names another category's canonical sub — a Sunscreen stored as
    // `Other > Sun Protection` — is reclassified to Essentials and answered by
    // the sub rules below instead. The synthetic probes `_layer` is called with
    // (name/sub only, no category) state none and keep their name/sub answers.
    // Placed after the phone rule so a phone filed under Other still reads its
    // own role; the engine answers the same pair the same way
    // (`GearKit.layerFor(item, 'Other')`), pinned by the drift sweep below.
    if (_statedCategory(item) === 'Other') return LAYERS.other;
    // NAME-FIRST insulation, the engine's rule and its answer. `shell` is a
    // broad outerwear bucket, so a Down Parka filed under `Clothing > Shell`
    // used to classify as a shell here and then SATISFY a rain requirement —
    // the checklist offered a down bag where the optimizer named a Fleece /
    // Grid Layer. The probe is the engine's own (`isInsulatingGarment`), not a
    // second copy of its word list, and it is guarded by the same water/wind
    // test, so "Rain Shell" and "Softshell Pants" keep the answers they had.
    var gkIns = _gk();
    if (gkIns && typeof gkIns.isInsulatingGarment === 'function'
      && gkIns.isInsulatingGarment(rawName)
      && !/shell|rain|waterproof/.test(rawName)) {
      return LAYERS.insulation;
    }
    // WORN roles answer from the item's own NAME before the generic baselayer
    // token does (user report: "Ankle Liner Socks … (active layer → socks)
    // should usually be worn") — a worn layer filed as `Clothing > Active` is a
    // filing slip, and the name is the better signal. The engine owns the words
    // (`GearKit.wornRoleByName`, the same seam `isInsulatingGarment` above is),
    // so this stays a question, not a second list, and the two classifiers
    // cannot drift (pinned by GearPackCore.tests.js).
    if (gkIns && typeof gkIns.wornRoleByName === 'function') {
      var worn = gkIns.wornRoleByName(rawName);
      if (worn && (sub.indexOf('active') >= 0 || sub.indexOf('base') >= 0)) {
        if (worn === 'socks') return LAYERS.socks;
        if (worn === 'shoes') return LAYERS.shoes;
        if (worn === 'gloves') return LAYERS.gloves;
      }
    }
    if (sub.indexOf('active') >= 0 || sub.indexOf('baselayer') >= 0 || sub.indexOf('base layer') >= 0 || sub.indexOf('hiking clothing') >= 0) return LAYERS.active;
    // 'Static' is the Clothing static role, so the subcategory alone answers
    // it (the engine reads the same token) — an insulation garment whose NAME
    // says nothing ('Patagonia R1') is still the static layer. The pre-rename
    // value 'Camp Layer' keeps matching for an item the store migration has
    // not reached yet.
    if (sub.indexOf('static') >= 0 || sub.indexOf('insulation') >= 0 || sub.indexOf('warmth') >= 0 || sub.indexOf('midlayer') >= 0 || sub.indexOf('mid layer') >= 0 || sub.indexOf('fleece') >= 0 || sub.indexOf('puffy') >= 0 || sub.indexOf('camp') >= 0) return LAYERS.insulation;
    if (sub.indexOf('shell') >= 0 || sub.indexOf('rain') >= 0 || sub.indexOf('weather protection') >= 0 || sub.indexOf('outerwear') >= 0 || sub.indexOf('wind') >= 0) return LAYERS.shell;
    if (sub.indexOf('bottom') >= 0 || sub.indexOf('pant') >= 0 || sub.indexOf('short') >= 0 || sub.indexOf('tights') >= 0) return LAYERS.bottom;
    if (sub.indexOf('sock') >= 0) return LAYERS.socks;
    if (sub.indexOf('shoe') >= 0 || sub.indexOf('footwear') >= 0 || sub.indexOf('boot') >= 0 || sub.indexOf('trail') >= 0) return LAYERS.shoes;
    if (sub.indexOf('glove') >= 0 || sub.indexOf('mitten') >= 0) return LAYERS.gloves;
    // The Clothing accessory FILING subs are the engine's ONE `acc` role —
    // `GearKit.layerFor` maps 'head' / 'neck' / 'accessories' from its own
    // table. The pack had rules for 'accessor' but none for Head or Neck, so
    // THOSE items were classified by their NAME: "Blue Hat Bennie - Merino"
    // and "Blue Neck Warmer Merino" hit the `merino` token and became ACTIVE
    // layers. The checklist then had no accessory answer while the optimizer
    // kept drawing the Head and Neck columns (user report 2026-11-24: "the
    // gear optimizer recommends a clothing → neck accessory, static item as
    // well however in the gear checklist shows different recommendations and
    // missing data — we need 1 source of truth"). ANCHORED tokens: 'Headlamp'
    // is Essentials' own sub, not headwear.
    if (/(^|>)\s*head\s*$/i.test(sub) || sub.indexOf('head protection') >= 0) return LAYERS.accessory;
    if (/(^|>)\s*neck\s*$/i.test(sub)) return LAYERS.accessory;
    // Sleep clothing + sleep accessories: the pack's own roles ('top' is one of
    // the engine's Sleep layers; the Sleep 'Accessories' sub is not a bag).
    if (sub.indexOf('accessor') >= 0) return LAYERS.accessory;
    if (sub.indexOf('top') >= 0) return LAYERS.top;
    // Shelter accessories are their OWN roles (the SUGGEST catalog and the
    // engine's anyOf group speak them too); they must be resolved BEFORE the
    // generic tent/shelter rule, or every member of the Shelter category wears
    // the tent class (a groundsheet whose Shelter prefix won as a TENT before
    // the prefix strip).
    if (sub.indexOf('groundsheet') >= 0 || sub.indexOf('ground sheet') >= 0 || sub.indexOf('polycro') >= 0) return LAYERS.ground;
    if (sub.indexOf('stake') >= 0) return LAYERS.stakes;
    if (sub.indexOf('tarp') >= 0) return LAYERS.tarp;
    if (sub.indexOf('bivy') >= 0 || sub.indexOf('bivouac') >= 0) return LAYERS.bivy;
    if (sub.indexOf('tent') >= 0 || sub.indexOf('shelter') >= 0) return LAYERS.tent;
    // The COMPANION's bed is its own role, never the human sleep system's.
    // `Companion 🐕>Dog Sleep` arrives here as a sub containing 'sleep', so the
    // generic Sleep rules immediately below claimed it ('sleep' → bag) while the
    // engine calls the same row `dog-sleep` (GearKit.layerFor's Companion branch
    // reads the sub first). That one wrong class is what let the row keep a
    // recommendation the trip does not have: the DAY shape removes the
    // `dog-sleep` ROLE, and the pack was not presenting one, so the pad fell
    // through the advice rules as "out of the plan → optional" and the owned row
    // wore ✨ Recommended on a hike with no night in it (user report). The
    // category is part of the test so a human `Sleep > Dog Sleep` row cannot fall
    // into the pet's role.
    if (_statedCategory(item) === 'Companion'
      && (sub.indexOf('sleep') >= 0 || sub.indexOf('bed') >= 0)) return LAYERS['dog-sleep'];
    if (sub.indexOf('pad') >= 0 || sub.indexOf('mat') >= 0) return LAYERS.pad;
    if (sub.indexOf('bag') >= 0 || sub.indexOf('quilt') >= 0 || sub.indexOf('sleep') >= 0) return LAYERS.bag;
    if (sub.indexOf('stove') >= 0) return LAYERS.stove;
    if (sub.indexOf('cook') >= 0) return LAYERS.cookware;
    // 'Hydration' is a FILING sub of Cook & Hydration (where the plan-derived
    // AUTO rows live), not a new layer role: it maps onto an EXISTING one so the
    // optimizer's matrix keeps one column per layer key. 'nutrition' is the
    // RETIRED sub name (GearTaxonomy.SUBCATEGORY_ALIASES reads it as 'Food');
    // the token stays so a row the one-pass store heal has not rewritten still
    // buckets into Food rather than a section no surface publishes.
    // `hydration` therefore answers `bottle` HERE TOO — `GearKit.layerFor` says
    // the same, and this pair drifted apart: the pack filed the derived Water
    // Carry row as `filter` while the engine called it `bottle`, so the row wore
    // the wrong layer strip beside a sub-section that said Hydration (the drift
    // sweep in GearPackCore.tests.js is what pins the two together).
    if (sub.indexOf('bottle') >= 0 || sub.indexOf('bladder') >= 0 || sub.indexOf('reservoir') >= 0 || sub.indexOf('dromedary') >= 0 || sub.indexOf('hydration') >= 0) return LAYERS.bottle;
    if (sub.indexOf('water') >= 0 || sub.indexOf('filter') >= 0) return LAYERS.filter;
    if (sub.indexOf('food') >= 0 || sub.indexOf('nutrition') >= 0 || sub.indexOf('snack') >= 0) return LAYERS.food;
    if (sub.indexOf('navigation') >= 0 || sub.indexOf('nav') >= 0 || sub.indexOf('map') >= 0 || sub.indexOf('compass') >= 0 || sub.indexOf('gps') >= 0) return LAYERS.nav;
    if (sub.indexOf('first aid') >= 0 || sub.indexOf('medical') >= 0 || sub.indexOf('med') >= 0) return LAYERS.first;
    if (sub.indexOf('lighting') >= 0 || sub.indexOf('light') >= 0 || sub.indexOf('headlamp') >= 0 || sub.indexOf('torch') >= 0) return LAYERS.light;
    if (sub.indexOf('repair') >= 0 || sub.indexOf('tool') >= 0 || sub.indexOf('knife') >= 0) return LAYERS.repair;
    if (sub.indexOf('sunglass') >= 0) return LAYERS.accessory;
    if (sub.indexOf('eyewear') >= 0) return LAYERS.accessory;
    if (sub.indexOf('sun') >= 0) return LAYERS.sun;
    if (sub.indexOf('dog') >= 0 || sub.indexOf('pet') >= 0 || sub.indexOf('companion') >= 0) return LAYERS.dog;
    if (sub.indexOf('carry') >= 0 || sub.indexOf('pack') >= 0 || sub.indexOf('backpack') >= 0) return LAYERS.carry;

    var name = ((item && (item.name || item.item)) || '').toLowerCase();
    // Trekking poles: their own Essentials role, checked before the generic
    // `lamp` name rule and before any sub keyword can claim them ('Ultralight
    // Carbon Trekking Poles' was falling to the generic accessory role). Kept
    // in step with `GearKit.layerFor`.
    var _poleCat = _statedCategory(item);
    if ((!_poleCat || _poleCat === 'Essentials')
        && (sub.indexOf('pole') >= 0 || (name.indexOf('pole') >= 0 && /\bpoles?\b/.test(name)))) return LAYERS.poles;
    if (name.indexOf('pad') >= 0 || name.indexOf('xlite') >= 0 || name.indexOf('neoair') >= 0) return LAYERS.pad;
    if (name.indexOf('quilt') >= 0 || name.indexOf('sleeping bag') >= 0 || name.indexOf('aegismax') >= 0) return LAYERS.bag;
    // A ground cloth answers BEFORE the shelter does, on the NAME as well as
    // the subcategory. "Tent Footprint" contains "tent", so the shelter rule
    // below used to claim it and the pack then disagreed with the engine,
    // which has always folded a footprint into `ground`. Same precedence the
    // engine's classifier uses.
    if (name.indexOf('groundsheet') >= 0 || name.indexOf('ground sheet') >= 0 || name.indexOf('polycro') >= 0 ||
        name.indexOf('footprint') >= 0 || name.indexOf('foot print') >= 0) return LAYERS.ground;
    if (name.indexOf('tent') >= 0 || name.indexOf('shelter') >= 0 || name.indexOf('tarp') >= 0 || name.indexOf('bivy') >= 0) return LAYERS.tent;
    if (name.indexOf('sun hoody') >= 0 || name.indexOf('base') >= 0 || name.indexOf('merino') >= 0 ||
        name.indexOf('shirt') >= 0 || name.indexOf('t-shirt') >= 0 || name.indexOf('tee') >= 0 ||
        name.indexOf('long sleeve') >= 0 || name.indexOf('tank') >= 0) return LAYERS.active;
    if (name.indexOf('puffy') >= 0 || name.indexOf('down') >= 0 || name.indexOf('insulated') >= 0 || name.indexOf('fleece') >= 0) return LAYERS.insulation;
    if (name.indexOf('shell') >= 0 || name.indexOf('rain') >= 0 || name.indexOf('hardshell') >= 0) return LAYERS.shell;
    if (name.indexOf('pants') >= 0 || name.indexOf('bottom') >= 0 || name.indexOf('short') >= 0) return LAYERS.bottom;
    // SLEEP CLOTHING BY NAME, before the daywear Bottoms/Active rules can claim
    // it (user report 2026-12-10: "missing sleep bottoms"). A row saved without
    // a subcategory — or with a daywear one — is still what an overnight trip
    // wears in the bag, and the pack asks for it as Sleep's own `bottom` role.
    // `Sleep` has to be a WORD so a merino baselayer stays daywear.
    if (/\bsleep(?:ing)?\b/.test(name)) {
      if (/\b(?:bottoms?|leggings?|leggins?|tights?|pants?|shorts?)\b/.test(name)) return LAYERS.bottom;
      if (/\b(?:tops?|tees?|shirts?|t-?shirts?|hoodies?)\b/.test(name)) return LAYERS.top;
      if (/\b(?:masks?|eye masks?|earplugs?|ear plugs?|socks?|booties)\b/.test(name)) return LAYERS.accessory;
    }
    if (name.indexOf('sock') >= 0) return LAYERS.socks;
    if (name.indexOf('shoe') >= 0 || name.indexOf('boot') >= 0 || name.indexOf('microspik') >= 0) return LAYERS.shoes;
    if (name.indexOf('glove') >= 0 || name.indexOf('mitten') >= 0) return LAYERS.gloves;
    if (name.indexOf('stake') >= 0) return LAYERS.stakes;
    // Kit-category classification (Companion / Shelter / Cook & Hydration /
    // Essentials / Other): same name→layer mapping the optimizer's kit
    // checklists use, so owned kit items bucket into the canonical
    // subcategory sections like the recommendations do.
    if (name.indexOf('tarp') >= 0) return LAYERS.tarp;
    if (name.indexOf('bivy') >= 0 || name.indexOf('bivouac') >= 0) return LAYERS.bivy;
    if (name.indexOf('stove') >= 0 || name.indexOf('burner') >= 0) return LAYERS.stove;
    if (name.indexOf('pot') >= 0 || name.indexOf('pan') >= 0 || name.indexOf('cookware') >= 0 || name.indexOf('utensil') >= 0 || name.indexOf('spork') >= 0) return LAYERS.cookware;
    if (name.indexOf('filter') >= 0 || name.indexOf('purif') >= 0) return LAYERS.filter;
    if (name.indexOf('bottle') >= 0 || name.indexOf('bladder') >= 0 || name.indexOf('reservoir') >= 0 || name.indexOf('dromedary') >= 0) return LAYERS.bottle;
    if (name.indexOf('meal') >= 0 || name.indexOf('food') >= 0 || name.indexOf('snack') >= 0 || name.indexOf('trail mix') >= 0) return LAYERS.food;
    if (name.indexOf('map') >= 0 || name.indexOf('compass') >= 0 || name.indexOf('gps') >= 0 || name.indexOf('navigation') >= 0) return LAYERS.nav;
    if (name.indexOf('first aid') >= 0 || name.indexOf('fak') >= 0 || name.indexOf('medic') >= 0) return LAYERS.first;
    if (name.indexOf('headlamp') >= 0 || name.indexOf('flashlight') >= 0 || name.indexOf('lamp') >= 0) return LAYERS.light;
    if (name.indexOf('repair') >= 0 || name.indexOf('tape') >= 0 || name.indexOf('patch') >= 0 || name.indexOf('tweezer') >= 0) return LAYERS.repair;
    // Sunglasses are answered by the NAME-first eyewear rule at the top of this
    // function (it must run before the `Other`/sub rules — see there), so they
    // deliberately have no second copy here.
    if (name.indexOf('sunscreen') >= 0 || name.indexOf('sun screen') >= 0) return LAYERS.sun;
    if (name.indexOf('dog') >= 0) {
      if (name.indexOf('sleep') >= 0 || name.indexOf('bed') >= 0 || name.indexOf('blanket') >= 0 || name.indexOf('pad') >= 0) return LAYERS['dog-sleep'];
      return LAYERS.dog;
    }
    // …and a mount that names the pack is not the pack (see
    // `_isDeviceAccessoryName`): 'Backpack Camera Holder Clip' reached this
    // line on the word 'pack' and became the trip's carry row.
    if (_isDeviceAccessoryItem(item)) return LAYERS.other;
    if (name.indexOf('pack') >= 0 || name.indexOf('backpack') >= 0) return LAYERS.carry;
    return LAYERS.accessory;
  }

  // Backpack-as-gear: SINGLE source for "is this item the trip backpack?" —
  // the explicit isBackpack flag wins, then the CATEGORY, then the carry-layer
  // name/sub heuristics (_layer() routes pack names/subs to LAYERS.carry).
  // Shared by the missing-scan satisfaction check and the pack's capacity
  // advisory so the two can never disagree about which item is the pack.
  //
  // The CATEGORY check is the one that was missing, and it was missing for the
  // canonical item: a backpack the app itself filed under the Backpack
  // category stores `category: 'Backpack 🎒'` (GearTaxonomy.BACKPACK.storageId)
  // and is named after its model — 'Kestrel 28' — so it matches NEITHER the
  // name heuristic ('pack'/'backpack') NOR a sub heuristic, and was therefore
  // not a carry item at all. The consequences were both bad and both silent:
  // the capacity advisory ignored the pack the user actually owns, and the
  // missing-scan claimed NOT-IN-CLOSET for it. The second became routine the
  // moment a pack was recommended at every shape: a user with a backpack in
  // their closet was told to buy one. A `Dog Pack` and a `Pack Liner` are
  // still not stolen, because this asks the TAXONOMY (the one owner of the
  // Backpack key) rather than the name.
  // The pack's capacity in litres, as EVERY capacity surface reads it.
  //
  // `capacityL` is the stated field; a pack that only carries its comfort load
  // still states a size through it (1 L ≈ 250 g of comfortable load — the rule
  // gear-detection's auto-fill writes); and a NAME that states litres
  // ("Running Belt 1 L") states them too. The name is what matters most: an
  // item carrying neither field answered "no size" everywhere, so the pack's
  // capacity advisory stayed silent while a 1 L hip belt headlined a 2.31 kg
  // pack (user report 2026-11-20: "this backpack cannot carry that much").
  // Nothing is invented — a name with no litre token still answers null.
  function packCapacityL(item) {
    if (!item) return null;
    var stated = (item.capacityL != null && !isNaN(Number(item.capacityL))) ? Number(item.capacityL) : null;
    if (stated != null && stated > 0) return stated;
    var comfort = (item.comfortWeightG != null && !isNaN(Number(item.comfortWeightG))) ? Number(item.comfortWeightG) : null;
    if (comfort != null && comfort > 0) return Math.round(comfort / 250) || null;
    var m = String(item.name || item.item || '').match(/(\d+(?:\.\d+)?)\s*(?:l|liters?|litres?|lt|ltrs?)\b/i);
    if (m) {
      var v = parseFloat(m[1]);
      if (v >= 1 && v <= 200) return v;
    }
    return null;
  }

  // ── A DEVICE'S MOUNT IS NOT THE THING IT MOUNTS ON ─────────────────────
  // ONE predicate for the whole module: the name names a DEVICE (camera, phone,
  // GPS, bottle…) AND an accessory that carries it (holder, clip, mount…). The
  // idiom is the taxonomy's import rule — 'backpack' in
  // "Backpack Camera Holder Clip" says where it hangs, not what it is — and the
  // pack read the same words as a PACK itself: the item filled the trip's
  // carry role, wore the pack recommendation, and its 70 g stood in for a
  // backpack (user report 2026-12-10).
  var GP_DEVICE_WORD_RE = /\b(?:cameras?|gopro|cams?|phones?|smartphones?|mobiles?|gps|radios?|tripods?|bottles?|flasks?|keys?)\b/;
  var GP_DEVICE_ACCESSORY_RE = /\b(?:holders?|clips?|clamps?|mounts?|cradles?|brackets?|adapters?|attachments?|pouch(?:es)?|pockets?)\b/;
  function _isDeviceAccessoryName(name) {
    var tx = _tax();
    try {
      if (tx && typeof tx.isDeviceAccessoryName === 'function') return !!tx.isDeviceAccessoryName(name);
    } catch (_) { /* the local copy answers */ }
    var n = String(name == null ? '' : name).toLowerCase();
    return GP_DEVICE_WORD_RE.test(n) && GP_DEVICE_ACCESSORY_RE.test(n);
  }

  /** Filed AS the pack itself (its own Backpack category, or the `Pack` sub
   *  token) — which outranks the name. "Osprey Backpack with bottle holder"
   *  names a device AND an accessory word and is still a pack; the shape this
   *  refuses is a row filed somewhere else whose name merely mentions a pack.
   */
  function _isFiledAsPack(it) {
    if (!it) return false;
    var cat = String(it.category || '').toLowerCase();
    if (cat.indexOf('backpack') === 0 || cat.indexOf('🎒') !== -1) return true;
    var subs = Array.isArray(it.subcategory) ? it.subcategory.join('>') : String(it.subcategory || '');
    return /(^|>)\s*pack\s*$/i.test(subs);
  }

  function _isDeviceAccessoryItem(it) {
    if (!it || _isFiledAsPack(it)) return false;
    return _isDeviceAccessoryName(it.name || it.item || it._name);
  }

  /** Does this row STATE a subcategory that is not the pack itself?
   *
   * ONE rule for "is this row the pack" — the edit dialog's Pack Specs drawer,
   * the pack's carry requirement and the category routing all read it: a row
   * that states a subcategory and it is not `Pack` (or the legacy `Backpack`)
   * is gear that RIDES IN the pack. User report 2026-12-13: "don't treat this as
   * a backpack, as it is just an 'other' subcategory — the real backpack is the
   * one that has the pack subcategory". A row that states no subcategory (a
   * catalogue suggestion, a legacy row) keeps the flag/name path.
   */
  function _statedSubIsNotPack(it) {
    var sub = Array.isArray(it && it.subcategory)
      ? it.subcategory.join(' ')
      : String((it && it.subcategory) || '');
    if (!sub.trim()) return false;
    var tx = _tax();
    if (tx && typeof tx.isBackpackSubcategory === 'function') {
      try { return !tx.isBackpackSubcategory(it.subcategory); } catch (_) { /* the regex answers */ }
    }
    return !/(^|>|;)\s*pack\s*$/i.test(sub);
  }

  function _isCarryItem(it) {
    if (!it) return false;
    // THE SUB DECIDES THE PACK (user report 2026-12-13: "why a PACK is not
    // recommended here? fix it"). The flag is checked below, and the user's
    // waist belt still carries `isBackpack: true` from an old derive — so the
    // belt answered the CARRY requirement before the waist-belt test below could
    // refuse it, and the Backpack group showed the belt with ✨ and an empty
    // "✚ Pack" slot. The stated sub beats the flag, exactly as it does in the
    // dialog that writes the flag.
    if (_statedSubIsNotPack(it)) return false;
    // A PRODUCT THAT NAMES THE PACK IS NOT THE PACK (user report 2026-12-10:
    // "this is an other → electronics … why it was added in gear checklist as a
    // recommendation as a PACK subcategory"): a 70 g "Backpack Camera Holder
    // Clip", filed Other > Electronics, was listed as the trip's pack and wore
    // the pack recommendation — and 70 g stood in for a role the trip states.
    // 'backpack' in that name says where the clip hangs. The same shape the
    // import table refuses (GearTaxonomy's device-holder rule) and the phone
    // rule here refuses for a "Bike Mobile Holder Clip".
    //
    // It is checked BEFORE the flag: the flag is DERIVED from that same name by
    // the edit dialog, so `isBackpack: true` on this row is the bug, not the
    // evidence (see `_isBackpackItem`, which ignores it for the same reason).
    if (_isDeviceAccessoryItem(it)) return false;
    if (it.isBackpack === true) return true;
    // Backpack is also the CATEGORY that owns the pack's liner and cover. Those
    // are gear IN the pack, not the pack itself: treating the category alone as
    // carry made a liner satisfy the carry requirement and, in the checklist's
    // one-carry-per-trip filter, push the real backpack off the list.
    var cls = _layer(it).cls;
    if (cls === 'liner' || cls === 'cover') return false;
    // …nor is a pack ACCESSORY. A waist belt, hip belt, pouch or chest bag is
    // filed under Backpack — that category owns the pack and the things that
    // ride on it — but it is not what you carry the trip in. Answering the
    // carry role from the CATEGORY alone meant a 26 g "Invisible Travel Waist
    // Belt" satisfied it, so no backpack was ever recommended and the Backpack
    // group showed only an empty "✚ Pack" slot (user report 2026-11-23:
    // "what it is not recommending me a backpack?").
    var accText = String(it.name || it.item || '') + ' ' + String(it.subcategory || '');
    if (/\b(belts?|pouch(?:es)?|hip bags?|waist bags?|chest bags?|sport belts?|fanny packs?|bumbags?|holsters?)\b/i.test(accText)) return false;
    var tx = _tax();
    if (tx) {
      try {
        if (typeof tx.resolveCategory === 'function' && tx.resolveCategory(it) === tx.BACKPACK.key) return true;
        if (_catKey(_catOfItem(it)) === 'Backpack') return true;
      } catch (_) { /* taxonomy absent — fall through to the heuristics */ }
    }
    return cls === 'carry';
  }

  // Typical weights + on-body status for MISSING mandatory recommendations:
  // the item isn't in the closet yet, so there is no real data — show an
  // honest "~N g" estimate and whether the layer is worn or carried so the
  // missing row reads like a real pack row (user report: missing rows showed
  // neither grams nor worn/carry).
  // `insulation` (the Clothing STATIC layer: fleece / puffy / midlayer / camp
  // layer) is deliberately NOT in this table (user request: "STATIC clothing
  // should be marked as CARRY by default") — see the ONE definition below, in
  // the worn/consumed block, for the table itself and the rest of the rationale.

  // The three roles a requirement may be answered by NAME as well as by filing.
  // A name may CONFIRM its role; it may not STEAL another role's word: `_layer`
  // files "Water shoes socks" as socks (its sub is Socks), so the "shoes" in its
  // name used to satisfy the Trail Running Shoes requirement — the pack showed
  // two pairs of socks and no shoes, with the gap row wearing a Shoes heading
  // (user report 2026-11-24: "shows 2 items of socks, shoes is missing").
  var WORN_ROLE_CLS = { shoes: 1, socks: 1, gloves: 1 };

  // A GARMENT WORD IS A WORD, AND A FIBRE IS NOT A GARMENT.
  //
  // The layer matches below used bare substrings, so "short" answered BOTTOMS
  // inside "short-sleeve running shirt" and "merino" answered ACTIVE inside
  // "Blue Hat Bennie - Merino" (and inside merino gloves / socks / buff). The
  // pack therefore answered a cold trip's Clothing plan with a hat as the base
  // layer and the tee as the pants; because the hat had already been used up by
  // the Active slot, the Head and Neck rows were then skipped as duplicates —
  // "✚ Bottoms" and "✚ Neck" left empty beside a checklist that carried neither
  // (user report 2026-12-06: "1-4º degrees clothing for a hiking activity … in
  // the real trip we show, which it doesn't match. and bottom category is
  // missing and neck too"). The Gear Optimizer's own 1–4 °C row named a merino
  // base, the pants, the beanie and the buff — one plan, two lists.
  //
  // ONE copy of the two predicates, read by the layer MATCH and by the
  // presence scan, so the two halves cannot drift back apart.
  function _isActiveName(nm) {
    if (/\b(shirts?|tees?|t-?shirts?|tank tops?|hoodies?|hoodys?|baselayers?|base[ -]layers?|jerseys?|midlayers?)\b/.test(nm)) return true;
    // "Merino" names a FIBRE: a merino hat, buff, gloves or socks are not base
    // layers, so the fibre counts only beside a garment word.
    return /\bmerino\b/.test(nm) && /\b(tee|shirt|base|zip|crew|long[ -]?sleeve|short[ -]?sleeve)\b/.test(nm);
  }
  function _isBottomName(nm) {
    // `shorts` is the garment; "short-sleeve" / "short sleeve" is a sleeve
    // length and never a leg covering, which is what `indexOf('short')` read.
    return /\b(pants?|shorts|leggings?|trousers?|tights|joggers?|bottoms?)\b/.test(nm);
  }

  // THE ESTIMATE IS ASKED OF THE ENGINE. This module used to carry its own
  // `TYPICAL_LAYER_WEIGHTS` — a 31-key duplicate of `GearKit`'s
  // `TYPICAL_LAYER_ESTIMATE` that had already drifted (the engine's carry
  // entry was a dead `pack` key, and a surface reading either table gets a
  // different answer for the same layer). Estimation is the engine's job
  // ("estimations should be done by the gear engine"), so the table is
  // DELETED rather than kept as a "fallback": a fallback nobody can reach is
  // a second copy with extra steps, and the engine is a hard ordering
  // guarantee in the shell (index-shell imports `/js/services/GearKit.mjs`
  // ~180 lines before the first gear widget, and every mount runs long after
  // boot).
  //
  // Order is the ENGINE's order, not this module's: the catalog's own
  // per-item weight first (so a 'Down Parka' is the catalog's 450 g, not the
  // insulation layer's 350 g), then the layer's typical. Only then does the
  // weight the CALLER declared on the row apply — which is how a carry row
  // knows whether it is a 450 g daypack or a 1100 g overnight pack, and how
  // an unrecognised pack ('Kestrel 28') still gets the carry entry instead
  // of 0 g.
  //
  // No engine means no estimate (0), deliberately: an honest 0 is a visible
  // missing weight, where a private table would quietly answer a question
  // nobody asked.
  function _typicalWeight(item) {
    var cls = (item && item._layer && item._layer.cls) || '';
    var gk = _gk();
    if (gk && typeof gk.estimatedWeight === 'function') {
      var est = gk.estimatedWeight((item && (item.name || item.item)) || '', cls);
      if (est > 0) return est;
    }
    var own = Number(item && item.wt);
    return own > 0 ? own : 0;
  }

  // Does an owned closet item satisfy a mandatory layer recommendation? Mirrors
  // the same name/layer heuristics _detectMissingMandatory uses so "in closet"
  // matches agree with the requirement checks (user report: a valid t-shirt in
  // the closet was still flagged NOT IN CLOSET).
  // `band` (optional band rank, see the TEMP_IDX lookup in
  // _detectMissingMandatory) makes the accessory match band-aware:
  // sub-freezing (rank ≤ 1) needs a WARM hat —
  // a sun cap is NOT a warm beanie — while milder bands accept any headwear
  // (sun cap / buff / beanie), so a warm-band "Sun Hat / Cap" requirement is
  // satisfied by an owned Running Cap. When no band is passed (the closet-
  // drift snapshot scans), the strict warm-hat match is kept as the
  // conservative default. `category` is used by the recommendation gap scan:
  // layer names are scoped to their owning category, so a Clothing cap cannot
  // satisfy Sleep accessories and a Shelter footprint cannot satisfy the
  // primary shelter system. The optional argument keeps the generic drift /
  // compatibility callers unchanged.
  function _isAnyTempSleepAccessory(it) {
    if (!it) return false;
    var name = String(it.name || it.item || '').toLowerCase();
    if (!/sleep mask|earplug|eye mask/.test(name)) return false;
    return _itemTempKeys(it).indexOf('any') !== -1;
  }

  function _satisfiesLayer(it, cls, band, category, _pre) {
    if (!it) return false;
    if (!_pre && typeof it === 'object') {
      return _itemSatisfiesLayer(_ownedItemFacts(it), it, cls, band, category);
    }
    return _satisfiesLayerUncached(it, cls, band, category, _pre);
  }
  function _itemSatisfiesLayer(facts, it, cls, band, category) {
    if (!it) return false;
    var key = String(cls) + '\u0001' + (band == null ? '' : String(band))
      + '\u0001' + (category == null ? '' : _catKey(category));
    if (Object.prototype.hasOwnProperty.call(facts.satisfies, key)) return facts.satisfies[key];
    var out = false;
    try {
      out = _satisfiesLayerUncached(it, cls, band, category, {
        nm: facts.nm,
        lyr: facts.layer,
        actualCat: facts.catKey
      });
    } catch (_) { out = false; }
    facts.satisfies[key] = out;
    return out;
  }
  function _satisfiesLayerUncached(it, cls, band, category, _pre) {
    if (!it) return false;
    // The category guard, with ONE documented exception: the phone. A phone is
    // whatever it is called and wherever the user filed it — `_layer` resolves
    // it by NAME first, precisely so a phone filed under Accessories still reads
    // as the phone role — so demanding the category match would leave the same
    // false "this trip asks for a Mobile Phone" recommendation standing for
    // anyone who filed theirs as an accessory. Every other layer keeps the
    // guard: a stove filed under Electronics does not answer the stove ask.
    if (category != null && cls !== 'carry' && cls !== 'phone') {
      var wantedCat = _catKey(category);
      var actualCat = (_pre && _pre.actualCat != null) ? _pre.actualCat : _catKey(_catOfItem(it));
      if (wantedCat !== actualCat) return false;
    }
    var nm = (_pre && _pre.nm != null)
      ? _pre.nm
      : ((it.name || it.item || '') + ' ' + (it.category || '')).toLowerCase();
    var lyr = (_pre && _pre.lyr) || _layer(it);
    // …and a worn role may not borrow another worn role's word (WORN_ROLE_CLS):
    // an item the classifier files as socks does not answer the shoes ask, even
    // when its name contains "shoes", and vice versa.
    if (WORN_ROLE_CLS[cls] && WORN_ROLE_CLS[lyr.cls] && lyr.cls !== cls) return false;
    // NOTE: stricter than the flag loop's heuristics on purpose — this match
    // surfaces a CONCRETE item as the answer to a requirement, so bare 'base'
    // ('tent base plate') and bare 'hat' ('sun hat') must not match. Keep this
    // in lockstep with the requirement checks in _detectMissingMandatory.
    if (cls === 'active') return lyr.cls === 'active' || _isActiveName(nm);
    if (cls === 'bottom') return lyr.cls === 'bottom' || _isBottomName(nm);
    if (cls === 'shoes') return lyr.cls === 'shoes' || nm.indexOf('shoe') >= 0 || nm.indexOf('boot') >= 0 || nm.indexOf('runner') >= 0;
    if (cls === 'socks') return lyr.cls === 'socks' || nm.indexOf('sock') >= 0;
    if (cls === 'gloves') return lyr.cls === 'gloves' || nm.indexOf('glove') >= 0 || nm.indexOf('mitten') >= 0 || nm.indexOf('mitt') >= 0;
    if (cls === 'insulation') return lyr.cls === 'insulation' || nm.indexOf('puffy') >= 0 || nm.indexOf('down') >= 0 || nm.indexOf('fleece') >= 0;
    if (cls === 'shell') return lyr.cls === 'shell' || nm.indexOf('shell') >= 0 || nm.indexOf('rain') >= 0 || nm.indexOf('waterproof') >= 0;
    if (cls === 'pad') return lyr.cls === 'pad' || nm.indexOf('pad') >= 0 || nm.indexOf('mat') >= 0 || nm.indexOf('xlite') >= 0 || nm.indexOf('xtherm') >= 0;
    if (cls === 'bag') return lyr.cls === 'bag' || nm.indexOf('quilt') >= 0 || nm.indexOf('sleeping bag') >= 0;
    if (cls === 'tent') {
      // Shelter has three alternative SYSTEM layers, not one broad
      // "anything with tent in the name" role. Footprint/groundsheet/stakes
      // must not suppress the primary shelter recommendation.
      // THE NAME ANSWERS, NOT THE FILING (user report 2026-12-06: "no tent ?"
      // — a trip whose Shelter section held a footprint, a bike phone holder
      // and a pair of running tights got NO tent recommendation at all). `nm`
      // is name + CATEGORY, and its `shelter` test therefore said yes to every
      // row FILED in Shelter, however wrong that filing was: one misfiled
      // Stakes row answered the tent ask and the pack stopped asking for a
      // tent. A shelter system is named by its name or by its own layer.
      var shelterNm = String(it.name || it.item || '').toLowerCase();
      if (shelterNm.indexOf('footprint') >= 0 || shelterNm.indexOf('foot print') >= 0 ||
          shelterNm.indexOf('groundsheet') >= 0 || shelterNm.indexOf('ground sheet') >= 0 ||
          shelterNm.indexOf('stake') >= 0) return false;
      return lyr.cls === 'tent' || lyr.cls === 'tarp' || lyr.cls === 'bivy' ||
        shelterNm.indexOf('tent') >= 0 || shelterNm.indexOf('tarp') >= 0 ||
        shelterNm.indexOf('bivy') >= 0 || shelterNm.indexOf('shelter') >= 0;
    }
    // Kit-category layers (Companion / Shelter extras / Cook & Hydration /
    // Essentials / Other) — same name matching as _layer, so an owned stove
    // satisfies the stove recommendation, an owned dog harness satisfies dog
    // gear, etc. (one source of truth with the recommendation classifier).
    if (cls === 'top') return lyr.cls === 'top' || nm.indexOf('sleep top') >= 0 || nm.indexOf('sleep tee') >= 0 || nm.indexOf('sleep shirt') >= 0;
    if (cls === 'tarp') return lyr.cls === 'tarp' || nm.indexOf('tarp') >= 0;
    if (cls === 'bivy') return lyr.cls === 'bivy' || nm.indexOf('bivy') >= 0 || nm.indexOf('bivouac') >= 0;
    if (cls === 'ground') return lyr.cls === 'ground' || nm.indexOf('groundsheet') >= 0 || nm.indexOf('ground sheet') >= 0 || nm.indexOf('polycro') >= 0 || nm.indexOf('footprint') >= 0 || nm.indexOf('foot print') >= 0 || nm.indexOf('tyvek') >= 0;
    if (cls === 'stakes') return lyr.cls === 'stakes' || nm.indexOf('stake') >= 0;
    if (cls === 'stove') return lyr.cls === 'stove' || nm.indexOf('stove') >= 0 || nm.indexOf('burner') >= 0;
    if (cls === 'winter-fuel') return lyr.cls === 'winter-fuel' || /winter gas|isobutane|white gas|four[ -]season fuel|fuel mix/.test(nm);
    if (cls === 'cookware') return lyr.cls === 'cookware' || nm.indexOf('pot') >= 0 || nm.indexOf('pan') >= 0 || nm.indexOf('cookware') >= 0 || nm.indexOf('utensil') >= 0 || nm.indexOf('spork') >= 0;
    if (cls === 'filter') return lyr.cls === 'filter' || nm.indexOf('filter') >= 0 || nm.indexOf('purif') >= 0;
    if (cls === 'bottle') return lyr.cls === 'bottle' || nm.indexOf('bottle') >= 0 || nm.indexOf('bladder') >= 0 || nm.indexOf('reservoir') >= 0 || nm.indexOf('dromedary') >= 0;
    if (cls === 'food') return lyr.cls === 'food' || nm.indexOf('meal') >= 0 || nm.indexOf('food') >= 0 || nm.indexOf('snack') >= 0 || nm.indexOf('trail mix') >= 0;
    if (cls === 'nav') return lyr.cls === 'nav' || nm.indexOf('map') >= 0 || nm.indexOf('compass') >= 0 || nm.indexOf('gps') >= 0 || nm.indexOf('navigation') >= 0;
    if (cls === 'first') return lyr.cls === 'first' || nm.indexOf('first aid') >= 0 || nm.indexOf('fak') >= 0 || nm.indexOf('medic') >= 0;
    if (cls === 'light') return lyr.cls === 'light' || nm.indexOf('headlamp') >= 0 || nm.indexOf('flashlight') >= 0 || nm.indexOf('lamp') >= 0;
    if (cls === 'repair') return lyr.cls === 'repair' || nm.indexOf('repair') >= 0 || nm.indexOf('tape') >= 0 || nm.indexOf('patch') >= 0 || nm.indexOf('tweezer') >= 0;
    if (cls === 'sun') return lyr.cls === 'sun' || nm.indexOf('sunscreen') >= 0 || nm.indexOf('sun screen') >= 0;
    if (cls === 'dog') return lyr.cls === 'dog' || nm.indexOf('dog') >= 0;
    if (cls === 'dog-sleep') return lyr.cls === 'dog-sleep' || (nm.indexOf('dog') >= 0 && (nm.indexOf('sleep') >= 0 || nm.indexOf('bed') >= 0 || nm.indexOf('blanket') >= 0 || nm.indexOf('pad') >= 0));
    // The PHONE had NO case here, so every owned phone fell through to the
    // `return false` at the end: the coverage scan that decides "this trip asks
    // for a layer the pack does not cover" could never see a phone, whatever it
    // was called. An owned + packed "iPhone 15" therefore still produced a
    // "Mobile Phone" recommendation row — in the checklist's still-need list and
    // as the Pack advice card's only starter (user report: "I already have a
    // mobile phone added").
    //
    // The classifier is the whole rule here, not a second keyword list: `_layer`
    // already resolves phone / smartphone / cellphone / iphone / mobile to the
    // `phone` class (see its name-first phone rule), so trusting it is what keeps
    // the two from drifting.
    if (cls === 'phone') return lyr.cls === 'phone';
    // The LINER had no case here either, so every owned pack liner fell
    // through to the final `return false`: the coverage scan could never
    // see one, whatever it was called, and an owned "Waterproof Pack
    // Liner" still produced a missing-liner row — in the checklist's
    // still-need list and as the Active Trip score's "Missing essentials"
    // deduction (user report: "I have it in the closet"). Same rule as
    // the phone above: trust the classifier, which already resolves
    // "pack liner" / "liner bag" by name to the `liner` class.
    if (cls === 'liner') return lyr.cls === 'liner';
    // The COVER is the outside half of the pack waterproofing and has its own
    // classifier role. Without this branch an owned "Waterproof Pack Cover"
    // could never satisfy the plan's cover row: the kit block checked
    // `_satisfiesLayer` for every owned item, got false, and still reported
    // the cover as missing in Active Trip (user report: "but we do have this
    // in my closet"). Trust the classifier, which already resolves "pack
    // cover" / "rain cover" / "waterproof cover" to this role.
    if (cls === 'cover') return lyr.cls === 'cover';
    if (cls === 'other') return lyr.cls === 'other';
    // Headwear classification is band-aware (see the band param doc above).
    // A sun cap is NOT a warm beanie — see the 'Sun hat does NOT satisfy the
    // beanie recommendation' test — so sub-freezing stays strict, but a warm
    // band's Sun Hat / Cap requirement accepts any owned headwear.
    if (cls === 'accessory') {
      if (lyr.cls !== 'accessory') return false;
      // "Bennie" is how a reader's own merino hat is spelled (user report:
      // "Blue Hat Bennie - Merino"), and a bare "hat" is headwear at a warm
      // band. The name list must recognize both, or the scan reports a gap
      // the owned pick already fills and the pack names a second beanie.
      // A BALACLAVA is a warm head covering too (user report 2026-11-24: a
      // packed "Camouflage Balaclava Hat" still collected a Warm Beanie gap
      // row beside it, two recommendations in one Accessories subcategory).
      var isWarmHat = nm.indexOf('beanie') >= 0 || nm.indexOf('bennie') >= 0 || nm.indexOf('balaclava') >= 0 || nm.indexOf('warm hat') >= 0 || nm.indexOf('toque') >= 0 || nm.indexOf('thermal hat') >= 0 || nm.indexOf('knit hat') >= 0 || nm.indexOf('winter hat') >= 0;
      // A NECK WARMER IS AN ACCESSORY IN ANY LANGUAGE. The taxonomy's own
      // classifier already answers 'Neck' for "Braga de cuello"
      // (`_accessorySubForName`), but the words matched HERE were English, so an
      // owned Spanish buff left the gap scan asking for one: the hero's debug
      // list named "Buff / Neck Gaiter" as not packed beside the ticked
      // "Braga de cuello" (user report 2026-11-29: "but we do have"). Kept as
      // neck wear rather than "any accessory" so a cold trip's beanie ask is not
      // answered by a pair of sunglasses.
      var isNeckWear = nm.indexOf('buff') >= 0 || nm.indexOf('neck gaiter') >= 0
        || nm.indexOf('neck warmer') >= 0 || nm.indexOf('snood') >= 0
        || nm.indexOf('scarf') >= 0 || /braga|cuello|bufanda|pa[ñn]uelo/.test(nm);
      if (band == null || band <= 1) return isWarmHat || isNeckWear;
      return isWarmHat || isNeckWear || nm.indexOf('sun hat') >= 0 || /\bhat\b/.test(nm) || nm.indexOf('cap') >= 0;
    }
    // Backpack-as-gear: an owned backpack (explicit flag or carry-layer
    // classification via _isCarryItem) satisfies the carry recommendation —
    // the missing scan must not claim NOT-IN-CLOSET when the user owns a pack.
    if (cls === 'poles') return lyr.cls === 'poles' || nm.indexOf('pole') >= 0 || nm.indexOf('bast') >= 0;
    if (cls === 'carry') {
      return _isCarryItem(it);
    }
    return false;
  }

  // ── Category labels + icons (canonical GearTaxonomy) ──────────────
  // Single source of truth is src/services/GearTaxonomy.mjs, exposed through
  // the `window.GearTaxonomy` bridge (classic surfaces — GearClosetPanel,
  // GearEditDialog — reach it the same way; this module keeps the bridge read
  // so every consumer shares one enum). The bridge is loaded in the shell
  // module block before the widget mounts. `_tax()` returns the bridge or
  // null; when null (a test sandbox that has not injected the taxonomy, or a
  // failed load) the helpers degrade to a raw-label pass-through so the
  // widget never throws — the real enum is NOT duplicated here.
  var _taxCacheSrc;
  var _taxCacheVal = null;
  var _taxCacheSet = false;
  function _tax() {
    try {
      var tx = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
      if (_taxCacheSet && tx === _taxCacheSrc) return _taxCacheVal;
      _taxCacheSrc = tx;
      _taxCacheVal = tx;
      _taxCacheSet = true;
      return tx;
    } catch (_) { return null; }
  }

  // GearKit — canonical gear recommendation vocabulary (src/services/GearKit.mjs)
  // shared with the Gear Optimizer: same temperature bands + grading, same
  // best-for matcher, same SUGGEST catalog, same weight formatting. The shell
  // module block imports it (side-effect) before this widget mounts; `_gk()`
  // returns the bridge or null so the widget degrades instead of throwing
  // (same contract as `_tax()` — the real vocabulary is NOT duplicated here).
  function _gk() {
    try {
      return (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null;
    } catch (_) { return null; }
  }

  // The app-wide resolver for this module's own copy. Only the strings this
  // module added are routed through it; the pre-existing missing-row reasons
  // below are untouched hardcoded English (retire them one at a time, with
  // their own dictionary entries, rather than half-migrating a list).
  function _t(key, fallback) {
    // The shell's `globalT` echoes the KEY itself when neither locale carries
    // it (the contract audit D80 documents), so `globalT(key) || fallback` was
    // satisfied by the key and a missing dictionary entry rendered on screen
    // as `widget.gearpack.recBottom` — the label in the user's own row tooltip.
    // A key is not a translation: only a real resolution may win.
    //
    // Then the SECOND step of the chain `js/i18n-bridge.mjs`'s `resolveText`
    // documents — `window.i18nDict[key]` indexed by the persisted locale. This
    // module is deliberately import-free, so it cannot call the bridge, and
    // without this step a row's reason resolved through a DIFFERENT dictionary
    // than the badge label sitting next to it: the badge said "Recomendado"
    // while the reason it is appended to still said "Recommended". One string
    // must not be half-translated, and the bridge's own doc comment is the
    // contract this now follows rather than a second opinion about it.
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        var resolved = window.globalT(key);
        if (resolved && resolved !== key) return resolved;
      }
      if (typeof window !== 'undefined' && window.i18nDict) {
        var entry = window.i18nDict[key];
        if (typeof entry === 'string' && entry) return entry;
        if (entry && typeof entry === 'object') {
          var locale = 'en';
          try {
            var ls = window.localStorage;
            var saved = ls && ls.getItem('td_locale');
            if (saved === 'es' || saved === 'en') locale = saved;
          } catch (_) { /* storage unavailable — English */ }
          if (typeof entry[locale] === 'string' && entry[locale]) return entry[locale];
          if (typeof entry.en === 'string' && entry.en) return entry.en;
        }
      }
    } catch (_) { /* partial boot — fall back to English */ }
    return fallback;
  }

  // `_t` with `{token}` substitution, for the one reason string that carries
  // an interpolated capacity. Mirrors the widget's own `_tGpFormat` shape: the
  // FALLBACK is interpolated too, so a missing dictionary entry still renders
  // real copy rather than a literal `{tier}`.
  function _tWith(key, fallback, vars) {
    var out = _t(key, fallback);
    if (!vars) return out;
    for (var k in vars) {
      if (Object.prototype.hasOwnProperty.call(vars, k)) {
        out = String(out).split('{' + k + '}').join(String(vars[k]));
      }
    }
    return out;
  }

  // ── Item temperature range (item details) ──────────────────────────
  // Shared with the Gear Optimizer popover: an item's bestForTemp field is
  // a ';'-separated list of legacy tokens ('range_lt0', 'range15_18', …) or
  // the canonical short keys ('lt0', …); 'any' (or absent) means the item
  // counts for every band. Normalized via GearKit's canonical vocabulary so
  // both surfaces label a stored value identically (user request: "item
  // details, show the temperature range for that item").
  function _itemTempKeys(item) {
    var gk = _gk();
    // Accept the raw closet shape and the normalized optimizer shape. The
    // extra `temperature*` aliases are defensive only for older imported
    // records; `bestForTemp` remains the canonical source when present.
    var raw = item && (item.bestForTemp != null ? item.bestForTemp
      : (item.temp != null ? item.temp
        : (item.temperature != null ? item.temperature
          : (item.temperatureRange != null ? item.temperatureRange
            : (item.tempRange != null ? item.tempRange : '')))));
    var parts = [];
    if (Array.isArray(raw)) parts = raw.slice();
    else if (gk && typeof gk.splitMulti === 'function') parts = gk.splitMulti(raw);
    else if (raw != null && String(raw).trim()) parts = String(raw).trim().split(/[;|]/);
    if (!parts.length) return ['any'];
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var k = gk && typeof gk.normTempKey === 'function' ? gk.normTempKey(parts[i]) : String(parts[i] || '').toLowerCase().trim();
      if (k && out.indexOf(k) === -1) out.push(k);
    }
    return out.length ? out : ['any'];
  }

  // Human label for the range ('Any temp' / '15–18°C' / '0–2°C · 8–12°C').
  function _tempRangeLabel(keys) {
    var gk = _gk();
    var arr = Array.isArray(keys) && keys.length ? keys.slice() : ['any'];
    if (arr.indexOf('any') === -1 && gk && typeof gk.sortTempKeys === 'function') {
      arr = gk.sortTempKeys(arr);
    }
    if (arr.indexOf('any') !== -1) {
      // `_t`, not `globalT(key, fallback)`: the shell's resolver hands back the
      // KEY when a locale is missing it, and a truthy key sails past `||` — the
      // detail popover printed `widget.gearpack.anyTemp` where it meant "Any
      // temp". `_t` rejects a result equal to the key and reads the dictionary
      // directly.
      return _t('widget.gearpack.anyTemp', 'Any temp');
    }
    var labels = [];
    for (var i = 0; i < arr.length; i++) {
      var band = gk && typeof gk.tempByKey === 'function' ? gk.tempByKey(arr[i]) : null;
      labels.push(band && band.label ? band.label : arr[i]);
    }
    return labels.join(' \u00B7 ');
  }

  // Clothing layer → taxonomy subcategory for the create-dialog prefill —
  // the same vocabulary the Gear Optimizer's LAYER_COLS uses, so "Add to
  // Closet" opens the dialog on the right subcategory row (e.g. a bottom
  // suggestion lands on 'Bottoms').
  var GP_LAYER_SUB = {
    active: 'Active Layer', static: 'Static', shell: 'Shell', bottom: 'Bottoms',
    socks: 'Socks', shoes: 'Shoes', gloves: 'Gloves', acc: 'Accessories',
    pad: 'Pad', bag: 'Bag', tent: 'Tent', tarp: 'Tarp', bivy: 'Bivy',
    // The Backpack roles own taxonomy subs too (Pack / Pack Liner / Waterproof
    // Cover). Without them the Add-to-Closet prefill for a recommended pack
    // left `subcategory` undefined, so the item landed in the closet UNFILED
    // and its rows captioned the layer description instead of the sub the
    // closet groups under (user report: "the recommended backpack is using the
    // wrong subcategory" — the real pack was not recognised).
    carry: 'Pack', liner: 'Pack Liner', cover: 'Waterproof Cover'
  };

  // Layer class → canonical subcategory label (same vocabulary as
  // GP_LAYER_SUB, extended with the LAYERS classes that appear on owned item
  // rows: insulation→Static, accessory→Accessories). Used to bucket rows
  // into the canonical subcategory sections (user request: the pack shows the
  // same subcategories as the closet/optimizer even when empty).
  var LAYER_CLS_SUB = {
    active: 'Active Layer', insulation: 'Static', static: 'Static', shell: 'Shell',
    bottom: 'Bottoms', socks: 'Socks', shoes: 'Shoes', gloves: 'Gloves',
    acc: 'Accessories', accessory: 'Accessories',
    pad: 'Pad', bag: 'Bag', tent: 'Tent', tarp: 'Tarp', bivy: 'Bivy',
    // The pack's own role → the Backpack category's ONE subcategory. Without
    // this the carry row bucketed to nothing, the `Pack` sub read as empty and
    // the group grew an "+ Add gear" chip row under a recommendation it already
    // had — the row was painted and the group still read as a dead end.
    carry: 'Pack', liner: 'Pack Liner', cover: 'Waterproof Cover',
    // Kit-category layers → canonical subcategory sections (Companion /
    // Sleep extras / Shelter / Cook & Hydration / Essentials).
    'dog': 'Dog Gear', 'dog-sleep': 'Dog Sleep', top: 'Top',
    ground: 'Groundsheet', stakes: 'Stakes',
    stove: 'Stove', 'winter-fuel': 'Winter Fuel', cookware: 'Cookware', filter: 'Filter', bottle: 'Bottle', food: 'Food',
    nav: 'Navigation', phone: 'Mobile', first: 'First Aid', hygiene: 'Hygiene',
    light: 'Headlamp', poles: 'Poles', repair: 'Repair', sun: 'Sun Protection',

    electronics: 'Electronics',
    other: 'Other'
  };

  // Canonical subcategory a row belongs to, or null when it matches none of
  // the category's taxonomy subs (legacy/uncategorized rows stay flat). The
  // stored subcategory caption wins ('Active Layer · Sun Protection' → the
  // first token that matches), then the layer-class mapping ('insulation' →
  // 'Static') so a row with no stored sub still lands under its layer
  // header instead of being orphaned.
  // Which of Clothing's accessory FILING subs a row's own name answers. Both
  // (Head / Neck) are the engine's one `acc` role; this only decides the
  // section the pack paints the row under, so a beanie (and every pair of
  // glasses) lands in Head and a buff in Neck. There is no general bucket: it
  // was retired because the catalog can only recommend headwear, neckwear and
  // eyewear, so a third section could never be filled (2026-11-30).
  function _accessorySubForName(row) {
    var nm = String((row && (row._name || row.name || row.item)) || '').toLowerCase();
    if (!nm) return '';
    var tax = _tax();
    if (tax && typeof tax.accessorySubForName === 'function') {
      try {
        var sub = tax.accessorySubForName(nm);
        if (sub) return sub;
      } catch (_) { /* fall through to the local copy */ }
    }
    if (/\b(buffs?|neck gaiters?|neck warmers?|neck tubes?|bandanas?|scarves?|scarfs?|snoods?|bragas?(?:\s+de\s+cuello)?|cuellos?|pañuelos?)\b/.test(nm)) return 'Neck';
    if (/\b(hats?|beanies?|bennies?|caps?|balaclavas?|headbands?|visors?|toques?|sombreros?|helmets?)\b/.test(nm)) return 'Head';
    return '';
  }

  function _rowSub(row, isMissing, canonSubs) {
    if (!row || !canonSubs || !canonSubs.length) return null;
    var match = function (name) {
      var n = String(name == null ? '' : name).trim().toLowerCase();
      if (!n) return null;
      for (var i = 0; i < canonSubs.length; i++) {
        if (String(canonSubs[i]).toLowerCase() === n) return canonSubs[i];
      }
      return null;
    };
    // ROLE FIRST. A row's section is the ROLE the trip asked for, not the
    // stored filing it happens to carry: a fleece filed under 'Active Layer'
    // is the trip's Static layer, and a shoes recommendation matched to a
    // closet item filed 'Socks' is still the Shoes row. Reading the stored
    // caption first put both of those in the SAME section as a different-role
    // row, which is how Clothing › Active Layer showed two recommendations and
    // Socks showed socks plus a shoe (user report 2026-11-24: "don't recommend
    // multiple items for the same subcategory"). The stored filing is still
    // the FALLBACK when the role names no section of its category.
    var cls = (row._layer && row._layer.cls) || (isMissing ? '' : (_layer(row).cls || ''));
    // NO SUBCATEGORY JUMP (user report 2026-12-13: "why this item is treated as
    // a backpack-pack? if it's a backpack-other ??? we cannot jump
    // subcategories!"). This block used to pull every row carrying
    // `isBackpack: true` into Pack, to fill an empty Pack section. The flag is
    // not the filing: the edit dialog derived it from the CATEGORY, so a waist
    // belt filed Backpack › Other carried it and moved itself into Pack on
    // screen — a different section from the one the closet shows. The stored
    // filing (and, failing that, the role below) decides the section; an
    // un-filed bag still lands in Pack through the `carry` role.
    // The two accessory filing targets share one role, so the NAME decides
    // between Head and Neck.
    if (cls === 'acc' || cls === 'accessory') {
      var accHit = match(_accessorySubForName(row));
      if (accHit) return accHit;
    }
    // A tag that names one of this category's own subs is an explicit filing
    // statement (Other > Electronics): keep it ahead of the role mapping.
    var tagHit = match(_declaredSubFromTags(row, _catOfItem(row)));
    if (tagHit) return tagHit;
    var roleHit = match(LAYER_CLS_SUB[cls]);
    // The acc/accessory class is shared by Clothing (Head / Neck) and Sleep
    // (Accessories). `LAYER_CLS_SUB` names the Sleep target, so a Clothing row
    // whose name answered neither lands on 'Accessories' — a label Clothing no
    // longer declares, which would drop the row out of every section. Ask the
    // CATEGORY's own list for the role instead: Clothing answers Head, Sleep
    // answers Accessories, and a category that declares neither still falls
    // through to the caption below.
    if (!roleHit && (cls === 'acc' || cls === 'accessory')) {
      roleHit = match('Head') || match('Accessories');
    }
    if (roleHit) return roleHit;
    // Last: the item's own stored subcategory, for roles this category names
    // no section for (legacy rows, kit categories).
    var cap = _subCaption(row) || '';
    if (cap) {
      var tokens = cap.split('·');
      for (var ti = 0; ti < tokens.length; ti++) {
        var capHit = match(tokens[ti]);
        if (capHit) return capHit;
      }
    }
    return null;
  }

  // ONE RECOMMENDATION PER SUBCATEGORY (user request 2026-11-24). The trip's
  // plan can badge two owned items whose roles both land in the same visible
  // section; showing both reads as two answers to one question. The user's own
  // packed rows are never dropped (presence is their statement) — only the
  // unpresented recommendation rows compete, and the engine's pick wins a tie
  // over an unselected EXTRA. Rows with no section are left alone (nothing to
  // compare them by).
  function gearPackOnePerSub(rows, opts) {
    if (!Array.isArray(rows) || !rows.length) return Array.isArray(rows) ? rows : [];
    var o = opts || {};
    if (typeof o.subOf !== 'function') return rows;
    var isPresent = typeof o.isPresent === 'function' ? o.isPresent : function () { return false; };
    var isPick = typeof o.isPick === 'function' ? o.isPick : function () { return false; };
    // A ROW THAT IS ALREADY ON THE LIST CLOSES ITS SECTION — it is not only
    // exempt from the vote, it IS the answer, so nothing else may be drawn
    // beside it.
    //
    // Presence short-circuited the loop (`push(r); continue;`) WITHOUT
    // recording the section it filled, so every badged closet row in that
    // section was still free to win it: after ONE autofill press an empty
    // pack drew two rows per subcategory — Running Tights + UL Insulated
    // Pants, Thermal Gloves / Wind Mitts + Warm Gloves, Insulated Running
    // Jacket + UL Windbreaker, Trail Running Shoes + UL Storm Boots, Down
    // Jacket + Fleece / Grid Jacket, Multi-tool + Repair Kit / Tape (user
    // report 2026-12-01: "still a similar issue", after the write-side dedupe
    // had already made the LIST one row per slot — the extra row was the
    // closet's own copy of a role the list had answered). The section is the
    // unit the reader sees (`data-gp-sub`), so it is the unit that holds one
    // answer.
    var subOfRow = [];
    var heldSub = {};
    for (var s = 0; s < rows.length; s++) {
      var sr = rows[s];
      var sSub = sr ? (o.subOf(sr) || '') : '';
      subOfRow.push(sSub);
      if (!sr || !sSub || !isPresent(sr)) continue;
      heldSub[_catOfItem(sr) + '::' + sSub] = true;
    }
    var best = {};
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r) continue;
      // The user's own rows are never dropped, and they may be several: a
      // pack can legitimately carry two ticked items filed together.
      if (isPresent(r)) { out.push(r); continue; }
      var sub = subOfRow[i] || '';
      if (!sub) { out.push(r); continue; }
      var key = _catOfItem(r) + '::' + sub;
      if (heldSub[key]) continue;   // this section is already answered
      var score = (isPick(r) ? 2 : 0) + (r._badge ? 1 : 0);
      if (!Object.prototype.hasOwnProperty.call(best, key)) {
        best[key] = { score: score, at: out.length };
        out.push(r);
      } else if (score > best[key].score) {
        out[best[key].at] = r;
        best[key].score = score;
      }
    }
    return out;
  }

  // Match a missing-row recommendation to its GearKit SUGGEST entry (exact
  // name, or catalog name as a prefix — the pack's rows like 'Trail Pants /
  // Shorts' are the catalog's own picks, a couple carry extra words e.g.
  // 'Rain Shell (Waterproof Jacket)'). Returns null for rows with no catalog
  // pick so the create dialog falls back to name + category only.
  function _suggestForName(name) {
    var gk = _gk();
    if (!gk || !gk.SUGGEST) return null;
    // Both spellings: a row created/imported under the reader's language still
    // carries the catalogue entry's weight, icon and rating bands.
    if (typeof gk.catalogEntryForName === 'function') {
      var hit = gk.catalogEntryForName(name, { prefix: true });
      if (hit && hit.entry) return hit.entry;
    }
    for (var c in gk.SUGGEST) {
      if (!Object.prototype.hasOwnProperty.call(gk.SUGGEST, c)) continue;
      var list = gk.SUGGEST[c];
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (e && e.name && (e.name === name || name.indexOf(e.name) === 0)) return e;
      }
    }
    return null;
  }

  // The trip's activity (draft → shared activity id) or 'any' when the draft
  // doesn't carry one — used to match the same best-for conditions the Gear
  // Optimizer's activity rows use.
  function _tripActivityKey() {
    var gk = _gk();
    try {
      var draft = _readDraft();
      var act = draft && draft.activity;
      if (act && gk) return gk.normActivityId(act);
      if (act) return String(act).toLowerCase();
    } catch (_) {}
    return 'any';
  }

  var _wornStateCacheRaw = null;
  var _wornStateCacheVal = null;
  // Read-only view for per-row Counts-As checks (no clone per row).
  function _getWornStateReadOnly() {
    try {
      var raw = _gearGet('td_gear_worn_state');
      if (raw === _wornStateCacheRaw && _wornStateCacheVal) return _wornStateCacheVal;
      var parsed = raw ? JSON.parse(raw) : {};
      // The same guard `_getUsedState` carries, plus the ARRAY case that
      // `_getPackedState` already documents: `JSON.stringify` drops
      // string-keyed properties written onto an array, so an array-shaped
      // worn map silently lost every "Counts-As" change, while `_setWornState`
      // below writes through this in STRICT mode — a string or `null` value
      // made `state[name] = …` throw a TypeError out of the row's delegated
      // click handler, so the card showed no response to the click at all.
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        _wornStateCacheRaw = raw || null;
        _wornStateCacheVal = parsed;
        return parsed;
      }
      return {};
    } catch (_) { return {}; }
  }
  function _getWornState() {
    return Object.assign({}, _getWornStateReadOnly());
  }
  function gearPackWornStateMap() {
    return _getWornStateReadOnly();
  }

  // Used-state is a namespaced map alongside the checklist: it records whether
  // a packed item was actually used on the trail. Keep its read/write/toggle
  // transition here so live rows and the Dead Weight adapter cannot drift.
  // THE weight a surface must print for one row: the user's own override first,
  // then the recorded weight, then the engine's estimate.
  //
  // This exists because four surfaces were each doing `Number(item.weight ||
  // item.weightG) || 0` — the raw read, which IGNORES both the override map and
  // the engine estimate. That produced "Two surfaces, one pack, two numbers",
  // the exact defect GearPackRender's own comment claims was fixed: a
  // weightless owned row (Down Parka) printed 0 g in the dead-weight tab, the
  // summary v2 tiles, the summary v1 tiles and the AT debrief, while Packed
  // Items Summary printed 450 g for the SAME row. A user's typed weight was
  // likewise ignored on all four.
  //
  // Order is the pack's single rule: a typed override wins because it is
  // something the user entered for this row; otherwise `gearRowWeight`
  // (recorded weight else engine estimate). A row with neither is genuinely 0,
  // and callers say so BY NAME rather than dropping it.
  function gearResolvedWeight(item, overrides) {
    if (!item) return 0;
    var name = item.name || item.item || item._name || '';
    var wo = overrides === undefined ? _getWeightOverridesReadOnly() : (overrides || null);
    if (wo) {
      var weightKey = _checklistKeyFor(wo, name);
      // A typed weight wins only when it is a USABLE weight. The sibling readers
      // guard on `> 0`; this one returned whatever `Number()` made of it, so a
      // negative override produced a negative pack weight and a `0` silently
      // replaced the engine's estimate. Both fall through to the row's own
      // resolved weight, which is the honest answer.
      if (wo[weightKey] != null) {
        var typed = Number(wo[weightKey]);
        if (isFinite(typed) && typed > 0) return typed;
      }
    }
    return gearRowWeight(item);
  }

  /**
   * The used/unused decisions, keyed the way they were written.
   *
   * The ARRAY guard is the one its sibling `_getWornState` already carries: an
   * array-shaped document drops string-keyed properties on the next
   * `JSON.stringify`, so a corrupt (or hand-edited) list would read as "nothing
   * decided" and then be persisted back as one — losing every flag.
   */
  var _usedStateCacheRaw = null;
  var _usedStateCacheVal = null;
  function _getUsedState() {
    try {
      var raw = _gearGet('td_gear_used_state');
      if (raw === _usedStateCacheRaw && _usedStateCacheVal) return Object.assign({}, _usedStateCacheVal);
      var parsed = raw ? JSON.parse(raw) : {};
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        _usedStateCacheRaw = raw || null;
        _usedStateCacheVal = parsed;
        return Object.assign({}, parsed);
      }
      return {};
    } catch (_) { return {}; }
  }

  function _setUsedState(state) {
    _writeGearMap('td_gear_used_state', state || {});
    _announceUsedStateChange();
    return state || {};
  }

  // Same-tab announcement for the used-state map, mirroring the
  // `td:gear-closet-changed` signal `_writeChecklist` fires for the checklist.
  //
  // Why the OWNER announces rather than each caller: the Trip Summary's
  // dead-weight card and the Gear Pack's dead-weight modal are two readers of
  // one map. When the modal toggled an item it re-rendered itself and the
  // Summary kept its old dead-weight total until a full remount, so the two
  // surfaces stated different numbers about the same pack. Announcing from the
  // single writer means ANY surface that flips an item syncs every reader,
  // including a future one, without each having to know the others exist.
  //
  // Listeners are idempotent re-reads, so a duplicate dispatch is harmless —
  // and a caller that ALSO announces (the Pack All path) costs nothing.
  function _announceUsedStateChange() {
    try {
      if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function' &&
          typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new window.CustomEvent('td:gear-used-changed'));
      }
    } catch (_) { /* sandbox without window events — readers re-read on mount */ }
  }

  function _toggleUsedState(name) {
    if (!name) return undefined;
    var state = _getUsedState();
    // Write the key this map ALREADY holds for the item. Writing `state[name]`
    // raw created a second entry for one item whenever the stored key carried a
    // decoration (`'Puffy Jacket 🧥'` vs `'Puffy Jacket'`), and the normalised
    // readers then depended on property order.
    var key = _checklistKeyFor(state, name);
    state[key] = state[key] === false;
    _setUsedState(state);
    return state[key] === false;
  }

  // Worn state is separate from packing: an item can be packed and still be
  // carried/worn rather than counted as pack base weight. Persist the boolean
  // through Core so all Gear Pack surfaces share the same key and shape.
  //
  // IT IS NOW A THREE-STATE VALUE, and the shape widened rather than a second key
  // being added, because this map is already the pack's own Counts-As store:
  //   `true`             → worn     (every pre-existing value; unchanged)
  //   `false` / absent   → carry    (every pre-existing value; unchanged)
  //   `'consumable'`     → consumed (the case that had nowhere to live)
  //
  // Why "Consumed" needed a home at all: the pill offered Carry → Worn →
  // Consumed, but `_setWornState` only ever wrote a BOOLEAN, so choosing
  // Consumed wrote `false` — indistinguishable from Carry — and the pill's
  // consumable state lived on `window.lastApiResult.totalList[].weightType`,
  // which is the current RESULT, not the closet. So the choice was lost on the
  // next render, and every surface that decided base weight re-read the item's
  // own `weightType` and agreed with itself while disagreeing with the pill.
  // Keeping `true`/`false` valid means nothing already on disk moves.
  function _setWornState(name, worn) {
    return _setCountsAs(name, worn === true ? 'worn' : 'carry');
  }

  // ── Counts-As: the LAYER/NAME role predicates + the row resolver ─────────
  // RECONSTRUCTED. These (`WORN_LAYER_CLS`, `_isWornLayer`,
  // `_isConsumedLayer`, `_rowCountsAs`) were present in this file's
  // uncommitted working copy and were lost when the file was reverted to
  // `HEAD`, which still EXPORTS all three while defining none of them — an ESM
  // module cannot link that way, so the gear pack's worn/consumed layer did not
  // exist at all. `WORN_LAYER_CLS`, `_isWornLayer` and `_rowCountsAs` are
  // restored verbatim from the pre-revert source. `_isConsumedLayer` is NOT: it
  // is rebuilt from its contract, which every call site pins completely —
  // `_rowCountsAs` and `GearPackWidget.mjs` both call it with a single NAME, and
  // `GearKit.consumedRoleByName(name)` is the documented sibling of the
  // `wornRoleByName` that `_isWornLayer` already delegates to, returning
  // `'food'` or `''`.
  //
  // It deliberately has NO layer-class fallback table, where `_isWornLayer` has
  // one: a worn item is still worn when its layer is unknown, but a CONSUMED
  // claim has to be stated by the name itself. A second food-words list here
  // would reintroduce exactly the split vocabulary `consumedRoleByName` was
  // written to end.

  /** Layer classes that are WORN whatever the item is called — a shell is worn
   *  because of what it is, not what it says.
   *
   *  `insulation` (Clothing's STATIC layer) is NOT here: static clothing
   *  defaults to CARRY (user request), so the default matches what the layer
   *  is for — the thing you add when you stop. An explicit stored choice or the
   *  item's own `weightType` still wins, because both are read before this
   *  table.
   *
   *  `socks` IS here (user report 2026-11-28: "Calcetines de senderismo de lana
   *  merino … this is a WORM element", on a row reading "En la mochila"). Socks
   *  were covered only by `WORN_ROLE_CLS` below, which matches the NAME in
   *  English: that answered for "Ankle Liner Socks" and left every socks row
   *  named in another language, or filed by its own subcategory, counting as
   *  carried. The LAYER is the language-neutral answer, so it is stated here
   *  too — this is the ONE definition (an older duplicate near the missing-row
   *  estimates was removed with this change, because two identical tables let a
   *  fix land on the copy that no longer ran). */
  var WORN_LAYER_CLS = { active: 1, bottom: 1, shoes: 1, socks: 1, gloves: 1, shell: 1, accessory: 1 };

  /** Is this layer a WORN one? `WORN_LAYER_CLS` alone was not enough, and the
   *  NAME is asked first: the engine's role vocabulary ("Wool Socks for Trail
   *  Shoes") knows things the layer table cannot, and it is the ONE owner of
   *  those words. GearKit absent (early boot, a bare harness) degrades to the
   *  layer table rather than answering wrongly. */
  function _isWornLayer(layerCls, name) {
    if (_isStaticClothingLayer(layerCls)) return false;
    var gk = _gk();
    if (gk && typeof gk.wornRoleByName === 'function') {
      try { if (gk.wornRoleByName(name)) return true; } catch (_) {}
    }
    return WORN_LAYER_CLS[layerCls] === 1;
  }

  /** Is this row Clothing's STATIC layer (insulation)?
   *
   *  STATIC CLOTHING IS CARRY (user request 2026-12-13: "the row is WORN but the
   *  static subcategory when added to the gear checklist should force an
   *  override and be CARRY, the user can change it afterwards if he wants").
   *  The layer table already left `insulation` out for that reason — but the
   *  NAME role ran FIRST, so a row whose name says "Vest / Windbreaker / Jacket"
   *  was worn by its words no matter which layer it was filed under. A
   *  Clothing › Static vest therefore read Worn while the same row filed under
   *  no name role read Carry: the layer states where the garment lives in the
   *  plan, and the words no longer overrule it. The reader's own stored choice
   *  and the item's explicit `weightType` are both read BEFORE this, so the pill
   *  still changes it and keeps it changed. */
  function _isStaticClothingLayer(layerCls) {
    return String(layerCls || '') === 'insulation';
  }

  /** Is this row a CONSUMED one — food you eat rather than gear you carry?
   *  Name-only by contract (see every call site). Asks GearKit, the owner of the
   *  vocabulary; a meal filed outside Cook & Hydration still counts, because
   *  this is a question about the NAME. */
  function _isConsumedLayer(name) {
    var gk = _gk();
    if (gk && typeof gk.consumedRoleByName === 'function') {
      try { if (gk.consumedRoleByName(name)) return true; } catch (_) {}
    }
    return false;
  }

  /** What a BAG counts as when a stored type claims it is consumable.
   *
   *  A bag, pack or belt is never eaten. Imported closet gear often carries
   *  `weightType: 2` (the consumable default) regardless of what the item is,
   *  so a chest bag read "Counts As: Consumable" and its grams landed in the
   *  food/water figure (user report 2026-11-25: "a bag isn't consumable — it
   *  should be Worn or Carry"). The item's declared type is a DEFAULT, so this
   *  clamp may overrule it; the reader's own pill choice still wins above it.
   *
   *  Body-worn carry answers Worn (a chest bag / waist belt rides on the body);
   *  the pack itself answers Carry, because the sack is the base weight.
   */
  function _bagCountsAs(name, item) {
    var nm = String(name || (item && (item.name || item.item)) || '').toLowerCase();
    if (!nm && !item) return '';
    // A SLEEP SYSTEM IS NOT EATEN. The same imported consumable default that a
    // bag or belt carries lands on sleep gear ('Sleeping bag liner', a quilt, a
    // pad), and its grams then left the packable base (user report 2026-12-06:
    // "this not a consumable item"). A sleep system rides in the pack, so it
    // answers Carry; the reader's own pill choice was decided above this. A
    // bare "liner" is NOT enough — a glove liner is worn — so every token here
    // names the sleep system it belongs to.
    if (/\b(sleeping bags?|bag liners?|quilts?|top quilts?|sleeping pads?|sleep pads?|sleep systems?|bivy bags?)\b/.test(nm)) return 'carry';
    // SHELTER PITCHING GEAR IS NOT EATEN. The same imported consumable default
    // lands on a "Bag - Tent Stakes + Spade" (user report 2026-12-08: "this
    // was imported as a consumible item, but it is not") and its grams left the
    // packable base. Stakes, pegs and guylines are carried shelter gear, never
    // food — and neither is anything else filed under Shelter or Sleep.
    if (/\b(stakes?|pegs?|guylines?|guy lines?|tensioners?)\b/.test(nm)) return 'carry';
    if (item) {
      var _bagCat = String((_catOfItem && _catOfItem(item)) || item.category || item.categoryType || '').toLowerCase();
      if (/shelter|sleep/.test(_bagCat)) return 'carry';
    }
    if (/\b(chest (?:bags?|packs?)|waist (?:bags?|belts?|packs?)|sport belts?|fanny packs?|bumbags?|hip (?:bags?|packs?|belts?)|lumbar (?:packs?|belts?)|pouch(?:es)?|holsters?|satchels?)\b/.test(nm)) return 'worn';
    if (/\b(backpacks?|rucksacks?|daypacks?|fastpacks?|packs?)\b/.test(nm)) return 'carry';
    if (item && _catOfItem(item) === 'Backpack') return 'carry';
    return '';
  }

  /** What this row COUNTS AS, when the renderer knows a layer the item itself
   *  may not state.
   *
   *  `_countsAs` already answers this for every name and item; the ONLY extra
   *  thing the renderer has is a layer class that was resolved at paint time
   *  (an unowned recommendation's engine layer, `m._layer.cls`), which is why
   *  that class is preferred here over the item's own. The stored map is
   *  consulted for PRESENCE first so an explicit choice can never be overruled
   *  by the layer fallback below.
   *
   *  This used to gate the heuristic on `!opts.hasClosetMatch`: an OWNED row
   *  was never guessed from its layer, on the theory that "the owned item
   *  decides". But an owned closet item with no `weightType` decided NOTHING,
   *  so every garment the user owned read Carry while the identical unowned
   *  recommendation read Worn (user report: "why everything is showed as
   *  element type carry? what happened with the worn or consumable???"). The
   *  item's own `weightType` is already an explicit signal `_countsAs` honours
   *  before any heuristic, so the gate was never doing the job it claimed. */
  function _rowCountsAs(name, item, opts) {
    opts = opts || {};
    // A STORED choice is the reader's, and the heuristic may not touch it.
    var map = opts.wornState || _getWornStateReadOnly() || {};
    var key = name ? _checklistKeyFor(map, name) : '';
    if (key && Object.prototype.hasOwnProperty.call(map, key)) return _countsAs(name, item, map);
    var resolved = _countsAs(name, item, map);
    if (resolved !== 'carry') return resolved;
    // An item that STATES a `weightType` has spoken: 'carry' can only reach
    // here from one, because `_countsAs` answers worn/consumable for the
    // other values, and the heuristic may not overrule that declaration.
    var t = '';
    try { t = _wtType(item); } catch (_) { t = ''; }
    if (t) return 'carry';
    // STATIC CLOTHING IS CARRY, whatever its name says (see
    // `_isStaticClothingLayer`). Stated here as well as inside `_isWornLayer`
    // because this path asks the PAINT-TIME layer, which a row can carry before
    // the name is ever read.
    if (_isStaticClothingLayer(opts.layerCls)) return 'carry';
    if (opts.layerCls && _isWornLayer(opts.layerCls, name)) return 'worn';
    return 'carry';
  }

  /** The Counts-As of a row: 'carry' | 'worn' | 'consumable'.
   *
   *  THE OVERRIDE WINS OVER THE ITEM, the item's own `weightType` next, and a
   *  row that states NOTHING falls to what the item IS (its layer and its
   *  name). That order is the fix: the row's stored map entry is what the
   *  reader just chose, `weightType` is a default that may have been set in the
   *  closet or by the engine \u2014 and only a row with neither is guessed.
   *
   *  Skipping that last step for OWNED rows is why every garment in the closet
   *  read Carry (user report: "why everything is showed as element type
   *  carry?"). An owned shell has no item flag to distinguish it from a towel,
   *  so the layer + name heuristic has to answer for it exactly as it already
   *  answers for the identical unowned recommendation.
   *
   *  `item` is optional \u2014 a caller with only a name (a ghost, a chip, a summary
   *  row) still gets the override; the heuristic then has only the NAME. */
  /** Is this row one a PLAN owns, i.e. food or water the trip consumes?
   *
   *  Ask this instead of the reader's language (user report 2026-11-28:
   *  "Pastillas de electrolitos … this one should be consumible"). The plan's
   *  rows are water, electrolytes, pet food and meals \u2014 things the trip eats
   *  or drinks \u2014 and they are the one family whose role cannot be read off the
   *  name: `_isConsumedLayer` matches ENGLISH words ("tabs", "food") and the
   *  layer table is English too, so a Spanish planner row fell through to the
   *  layer heuristic, and its placeholder was WRITTEN with that guess (`carry`)
   *  and read back as a declaration. The plan records authorship in a
   *  language-neutral form \u2014 `_derivedHydration` on the row, `src:'plan'` on its
   *  placeholder, the names in `td_gear_plan_rows` \u2014 so those are the test. A
   *  reader's own pill choice was answered before this and still wins. */
  function _isPlanRowConsumed(name, item) {
    try {
      if (item && (item._derivedHydration === true || item._planSource === true)) return true;
      return _planOwnedRow(name);
    } catch (_) { return false; }
  }

  function _countsAs(name, item, wornStateMap) {
    var map = wornStateMap || _getWornStateReadOnly() || {};
    var key = name ? _checklistKeyFor(map, name) : '';
    var stored = key ? map[key] : undefined;
    if (stored === true || stored === 'worn') return 'worn';
    if (stored === 'consumable') return 'consumable';
    // A falsy stored entry is the reader SAYING carry \u2014 a choice, not an absence.
    if (key && Object.prototype.hasOwnProperty.call(map, key)) return 'carry';
    if (_isPlanRowConsumed(name, item)) return 'consumable';
    var t = '';
    try { t = _wtType(item); } catch (_) { t = ''; }
    if (t === 'worn' || t === 'consumable') {
      // A carry item's stored Consumable is a data default contradicted by the
      // item itself — see `_bagCountsAs`. A reader's stored pill choice was
      // answered above and is untouched.
      if (t === 'consumable') return _bagCountsAs(name, item) || t;
      return t;
    }
    // Any OTHER non-empty `weightType` ('carry', 'base', 'wear') is the item
    // DECLARING carry; only a row that states nothing at all is inferred.
    if (t) return 'carry';
    // Consumed is tried before worn: a name cannot be both, and `food` is the
    // more specific of the two claims.
    if (_isConsumedLayer(name)) return _bagCountsAs(name, item) || 'consumable';
    if (item && _catOfItem(item) === 'Sleep') return 'carry';
    if (item) {
      // An item that already carries its resolved layer (a ghost, an engine
      // recommendation) is asked for it directly. Otherwise `_layer` is asked
      // to derive it, from the SAME name this row is keyed by — the pack
      // stores owned rows as `_name`, which `_layer` cannot read on its own, so
      // a name-less probe would fall to its `accessory` default and call a
      // Tent worn.
      var probeName = item.name || item.item || name;
      var probeSub = item.subcategory || item.subCategory || item.sub_category || item.layer || '';
      // THE CATEGORY IS PART OF THE QUESTION. Without it `_layer` cannot
      // classify a row whose name and sub say nothing — a Multi-tool filed
      // `Other > Other` — and answers its generic `accessory` default, which
      // `WORN_LAYER_CLS` reads as "on your body". A multitool then counted as
      // WORN and its grams left the bag (user's own checklist DOM, 2026-11-30:
      // "Herramienta multiusos" wearing "Puesto" in the Other group). Passing
      // the category makes the probe the same call every other surface makes.
      var layerCls = (item._layer && item._layer.cls) || _layer({
        name: probeName,
        subcategory: probeSub,
        category: item.category || item.categoryType || ''
      }).cls;
      // STATIC CLOTHING IS CARRY (user request 2026-12-13): the row's LAYER says
      // where it lives in the plan, so a Clothing › Static vest is carried while
      // the same vest filed as Shell is worn. Read before the name role below,
      // and after the stored choice + `weightType` above, so the pill still wins.
      if (_isStaticClothingLayer(layerCls)) return 'carry';
      // A GENERAL ACCESSORY IS CARRIED; only one the filing puts ON THE BODY
      // (Clothing › Head / Neck) is worn (user report pin 2026-11-25, and the
      // Gear Optimizer's summary makes the same call). `accessory` is the
      // classifier's catch-all — a towel, a pillow, a pouch and a pair of
      // sunglasses all land there — so the layer alone cannot say "on your
      // body": the FILING does. This is the pack half of the rule the optimizer
      // answers in `_accWornOnBody`, so the two surfaces count one item the
      // same way.
      if (layerCls === 'accessory') {
        var accSub = String(_subBare(probeSub) || '').trim().toLowerCase();
        var onBody = (accSub === 'head' || accSub === 'neck');
        // …the NAME answers too: an owned "Sun Hat / Cap" is filed under the
        // general Accessories sub but IS body-worn, and the same taxonomy split
        // the columns read (`_accessorySubForName`) is the one owner of that
        // answer (headwear, neckwear, eyewear — in both languages).
        if (!onBody) {
          try {
            var byNameAcc = _accessorySubForName({ _name: probeName, name: probeName });
            onBody = (byNameAcc === 'Head' || byNameAcc === 'Neck');
          } catch (_) { onBody = false; }
        }
        return onBody ? 'worn' : 'carry';
      }
      if (_isWornLayer(layerCls, name)) return 'worn';
    }
    return 'carry';
  }

  /** Write the Counts-As. ONE writer, so no surface can invent a fourth value. */
  function _setCountsAs(name, type) {
    if (!name) return _getWornState();
    var state = _getWornState();
    var key = _checklistKeyFor(state, name) || name;
    state[key] = (type === 'worn') ? true : (type === 'consumable' ? 'consumable' : false);
    _writeGearMap('td_gear_worn_state', state);
    return state;
  }

  function _catKey(cat) {
    var raw = String(cat || '').trim();
    var cache = _paintWeak ? (_paintWeak.catKeyMap || (_paintWeak.catKeyMap = {})) : null;
    if (cache && Object.prototype.hasOwnProperty.call(cache, raw)) return cache[raw];
    var tx = _tax();
    var out = tx ? tx.normalizeCategory(cat) : (raw || 'Other');
    if (cache) cache[raw] = out;
    return out;
  }
  // MissionPlanner's planned items carry `categoryType` ('clothing', 'sleep',
  // 'nutrition', 'base', 'safety', 'dog', 'other'), NOT the taxonomy
  // `category` field — so raw they'd all land in 'Other' and the pack would
  // look clothing-only (user report). Map the known types to the canonical
  // category before the taxonomy resolves the rest.
  var _CATEGORY_TYPE_MAP = {
    'clothing': 'Clothing',
    'sleep': 'Sleep',
    'dog': 'Companion',
    'nutrition': 'Cook & Hydration',
    'safety': 'Essentials',
    'base': 'Essentials',
  };
  // Backpack-as-gear (docs/backpack-gear-feature.md §4.1): the pack is a
  // first-class CARRY, so the pack surfaces it as its OWN category that leads
  // the list. Same local extension the Gear Optimizer's rail already makes
  // (GearOptimizerPanel.mjs TAXONOMY) and the Gear Closet's category chips make:
  // the canonical taxonomy keeps packs under Essentials>Pack, and every trip has
  // exactly one (user request: "we are missing the backpack filter … the
  // backpack filter should be shown first"). The RULE is the optimizer's rule,
  // mirrored rather than imported because that one is private to its panel.
  function _isBackpackItem(item) {
    // THE SUB DECIDES THE PACK (user report 2026-12-13: "don't treat this as a
    // backpack, as it is just an 'other' subcategory — the real backpack is the
    // one that has the pack subcategory"). The Backpack CATEGORY also holds the
    // liner, the cover and Other accessories, so category membership and even a
    // stale flag cannot make a 26 g waist belt the trip's pack.
    if (_statedSubIsNotPack(item)) return false;
    // The FLAG is not evidence when the name says the row is a mount for a
    // device (see `_isDeviceAccessoryName`): the flag is what the edit dialog
    // derives from the name, so a "Backpack Camera Holder Clip" carried
    // `isBackpack: true` from the day the name rule matched the word backpack
    // and stayed the trip's pack even after it was filed Other > Electronics.
    if (item && item.isBackpack === true
        && !_isDeviceAccessoryItem(item)) return true;
    var cat = String((item && item.category) || '').toLowerCase();
    if (cat.indexOf('🎒') !== -1 || cat.indexOf('backpack') !== -1
      || cat.indexOf('daypack') !== -1 || cat.indexOf('rucksack') !== -1) return true;
    var nm = String((item && (item.name || item.item)) || '').toLowerCase();
    if (/\b(backpack|daypack|rucksack|fastpack|framepack|haul pack|hiking pack|day pack|trekking pack|overnight pack)\b/.test(nm)
      && !/(pack liner|packable|packing)/.test(nm)
      && !_isDeviceAccessoryItem(item)) return true;
    var subs = Array.isArray(item && item.subcategory)
      ? item.subcategory.join(' ')
      : String((item && item.subcategory) || '');
    // The pack token must be its OWN subcategory ('Pack' or 'Essentials>Pack'),
    // not a leading word — so neither a 'Dog Pack' (Companion gear) nor a
    // 'Pack Liner' (its own Essentials item) is stolen into the Backpack
    // category. Anchored to the END of the token, which is what the shared
    // comment above has always claimed; the name branch's pack-liner exclusion
    // covers the same item when it is stored by name alone.
    return /(^|>)\s*pack\s*$/i.test(subs);
  }

  // Category rank for every ordering pass over the pack (the item groups, the
  // filter bar and the summary's category list all share this ONE rule, so a
  // tab can never lead while its group sorts last). Backpack is seeded first;
  // every other key keeps the canonical GearTaxonomy ORDER, and a legacy
  // category key that carries items (Footwear, Carry, …) still sorts last.
  //
  // The seed is written AFTER the ORDER walk on purpose: Backpack is now the
  // FIRST entry of that order, so a seed written first was overwritten with the
  // loop's own index — and the pack, which must lead everything, sorted equal to
  // Clothing. The rank map is the one place that says "the pack leads", so it is
  // the one place allowed to say it. The counter therefore runs over the order
  // WITH the pack removed, which keeps every other category's rank exactly the
  // canonical index it always had (Clothing 0, …) instead of shifting them all
  // by one because a new category was added at the front.
  function _catOrder() {
    var m = {};
    var tx = _tax();
    var ord = (tx && tx.ORDER) ? tx.ORDER : [];
    var rank = 0;
    for (var oi = 0; oi < ord.length; oi++) {
      if (ord[oi] === 'Backpack') continue;
      m[ord[oi]] = rank++;
    }
    m['Backpack'] = -1;
    return m;
  }

  // Resolve an item's category (Sleep→Shelter reclassification included).
  /* A category's RANK, for sorting.
   *
   * `_catOrder()` answers with the whole MAP, so it has to be looked up with a
   * key — `listOrder[key]`. Passed as if it were a lookup FUNCTION, every call
   * returns the map object, `typeof` is not `'number'` for any of them, and a
   * sort that ranks on it degrades to its alphabetical fallback: the Dead Weight
   * list and its companion card listed the same pack as 'Cook & Hydration,
   * Essentials, Shelter, Sleep' while the checklist and the Packed Items Summary
   * listed it in the taxonomy's order (user report: the categories and
   * subcategories should be in the same order everywhere). This is that lookup,
   * built from the map and rebuilt if the taxonomy ever changes identity so a
   * boot-time empty answer cannot be cached forever.
   *
   * Unknown categories rank LAST but keep their relative order (the caller's
   * sort is stable), which is what the map's own consumers already do. */
  var _catRankMap = null;
  var _catRankTx = null;
  function _catRank(cat) {
    var tx = _tax();
    if (!_catRankMap || _catRankTx !== tx) {
      _catRankTx = tx;
      _catRankMap = _catOrder();
    }
    if (!_catRankMap) return undefined;
    // The map is keyed by CANONICAL category (`_catOrder()` walks the taxonomy
    // ORDER), and every other consumer of it in this module writes
    // `map[_catKey(cat)]` so a label form still resolves. This lookup indexed
    // the RAW argument instead, which answered `undefined` for 'Cook' — the
    // spelling `normalizeCategory` turns into 'Cook & Hydration' at rank 4 —
    // while `map[_catKey('Cook')]` answered 4. A whole category silently
    // ranked LAST, and only the caller's tiebreak decided where it went. No
    // caller passes a label form today, which is exactly why it must not be
    // left able to: go through `_catKey` like everyone else.
    var rank = _catRankMap[_catKey(cat)];
    return typeof rank === 'number' && isFinite(rank) ? rank : undefined;
  }

  /* A row's position in the CHECKLIST's own subcategory sequence.
   *
   * The checklist paints its rows bucketed by canonical subcategory in the
   * taxonomy's `subs` order (GearPackRender's `canonSubs`). A surface that lists
   * the same rows FLAT — the Dead Weight tab, the Packed Items Summary — has to
   * order them the same way, or one bag reads in two sequences depending on
   * which tab you are standing in. The rule lives here, beside the bucketing it
   * mirrors: the index of the row's canonical sub, and for a row that matches no
   * canonical sub the end of the list (its own relative order is the caller's).
   * 0 for a category with no canonical subs, so nothing is re-ordered there. */
  function _checklistSubRank(row) {
    var list = [];
    try {
      var tx = _tax();
      list = (tx && typeof tx.subs === 'function') ? (tx.subs(_catKey(_catOfItem(row))) || []) : [];
    } catch (_) { list = []; }
    if (!list.length) return 0;
    var sub = _rowSub(row, false, list);
    if (!sub) return list.length;
    var idx = list.indexOf(sub);
    return idx === -1 ? list.length : idx;
  }

  // MEMOISED (performance audit 2026-11-22): resolves through GearTaxonomy's
  // regex classifier, and the pack asks it several times per row per paint. The
  // answer is a pure function of these fields + the taxonomy's presence, so a
  // bounded memo cannot change it; an edit changes a field and therefore the key.
  var _catOfItemCache = {};
  var _catOfItemCacheN = 0;
  function _catOfItem(item) {
    if (!item) return 'Other';
    var _wm = (typeof item === 'object') ? _weakPerPaint('cat') : null;
    if (_wm) {
      try { var _wHit = _wm.get(item); if (_wHit) return _wHit; } catch (_) {}
    }
    var ck = '';
    try {
      ck = (_tax() ? 'T' : '-') + '\u0001'
        + String(item.category || '') + '\u0001'
        + String(item.categoryType || '') + '\u0001'
        + String(item.subcategory || item.subCategory || item.sub_category || '') + '\u0001'
        + String(item.name || item.item || item._name || '') + '\u0001'
        + (item.isBackpack === true ? '1' : '0');
    } catch (_) { ck = ''; }
    if (ck && Object.prototype.hasOwnProperty.call(_catOfItemCache, ck)) return _catOfItemCache[ck];
    var out = _catOfItemCompute(item);
    if (ck) {
      if (_catOfItemCacheN >= 1000) { _catOfItemCache = {}; _catOfItemCacheN = 0; }
      _catOfItemCache[ck] = out; _catOfItemCacheN++;
    }
    if (_wm) {
      try { _wm.set(item, out); } catch (_) {}
    }
    return out;
  }

  function _catOfItemCompute(item) {
    if (!item) return 'Other';
    // The pack leads: it routes to its own main category BEFORE any canonical
    // check, so an Essentials>Pack item is never filed under Essentials.
    if (_isBackpackItem(item)) return 'Backpack';
    var raw = String((item && item.category) || '').trim();
    if (!raw) {
      var ctype = String((item && item.categoryType) || '').trim().toLowerCase();
      if (_CATEGORY_TYPE_MAP[ctype]) {
        try { item = Object.assign({}, item, { category: _CATEGORY_TYPE_MAP[ctype] }); }
        catch (_) { item = { category: _CATEGORY_TYPE_MAP[ctype], name: item.name || item.item, subcategory: item.subcategory, weight: item.weight }; }
      }
    }
    var tx = _tax();
    if (tx) return tx.resolveCategory(item);
    return String((item && item.category) || '').trim() || 'Other';
  }

  /** The category a row STATES — '' when it states none.
   *
   *  `_catOfItem` answers 'Other' for two different things: a row that really
   *  IS 'Other' (`SUGGEST['Other']` — the multi-tool, the pack liner) and a row
   *  it could not classify at all. A ghost writer that forwards the RESOLVED
   *  value claims 'Other' on behalf of rows that have no category, which skips
   *  the reclassification seed and files a Sunscreen under Other when it
   *  belongs to Essentials > Sun Protection. Only the row's own field can tell
   *  the two apart, so the writers read the field through here — and the
   *  returned value is still resolved the way every reader resolves it, so the
   *  backpack rule and the sub reclassification still apply. */
  function _statedCategory(row) {
    var r = row || {};
    var raw = r._displayCategory || r.category || '';
    if (!raw) {
      var ctype = String(r.categoryType || '').trim().toLowerCase();
      if (_CATEGORY_TYPE_MAP[ctype]) raw = _CATEGORY_TYPE_MAP[ctype];
    }
    if (!raw) return '';
    try {
      return _catOfItem({ name: r._name || r.name || r.item, category: raw, subcategory: r.subcategory });
    } catch (_) { return String(raw).trim(); }
  }

  // Insert an entry at the START of its category so a packed ghost lands
  // where its missing row rendered (missing rows render first in the
  // category) instead of jumping to the end of the list (user: "packing a
  // not-in-closet element changes the order — don't"). Category matching
  // mirrors the categorize pass (_catOfItem).
  function _insertAtCategoryStart(list, entry, cat) {
    var key = _catKey(cat || 'Essentials');
    for (var ci = 0; ci < list.length; ci++) {
      var cit = list[ci];
      if (!cit || !cit.category) continue;
      if (_catOfItem(cit) === key) {
        list.splice(ci, 0, entry);
        return;
      }
    }
    list.push(entry);
  }

  function _insertAtCategorySub(list, entry, cat, sub) {
    var key = _catKey(cat || 'Essentials');
    var subLower = (sub || '').toLowerCase().trim();
    var lastSubIdx = -1;
    var firstCatIdx = -1;
    for (var ci = 0; ci < list.length; ci++) {
      var cit = list[ci];
      if (!cit || !cit.category) continue;
      if (_catOfItem(cit) === key) {
        if (firstCatIdx === -1) firstCatIdx = ci;
        var cSub = _subCaption(cit) || (cit.subcategory ? String(cit.subcategory) : '');
        if (subLower && cSub && (cSub.toLowerCase().indexOf(subLower) >= 0 || subLower.indexOf(cSub.toLowerCase()) >= 0)) {
          lastSubIdx = ci;
        }
      }
    }
    if (lastSubIdx !== -1) {
      list.splice(lastSubIdx + 1, 0, entry);
      return;
    }
    if (firstCatIdx !== -1) {
      list.splice(firstCatIdx, 0, entry);
      return;
    }
    list.push(entry);
  }
  /** A category's display label, in the UI's language.
   *
   *  The canonical key ('Clothing', 'Cook & Hydration') is a STORAGE word, not
   *  copy: printing it on a Spanish screen left the pack's group headers and
   *  filter tabs in English while every other word was translated (user report
   *  2026-11-27: "translate"). `gear.category.*` is the catalog GearClosetWidget
   *  and the optimizer already read — one vocabulary, one place. The slug rule
   *  is the same (`Cook & Hydration` → cook_hydration), and an unmapped category
   *  keeps its canonical label rather than showing a key.
   */
  function _catLabel(cat) {
    var tx = _tax();
    var raw = tx ? tx.label(cat) : String(cat || '');
    var key = 'gear.category.' + String(raw || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    var translated = '';
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
        translated = window.globalT(key) || '';
      }
    } catch (_) { translated = ''; }
    if (translated && translated !== key) return translated;
    return raw;
  }
  // Backpack IS a taxonomy category now (GearTaxonomy.BACKPACK — it was
  // `Essentials 🧭>Pack`, user request), so its emoji/teal pair comes from that
  // one descriptor rather than a local copy; the literals stay as the
  // no-taxonomy fallback (early boot).
  function _backpackMeta(key, fallback) {
    var tx = _tax();
    var bp = tx && tx.BACKPACK;
    if (bp && bp[key]) return bp[key];
    return fallback;
  }
  function _catIcon(cat) {
    var tx = _tax();
    if (tx) {
      // The shared stroke mark first — for EVERY category, Backpack included.
      // Its emoji is DATA (it is baked into `storageId` as 'Backpack 🎒'), not a
      // chrome mark, so answering with it here drew 🎒 in the pack's group
      // header and category tab beside seven SVG siblings (user report).
      // `iconSvg` is the one registry that owns the category → stroke-icon
      // mapping, so it is read before any category-specific fallback.
      if (typeof tx.iconSvg === 'function') {
        var svg = '';
        try { svg = tx.iconSvg(cat); } catch (_) { svg = ''; }
        if (svg) return svg;
      }
      if (_catKey(cat) === 'Backpack') return _backpackMeta('icon', '🎒');
      return tx.icon(cat);
    }
    return '📦';
  }
  function _catColor(cat) {
    if (_catKey(cat) === 'Backpack') return _backpackMeta('color', '#2dd4bf');
    var tx = _tax();
    if (tx) return tx.color(cat);
    return '#94a3b8';
  }

  // Subcategory caption for item rows (user: the gp-sub line showed the
  // layer heuristic label like 'Accessory · Detail' instead of the item's
  // actual taxonomy). Stored subcategory tokens are display-form
  // ('Clothing 🧥>Active Layer' — parent label > sub label, ';'-joined for
  // multiple, or an array). Returns the sub-parts of every token (';'-split,
  // deduped, joined with ' · ' — e.g. 'Active Layer'), or '' when the item
  // has no subcategory so the caller can fall back to the layer label. The
  // category name is NOT included: the group header already labels it, so a
  // sub of 'Clothing · Active Layer' would just repeat the header (user:
  // "the sub labels shouldn't show the category"). Never returns user text
  // unescaped — callers _esc() the result.
  function _subCaption(item) {
    if (!item) return '';
    var raw = item.subcategory;
    var tokens = Array.isArray(raw)
      ? raw.map(function (s) { return String(s).trim(); }).filter(Boolean)
      : (typeof raw === 'string' && raw.trim()
          ? raw.split(';').map(function (s) { return String(s).trim(); }).filter(Boolean)
          : []);
    if (!tokens.length) return '';
    var subs = [];
    for (var ti = 0; ti < tokens.length; ti++) {
      var parts = String(tokens[ti]).split('>');
      // Skip parent-only tokens (no '>' separator) so a bare 'Clothing 🧥'
      // never produces a duplicated 'Clothing · Clothing 🧥' caption — same
      // rule GearClosetPanel._subCatIcon uses for icon lookups.
      if (parts.length < 2) continue;
      var sub = parts[parts.length - 1].trim();
      // The stored value is normalized through the taxonomy's OWN alias map
      // (GearTaxonomy.SUBCATEGORY_ALIASES: 'Camp Layer' → 'Static'), so an item
      // the one-pass store migration has not rewritten yet still READS as
      // 'Static' — the caption, the sub-section bucket and the detail popover
      // all read this one seam.
      var tax = _tax();
      if (tax && typeof tax.normalizeSubcategory === 'function') {
        try { sub = tax.normalizeSubcategory(sub) || sub; } catch (_) { /* keep the raw token */ }
      }
      if (sub && subs.indexOf(sub) === -1) subs.push(sub);
    }
    if (!subs.length) return '';
    return subs.join(' · ');
  }

  /** The SUBCATEGORY a swap must keep, even when a side states it loosely.
   *
   *  A swap keeps the item's ROLE, and the role's subcategory is half of it.
   *  `_subCaption` answers only the stored `Category>Sub` pair, so a closet row
   *  that stores a BARE token ('Gloves') or none at all answered '' — and the
   *  pair guard then compared nothing, which is how a Clothing>Active Layer top
   *  was offered a pair of thin gloves (user report 2026-12-13: "why it is
   *  suggesting me to swap an item from a clothing->active layer with a
   *  clothing->gloves subcategory? this is wrong for sure"). This reads the
   *  caption first, then the bare token, then the layer class's own sub, so two
   *  different roles can no longer pass as equal by both stating nothing.
   *
   *  The generic buckets ('Other', 'Accessories') state nothing a reader would
   *  call a role, so they are returned empty and the caller keeps its existing
   *  weaker rules for those rows.
   */
  function _swapRoleSub(item, cls) {
    var cap = '';
    try { cap = _normGearName(_subCaption(item) || ''); } catch (_) { cap = ''; }
    if (cap) return cap;
    var bare = '';
    try {
      bare = _normGearName(_subBare((item && (item.subcategory || item.subCategory || item.sub_category || item.layer)) || '') || '');
    } catch (_) { bare = ''; }
    if (!bare) bare = _normGearName((cls && LAYER_CLS_SUB[cls]) || '');
    if (bare === 'other' || bare === 'accessory' || bare === 'accessories' || bare === 'misc') return '';
    return bare;
  }

  /** A subcategory's DISPLAY label, in the UI's language.
   *
   *  Stored sub values ('Accessories', 'Active Layer') are canonical TOKENS:
   *  `_rowSub` buckets on them, `_subCaption` compares on them and ghosts store
   *  them, so they stay English everywhere logic reads them. What a person reads
   *  is this — the `panel.gearCloset.sub.*` catalog the gear closet already
   *  renders, keyed by the token's camelCase slug (`Active Layer` →
   *  activeLayer), with the token itself as the fallback so an unmapped sub can
   *  never show a key (user report 2026-11-27: "translate the shown
   *  subcategories"). A composite caption ('Active Layer · Sun Protection') is
   *  translated token by token.
   */
  function _subDisplayLabel(sub) {
    var raw = String(sub == null ? '' : sub).trim();
    if (!raw) return '';
    var one = function (token) {
      var t = String(token == null ? '' : token).trim();
      if (!t) return '';
      var slug = t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).map(function (w, i) {
        return i === 0 ? w : (w.charAt(0).toUpperCase() + w.slice(1));
      }).join('');
      if (!slug) return t;
      var key = 'panel.gearCloset.sub.' + slug;
      var out = '';
      try {
        if (typeof window !== 'undefined' && typeof window.globalT === 'function') {
          out = window.globalT(key) || '';
        }
      } catch (_) { out = ''; }
      return (out && out !== key) ? out : t;
    };
    return raw.split('\u00B7').map(function (part) { return one(part); }).filter(Boolean).join(' \u00B7 ');
  }

  // The caption a row states for its role when it carries no STORED
  // subcategory. A layer label is a ROLE DESCRIPTION, not a subcategory:
  // 'Pack · Carry system' names the carry role, while the closet files that
  // role under its Backpack sub, 'Pack'. Captioning the description made the
  // pack's own row state a sub the closet does not have, which is how a
  // recommended backpack failed to line up with the real closet item (user
  // report). When the label is the canonical sub plus a description, state
  // the sub; otherwise keep the label ('Shelter · Tent', 'Other · Kit') — the
  // taxonomy names no other sub for those roles.
  function _roleCaption(item, layerObj, sectionSub) {
    var stored = _subCaption(item);
    // THE CAPTION STATES THE SECTION THE ROW SITS IN. `_rowSub` sections by
    // ROLE (a fleece filed 'Active Layer' is the trip's Static layer), so
    // captioning the stored filing put "Active Layer" on a row standing under
    // Static — beside the real active layer it read as two active layers
    // recommended for one trip (user report 2026-11-25: "still recommending 2
    // active layers"). A caption that already names its section keeps its
    // extra tokens ('Active Layer · Sun Protection').
    if (stored && sectionSub) {
      var toks = stored.split('\u00B7');
      var hit = false;
      for (var ti = 0; ti < toks.length; ti++) {
        if (String(toks[ti]).trim().toLowerCase() === String(sectionSub).trim().toLowerCase()) { hit = true; break; }
      }
      if (!hit) return sectionSub;
    }
    if (stored) return stored;
    var cls = layerObj && layerObj.cls;
    var canon = cls ? LAYER_CLS_SUB[cls] : '';
    var label = (layerObj && layerObj.label) || '';
    // `other` is a LAYER CLASS wearing a subcategory's name, not a sub the
    // category declares — its row states the role ('Other · Kit'), which is
    // the documented opposite of the carry case.
    if (canon && cls !== 'other' && _ghostSubOwnedBy(_catOfItem(item), canon)
      && label.indexOf(canon + ' · ') === 0) return canon;
    var cat = _catOfItem(item);
    // THE ROW'S OWN TAGS CAN NAME A DECLARED SUB (user report 2026-11-22: an
    // item filed Other and tagged 'electronics' states Electronics, not another
    // category's role). Only an exact taxonomy sub is adopted — a tag is user
    // text, and this must never invent a filing.
    var tagSub = _declaredSubFromTags(item, cat);
    if (tagSub && (cls === 'other' || !canon || !_ghostSubOwnedBy(cat, canon))) return tagSub;
    // THE ACCESSORY ROLE HAS THREE FILING TARGETS and the item's own NAME is
    // what chooses between them — the same rule `_rowSub` sections by. Without
    // this, a beanie stood under the Head header and a neck gaiter under Neck
    // while both captioned "Accessory · Detail": the role DESCRIPTION was
    // printed where a subcategory belongs, so the caption contradicted the
    // section above it (user report 2026-11-27: "the subcategory here it is
    // clothing->neck why does it only show accessories"). A name the split
    // cannot answer (eyewear) falls back to the category's own general
    // accessory sub, never to the role label.
    if ((cls === 'accessory' || cls === 'acc') && cat) {
      var accSub = _accessorySubForName(item);
      if (accSub && _ghostSubOwnedBy(cat, accSub)) return accSub;
      if (canon && _ghostSubOwnedBy(cat, canon)) return canon;
    }
    // A GENERIC LAYER IS NOT A CATEGORY (user report 2026-11-22: an Essentials
    // navigation bag captioned "Accessory · Detail" — a wing of Clothing, on a
    // row whose group header and popover both say Essentials). `accessory` is
    // the name heuristic's FALLBACK, so its label can name a filing the row's
    // own category does not declare. When that category declares the sub (a
    // Clothing item with an accessory role), the role label stands; when it does
    // not, the row states the category it is actually filed under — the same
    // word its header uses.
    if (canon && cls !== 'other' && cat && !_ghostSubOwnedBy(cat, canon)) {
      var catLabel = _catLabel(cat);
      if (catLabel) return catLabel;
    }
    return label;
  }

  /**
   * The first taxonomy subcategory of the item's OWN category that one of its
   * tags names, or ''. Tags are user text, so the answer is always a DECLARED
   * sub — never the tag itself.
   */
  function _declaredSubFromTags(item, cat) {
    var tx = _tax();
    if (!tx || typeof tx.subs !== 'function' || !cat) return '';
    var tags = item && item.tags;
    var list = Array.isArray(tags) ? tags : (typeof tags === 'string' ? tags.split(/[,;]/) : []);
    if (!list.length) return '';
    var subs = [];
    try { subs = tx.subs(cat) || []; } catch (_) { return ''; }
    for (var i = 0; i < list.length; i++) {
      var tok = String(list[i] == null ? '' : list[i]).trim().toLowerCase();
      if (!tok) continue;
      for (var s = 0; s < subs.length; s++) {
        if (String(subs[s]).trim().toLowerCase() === tok) return String(subs[s]);
      }
    }
    return '';
  }

  // Canonical weight-type resolver (gear closet semantics). The same flag
  // lives in three representations across the app:
  //   1. weightType STRING ('worn'/'carry'/'consumable') — trip-designer items
  //   2. markedAsWeightType NUMBER (0 = base, 1 = worn, 2 = consumable) —
  //      closet items (GearClosetPanel + server normalizeSheetWeightType)
  //   3. isWorn / isConsumable BOOLEANS — MissionPlanner plan output
  // Normalize all three so numeric 1 / isWorn read as worn here instead of
  // being lumped into carry (user request: align with the Gear Closet).
  function _wtType(item) {
    var t = ((item && (item.weightType || item.markedAsWeightType)) || '').toString().toLowerCase();
    if (t === '1') return 'worn';
    if (t === '2') return 'consumable';
    if (t) return t;
    if (item && item.isWorn === true) return 'worn';
    if (item && item.isConsumable === true) return 'consumable';
    return '';
  }

  // ── Build HTML ──────────────────────────────────────────────────────

  // One-line summary for the collapsed forecast header — keeps the essentials
  // visible (temps, precip, wind) without the 5-pill grid.
  function _forecastSummary(ctx) {
    var parts = [];
    if (ctx && ctx.dayTemp) parts.push('&#9650; ' + _esc(ctx.dayTemp));
    if (ctx && ctx.nightTemp) parts.push('&#9660; ' + _esc(ctx.nightTemp));
    if (ctx && ctx.precip) parts.push('&#127783; ' + _esc(ctx.precip));
    if (ctx && ctx.wind) parts.push('&#128168; ' + _esc(ctx.wind));
    return parts.length ? parts.join(' &middot; ') : 'Forecast';
  }

  // ── Forecast pill severity grading ──────────────────────────────────
  // Temperature pills grade from the CANONICAL GearKit TEMPS band
  // (bandForTemp → tempByKey → the band's own icon + color), so the
  // forecast strip reads with the exact palette of the Gear Optimizer
  // matrix. Wind / precip / sky use local severity tiers (no canonical
  // vocabulary exists for them) with the same token hues (#67e8f9 cyan,
  // #fcd34d amber, #fca5a5 red, #93c5fd blue). Neutral conditions keep
  // the default pill chrome — grading only appears when a threshold hits.
  function _fcHexToRgba(hex, alpha) {
    var h = String(hex || '').replace('#', '');
    if (h.length !== 6) return '';
    var r = parseInt(h.substring(0, 2), 16);
    var g = parseInt(h.substring(2, 4), 16);
    var b = parseInt(h.substring(4, 6), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return '';
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  // ── Uniform weather color grading (canonical WeatherGrades) ──────────
  // Temperature / rain / wind colors on every Gear Pack surface come from
  // window.WeatherGrades (the one palette the env card, AT conditions and
  // Pitch widgets already use). Fail-soft mirrors of the same thresholds
  // keep a sandbox without the bridge on the same palette.
  function _wg() {
    return (typeof window !== 'undefined' && window.WeatherGrades) || null;
  }
  function _gradeTempColor(t) {
    var n = (typeof t === 'number') ? t : parseFloat(t);
    if (isNaN(n)) return null;
    var WG = _wg();
    if (WG && typeof WG.tempColor === 'function') {
      var c = WG.tempColor(n);
      if (c) return c;
    }
    if (typeof window !== 'undefined' && window.GearKit && typeof window.GearKit.tempColorForDisplay === 'function') {
      return window.GearKit.tempColorForDisplay(n);
    }
    if (n <= 0) return '#93c5fd';
    if (n <= 8) return '#67e8f9';
    if (n < 15) return '#6ee7b7';
    if (n <= 30) return '#ffffff';
    if (n <= 34) return '#facc15';
    if (n <= 36) return '#fb923c';
    if (n <= 38) return '#ef4444';
    return '#dc2626';
  }
  function _gradeRainColor(r) {
    var n = (typeof r === 'number') ? r : parseFloat(r);
    if (isNaN(n)) return null;
    var WG = _wg();
    if (WG && typeof WG.rainColor === 'function') {
      var c = WG.rainColor(n);
      if (c) return c;
    }
    if (n <= 10) return '#93c5fd';
    if (n < 30) return '#60a5fa';
    if (n < 60) return '#38bdf8';
    return '#2563eb';
  }
  function _gradeWindColor(w) {
    var n = (typeof w === 'number') ? w : parseFloat(w);
    if (isNaN(n)) return null;
    var WG = _wg();
    if (WG && typeof WG.windColor === 'function') {
      var c = WG.windColor(n);
      if (c) return c;
    }
    if (n < 12) return '#6ee7b7';
    if (n < 25) return '#fcd34d';
    if (n < 40) return '#fb923c';
    return '#f87171';
  }
  /** Inline style for a graded reading value (temp | rain | wind). */
  function _gradeStyle(metric, value) {
    var color = metric === 'rain' ? _gradeRainColor(value)
      : metric === 'wind' ? _gradeWindColor(value)
      : _gradeTempColor(value);
    return color ? ' style="color:' + color + ';"' : '';
  }

  // Live temperature (°C) → GearKit band (icon + color), or null when the
  // kit is unavailable / the value isn't a number.
  function _fcTempBand(celsius) {
    var t = parseFloat(celsius);
    if (isNaN(t)) return null;
    var gk = _gk();
    if (!gk || typeof gk.bandForTemp !== 'function' || typeof gk.tempByKey !== 'function') return null;
    try {
      var key = gk.bandForTemp(t);
      return gk.tempByKey(key) || null;
    } catch (_) { return null; }
  }

  // Overnight sublabel for the trip-structure trigger: how many NIGHTS the
  // plan spans when that is known, else a generic 'Sleep gear' hint.
  //
  // The stored length is never printed raw (user report: a one-night trip
  // reading "0.10000000000000009 nights"): an overnight plan's `durationDays`
  // is the FRACTIONAL distance from its start to the next sunrise (2 dp), so
  // `days - 1` returned that fraction — float cruft included. A plan whose
  // SHAPE is overnight sleeps one night by definition (it ends at the next
  // sunrise), and any other length counts the midnights it spans,
  // `ceil(days) - 1` (1.1 d → 1, 2.4 d → 2), which is the same rule the Timer
  // widget's night count uses.
  function _nightsTxt(d) {
    if (!d) return 'Sleep gear';
    var n = Math.round(Number(d.nights));
    if (isFinite(n) && n > 0) return n + (n === 1 ? ' night' : ' nights');
    var days = Number(d.durationDays);
    if (!isFinite(days) || !(days > 0)) {
      var hrs = Number(d.durationHours);
      days = (isFinite(hrs) && hrs > 0) ? hrs / 24 : NaN;
    }
    if (!isFinite(days) || !(days > 0)) return 'Sleep gear';
    var overnight = (d.durationSource === 'overnight' || d.tripType === 'overnight');
    var nights = overnight ? 1 : Math.max(1, Math.ceil(days) - 1);
    return nights + (nights === 1 ? ' night' : ' nights');
  }

  // Trip activity pill for the trigger strip (user request): state the
  // active trip's selected activity alongside the weather/structure
  // triggers. Icon + label + tint come from GearKit.actMeta (the one
  // vocabulary every gear surface shares); a custom activity uses its
  // stored name. '' when the draft has no activity (or 'any').
  function _activityPill(draft) {
    if (!draft) return '';
    var raw = draft.activity;
    if (!raw || raw === 'any') return '';
    var custom = (raw === 'custom' && draft.customActivityName)
      ? String(draft.customActivityName).trim() : '';
    var gk = _gk();
    var meta = (gk && typeof gk.actMeta === 'function') ? gk.actMeta(raw) : null;
    var icon = custom ? '&#9999;&#65039;' : ((meta && meta.icon) || '&#128205;'); // ✏️ / actMeta / 📍
    var label = custom || (meta && meta.label) || String(raw);
    var color = (meta && meta.color) || '';
    var tint = color ? ' style="background:' + _fcHexToRgba(color, 0.10) + ';border-color:' + _fcHexToRgba(color, 0.30) + ';"' : '';
    var vStyle = color ? ' style="color:' + color + ';"' : '';
    return '<div class="gp-fc-pill"' + tint + '>' +
      '<span class="gp-fc-ico" aria-hidden="true">' + icon + '</span>' +
      '<span class="gp-fc-l">' + _esc(_t('widget.gearpack.trigger.activity', 'Activity')) + '</span>' +
      '<span class="gp-fc-v"' + vStyle + '>' + _esc(label) + '</span>' +
      '</div>';
  }

  // COMPANION pill for the trigger strip (user request): the party is a trigger
  // too. It answers the question the Companion block itself cannot — "is my dog
  // part of THIS pack?" — and it is the visible half of the gate: a pack with
  // the dog on the trip grows a Companion group (bowl, booties), and one
  // without it does not, which used to look arbitrary until this pill said why.
  //
  // ONLY the on-trip state is a pill. A pet sitting on the crew ROSTER but not
  // in this trip's crew used to state "Not this trip" in neutral grey; on a
  // routine solo hike that read as a warning about gear the pack does not even
  // contain (user request: "if no companion we don't need to show this badge
  // here"). Absence needs no explanation — with no companion there is no
  // Companion group either, and the strip stays weather + activity + shape.
  function _companionPill(draft) {
    var pets = [];
    try { pets = _tripPartyPets(draft); } catch (_) { pets = []; }
    if (!pets.length) return '';
    var label = _t('widget.gearpack.companionPill', 'Companion');
    var names = pets.slice(0, 2).map(function (p) { return p.name || ''; }).filter(Boolean);
    var extra = pets.length - names.length;
    var value = names.join(' · ');
    if (extra > 0) {
      value += (value ? ' ' : '') + '+' + extra;
    }
    if (!value) value = _t('widget.gearpack.companionComing', 'Coming');
    var icon = _esc(pets[0].icon || '🐕');
    var tint = _fcCompanionColor();
    var tintStyle = tint
      ? ' style="background:' + _fcHexToRgba(tint, 0.10) + ';border-color:' + _fcHexToRgba(tint, 0.30) + ';"'
      : '';
    var vStyle = tint ? ' style="color:' + tint + ';"' : '';
    return '<div class="gp-fc-pill"' + tintStyle + '>' +
      '<span class="gp-fc-ico" aria-hidden="true">' + icon + '</span>' +
      '<span class="gp-fc-l">' + _esc(label) + '</span>' +
      '<span class="gp-fc-v"' + vStyle + '>' + _esc(value) + '</span>' +
      '</div>';
  }

  // The Companion category's own colour, from the taxonomy bridge — the same
  // green the Companion group header is tinted with, so the pill and the block
  // it explains cannot wear two different greens.
  function _fcCompanionColor() {
    var tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null;
    var cats = tax && tax.CATEGORIES ? tax.CATEGORIES : null;
    var cat = cats && cats.Companion ? cats.Companion : null;
    return (cat && cat.color) || '#52d399';
  }

  // Trigger strip (user request): instead of a raw weather forecast (max /
  // min temp, wind, precip — "that is more like a weather forecast"), the
  // banner lists the CONDITIONS that drove the gear recommendations: cold /
  // very cold / hot, UV, windy, rainy, plus trip structure (overnight /
  // quick trip) and the trip's ACTIVITY. Each pill = icon + trigger label
  // (the MAIN message) + value sublabel (e.g. 🥶 Cold / -3°C). Temperature
  // colors come from the canonical GearKit bands (same source of truth as
  // the optimizer matrix); wind/rain/UV use the local severity tiers. With
  // weather but no active trigger, a neutral 'Conditions Nominal' pill is
  // shown; with no weather and no trip triggers the strip is omitted (the
  // amber unavailable banner already covers that case).
  // COLDEST LEADS both strips (user request): the checklist is generated
  // from the overnight low, so the cool-temp chip is the most important
  // reading and never sits behind Max/activity. Full strip order is
  // Min → Activity → Max → triggers; when the Hot trigger fires it ALREADY
  // states the day's high, so WARMEST is dropped (same number twice —
  // user: "do not show HOT and MAX at the same time"). The mini
  // (collapsed) row states Min, Activity, Companion, Max, then Windy/Rainy
  // when they fire — a six-pill reading budget, not a single clipped line,
  // because the host row wraps (user request: "show the max temp too. if
  // rain probability is high or wind we need to show those pills too").
  // COLLAPSED BY DEFAULT (user request: a way to collapse/expand horizontally
  // so the card does not state everything at once — collapsed shows the bare
  // minimum, the trip's overnight low): only the LEAD pill paints until the
  // reader asks for the rest. The other pills stay in the DOM and the CSS hides
  // them, so expanding is one attribute flip, not a re-render.
  // Empty when the draft has no temps and no trip structure.
  // ═══ Trigger badges ═════════════════════════════════════════════════
  // The ONE owner is `GearKit.triggerBadges` / `triggerBadgesHtml` (window
  // bridge — the sanctioned gear-vocabulary seam). The Gear Pack's forecast
  // strip and the Gear Optimizer's Live Simulator both read it, so the two
  // surfaces cannot describe one day differently.
  //
  // The thresholds used to be literals HERE, which is how this strip came to
  // disagree with the requirement ladder it sits above: it said "Hot" above
  // 25 °C and "Windy" above 25 km/h and "Rainy" above 30 %, while the engine's
  // heat rule fires at 30 °C, its wind at 15 km/h and its rain at 20 %. A
  // 28 °C day wore a Hot badge while no heat rule had been applied at all.
  // These two names are the pack's local aliases onto that one owner.
  function gearTriggerBadges(r, opts) {
    var gk = _gk();
    if (gk && typeof gk.triggerBadges === 'function') {
      return gk.triggerBadges(r, Object.assign({ t: _t }, opts || {}));
    }
    return [];
  }
  function gearTriggerBadgesHtml(badges, cls) {
    var gk = _gk();
    if (gk && typeof gk.triggerBadgesHtml === 'function') return gk.triggerBadgesHtml(badges, cls);
    return '';
  }

  // Strip shell: the FIRST pill is the lead (the collapse state paints only
  // that one) and a toggle states how many readings are held back. `more` is
  // the reading budget, so a strip with a single pill grows no control at all.
  function _fcStripHtml(cls, pills) {
    var first = String(pills[0] || '');
    var leadHtml = first;
    if (first.indexOf('gp-fc-pill--lead') === -1) {
      leadHtml = first.replace(/class="gp-fc-pill([^"]*)"/, 'class="gp-fc-pill gp-fc-pill--lead$1"');
      if (leadHtml === first) {
        leadHtml = first.replace('<div class="gp-fc-pill"', '<div class="gp-fc-pill gp-fc-pill--lead"');
      }
    }
    var rest = pills.slice(1);
    var more = rest.length;
    var toggle = '';
    if (more > 0) {
      var showLbl = _t('widget.gearpack.fcShowMore', 'Show {n} more conditions').replace('{n}', String(more));
      toggle = '<button type="button" class="gp-fc-toggle" data-gp-fc-toggle'
        + ' data-gp-fc-more="' + more + '" aria-expanded="false"'
        + ' aria-label="' + _esc(showLbl) + '" title="' + _esc(showLbl) + '">'
        + '<span class="gp-fc-toggle-n">+' + more + '</span>'
        + '<span class="gp-fc-chev" aria-hidden="true">\u25BE</span>'
        + '</button>';
    }
    // NO BASIS SENTENCE (user request 2026-12-01: "remove <div class=
    // "gp-fc-basis">Advice uses the effective temperature, not raw air.</div>").
    // The strip states the readings; it does not explain which temperature the
    // advice was graded on, because that is the engine's business and the line
    // only restated the pills.
    return '<div class="' + cls + '"' + (more > 0 ? ' data-gp-fc-collapsed="1"' : '') + '>'
      + leadHtml + rest.join('') + toggle
      + '</div>';
  }

  function _triggerStrip(ctx, draft, hasWeather, mini) {
    if (!ctx) return '';
    var actPill = _activityPill(draft);
    var companionPill = _companionPill(draft);
    function pill(icon, label, value, color) {
      var tint = color ? ' style="background:' + _fcHexToRgba(color, 0.10) + ';border-color:' + _fcHexToRgba(color, 0.30) + ';"' : '';
      var vStyle = color ? ' style="color:' + color + ';"' : '';
      return '<div class="gp-fc-pill"' + tint + '>' +
        '<span class="gp-fc-ico" aria-hidden="true">' + icon + '</span>' +
        '<span class="gp-fc-l">' + label + '</span>' +
        '<span class="gp-fc-v"' + vStyle + '>' + value + '</span>' +
        '</div>';
    }
    // WeatherGrades is the ONE palette for temp / rain / wind readings.
    var tHigh = ctx.tempHigh != null ? Number(ctx.tempHigh) : NaN;
    var tLow = ctx.tempLow != null ? Number(ctx.tempLow) : NaN;
    var badges = gearTriggerBadges({
      tempLow: ctx.tempLow, tempHigh: ctx.tempHigh,
      wind: ctx.wind,
      rain: ctx.rain != null ? ctx.rain : ctx.precip
    }, {
      overnight: _isOvernightTrip(draft),
      // The negative shape is only statable when a trip actually exists to be
      // not-overnight. See `_tripShapeFacts.known`.
      shapeKnown: _tripShapeFacts(draft).known,
      quickTrip: _isQuickTrip(draft),
      nightsText: _nightsTxt(draft),
      hasWeather: hasWeather
    });
    // Min/Activity/Max lead, the WHY triggers follow — the Activity pill is
    // the pack's own (it reads the trip draft's activity, which the shared
    // builder deliberately does not know about).
    var lead = [];
    var leadKeys = [];
    function _feelPillHtmlForCtx(ctxObj) {
      if (!ctxObj) return null;
      var mode = ctxObj.weatherFeelMode === 'openweather' ? 'openweather' : 'tripdialer';
      var showActive = mode === 'tripdialer' && ctxObj.activeLow != null && isFinite(Number(ctxObj.activeLow));
      var valN = null;
      if (mode === 'tripdialer') valN = (ctxObj.activeLow != null && isFinite(Number(ctxObj.activeLow))) ? Number(ctxObj.activeLow) : ((ctxObj.providerFeelLow != null && isFinite(Number(ctxObj.providerFeelLow))) ? Number(ctxObj.providerFeelLow) : null);
      else valN = (ctxObj.providerFeelLow != null && isFinite(Number(ctxObj.providerFeelLow))) ? Number(ctxObj.providerFeelLow) : ((ctxObj.activeLow != null && isFinite(Number(ctxObj.activeLow))) ? Number(ctxObj.activeLow) : null);
      if (valN == null && ctxObj.tempLow != null && isFinite(Number(ctxObj.tempLow))) valN = Number(ctxObj.tempLow);
      if (valN == null) return null;
      var color = (_gradeTempColor && _gradeTempColor(valN)) || (mode === 'tripdialer' ? '#22d3ee' : '#67e8f9');
      var label = showActive ? _t('widget.forecastFull.active', 'Real feel') : _t('widget.forecastFull.feels', 'Feels');
      var shortLabel = _t('widget.gearpack.trigger.coldestRealFeel', 'COLDEST REAL FEEL');
      var titleTxt = (showActive ? _t('widget.forecast.activeExplainRealFeel', 'Trip Dialer Real Feel') : _t('widget.forecast.activeExplainProviderFeels', 'Feels like')) + ': ' + Math.round(valN) + '°C';
      var vStyle = ' style="color:' + color + ';"';
      var tint = ' style="background:' + _fcHexToRgba(color, 0.10) + ';border-color:' + _fcHexToRgba(color, 0.30) + ';"';
      var explain = null;
      if (showActive) {
        explain = {
          airC: (ctxObj.activeLowAir != null ? ctxObj.activeLowAir : (ctxObj.rawTempLow != null ? ctxObj.rawTempLow : null)),
          feelsC: (ctxObj.activeLowFeel != null ? ctxObj.activeLowFeel : (ctxObj.providerFeelLow != null ? ctxObj.providerFeelLow : null)),
          activeC: (ctxObj.activeLow != null ? ctxObj.activeLow : valN),
          effectiveMeta: ctxObj.activeLowMeta || null
        };
      }
      var attrs = '';
      if (showActive && explain) {
        attrs = ' data-feel-kind="active" data-feel-explain="' + _esc(encodeURIComponent(JSON.stringify(explain))) + '" role="button" tabindex="0" aria-label="' + _esc(_t('widget.forecast.activeExplainAria', 'Trip Dialer Real Feel: {temp}°. Tap to learn why.').replace('{temp}', String(Math.round(valN)))) + '" title="' + _esc(_t('widget.forecast.activeExplainTitle', 'Tap to learn why this is the Trip Dialer Real Feel temperature')) + '"';
      } else {
        attrs = ' title="' + _esc(titleTxt) + '"';
      }
      return '<div class="gp-fc-pill gp-fc-pill-feel"' + tint + attrs + '>' +
        '<span class="gp-fc-ico" aria-hidden="true">' + (showActive ? '⚡' : '🌡️') + '</span>' +
        '<span class="gp-fc-l">' + _esc(shortLabel) + '</span>' +
        '<span class="gp-fc-v"' + vStyle + '>' + Math.round(valN) + '°C</span>' +
        '</div>';
    }
    for (var bi = 0; bi < badges.length; bi++) {
      if (badges[bi].key === 'gear.trigger.minTemp') {
        var _feelPill = _feelPillHtmlForCtx(ctx);
        lead.push(_feelPill || gearTriggerBadgesHtml([badges[bi]], 'gp-fc'));
      } else {
        lead.push(gearTriggerBadgesHtml([badges[bi]], 'gp-fc'));
      }
      leadKeys.push(badges[bi].key);
      if (badges[bi].key === 'gear.trigger.minTemp' && actPill) { lead.push(actPill); leadKeys.push('gp.activity'); }
      // The companion follows the activity: both are trip facts rather than
      // weather, and both answer "what shaped this pack?" — the activity in the
      // gear the engine suggests, the companion in the Companion group that
      // appears or does not.
      if (badges[bi].key === 'gear.trigger.minTemp' && companionPill) { lead.push(companionPill); leadKeys.push('gp.companion'); }
    }
    // Always include min feel pill when available (lead context), even if
    // temp-trigger badges did not produce a minTemp row.
    var _alwaysFeel = _feelPillHtmlForCtx(ctx);
    if (_alwaysFeel && leadKeys.indexOf('gear.trigger.minTemp') === -1) {
      lead.unshift(_alwaysFeel);
      leadKeys.unshift('gear.trigger.minTemp');
      if (actPill) { lead.splice(1, 0, actPill); leadKeys.splice(1, 0, 'gp.activity'); }
      if (companionPill) { lead.splice(actPill ? 2 : 1, 0, companionPill); leadKeys.splice(actPill ? 2 : 1, 0, 'gp.companion'); }
    }
    if (mini) {
      // MINI ROW PRIORITY (user request: "show the max temp too. if rain
      // probability is high or wind we need to show those pills too"): the
      // collapsed row states the two temperatures, the trip's activity and
      // companion, then the two weather readings that change what goes in the
      // pack. It used to stop at three pills in badge order, so a windy rainy
      // 12–15 °C walk showed Min / Activity / Companion and never said Windy or
      // Rainy — the readings that decide the shell and the stakes.
      //
      // The cap is a READING BUDGET, not a geometry limit: the host rows wrap
      // (`.gp-fc-strip--mini` and `.gp-pc-pills`), so extra pills take a second
      // line instead of clipping. Anything outside the priority list (Very
      // Cold, Cold, UV, Quick Trip, Nominal) fills the budget left in badge
      // order. The NEGATIVE shape never does: it is a property of the trip
      // rather than a weather condition, and the expanded strip always states
      // it. The POSITIVE `overnight` badge is a condition (it suppresses
      // Nominal by design), so it is left in place.
      var MINI_CAP = 6;
      var miniPriority = ['gear.trigger.minTemp', 'gp.activity', 'gp.companion',
        'gear.trigger.maxTemp', 'gear.trigger.hot', 'gear.trigger.windy', 'gear.trigger.rainy'];
      var miniPills = [];
      var miniTaken = [];
      for (var pk = 0; pk < miniPriority.length && miniPills.length < MINI_CAP; pk++) {
        var pit = leadKeys.indexOf(miniPriority[pk]);
        if (pit === -1) continue;
        miniPills.push(lead[pit]);
        miniTaken.push(pit);
      }
      for (var mp = 0; mp < lead.length && miniPills.length < MINI_CAP; mp++) {
        if (miniTaken.indexOf(mp) !== -1) continue;
        if (leadKeys[mp] === 'gear.trigger.notOvernight') continue;
        miniPills.push(lead[mp]);
      }
      if (!miniPills.length) return '';
      return _fcStripHtml('gp-fc-strip gp-fc-strip--mini', miniPills);
    }
    if (!lead.length) return '';
    return _fcStripHtml('gp-fc-strip', lead);
  }

  // Missing-mandatory detection — band-scaled, shared GearKit model.
  // WHAT is required comes from GearKit.requiredLayers('Clothing', band) —
  // the exact band-scaled coverage model the Gear Optimizer matrix renders
  // (base active+bottom+acc always — sun hat when hot, beanie/buff when
  // cold; shoes from 12–15°C down; thin gloves from 8–12°C down; socks from
  // 5–8°C; shell+static from 0–2°C) — plus the same rain override the
  // optimizer applies (wet forces the shell; wet + cold also gloves/acc).
  // Whether the user HAS a layer stays name-based
  // (`_layer`/`_satisfiesLayer`): name matching is how we recognize items
  // that were never subcategorized, so it lives here, not in GearKit.

  // SUGGEST catalog layer keys → pack LAYERS entries (the same layer
  // vocabulary the optimizer's matrix columns + kit checklists use). One
  // source of truth: the pack's recommendation rows render with the same
  // layers the optimizer shows, so they bucket into the same subcategory
  // sections.
  var SUG_LAYER_MAP = {
    active: LAYERS.active, static: LAYERS.insulation, shell: LAYERS.shell,
    bottom: LAYERS.bottom, socks: LAYERS.socks, shoes: LAYERS.shoes,
    gloves: LAYERS.gloves, acc: LAYERS.accessory,
    pad: LAYERS.pad, bag: LAYERS.bag, top: LAYERS.top,
    tent: LAYERS.tent, tarp: LAYERS.tarp, bivy: LAYERS.bivy,
    ground: LAYERS.ground, stakes: LAYERS.stakes,
    stove: LAYERS.stove, 'winter-fuel': LAYERS['winter-fuel'], cookware: LAYERS.cookware, filter: LAYERS.filter,
    bottle: LAYERS.bottle, food: LAYERS.food,
    nav: LAYERS.nav, phone: LAYERS.phone, first: LAYERS.first, light: LAYERS.light,
    repair: LAYERS.repair, sun: LAYERS.sun, poles: LAYERS.poles,
    // The pack liner's own Essentials role (heavy-rain requirement) — without
    // this entry the catalog row fell to the `acc` fallback and wore the
    // generic Accessory caption beside the shell it backs up.
    liner: LAYERS.liner,
    // The cover is the OUTSIDE half of the same waterproofing answer. Without
    // this entry its plan row fell to the `acc` fallback, so the pack called a
    // row the engine plans as `cover` an Accessory and the parity sweep failed.
    cover: LAYERS.cover,
    dog: LAYERS.dog, 'dog-sleep': LAYERS['dog-sleep'],
    // 'carry' maps the SUGGEST 'Backpack' entry (which the catalog files under
    // Essentials) to the pack's carry layer so the optimizer row + pack
    // checklist agree (backpack-as-gear feature). The ROW it produces is filed
    // under the Backpack category, not Essentials — see the carry branch in the
    // kit loop.
    carry: LAYERS.carry,
    Other: LAYERS.other
  };

  // Human reason for a kit-category recommendation row (the badge tooltip /
  // detail meta). Stays pack-specific copy; the NAME/icon/weight come from
  // the shared SUGGEST catalog. `tier` is the engine's tier for the row, so
  // the wording and the badge state the SAME severity ('Kit Essential' beside
  // a RECOMMENDED badge was the copy disagreeing with the engine).
  //
  // The severity word and the carry copy are TRANSLATED, and had to become so
  // here: the reason is appended to the badge tooltip, and the badge word
  // already was localized — so a Spanish row read "Recomendado · Kit
  // Recommended · …" (the suite pinned that no untranslated "Recommended"
  // survives in it). That was survivable while a recommendation row was rare;
  // it is not now that a pack is recommended at EVERY shape and Backpack
  // LEADS the category order, which put the untranslated tier word on the very
  // first row of the pack.
  function _kitRecReason(catKey, layerKey, pick, wxCtx, draft, tier) {
    var severity = tier === _recTierValue('RECOMMENDED')
      ? _t('widget.gearpack.recReason.essential', 'Essential')
      : _t('widget.gearpack.recReason.recommended', 'Recommended');
    // Generic category reasons: i18n keys (widget.gearpack.recReason.*).
    // Backpack-as-gear: the carry row's reason carries the capacity hint so
    // the recommendation is actionable (docs/backpack-gear-feature.md §8).
    // Trip-style aware: a 2-day overnighter needs 20–40 L, a week-long trip
    // 40–70 L — the SUGGEST 'Backpack' entry carries no capacity itself, so
    // the hint lives here where the draft's length is known.
    //
    // It must also be SHAPE-aware, and used not to be: this branch answered
    // "Overnight … 20–40 L" unconditionally, which was only ever reachable
    // from an overnight trip because that was the only shape the catalog
    // admitted a pack for. A day trip now gets a row too, and an "Overnight"
    // reason on a day trip's daypack would be copy contradicting the row it
    // labels. So the shape decides the wording AND the capacity band, from the
    // same two numbers the catalog entry was gated on.
    if (layerKey === 'carry') {
      var nights = 0;
      try {
        if (draft) {
          nights = Math.max(Number(draft.nights) || 0, Number(draft.durationDays) || 0, 0);
        }
      } catch (_) {}
      var dayTrip = !_isOvernightTrip(draft);
      if (dayTrip) {
        return _tWith('widget.gearpack.recReason.packDay',
          'Day {tier} · Carry your kit — suggest a 20–25 L daypack for this trip',
          { tier: severity });
      }
      var capHint = nights >= 4 ? '40–70 L' : '20–40 L';
      return _tWith('widget.gearpack.recReason.packNight',
        'Overnight {tier} · Carry your kit — suggest {cap} for this trip',
        { tier: severity, cap: capHint });
    }
    // THE HEADLAMP A DARK TRIP IS OFFERED says WHY: the clock, not the band.
    // Read from the same dark window the trip's shape was decided by, so the
    // row and the plan cannot disagree about which ends are dark. A lamp that
    // is in the plan for the night-out reason (no clock to quote) keeps the
    // category's own wording below.
    if (layerKey === 'light') {
      var dark = _tripDarkWindow(draft);
      if (dark && dark.dark === true) {
        var gkClock = _gk();
        var hhmm = (gkClock && typeof gkClock.minutesToHhmm === 'function')
          ? gkClock.minutesToHhmm
          : function () { return ''; };
        var when = [];
        if (dark.startsDark && dark.startMin != null) {
          when.push(_tWith('widget.gearpack.recReason.darkStarts',
            'starts {time}', { time: hhmm(dark.startMin) }));
        }
        if (dark.endsDark && dark.endMin != null) {
          when.push(_tWith('widget.gearpack.recReason.darkEnds',
            'finishes {time}', { time: hhmm(dark.endMin) }));
        }
        if (when.length) {
          return _tWith('widget.gearpack.recReason.headlampDark',
            'Safety {tier} · {when} — a headlamp for the dark',
            { tier: severity, when: when.join(' · ') });
        }
      }
    }
    if (catKey === 'Companion') return _tWith('widget.gearpack.recReason.companion', 'Companion {tier} · Recommended gear for your dog', { tier: severity });
    if (catKey === 'Sleep') return _tWith('widget.gearpack.recReason.sleep', 'Overnight {tier} · Thermal sleep envelope for {temp}', { tier: severity, temp: String((wxCtx && wxCtx.nightTemp) != null ? wxCtx.nightTemp : '--') });
    if (catKey === 'Shelter') return _tWith('widget.gearpack.recReason.shelter', 'Overnight {tier} · Wind, condensation & weather protection', { tier: severity });
    if (catKey === 'Cook & Hydration') return _tWith('widget.gearpack.recReason.cook', 'Kit {tier} · Cooking & hydration for the trip', { tier: severity });
    if (catKey === 'Essentials') return _tWith('widget.gearpack.recReason.essentials', 'Safety {tier} · Basic safety & comfort kit', { tier: severity });
    if (catKey === 'Other') return _tWith('widget.gearpack.recReason.other', 'Kit {tier} · Useful item for the trip', { tier: severity });
    return _tWith('widget.gearpack.recReason.otherItem', 'Kit {tier} · {item} for this trip', { tier: severity, item: String(pick && pick.name ? pick.name : 'item') });
  }

  function _detectMissingMandatory(allItems, wxCtx, draft) {
    var hasActive = false;
    var hasBottom = false;
    var hasShoes = false;
    var hasSocks = false;
    var hasGloves = false;
    var hasWarmHat = false; // beanie/toque/knit hat — required at sub-freezing
    var hasHead = false;    // a HEAD item (beanie / hat / cap) — a buff is NECK
    var hasNeck = false;    // buff / neck gaiter / neck warmer — the acc role's OTHER half
    var hasInsulation = false;
    var hasShell = false;

    for (var i = 0; i < allItems.length; i++) {
      var it = allItems[i];
      if (!it) continue;
      var _facts = _ownedItemFacts(it);
      var nm = _facts.nm;
      var lyr = _facts.layer;
      // One item index record per row for this whole scan (8 layer checks
      // below read its cached answers instead of re-classifying).
      // A worn role may confirm its own word by NAME, never another worn
      // role's (WORN_ROLE_CLS — the same guard `_satisfiesLayer` carries).
      // Without it a socks item named "Water shoes socks" marked shoes as
      // PRESENT here, so the shoes gap row was never built while the match
      // above correctly refused to badge the socks as shoes: Clothing
      // rendered with no Shoes section and no recommendation for it (user
      // report 2026-11-24: "why Shoes aren't recommended???").
      //
      // And the ROLE is the tie to the requirement, not a word anywhere in the
      // list: a Companion "Dog Booties" or an Essentials boot-spike sits in
      // another category, so it cannot answer Clothing's shoes row. The flags
      // therefore ask the SAME question the match does (`_satisfiesLayer`) —
      // category guard, worn-role guard — instead of carrying a second, looser
      // name test that only the presence scan believes.
      // The SAME two predicates the layer match reads (`_isActiveName` /
      // `_isBottomName`): this scan used to test bare substrings too, so a
      // short-sleeved tee marked BOTTOMS present and the pack never drew the
      // Bottoms row it was missing (user report 2026-12-06).
      // …and every one of these asks for a CLOTHING role, so the pair a reader
      // wears INSIDE the sleeping bag cannot answer it (user report 2026-12-10:
      // "missing sleep bottoms"). A "Thermal Sleep Leggings" classifies as
      // Sleep's `bottom`, and the bare class test below read that as the day's
      // Bottoms: the trip carried no trousers and the pack still withheld the
      // row. The predicate is the same one the recommendation's coverage check
      // uses, so presence and coverage cannot disagree about the same pair.
      if (_itemSatisfiesLayer(_facts, it, 'active', null, 'Clothing')) hasActive = true;
      if (_itemSatisfiesLayer(_facts, it, 'bottom', null, 'Clothing')) hasBottom = true;
      if (_itemSatisfiesLayer(_facts, it, 'shoes', null, 'Clothing')) hasShoes = true;
      if (_itemSatisfiesLayer(_facts, it, 'socks', null, 'Clothing')) hasSocks = true;
      if (_itemSatisfiesLayer(_facts, it, 'gloves', null, 'Clothing')) hasGloves = true;
      // THE SHARED TAXONOMY OWNS THE WORDS (user report 2026-11-29: a Spanish pack
      // that carried "Braga de cuello" still warned "2 piezas obligatorias fuera
      // del armario (Warm Beanie, Buff / Neck Gaiter)"). Every token list in this
      // scan is English, so a name the reader sees in their own language never
      // answered the head/neck roles and the deploy warning claimed mandatory
      // pieces were missing from a closet that had them. `accessorySubForName` is
      // the ONE owner of head-vs-neck — it already knows 'braga (de cuello)',
      // 'cuello', 'pañuelo', 'gorro', 'sombrero' — so the scan asks it instead of
      // growing a second vocabulary. The English tokens stay as the fallback for
      // a boot without the taxonomy bridge.
      var accRole = _facts.accRole;
      // HEAD is not WARM: a sun cap files as Head too, and the sub-freezing bands
      // ask for a warm hat specifically. So the taxonomy answers the ROLE and the
      // words still decide the warmth.
      var warmHat = nm.indexOf('beanie') >= 0 || nm.indexOf('bennie') >= 0 || nm.indexOf('balaclava') >= 0 || nm.indexOf('warm hat') >= 0 || nm.indexOf('toque') >= 0 || nm.indexOf('thermal hat') >= 0 || nm.indexOf('knit hat') >= 0 || nm.indexOf('winter hat') >= 0
        || nm.indexOf('gorro') >= 0 || nm.indexOf('pasamonta\u00f1as') >= 0 || nm.indexOf('cubreorejas') >= 0;
      // "Any headwear" for the milder bands — MUST stay in lockstep with
      // _satisfiesLayer('accessory')'s warm-band acceptance (which includes
      // 'neck gaiter'). Before this, an owned Neck Gaiter / Buff left the
      // warm-band Sun Hat / Cap requirement flagged NOT IN CLOSET (a false
      // claim — the user owns suitable headwear), because the has* scan
      // missed the 'neck gaiter' token that the stricter match accepts
      // (audit fix). Sub-freezing bands are unaffected: they require
      // hasWarmHat, not hasAcc.
      // …AND ONLY A HEAD ITEM ANSWERS THE HEAD ASK (user report 2026-12-01: the
      // pack showed a Neck row and no Head row at all, with "✚ Head" offered as
      // an empty sub). The catalogue names a head pick AND a neck pick at the
      // cold/mild bands — `["Neck Gaiter / Buff", "Warm Beanie", "Sunglasses"]`
      // — and the optimizer's acc column draws both. The pack's one acc row was
      // satisfied by EITHER, so owning a buff meant never being offered a hat,
      // and the engine's own head pick was never drawn.
      if (accRole === 'Head' || warmHat
          || nm.indexOf('sun hat') >= 0 || nm.indexOf('wide brim') >= 0
          || /\bhat\b/.test(nm) || /\bcap\b/.test(nm)
          || nm.indexOf('headband') >= 0 || nm.indexOf('visor') >= 0) hasHead = true;
      // The acc role has TWO filing targets and the cold bands ask for both:
      // a beanie alone satisfies `acc` but leaves the Neck column empty.
      if (accRole === 'Neck'
          || /\b(buffs?|neck gaiters?|neck warmers?|neck tubes?|bandanas?|scarves?|scarfs?|snoods?|balaclavas?)\b/.test(nm)) hasNeck = true;
      if (warmHat) hasWarmHat = true;
      // Same category guard for the outer layers: a dog's fleece or a pack's
      // rain cover is not the garment this trip wears.
      if (_itemSatisfiesLayer(_facts, it, 'insulation', null, 'Clothing')) hasInsulation = true;
      if (_itemSatisfiesLayer(_facts, it, 'shell', null, 'Clothing')) hasShell = true;
    }

    var tempLow = wxCtx && wxCtx.tempLow != null ? wxCtx.tempLow : null;
    var tempHigh = wxCtx && wxCtx.tempHigh != null ? wxCtx.tempHigh : null;
    var isCold = tempLow != null && tempLow <= 5;
    var isWet = (wxCtx && wxCtx.rain != null && wxCtx.rain > 20) || (tempLow != null && tempLow <= 8 && wxCtx && wxCtx.rain != null && wxCtx.rain > 10);

    // ── Shared band-scaled requirement set (GearKit) ────────────────────
    // The trip's coldest temp maps onto the matrix row: bandForTemp(5) ===
    // 'range2_5' → the SAME required set the optimizer's 2–5°C column shows.
    // Unknown temps → warm default (base layers only).
    var reqSet = [];
    var rank = 7;
    var gk = _gk();
    var gearMode = _gearMode();
    // THE plan — the same mode × weather × activity × shape call the Gear
    // Optimizer consumes (GearKit strategyPlan → canonical band, weather token
    // and weather-adjusted requirement spec). The pack passes its forecast
    // (temps + rain %) and the trip activity; the optimizer passes its
    // simulator state — both resolve to the SAME data, and the row badges in
    // this scan read THIS plan (see `_recTier`). The wet rule (rain > 20%, or
    // >10% when the low is ≤ 8°C) and the rain/snow/wind shell overrides live
    // in GearKit, not here. Unspecified trip activity ('any') defaults the
    // SUGGEST lookup to the foot family (hiking) — the pre-shared behavior —
    // so the catalog can't mix cycling + trail picks on a generic trip; the
    // requirement spec is activity-independent, only the suggestion set
    // changes.
    var plan = _tripPlan(wxCtx, draft);
    if (plan) {
      var rankOf = gk && gk.TEMP_IDX;
      rank = (rankOf && rankOf[plan.bandKey] != null) ? rankOf[plan.bandKey] : 7;
      // The row SET is what the trip SHOULD CARRY, so it is the requirements
      // PLUS what the mode offers (Recommended's just-in-case windbreaker).
      // The two are separate lists in the engine precisely so this can be a
      // union here while everything that COUNTS stays on `req` alone — a
      // "missing mandatory" scan that chased an offered layer was reporting a
      // gap nobody is missing.
      reqSet = plan.required.req.slice();
      if (Array.isArray(plan.required.optional) && plan.required.optional.length) {
        for (var oi = 0; oi < plan.required.optional.length; oi++) {
          if (reqSet.indexOf(plan.required.optional[oi]) === -1) reqSet.push(plan.required.optional[oi]);
        }
      }
    } else {
      // Degrade (no GearKit — early boot / exotic test): old always-on base
      // + wet shell, so the pack still flags the essentials it always did.
      reqSet = ['active', 'bottom', 'shoes'];
      if (isWet && reqSet.indexOf('shell') === -1) reqSet.push('shell');
    }
    // The trip's SHAPE, resolved once — a day trip has no Sleep / Shelter /
    // carry plan at all (the engine's shape policy), and the degraded catalog
    // fallbacks below read this one answer.
    var tripShape = _tripShape(draft);
    var sugAct = _tripActivityKey();
    if (!sugAct || sugAct === 'any') sugAct = 'hiking';

    var missing = [];

    function pushIfMissing(layerKey, row) {
      if (reqSet.indexOf(layerKey) === -1) return;
      if (layerKey === 'active' && hasActive) return;
      if (layerKey === 'bottom' && hasBottom) return;
      if (layerKey === 'shoes' && hasShoes) return;
      if (layerKey === 'socks' && hasSocks) return;
      if (layerKey === 'gloves' && hasGloves) return;
      // Band-aware headwear: sub-freezing needs a WARM hat (a sun cap won't
      // do at -2°C); milder bands accept any headwear (sun cap / buff).
      if (layerKey === 'acc' && (rank <= 1 ? hasWarmHat : hasHead)) return;
      if (layerKey === 'static' && hasInsulation) return;
      if (layerKey === 'shell' && hasShell) return;
      if (row && row._trigger == null) row._trigger = layerTrigger(plan && plan.required, layerKey);
      missing.push(row);
    }

    // ── 🧥 CLOTHING CATEGORY ──────────────────────────────────────────
    // Row order follows the shared LAYER_SETS order (active, bottom, shoes,
    // socks, shell, static, gloves, acc) — the same order the optimizer's
    // coverage row lists them. Rows are activity-aware: a cycling trip gets
    // cycling-specific picks (jersey, padded shorts, cycling socks, cycling
    // gloves, windbreaker/softshell) at every band — never trail gear
    // (user reports: "trail sandals for cycling???", "do the same for socks
    // pants maillot etc").
    var tripActKey = _tripActivityKey();
    var cycling = tripActKey === 'cycling';
    // Missing-row NAMES + ICONS come from the SHARED SUGGEST catalog — the
    // exact entries strategyPlan returns and the optimizer's matrix cells
    // render — so the pack can never drift from the optimizer's vocabulary
    // (user request: same names/icons on both sides). `sugPick(layer)` finds
    // the band × activity pick (preferring `must` entries); the branch
    // literals below are only the no-GearKit fallback. The `_reason` copy
    // stays pack-specific.
    function sugPick(layerKey) {
      if (!plan || !plan.suggestions) return null;
      var candidates = [];
      for (var si = 0; si < plan.suggestions.length; si++) {
        var se = plan.suggestions[si];
        if (!se || se.layer !== layerKey) continue;
        candidates.push(se);
      }
      if (!candidates.length) return null;
      // WHICH candidate answers a layer is the ENGINE's question, asked once
      // (`pickLayerItem`): forecast/severe row, `recommended` flag, specificity,
      // weight (Ultralight ranks on weight alone). A local copy of this rule is
      // how the scan named a Softshell the optimizer answered with Full
      // Technical Shell, and how a pack switched to Ultralight could disagree
      // with the engine's own projection.
      var engine = _gk();
      if (engine && typeof engine.pickLayerItem === 'function') {
        return engine.pickLayerItem(candidates, gearMode) || candidates[0];
      }
      var lightest = candidates[0];
      for (var li = 1; li < candidates.length; li++) {
        if (_parseGrams(candidates[li].wt) < _parseGrams(lightest.wt)) lightest = candidates[li];
      }
      if (gearMode === 'ultralight') return lightest;
      for (var ri = 0; ri < candidates.length; ri++) {
        if (candidates[ri].recommended === true) return candidates[ri];
      }
      return lightest;
    }
    // Applies the catalog name/icon to a row; returns true when found.
    function nameRow(row, layerKey) {
      var pick = sugPick(layerKey);
      if (!pick) return false;
      row._name = pick.name;
      row.name = pick.name;
      if (pick.icon) row._thumb = pick.icon;
      return true;
    }
    // WHY the engine asked for a layer, in the engine's own token —
    // 'base' | 'temp' | 'weather' | 'shape' | 'optional', set by
    // `requiredLayersForBand` / `requiredLayersForMode` (see `reasons` in
    // GearKit). A surface that wants to say "this row is here because of the
    // forecast" reads THIS rather than re-deriving a trigger by matching the
    // row's prose — the prose is copy, and copy changes.
    function layerTrigger(spec, layerKey) {
      var rs = spec && spec.reasons;
      return (rs && rs[layerKey] != null) ? rs[layerKey] : '';
    }
    // The row's TIER comes from the engine, never from the row's own
    // construction: the catalog pick the plan names for this layer decides
    // (its `must` flag is the same one the optimizer's suggestion chip
    // paints), and a layer the catalog does not name falls back to the
    // requirement trigger. This is what makes an auto-added row carry its
    // REQUIRED / RECOMMENDED badge instead of appearing unflagged.
    function applyTier(row, layerKey) {
      var tier = _recTier(plan && plan.required, layerKey, sugPick(layerKey));
      row._badge = tier;
      // `_must` is the boolean the render reads ("is this the RECOMMENDED
      // one"), and it is derived from the engine's own vocabulary rather than a
      // literal, so the rename cannot leave it permanently false.
      row._must = tier === _recTierValue('RECOMMENDED');
      return row;
    }
    var activeRow = { category: 'Clothing', _isMissing: true, _layer: LAYERS.active };
    if (!nameRow(activeRow, 'active')) {
      if (cycling) {
        activeRow._name = rank >= 4 ? 'Cycling Jersey' : 'Merino Cycling Base';
        activeRow.name = activeRow._name;
        activeRow._thumb = '👕';
      } else {
        activeRow._name = 'Active Baselayer / Sun Hoody';
        activeRow.name = activeRow._name;
        activeRow._thumb = '👕';
      }
    }
    // The tier first — the copy below states the SAME severity the badge
    // carries, so a RECOMMENDED row never claims to be required.
    applyTier(activeRow, 'active');
    activeRow._reason = cycling
      ? (rank >= 4 ? 'Cycling Essential · Breathable jersey for pedaling effort' : 'Cycling Essential · Thermal base layer under the jersey')
      : (activeRow._badge === _recTierValue('RECOMMENDED')
        ? 'Required · You need to wear this'
        : _t('widget.gearpack.recActive', 'Recommended · Breathable layer for the moving day'));
    pushIfMissing('active', activeRow);
    var bottomRow = { category: 'Clothing', _isMissing: true, _layer: LAYERS.bottom };
    if (!nameRow(bottomRow, 'bottom')) {
      if (cycling) {
        bottomRow._name = rank >= 4 ? 'Padded Cycling Shorts' : 'Cycling Tights';
        bottomRow.name = bottomRow._name;
        bottomRow._thumb = '🩳';
      } else {
        bottomRow._name = 'Hiking Pants / Shorts';
        bottomRow.name = bottomRow._name;
        bottomRow._thumb = '👖';
      }
    }
    applyTier(bottomRow, 'bottom');
    bottomRow._reason = cycling
      ? (rank >= 4 ? 'Cycling Essential · Chamois pad for saddle comfort' : 'Cycling Essential · Thermal tights for cold rides')
      : (bottomRow._badge === _recTierValue('RECOMMENDED')
        ? 'Required · Bottom layer required on body'
        : _t('widget.gearpack.recBottom', 'Recommended · Leg protection for the day'));
    pushIfMissing('bottom', bottomRow);
    // Shoes + socks rows are band-aware: a hot trip needs trail sandals +
    // liner socks, a cold one boots + merino — the catalog picks by band
    // (both layers are always required). Cycling gets stiff-soled cycling
    // shoes + cycling socks at every band — never sandals or trail socks.
    var shoesRow = { category: 'Clothing', _isMissing: true, _layer: LAYERS.shoes };
    if (!nameRow(shoesRow, 'shoes')) {
      if (tripActKey === 'cycling') {
        shoesRow._name = 'Cycling Shoes';
        shoesRow.name = shoesRow._name;
        shoesRow._thumb = '👟';
      } else if (rank >= 6) {
        shoesRow._name = 'Trail Sandals';
        shoesRow.name = shoesRow._name;
        shoesRow._thumb = '🩴';
      } else {
        shoesRow._name = 'Trail Running Shoes / Boots';
        shoesRow.name = shoesRow._name;
        shoesRow._thumb = '🥾';
      }
    }
    applyTier(shoesRow, 'shoes');
    shoesRow._reason = tripActKey === 'cycling'
      ? 'Cycling Essential · Stiff-soled pedaling efficiency & foot protection'
      : (rank >= 6 ? 'Trail Essential · Breathable foot protection for warm weather'
        : (shoesRow._badge === _recTierValue('RECOMMENDED')
          ? 'Required · Trail traction & foot protection'
          : _t('widget.gearpack.recShoes', 'Recommended · Footwear for the trail')));
    pushIfMissing('shoes', shoesRow);
    var socksRow = { category: 'Clothing', _isMissing: true, _thumb: '🧦', _layer: LAYERS.socks };
    if (!nameRow(socksRow, 'socks')) {
      if (cycling) {
        socksRow._name = 'Cycling Socks';
        socksRow.name = socksRow._name;
      } else if (rank >= 4) {
        socksRow._name = 'Ankle Liner Socks';
        socksRow.name = socksRow._name;
      } else {
        socksRow._name = 'Merino Wool Hiking Socks';
        socksRow.name = socksRow._name;
      }
    }
    socksRow._reason = cycling
      ? 'Cycling Essential · Foot comfort & blister defense'
      : (rank >= 4 ? 'Trail Essential · Blister defense & foot comfort'
        : (isCold ? 'Winter Essential' : 'Trail Essential') + ' · Thermal foot insulation & blister defense');
    applyTier(socksRow, 'socks');
    pushIfMissing('socks', socksRow);
    var shellRow = { category: 'Clothing', _isMissing: true, _thumb: '🧥', _layer: LAYERS.shell };
    // The windbreaker IS the wind answer, so the no-GearKit fallback has to
    // name it too — a wind trip must never be answered with a rain shell.
    var windyShell = !!(plan && plan.weatherToken === 'wind');
    if (!nameRow(shellRow, 'shell')) {
      if (windyShell) {
        shellRow._name = cycling ? 'Cycling Windbreaker' : 'Windbreaker';
        shellRow.name = shellRow._name;
      } else if (cycling && rank >= 3) {
        shellRow._name = 'Cycling Windbreaker';
        shellRow.name = shellRow._name;
      } else if (cycling) {
        shellRow._name = 'Cycling Softshell';
        shellRow.name = shellRow._name;
      } else {
        shellRow._name = 'Rain Shell (Waterproof Jacket)';
        shellRow.name = shellRow._name;
      }
    }
    // Say WHY the shell is here, off the engine's TRIGGER token: 'temp' when the
    // ladder asked for it, 'weather' when rain/wind did. Three reasons this
    // reads the trigger and not the badge:
    //   • a windy trip has no rain to protect against, so quoting a rain chance
    //     on its windbreaker row was simply wrong;
    //   • the ladder now requires the shell from 8–12 °C down, and a clear
    //     10 °C walk was answered "Rain chance 0% protection";
    //   • at those mild bands the catalog's shell pick is the weather row, which
    //     is NOT `recommended` for a dry day — so the badge read a temperature
    //     requirement as an optional layer. The trigger cannot be fooled that way.
    var shellTrigger = layerTrigger(plan && plan.required, 'shell');
    // WET beats TEMP for the COPY (the rain chance is the magnitude the user
    // wants to see on a rain shell); the tier is the same either way.
    var wetShell = !windyShell && /^(rain|snow)$/i.test(String((plan && plan.weatherToken) || ''));
    var tempShell = !windyShell && !wetShell && shellTrigger === 'temp';
    if (windyShell) {
      shellRow._reason = cycling
        ? 'Cycling Essential · Packable wind protection for fast descents'
        : _tWith('widget.gearpack.windShell',
            'Wind Protection · {wind} of wind on the route', { wind: wxCtx.wind || '--' });
    } else if (tempShell) {
      shellRow._reason = cycling
        ? 'Cycling Essential · Windproof insulation for freezing rides'
        : _tWith('widget.gearpack.tempShell',
            'Temperature Essential · Shell required at this band (low {temp})',
            { temp: wxCtx.nightTemp || '--' });
    } else {
      shellRow._reason = cycling
        ? (rank >= 3 ? 'Cycling Essential · Packable wind protection for fast descents' : 'Cycling Essential · Windproof insulation for freezing rides')
        : 'Weather Precaution · Rain chance ' + (wxCtx.precip || '--') + ' protection';
    }
    applyTier(shellRow, 'shell');
    if (shellTrigger === 'temp' || shellTrigger === 'weather') {
      // A layer the LADDER or the FORECAST requires is not optional because the
      // catalogue's pick for this band happens not to be flagged `recommended`:
      // the mild band's shell pick is the rain row, so a clear 10 °C trip got a
      // REQUIRED shell badged optional beside a coverage row counting it as
      // missing (user report: "we are missing some shell clothing"). `tiers` is
      // the engine's severity for that requirement — reading it cannot invent
      // one. Scoped to the shell on purpose: the other conditional layers keep
      // the pick-flag rule their surfaces and plans were built around.
      var shellTier = (plan && plan.required && plan.required.tiers && plan.required.tiers.shell)
        || _recTierValue('RECOMMENDED');
      shellRow._badge = shellTier;
      shellRow._must = shellTier === _recTierValue('RECOMMENDED');
    }
    pushIfMissing('shell', shellRow);
    // Static warmth's tier is the engine's: the ladder's ≤0–2°C requirement
    // is REQUIRED, while the layer a NIGHT out adds "just in case" is the
    // plan's RECOMMENDED answer (the same ✦ the optimizer's cell shows for
    // it). "Required for low temps (24°)" was never true of an overnight add
    // — that mismatch is exactly what left the row auto-added and unbadged.
    var staticRow = { category: 'Clothing', _isMissing: true, _layer: LAYERS.insulation };
    if (!nameRow(staticRow, 'static')) {
      staticRow._name = 'Insulation Layer (Puffy / Down Jacket)';
      staticRow.name = staticRow._name;
      staticRow._thumb = '🧥';
    }
    applyTier(staticRow, 'static');
    staticRow._reason = staticRow._badge === _recTierValue('RECOMMENDED')
      ? 'Static Warmth Critical · Required for low temps (' + (wxCtx.nightTemp || '--') + ')'
      : _t('widget.gearpack.overnightStatic', 'Overnight Precaution · One warm layer for the cool evening');
    pushIfMissing('static', staticRow);
    // Gloves + acc rows are band-aware: a warm trip needs a sun cap, a mild
    // one light gloves + buff, a freezing one insulated gloves + beanie —
    // the catalog picks by band.
    var glovesRow = { category: 'Clothing', _isMissing: true, _thumb: '🧤', _layer: LAYERS.gloves };
    if (!nameRow(glovesRow, 'gloves')) {
      if (cycling) {
        glovesRow._name = 'Cycling Gloves';
        glovesRow.name = glovesRow._name;
      } else if (rank >= 2) {
        glovesRow._name = 'Light Gloves / Liners';
        glovesRow.name = glovesRow._name;
      } else {
        glovesRow._name = 'Thermal Gloves / Wind Mitts';
        glovesRow.name = glovesRow._name;
      }
    }
    glovesRow._reason = cycling
      ? 'Cycling Essential · Grip, wind & cold protection'
      : (rank >= 2 ? 'Trail Essential · Hand warmth & wind protection'
        : 'Sub-Zero Safety · Hand frostbite protection for ' + (wxCtx.nightTemp || '--'));
    applyTier(glovesRow, 'gloves');
    pushIfMissing('gloves', glovesRow);
    var accRow = { category: 'Clothing', _isMissing: true, _thumb: '🧢', _layer: LAYERS.accessory };
    // ONE ENGINE LAYER, TWO SUBCATEGORIES — and the HEAD row is the HEAD pick
    // (user report 2026-12-01: "we are missing the head recommendation that it
    // should show based on the gear engine"). The catalogue names a head pick
    // AND a neck pick at these bands (`["Neck Gaiter / Buff", "Warm Beanie",
    // "Sunglasses"]`), and the pack files them under Clothing › Head and
    // Clothing › Neck. Naming the head row from the engine's FIRST acc pick put
    // the buff in the HEAD slot whenever it was listed first, so the engine's
    // head pick was never drawn at all — and, with the ask satisfied by any
    // accessory, a buff in the closet closed it outright.
    var accSugs = [];
    try {
      if (gk && typeof gk.suggestFor === 'function' && plan && plan.bandKey) {
        accSugs = gk.suggestFor('Clothing', plan.bandKey, sugAct, gearMode, tripShape,
          { rainPercent: (wxCtx && wxCtx.rain) || 0,
            windKmh: (wxCtx && wxCtx.windKmh != null) ? wxCtx.windKmh : null,
            precipMm: (wxCtx && wxCtx.precipMm != null) ? wxCtx.precipMm : null,
            snowMm: (wxCtx && wxCtx.snowMm != null) ? wxCtx.snowMm : null }) || [];
      }
    } catch (_) { accSugs = []; }
    var headPick = null;
    var neckPick = null;
    for (var asi = 0; asi < accSugs.length; asi++) {
      var asug = accSugs[asi];
      if (!asug || asug.layer !== 'acc') continue;
      if (_accessorySubForName(asug) === 'Neck') { if (!neckPick) neckPick = asug; }
      else if (!headPick) headPick = asug;
    }
    if (headPick && headPick.name) {
      accRow._name = headPick.name;
      accRow.name = headPick.name;
      if (headPick.icon) accRow._thumb = headPick.icon;
    } else if (!nameRow(accRow, 'acc')) {
      // NO HEAD PICK AT THIS BAND — the engine's acc offer IS the neck one (a
      // mild 5–8 °C trip asks for a buff, not a beanie), so the row keeps the
      // band's own name and files under Neck.
      if (cycling && rank >= 5) {
        accRow._name = 'Cycling Cap';
        accRow.name = accRow._name;
      } else if (rank >= 5) {
        accRow._name = 'Sun Hat / Cap';
        accRow.name = accRow._name;
      } else if (rank >= 3) {
        accRow._name = 'Buff / Neck Gaiter';
        accRow.name = accRow._name;
      } else {
        accRow._name = 'Warm Beanie / Thermal Toque';
        accRow.name = accRow._name;
      }
    }
    accRow._reason = (cycling && rank >= 5)
      ? 'Sun Protection · Ventilated cap under the helmet'
      : (rank >= 5 ? 'Sun Protection · UV protection for head & eyes'
        : (rank >= 3 ? 'Head Protection · wind & sun coverage'
          : 'Cold Weather Safety · Head heat loss prevention for ' + (wxCtx.nightTemp || '--')));
    // THE HEAD ROW WEARS THE HEAD PICK'S TIER, not the first acc entry's: the
    // catalogue marks the buff OPTIONAL and the beanie RECOMMENDED, so taking
    // the first acc pick stamped the head row with the buff's tier (cross-
    // surface parity: "row Warm Beanie tier optional ≠ engine recommended").
    if (headPick) {
      var headTier = _recTier(plan && plan.required, 'acc', headPick);
      accRow._badge = headTier;
      accRow._must = headTier === _recTierValue('RECOMMENDED');
    } else {
      applyTier(accRow, 'acc');
    }
    pushIfMissing('acc', accRow);
    // HEAD AND NECK ARE INDEPENDENT SUBCATEGORIES (user direction 2026-11-25).
    // The engine's accessory layer is ONE role, but the pack sections it under
    // Clothing › Head and Clothing › Neck — and the cold bands ask for BOTH:
    // the catalogue lists a neck pick beside the beanie for lt0–range8_12, and
    // the optimizer's acc column draws both. A head row therefore does not
    // stand in for the neck: a beanie says nothing about a buff. The neck pick
    // gets its own row whenever this band's catalogue offers one and the trip
    // carries no neck item (so a 3 °C beanie trip stops showing an empty Neck
    // section — user report 2026-11-25: "no neck recommendations when it is 3
    // degrees").
    if (!hasNeck && neckPick
        && _normGearName(neckPick.name) !== _normGearName(accRow._name || accRow.name)) {
      var neckRow = {
        category: 'Clothing', _isMissing: true, _thumb: neckPick.icon || '🧣',
        _layer: LAYERS.accessory, _name: neckPick.name, name: neckPick.name
      };
      // The tier is the catalogue row's own, not the headwear row's: the
      // engine marks the buff OPTIONAL beside the recommended beanie.
      var neckTier = _recTier(plan && plan.required, 'acc', neckPick);
      neckRow._badge = neckTier;
      neckRow._must = neckTier === _recTierValue('RECOMMENDED');
      neckRow._reason = 'Neck Protection · wind & cold coverage';
      missing.push(neckRow);
    }


    // ── NON-CLOTHING CATEGORIES: SAME SUGGEST catalog as the optimizer ──
    // Companion, Sleep, Shelter, Cook & Hydration, Essentials and Other all
    // fetch their gap-fill recommendations from the SAME GearKit projection
    // the optimizer's kit checklists consume (user: "we need to have 1 source
    // of truth! if it's shown in 1 place it needs to be shown here at the
    // gear pack too"). One row per suggestion layer the user doesn't already
    // own, named + weighed from the shared catalog. WHICH categories the trip
    // plans is the engine's shape answer (`inShape`): a day trip has no Sleep
    // or Shelter plan, and the carry layer's own `shapes: ['overnight']`
    // catalog entry keeps it out of day projections — neither is re-decided
    // here. The old hardcoded pad/bag/tent literals are gone — the catalog
    // names win.
    if (gk && typeof gk.suggestFor === 'function') {
      var kitAct = sugAct; // already normalized (hiking fallback)
      var kitBand = plan && plan.bandKey ? plan.bandKey : (gk.bandForTemp ? gk.bandForTemp(tempLow != null ? tempLow : (tempHigh != null ? tempHigh : 15)) : 'range5_8');
      // The non-Clothing categories are the PLAN'S OWN key set, minus the
      // Clothing block above — not a hand-written list. That list was a sixth
      // copy of the category enum and it was already stale: it had no
      // `Backpack`, so the moment the carry rows moved out of `Essentials` the
      // pack silently stopped recommending a bag at all (the tests caught it:
      // "a day trip recommended no pack" / "an overnight trip recommended no
      // carry layer"). One source, and a category cannot be added to the
      // engine and forgotten here.
      var kitCats = (plan && plan.categories && Object.keys(plan.categories))
        || (gk.LAYER_SETS ? Object.keys(gk.LAYER_SETS) : []);
      var kitPlan = [];
      for (var kfi = 0; kfi < kitCats.length; kfi++) {
        if (kitCats[kfi] !== 'Clothing') kitPlan.push(kitCats[kfi]);
      }
      // ONE recommendation row per ROLE for the whole kit block — not one per
      // category. The bucket below used to be per category, and that is
      // exactly how a catalogue slip becomes a double recommendation: the pack
      // carried `Pack Liner` (filed under `Other`) AND `Waterproof Pack Liner`
      // (filed under `Essentials`), two names the classifier files under one
      // `liner` role, because each won its own category's bucket and no
      // per-category rule could ever compare them (user report). The pack
      // sections a row by category, so the collision is invisible to every
      // layer cap — the role is the only key that sees both.
      //
      // The winner keeps the precedence the per-category bucket already used
      // (`must` first — two dog entries can match one warm band, and the
      // essential one wins), now with the catalogue's own `recommended` flag as
      // the tiebreak: a role's answer is its flagged row, never a weight or
      // insertion-order accident.
      var kitWinners = {};
      var kitWinnerOrder = [];
      for (var kci = 0; kci < kitPlan.length; kci++) {
        var kcCat = kitPlan[kci];
        var kcPlan = plan && plan.categories ? plan.categories[kcCat] : null;
        // A category the shape leaves out has no plan for this trip at all.
        if (kcPlan && kcPlan.inShape === false) continue;
        var kSugs = kcPlan
          ? kcPlan.suggestions
          : (gk.suggestFor(kcCat, kitBand, kitAct, gearMode, tripShape,
              { rainPercent: (wxCtx && wxCtx.rain) || 0, windKmh: (wxCtx && wxCtx.windKmh != null) ? wxCtx.windKmh : null,
                precipMm: (wxCtx && wxCtx.precipMm != null) ? wxCtx.precipMm : null,
                snowMm: (wxCtx && wxCtx.snowMm != null) ? wxCtx.snowMm : null }) || []);
        // The ENGINE's shape trim, asserted at the render boundary: a day trip
        // has no night in it, so the pet's bed and the sleep system are not
        // advice for it (user report: "you are showing Dog Sleeping Pad … for a
        // non overnight trip"). `suggestFor` and `strategyPlan` already trim, so
        // this pass changes nothing for them — it closes the paths that read a
        // kit row from a source the shape policy never reached.
        try {
          if (gk && typeof gk.shapeTrimmedLayers === 'function') {
            var drawnTrim = gk.shapeTrimmedLayers(tripShape, kcCat) || [];
            if (drawnTrim.length) {
              kSugs = kSugs.filter(function (sug) {
                return drawnTrim.indexOf(sug && sug.layer) === -1;
              });
            }
          }
        } catch (_) { /* the engine keeps the answer */ }
        if (!kSugs.length) continue;
        // THE OPTIMIZER'S OWN SHELTER-SYSTEM CHOICE (engine owns it): a live
        // scenario picks ONE tent/tarp/bivy body via `shelterSystemForBand`; the
        // detector must not pack the losing alternative too (12 Ultralight
        // parity sections at 15–18 °C, where the optimizer answers Tarp and the
        // pack packed UL Trekking Pole Tent).
        if (kcCat === 'Shelter' && typeof gk.shelterSystemForBand === 'function') {
          var shelterPick = gk.shelterSystemForBand(kitBand, gearMode);
          if (shelterPick) {
            kSugs = kSugs.filter(function (sug) {
              if (!sug) return false;
              if (sug.layer !== 'tent' && sug.layer !== 'tarp' && sug.layer !== 'bivy') return true;
              return sug.layer === shelterPick;
            });
            if (!kSugs.length) continue;
          }
        }
        // A MATRIX CATEGORY OFFERS ONLY THE LAYERS IT ASKS FOR. Sleep's
        // catalogue block also carries sleep clothing suggestions (top,
        // bottom, accessory) that Ultralight's ladder drops (`req` is pad/bag
        // only) and the optimizer therefore never answers; the pack detector
        // used to pack those dropped clothing rows anyway (216 parity findings
        // on the Ultralight sweep, 2026-12-16). `req` + `optional` is the same
        // set the optimizer's matrix/kits render.
        if (kcPlan && kcPlan.required) {
          var offeredLayers = (kcPlan.required.req || []).slice();
          var offeredOptional = kcPlan.required.optional || [];
          for (var olo = 0; olo < offeredOptional.length; olo++) {
            if (offeredLayers.indexOf(offeredOptional[olo]) === -1) offeredLayers.push(offeredOptional[olo]);
          }
          var isMatrixCat = !(gk.isKit && gk.isKit(kcCat));
          if (isMatrixCat) {
            kSugs = kSugs.filter(function (sug) {
              return sug && offeredLayers.indexOf(sug.layer) !== -1;
            });
            if (!kSugs.length) continue;
          }
        }
        // Collect every role this category offers. Nothing is drawn here —
        // see the render pass after the loop.
        for (var ksj = 0; ksj < kSugs.length; ksj++) {
          var ks = kSugs[ksj];
          if (!ks || !ks.layer) continue;
          var cur = kitWinners[ks.layer];
          if (!cur) {
            kitWinners[ks.layer] = { cat: kcCat, plan: kcPlan, sug: ks };
            kitWinnerOrder.push(ks.layer);
            continue;
          }
          // TWO ALTERNATIVES IN ONE CATEGORY ARE RANKED BY THE ENGINE, NOT BY
          // ARRAY ORDER. The catalogue lists regular and Ultralight rows for
          // the same layer (Trekking Poles vs UL Carbon Trekking Poles), and
          // taking the first one made a pack switched to Ultralight still pack
          // the regular row while the optimizer named the lightest — 378
          // parity findings (user direction 2026-12-16: same gear from both).
          if (cur.cat === kcCat) {
            var betterKit = _pickFromGroup([cur.sug, ks], gearMode);
            if (betterKit && betterKit !== cur.sug) {
              kitWinners[ks.layer] = { cat: kcCat, plan: kcPlan, sug: betterKit };
            }
          } else if (_kitRoleScore(ks) > _kitRoleScore(cur.sug)) {
            kitWinners[ks.layer] = { cat: kcCat, plan: kcPlan, sug: ks };
          }
        }
      }

      // Render pass, AFTER every category has been collected: a row is shown
      // once, in the category that won its role. Rendering inside the
      // collection loop (the first attempt at this) let an early category
      // paint its row before a LATER category's `must` row could outrank it,
      // so the duplicate came back through the back door — the winner has to
      // be known before anything is drawn.
      for (var kli = 0; kli < kitWinnerOrder.length; kli++) {
        var kl = kitWinnerOrder[kli];
        var win = kitWinners[kl];
        if (!win) continue;
        var winCat = win.cat;
        var pick = win.sug;
        var winPlan = win.plan;
        var layerObj = SUG_LAYER_MAP[kl] || LAYERS.accessory;
        // Already covered by a trip/closet item for this layer? (The
        // generic layer has-flags mirror _satisfiesLayer; sleep/shelter
        // keep their own base checks below where relevant.)
        var covered = false;
        // …AND THE CARRY ROLE ASKS ONE MORE QUESTION: does the pack that answers
        // it HOLD this trip? An owned 8 L pack used to close the role however
        // heavy the trip was, so no fitting pack was ever named and the advisory
        // flagged the recommendation it had just made (user report 2026-12-10).
        // The load is the trip's own — gear plus hydration & nutrition.
        var covLoadG = null;
        if (layerObj.cls === 'carry') {
          try { covLoadG = _tripCarryLoadG(gearMode, plan, wxCtx, draft); } catch (_) { covLoadG = null; }
        }
        for (var cov = 0; cov < allItems.length; cov++) {
          var covItem = allItems[cov];
          if (!covItem) continue;
          var covFacts = _ownedItemFacts(covItem);
          if (!(_itemSatisfiesLayer(covFacts, covItem, layerObj.cls, rank, winCat)
            || (winCat === 'Sleep' && kl === 'acc' && _isAnyTempSleepAccessory(covItem)))) continue;
          if (covLoadG != null && !_packHoldsTrip(covItem, covLoadG)) {
            // …EXCEPT A ROW THE LIST ALREADY RECOMMENDS (user report
            // 2026-12-14: the recommended pack and a missing daypack row stood
            // in the same subcategory, while the optimizer drew one). A row
            // the list itself badges as the recommendation is the list's
            // statement for this role; asking again beside it is the second
            // recommendation in one section. The veto still applies to an
            // owned pack the list does NOT badge (the 8 L pack report).
            var covRecWord = _recTierValue('RECOMMENDED');
            if (!(covItem._badge === covRecWord || covItem._recPick === true)) continue;
          }
          covered = true; break;
        }
        if (covered) continue;
        // The row's TIER is the catalog entry's own — the same `must` flag
        // the optimizer's suggestion chip for this item paints (1 source of
        // truth, so a recommended row can never arrive unflagged).
        var kitTier = _recTier(winPlan && winPlan.required, kl, pick);
        // The carry layer's row belongs to the BACKPACK category, not to the
        // catalog category it is suggested from (the 'Backpack' entry sits
        // under Essentials in SUGGEST). Notebooking it as Essentials is what
        // made a backpack recommendation read 'Essentials > Backpack' while
        // every surface displays it under its own Backpack group (user
        // report: "we don't have this anymore … Backpack has its own
        // category").
        var rowCat = (layerObj && layerObj.cls === 'carry')
          ? _backpackMeta('key', 'Backpack')
          : winCat;
        // THE ROW'S SUBCATEGORY COMES FROM THE CLOSET'S OWN CLASSIFIER (user
        // report 2026-11-28: a Multi-tool recommendation was captioned "Other ·
        // Kit" while the very same item reads "Repair" in the closet, so
        // packing it looked like a category change). The CATEGORY is the
        // catalogue block's — the plan entry and the row must name one category
        // (`GearPackCore.tests.js` asserts it) — but the SUB is the taxonomy's,
        // which is what the closet row will state. Only a sub the resolved
        // category actually declares is adopted, so the caption can never name
        // a sub that does not belong where the row is filed.
        var rowSub = '';
        if (pick.name) {
          try {
            var _kTx = _tax();
            var _kCls = (_kTx && typeof _kTx.classifyItemName === 'function')
              ? _kTx.classifyItemName(pick.name) : null;
            var _kCat = (_kCls && _kCls.category) ? _catKey(_kCls.category) : '';
            var _kSub = (_kCls && _kCls.subcategory) ? _subBare(_kCls.subcategory) : '';
            if (_kCat && _kCat === _catKey(rowCat) && _kSub && _ghostSubOwnedBy(_kCat, _kSub)) {
              rowSub = _subFull(_kCat, _kSub);
            }
          } catch (_) { rowSub = ''; }
        }
        missing.push({
          _name: pick.name,
          name: pick.name,
          // The kit block pushes directly (it does not go through
          // `pushIfMissing`), so its rows claim their trigger here.
          _trigger: layerTrigger(winPlan && winPlan.required, kl),
          // The catalog's OWN grams, so a row reads its real weight rather
          // than a per-layer estimate. The engine now reads the catalog
          // first too (`estimatedWeight`), so this and the estimate agree by
          // construction instead of by the table happening to agree.
          wt: _parseGrams(pick.wt),
          category: rowCat,
          // The subcategory the resolved filing declares — the caption reads it
          // instead of falling back to the layer's class label ('Kit'), so the
          // row states the same sub the closet row will.
          subcategory: rowSub || undefined,
          _reason: _kitRecReason(winCat, kl, pick, wxCtx, draft, kitTier),
          _isMissing: true,
          _must: kitTier === _recTierValue('RECOMMENDED'),
          _badge: kitTier,
          _thumb: pick.icon || '📦',
          _layer: layerObj
          // A shelter recommendation is displayed in its CANONICAL category.
          // The bivy used to be re-homed into the Sleep card with the other
          // overnight sleep recommendations, which meant the Shelter card
          // showed nothing but accessories on a hot night and the pack, the
          // closet and the optimizer disagreed about where a bivy lives
          // (user: "match the gear optimizer's categories and subcategories
          // and the gear closet — one source of truth"). `category` above is
          // already the canonical one, so there is nothing to remap.
        });
      }
    }

    // A recommendation is only truly "NOT IN CLOSET" when the user owns NO
    // suitable item. Scan the owned closet (GearRepository + td_gear_closet)
    // and attach the first match so the row offers "Pack" instead of a false
    // "add to closet" claim (user report: a valid t-shirt in the closet was
    // still flagged NOT IN CLOSET).
    var owned = _getOwnedClosetItems();
    var inTrip = {};
    for (var ti = 0; ti < allItems.length; ti++) {
      if (allItems[ti]) inTrip[(allItems[ti].name || allItems[ti].item || '')] = true;
    }
    for (var mj = 0; mj < missing.length; mj++) {
      var mm = missing[mj];
      // ONE answer per row, CHOSEN rather than "first satisfying item in the
      // closet array". The first match was often a SAMPLE entry — the starter
      // 'Daypack 20–25 L' comes with `tags: ['sample']` — so the row offered the
      // sample pack while the user's real backpack, same carry role and same
      // trip, sat right beside it (user report: "we are not able to match this
      // with the real similar gear backpack"). Real gear outranks sample gear;
      // among real gear the weight closest to what the plan expects wins, so a
      // ~500 g 22 L daypack beats a 1.8 kg haul bag on a day trip without any
      // name match. Only items that already satisfy the layer/band/activity
      // gates are candidates — this ranks the existing match, it never widens it.
      var bestMatch = null;
      var bestScore = -Infinity;
      var wantWt = _typicalWeight(mm);
      var mmNeck = (mm._layer.cls === 'accessory' && _accessorySubForName(mm) === 'Neck');
      for (var oi = 0; oi < owned.length; oi++) {
        var oit = owned[oi];
        var oname = (oit.name || oit.item || '');
        if (!oname || inTrip[oname]) continue;
        var oitFacts = _ownedItemFacts(oit);
        // THE STAND-IN OBEYS THE MODE'S OWN POLICY (user direction 2026-12-16):
        // Recommended is the SAFE mode, so an owned item answers only when it
        // matches BOTH trip axes (exact band/any × activity/any) — no off-band
        // substitution (the Down Parka at 1–13 °C gap was the parity sweep's
        // finding). Ultralight is the flexible mode: same activity or same
        // temp, within ONE band of reach. No plan (no GearKit / no trip
        // context) keeps the historical match rather than claiming the closet
        // is empty.
        if (plan && gk) {
          if (typeof gk.matchForActivity === 'function'
              && !_itemMatchForActivity(oitFacts, oit, plan.actKey)) continue;
          if (typeof gk.matchAxes === 'function') {
            var ownAx = _itemMatchAxes(oitFacts, oit, plan.bandKey, plan.actKey);
            if (gearMode === 'recommended') {
              if (!ownAx || !ownAx.covers) continue;
            } else if (gearMode === 'ultralight') {
              var ownReach = _itemWithinBandReach(oitFacts, oit, plan.bandKey);
              if (!ownAx || !((ownAx.temp || ownAx.act) && ownReach)) continue;
            }
          }
        }
        // Band-aware accessory match: the same band rank that decided the
        // acc requirement (warm hat vs any headwear) decides what satisfies it.
        if (!(_itemSatisfiesLayer(oitFacts, oit, mm._layer.cls, rank, mm.category)
          || (mm.category === 'Sleep' && mm._layer.cls === 'accessory' && _isAnyTempSleepAccessory(oit)))) continue;
        // A NECK row is answered by NECKWEAR, never by the nearest beanie. The
        // layer test above accepts any accessory, so the Buff row's stand-in
        // match picked the user's spare beanie and drew it a second time under
        // Neck (own test: "and the substitute twin is not drawn either"). The
        // row's own filing is the narrower gate.
        if (mmNeck && _itemAccessorySub(oitFacts, oit) !== 'Neck') continue;
        // A WEIGHTLESS ITEM IS NOT AN ANSWER (user report 2026-11-25: an owned
        // pair of socks with no recorded grams carried the ✨ RECOMMENDED badge
        // and a `--` weight on the socks row). The checklist projection already
        // ignores 0 g picks (user request 2026-11-24); the OWNED match was the
        // remaining way such an item reached a recommendation row. Skipping it
        // leaves the role as the catalog's to answer — a row that states a real
        // weight — instead of naming gear that adds nothing to the pack.
        var gotWt = Number(oit.weight);
        if (!isFinite(gotWt) || gotWt <= 0) continue;
        var score = 0;
        // −2, not −1: a sample can also win the weight-proximity point below
        // (it often weighs exactly what the plan expects), so the sample
        // penalty has to outrank the whole weight range to stay decisive.
        if (_isSampleClosetItem(oit)) score -= 2;
        if (wantWt > 0) score -= Math.min(1, Math.abs(gotWt - wantWt) / wantWt);
        if (score > bestScore) { bestScore = score; bestMatch = oit; }
      }
      if (!bestMatch && gearMode === 'ultralight' && mm.category === 'Sleep' && plan && gk) {
        // ULTRALIGHT CROSS-CATEGORY SLEEP REUSE — the optimizer's Sleep cell
        // borrows temp-compatible Clothing (`active`/`static` → top, `bottom` →
        // bottom, `acc` → accessories) when the closet has no Sleep item of
        // its own (panel `_sleepReuseCandidates`). The detector did not model
        // that path, so the pack named the purchase row while the optimizer
        // answered with the user's parka (12 all-temp parity findings on the
        // full Ultralight sweep, 2026-12-16). Same temp-compatibility gate.
        // 'static' is the GearKit layer name; the pack's own classifier calls
        // the same Clothing insulation role 'insulation' (Down Parka).
        var sleepFrom = { top: ['active', 'static', 'insulation'], bottom: ['bottom'], acc: ['acc'] }[mm._layer.cls] || [];
        if (sleepFrom.length) {
          var bestX = null;
          var bestXScore = -Infinity;
          for (var xi = 0; xi < owned.length; xi++) {
            var xit = owned[xi];
            var xname = (xit.name || xit.item || '');
            if (!xname || inTrip[xname]) continue;
            var xFacts = _ownedItemFacts(xit);
            var xLayerOk = false;
            for (var xl = 0; xl < sleepFrom.length; xl++) {
              if (_itemSatisfiesLayer(xFacts, xit, sleepFrom[xl])) { xLayerOk = true; break; }
            }
            if (!xLayerOk) continue;
            if (typeof gk.matchForBandActivity === 'function'
                && !_itemMatchForBandActivity(xFacts, xit, plan.bandKey, 'any')) continue;
            var xWt = Number(xit.weight);
            if (!isFinite(xWt) || xWt <= 0) continue;
            var xScore = 0;
            if (_isSampleClosetItem(xit)) xScore -= 2;
            xScore -= xWt / 1000;
            if (xScore > bestXScore) { bestXScore = xScore; bestX = xit; }
          }
          if (bestX) bestMatch = bestX;
        }
      }
      if (bestMatch) mm._closetMatch = bestMatch;
    }

    missing = missing.filter(function (m) {
      return _isCategoryAllowed(m.category, draft);
    });

    return missing;
  }

  // ── Demo / API-key badge (canonical demo strategy) ──────────────────
  // When the weather plugin is disabled or has no validated API key,
  // surface the canonical ⚠️ DEMO badge.
  function _weatherDemoBadge() {
    var isDemo = false;
    var badgeClass = 'plugin-demo-badge';
    var badgeLabel = 'DEMO';
    var badgeIcon = '&#9888;&#65039;'; // ⚠️
    var badgeKey = '';
    var weatherEnabled = _isPluginEnabled('weather');
    var isApiKeyMissing = false;

    try {
      // Delegate isDemo detection to WeatherDemoState (single source of truth).
      var WDS = (typeof window !== 'undefined') ? window.WeatherDemoState : null;
      var PKA = (typeof window !== 'undefined') ? window.PluginKeyAvailability : null;
      if (WDS && typeof WDS.isWeatherDemo === 'function') {
        if (WDS.isWeatherDemo()) {
          isApiKeyMissing = true;
          isDemo = true;
        }
      } else if (PKA && typeof PKA.computeStatus === 'function') {
        var st = PKA.computeStatus('weather');
        if (st && (st.available === false || st.demo === true)) {
          isApiKeyMissing = true;
          isDemo = true;
          badgeKey = (st && st.keyName) ? String(st.keyName) : '';
        }
      }
      if (PKA && PKA.DEMO_BADGE_CLASS) badgeClass = String(PKA.DEMO_BADGE_CLASS);
    } catch (_) { /* helper or DTO unavailable */ }

    if (!weatherEnabled) {
      isDemo = true;
    }
    if (!isDemo) return '';

    // The badge carries NO inline onclick: the widget's delegated click
    // handler opens the shared demo dialog (window.DemoDataDialog.open) and
    // its "Add API key" deep-links to the OpenWeather config — the same
    // canonical surface every other demo-aware widget shows (user request:
    // "gear pack demo badge doesn't show the demo dialog"). Keyboard
    // operable: role=button + tabindex, Enter/Space handled by the widget.
    var title = !weatherEnabled
      ? ((window.globalT && window.globalT('widget.gearpack.demoDataDisabledTitle') !== 'widget.gearpack.demoDataDisabledTitle') ? window.globalT('widget.gearpack.demoDataDisabledTitle') : 'Weather plugin is disabled — running in manual packing mode. Click to manage plugins.')
      : (((window.globalT && window.globalT('widget.gearpack.demoDataAddKeyTitle') !== 'widget.gearpack.demoDataAddKeyTitle') ? window.globalT('widget.gearpack.demoDataAddKeyTitle') : 'Weather API key required for live data — showing DEMO. Click to manage API keys') + (badgeKey ? ' (' + badgeKey + ')' : '') + '.');

    return '<span class="' + badgeClass + '" data-gp-action="demo-api-keys" role="button" tabindex="0"' +
      ' aria-label="' + ((window.globalT&&window.globalT('widget.gearpack.demoDataAddKey')!=='widget.gearpack.demoDataAddKey')?window.globalT('widget.gearpack.demoDataAddKey'):'DEMO — add API key') + '" title="' + title + '">' +
      '<span class="plugin-demo-badge-icon" aria-hidden="true">' + badgeIcon + '</span> ' + badgeLabel +
      '</span>';
  }

  // `draft` (optional, last) is the trip draft: the advisory's PRIMARY subject
  // is the trip's coverage target, and which target that is depends on the
  // SHAPE — an overnight trip is built from the low, a day trip from the day's
  // band. It used to be guessed from a single reading, which is how an
  // 11 °C / 27 °C one-nighter was described as a heat trip (see below).
  // ── TRIP RULES + READINESS ─────────────────────────────────────────────
  //
  // This dialog explained the WEATHER only. It is a dialog now, so it carries
  // the other half of "why this list": the trip facts that shaped the pack —
  // shape, companion, activity, length, coverage target — and the gap between
  // what the plan recommends and what the closet actually holds (user request:
  // "here we should show the trip rules. not just the weather rules… we also
  // need to make clear why we are showing the items… does it make sense?").
  //
  // Every value reads the same owner the checklist reads — the trip draft, the
  // recommendation rows' `_closetMatch`, and GearKit's activity vocabulary — so
  // the explanation cannot describe a pack the rows do not show.
  function _gpWxIcoSvg(kind) {
    var k = String(kind || '');
    var o = '<svg class="ul-ico-svg gp-wx-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
    var c = '</svg>';
    if (k === 'moon' || k === 'shape') return o + '<path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"></path>' + c;
    if (k === 'temp' || k === 'basis') return o + '<path d="M14 14.76V5a2 2 0 1 0-4 0v9.76a4 4 0 1 0 4 0Z"></path><path d="M10 9h4"></path>' + c;
    if (k === 'companion') return o + '<circle cx="7.5" cy="8.5" r="1.5"></circle><circle cx="12" cy="7" r="1.5"></circle><circle cx="16.5" cy="8.5" r="1.5"></circle><path d="M12 20c-3 0-5.5-2.2-5.5-4.8 0-1.8 1.4-3.2 3.2-3.2.9 0 1.7.4 2.3 1 .6-.6 1.4-1 2.3-1 1.8 0 3.2 1.4 3.2 3.2 0 2.6-2.5 4.8-5.5 4.8Z"></path>' + c;
    if (k === 'walk') return o + '<circle cx="13" cy="4.5" r="1.8"></circle><path d="M9 20l2.2-5.2 2.3-2.3 2 2.2L17 20"></path><path d="M11.2 14.8 9.5 13l.8-3.2 3.1-1.5 2.3 1.7"></path>' + c;
    if (k === 'hike') return o + '<path d="M2 19h20"></path><path d="M9.5 18.5 14 9l4.5 9.5"></path><path d="M4.5 18.5 8 12l1.6 2.7"></path>' + c;
    if (k === 'quick') return o + '<path d="M13 2 4 14h6l-1 8 9-12h-6z"></path>' + c;
    if (k === 'cold') return o + '<path d="M12 2v20"></path><path d="M4.5 6.5 19.5 17.5"></path><path d="M19.5 6.5 4.5 17.5"></path><path d="m8 4 4 3 4-3"></path><path d="m8 20 4-3 4 3"></path>' + c;
    if (k === 'sun') return o + '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2.5"></path><path d="M12 19.5V22"></path><path d="M4.9 4.9l1.8 1.8"></path><path d="M17.3 17.3l1.8 1.8"></path><path d="M2 12h2.5"></path><path d="M19.5 12H22"></path><path d="M4.9 19.1l1.8-1.8"></path><path d="M17.3 6.7l1.8-1.8"></path>' + c;
    if (k === 'wind') return o + '<path d="M3 8h10a3 3 0 1 0-3-3"></path><path d="M4 12h13a3 3 0 1 1-3 3"></path><path d="M2 16h7"></path>' + c;
    if (k === 'rain') return o + '<path d="M7 18l-1 3"></path><path d="M12 18l-1 3"></path><path d="M17 18l-1 3"></path><path d="M6 15a4 4 0 0 1 .5-8 5.5 5.5 0 0 1 10.7 1.6A3.8 3.8 0 0 1 17 15Z"></path>' + c;
    if (k === 'warn') return o + '<path d="M12 3 2.5 19.5h19L12 3Z"></path><path d="M12 9v4"></path><path d="M12 16.5h.01"></path>' + c;
    if (k === 'partly') return o + '<path d="M12 3v2"></path><path d="M5.2 5.2l1.4 1.4"></path><path d="M3 12h2"></path><path d="M18.8 5.2l-1.4 1.4"></path><path d="M7 16a4 4 0 0 1 .4-8 5 5 0 0 1 9.5 1.4A3.4 3.4 0 0 1 16.5 16Z"></path>' + c;
    return o + '<circle cx="12" cy="12" r="9"></circle>' + c;
  }
  function _gpWxIconWrap(kind, extraClass) {
    return '<span class="gp-wx-ico-svg ' + (extraClass || '') + '" data-wx-ico="' + String(kind || '') + '">' + _gpWxIcoSvg(kind) + '</span>';
  }

  function _tripRuleChip(icon, label, value, why) {
    return '<div class="wx-rule-chip">'
      + '<div class="wx-rule-top"><span>' + icon + ' ' + _esc(label) + '</span>'
      + (value ? '<span class="gp-wx-rule-val">' + _esc(value) + '</span>' : '') + '</div>'
      + (why ? '<div class="wx-rule-action"><span>' + _esc(why) + '</span></div>' : '')
      + '</div>';
  }

  function _tripRulesSection(draft, ctx) {
    var chips = '';
    var overnight = _isOvernightTrip(draft);
    var nights = _nightsTxt(draft);
    chips += _tripRuleChip(_gpWxIconWrap('moon', 'gp-wx-tint-shape'), _t('widget.gearpack.rules.shape', 'Shape'),
      overnight ? _t('widget.gearpack.rules.overnight', 'Overnight') : _t('widget.gearpack.rules.dayTrip', 'Day trip'),
      overnight
        ? _tWith('widget.gearpack.rules.overnightWhy', 'Sleep system and shelter added for {nights}.', { nights: nights })
        : _t('widget.gearpack.rules.dayTripWhy', 'No sleep or shelter gear.'));
    // WHAT the weather rules are graded on. The chips below state an air
    // reading (Dawn Low / Day Peak) and, when the engine ran, the active one
    // beside it — this chip says which of the two sizes the pack.
    if (ctx && (ctx.activeLow != null || ctx.activeHigh != null)) {
      chips += _tripRuleChip(_gpWxIconWrap('temp', 'gp-wx-tint-basis'), _t('widget.gearpack.rules.basis', 'Basis'),
        _t('widget.gearpack.rules.basisValue', 'Trip Dialer Real Feel'),
        _t('widget.gearpack.rules.basisWhy', 'Trip Dialer Real Feel adjusts the air reading for sun, wind, ground, and trend.'));
    }
    // A companion is stated only when one is actually coming — "no dog" is the
    // absence the strip already stopped announcing (user request), so the rules
    // list does not reintroduce it.
    var pets = [];
    try { pets = _tripPartyPets(draft); } catch (_) { pets = []; }
    if (pets.length) {
      var names = [];
      for (var pi = 0; pi < pets.length && names.length < 3; pi++) {
        if (pets[pi] && pets[pi].name) names.push(String(pets[pi].name));
      }
      var petNames = names.join(' · ') || _t('widget.gearpack.rules.companionPets', 'Your pet');
      chips += _tripRuleChip(_gpWxIconWrap('companion', 'gp-wx-tint-companion'), _t('widget.gearpack.rules.companion', 'Companion'), petNames,
        _tWith('widget.gearpack.rules.companionWhy', '{names} coming — dog gear added.', { names: petNames }));
    }
    var actKey = draft && draft.activity ? String(draft.activity) : '';
    if (actKey && actKey !== 'any') {
      var gk = _gk();
      var actMeta = (gk && typeof gk.actMeta === 'function') ? gk.actMeta(actKey) : null;
      var actLabel = (actKey === 'custom' && draft.customActivityName)
        ? String(draft.customActivityName)
        : ((actMeta && actMeta.label) || actKey);
      var _actIco = (actKey === 'walk' || actKey === 'walking') ? _gpWxIconWrap('walk', 'gp-wx-tint-activity')
        : ((actKey === 'hike' || actKey === 'hiking' || actKey === 'trek' || actKey === 'backpacking' || actKey === 'mountaineering') ? _gpWxIconWrap('hike', 'gp-wx-tint-activity')
        : (actKey === 'run' || actKey === 'trailrun' || actKey === 'running') ? _gpWxIconWrap('quick', 'gp-wx-tint-activity')
        : (actKey === 'cycle' || actKey === 'bike' || actKey === 'cycling') ? _gpWxIconWrap('walk', 'gp-wx-tint-activity')
        : (actKey === 'custom') ? _gpWxIconWrap('basis', 'gp-wx-tint-activity')
        : _esc((actMeta && actMeta.icon) || '🥾'));
      chips += _tripRuleChip(_actIco,
        _t('widget.gearpack.rules.activity', 'Activity'), actLabel,
        _tWith('widget.gearpack.rules.activityWhy', '{activity} picks from the catalog.', { activity: actLabel }));
    }
    if (_isQuickTrip(draft)) {
      chips += _tripRuleChip(_gpWxIconWrap('quick', 'gp-wx-tint-quick'), _t('widget.gearpack.rules.quickTrip', 'Quick trip'), '',
        _t('widget.gearpack.rules.quickTripWhy', 'Under 6 h — no overnight gear.'));
    }
    // NO COVERAGE-TARGET CHIP. The advisory sentence directly above already
    // states what the pack is covering ("covering the day band (12°C–20°C)"),
    // and this chip repeated that sentence word for word — the same fact twice
    // in one dialog (user report: "remove duplicated data").
    return '<section class="gp-wx-section"><h4>'
      + _t('widget.gearpack.rules.title', 'Trip rules') + '</h4>'
      + '<div class="gp-wx-manual-triggers gp-wx-trip-triggers">' + chips + '</div></section>';
  }

  // The gap is the honest bridge between "we recommend 14 items" and "your
  // readiness is 8%": the same rows the checklist adds, grouped by category, so
  // the score has a visible cause instead of being a number with no evidence.
  function _gapListHtml(missingItems) {
    var byCat = {}, order = [], seen = 0;
    for (var gi = 0; gi < (missingItems || []).length; gi++) {
      var mi = missingItems[gi];
      if (!mi) continue;
      // `seen` counts EVERY candidate, owned or not: an empty gap list has two
      // very different causes and only one of them is good news (below).
      seen += 1;
      if (mi._closetMatch) continue;
      var cat = String(mi.category || 'Other');
      if (!byCat[cat]) { byCat[cat] = []; order.push(cat); }
      byCat[cat].push(String(mi.name || mi._name || 'Item'));
    }
    var rows = '';
    for (var oi = 0; oi < order.length; oi++) {
      var catName = order[oi];
      var items = byCat[catName];
      var shown = items.slice(0, 6).join(', ');
      if (items.length > 6) shown += ' +' + (items.length - 6);
      rows += '<div class="gp-wx-gap-row"><span class="gp-wx-gap-cat">' + _esc(catName)
        + ' · ' + items.length + '</span><span class="gp-wx-gap-items">' + _esc(shown) + '</span></div>';
    }
    // NOTHING CHECKED IS NOT NOTHING MISSING. When the scan produced no
    // candidates at all the closet was never compared, and this section answered
    // that state with "Every recommended item is already in your closet" — a
    // coverage claim with no coverage behind it (user report: "is not true").
    // Omit the section instead; the empty list is only good news when it is a
    // list of rows that were actually checked.
    if (!seen) return '';
    if (!rows) rows = '<p class="gp-wx-gap-none">'
      + _t('widget.gearpack.rules.noGaps', 'Every recommended item is already in your closet.') + '</p>';
    return '<section class="gp-wx-section"><h4>'
      + _t('widget.gearpack.rules.gapsTitle', 'Missing from your Gear Closet') + '</h4>' + rows + '</section>';
  }

  // The readiness HUD mirrors the Gear Optimizer's score button — same ring, same
  // verdict words — so the two surfaces state one verdict about one trip.
  function _readinessHudHtml(total, inCloset, missing) {
    var pct = total > 0 ? Math.round((inCloset / total) * 100) : 100;
    var verdict = pct >= 90 ? _t('panel.gearOptimizer.scoreDialed', 'Dialed')
      : pct >= 75 ? _t('panel.gearOptimizer.scoreGood', 'Good')
      : pct >= 50 ? _t('panel.gearOptimizer.scorePartial', 'Partial')
      : _t('panel.gearOptimizer.scoreGaps', 'Gaps');
    var color = pct >= 90 ? '#34d399' : pct >= 75 ? '#38bdf8' : pct >= 50 ? '#fbbf24' : '#f87171';
    // 2πr with r = 15 → 94.25, the same ring the optimizer draws.
    var offset = (94.25 - (94.25 * pct) / 100).toFixed(1);
    var headline = total > 0
      ? (missing > 0
        ? _tWith('widget.gearpack.rules.hudGaps', '{missing} of {total} recommended items are not in your closet.', { missing: missing, total: total })
        : _tWith('widget.gearpack.rules.hudCovered', 'All {total} recommended items are in your closet.', { total: total }))
      : _t('widget.gearpack.rules.hudEmpty', 'No gear recommended for this trip yet.');
    var counts = _tWith('widget.gearpack.rules.hudCounts', '{inCloset} in closet · {missing} missing', { inCloset: inCloset, missing: missing });
    return '<div class="gp-wx-hud">'
      + '<span class="gp-wx-hud-gauge">'
        + '<svg viewBox="0 0 36 36" aria-hidden="true">'
          + '<circle class="gp-wx-hud-bg" cx="18" cy="18" r="15"></circle>'
          + '<circle class="gp-wx-hud-val" cx="18" cy="18" r="15" style="stroke:' + color + ';stroke-dashoffset:' + offset + ';"></circle>'
        + '</svg>'
        + '<span class="gp-wx-hud-pct" style="color:' + color + ';">' + pct + '%</span>'
      + '</span>'
      + '<div class="gp-wx-hud-txt">'
        + '<strong style="color:' + color + ';">' + _esc(verdict) + '</strong>'
        + '<span>' + _esc(headline) + '</span>'
        + '<span class="gp-wx-hud-counts">' + _esc(counts) + '</span>'
      + '</div>'
    + '</div>';
  }

  function _weatherContext(ctx, mustCount, autoCount, missingItems, hasWeather, isManual, isPluginDisabled, isApiKeyMissing, draft) {
    if (!ctx) return '';
    // When no live or draft weather is available / plugin disabled / key missing:
    // CONDENSED single-line advisory (user request: "we already have the demo
    // badge" in the header). The demo badge is the actionable entry point
    // (opens the shared demo dialog → API-key deep link), so the banner no
    // longer repeats a CTA button + long copy — it just states the mode.
    if (!hasWeather || isPluginDisabled || isApiKeyMissing) {
      var nwTitle;
      var nwText;
      if (isPluginDisabled || !_isPluginEnabled('weather')) {
        nwTitle = 'Weather off';
        nwText = 'Enable for live gear logic.';
      } else if (isApiKeyMissing) {
        nwTitle = 'No weather key';
        nwText = 'Add key for live data.';
      } else {
        nwTitle = 'No forecast';
        nwText = 'Data unavailable.';
      }
      return '<div class="gp-wx-ctx gp-wx-ctx--nw">' +
        '<span class="gp-wx-ico">' + _gpWxIconWrap('warn', 'gp-wx-tint-warn') + '</span>' +
        '<div class="gp-wx-txt"><strong>' + nwTitle + '</strong> &middot; ' + nwText + ' ' +
        '<span class="gp-txt-missing">Manual mode.</span></div>' +
        '</div>';
    }
    var tempLow = ctx.tempLow;
    var tempHigh = ctx.tempHigh;
    var wxIcon = _gpWxIconWrap('partly', 'gp-wx-tint-partly');
    // ── What the pack is COVERING, and what each extra trigger ADDS ──────
    //
    // This sentence used to pick ONE rule with an `else if` chain and then
    // append its name to the WHOLE count: an 11 °C / 27 °C one-nighter read
    // "Max temp 27°C triggers heat rules: 1 in closet — pack · 27 recommended
    // for sun protection". Both halves of that were false. The 27 is the
    // trip's whole tiered set — a tent, a bag, a stove and every layer the
    // overnight low asks for, not a sun-protection subset — and the chain
    // named the day's high as the driver of a trip whose checklist is built
    // from the overnight low (the reason COLDEST leads the strip above it).
    // Worse, the chain was MUTUALLY EXCLUSIVE: a cold, rainy, windy trip could
    // only ever say one of the three things that were true, so a windbreaker
    // or a rain shell the plan had genuinely added was never accounted for at
    // all (user: "if for instance we are adding extra clothing due to rain or
    // wind etc. we do need a pill for that, we are missing those").
    //
    // So: the subject is the trip's coverage target (the overnight low for a
    // trip with a night in it, the day's band for a day trip), the counts are
    // stated UNATTRIBUTED, and every trigger that fires on top of that gets
    // its own clause saying what it adds. Which triggers fire is asked of the
    // ONE owner — `gearTriggerBadges`, the same call the pill strip and the
    // manual advisory already use — so the advisory cannot claim a rule the
    // pills above it do not show, or miss one they do.
    var trigList = gearTriggerBadges({
      tempLow: tempLow, tempHigh: tempHigh,
      wind: ctx.wind,
      rain: ctx.rain != null ? ctx.rain : ctx.precip
    }, {
      overnight: _isOvernightTrip(draft),
      quickTrip: _isQuickTrip(draft),
      nightsText: _nightsTxt(draft),
      hasWeather: true
    });
    var trigOn = {};
    for (var tgi = 0; tgi < trigList.length; tgi++) trigOn[trigList[tgi].key] = true;
    var overnightTrip = _isOvernightTrip(draft);
    var freezing = tempLow != null && Number(tempLow) <= 0;
    var hotFires = !!trigOn['gear.trigger.hot'] || !!trigOn['gear.trigger.uv'];
    var rainFires = !!trigOn['gear.trigger.rainy'];
    var windFires = !!trigOn['gear.trigger.windy'];
    var coldFires = !!trigOn['gear.trigger.cold'];

    function _tripWindowText(d) {
    if (!d) return '';
    var startRaw = d.startDate || d.start || d.date || '';
    var endRaw = d.endDate || d.end || '';
    var startMs = Date.parse(String(startRaw || ''));
    var endMs = Date.parse(String(endRaw || ''));
    if (!isFinite(startMs) && d.startDate && d.startTime) startMs = Date.parse(String(d.startDate) + 'T' + String(d.startTime));
    if (!isFinite(endMs) && d.endDate && d.endTime) endMs = Date.parse(String(d.endDate) + 'T' + String(d.endTime));
    if (!isFinite(endMs) && isFinite(startMs)) {
      var durH = Number(d.durationHours);
      var durD = Number(d.durationDays);
      if (isFinite(durH) && durH > 0) endMs = startMs + durH * 3600000;
      else if (isFinite(durD) && durD > 0) endMs = startMs + durD * 86400000;
      else if (Number(d.nights) > 0) endMs = startMs + Number(d.nights) * 86400000;
    }
    function fmt(ms) {
      if (!isFinite(ms)) return '';
      try {
        var dt = new Date(ms);
        var date = dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        var time = dt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
        return date + ' ' + time;
      } catch (_) { return ''; }
    }
    var startTxt = fmt(startMs);
    var endTxt = fmt(endMs);
    if (!startTxt && !endTxt) return '';
    if (startTxt && endTxt) return startTxt + ' – ' + endTxt;
    return startTxt || endTxt;
  }
  var _tripWindow = _tripWindowText(draft);

  // The PRIMARY is the trip's own coverage target. The readings already
  // carry their unit (nightTemp/dayTemp are '11°C'/'27°C'), so they print
  // as-is — appending a unit again is where '26°C°C' came from.
  var primary;
  if (overnightTrip) {
    primary = 'covering the overnight low (' + (ctx.nightTemp || '--')
      + ' · ' + _nightsTxt(draft) + (_tripWindow ? ' · ' + _tripWindow : '') + ')';
  } else {
    // A day trip has no overnight, so its coverage target is the whole
    // walking band — stated as the range, because a day trip's answer is
    // different at 6 °C and at 24 °C and naming only the peak hid that.
    var loTxt = ctx.nightTemp || '--';
    var hiTxt = ctx.dayTemp || '--';
    primary = 'covering the day band (' + loTxt
      + (loTxt !== hiTxt ? '–' + hiTxt : '') + (_tripWindow ? ' · ' + _tripWindow : '') + ')';
  }
    // …and the icon follows the strongest thing that is actually happening,
    // in the same order a reader would rank them.
    if (freezing || coldFires) wxIcon = _gpWxIconWrap('temp', 'gp-wx-tint-cold');
    else if (hotFires) wxIcon = _gpWxIconWrap('sun', 'gp-wx-tint-sun');
    else if (rainFires) wxIcon = _gpWxIconWrap('rain', 'gp-wx-tint-rain');
    else if (windFires) wxIcon = _gpWxIconWrap('wind', 'gp-wx-tint-wind');

    // The EXTRA clauses: each trigger that fires BEYOND the primary says what
    // it adds, with its own reading. A trigger the primary already IS does not
    // repeat itself — an overnight trip whose low is 11 °C has no cold clause,
    // because "covering the overnight low (11°C)" already said it.
    var extras = [];
    var nominal = false;
    if (coldFires || freezing) {
      if (!(overnightTrip && !hotFires)) {
        extras.push('<span class="gp-txt-cold">cold ' + (ctx.nightTemp || '--') + ' → insulation & glove liner</span>');
      }
    }
    if (hotFires) {
      extras.push('<span class="gp-txt-warm">heat ' + (ctx.dayTemp || '--') + ' → sun cover & extra water</span>');
    }
    if (rainFires) {
      extras.push('<span class="gp-txt-rain">rain ' + (ctx.precip != null ? ctx.precip : '--') + ' → waterproof shell</span>');
    }
    if (windFires) {
      extras.push('<span class="gp-txt-wind">wind ' + (ctx.wind || '--') + ' → wind-blocking layer</span>');
    }
    if (!extras.length && !coldFires && !freezing && !hotFires && !rainFires && !windFires) {
      nominal = true;
    }

    // ── The four RULES, as chips ────────────────────────────────────────
    //
    // One chip per rule the collapsed pill row can state: the night low, the
    // day high, the wind and the rain. They are built BEFORE the mode branch so
    // every mode draws the same four — the chips used to be manual-only, so the
    // expanded body of an auto pack repeated the pill row instead of explaining
    // it (user request: "we should have as many pills as we have wx-rule-chip
    // and viceversa"). Collapsed shows the pills, expanded shows these, and no
    // surface states the same reading twice.
    var nightVal = ctx.nightTemp != null ? ctx.nightTemp : (tempLow != null ? tempLow : '--');
    var dayVal = ctx.dayTemp != null ? ctx.dayTemp : (tempHigh != null ? tempHigh : '--');
    function _degTxt(v) {
      if (v == null || v === '' || v === '--') return '--';
      var n = Number(v);
      return isFinite(n) ? (Math.round(n) + 'º') : String(v).replace(/°C\b/gi, 'º').replace(/°/g, 'º');
    }
    var nightTxt = _degTxt(nightVal);
    var dayTxt = _degTxt(dayVal);
    // The chip's reading is the AIR figure the band was widened from; when the
    // engine states a different effective one, it is named beside it — the
    // checklist's band is sized on that reading, so hiding it made the chip and
    // the packing advice describe two different trips.
    function _activeReadSuffix(effC, shown) {
      if (effC == null || !isFinite(Number(effC))) return '';
      var effN = Math.round(Number(effC));
      var shownN = Number(shown);
      if (isFinite(shownN) && Math.round(shownN) === effN) return '';
      var eff = effN + 'º';
      return ' &middot; ' + _tWith('widget.gearpack.activeRead', 'active {temp}', { temp: eff });
    }
    var nightActive = _activeReadSuffix(ctx.activeLow, nightVal);
    var dayActive = _activeReadSuffix(ctx.activeHigh, dayVal);
    var windVal = ctx.wind != null ? ctx.wind : '0';
    var rainVal = ctx.precip != null ? ctx.precip : (ctx.rain != null ? ctx.rain : '0');
    // The chips' OWN verdicts, read from the same trigger list the strip uses.
    // `hot` is the 30 °C heat rule; `uv` is the 20 °C sun band and only softens
    // the ADVICE under a mild peak — folding the two together put 29 °C in a
    // red HEAT chip that told the user it was too hot to walk.
    var chipHot = !!trigOn['gear.trigger.hot'];
    var chipSun = !!trigOn['gear.trigger.uv'];
    var chipWind = !!trigOn['gear.trigger.windy'];
    var chipRain = !!trigOn['gear.trigger.rainy'];
    var _ruleChips = '<div class="gp-wx-manual-triggers">'
      + '<div class="wx-rule-chip">'
        + '<div class="wx-rule-top"><span' + _gradeStyle('temp', nightVal) + '>' + _gpWxIconWrap('cold', 'gp-wx-tint-cold') + ' Dawn Low (' + nightTxt + nightActive + ')</span><span class="card-badge ' + (freezing ? 'amber' : 'green') + '">' + (freezing ? 'FREEZE' : 'NOMINAL') + '</span></div>'
        + '<div class="wx-rule-action"><span>' + (freezing ? _gpWxIconWrap('warn', 'gp-wx-tint-warn') + ' Sub-zero night dip \u00b7 Insulation advised' : 'Mild overnight temperature') + '</span></div>'
      + '</div>'
      + '<div class="wx-rule-chip">'
        + '<div class="wx-rule-top"><span' + _gradeStyle('temp', dayVal) + '>' + _gpWxIconWrap('sun', 'gp-wx-tint-sun') + ' Day Peak (' + dayTxt + dayActive + ')</span><span class="card-badge ' + (chipHot ? 'amber' : 'cyan') + '">' + (chipHot ? 'HEAT' : 'MILD') + '</span></div>'
        + '<div class="wx-rule-action"><span>' + (chipHot
          ? _gpWxIconWrap('warn', 'gp-wx-tint-warn') + ' Too hot for comfort \u00b7 water, shade and rest stops essential'
          : (chipSun ? 'Sun hoody or UPF coverage advised' : 'Comfortable hiking temperature')) + '</span></div>'
      + '</div>'
      + '<div class="wx-rule-chip">'
        // "Wind", not "Gusts" (user report: this chip said "Gusts (6 km/h)"
        // while the card beside it stated Wind 8 / Gusts 19). `windVal` is
        // `ctx.wind`, which `_getWeather` fills from the payload's CURRENT WIND —
        // it has never carried a gust, so the old label named a reading this
        // chip does not have. The gust figure stays on the Conditions card,
        // where the provider actually states it.
        + '<div class="wx-rule-top"><span' + _gradeStyle('wind', windVal) + '>' + _gpWxIconWrap('wind', 'gp-wx-tint-wind') + ' Wind (' + windVal + ')</span><span class="card-badge ' + (chipWind ? 'amber' : 'green') + '">' + (chipWind ? 'GUSTY' : 'CALM') + '</span></div>'
        + '<div class="wx-rule-action"><span>' + (chipWind ? 'Wind-blocking shell advised on passes' : 'Light breeze on trail') + '</span></div>'
      + '</div>'
      + '<div class="wx-rule-chip">'
        + '<div class="wx-rule-top"><span' + _gradeStyle('rain', rainVal) + '>' + _gpWxIconWrap('rain', 'gp-wx-tint-rain') + ' Precip (' + rainVal + ')</span><span class="card-badge ' + (chipRain ? 'critical' : 'green') + '">' + (chipRain ? 'RAIN' : 'DRY') + '</span></div>'
        + '<div class="wx-rule-action"><span>' + (chipRain ? 'Waterproof rain jacket mandatory' : '72h clear radar \u00b7 Rain shell optional') + '</span></div>'
      + '</div>'
      + '</div>';

    if (isManual) {
      // The manual advisory: the sentence, then the four chips built above. It
      // recommends NOTHING (optimizer parity) — the readings are the guidance.
      return '<div class="gp-wx-ctx gp-wx-ctx--manual">' +
        '<div class="gp-wx-txt"><strong>Packing Advisory</strong> &middot; Trail weather triggers</div>' +
        '</div>' +
        _tripRulesSection(draft, ctx) +
        '<section class="gp-wx-section"><h4>'
          + _t('widget.gearpack.rules.weatherTitle', 'Weather rules') + '</h4>' + _ruleChips + '</section>';
    }

    var notOwned = 0, inCloset = 0;
    for (var mi2 = 0; mi2 < (missingItems || []).length; mi2++) {
      if (missingItems[mi2] && missingItems[mi2]._closetMatch) inCloset++;
      else notOwned++;
    }
    var missingCount = notOwned + inCloset;
    // The rows that were actually compared against the closet. Zero is NOT
    // "nothing missing" — it is "nothing checked", and the HUD used `recCount`
    // as its denominator regardless, so an unchecked dialog printed a red 0%
    // ring and "All 1 recommended items are in your closet" beside "0 in
    // closet · 0 missing" (user report: "is not true").
    var checked = missingCount;
    var parts = [];
    // ONE tier in the summary too (user request): the row said "N items flagged
    // required" next to "M recommended", which is the distinction the whole
    // surface just dropped. The two counters are summed rather than deleted, so
    // the total number of tiered rows is unchanged — only the split between
    // them is gone.
    var recCount = (mustCount || 0) + (autoCount || 0);
    // The MISSING count is stated by the readiness HUD directly above
    // ("{missing} of {total} … not in your closet"). Repeating it in this
    // sentence printed the same number twice in one dialog (user report:
    // "remove duplicated data"), so only the facts the HUD does NOT carry stay
    // here: what is already owned, and the plan's total.
    if (inCloset > 0) parts.push('<span class="gp-txt-incloset">' + inCloset + ' in closet — pack</span>');
    if (recCount > 0) parts.push('<span class="gp-txt-auto">' + recCount + ' recommended gear items</span>');

    // No "all gear ready" fallback: an empty summary is the absence of FACTS,
    // and the HUD above is the surface that states whether the pack is covered.
    var summaryTxt = parts.join(' · ');
    // The counts are stated for the trip, NEVER attributed to a single rule —
    // and each extra trigger then adds its own clause, so a windbreaker or a
    // rain shell the plan genuinely added is named instead of being swallowed
    // by whichever rule the old `else if` chain happened to pick.
    var extraTxt = extras.length
      ? ' &nbsp;·&nbsp; <span class="gp-txt-trigger">Also: ' + extras.join(' &nbsp;·&nbsp; ') + '</span>'
      : (nominal ? ' &nbsp;·&nbsp; <span class="gp-txt-nominal">no extra weather triggers</span>' : '');

    // …and the same four chips UNDER the sentence — a SIBLING of `.gp-wx-ctx`,
    // not a child: that box is the icon-and-sentence row, so nesting a grid in
    // it would lay the chips out beside the text. One dialect for every mode
    // (see `_ruleChips` above).
    // NO ROWS, NO VERDICT: the ring scores what was compared, not what was
    // recommended, so it is drawn only when there was something to compare.
    return (checked > 0 ? _readinessHudHtml(checked, inCloset, notOwned) : '') +
      '<div class="gp-wx-ctx">' +
      '<span class="gp-wx-ico">' + wxIcon + '</span>' +
      '<div class="gp-wx-txt"><strong>Packing Advisory</strong> · ' + primary
        + (summaryTxt ? ': ' + summaryTxt : '') + extraTxt + '</div>' +
      '</div>' +
      _tripRulesSection(draft, ctx) +
      '<section class="gp-wx-section"><h4>'
        + _t('widget.gearpack.rules.weatherTitle', 'Weather rules') + '</h4>' + _ruleChips + '</section>' +
      _gapListHtml(missingItems);
  }

  // Quick packed-items summary (user request): a card-scoped modal listing
  // every packed item by category with its weight + worn/carry role, plus
  // in-bag / worn / consumed / total metrics — mirrors the Gear Optimizer's
  // simulator "Pack Summary" modal (reused affordance, pack-native data).
  // Ghost-packed items are already in the item list (packed:true), so they
  // count here like any other packed row.
  // Starter gear seeded by onboarding carries `tags: ['sample']`. It answers a
  // layer like any other row, but it is not the user's gear: when the closet
  // also holds a real item for the same role, the real item is the honest
  // match (see the closet-match ranking in the recommendation gap scan).
  function _isSampleClosetItem(item) {
    var kit = _gk();
    if (kit && typeof kit.isSampleItem === 'function') return kit.isSampleItem(item);
    if (!item) return false;
    var tags = item.tags;
    var list = Array.isArray(tags) ? tags : (typeof tags === 'string' ? tags.split(',') : []);
    for (var i = 0; i < list.length; i++) {
      if (String(list[i] == null ? '' : list[i]).trim().toLowerCase() === 'sample') return true;
    }
    return false;
  }

  // Same raw-keyed cache: the closet is a JSON document that a mount reads from
  // the ghost matcher, the groups and the plan passes, and the raw text is its
  // version — a write replaces the key, so the entry cannot outlive its answer.
  var _closetRaw = null;
  var _closetVal = null;
  function _getOwnedClosetItems() {
    // ONE closet list per paint. The store returns a fresh copy on every read,
    // so without this the 40 slot scans classified 40 different sets of item
    // objects and the per-item WeakMap caches never hit; a 500-item closet was
    // asked for its layer ~20,000 times in one mount (audit 2026-12-23).
    if (_gearMemo && Object.prototype.hasOwnProperty.call(_gearMemo, 'ownedClosetItems')) {
      var memoed = _gearMemo.ownedClosetItems;
      return Array.isArray(memoed) ? memoed.slice() : memoed;
    }
    var closet = [];
    // THE canonical closet store first (the same list the Gear Optimizer
    // reads), so both surfaces classify the same rows. Direct globals/storage
    // remain the fallback for harnesses with no store.
    try {
      var store = window.gearClosetStore;
      if (store && typeof store.read === 'function') {
        var stored = store.read();
        if (Array.isArray(stored) && stored.length > 0) {
          if (_gearMemo) _gearMemo.ownedClosetItems = stored;
          return stored.slice();
        }
      }
    } catch (_) {}
    try {
      if (window.GearRepository && typeof window.GearRepository.getAll === 'function') {
        var all = window.GearRepository.getAll();
        if (Array.isArray(all) && all.length > 0) closet = all.slice();
      }
    } catch (_) {}
    if (!closet.length) {
      try {
        var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
        if (raw) {
          if (raw === _closetRaw && _closetVal) closet = _closetVal.slice();
          else {
            closet = JSON.parse(raw);
            if (Array.isArray(closet)) { _closetRaw = raw; _closetVal = closet; }
          }
        }
      } catch (_) {}
    }
    if (_gearMemo) _gearMemo.ownedClosetItems = closet;
    return Array.isArray(closet) ? closet.slice() : closet;
  }

  function _getAllClosetItems() {
    return _getOwnedClosetItems();
  }

  /* ── "You didn't use it" → the closet remembers ──────────────────────────
   *
   * Tag every item this trip marked unused with `low-utilization`, so the tag
   * outlives the trip and the engine can weight the item down next time.
   *
   * This lived as a ~40-line click handler inside SummaryFullWidget, and the
   * Edit Pack modal's dead-weight companion wanted the same action — which is
   * how two surfaces end up tagging different collections (one read the closet
   * store, one a cache) or drifting on what "already tagged" means. ONE owner:
   * it reads the same closet union `_getOwnedClosetItems` reads, matches on the
   * same normalized names the used-state map uses, and accepts BOTH spellings
   * already in circulation.
   *
   * The WRITE goes through `window.gearClosetStore` and only through it: the
   * closet keys belong to the closet layer, and a second writer is how the pair
   * `td_gear_closet` + `trip_dialed_master_gear_cache` falls out of lockstep
   * (PR-SEP-6d). No store, no write — and the caller is told so rather than
   * being handed a success it did not have.
   *
   * It also WRITES A NOTE on every row it tags (user request: "this should write
   * a note in the item affected"). The tag alone is invisible where the user will
   * meet the item again — the closet detail sheet renders `item.notes` — so the
   * reason travels with it: which trip never used it. The note is written inside
   * the same `if` that adds the tag and carried by the same single
   * `store.write(closet)`, so a second press cannot append it twice and no
   * second writer appears.
   *
   * @returns {{tagged: number, notInCloset: number, noted: number}} what it did,
   *   AND what it could not. `notInCloset` is the count of flagged PACKED rows with nothing
   *   in the closet behind them (the placeholders): they cannot carry a closet
   *   tag, so a caller that only reports `tagged` is quietly dropping rows the
   *   user just flagged, and the toast has to be able to say so. Counted from
   *   the PACK rather than from the map, or a flag left over from a previous
   *   trip would be reported as skipped work nobody asked about.
   */
  function gearTagLowUtilization() {
    var closet = _getOwnedClosetItems() || [];
    var closetKeys = {};
    for (var ci = 0; ci < closet.length; ci++) {
      var cItem = closet[ci];
      if (!cItem) continue;
      var cName = cItem.name || cItem.item || '';
      var cKey = _normGearName(cName);
      if (cKey) closetKeys[cKey] = true;
    }
    // ONE normalised view of the map, for both loops. The map is written under
    // whatever key the row carried, so a decorated key ('Puffy Jacket 🧥') is
    // normalised by the Core seam and every lookup below uses this view. The
    // tagging loop used to ask `used[_normGearName(name)]` — a normalised key
    // against the RAW map — so the answer was always undefined and the button
    // tagged nothing.
    var usedByKey = _usedKeyMap(_getUsedState());
    var packed = _packedKeySet(_getPackedState());
    // Classified from the RAW map, because the two reasons are told apart by
    // NAME: a plan-derived row ("Water Carry 0.4L") looks like nothing else the
    // closet holds, and the normalised key has already eaten the shape that
    // identifies it. `notInCloset` stays what it always was — placeholders the
    // user could add — and plan rows get a reason of their own, because "add it
    // to your closet" is advice nobody can follow for drinking water.
    var notInCloset = 0;
    var planDerived = 0;
    var usedRaw = _getUsedState() || {};
    for (var uKey in usedRaw) {
      if (!Object.prototype.hasOwnProperty.call(usedRaw, uKey)) continue;
      if (usedRaw[uKey] !== false) continue;
      var uNorm = _normGearName(uKey);
      if (!uNorm || closetKeys[uNorm]) continue;
      if (packed && !_packedKeyHas(packed, uNorm)) continue;
      if (_isDerivedHydrationName(uKey)) { planDerived++; continue; }
      notInCloset++;
    }
    var result = { tagged: 0, notInCloset: notInCloset, planDerived: planDerived, noted: 0 };
    if (!closet.length) return result;
    var store = null;
    try { store = window.gearClosetStore || null; } catch (_) { store = null; }
    if (!store || typeof store.write !== 'function') return result;
    // The note's trip name comes from the same draft every other gear surface
    // reads; no draft (fresh start, or a trip that was never named) falls back to
    // the generic copy rather than writing `"undefined"` into the user's closet.
    var tripName = '';
    try {
      var draft = _readDraft();
      tripName = (draft && (draft.tripName || draft.title || draft.name)) || '';
    } catch (_) { tripName = ''; }
    var noteLine = tripName
      ? _tWith('widget.tripStats.closetTagNote',
        'Marked as unused on "{trip}" — consider leaving it behind next time.',
        { trip: tripName })
      : _t('widget.tripStats.closetTagNoteNoTrip',
        'Marked as unused on a recent trip — consider leaving it behind next time.');
    var tagged = 0;
    var noted = 0;
    for (var i = 0; i < closet.length; i++) {
      var item = closet[i];
      if (!item) continue;
      var name = item.name || item.item || '';
      if (!name) continue;
      if (usedByKey[_normGearName(name)] !== false) continue;
      if (!Array.isArray(item.tags)) item.tags = [];
      if (item.tags.indexOf('low-utilization') === -1 && item.tags.indexOf('low trail utilization') === -1) {
        item.tags.push('low-utilization');
        tagged++;
        // Notes are free text the user may already have written, so append a
        // LINE instead of overwriting: the closet detail sheet shows `notes`
        // verbatim, and clobbering it would destroy their own words to add ours.
        if (item.notes == null || item.notes === '') {
          item.notes = noteLine;
          noted++;
        } else if (typeof item.notes === 'string' && item.notes.indexOf(noteLine) === -1) {
          item.notes = item.notes.replace(/\s+$/, '') + '\n' + noteLine;
          noted++;
        }
      }
    }
    if (!tagged) return result;
    try { store.write(closet); } catch (_) { return result; }
    try { window.cachedGearItems = closet; } catch (_) {}
    result.tagged = tagged;
    result.noted = noted;
    return result;
  }

  /** The note the CLOSET holds for one item, or `null` when the name has no
   *  closet record.
   *
   *  Read and write live here, beside `gearTagLowUtilization`, because both
   *  touch `item.notes` through the SAME single owner (`window.gearClosetStore`)
   *  — a second writer to the closet keys is how `td_gear_closet` and
   *  `trip_dialed_master_gear_cache` fall out of lockstep (PR-SEP-6d).
   *
   *  `null` (not `''`) is the honest answer for "no closet item": the
   *  dead-weight row offers no note control for a placeholder the user never
   *  owned, because saving would have nowhere to land. */
  function gearItemNote(name) {
    var key = _normGearName(name);
    if (!key) return null;
    var closet = _getOwnedClosetItems() || [];
    for (var i = 0; i < closet.length; i++) {
      var item = closet[i];
      if (!item) continue;
      if (_normGearName(item.name || item.item) !== key) continue;
      // Notes & Specs (`description`/`desc`) is the field the server persists.
      // Reading it here means a note saved on another device — or one whose
      // local `notes` twin was replaced by a server refresh — still opens in
      // the editor instead of looking empty.
      var note = item.notes || item.description || item.desc || '';
      return typeof note === 'string' ? note : String(note);
    }
    return null;
  }

  /** Push one item's note into the server's persisted Notes & Specs field.
   *
   *  The local write alone is not enough: `getGearLibraryFull` replaces the
   *  closet from the server, and the server's gear row has no `notes` field —
   *  `description`/`desc` is its Notes & Specs column. Best-effort by design;
   *  offline or signed out, the local closet still carries the text. */
  function _pushGearItemNoteToServer(item, name, note) {
    var api = null;
    try { api = (typeof window !== 'undefined' && window.API) ? window.API : null; } catch (_) { api = null; }
    if (!api || typeof api.rpc !== 'function') return null;
    var payload = {};
    try {
      for (var k in item) {
        if (Object.prototype.hasOwnProperty.call(item, k)) payload[k] = item[k];
      }
    } catch (_) { return null; }
    payload.name = name;
    payload.item = name;
    payload.description = note;
    payload.desc = note;
    var p = null;
    try { p = api.rpc('editGearItemServer', name, payload); } catch (_) { return null; }
    if (p && typeof p.then === 'function') {
      p.then(function () {
        try {
          if (window.AppCache && typeof window.AppCache.invalidateMethod === 'function') {
            window.AppCache.invalidateMethod('getGearLibraryFull');
          }
        } catch (_) { /* best-effort */ }
        try {
          if (window.parent && window.parent !== window && window.parent.AppCache
              && typeof window.parent.AppCache.invalidateMethod === 'function') {
            window.parent.AppCache.invalidateMethod('getGearLibraryFull');
          }
        } catch (_) { /* best-effort */ }
      }).catch(function () { /* offline/unauthed: the local note still stands */ });
    }
    return p;
  }

  /** REPLACE one item's note — the item's whole note, not an appended line.
   *
   *  The dead-weight row's editor is prefilled with what the item carries, so a
   *  save is an edit of the user's own words: appending here would duplicate
   *  the text on every save and there would be no way to remove a line.
   *  `gearTagLowUtilization` appends instead, and deliberately — it is adding a
   *  line the user did not write.
   *
   *  An EMPTY value is a cleared note, not a skipped one: the field is the whole
   *  note, so deleting the last line has to persist as `''`.
   *
   *  Returns what happened rather than a bare boolean, because the caller has to
   *  tell "saved" from "this row has no closet record" and "this surface has no
   *  store" — each needs different copy, and a silent false is a control that
   *  lies. */
  function gearSetItemNote(name, note) {
    var key = _normGearName(name);
    if (!key) return { ok: false, reason: 'no-name' };
    var closet = _getOwnedClosetItems() || [];
    var item = null;
    for (var i = 0; i < closet.length; i++) {
      var candidate = closet[i];
      if (!candidate) continue;
      if (_normGearName(candidate.name || candidate.item) === key) { item = candidate; break; }
    }
    if (!item) return { ok: false, reason: 'not-in-closet' };
    var store = null;
    try { store = window.gearClosetStore || null; } catch (_) { store = null; }
    if (!store || typeof store.write !== 'function') return { ok: false, reason: 'no-store' };
    var next = String(note == null ? '' : note).replace(/\r\n/g, '\n').trim();
    var itemName = item.name || item.item || name;
    // Keep the canonical Notes & Specs field in step with the legacy `notes`
    // twin. The item detail hides `notes` while it equals `description`, so
    // one save cannot surface as two cards after a re-render.
    item.notes = next;
    item.description = next;
    item.desc = next;
    try { store.write(closet); } catch (_) { return { ok: false, reason: 'write-failed' }; }
    try { window.cachedGearItems = closet; } catch (_) {}
    _pushGearItemNoteToServer(item, itemName, next);
    return { ok: true, name: itemName, note: next };
  }

  // ── Canonical checklist mutations ──────────────────────────────────────
  // These transitions are the only orchestration layer for checklist writes
  // from the interactive Gear Pack. The widget still owns DOM selection,
  // remounting, dialogs and toasts; this function owns the normalized state
  // transition and the related plan/ghost metadata that must change with it.
  // It deliberately calls _writeChecklist once per mutation, so confirmation
  // invalidation and the same-tab announcement cannot be bypassed by a UI path.
  function _planListForMutation(seedItems) {
    if (typeof window === 'undefined') return Array.isArray(seedItems) ? seedItems.slice() : [];
    // The current trip's result is owned by src/stores/lastApiResult.mjs. The
    // line this replaces was `if (!window.lastApiResult) window.lastApiResult = {}`
    // — a LOCAL null-guard that published an EMPTY OBJECT into the shared
    // record for every other reader, turning "no trip" into a truthy empty
    // trip. ensureObject() states the same intent ("I need an object to read
    // fields off") without pretending that is a result.
    const apiResults = globalThis.ApiResults || window.ApiResults;
    // NO STORE, NO PLAN LIST — but not a crash. `ensureObject()` on undefined
    // threw, and every caller that guards (the advice card's swap, the starter
    // press) swallowed that into a write that reported "nothing changed" while
    // the checklist hash it was given stayed untouched.
    if (!apiResults || typeof apiResults.ensureObject !== 'function') {
      return Array.isArray(seedItems) ? seedItems.slice() : [];
    }
    const res = apiResults.ensureObject();
    if (!Array.isArray(res.totalList)) {
      apiResults.update((r) => {
        r.totalList = Array.isArray(seedItems) && seedItems.length
          ? seedItems.slice() : [];
      });
    }
    return res.totalList;
  }

  function _setPlanPacked(list, name, packed) {
    if (!Array.isArray(list)) return;
    for (var i = 0; i < list.length; i++) {
      var item = list[i] || {};
      var itemName = item.name || item.item || item._name || '';
      if (itemName && _normGearName(itemName) === _normGearName(name)) item.packed = packed;
    }
  }

  function _writeGearMap(key, map, surface) {
    _gearSet(key, JSON.stringify(map || {}), surface);
  }

  // PACKING IS WHEN OWNERSHIP IS TRUE, so record it there. The deletion purge
  // can only drop a row the snapshot knows was owned; a row packed after the
  // last full capture left no evidence, and deleting it from the closet then
  // left it packing for ever — the reported "the deleted item still shows in
  // the gear checklist". Only NEW evidence is written: the rest of the
  // baseline is left alone, so a closet weight edit still surfaces as drift
  // instead of being silently re-baselined by a pack.
  function _rememberPackedOwnership(state) {
    try {
      var byName = _closetByName();
      var byKey = _closetByKey();
      var snap = _readPackSnapshot();
      var changed = false;
      for (var n in state) {
        if (!Object.prototype.hasOwnProperty.call(state, n) || state[n] !== true) continue;
        if (snap && snap.owned && snap.owned[n]) continue;
        var own = _closetItemFor(byName, byKey, n);
        if (!own) continue;
        if (!snap || !snap.items) {
          snap = { v: 1, ts: Date.now(), items: {}, layers: {}, alts: {}, owned: {} };
        }
        if (!snap.owned || typeof snap.owned !== 'object') snap.owned = {};
        snap.owned[n] = true;
        if (snap.items[n] === undefined) snap.items[n] = Number(own.weight || 0);
        if (snap.layers[n] === undefined) snap.layers[n] = _layer(own).cls || '';
        changed = true;
      }
      if (changed) _writePackSnapshot(snap);
    } catch (_) { /* best-effort: the next capture re-baselines */ }
  }

  // Mutate the one canonical checklist. `action` is deliberately a small,
  // closed vocabulary rather than a general callback bus: callers cannot
  // smuggle a second persistence path into the pack.
  /**
   * The rows this trip's SHAPE stopped asking for.
   *
   * A day trip excludes Sleep and Shelter outright (`GearKit.categoryInShape`),
   * and the pack stopped DRAWING those sections long ago — but a row a plan had
   * written into them stayed in `td_gear_checklist` and in the ghost map. Turn
   * an overnight trip into a day hike and the quilt was still there: hidden from
   * the list, yet counted by every surface that reads the stored checklist, and
   * still named by anything asking the pack what this trip wants (user report:
   * "it was a daytrip why is it trying to use sleep gear? that is the root
   * cause" — hiding the section was treating the symptom).
   *
   * The plan OWNS the rows it wrote (see `_rememberPlanRow`), so the plan is what
   * drops them: a row goes only when it is plan-owned AND its category is out of
   * this shape. A row the USER added is theirs and stays, even in Sleep on a day
   * hike — the same rule a manual pack keeps for everything the user put there.
   *
   * Returns how many rows it dropped. Idempotent, so a mount may call it on
   * every paint.
   */
  /**
   * A PLAN ROW ON THE CHECKLIST IS A LEFTOVER — REMOVE IT ONCE.
   *
   * The band is a read-only MIRROR of the trip plan now (user instruction
   * 2026-12-12: it "does not create gear checklist rows … it cannot be packed").
   * Before that, the planner and the AUTO sync wrote one checklist row per plan
   * line. Those rows still sit in every existing trip's storage, where they count
   * in the totals and can be packed — exactly the behaviour the mirror removed,
   * and the reason a checklist could read "34 of 38" with four rows nobody wrote.
   *
   * The sweep runs ONCE, recorded on `td_gear_plan_rows_purged`: a plan row the
   * reader adds to their own checklist afterwards is their choice, and a later
   * purge would keep deleting it. A row that is the reader's OWN closet item
   * under that name is kept — that is their gear, not the plan's line.
   */
  function gearPackPurgePlanChecklistRows() {
    try { if (_gearGet('td_gear_plan_rows_purged')) return 0; } catch (_) { return 0; }
    var removed = 0;
    try {
      var own = {};
      try {
        var closet = _getAllClosetItems() || [];
        for (var ci = 0; ci < closet.length; ci++) {
          var cn = _normGearName(closet[ci] && (closet[ci].name || closet[ci].item));
          if (cn) own[cn] = true;
        }
      } catch (_) { own = {}; }
      var state = _getPackedState() || {};
      var ghosts = _getGhostPacked() || {};
      var names = [];
      var k;
      for (k in state) { if (Object.prototype.hasOwnProperty.call(state, k)) names.push(k); }
      for (k in ghosts) {
        if (Object.prototype.hasOwnProperty.call(ghosts, k) && names.indexOf(k) === -1) names.push(k);
      }
      for (var i = 0; i < names.length; i++) {
        var nm = names[i];
        var planRow = false;
        try { planRow = gearPackIsPlanRow(nm); } catch (_) { planRow = false; }
        var gd = ghosts[nm] || {};
        if (!planRow && gd && gd.src === 'plan') planRow = true;
        if (!planRow) continue;
        if (own[_normGearName(nm)] === true) continue;
        var res = gearPackChecklistMutation('remove', { name: nm });
        if (res && res.changed) removed++;
      }
    } catch (_) { /* unreadable state -> nothing swept */ }
    try { _gearSet('td_gear_plan_rows_purged', String(Date.now())); } catch (_) {}
    return removed;
  }

  function gearPackDropOutOfShapePlanRows(draft) {
    var dropped = 0;
    // A confirmed pack does not follow the plan's shape: adding or removing
    // plan rows after the confirm is exactly the change the freeze forbids.
    if (_gearPackFrozen()) return 0;
    try {
      var d = (draft && typeof draft === 'object') ? draft : _readDraft();
      var state = _getPackedState() || {};
      var ghosts = _getGhostPacked() || {};
      // Snapshot BOTH key spaces first: the removal below writes them.
      var names = [];
      for (var k in state) {
        if (Object.prototype.hasOwnProperty.call(state, k)) names.push(k);
      }
      for (var g in ghosts) {
        if (!Object.prototype.hasOwnProperty.call(ghosts, g)) continue;
        if (names.indexOf(g) === -1) names.push(g);
      }
      for (var i = 0; i < names.length; i++) {
        var nm = names[i];
        var key = _normGearName(nm);
        if (!key) continue;
        var gd = ghosts[nm] || {};
        // The row's category, from the closet item it names or the filing its
        // placeholder recorded.
        var cat = _checklistRowCategory(key);
        if (!cat && gd && gd.cat) cat = String(gd.cat);
        if (!cat) continue;
        if (_isCategoryAllowed(cat, d)) continue;
        var planOwned = !!(gd && gd.src === 'plan');
        if (!planOwned) {
          try { planOwned = gearPackIsPlanRow(nm); } catch (_) { planOwned = false; }
        }
        if (!planOwned) continue;
        var res = gearPackChecklistMutation('remove', { name: nm });
        if (res && res.changed) dropped++;
      }
    } catch (_) { return dropped; }
    return dropped;
  }

  // ── THE ENGINE'S PICK, KEPT BESIDE THE TICK IT BECAME ────────────────────
  //
  // `td_gear_pack_picks` — JSON `{ [normGearName]: 'recommended' | 'ultralight' }`.
  //
  //   Why it exists: the gap scan (`_detectMissingMandatory`) only returns the
  //   layers the list does NOT satisfy, so the moment an OWNED pick is packed its
  //   recommendation row disappears — and with it the ✨ the row was packed from
  //   (user report 2026-12-01: rows added by the recommendation autofill carried
  //   no badge). A ghost cannot carry the tier instead: a ghost means "packed and
  //   not in your closet", which is false of every owned pick. So the tier the
  //   recommendation carried is recorded at the moment of packing, read back by
  //   the renderer through `gearPackPickTier`, and cleared by the press that
  //   unpacks, removes, or empties the list.
  //
  //   Trip-scoped (see SIMULATOR_GEAR_KEYS): a pick describes ONE pack.
  var PACK_PICKS_KEY = 'td_gear_pack_picks';
  var _packPicksCacheRaw = null;
  var _packPicksCacheVal = null;
  function _getPackPicksReadOnly(surface) {
    try {
      var raw = _gearGet(PACK_PICKS_KEY, surface);
      if (!raw) { _packPicksCacheRaw = null; _packPicksCacheVal = null; return {}; }
      if (raw === _packPicksCacheRaw && _packPicksCacheVal) return _packPicksCacheVal;
      var map = JSON.parse(raw);
      if (map && typeof map === 'object' && !Array.isArray(map)) {
        _packPicksCacheRaw = raw;
        _packPicksCacheVal = map;
        return map;
      }
    } catch (_) {}
    return {};
  }
  function _getPackPicks(surface) {
    return Object.assign({}, _getPackPicksReadOnly(surface));
  }
  function gearPackPickMap(surface) {
    return _getPackPicksReadOnly(surface);
  }
  function _writePackPicks(map, surface) {
    try { _gearSet(PACK_PICKS_KEY, JSON.stringify(map || {}), surface); } catch (_) {}
  }
  /** The tier the recommendation row carried when `name` was packed ('' if none). */
  function gearPackPickTier(name) {
    if (!name) return '';
    try { return String(_getPackPicksReadOnly()[_normGearName(name)] || ''); } catch (_) { return ''; }
  }
  function _rememberPackPick(name, tier) {
    if (!name || !tier) return;
    try {
      var map = _getPackPicks();
      var k = _normGearName(name);
      if (map[k] === tier) return;
      map[k] = String(tier);
      _writePackPicks(map);
    } catch (_) {}
  }
  function _forgetPackPick(name) {
    if (!name) return;
    try {
      var map = _getPackPicks();
      var k = _normGearName(name);
      if (!Object.prototype.hasOwnProperty.call(map, k)) return;
      delete map[k];
      _writePackPicks(map);
    } catch (_) {}
  }
  function _clearPackPicks(surface) {
    try { _gearRemove(PACK_PICKS_KEY, surface); } catch (_) {}
  }

  function gearPackChecklistMutation(action, opts) {
    // Multi-row actions write every pack document once. The wrapper opens the
    // batch, and nested calls from the same action join it.
    if (!_checklistBatch && (action === 'listApply' || action === 'packAll' || action === 'category'
        || action === 'unpackAll' || action === 'clear')) {
      var batched;
      gearPackChecklistBatch(function () { batched = _gearPackChecklistMutationRun(action, opts); });
      return batched;
    }
    return _gearPackChecklistMutationRun(action, opts);
  }

  function _gearPackChecklistMutationRun(action, opts) {
    opts = opts || {};
    var name = opts.name || '';
    var state = _getPackedState() || {};
    var ghosts = _getGhostPacked() || {};
    var worn = _getWornState() || {};
    var overrides = _getWeightOverrides() || {};
    var used = {};
    try {
      var usedRaw = _gearGet('td_gear_used_state');
      var usedParsed = usedRaw ? JSON.parse(usedRaw) : {};
      if (usedParsed && typeof usedParsed === 'object') used = usedParsed;
    } catch (_) {}
    var plan = (action === 'add' || action === 'swap')
      ? _planListForMutation(opts.seedItems)
      : _planGearItems();
    var result = {
      action: action,
      checklist: state,
      planItems: plan,
      ghosts: ghosts,
      worn: worn,
      weightOverrides: overrides,
      used: used,
      changed: false
    };
    // A row that STATES a sync key is stored under it. A plan-derived row
    // (Water Carry / Electrolyte Tabs / a picked meal) is ONE key to its plan,
    // to `gearPackChecklistProgress` and to the row's own `data-sync-id` — the
    // tick used to be written under the CAPTION instead, so the row drew
    // `aria-checked="false"` after every press while the count ticked up (user
    // request 2026-12-10: "allow me to pack this"). The caller names the key it
    // reads; this writer uses it.
    var statedKey = (opts.syncKey && String(opts.syncKey).trim()) || '';
    var key = statedKey || _checklistKeyFor(state, name);
    // THE ANIMALS' WATER IS NOT A ROW OF ITS OWN (user request 2026-12-11: "pet
    // water shouldn't be an independent row anymore"). Its litres sit inside the
    // Water Carry the plan states, so the checklist must not hold a Pet Water
    // entry — and a sweep that removes it after the fact loses the race with
    // whichever writer puts it back (the row survived every sweep on the Active
    // Trip, whose plan section never mounts the planner that would sweep it).
    // Refusing it at the ONE writer is what makes the rule hold: "Pet Water
    // 0.1L" cannot be added, ticked or ghosted. A closet item the reader owns
    // that happens to carry those words is theirs and is untouched — this only
    // refuses the PLAN's spelling, which is the one the planner derived.
    if (name && action !== 'remove' && action !== 'rename') {
      var petFam = '';
      try { petFam = gearPackHydrationKeyForName(name) || ''; } catch (_) { petFam = ''; }
      if (petFam === 'petWater') {
        var ownedPet = false;
        try {
          var closetList = _getGearItems() || [];
          var wantPet = _normGearName(name);
          for (var cpi = 0; cpi < closetList.length; cpi++) {
            if (_normGearName(closetList[cpi] && closetList[cpi].name) === wantPet) { ownedPet = true; break; }
          }
        } catch (_) { ownedPet = false; }
        if (!ownedPet) return result;
      }
    }
    var setEntry = function (value) {
      if (key) state[key] = value;
      // PACKING A REMOVED ROW PUTS IT BACK ON THE LIST (`PACK_EXCLUDED_KEY`).
      if (value === true) { try { _includePackRow(name); } catch (_) {} }
      result.changed = true;
    };
    var removeEntry = function () {
      if (key && Object.prototype.hasOwnProperty.call(state, key)) {
        delete state[key];
        result.changed = true;
      }
    };
    var removeGhost = function () {
      var gk = _checklistKeyFor(ghosts, name);
      if (Object.prototype.hasOwnProperty.call(ghosts, gk)) {
        delete ghosts[gk];
        result.changed = true;
      }
      if (name !== gk && Object.prototype.hasOwnProperty.call(ghosts, name)) {
        delete ghosts[name];
        result.changed = true;
      }
    };

    if (action === 'add') {
      if (!name) return result;
      // Adding a row is the user saying they DO want it on this trip: the
      // removal record goes with the press (`PACK_EXCLUDED_KEY`).
      try { if (_includePackRow(name)) result.changed = true; } catch (_) {}
      // The caller's sub is reduced to the taxonomy's BARE token here, and the
      // `Category>Sub` pair is composed only where a stored FILING is written —
      // see `_subFull`. Two callers disagreed about the shape and both were
      // wrong: the starter press passed the bare token (stored as-is, which no
      // caption reader can read, so "UL Windbreaker" — Clothing › Shell — was
      // captioned Accessory · Detail: user report "it added it with the wrong
      // subcategory … it does it with any element") and the lamp press passed
      // the pair (which the ghost path then prefixed again).
      if (opts.sub) opts = Object.assign({}, opts, { sub: _subBare(opts.sub) });
      // Authorship, recorded BEFORE the ghost branch below can decline to store
      // one: an unpacked plan row has no ghost, and this is the only durable
      // record that the plan — not the user — put it on the checklist.
      if (opts.src === 'plan') {
        _rememberPlanRow(name, opts.icon, opts.servings, opts.gather, opts.gatherUnit);
      }
      // THE ROW'S FILING IS RE-STATED BY ITS PLAN, not only when the placeholder
      // is created. `cat`/`sub` are written by `_ghostPayload` on CREATION alone,
      // so a ghost stored with the old meal default ('Cook & Hydration > Food')
      // kept that filing for ever — a pet row and a water row were both captioned
      // "(Food)" beside the wrong category in the Packed Items Summary (user
      // report: Pet Food under Cook & Hydration). The planner re-adds each of its
      // rows on every refresh, so that same write is the repair — no migration,
      // and a row the user owns is never touched (only ghosts reach here).
      if (opts.src === 'plan' && opts.category) {
        var addGhostKey = _checklistKeyFor(ghosts, name);
        var addGhost = addGhostKey ? ghosts[addGhostKey] : null;
        if (addGhost && typeof addGhost === 'object') {
          var statedCat = _catOfItem({ name: name, category: String(opts.category) });
          var statedSub = (opts.sub && _ghostSubOwnedBy(statedCat, opts.sub)) ? String(opts.sub) : '';
          if (statedCat && addGhost.cat !== statedCat) {
            addGhost.cat = statedCat;
            result.changed = true;
          }
          if ((addGhost.sub || '') !== statedSub) {
            if (statedSub) addGhost.sub = statedSub;
            else delete addGhost.sub;
            result.changed = true;
          }
        }
      }
      if (opts.unpacked) {
        if (state[key] === undefined) setEntry(false);
      } else {
        setEntry(true);
      }
      // THE PLAN LIST HOLDS THE SAME ROW. An amount lives in the name, so this
      // branch APPENDED the new spelling beside the old one and three steps left
      // three Water Carry entries in the trip list — the checklist (keyed by
      // name) showed one row while the exported pack printed all three.
      // Drop the other spellings of this base first, so the insert below adds the
      // single entry the base is allowed to have.
      // The bare name is a base too: an amount of one carries no suffix, so a
      // step from "Electrolyte Tabs x2" to one tab writes "Electrolyte Tabs".
      var addBase = _planBaseKeyOf(name) || _normGearName(name);
      // THE TICK MOVES WITH THE ROW when the amount changes: the user packed the
      // base, not the spelling, so dropping the old entry must not unpack it.
      var addCarriedTick = false;
      if (addBase) {
        for (var pi = plan.length - 1; pi >= 0; pi--) {
          var pRow = plan[pi] || {};
          var pName = String(pRow.name || pRow.item || pRow._name || '');
          if (_planBaseKeyOf(pName) !== addBase) continue;
          if (_normGearName(pName) === _normGearName(name)) continue;
          plan.splice(pi, 1);
          result.changed = true;
          // THE STALE SPELLING'S OTHER RECORDS GO WITH IT. The ghost map and the
          // checklist are keyed by NAME, so moving only the plan row left the
          // previous amount in both: `_mergeGhostRows` skips an exact-name twin
          // and therefore drew the OLD placeholder beside the NEW row, and the
          // checklist kept the old entry (user report: the water row duplicated
          // again the moment the planner changed the amount). The mount-time
          // repair (`_pruneStalePlanSpellings`) cannot cover this, because it
          // runs once per mount and the step happens after it. The tick is
          // carried onto the new spelling below.
          var staleStateKey = _checklistKeyFor(state, pName);
          if (staleStateKey && Object.prototype.hasOwnProperty.call(state, staleStateKey)) {
            if (state[staleStateKey] === true) addCarriedTick = true;
            delete state[staleStateKey];
            result.changed = true;
          }
          var staleGhostKey = _checklistKeyFor(ghosts, pName);
          if (staleGhostKey && Object.prototype.hasOwnProperty.call(ghosts, staleGhostKey)) {
            delete ghosts[staleGhostKey];
            result.changed = true;
          }
          var staleUsedKey = _checklistKeyFor(used, pName);
          if (Object.prototype.hasOwnProperty.call(used, staleUsedKey)) {
            delete used[staleUsedKey];
            result.usedChanged = true;
          }
          var staleWornKey = _checklistKeyFor(worn, pName);
          if (Object.prototype.hasOwnProperty.call(worn, staleWornKey)) {
            delete worn[staleWornKey];
            result.wornChanged = true;
          }
          var staleOverrideKey = _checklistKeyFor(overrides, pName);
          if (Object.prototype.hasOwnProperty.call(overrides, staleOverrideKey)) {
            delete overrides[staleOverrideKey];
            result.overridesChanged = true;
          }
          _forgetPlanRow(pName);
        }
      }
      // The old spelling's tick is the BASE's tick, so it lands on the new
      // spelling now that the lists have moved (the setEntry above ran before
      // the loop knew what it was replacing).
      if (addCarriedTick && state[key] !== true) setEntry(true);
      var found = false;
      for (var ai = 0; ai < plan.length; ai++) {
        var ax = plan[ai] || {};
        if (_normGearName(ax.name || ax.item || '') === _normGearName(name)) {
          found = true;
          if (!opts.unpacked && ax.packed !== true) {
            ax.packed = true;
            ax.weight = Number(opts.weight) || ax.weight;
            if (opts.sub) ax.subcategory = _subFull(opts.category, opts.sub);
          }
          // An UNPACKED row can still have a caller-owned weight: a meal's row
          // is grams × servings, and the servings live in the meal plan, not in
          // the pack. Re-`add`ing the same name is how that caller says "this
          // row weighs this now" without packing it — opt-in, because for every
          // other caller a weight on an existing row is the tick's business.
          if (opts.unpacked && opts.syncWeight) {
            var synced = Number(opts.weight);
            if (synced > 0 && Number(ax.weight) !== synced) {
              ax.weight = synced;
              if (opts.sub) ax.subcategory = _subFull(opts.category, opts.sub);
              result.changed = true;
            }
          }
          // A PLAN RE-STATES ITS ROW'S FILING. The category was written once, at
          // creation — and a plan meal states no category of its own, so it was
          // filed under the pack's unclassified fallback. Every later sync found
          // the row and changed nothing, so the wrong filing was permanent (user
          // report 2026-11: a confirmed pack drew a picked meal under
          // Essentials · Accessory · Detail instead of the meal plan's Cook &
          // Hydration section). Only a plan row is re-filed here: the row's
          // filing belongs to the plan that writes it, and a hand-named row is
          // never touched.
          if (opts.category && (opts.src === 'plan' || gearPackIsPlanRow(name))) {
            var restatedCat = _catOfItem({ name: name, category: String(opts.category) });
            if (restatedCat && ax.category !== restatedCat) {
              ax.category = restatedCat;
              result.changed = true;
            }
            if (opts.sub) {
              var restatedSub = _subFull(opts.category, opts.sub);
              if (String(ax.subcategory || '') !== restatedSub) {
                ax.subcategory = restatedSub;
                result.changed = true;
              }
            }
          }
          if (opts.ghost) ax._ghost = true;
          break;
        }
      }
      if (!found) {
        var addEntry = {
          name: name, item: name, category: opts.category || 'Essentials',
          // THE PAIR, never the bare token: every caption reader splits on '>',
          // and a row filed with 'Shell' alone renders its name-derived layer
          // label instead of its own subcategory.
          subcategory: opts.sub ? _subFull(opts.category, opts.sub) : '',
          weight: _ghostWeight({ wt: opts.weight, sub: opts.sub }, name),
          packed: !opts.unpacked
        };
        if (opts.ghost) {
          addEntry._ghost = true;
          addEntry.subcategory = opts.sub ? _subFull(opts.category, opts.sub) : undefined;
          _insertAtCategoryStart(plan, addEntry, opts.category);
        } else {
          _insertAtCategorySub(plan, addEntry, opts.category, opts.sub);
        }
      }
// The ghost map means "PACKED and not in the closet": _mergeGhostRows
      // re-renders every entry with `packed: true`, and the Weight widget warns
      // "packed but not in closet yet". So an UNPACKED add must not be
      // registered here or the row silently becomes packed again on the next
      // load — the exact auto-pack the quick-add path stopped doing.
      if (opts.ghost && !opts.unpacked) {
        ghosts[name] = _ghostPayload(opts);
        // Resolved through the shared seam, not a literal 0 — see
        // _ghostWeight for why a zero-weight placeholder degenerates the
        // Category Distribution card, and why the quick-add path being the
        // one writer without a fallback is not a deliberate difference.
        ghosts[name].wt = _ghostWeight({ wt: opts.weight, sub: opts.sub }, name);
        result.changed = true;
      }
    } else if (action === 'toggle') {
      if (!name) return result;
      setEntry(!(state[key] === true));
      if (state[key] === true) {
        if (used[name] === undefined) used[name] = true;
        // A PICK PACKED KEEPS ITS ✨ — see PACK_PICKS_KEY. `opts.missing` is the
        // row's own statement that it came from the recommendation list.
        if (opts.missing) _rememberPackPick(name, opts.tier || 'recommended');
        if (opts.missing && !opts.inCloset && !ghosts[name]) {
          // The tier the recommendation row carried (OPTIONAL) so packing a
          // suggested row keeps its RECOMMENDED badge across reloads instead of
          // degrading to the bare NOT-IN-CLOSET identity, and the Counts-As it
          // carried, are both in the payload now — `opts.countsAs` being the
          // pill's own reading of the row AT THE MOMENT OF PACKING, the only
          // place it exists, since the recommendation object is discarded the
          // moment the row becomes a ghost.
          // `wt` stays this writer's own resolution — see _ghostPayload.
          ghosts[name] = _ghostPayload(opts);
          ghosts[name].wt = Number(opts.weight) || _typicalWeight(opts.item || { name: name });
        }
      } else {
        delete used[name];
        // An UNTICK is the user saying this row is no longer their pack: the
        // pick record goes with the tick (the row re-enters the gap scan as a
        // recommendation on its own, which is where the ✨ comes from again).
        _forgetPackPick(name);
        // A PLAN row keeps its ghost when the user UNTICKS it: the ghost is how
        // the row is DRAWN (no closet record backs it), so deleting it on the
        // untick removed the row — and with it the checkbox needed to put it
        // back (user request: "also allow me to pack and unpack manualy"). The
        // checklist's `false` is what paints it unpacked; the renderer reads
        // the tick from the checklist alone for a plan row.
        if (!_planOwnedRow(name) && !_isListPlaceholder(name, ghosts)) removeGhost();
      }
      _setPlanPacked(plan, name, state[key] === true);
    } else if (action === 'set') {
      // SET a row to a known packed state, without the flip. `toggle` is the
      // right primitive for a row's OWN checkbox (the UI has just inverted it)
      // and is deliberately not reused here: a bulk "check these rows" that
      // toggled would invert whatever the row already held, so applying it
      // twice — or applying it to rows a filter had hidden — would silently
      // UNPACK instead. This is the missing primitive that made one surface
      // keep a private writer (see ActiveTripFullWidget's note), because the
      // seam had no way to say "true" without meaning "the opposite of now".
      if (!name) return result;
      var wantPacked = opts.packed === true;
      var wasPacked = state[key] === true;
      setEntry(wantPacked);
      if (wantPacked) {
        if (used[name] === undefined) used[name] = true;
        if (opts.missing) _rememberPackPick(name, opts.tier || 'recommended');
        // A row packed by a bulk action is a real pack decision, so a ghost is
        // registered the same way the row's own checkbox registers one.
        if (opts.missing && !opts.inCloset && !ghosts[name]) {
          // Same reason as `toggle`: a ghost with no Counts-As is always Carry,
          // so a bulk pack would reset the type of every row it touched — the
          // same defect one row at a time. `wt` stays this writer's own
          // resolution — see _ghostPayload.
          ghosts[name] = _ghostPayload(opts);
          ghosts[name].wt = Number(opts.weight) || _typicalWeight(opts.item || { name: name });
        }
      } else {
        delete used[name];
        _forgetPackPick(name);
        // Same rule as `toggle`: a plan row is drawn FROM its ghost, so an
        // unpack keeps the placeholder and drops only the tick. A LIST
        // placeholder (an applied row the closet cannot answer) is drawn the
        // same way, so unticking it leaves the row on the list, unticked.
        if (!_planOwnedRow(name) && !_isListPlaceholder(name, ghosts)) removeGhost();
      }
      _setPlanPacked(plan, name, wantPacked);
      // A no-op set must not invalidate the gear confirmation: a "check all"
      // over rows that were already checked is not a pack change.
      if (wasPacked === wantPacked) result.changed = false;
    } else if (action === 'category') {
      // ONE subject: every row the category RENDERS — the checklist rows and
      // its recommendation rows. The group counter already counts both, so the
      // button must pack both; while it packed only `items`, a category whose
      // remaining row was a recommendation showed "N left" beside a button that
      // could not clear it (user report). `opts.recs` are the missing-scan rows
      // for this category, and each packs through the SAME transition as its
      // own checkbox (`_recChecklistName` + a ghost when the user does not own
      // it), so the button and the row can never pack different things.
      var items = Array.isArray(opts.items) ? opts.items : [];
      var recs = Array.isArray(opts.recs) ? opts.recs : [];
      var packedKeysNow = _packedKeySet(state);
      var anyUnpacked = false;
      for (var ci = 0; ci < items.length; ci++) {
        if (items[ci] && (items[ci]._name || items[ci].name || items[ci].item)
          && !_packedKeyHas(packedKeysNow, items[ci]._name || items[ci].name || items[ci].item)) {
          anyUnpacked = true;
          break;
        }
      }
      if (!anyUnpacked) {
        for (var cri = 0; cri < recs.length; cri++) {
          var rName = _recChecklistName(recs[cri]);
          if (rName && !_packedKeyHas(packedKeysNow, rName)) { anyUnpacked = true; break; }
        }
      }
      for (var cj = 0; cj < items.length; cj++) {
        var cItem = items[cj] || {};
        var cName = cItem._name || cItem.name || cItem.item;
        if (!cName) continue;
        var cKey = _checklistKeyFor(state, cName);
        if (anyUnpacked) state[cKey] = true;
        else {
          delete state[cKey];
          // A rendered GHOST row is part of this subject too. The placeholder
          // IS the packed state, so unpacking the category has to remove it:
          // leaving it behind kept the row packed, and the coverage scan then
          // withheld the recommendation the ghost stands in for — a Pack all →
          // Unpack all cycle on Clothing never brought its recommendation rows
          // back (caught by "the Clothing group renders recommendation rows
          // beside its checklist rows").
          var cGhostKey = _checklistKeyFor(ghosts, cName);
          if (cGhostKey) delete ghosts[cGhostKey];
          if (cGhostKey !== cName && Object.prototype.hasOwnProperty.call(ghosts, cName)) delete ghosts[cName];
        }
        if (cItem.packed !== undefined) cItem.packed = anyUnpacked;
        result.changed = true;
      }
      for (var crj = 0; crj < recs.length; crj++) {
        var recItem = recs[crj] || {};
        var recName = _recChecklistName(recItem);
        if (!recName) continue;
        var recKey = _checklistKeyFor(state, recName);
        var recGhostKey = _checklistKeyFor(ghosts, recName);
        var recOwned = !!recItem._closetMatch;
        if (anyUnpacked) {
          state[recKey] = true;
          // An OWNED pick writes no ghost (it is in the closet), so the tier
          // this row was packed from is the only record it keeps the ✨ by.
          if (recOwned) _rememberPackPick(recName, recItem._badge || 'recommended');
          // An UNOWNED recommendation packed in bulk is the same placeholder
          // the single-row checkbox writes (or the ghost vanishes on reload and
          // the row reads "not packed" again while counting as packed).
          if (!recOwned && !ghosts[recGhostKey]) {
            // The FIFTH ghost writer, and the last one on the old shape: a bare
            // `recItem.category || opts.category || 'Clothing'` seed with no
            // `sub` (a seed with no sub beside it cannot be reclassified —
            // `resolveCategory` moves a row only by its subcategory segments,
            // so it returns the seed verbatim) and no `weightType` (so
            // `countsAsPill` answered Carry for everything). One category-group
            // "Pack all" therefore re-filed every placeholder under Clothing
            // and re-typed it Carry, while the recommendation row the user was
            // looking at had shown the right category, sub and type (user
            // report). It now records the same payload as the other four, from
            // the row's own resolved category (the same expression the caller
            // groups it by) and its own Counts-As.
            ghosts[recName] = _ghostPayload({
              name: recName,
              category: _statedCategory(recItem),
              layer: recItem._layer && recItem._layer.cls,
              must: recItem._must === true,
              rec: (recItem._badge === 'optional' && recItem._must !== true),
              // …and the row's OWN tier, so a packed PICK keeps its ✨ (see
              // `_ghostPayload`: `rec` can only say "optional").
              tier: recItem._badge || undefined,
              countsAs: _rowCountsAs(recName, recItem, {
                hasClosetMatch: false,
                layerCls: recItem._layer && recItem._layer.cls
              })
            });
            // `wt` stays this writer's own resolution — see _ghostPayload.
            ghosts[recName].wt = _typicalWeight(recItem);
          }
        } else {
          delete state[recKey];
          _forgetPackPick(recName);
          delete ghosts[recGhostKey];
          if (recGhostKey !== recName && Object.prototype.hasOwnProperty.call(ghosts, recName)) delete ghosts[recName];
        }
        result.changed = true;
      }
      result.anyUnpacked = anyUnpacked;
      result.recs = recs.length;
      result.recsGhosted = anyUnpacked
        ? recs.filter(function (r) { return r && !r._closetMatch && _recChecklistName(r); }).length
        : 0;
    } else if (action === 'packAll') {
      var names = Array.isArray(opts.names) ? opts.names : [];
      if (!names.length) {
        var hasState = false;
        for (var hs in state) {
          if (Object.prototype.hasOwnProperty.call(state, hs)) { hasState = true; break; }
        }
        var hasGhost = false;
        for (var hg in ghosts) {
          if (Object.prototype.hasOwnProperty.call(ghosts, hg) && ghosts[hg]) { hasGhost = true; break; }
        }
        if (!hasState && !plan.length && !hasGhost) {
          result.count = 0;
          return result;
        }
      }
      // ONLY a no-names call means "the whole stored checklist". A caller that
      // names its rows has already stated its subject, and marking the rest here
      // is what made a 33-row Pack all report 37 and tick rows it never drew
      // (user report 2026-11-22).
      if (!names.length) {
        for (var pk in state) {
          if (Object.prototype.hasOwnProperty.call(state, pk)) state[pk] = true;
        }
      }
      // `opts.ghostMeta` describes the rows being packed that are NOT owned
      // (name → { category, weight, layer, must, rec }). Without it a
      // "not in closet" row is written to the checklist and to nothing else,
      // so the pack re-renders with the row gone — the user packed it and it
      // vanished. A row packed by a bulk action is a real pack decision, so it
      // registers its ghost exactly as its own checkbox does.
      var ghostMeta = opts.ghostMeta && typeof opts.ghostMeta === 'object' ? opts.ghostMeta : {};
      var registerGhost = function (ghostName) {
        if (!ghostName || ghosts[ghostName]) return;
        var nm = _normGearName(ghostName);
        // The caller's own metadata first (the Edit Pack modal knows the row it
        // is looking at), then the row the MOUNT published — which is the only
        // source the no-names caller has, and is exactly the row being packed.
        var meta = ghostMeta[ghostName] || ghostMeta[nm] || _renderedExtraMeta[nm] || {};
        // A DERIVED plan row is never a NOT-IN-CLOSET placeholder. Water Carry /
        // Electrolyte Tabs / Food Rations are re-derived from HydrationScenario
        // on every render; the checklist entry the caller's loop writes is all
        // they need to come back ticked. Registering a ghost for one merged a
        // second, purple NOT-IN-CLOSET rendering of the SAME row beside the
        // derived one (user report: Pack All duplicates the three rows), because
        // `_mergeGhostRows`'s twin check runs against the list BEFORE the derived
        // rows join it and can never see the twin. Checked on the published meta
        // as well as the caller's: the derived flag is a fact about the row, not
        // about the caller, and a caller that described the row must not be able
        // to ghost it either.
        var pubMeta = _renderedExtraMeta[nm];
        if ((pubMeta && pubMeta.derived) || (meta && meta.derived)) return;
        // A PICK'S TIER IS REMEMBERED WHETHER OR NOT A GHOST IS WRITTEN: an owned
        // row gets no placeholder, and the ✨ it was packed from would otherwise
        // be lost (see PACK_PICKS_KEY).
        if (meta && meta.tier) _rememberPackPick(ghostName, meta.tier);
        if (meta && meta.owned === true) return;
        // The placeholder this row already has, under whichever spelling it was
        // stored — `ghosts[ghostName]` above only answers for the bare key, and
        // a row first packed with its subcaption is stored decorately.
        var priorGhost = null;
        try {
          var priorKey = _checklistKeyFor(ghosts, ghostName);
          priorGhost = priorKey ? (ghosts[priorKey] || null) : null;
        } catch (_) { priorGhost = null; }
        // Same payload as the row's own checkbox — including the Counts-As. This
        // writer used to be the one that recorded none of the three fields, which
        // is why a bulk Pack All reset every Worn/Consumable row to Carry and
        // filed every placeholder under Clothing while the one-at-a-time pack did
        // neither.
        ghosts[ghostName] = _ghostPayload({
          name: ghostName,
          category: meta.category || meta.cat,
          sub: meta.sub,
          weight: meta.weight != null ? meta.weight : meta.wt,
          layer: meta.layer,
          must: meta.must,
          rec: meta.rec,
          tier: meta.tier,
          // The glyph the row is drawn with. It was the ONE fact this writer
          // never forwarded, so a meal packed in bulk lost the emoji its own 🎒
          // stores with the row and fell back to the category glyph.
          icon: meta.icon,
          // The plan's own rows reach a bulk pack through `ghostMeta`, so the
          // provenance rides in with the rest of the row's facts — AND A ROW
          // THAT ALREADY HAD ONE KEEPS IT. The Edit Pack modal's Pack All states
          // only the facts it can see, so a plan meal repacked from there was
          // rewritten as an anonymous NOT-IN-CLOSET placeholder: it left the
          // plan band (whose count fell from 7 rows to 4), lost its plan badge,
          // and the band's Unpack all no longer reached it (user report
          // 2026-11-29: "when I pack them all show fewer"). Authorship is not a
          // fact the caller may forget; the stored placeholder still knows it.
          src: meta.src || (priorGhost && priorGhost.src) || undefined,
          countsAs: meta.countsAs
        });
        ghosts[ghostName].wt = Number(meta.weight != null ? meta.weight : meta.wt) || _typicalWeight({ name: ghostName });
        // …and the AUTHORSHIP LIST learns the row too. The payload's `src` says
        // who added it, but the plan band's membership, the untick guard and
        // syncPlanRows all read `td_gear_plan_rows` — so a bulk pack used to
        // create a `src: 'plan'` placeholder the list did not know, and the next
        // unpack deleted the row (see `_planOwnedRow`).
        if (ghosts[ghostName] && ghosts[ghostName].src === 'plan') {
          try { _rememberPlanRow(ghostName, meta.icon, meta.qty); } catch (_) { /* the ghost still states its author */ }
        }
      };
      // THE SUBJECT IS THE NAMES GIVEN, NOT THE WHOLE STORED MAP (user report
      // 2026-11-22: "33 items but when I click on pack all it shows a toast
      // saying 37 items checked"). This loop already wrote the named rows, but
      // the count below answered with `Object.keys(state)` — every key the
      // checklist already held, including stale entries no row draws — so the
      // toast counted rows the user could not see and could not tick.
      var _packedSeen = {};
      for (var ni = 0; ni < names.length; ni++) {
        if (names[ni]) {
          state[_checklistKeyFor(state, names[ni])] = true;
          registerGhost(names[ni]);
          // One drawn row, one count: two stored spellings of one name (a raw
          // key and a decorated twin) are still the row on screen.
          _packedSeen[_normGearName(names[ni])] = true;
        }
      }
      if (!names.length) {
        // The universe the badge counts — NOT a narrower private set. When the
        // count and the button disagreed, the button was the one lying: it
        // reported "0 remaining" over a pack whose closet rows the user had
        // ticked were never in its subject.
        var universe = _gearUniverse({ planItems: plan, ghosts: ghosts });
        for (var ui = 0; ui < universe.length; ui++) {
          var un = universe[ui].name;
          var usrc = universe[ui].source;
          if (un) state[_checklistKeyFor(state, un)] = true;
          // A RENDERED row is the one the pack can only NAME: the NOT-IN-CLOSET
          // gap-fill recommendation it DREW, which has no closet twin. Writing
          // the checklist entry alone left it packed in `td_gear_checklist` and
          // present in NOTHING ELSE, so the next render dropped it — the row the
          // user had just packed simply vanished, while the progress fraction
          // went on counting it (user report). It registers the same ghost its
          // own checkbox writes, through the same `registerGhost`.
          //
          // `plan` and `closet` rows are OWNED — `_getGearItems()` re-finds them
          // by name, so a ghost there would badge the user's own gear "not in
          // closet". `ghost` rows already have their payload. `checklist` rows
          // are deliberately NOT included: that source mixes owned and unowned
          // (a ticked closet row is a `checklist` key too), so a blanket ghost
          // would relabel owned gear; its own writers register theirs.
          if (usrc === 'rendered') registerGhost(un);
        }
        for (var pl = 0; pl < plan.length; pl++) {
          var pIt2 = plan[pl] || {};
          if (pIt2.packed !== true) pIt2.packed = true;
        }
      }
      result.changed = true;
      if (names.length) {
        // The rows this press packed — never the map's width.
        result.count = Object.keys(_packedSeen).length;
        // …and the stored entries it deliberately left alone are SAYABLE, so a
        // pack that draws fewer rows than it stores can be diagnosed instead of
        // guessed at (the report above was a 33-row list over a 37-key map).
        try {
          var strayKeys = [];
          for (var sk in state) {
            if (!Object.prototype.hasOwnProperty.call(state, sk)) continue;
            if (!_packedSeen[_normGearName(sk)]) strayKeys.push(sk);
          }
          var dbg = (typeof globalThis !== 'undefined') ? globalThis._Logger : null;
          if (strayKeys.length && dbg && typeof dbg.debug === 'function') {
            dbg.debug('[gearPack] packAll left ' + strayKeys.length
              + ' stored checklist row(s) unpacked — they are not in the list it packed',
              { packed: result.count, left: strayKeys });
          }
        } catch (_) { /* a log line is never worth a failed pack */ }
      } else {
        result.count = Object.keys(state).length;
      }
    } else if (action === 'unpackAll' || action === 'clear') {
      // UNPACK IS NOT DELETE (user report 2026-12-10: "unpack all mean just
      // unpack, do not remove the gear from the gear checklist"). The verb
      // clears the TICKS; the rows are the list and stay exactly where they
      // are. This used to rebuild the map as `{}`, and in MANUAL — the default
      // mode — the checklist's KEY SET *is* the list (`_checklistPresentSet`
      // is what `currentStrategy === 'manual'` narrows the pack to), so pressing
      // Unpack All emptied the list itself and left the footer offering Pack All
      // on a pack with nothing in it.
      //
      // `false` is the row that is on the list and not in the bag — the same
      // state an Apply writes, and the state a plan row has always kept
      // (`keepPlanRows`): the entry's VALUE is the tick, so stating `false`
      // preserves the row without ever claiming it is packed. `clear` (a fresh
      // trip / a reset) is the nuclear path and still empties everything.
      var _keptState = {};
      if (action === 'unpackAll') {
        for (var usk in state) {
          if (!Object.prototype.hasOwnProperty.call(state, usk)) continue;
          _keptState[usk] = false;
        }
        // A PLACEHOLDER'S ROW NEEDS ITS `false` TOO. A ghost with no checklist
        // entry carries its own claim to be packed (`_mergeGhostRows` reads the
        // tick from the checklist and falls back to the ghost's presence), so a
        // row the user packed WITHOUT owning it would keep painting ticked after
        // the unpack. The explicit `false` is what the renderer's `ghostCkStated`
        // reads — the same statement an Apply writes for a row the closet cannot
        // answer.
        var _stated = {};
        for (var stk in _keptState) {
          if (Object.prototype.hasOwnProperty.call(_keptState, stk)) _stated[_normGearName(stk)] = true;
        }
        for (var ghk in ghosts) {
          if (!Object.prototype.hasOwnProperty.call(ghosts, ghk) || !ghosts[ghk]) continue;
          if (_stated[_normGearName(ghk)]) continue;
          _keptState[ghk] = false;
        }
      }
      state = _keptState;
      result.checklist = state;
      result.changed = true;
      // The GHOST map is a SECOND statement of packed-ness, so emptying the
      // checklist without emptying it left the pack describing itself as
      // partly packed (user report: "I unpacked the gear but the gear pack
      // widget, the trip dialer and the active trip's hero pill is not
      // updated"). A ghost means PACKED and not in your closet, and both
      // readers of that key believe it without consulting the checklist:
      // `gearPackChecklistProgress` counts a universe row whose source is
      // 'ghost' as packed outright, and `_mergeGhostRows` re-renders every
      // ghost entry with `packed: true`. Measured on a 3-row pack (two owned,
      // one placeholder): Unpack All emptied `td_gear_checklist` and announced
      // `td:gear-closet-changed`, and all three surfaces still reported 1 of 3
      // packed — one count, three surfaces, because they share this seam.
      //
      // The USED-state audit goes with it for the same reason a fresh trip's
      // reset drops it (`_resetTripPack`): "used on this trip" is a claim about
      // gear that was in the bag, so an empty bag has no used rows. Left, they
      // make the dead-weight card report items the user no longer carries.
      // Ghost entries are NOT dropped either, for the same reason as the rows:
      // a ghost is a row's only record when the closet does not hold it, so
      // deleting it removed the row rather than its tick. Every entry is KEPT
      // and its claim to be packed is dropped — which the checklist's `false`
      // already states for the count — and a custom placeholder is marked
      // `list` so `_mergeGhostRows` draws it UNTICKED (the marker it already
      // uses for "a row on the list, not in the bag"; a plain stale ghost has
      // no tick of its own to show). A plan row keeps its shape untouched.
      // `clear` stays the nuclear path and still empties everything.
      var _keptGhosts = {};
      if (action === 'unpackAll') {
        for (var pgk in ghosts) {
          if (!Object.prototype.hasOwnProperty.call(ghosts, pgk)) continue;
          var pEnt = ghosts[pgk];
          if (!pEnt) continue;
          if (_planOwnedRow(pgk, pEnt) || pEnt.list === true) {
            _keptGhosts[pgk] = pEnt;
          } else {
            _keptGhosts[pgk] = Object.assign({}, pEnt, { list: true });
          }
        }
      }
      ghosts = _keptGhosts;
      result.ghosts = ghosts;
      used = {};
      // No row is in the bag, so no row was the engine's pick FOR THIS PACK.
      _clearPackPicks();
      for (var ui = 0; ui < plan.length; ui++) if (plan[ui]) plan[ui].packed = false;
    } else if (action === 'remove') {
      if (!name) return result;
      // …AND IT STAYS REMOVED (see `PACK_EXCLUDED_KEY`): the list is re-derived
      // from the closet on the next paint, so clearing the checklist alone put
      // an engine-picked row straight back.
      if (_excludePackRow(name)) result.changed = true;
      removeEntry();
      for (var ri = 0; ri < plan.length; ri++) {
        var rItem = plan[ri] || {};
        if (_normGearName(rItem.name || rItem.item || '') === _normGearName(name)) {
          plan.splice(ri, 1);
          result.changed = true;
          break;
        }
      }
      delete worn[_checklistKeyFor(worn, name)];
      // The removed row's decision goes with it — on the key the map holds, not
      // the raw name, or a decorated entry survives and the dead-weight total
      // keeps charging grams for an item that is no longer in the pack.
      delete used[_checklistKeyFor(used, name)];
      _forgetPackPick(name);
      removeGhost();
      // The row is gone, so the plan no longer authors anything here. Both the
      // planner's own Reset and a row's 🎒 toggle come through this branch.
      _forgetPlanRow(name);
    } else if (action === 'swap') {
      var source = opts.sourceName || '';
      var target = opts.targetName || '';
      if (!target) return result;
      var sourceKey = _checklistKeyFor(state, source);
      // PRESENCE, not the tick. `_checklistKeyFor` hands back the display name
      // for an entry the map does not hold, so hasOwnProperty is the only
      // honest test that the row was a slot on the checklist at all.
      var sourceOnChecklist = !!source && Object.prototype.hasOwnProperty.call(state, sourceKey);
      var packedSource = state[sourceKey] === true || opts.wasPacked === true;
      // `unpacked: true` — the target joins the CHECKLIST and stays unticked
      // (user request 2026-12-13: "when swapping items do not pack them
      // automatically, just add them to the gear checklist"). A swap changes
      // which item the trip carries; it does not decide the bag is packed, so
      // the row lands where the reader can tick it.
      if (opts.unpacked === true) packedSource = false;
      // THE ROW IS THE TARGET NOW, so it takes the TARGET's own facts (user
      // report 2026-12-14: "some values aren't updated after we swap an item.
      // i.e. image of the item"). Renaming alone left the SOURCE's picture on
      // the new name, and its temp band and activity with it — a swapped-in
      // belt drew the backpack's photo, and the "rated for another activity"
      // badge kept describing the item the user had just replaced.
      var targetOwned = null;
      try {
        var ownedRows = _getOwnedClosetItems() || [];
        for (var oi = 0; oi < ownedRows.length; oi++) {
          if (_normGearName(ownedRows[oi].name || ownedRows[oi].item || '') === _normGearName(target)) {
            targetOwned = ownedRows[oi];
            break;
          }
        }
      } catch (_) { targetOwned = null; }
      // The fields the row DRAWS: what it looks like, what it is rated for, and
      // what its detail popover states. A fact the target states is copied; a
      // fact it does not state is REMOVED, never inherited from the row this
      // swap replaced.
      var factKeys = ['brand', 'subcategory', 'description', 'imageUrl', 'imgUrl', 'photo', 'photoUrl', 'image',
        'emoji', 'icon', 'bestForTemp', 'bestForActivity', 'tags', 'url', 'markedAsWeightType',
        'isBackpack', 'capacityL', 'comfortWeightG'];
      var carryFacts = function (row) {
        if (!row) return;
        for (var fi = 0; fi < factKeys.length; fi++) {
          var fk = factKeys[fi];
          var fv = targetOwned ? targetOwned[fk] : undefined;
          if (fv != null && fv !== '') row[fk] = fv;
          else delete row[fk];
        }
      };
      var swapped = false;
      for (var si = 0; si < plan.length; si++) {
        var sItem = plan[si] || {};
        if (_normGearName(sItem.name || sItem.item || '') === _normGearName(source)) {
          swapped = true;
          sItem.name = target; sItem.item = target; sItem._name = target;
          sItem.category = opts.category || sItem.category || 'Essentials';
          sItem.weight = Number(opts.weight) || 0;
          sItem.packed = packedSource;
          carryFacts(sItem);
          break;
        }
      }
      if (!swapped) {
        var pushedRow = { name: target, item: target, category: opts.category || 'Essentials', weight: Number(opts.weight) || 0, packed: packedSource };
        carryFacts(pushedRow);
        plan.push(pushedRow);
        if (opts.unpacked !== true) packedSource = true;
        result.changed = true;
      }
      var sourceMissing = !swapped;
      var targetKey = _checklistKeyFor(state, target);
      if (opts.unpacked === true && (sourceOnChecklist || !swapped)) state[targetKey] = false;
      else if (packedSource) state[targetKey] = true;
      // A REPLACEMENT KEEPS THE SLOT (user report: "the replace item doesn't
      // seem to work — I don't see it swapped out in my gear checklist"). The
      // tick used to be written ONLY when the source was packed, so replacing a
      // row the user had added but not yet ticked deleted its checklist entry
      // and wrote nothing in its place — and since the manual list is
      // `_checklistPresentSet`, BOTH rows then vanished from it. A swap replaces
      // a row, so the target inherits the source's presence at the same tick.
      else if (sourceOnChecklist) state[targetKey] = false;
      // Deleting the source is what makes this a swap — but never when it IS
      // the target under another spelling, or it removes the row just written.
      if (_normGearName(source) !== _normGearName(target)) delete state[sourceKey];
      var sourceWorn = worn[_checklistKeyFor(worn, source)] === true;
      if (sourceWorn) worn[target] = true;
      else if (sourceMissing && opts.wornLayer) worn[target] = true;
      delete worn[_checklistKeyFor(worn, source)];
      // Same rule as `remove`: a swap replaces the row, so the source's weight
      // override and ghost entry must go by the key they were stored under.
      // Deleting the raw name left a stale ghost re-rendering forever as
      // NOT-IN-CLOSET.
      delete overrides[_checklistKeyFor(overrides, source)];
      delete ghosts[_checklistKeyFor(ghosts, source)];
      result.changed = true;
      result.sourceWasPacked = packedSource;
      result.sourceWasGhost = !swapped;
    } else if (action === 'rename') {
      // An item renamed in the Gear Edit Dialog must keep its pack decisions.
      //
      // Every one of the five maps below is keyed by the item's NAME, and the
      // row is only on the manual list while `_checklistPresentSet` names it —
      // so a rename that leaves the old key behind does not merely show a stale
      // label: the row and the pack's memory of it (ticked, Counts-As, used on
      // this trip, the weight override the user typed) vanish together at the
      // next render. Same migration rule as any persisted key: move the entry,
      // never leave the old spelling load-bearing (AGENTS.md §4.3).
      //
      // A key already present under the NEW name wins: the edit is not a place
      // to overwrite a decision that was made about the new name on purpose.
      var newName = opts.newName || '';
      if (!name || !newName || _normGearName(name) === _normGearName(newName)) return result;
      var rekey = function (map) {
        var from = _checklistKeyFor(map, name);
        if (!Object.prototype.hasOwnProperty.call(map, from)) return false;
        if (!Object.prototype.hasOwnProperty.call(map, newName)) map[newName] = map[from];
        delete map[from];
        return true;
      };
      if (rekey(state)) { result.changed = true; result.renamed = true; }
      if (rekey(worn)) { result.changed = true; result.wornChanged = true; }
      if (rekey(used)) { result.changed = true; result.usedChanged = true; }
      if (rekey(overrides)) { result.changed = true; result.overridesChanged = true; }
      if (rekey(ghosts)) { result.changed = true; result.renamed = true; }
      // A PLAN row's amounts live in its name ("Water Carry 2.8L"), and the
      // planner renames it through this branch — so its authorship has to follow
      // the new spelling or the row would lose its read-only state the moment
      // the plan changed the amount.
      // The row's glyph travels with its authorship: a renamed plan row that
      // dropped the icon would go back to the category fallback.
      if (gearPackIsPlanRow(name)) {
        var planIco = gearPackPlanRowIcon(name);
        var planQty = gearPackPlanRowQty(name);
        var planGather = gearPackPlanRowGather(name);
        // The caller may state a NEW gathered figure with the rename (the plan
        // re-split the load); otherwise the old row's travels across unchanged.
        var nextGather = (opts.gather !== undefined)
          ? opts.gather : (planGather ? planGather.g : undefined);
        var nextGatherUnit = (opts.gather !== undefined)
          ? opts.gatherUnit : (planGather ? planGather.u : undefined);
        _forgetPlanRow(name);
        _rememberPlanRow(newName, planIco, planQty, nextGather, nextGatherUnit);
      }
      // The plan rows are the trip-side copy of the same list — renamed here so
      // the row the user just edited is not drawn twice under two spellings.
      for (var rni = 0; rni < plan.length; rni++) {
        var rnItem = plan[rni] || {};
        if (_normGearName(rnItem.name || rnItem.item || '') !== _normGearName(name)) continue;
        rnItem.name = newName; rnItem.item = newName; rnItem._name = newName;
        result.changed = true;
        break;
      }
      if (!result.changed && !result.wornChanged && !result.usedChanged && !result.overridesChanged) return result;
    } else if (action === 'listApply') {
      // AUTOFILL REPLACES THE RECOMMENDATION ROWS AND NOTHING ELSE (user
      // direction 2026-12-01: "leave all the non recommended items as they are,
      // do not touch them, those are user's rows … replace the recommendation
      // rows with the new apply recommendations or ultralight suggestions and
      // place them unpacked"). The press used to unpack the WHOLE checklist and
      // then pack its own picks, so a row the user had ticked came back unticked
      // AND the new rows arrived already in the bag — two decisions taken from
      // the user in one click.
      var lNames = Array.isArray(opts.names) ? opts.names : [];
      var lReplaced = Array.isArray(opts.replaced) ? opts.replaced : [];
      var lMeta = opts.ghostMeta && typeof opts.ghostMeta === 'object' ? opts.ghostMeta : {};
      // The record of what the PREVIOUS autofill wrote, read before step 1
      // forgets it: it is what tells "a row this press may replace" apart from
      // "a row the user ticked themselves".
      var lPrevPicks = _getPackPicks();
      // APPLYING A LIST LIFTS THE REMOVALS (user report 2026-12-01: "if I apply
      // recommendations → clear all gear checklist and apply recommendations
      // again, I get only some rows shown"). Remove-all records every row it
      // emptied in `PACK_EXCLUDED_KEY` so the engine cannot re-derive them, and
      // this press never lifted those records — so the list it applied was
      // filtered back out by its own removal history on the very next paint,
      // while the category tabs (read from the checklist) still counted 19.
      // Applying a list IS the user re-stating the list, so the removals go.
      try { _gearRemove(PACK_EXCLUDED_KEY); _packExcludedCache = { raw: null, value: null }; } catch (_) {}
      // 1. The previous list's rows go back to being the user's rows: unpacked,
      //    with no pick and no placeholder. An unowned pick has no closet twin —
      //    its ghost is the only thing that drew it — so dropping that ghost IS
      //    the replacement.
      //
      //    AND `replaced` DOES NOT REST ON THAT RECORD ALONE.
      //    `td_gear_pack_picks` is DEVICE-LOCAL while the checklist is the
      //    TRIP's (it is saved with the draft and restored with it), so a pack
      //    whose rows came back from the server, from another tab/device, or
      //    from a build that wrote the checklist before picks existed holds the
      //    list with no record of who wrote it. A press with nothing to replace
      //    could only ADD, and applying Recommendations over an Ultralight pack
      //    produced TWO rows per layer — Merino Base Layer + Windshirt,
      //    Insulated Pants + UL Insulated Pants, Trail Running Shoes + UL Storm
      //    Boots — the reported "duplicated subcategories that don't match the
      //    gear optimizer … we should have 1 source of truth" (2026-12-01).
      //    The press therefore also names the rows of the list it is replacing
      //    (`_gpWriteStrategyList` derives them from the ENGINE for the mode the
      //    pack was on, through the same ownership mapping), so the replacement
      //    is the engine's answer and not bookkeeping that may not have
      //    travelled with the rows.
      for (var li = 0; li < lReplaced.length; li++) {
        var rName = lReplaced[li];
        if (!rName) continue;
        // A REPLACED ROW LOSES ITS LIST MEMBERSHIP: its pick record and its
        // placeholder go. Its TICK is never touched (this press never packs or
        // unpacks anything the user decided).
        var rGhostKey = _checklistKeyFor(ghosts, rName);
        if (!Object.prototype.hasOwnProperty.call(ghosts, rGhostKey)) {
          for (var rg in ghosts) {
            if (Object.prototype.hasOwnProperty.call(ghosts, rg)
                && _normGearName(rg) === _normGearName(rName)) { rGhostKey = rg; break; }
          }
        }
        if (Object.prototype.hasOwnProperty.call(ghosts, rGhostKey)
            && !_planOwnedRow(rGhostKey, ghosts[rGhostKey])) {
          delete ghosts[rGhostKey];
        }
        _forgetPackPick(rName);
        // …AND AN UNPACKED ROW LEAVES THE CHECKLIST (user report 2026-12-01:
        // "I used autofill → recommendations and it is giving me duplicated
        // category items … we should have 1 source of truth").
        //
        // Dropping the placeholder was the whole replacement while a pick was an
        // UNOWNED catalogue name: its ghost was the only thing drawing it. An
        // OWNED pick has no ghost — its row on the list IS this checklist entry —
        // so step 2 wrote the new list's row for the same layer BESIDE it, and
        // every press (a mode switch, or the same list after a forecast change)
        // left one more row per layer: Insulated Pants + UL Insulated Pants,
        // Trail Running Shoes + UL Storm Boots, Down Jacket + Fleece. The pack
        // read as two answers per layer while the optimizer showed one, because
        // the optimizer asks the engine and the pack was showing its history.
        // "Replace the recommendation rows" is exactly this: the previous list
        // goes with them.
        //
        // A PACKED row is still not the list's to remove — a tick is the user's
        // decision (step 2 never unpacks one either), so only a row nobody has
        // packed leaves. A row the user added by hand is never in `replaced`: it
        // carries no pick record.
        var rStateKey = _checklistKeyFor(state, rName);
        if (Object.prototype.hasOwnProperty.call(state, rStateKey) && state[rStateKey] !== true) {
          delete state[rStateKey];
        }
        result.changed = true;
      }
      // 2. The new list lands UNPACKED: present rows, no ticks, tier kept so the
      //    row still wears the ✨ the list gave it. A row the USER packed is not
      //    unpacked by an autofill — it is not a recommendation row any more,
      //    it is the user's decision, and the press leaves it exactly as it is.
      var lSeen = {};
      // ONE LIST ANSWERS A LAYER ONCE (user report 2026-12-01, against an
      // EMPTY checklist: "in the live simulator it is correct … what happened
      // to 1 source of truth?" — the sheet promised 19 rows and the pack drew
      // TWO in every layer their closet fills twice: Merino Base Layer +
      // Windshirt, Insulated Pants + UL Insulated Pants, Thermal Gloves +
      // Warm Gloves, Insulated Running Jacket + UL Windbreaker, Trail Running
      // Shoes + UL Storm Boots, Down Jacket + Fleece).
      //
      // A layer is ONE slot on a pack — the live simulator draws one row for
      // it — so a list that names two candidates for the same layer has
      // answered that slot twice, and the second answer is not a second row.
      // The engine's own pick is the first, which is the order `strategyPlan`
      // ranks the alternatives in. The row count then equals the count the
      // button and the sheet quote, which is why the press and its own promise
      // could disagree by six rows.
      var lUsedLayers = {};
      for (var lj = 0; lj < lNames.length; lj++) {
        var lName = lNames[lj];
        if (!lName) continue;
        var lKey = _checklistKeyFor(state, lName);
        var lNorm = _normGearName(lName);
        var lMetaRow = lMeta[lName] || lMeta[lNorm] || {};
        var lLayerCls = String(lMetaRow.layer || '');
        if (!lLayerCls) {
          try {
            var lLayerObj = _layer({ name: lName, category: lMetaRow.category });
            lLayerCls = String((lLayerObj && lLayerObj.cls) || '');
          } catch (_) { lLayerCls = ''; }
        }
        // THE SLOT IS A ROW, AND A ROW LIVES IN A CATEGORY (user report
        // 2026-12-10: "still not adding here the bottoms subcategory item" — the
        // Sleep group kept every row the autofill wrote except Bottoms). The
        // engine has one `bottom` layer, but two categories draw it: Clothing ›
        // Bottoms and Sleep › Bottoms. Keyed on the layer class alone, the
        // Clothing row answered the slot first and the night's bottom was
        // skipped ON THE WRITE — so the card listed bag, pad, top and
        // accessories while Sleep › Bottoms stayed an empty "✚ Bottoms" chip,
        // and the night's legs went unpacked. Class-based dedupe is what answers
        // one slot ONCE inside a category (`active` + `wind` are the one Active
        // Layer row); it was never a licence to merge two groups.
        //
        // THE SLOT IS ALSO THE HEAD/NECK SECTION for accessories: a beanie and a
        // buff answer different roles and both are in a 5–8 °C list. Keying on
        // the raw layer wrote the first one and silently skipped the other (user
        // direction 2026-12-02).
        var lRowCat = String(lMetaRow.category || '');
        if (!lRowCat) {
          try { lRowCat = String(_catOfItem({ name: lName }) || ''); } catch (_) { lRowCat = ''; }
        }
        // The engine role key when the pick carries one: the pack's broad
        // `other` class is shared by electronics / hygiene / other, and that
        // collapsed three distinct Other rows to one at write time.
        var lSlotRole = lMetaRow.layerKey
          ? String(lMetaRow.layerKey).trim().toLowerCase()
          : lLayerCls;
        var lSlotKey = lSlotRole ? ((lRowCat ? _catKey(lRowCat) + '::' : '') + lSlotRole) : '';
        if (lLayerCls === 'acc' || lLayerCls === 'accessory') {
          var lAccSub = '';
          try { lAccSub = _accessorySubForName({ _name: lName, name: lName }) || ''; } catch (_) { lAccSub = ''; }
          if (lAccSub) lSlotKey = lSlotKey + ':' + lAccSub;
        }
        if (lSlotKey) {
          if (lUsedLayers[lSlotKey]) continue;   // this slot is already answered
          lUsedLayers[lSlotKey] = true;
        }
        // A ROW THAT IS ALREADY ON THE LIST IS NOT TOUCHED — not its tick, not
        // its weight, not its Counts-As. The press adds what is missing and
        // states the list; a tick on a row it names is the user's decision (they
        // may have packed the puffy by hand before applying), and an autofill
        // that unticked it is the reported defect in reverse.
        if (!Object.prototype.hasOwnProperty.call(state, lKey)) {
          state[lKey] = false;
          result.changed = true;
        }
        if (lMetaRow.tier) _rememberPackPick(lName, lMetaRow.tier);
        // A LIST ROW THE CLOSET CANNOT ANSWER OWNS NO DRAWN ROW BETWEEN PRESSES.
        // The checklist is the list; the ROW on the card is built from the
        // closet, the plan, or a ghost — so an unowned pick with no ghost is a
        // checklist entry nobody can see: the sheet promised 19 rows and the
        // card still drew its 3 mandatory gaps (user report 2026-12-02: "then I
        // apply autofill and only this is added (3 rows)"). Writing the
        // placeholder is what makes the promise true; `list` marks it as the
        // list's row, so an UNTICK keeps it drawn (see `_isListPlaceholder`).
        if (lMetaRow.owned !== true) {
          var lGhostKey = _checklistKeyFor(ghosts, lName);
          if (!Object.prototype.hasOwnProperty.call(ghosts, lGhostKey)) {
            var lGhost = _ghostPayload({
              name: lName,
              category: lMetaRow.category,
              layer: lMetaRow.layer,
              must: lMetaRow.must,
              tier: lMetaRow.tier
            });
            lGhost.wt = Number(lMetaRow.weight)
              || _ghostWeight({ name: lName, sub: _ghostSub({ layer: lMetaRow.layer }) }, lName);
            lGhost.list = true;
            ghosts[lName] = lGhost;
            result.changed = true;
          }
        }
        lSeen[lNorm] = true;
      }
      // 2b. A SLOT THE LIST ANSWERS HOLDS ONE ROW - the one it names.
      // Any OTHER CATALOGUE row for that slot is a leftover from the build
      // that wrote two, and it is unpacked (a tick is the user decision,
      // never a leftover). "Catalogue row" is the guard that makes this safe:
      // the user's own gear is a closet row of their own naming, so their
      // rows are untouchable here - only the catalogue twin the one-row rule
      // stopped writing goes (user report 2026-12-01, after the dedupe
      // shipped: "still showing extra rows" - Gloves held Thermal Gloves /
      // Wind Mitts AND Warm Gloves, Static held Fleece / Grid Jacket AND UL
      // Down Jacket).
      try {
        // Which slots this list answers, from its own rows.
        // …AND THE SLOT IS CATEGORY-SCOPED HERE TOO, for the same reason as
        // step 2: a list that answers Clothing › Bottoms must not retire an
        // unpacked SLEEP bottom's row. Layer alone made the day's trousers the
        // answer for the night's legs, so this pass deleted the sleep row the
        // same press had just written on a later layer pass.
        var lAnswered = {};
        for (var lan = 0; lan < lNames.length; lan++) {
          var lanName = lNames[lan];
          if (!lanName) continue;
          var lanMeta = lMeta[lanName] || lMeta[_normGearName(lanName)] || {};
          var lanSlot = String(lanMeta.layer || '');
          if (!lanSlot) {
            try { lanSlot = String((_layer({ name: lanName, category: lanMeta.category }) || {}).cls || ''); }
            catch (_) { lanSlot = ''; }
          }
          var lanCat = String(lanMeta.category || '');
          if (!lanCat) {
            try { lanCat = String(_catOfItem({ name: lanName }) || ''); } catch (_) { lanCat = ''; }
          }
          if (lanSlot) lAnswered[(lanCat ? _catKey(lanCat) + '::' : '') + lanSlot] = true;
        }
        for (var lst in state) {
          if (!Object.prototype.hasOwnProperty.call(state, lst)) continue;
          if (state[lst] === true) continue;              // a tick is the user's
          if (lSeen[_normGearName(lst)]) continue;        // the list names it
          var lstSlot = '';
          // The placeholder knows the category the row was written for; a row
          // the user owns is classified by its own name.
          var lstGhost = ghosts[lst] || ghosts[_checklistKeyFor(ghosts, lst)] || null;
          var lstCat = String((lstGhost && (lstGhost.cat || lstGhost.category)) || '');
          if (!lstCat) {
            try { lstCat = String(_catOfItem({ name: lst }) || ''); } catch (_) { lstCat = ''; }
          }
          try { lstSlot = String((_layer({ name: lst, category: lstCat }) || {}).cls || ''); }
          catch (_) { lstSlot = ''; }
          if (!lstSlot || !lAnswered[(lstCat ? _catKey(lstCat) + '::' : '') + lstSlot]) continue;
          // …AND IT MUST BE THE CATALOGUE'S ROW, not a name the user made up:
          // `_suggestForName` answers the catalogue entry for a name, and a
          // null is the user's own gear.
          var lstCatalog = null;
          try { lstCatalog = _suggestForName(lst); } catch (_) { lstCatalog = null; }
          if (!lstCatalog) continue;
          delete state[lst];
          result.changed = true;
        }
      } catch (_) { /* no catalogue -> nothing to compare */ }
      if (Object.keys(lSeen).length) result.changed = true;
      result.count = Object.keys(lSeen).length;
      result.unpacked = result.count;
    } else if (action === 'autoPack') {
      if (!name) return result;
      setEntry(true);
      removeGhost();
    } else {
      return result;
    }

    // A `set` that landed on the value the row already held is not a pack
    // change, so it must not reopen the gear confirmation or announce a
    // `td:gear-closet-changed` that nothing changed behind.
    if (!result.changed) return result;

    // The mutation calls `_invalidateGearConfirmation(true)` once at the end,
    // after ghosts and ownership are written. Skip the non-forced invalidation
    // here so one mutation does not invalidate twice. A batched write still
    // invalidates from the batch flush (`_writeChecklist` default path).
    _writeChecklist(state, undefined, true);
    _rememberPackedOwnership(state);
    if (action === 'toggle' || action === 'set' || action === 'unpackAll' || action === 'clear'
      || result.usedChanged) {
      _writeGearMap('td_gear_used_state', used);
    }
    if (action === 'remove' || action === 'swap' || result.wornChanged) _writeGearMap('td_gear_worn_state', worn);
    if (action === 'swap' || result.overridesChanged) _setWeightOverrides(overrides);
    // `category` persists the ghost map too: a category Pack all can placeholder
    // the unowned recommendations it covers (see the branch above).
    if (action === 'add' || action === 'toggle' || action === 'set' || action === 'remove'
      || action === 'swap' || action === 'autoPack' || action === 'category'
      || action === 'packAll' || action === 'unpackAll' || action === 'clear'
      || action === 'listApply' || action === 'rename') _setGhostPacked(ghosts);
    // A REAL mutation reopens the review even when the checklist text did not
    // change: adopting a ghost moves the row from the ghost map into the
    // closet, and the ghost map is written after `_writeChecklist`. Forced,
    // because the signature comparison is for BOOT re-reads, not edits.
    _invalidateGearConfirmation(true);
    return result;
  }

  // ── One owner for "a pack change reopens the gear confirmation" ──────────
  // _writeChecklist invalidates directly, and every surface that can import
  // this module now routes its writes through it. TripDialerWidget and its
  // siblings are the documented exception: they are window-attached with no ESM
  // imports allowed (docs/trip-guide-widget-spec.md §"Co-located Rule Engine"),
  // so they persist the checklist themselves and announce
  // td:gear-closet-changed. Binding the invalidation to that announcement
  // means the rule has ONE owner instead of a private copy in every writer: the
  // dialer's "Pack" actions used to change a pack after "Gear Confirmed ✓"
  // while the trip stayed confirmed, with nothing to correct it.
  //
  // That exception used to name ActiveTripFullWidget too, on the grounds that
  // it "has no ESM imports allowed". That was never true — it has imported this
  // module since the used-state work — and it is what kept a second writer
  // alive: it wrote the row's OWN name (so an untick could not beat an existing
  // `true` under a decorated spelling) and it accepted an array-shaped
  // checklist (so `JSON.stringify` discarded the merged write on the way out).
  // It now calls `gearPackChecklistMutation` like every other pack surface.

// _writeChecklist's own dispatch lands here too (a harmless no-op — it has
// already cleared packedComplete by then).
var _gearInvalidationBound = false;
try {
  if (!_gearInvalidationBound && typeof window !== 'undefined' &&
      typeof window.addEventListener === 'function' && typeof window.dispatchEvent === 'function') {
    window.addEventListener('td:gear-closet-changed', function () {
      try {
        // A closet re-read announces too — ask the CHECKLIST before clearing
        // anything (see `gearPackChecklistChangedSinceConfirm`).
        if (!gearPackChecklistChangedSinceConfirm()) return;
        _invalidateGearConfirmation();
      } catch (_) {}
    });
    _gearInvalidationBound = true;
  }
} catch (_) { /* sandbox without window events — writers invalidate directly */ }

// Public seam: the semantic checklist signature used by confirmation/bridge
// consumers (GearPackWidget exposes it on gearPackChecklistProgress.signature).
function gearPackChecklistSignature() {
  return _gearTripChecklistSignature();
}

// ── One owner for "is this trip an OVERNIGHT trip?" ─────────────────
// FIVE private copies of this predicate had accumulated (RailMounts,
// PitchGuidePanel, PitchWidget, PitchFullWidget, and the one here), each
// written by hand, and they did not agree: this one is the only version that
// consults the engine's trip-SHAPE first, so a trip flagged `quick` is a day
// trip even when `durationDays` says 2. The consequence was visible — the rail
// hid the Pitch Guide on a quick day fastpack, yet the Trip Dialer still
// offered "Verify your campsite pitch before departure" for the same trip
// (user report), pointing at a panel the user could not even open.
//
// The import-free surfaces (TripDialerWidget and its companion card, per
// docs/trip-guide-widget-spec.md §"Co-located Rule Engine") cannot import
// this module, so the answer is published as a seam rather than copied a
// sixth time. Consumers fail CLOSED — no bridge means no positive overnight
// evidence, so pitch advice is withheld rather than invented for a day trip.
try {
  if (typeof window !== 'undefined') {
    window.__tdTripShapeFacts = function (draft) { return _tripShapeFacts(draft); };
  }
} catch (_) { /* no window — ESM consumers import _tripShapeFacts directly */ }
export { packCapacityL, gearPackIsSimulatorSurface, gearPackStorageKey, _catRank, _checklistSubRank, _esc, _safeUrl, onPackListChanged, gearPackListGeneration, _itemVisual, _derivedHydrationGlyph, _tagChips, _fmtWt, _detailPopover, gearTriggerBadges, gearTriggerBadgesHtml, _fcHexToRgba, _gradeTempColor, _readDraft, _recTier, _tripShapeFacts, _tripShape, _gearMode, _setGearMode, _strategyModeDelta, _strategyModeWeights, _parseGrams, _readConfirmState, _persistConfirm, _writeChecklist, _readHydrationPackMode, _writeHydrationPackMode,    gearPackPlanSyncState,
    gearPackVisibleRecommendations, gearPackOnePerSub, _accessorySubForName, gearPackChecklistProgress, gearPackStripWaterShareRows, gearPackChecklistSignature, gearPackChecklistUniverseSet, gearPackPublishedExtraRows, gearPackPackedExtraRows, _isBackpackItem, _catOrder, _checklistPresentSet, _gearPackFrozen, _invalidateGearConfirmation, _isPluginEnabled, _hasCompanionPet, _isOvernightTrip, _isQuickTrip, _isCookHydrationPluginEnabled, _isCategoryAllowed, _normGearName, _planBaseKeyOf, _usedKeyMap, _usedKeyValue, _checklistKeyFor, _recChecklistName, _getGearItems, _packedKeySet, _packedKeyHas, _getGhostPacked, _setGhostPacked, _ghostWeight, gearRowWeight, _clearGhostPacked, _clearTripScopedPackState, _resetTripPack,     _getWeightOverrides, gearPackWeightOverridesMap, _setWeightOverrides, GP_SNAPSHOT_KEY, _readPackSnapshot, _writePackSnapshot, _setPackPreApply, _hasPackPreApply, _restorePackPreApply, _closetByName, _bestAltForLayer, _packedNameSet, _capturePackSnapshot, gearPackCheckClosetDrift, gearPackPurgeRemovedClosetItems, gearPackDropClosetItem, gearPackSurfaceDriftToasts,     _getPackedState, _getUsedState, _setUsedState, _toggleUsedState, _setWornState, gearPackWornStateMap, _countsAs, _setCountsAs, _rowCountsAs, _isWornLayer, _isConsumedLayer,     gearPackChecklistMutation, gearPackChecklistBatch, gearPackWithReadCache, gearPackMemo, _getPackExcluded, gearPackExclusionMap, _excludePackRow, _includePackRow, gearPackSyncPackExclusions, gearPackClearPackExclusions, gearPackDropOutOfShapePlanRows, gearPackPurgePlanChecklistRows, gearPackPackedKeySet, gearPackIsPlanRow, gearPackIsHydrationPlanName, gearPackHydrationKeyForName, gearPackIsPlanSectionRow, gearPackPlanSectionPacked, gearPackSetPlanSectionPacked, gearPackPlanSectionOrder, GEAR_PACK_PLAN_SECTION, GEAR_PACK_PLAN_SECTION_LABEL_KEY, GEAR_PACK_PLAN_SECTION_LABEL, GEAR_PACK_PLAN_ICON_SVG, gearPackSimulatedRow, gearPackPruneSimulatedRows, gearPackPlanRowNames, gearPackRememberPlanRows, gearPackSetPlanMirror, gearPackPlanMirrorRows, gearPackPlanRowIcon, gearPackPlanRowQty, gearPackPlanRowGather,     gearPackRowFit, gearPackPickTier, _getPackPicks, gearPackPickMap, strategyPickRows, gearPackLighterSwaps, gearResolvedWeight, _getWeather, _tagItem, THUMBS, _thumb, LAYERS, _layer, WORN_LAYER_CLS, _typicalWeight, _satisfiesLayer, _isAnyTempSleepAccessory, _tax, _gk, GP_LAYER_SUB, LAYER_CLS_SUB, _rowSub, _roleCaption, _subDisplayLabel, _suggestForName, _tripActivityKey, _getWornState, _catKey, _CATEGORY_TYPE_MAP, _catOfItem, _statedCategory, _catalogCategory, _insertAtCategoryStart, _insertAtCategorySub, _catLabel, _catIcon, _catColor, _subCaption, _wtType, _forecastSummary, _fcTempBand, _activityPill, _triggerStrip, _nightsTxt, SUG_LAYER_MAP, _kitRecReason, _detectMissingMandatory, _weatherDemoBadge, _weatherContext, _mustReason, _itemTempKeys, _tempRangeLabel, _getOwnedClosetItems, _getAllClosetItems, _isCarryItem, _gradeRainColor, _gradeWindColor, _gradeStyle, _mergeGhostRows, _ghostRow, _setRenderedExtraRows, _setRenderedSubjectRows, _rememberBrokenPhoto, _isBrokenPhoto, gearPackDrawnSubjectRows, gearPackDrawnSubjectSet, _ghostPayload, _ghostSub, _ghostCategory, _ghostWeightType, gearTagLowUtilization, _readGearPackTemplate, _writeGearPackTemplate, _templateNamesFromChecklist, _readGearPackTemplateAutoload, _writeGearPackTemplateAutoload, _applyGearPackTemplate, gearItemNote, gearSetItemNote, gearPackRecommendationLock, gearPackRecordedRecommendationInputs, gearPackRequestNewRecommendations, gearPackTakeRecommendationBypass, gearPackRememberRecommendationInputs };
